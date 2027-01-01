import { decode, message } from './cosim'
import { filesOf, outside, soon, type Flow } from './outside'
import { ms, second, us, type I2CDevice, type MakeChip, type Pad, type Program, type Wiring } from './types'

type Machine = {
  load_default_rom(): void
  set_boot_from_rom(on: boolean): void
  load_firmware(bytes: Uint8Array): void
  set_wifi_config(ssid: string, password: string): void
  net_enable(on: boolean): void
  net_event_drain(): Uint8Array
  net_tcp_opened(id: number, ok: boolean): void
  net_tcp_send(id: number, bytes: Uint8Array): void
  net_tcp_close(id: number, abort: boolean): void
  cosim_attach(us: number): void
  cosim_push_inbound(peer: string, bytes: Uint8Array): void
  cosim_take_outbound(): Uint8Array
  cosim_service(): void
  gpio_state(): Uint32Array
  read_memory(address: number, length: number): Uint8Array
  uart_input(bytes: Uint8Array): void
  run_until(cycles: number): string
  cycles_per_us(): number
  cycles(): number
  emulated_us(): number
  faulted(): boolean
  fault_report(): string
  needs_restart(): boolean
  restart(): void
  free(): void
}

// The firmware reaches this computer at its Wi-Fi gateway. Keep other destinations off the network.
function network(cpu: Machine) {
  const flows = new Map<number, Flow>()
  return {
    poll() {
      const events = cpu.net_event_drain()
      const view = new DataView(events.buffer, events.byteOffset, events.length)
      for (let i = 0; i < events.length;) {
        const end = i + 4 + view.getUint32(i, true), kind = events[i + 4], id = view.getUint32(i + 5, true)
        i += 9
        if (kind === 1) {
          if (view.getUint32(i) !== 0xc0a80401 || !view.getUint16(i + 4, true) || !outside.connect) cpu.net_tcp_opened(id, false)
          else {
            flows.set(id, outside.connect(view.getUint16(i + 4, true), {
              open: () => { if (flows.has(id)) cpu.net_tcp_opened(id, true) },
              data: (bytes) => { if (flows.has(id)) cpu.net_tcp_send(id, bytes) },
              closed: (broken) => { if (flows.delete(id)) cpu.net_tcp_close(id, broken) },
            }))
          }
        } else if (kind === 2) flows.get(id)?.send(events.subarray(i, end))
        else if (kind === 3) {
          if (events[i]) flows.get(id)?.drop()
          else flows.get(id)?.end()
        }
        i = end
      }
    },
    close() {
      for (const flow of flows.values()) flow.drop()
      flows.clear()
    },
  }
}

