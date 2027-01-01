/*! rp2040js
The MIT License (MIT)

Copyright (c) 2021 Uri Shaked

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
import { ConsoleLogger, LogLevel, Simulator, USBCDC } from 'rp2040js'
import { filesOf, view } from './outside'
import type { I2CDevice, MakeChip } from './types'

export const pico: MakeChip = async (program, _part, hooks) => {
  const files = filesOf(program), names = Object.keys(files)
  const name = names.find(f => f.endsWith('.bin')) ?? names.find(f => f.endsWith('.uf2'))
  if (!name) throw new Error('The build left no program for this board. Compile the sketch again.')
  const image = files[name], u32 = (at: number) => view(image).getUint32(at, true), binary = name.endsWith('.bin')
  let sim: Simulator, usb: USBCDC, base = 0, asleep = 0, stopped = false
  let cycle = 8
  let watched = new Set<string>()
  const inputs = new Map<number, boolean>(), adc = [0, 0, 0, 0], turned = new Map<number, number>()
  const now = () => base + Math.round(sim.clock.nanos)

  function boot() {
    sim = new Simulator()
    const { rp2040: m, clock } = sim
    cycle = 1e9 / m.clkSys
    m.addClockListener(hz => { cycle = 1e9 / hz })
    m.logger = new ConsoleLogger(LogLevel.Error)
    // The SDK clears FIFO_ST errors on startup. There is no second core FIFO in rp2040js.
    const write = m.sio.writeUint32.bind(m.sio)
    m.sio.writeUint32 = (offset, value) => {
      if (offset !== 0x50) write(offset, value)
    }
    m.loadBootrom(rom)
    if (binary) m.flash.set(image)
    else for (let i = 0; i < image.length; i += 512) {
      if (u32(i) !== 0x0a324655 || u32(i + 508) !== 0x0ab16f30) throw new Error('Invalid UF2 block')
      if (u32(i + 8) & 1) continue
      m.flash.set(image.subarray(i + 32, i + 32 + u32(i + 16)), u32(i + 12) - 0x10000000)
    }
    m.core.PC = 0x10000000
    m.onBreak = code => {
      if (m.core.PC >= 0x275a && m.core.PC <= 0x27d8 && math(m.core, code)) return
      stopped = true
      hooks.said('crash', 'Pico stopped at 0x' + (m.core.PC - 2).toString(16))
    }
    usb = new USBCDC(m.usbCtrl)
    let connected = false
    usb.onDeviceConnected = () => { connected = true }
    usb.onSerialData = data => {
      if (!connected) return
      for (const byte of data) hooks.sent('usb', byte, 115200, now())
    }
    const pin = (fn: number, mask: number, match: number) =>
      m.gpio.find(p => p.functionSelect === fn && (p.index & mask) === match)?.index.toString()
    m.uart.forEach((uart, i) => {
      let free = 0
      uart.onByte = byte => {
        const tx = pin(2, 15, i * 4) ?? pin(2, 15, i ? 8 : 12)
        const baud = uart.baudRate
        if (!tx || !uart.enabled || !uart.txEnabled || !Number.isFinite(baud) || !baud) return
        free = Math.max(free, clock.nanos) + 1e9 * ((uart.wordLength ?? 8) + 2) / baud
        clock.createAlarm(() => hooks.sent(tx, byte, baud, now())).schedule(free - clock.nanos)
      }
    })
    m.i2c.forEach((bus, i) => {
      let device: I2CDevice | undefined
      const after = (bits: number, done: () => void) => {
        const period = (bus.sclLowPeriod + bus.sclHighPeriod) * 1e9 / m.clkSys
        clock.createAlarm(done).schedule(Math.round(bits * period))
      }
      bus.onStart = () => after(1, () => bus.completeStart())
      bus.onConnect = (address, mode) => {
        const sda = pin(3, 3, i * 2), scl = pin(3, 3, i * 2 + 1)
        device = sda && scl ? hooks.i2c(sda, scl, address, !!mode, now()) : undefined
        after(9, () => bus.completeConnect(device?.start(address, !!mode) ?? false))
      }
      bus.onWriteByte = byte => after(9, () => bus.completeWrite(device?.write(byte) ?? false))
      bus.onReadByte = () => after(9, () => bus.completeRead(device?.read() ?? 255))
      bus.onStop = () => {
        // An address NACK flushes the FIFO too. The SDK waits for TX_EMPTY before checking TX_ABRT.
        if (bus.abortSource) bus.intRaw |= 1 << 4
        device?.stop()
        device = undefined
        after(1, () => bus.completeStop())
      }
    })
    m.spi.forEach((bus, i) => {
      bus.onTransmit = byte => {
        const line = (offset: number) => pin(1, 11, i * 8 + offset) ?? ''
        const answer = hooks.spi({ sck: line(2), mosi: line(3), miso: line(0) }, byte, now())
        clock.createAlarm(() => bus.completeTransmit(answer)).schedule(Math.round(1e9 * bus.dataBits / bus.clockFrequency))
      }
    })
    adc.forEach((v, i) => { m.adc.channelValues[i] = v })
    for (const p of m.gpio) {
      const io = String(p.index)
      p.setInputValue(inputs.get(p.index) ?? false)
      let lastDuty = -1, lastHz = 0
      const emit = () => {
        const state = p.value
        if (p.functionSelect === 4 && p.outputEnable) {
          const c = m.pwm.channels[(p.index >> 1) & 7], side = p.index & 1
          const div = ((c.div >> 4) || 256) + (c.div & 15) / 16
          const hz = m.clkSys / div / (c.csr & 2 ? 2 * c.top : c.top + 1)
          if ((c.csr & 1) && (!watched.has(io) || hz > 50000)) {
            const fraction = Math.min(1, ((c.cc >>> (16 * side)) & 65535) / (c.top + 1))
            const duty = c.csr & (4 << side) ? 1 - fraction : fraction
            if (lastDuty !== duty || lastHz !== hz) hooks.pwm(io, duty, hz, now())
            lastDuty = duty
            lastHz = hz
            return
          }
        }
        lastDuty = -1
        hooks.pad(io, { does: state < 2 ? 'out' : state === 3 ? 'up' : state === 4 ? 'down' : 'in', level: state === 1 || state === 3 ? 1 : 0 }, now())
      }
      p.addListener(emit)
      emit()
    }
  }
  function set(io: string, level: 0 | 1, at = now()) {
    const apply = () => {
      inputs.set(+io, !!level)
      sim.rp2040.gpio[+io]?.setInputValue(!!level)
    }
    if (at > now()) sim.clock.createAlarm(apply).schedule(at - base - sim.clock.nanos)
    else apply()
  }
  boot()
  return {
    high: 3.3,
    get now() { return now() },
    get idle() { return sim.clock.nanos ? asleep / sim.clock.nanos : 0 },
    run(until) {
      const { clock, rp2040: m } = sim, core = m.core
      while (!stopped && clock.nanos < until - base) {
        if (core.waiting) {
          const dt = Math.min(until - base - clock.nanos, clock.nanosToNextAlarm || Infinity)
          asleep += dt
          clock.tick(dt)
        } else clock.tick(core.executeInstruction() * cycle)
      }
    },
    watch(ios) { watched = ios },
    set,
    wave(io, steps, at = now()) {
      for (const [level, duration] of steps) {
        set(io, level, at)
        at += duration
      }
    },
    analog(io, volts) {
      const i = +io - 26
      if (i >= 0 && i < 4) sim.rp2040.adc.channelValues[i] = adc[i] = Math.round(Math.min(1, Math.max(0, volts / 3.3)) * 4095)
    },
    receive(io, byte) {
      if (io === 'usb') {
        usb.sendSerialByte(byte)
        return true
      }
      const p = sim.rp2040.gpio[+io]
      if (p?.functionSelect !== 2 || (+io & 3) !== 1) return false
      const uart = sim.rp2040.uart[uartIndex(+io)]
      if (!uart.enabled || !uart.rxEnabled) return false
      uart.feedByte(byte)
      return true
    },
    numbers() {
      const at = program.loops
      if (!at) return []
      const memory = new DataView(sim.rp2040.sram.buffer, sim.rp2040.sram.byteOffset), of = (a: number) => a - 0x20000000
      // Written again each time, because a reset clears the memory.
      let bits = 0
      for (const [slot, value] of turned) {
        memory.setFloat32(of(at.set) + slot * 4, value, true)
        bits += 2 ** slot
      }
      if (bits) memory.setUint32(of(at.bits), bits, true)
      return Array.from({ length: at.count }, (_, n) => memory.getFloat32(of(at.seen) + n * 4, true))
    },
    turn: (slot, value) => void turned.set(slot, value),
    reset() {
      base = now()
      stopped = false
      asleep = 0
      boot()
    },
    end() { stopped = true },
  }
}

const uartIndex = (io: number) => ((io >> 2) ^ (io >> 3)) & 1

// RP2040 ROM table offsets follow pico/bootrom/sf_table.h. The two precision tables share the same ABI.
function math(core: Simulator['rp2040']['core'], code: number) {
  const r = core.registers, wide = code >= 32, op = code & 31
  const f = new Float32Array(r.buffer), d = new Float64Array(r.buffer)
  const [a, b] = wide ? d : f
  const scale = (n: number) => 2 ** (r[n] | 0)
  const result = wide ? d : f
  if (op < 4) result[0] = [a + b, a - b, a * b, a / b][op]
  else if (op === 4 || op === 21) r[0] = Math.sign(a - b)
  else if (op === 5) {
    core.N = a < b
    core.Z = a === b
    core.C = !(a < b)
    core.V = Number.isNaN(a) || Number.isNaN(b)
  } else if (op === 6) result[0] = Math.sqrt(a)
  else if (op <= 10) {
    const value = Math.floor(a * (op % 2 ? 1 : scale(wide ? 2 : 1)))
    r[0] = op < 9 ? Math.max(-2147483648, Math.min(2147483647, value)) : Math.max(0, Math.min(4294967295, value))
  } else if (op <= 14) result[0] = (op < 13 ? r[0] | 0 : r[0]) / (op % 2 ? 1 : scale(1))
  else if (op <= 20) {
    result[0] = [Math.cos, Math.sin, Math.tan, Math.sin, Math.exp, Math.log][op - 15](a)
    if (op === 18) result[1] = Math.cos(a)
  } else if (op === 22) result[0] = Math.atan2(a, b)
  else if (op <= 26) result[0] = (r[0] + (op < 25 ? r[1] | 0 : r[1]) * 4294967296) / (op % 2 ? 1 : scale(2))
  else if (op <= 30) {
    const value = Math.floor(a * (op % 2 ? 1 : scale(wide ? 2 : 1)))
    r[0] = value
    r[1] = Math.floor(value / 4294967296)
  } else (wide ? f : d)[0] = a
  core.PC = r[14] & ~1
  return true
}

/*!
 * B1 ROM excerpts from https://github.com/wokwi/rp2040js/blob/main/demo/bootrom.ts
 * raspberrypi/pico-bootrom 00a4a19114195e20fb817bdfbca1165e157eef37 (BSD-3-Clause).
 * Only the vectors, lookup, bit, flash and memory routines. Neither mufplib section is included.
 *
 * Copyright 2020 (c) 2020 Raspberry Pi (Trading) Ltd.
 *
 * Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
 * following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
 *    disclaimer.
 *
 * 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
 *    disclaimer in the documentation and/or other materials provided with the distribution.
 *
 * 3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products
 *    derived from this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
 * INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
 * WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF
 * THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
const rom = new Uint32Array(4096)
const bytes = new Uint8Array(rom.buffer), code = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
bytes.set(code('AB8EIO8AAAA1AAAAMQAAAE11AQJ6AMgAHQAAAAAjAoiaQgPQQ4gEMJFC99EYHHBHML/95/RGAPAF+J5IACEBYEFg50acSAAhyUMBYEFgcEeRoaQACR4AAChDKSAyMDIwIFJhc3BiZXJyeSBQaSBUcmFkaW5nIEx0ZABQM9kCUjP9AkwzJwNUM18DTVPdJlM00SZNQ0EmQzQpJlVCtSVEVIUBREWLAVdWNwFJRqEkRVj1I1JFfSNSUMUjRkNhI0NYMSNFQ0UAAABHUlAAQ1JYAFNGqAFTRCgCRlqmAUZTWCdGRUwuRFNULkRFrD0AAHNIAWgAKR/R//ed/3FJcUsKaBpCAdALYJPnb09wTg/PsEIH0VlAQBgE0RA/OGCC8wiImEcC8OH5IL8hbYkI+9NgZUC/bhwwR2FMZU8EITlhoW0hbUkI+9ILpQAg//ft/wEo9tH/9+n/uGD/9+b/gPMIiP/34v8Bpf/33//ARgAhOWGAR13nIL8gbUAI+9OgbQAo3tBwRwEmN0O4RwC++ucROMB6AL0AtUJAACoA8AL49tKORnBGAEcgAGkrAABlKwAAMSwAAP0sAAAnKAAAJygAALEtAABNKAAATygAAIEoAACDKAAA1ygAANkoAADnKAAA6SgAAL8pAAB1KQAA3SkAADEAAADlKQAATyoAAAsoAABzKgAArygAALEoAACdKAAAnygAAIE1AACDNQAAizUAAI01AAA9NgAAYS4AAFUuAAC9LwAAGTEAAGs0AABrNAAA3TIAAGU1AABnNQAAczUAAHU1AADDNgAAxTYAALs2AAC9NgAAMTgAAEE4AAAROAAAMQAAAEU7AADhOwAAbzQAADE5AADRNgAA0zYAAMs2AADNNgAAwTUAAMM1AADbNQAA3TUAAGM2AAAKSIDzCIgB8Bv/AAAAQABAoIAAQAAAANAIQAZAAAAAARyABUDTwAewAO0A4LAIEFAzSUIICkCDCAtACECAGMAYwQhAGC9JCECBCUAYLklIQ4AOcEctSlEIUUBDAAtACEBACBhDgwATQBBAgAgDQyhKGAEQQBNAGwkYQwC6cEclowEMDNGBCgTRAQkF0RhcGjBwR1hcEDBwR1hcFjBwR4gKBNEICQTRWFwKMHBHGFxwRxhcBjBwRyejAQQP0IgBBdCBAQfQCQ8QMVhccEeJDlhcCjBwR4AOGFwEMHBHgQEG0IgBCNAADxAwGFwQMHBHgA4YXBowcEeJDlhcFDBwRwAASZIkScdxHMcEQAAEzMzMzPDw8PAGBQQEAwMDAwICAgICAgICAQEBAQEBAQEBAQEBAQEBAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABgABAAIAAQADAAEAAgABAAQAAQACAAEAAwABAAIAAQAFAAEAAgABAAMAAQACAAEABAABAAIAAQADAAEAAgABADEA4SBpIUkcqRvNHf0iAL4CSpNo'), 0x0)
bytes.set(code('wCMAIlsFmmAESgVJGmAaAPQyEWABIppgcEfARgADHwAYAgADELX/9+v/ACAQvQC+oCIBIxC1UgVTYFJoAkoAIBNg/vcN/BC9ACAAFPi1BAAVAB8ARhi0QgXSwCIMS5ICG2gTQgDQ+L1rHhxCCNEzG6tCBdMgADkA//de+mQZ6ucgACAh//dY+oAjWwHkGOLnHIABQPi1BQAPAAQAhhh5GwkZtEIF0sAiBUuSAhtoE0IA0Pi9IAABNP/3Wfr/NO7nHIABQAEj8LWFsFtCA687gMAjACJbBZpgmmqabAYiWmHgItICGmABIh9MGmGaYCZojCMyAIQlmkMDIBVD/vew+wIjAZOAIyVgGwFlYKVg5WABO/3RACMEIhkAGAD/95T5DCMIIZ1DAiANQ/73mfsBmQEpFtEMIiZgZmCWQzMACCYeQ6ZgAiDmYP73ivsAIwIiGQA4AP/3ePkAIgRLGmAFsPC9ASPN58BGCAACQAyAAUCQIAdLgAAQtRhg/veL+wAiBEtaYNpgWmHaYVpi2mIQvQDgAEAAgAFAELX/9+n///eR/wRLG2gAKwHQ/vcN/QAgEL3ARmQPEFD4tStKK0sTYCtKE2ACIitLG2gTQgjQBSEpSxlg0CMbBhpjGmQAIhpkyCNbAAE7/dHQIAkkACIEJQEhAAYrAAE7/dGDaAE8WwgLQNIYACz10QQqI9nAJv/3r///91f/dgUAJ8Ait2AzaBZNk0PishNDM2ABIykAs2A4AP/3PfkBIvwhKABSQgDwM/gPSxtomEII0IAjQDSbAZxC4dEAIQgA//ek+f/36P4BNb5GKEfARgDgAEBAAiAAAPAAQADABkAMgAFAAB8EIPwfBCAFSxC1CiLYYBlhBEgESf73G/owv/3nwEYAgAVAmRsAAAAgBCAwtQkYXU0M4AR4E7pcQCQGCCNkAADTbEABO/rREgJiQAEwiELw2xAcML0wtUlCQ1wBMhwKrUEF0V2yATFEXKpBFBtjXVNVATX70QEx79EwvYRGCCo603C0HOABOotcg1T70WBGcEfARoRGCCou00Mamwfy0XC0CRoFHEMIAtNEXARwATCDCALTRFoEgAIwCRgtGlIZEDoD03jJeMAQOvvSUgcB0xjJGMBSAAHTCMkIwAnQUgAE0wuIA4AE0AIxAjAB0At4A3BwvGBGcEcJo5IAmxoBMxhHwEaLeYNxS3lDcQt5A3HLeMNwi3iDcEt4Q3ALeANwYEZwR4RGybILAhlDEeDARoRGCCoq00MIAdMBcAEwybILAhlDgwgB0wGAAjBjRhsa0hgLuhlDCxwQOgfTMLQMHA0cwEY6wBA6/NIwvFIHANMKwFIAANMCwAbQUgAC0wGAAtACMADQAXBgRnBHBaObGpsaATMYR4FxQXEBccFwgXBBcAFwYEZwR7cdwQQ='), 0x2330)
for (let i = 0; i < 64; i++) {
  const address = 0x2758 + 2 * i
  view(bytes).setUint32(0x1a8 + 4 * i, address + 1, true)
  view(bytes).setUint16(address, 0xbe00 + i, true)
}