// ESP32 IO_MUX registers are in package order. Newer chips put them in GPIO order.
const mux32 = [17, 34, 16, 33, 18, 27, 24, 25, 26, 21, 22, 23, 13, 14, 12, 15, 19, 20, 28, 29, 30, 31, 32, 35, 36, 9, 10, 11, 0, 0, 0, 0, 7, 8, 5, 6, 1, 2, 3, 4]
// On the original ESP32, GPIO pulls on RTC-capable pads are also controlled in RTC_IO.
const rtcPullBase = 0x3ff48484
const rtcPulls = new Map([4, 0, 2, 15, 13, 12, 14, 27].map((pin, n) => [pin, [0x10 + n * 4, 27]]))
rtcPulls.set(25, [0, 27])
rtcPulls.set(26, [4, 27])
rtcPulls.set(32, [8, 22])
rtcPulls.set(33, [8, 27])
const chipName = (label: string) => label.toLowerCase().replace(/-/g, '').match(/esp32(?:c3|c6|s2|s3)?/)?.[0]
export function espConsolePins(label: string): [tx: string, rx: string] | undefined {
  const chip = chipName(label)
  if (!chip) return
  if (chip === 'esp32') return ['1', '3']
  if (chip === 'esp32c6') return ['16', '17']
  return chip.startsWith('esp32s') ? ['43', '44'] : ['21', '20']
}
const encoder = new TextEncoder(), decoder = new TextDecoder()
export const esp: MakeChip = async (program, part, hooks, wired?: Wiring & Pick<Program, 'wifi'>) => {
  const wiring = { i2c: wired?.i2c ?? [], spi: wired?.spi ?? [], uart: wired?.uart ?? [] }
  if (!outside.emulator) throw new Error('This place cannot run an ESP32.')
  const Emulator = (await outside.emulator()) as new (name: string) => Machine
  const all = filesOf(program), files = Object.keys(all).filter((file) => file.endsWith('.bin'))
  const file = files.find((file) => file.endsWith('.merged.bin')) ?? (files.length === 1 && files[0])
  if (!file) throw new Error('The ESP32 needs one merged flash image. Compile the sketch again.')
  const image = all[file]
  const compat = part.chip?.fqbn.startsWith('esp8266:')
  if (compat) hooks.said('note', 'ESP8266 Arduino compatibility mode uses an ESP32. Native ESP8266 binaries, chip-specific libraries, default bus pins and timing can differ.')
  const name = compat ? 'esp32' : chipName(part.chip?.name ?? program.fqbn.split(':')[2])
  if (!name) throw new Error('Choose an ESP32, S2, S3, C3 or C6 board.')
  const cpu = new Emulator(name), net = network(cpu)
  const pins = [...new Map(Object.values(part.pins).filter((p) => p.io !== undefined).map((p) => [compat && p.io === 'A0' ? '36' : p.io!, p]))]
  const mask = pins.reduce((bits, [io]) => bits + 2 ** +io, 0)
  const [tx, rx] = espConsolePins(name)!
  const consolePort = wiring.uart.find((p) => p.tx === tx) ?? { tx, rx, baud: 115200 }
  const serial = wiring.uart.filter((p) => p !== consolePort)
  const mux = name === 'esp32' ? 0x3ff49000 : name === 'esp32s2' ? 0x3f409000 : name === 'esp32c6' ? 0x60090000 : 0x60009000
  const uart = name === 'esp32' ? 0x3ff40000 : name === 'esp32s2' ? 0x3f400000 : 0x60000000
  const gpioBase = name === 'esp32c6' ? 0x60091000 : uart + 0x4000
  function reg(address: number) {
    const bytes = cpu.read_memory(address, 4)
    return new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true)
  }
  function baud(port: number, fallback: number) {
    const address = uart + (port === 2 ? 0x2e000 : port * (name === 'esp32c6' ? 0x1000 : 0x10000))
    const div = reg(address + 0x14), divisor = (div & 0xfffff) + ((div >> 20) & 15) / 16
    if (!divisor || name === 'esp32c6') return fallback
    const config = name === 'esp32c3' || name === 'esp32s3' ? reg(address + 0x78) : 0
    const clock = [80, 80, 8, 40][(config >> 20) & 3] * 1e6 / (1 + ((config >> 12) & 255))
    const reference = (name === 'esp32' || name === 'esp32s2') && !(reg(address + 0x20) & (1 << 27))
    const rate = (reference ? 1e6 : clock) / divisor
    return [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].find((v) => Math.abs(rate - v) < v / 100) ?? Math.round(rate)
  }
  const pads = new Map<string, Pad>(), pwm = new Set<string>(), millivolts = new Map<string, number>()
  let now = 0, origin = 0, nextPoll = 0, watched = new Set<string>(), ended = false, stopped = false
  let lastReset = -Infinity, resets = 0, log = '', batches = 0, yieldAt = performance.now() + 12
  function send(peer: string, kind: number, bytes: Uint8Array, at = now) {
    cpu.cosim_push_inbound(peer, message([1, Math.max(0, at - origin)], [kind, bytes]))
  }
  function register(peer: string, ...claims: Uint8Array[]) {
    send(peer, 4, message([1, 1], [2, encoder.encode(peer)], ...claims.map((claim): [number, Uint8Array] => [3, claim])))
  }
  function gpio() {
    const edges = pins.reduce((bits, [io]) => bits + (watched.has(io) ? 2 ** +io : 0), 0)
    register('pins', message([1, message([1, mask], [2, edges], [3, mask - edges])]),
      ...pins.filter(([, pin]) => pin.can?.includes('adc')).map(([io]) => message([5, message([1, +io])])))
  }
  function pad(io: string, does: Pad['does'], level: 0 | 1) {
    const old = pads.get(io)
    if (old?.does === does && old.level === level) return
    const value = { does, level }
    pads.set(io, value)
    hooks.pad(io, value, now)
  }
  function released(io: string, state = cpu.gpio_state()) {
    const n = +io
    return !(state[2 + (n >> 5)] & (1 << (n & 31))) ||
      !!(reg(gpioBase + (name === 'esp32' ? 0x88 : 0x74) + n * 4) & 4)
  }
  function pullBits(pin: number, muxBits: number, rtc?: DataView) {
    const field = name === 'esp32' && rtcPulls.get(pin)
    const muxPull = ((muxBits >> 8) & 1) | ((muxBits >> 6) & 2)
    if (!field) return muxPull
    const [offset, bit] = field
    return muxPull | (((rtc ? rtc.getUint32(offset, true) : reg(rtcPullBase + offset)) >>> bit) & 3)
  }
  function sample() {
    const state = cpu.gpio_state(), pulls = cpu.read_memory(mux, 200)
    const rtc = name === 'esp32' ? cpu.read_memory(rtcPullBase, 0x30) : undefined
    const rtcView = rtc && new DataView(rtc.buffer, rtc.byteOffset, rtc.byteLength)
    for (const [io] of pins) {
      if (pwm.has(io)) continue
      const n = +io, bank = n >> 5, bit = 1 << (n & 31), at = 4 * (name === 'esp32' ? mux32[n] : n + 1)
      if (state[2 + bank] & bit && (!(state[bank] & bit) || !released(io, state))) {
        if (!watched.has(io) || pads.get(io)?.does !== 'out') pad(io, 'out', state[bank] & bit ? 1 : 0)
      } else {
        const pull = pullBits(n, pulls[at] | (pulls[at + 1] << 8), rtcView)
        if (pull & 1) pad(io, 'up', 1)
        else pad(io, pull & 2 ? 'down' : 'in', 0)
      }
    }
  }
  // There is a continuation flag on the next FIFO read, no final flag on this one.
  const reads = new Map<string, { device: I2CDevice; expires: number }>()
  function bus(peer: string, bytes: Uint8Array) {
    const request = decode(bytes), i2c = request.has(2), op = decode(request.bytes(i2c ? 2 : 3))
    const data = op.bytes(3), reply = new Uint8Array(op.number(4)), index = Number(peer.slice(1))
    let ack = true
    if (i2c) {
      const { sda, scl, address } = wiring.i2c[index]
      let device = reads.get(peer)?.device
      if (!op.number(5)) {
        device?.stop()
        reads.delete(peer)
        const read = !data.length && !!reply.length
        device = hooks.i2c(sda, scl, address, read, now)
        ack = !!device?.start(address, read)
        if (device && ack) {
          for (const byte of data) if (!device.write(byte)) { ack = false; break }
          if (ack && data.length && reply.length) ack = device.start(address, true)
        }
      }
      if (!device) ack = false
      else if (ack && reply.length) {
        for (let i = 0; i < reply.length; i++) reply[i] = device.read()
        reads.set(peer, { device, expires: now + 4 * ms })
      } else device.stop()
    } else {
      const pins = wiring.spi[index], levels = op.number(5)
      // A display can change D/C twice between service passes. Use the snapshot taken at the transfer.
      for (const [io, value] of pads) {
        if (value.does === 'out' && io !== pins.cs && !pwm.has(io)) pad(io, 'out', Math.floor(levels / 2 ** +io) & 1 ? 1 : 0)
      }
      pad(pins.cs, 'out', 0)
      for (const phase of [6, 7]) if (op.has(phase)) for (const byte of decode(op.bytes(phase)).bytes(3)) hooks.spi(pins, byte, now)
      for (let i = 0, n = Math.max(data.length, reply.length); i < n; i++) reply[i] = hooks.spi(pins, data[i] ?? 255, now)
      if (!op.number(12) && (Math.floor(levels / 2 ** +pins.cs) & 1)) pad(pins.cs, 'out', 1)
      if (!reply.length) return
    }
    send(peer, 8, message([1, request.number(1)], [2, +ack], [3, reply], [4, i2c ? 1 : 2]))
  }
  function drain() {
    for (;;) {
      const frame = cpu.cosim_take_outbound()
      if (!frame.length) break
      const start = 2 + frame[0] + 256 * frame[1]
      const topic = decoder.decode(frame.subarray(2, start))
      if (topic === 'SIM/CLOCK') continue
      const event = decode(frame.subarray(start)), peer = topic.slice(1)
      now = origin + event.number(1)
      if (event.has(5)) {
        const ack = decode(event.bytes(5))
        if (!ack.number(5)) throw new Error('The ESP32 could not connect a part. ' + decoder.decode(ack.bytes(6)))
      } else if (event.has(3)) {
        const level = decode(event.bytes(3)), io = String(level.number(1))
        if (!pwm.has(io) && partPins.has(io)) {
          const high = level.number(2)
          if (high && watched.has(io) && released(io)) {
            const pull = reg(mux + 4 * (name === 'esp32' ? mux32[+io] : +io + 1))
            const mode = pullBits(+io, pull)
            pad(io, mode & 1 ? 'up' : mode & 2 ? 'down' : 'in', 1)
          } else pad(io, 'out', high ? 1 : 0)
        }
      } else if (event.has(12)) {
        const wave = decode(event.bytes(12)), io = String(wave.number(1)), period = wave.number(2)
        if (period && !watched.has(io)) {
          pwm.add(io)
          pads.delete(io)
          hooks.pwm(io, wave.number(3) / period, second / period, now)
        } else pwm.delete(io)
      } else if (event.has(7)) bus(peer, event.bytes(7))
      else if (event.has(10)) {
        const port = serial[Number(peer.slice(1))], sent = decode(event.bytes(10))
        const rate = baud(sent.number(1), port.baud)
        for (const byte of sent.bytes(2)) hooks.sent(port.tx, byte, rate, now)
      }
    }
  }
  const partPins = new Set(pins.map(([io]) => io))
  try {
    cpu.load_default_rom()
    // The Nano's shipped bootloader depends on initialization by the mask ROM.
    if (part.id === 'arduino-nano-esp32') cpu.set_boot_from_rom(true)
    const wifi = program.wifi ?? wired?.wifi
    cpu.set_wifi_config(wifi?.ssid ?? 'Hyperflow', wifi?.password ?? '')
    cpu.net_enable(true)
    cpu.load_firmware(image)
    cpu.cosim_attach(1000)
    gpio()
    wiring.i2c.forEach(({ address, sda, scl }, i) => register('i' + i, message([2, message([1, address], [2, +scl], [3, +sda])])))
    wiring.spi.forEach(({ cs, sck, mosi, miso }, i) => register('s' + i, message([3, message([1, +cs], [2, +sck], [3, mosi ? +mosi : undefined], [4, miso ? +miso : undefined])])))
    serial.forEach(({ tx, rx }, i) => register('u' + i, message([4, message([1, +tx], [2, +rx])])))
    cpu.cosim_service()
    drain()
    if (pins.some(([, pin]) => pin.can?.includes('dac'))) hooks.said('note', 'This emulator cannot produce an analog voltage on the ESP32 DAC pins.')
  } catch (error) {
    cpu.free()
    throw error
  }
  function reset() {
    net.close()
    reads.clear()
    pads.clear()
    pwm.clear()
    millivolts.clear()
    origin = nextPoll = now
    stopped = false
    log = ''
    cpu.restart()
  }
  function set(io: string, level: 0 | 1, at = now) {
    send('pins', 6, message([1, +io], [2, level]), at)
  }
  return {
    high: 3.3,
    get now() { return now },
    async run(until) {
      while (!ended && !stopped && now < until) {
        const speed = cpu.cycles_per_us(), cycles = cpu.cycles()
        // Leave room for a clock divider change during boot. Watched pins must answer within 20 µs.
        const left = until - now
        const duration = Math.min(now - origin < 100 * ms && left > 100 ? left / 4 : left, watched.size ? 10 * us : ms)
        const output = cpu.run_until(Math.max(1, Math.floor(duration * speed / us)))
        const passed = cpu.cycles() - cycles
        const time = now + passed * us / speed
        const end = origin + cpu.emulated_us() * us
        drain()
        now = Math.max(now, Math.round(Math.abs(time - end) > us ? end : time))
        if (output) {
          const rate = baud(0, consolePort.baud)
          for (const byte of encoder.encode(output)) hooks.sent(consolePort.tx, byte, rate, now)
          log = (log + output).slice(-1024)
          if (/Guru Meditation Error|panic'ed|abort\(\) was called|assert failed:/i.test(log)) {
            hooks.said('crash', 'The ESP32 program crashed. Check the last message in the serial monitor.')
            log = ''
          }
        }
        if (cpu.faulted()) {
          stopped = true
          hooks.said('crash', 'The ESP32 stopped. ' + cpu.fault_report())
        } else if (cpu.needs_restart()) {
          resets = now - lastReset < 3 * second ? resets + 1 : 1
          lastReset = now
          reset()
          if (resets >= 3) {
            stopped = true
            hooks.said('crash', 'The ESP32 keeps restarting. Check the serial monitor for the first error.')
          }
        } else if (!passed) cpu.cosim_service()
        if (now >= nextPoll) {
          for (const [peer, read] of reads) if (now >= read.expires) {
            read.device.stop()
            reads.delete(peer)
          }
          sample()
          net.poll()
          nextPoll = now + ms
        }
        // Watched pins take short batches. Check the wall clock less often without changing their timing.
        if ((!watched.size || (++batches & 15) === 0) && performance.now() >= yieldAt) {
          await soon()
          yieldAt = performance.now() + 12
        }
      }
      if (!ended && !stopped) net.poll()
    },
    set,
    wave(io, steps, at = now) {
      for (const [level, ns] of steps) {
        set(io, level, at)
        at += ns
      }
    },
    analog(io, volts) {
      if (compat && io === 'A0') io = '36'
      const mv = Math.max(0, Math.round(volts * 1000))
      if (millivolts.get(io) === mv) return
      millivolts.set(io, mv)
      send('pins', 13, message([1, +io], [2, mv]))
    },
    receive(io, byte) {
      if (io === consolePort.rx) cpu.uart_input(Uint8Array.of(byte))
      else {
        const i = serial.findIndex((p) => p.rx === io)
        if (i === -1) return false
        send('u' + i, 11, message([1, Uint8Array.of(byte)]))
      }
      return true
    },
    watch(ios) {
      watched = new Set(ios)
      for (const io of watched) pwm.delete(io)
      gpio()
    },
    numbers() {
      const at = program.loops
      if (!at) return []
      const bytes = cpu.read_memory(at.seen, at.count * 4),
        view = new DataView(bytes.buffer, bytes.byteOffset)
      return Array.from({ length: at.count }, (_, n) => view.getFloat32(n * 4, true))
    },
    reset,
    end() {
      if (ended) return
      ended = true
      net.close()
      cpu.free()
    },
  }
}
