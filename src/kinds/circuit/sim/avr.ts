import {
  ADCMuxInputType, ADCReference, AVRADC, AVRClock, AVREEPROM, AVRIOPort, AVRSPI, AVRTWI, AVRTimer, AVRUSART, AVRWatchdog,
  CPU, EEPROMMemoryBackend, PinState, adcConfig, avrInstruction, eepromConfig, spiConfig, twiConfig, usart0Config, watchdogConfig,
  portAConfig, portBConfig, portCConfig, portDConfig, portEConfig, portFConfig, portGConfig, portHConfig, portJConfig, portKConfig, portLConfig,
  timer0Config, timer1Config, timer2Config,
} from 'avr8js'
import type { ADCConfig, ADCMuxConfiguration, AVRPortConfig, AVRTimerConfig } from 'avr8js'
import { tinyTimer1 } from './tiny85'
import { filesOf, view } from './outside'
import type { ChipHooks, I2CDevice, MakeChip, Ns } from './types'

const port = { A: portAConfig, B: portBConfig, C: portCConfig, D: portDConfig, E: portEConfig, F: portFConfig, G: portGConfig, H: portHConfig, J: portJConfig, K: portKConfig, L: portLConfig }
type Port = keyof typeof port
type PortRow = [Port, string, AVRPortConfig?]
const analogs = (start: number, length: number) => Array.from({ length }, (_, i) => 'A' + (start + i)).join(' ')

const ext = (index: number) => ({ EICR: index < 4 ? 0x69 : 0x6a, EIMSK: 0x3d, EIFR: 0x3c, index, iscOffset: (index % 4) * 2, interrupt: 2 * (index + 1) })
const pcint = (group: number, mask = 0xff, offset = 0) => ({ PCIE: group, PCICR: 0x68, PCIFR: 0x3b, PCMSK: 0x6b + group, pinChangeInterrupt: 2 * (9 + group), mask, offset })
const smallPorts: PortRow[] = [['B', '8 9 10 11 12 13'], ['C', analogs(0, 6)], ['D', '0 1 2 3 4 5 6 7']]
// ATtiny85 addresses include the AVR data-space offset of 0x20.
const tinyPort = { PIN: 0x36, DDR: 0x37, PORT: 0x38 }
const tinyPorts: PortRow[] = [['B', '0 1 2 3 4 5', {
  ...tinyPort,
  externalInterrupts: [null, null, { EICR: 0x55, EIMSK: 0x5b, EIFR: 0x5a, index: 6, iscOffset: 0, interrupt: 1 }],
  pinChange: { PCIE: 5, PCICR: 0x5b, PCIFR: 0x5a, PCMSK: 0x35, pinChangeInterrupt: 2, mask: 0x3f, offset: 0 },
}]]
const tinyTimer0: AVRTimerConfig = {
  ...timer0Config, TCNT: 0x52, TCCRA: 0x4a, TCCRB: 0x53, OCRA: 0x49, OCRB: 0x48,
  TIMSK: 0x59, TIFR: 0x58, ovfInterrupt: 5, compAInterrupt: 10, compBInterrupt: 11,
  TOV: 2, TOIE: 2, OCFA: 16, OCIEA: 16, OCFB: 8, OCIEB: 8,
  compPortA: tinyPort.PORT, compPinA: 0, compPortB: tinyPort.PORT, compPinB: 1,
  externalClockPort: tinyPort.PORT, externalClockPin: 2,
}
const tinyWatchdog = { watchdogInterrupt: 12, MCUSR: 0x54, WDTCSR: 0x41 }
const tinyEeprom = { ...eepromConfig, eepromReadyInterrupt: 6, EECR: 0x3c, EEDR: 0x3d, EEARL: 0x3e, EEARH: 0x3f }
const megaPorts: PortRow[] = [
  ['A', '22 23 24 25 26 27 28 29'],
  ['B', '53 52 51 50 10 11 12 13', { ...port.B, pinChange: pcint(0) }],
  ['C', '37 36 35 34 33 32 31 30', { ...port.C, pinChange: undefined }],
  ['D', '21 20 19 18 - - - 38', { ...port.D, pinChange: undefined, externalInterrupts: [ext(0), ext(1), ext(2), ext(3)] }],
  ['E', '0 1 - 5 2 3', { ...port.E, pinChange: pcint(1, 1), externalInterrupts: [null, null, null, null, ext(4), ext(5), ext(6), ext(7)] }],
  ['F', analogs(0, 8)], ['G', '41 40 39 - - 4'], ['H', '17 16 - 6 7 8 9'],
  ['J', '15 14', { ...port.J, pinChange: pcint(1, 0x7f, 1) }],
  ['K', analogs(8, 8), { ...port.K, pinChange: pcint(2) }],
  ['L', '49 48 47 46 45 44 43 42'],
]
const leoPorts: PortRow[] = [
  ['B', '17 15 16 14 8 9 10 11', { ...port.B, pinChange: pcint(0) }],
  ['C', '- - - - - - 5 13', { ...port.C, pinChange: undefined }],
  ['D', '3 2 0 1 4 - 12 6', { ...port.D, pinChange: undefined, externalInterrupts: [ext(0), ext(1), ext(2), ext(3)] }],
  ['E', '- - - - - - 7', { ...port.E, externalInterrupts: [null, null, null, null, null, null, ext(6)] }],
  ['F', 'A5 A4 - - A3 A2 A1 A0'],
]

function timer16(number: number, base: number, capture: number, a: Port, bitA: number, b: Port, bitB: number, c: Port, bitC: number, clock: Port, clockBit: number): AVRTimerConfig {
  return {
    ...timer1Config, TIFR: 0x35 + number, TIMSK: 0x6e + number, TCCRA: base, TCCRB: base + 1, TCCRC: base + 2,
    TCNT: base + 4, ICR: base + 6, OCRA: base + 8, OCRB: base + 10, OCRC: base + 12, OCFC: 8, OCIEC: 8,
    captureInterrupt: capture * 2, compAInterrupt: (capture + 1) * 2, compBInterrupt: (capture + 2) * 2,
    compCInterrupt: (capture + 3) * 2, ovfInterrupt: (capture + 4) * 2,
    compPortA: port[a].PORT, compPinA: bitA, compPortB: port[b].PORT, compPinB: bitB, compPortC: port[c].PORT, compPinC: bitC,
    externalClockPort: port[clock].PORT, externalClockPin: clockBit,
  }
}

const megaTimers = [
  { ...timer0Config, compAInterrupt: 42, compBInterrupt: 44, ovfInterrupt: 46, compPortA: port.B.PORT, compPinA: 7, compPortB: port.G.PORT, compPinB: 5, externalClockPin: 7 },
  timer16(1, 0x80, 16, 'B', 5, 'B', 6, 'B', 7, 'D', 6),
  { ...timer2Config, compAInterrupt: 26, compBInterrupt: 28, ovfInterrupt: 30, compPinA: 4, compPortB: port.H.PORT, compPinB: 6 },
  timer16(3, 0x90, 31, 'E', 3, 'E', 4, 'E', 5, 'E', 6),
  timer16(4, 0xa0, 41, 'H', 3, 'H', 4, 'H', 5, 'H', 7),
  timer16(5, 0x120, 46, 'L', 3, 'L', 4, 'L', 5, 'L', 2),
]
const leoTimers = [
  { ...timer0Config, compAInterrupt: 42, compBInterrupt: 44, ovfInterrupt: 46, compPortA: port.B.PORT, compPinA: 7, compPinB: 0, externalClockPin: 7 },
  timer16(1, 0x80, 16, 'B', 5, 'B', 6, 'B', 7, 'D', 6),
  { ...timer16(3, 0x90, 31, 'C', 6, 'C', 0, 'C', 0, 'D', 0), compPortB: 0, compPortC: 0, externalClockPort: 0 },
]

function flashHex(hex: string, size: number) {
  const flash = new Uint16Array(size / 2).fill(0xffff)
  const bytes = new Uint8Array(flash.buffer)
  let base = 0
  for (const line of hex.trim().split(/\r?\n/)) {
    if (!line) continue
    if (!/^:(?:[\da-f]{2}){5,}$/i.test(line)) throw new Error('Invalid AVR Intel HEX record')
    const record = Uint8Array.from(line.slice(1).match(/../g)!, (v) => parseInt(v, 16))
    const [length, high, low, type] = record
    if (record.length !== length + 5 || (record.reduce((sum, byte) => sum + byte, 0) & 255)) throw new Error('Invalid AVR Intel HEX checksum or length')
    const address = base + (high << 8) + low
    if (type === 0) {
      if (address + length > size) throw new Error('Firmware exceeds AVR flash')
      bytes.set(record.subarray(4, 4 + length), address)
    } else if (type === 1) return flash
    else if ((type === 2 || type === 4) && length === 2) base = view(record).getUint16(4) * (type === 2 ? 16 : 65536)
    else if (type !== 3 && type !== 5) throw new Error('Unsupported AVR Intel HEX record')
  }
  throw new Error('Missing AVR Intel HEX end record')
}

function elfSymbols(elf: Uint8Array | undefined) {
  const symbols = new Map<string, { start: number; end: number }>()
  if (!elf || elf.length < 52) return symbols
  const whole = view(elf), u32 = (at: number) => whole.getUint32(at, true), u16 = (at: number) => whole.getUint16(at, true), words = new TextDecoder()
  if (whole.getUint32(0) !== 0x7f454c46 || elf[4] !== 1 || elf[5] !== 1 || u16(18) !== 83) return symbols
  const table = u32(32), stride = u16(46), count = u16(48)
  if (stride < 40 || table + stride * count > elf.length) return symbols
  for (let i = 0; i < count; i++) {
    const section = table + i * stride
    if (u32(section + 4) !== 2) continue
    const start = u32(section + 16), size = u32(section + 20)
    const link = u32(section + 24), entry = u32(section + 36)
    if (entry < 16 || link >= count || start + size > elf.length) continue
    const strings = table + link * stride
    const names = u32(strings + 16), end = names + u32(strings + 20)
    if (end > elf.length) continue
    for (let at = start; at + entry <= start + size; at += entry) {
      if ((elf[at + 12] & 15) !== 2 || !u16(at + 14)) continue
      const nameAt = names + u32(at), nameEnd = elf.indexOf(0, nameAt)
      if (nameAt >= end || nameEnd < nameAt || nameEnd >= end) continue
      const address = u32(at + 4), length = u32(at + 8)
      if (length && !(address & 1) && !(length & 1)) symbols.set(words.decode(elf.subarray(nameAt, nameEnd)), { start: address / 2, end: (address + length) / 2 })
    }
  }
  return symbols
}

type Event = { cycles: number; callback: () => void; next: Event | null }
type ClockEvents = { nextClockEvent: Event | null; clockEventPool: Event[] }
type TimerRegisters = { icr: number; highByteTemp: number; divider: number; lastCycle: number; countingUp: boolean; updateDivider: boolean; tcntUpdated: boolean; ocrA: number; ocrB: number; ocrC: number; nextOcrA: number; nextOcrB: number; nextOcrC: number }
type PadPin = { io: string; index: number; gpio: AVRIOPort; state: PinState; level: 0 | 1; duty: number; hz: number; outputs: (() => boolean)[] }

function serial(cpu: CPU, frequency: number, base: number, vector: number, tx: string, hooks: ChipHooks, now: () => Ns) {
  const config = {
    ...usart0Config, UCSRA: base, UCSRB: base + 1, UCSRC: base + 2, UBRRL: base + 4, UBRRH: base + 5, UDR: base + 6,
    rxCompleteInterrupt: vector * 2, dataRegisterEmptyInterrupt: (vector + 1) * 2, txCompleteInterrupt: (vector + 2) * 2,
  }
  const usart = new AVRUSART(cpu, config, frequency)
  const interrupt = (address: number, bit: number, constant = false) => ({ address, flagRegister: base, enableRegister: base + 1, flagMask: bit, enableMask: bit, constant })
  const rx = interrupt(config.rxCompleteInterrupt, 0x80, true)
  const empty = interrupt(config.dataRegisterEmptyInterrupt, 0x20, true)
  const sent = interrupt(config.txCompleteInterrupt, 0x40)
  const waiting: number[] = []
  function receiveNext() {
    if (waiting.length && usart.writeByte(waiting[0])) waiting.shift()
  }
  usart.onRxComplete = receiveNext
  usart.onConfigurationChange = receiveNext
  cpu.writeHooks[base] = (value, old) => {
    cpu.data[base] = (old & 0xfc) | (value & 3)
    cpu.clearInterruptByFlag(sent, value)
    return true
  }
  cpu.writeHooks[base + 1] = (value, old) => {
    cpu.data[base + 1] = value
    if (old & 0x10 && !(value & 0x10)) cpu.clearInterrupt(rx)
    for (const line of [rx, empty, sent]) cpu.updateInterruptEnable(line, value)
    receiveNext()
    return true
  }

  let sending = false
  let buffered: number | undefined
  function transmit(byte: number) {
    sending = true
    const clocks = ((cpu.data[base + 5] << 8 | cpu.data[base + 4]) + 1) * (cpu.data[base] & 2 ? 8 : 16)
    const cycles = clocks * (1 + usart.bitsPerChar + usart.stopBits + Number(usart.parityEnabled))
    const baud = usart.baudRate
    cpu.addClockEvent(() => {
      const next = buffered
      buffered = undefined
      if (next === undefined) {
        sending = false
        cpu.setInterruptFlag(sent)
      } else transmit(next)
      hooks.sent(tx, byte, baud, now())
    }, cycles)
    cpu.setInterruptFlag(empty)
  }
  cpu.writeHooks[config.UDR] = (value) => {
    if (!usart.txEnable) return true
    cpu.clearInterrupt(sent)
    if (!sending) transmit(value)
    else if (buffered === undefined) {
      buffered = value
      cpu.clearInterrupt(empty)
    }
    return true
  }
  return (byte: number) => {
    waiting.push(byte & 255)
    receiveNext()
    return true
  }
}

function buses(cpu: CPU, frequency: number, mega: boolean, leo: boolean, hooks: ChipHooks, now: () => Ns) {
  const twi = new AVRTWI(cpu, { ...twiConfig, twiInterrupt: mega ? 78 : leo ? 72 : twiConfig.twiInterrupt }, frequency)
  const sda = mega ? '20' : leo ? '2' : 'A4', scl = mega ? '21' : leo ? '3' : 'A5'
  const active = new Set<I2CDevice>()
  let device: I2CDevice | undefined
  const after = (bits: number, done: () => void) => cpu.addClockEvent(done, Math.round(bits * frequency / twi.sclFrequency) - 1)
  cpu.writeHooks[twiConfig.TWSR] = (value, old) => {
    cpu.data[twiConfig.TWSR] = (old & 0xf8) | (value & 3)
    return true
  }
  twi.eventHandler = {
    start: () => after(1, () => twi.completeStart()),
    stop: () => after(1, () => {
      for (const selected of active) selected.stop()
      active.clear()
      device = undefined
      twi.completeStop()
    }),
    connectToSlave: (address, write) => after(9, () => {
      const selected = hooks.i2c(sda, scl, address, !write, now())
      device = selected?.start(address, !write) ? selected : undefined
      if (device) active.add(device)
      twi.completeConnect(!!device)
    }),
    writeByte: (value) => after(9, () => twi.completeWrite(device?.write(value) ?? false)),
    readByte: () => after(9, () => twi.completeRead(device?.read() ?? 255)),
  }
  const spi = new AVRSPI(cpu, { ...spiConfig, spiInterrupt: mega || leo ? 48 : spiConfig.spiInterrupt }, frequency)
  const pins = mega ? { sck: '52', mosi: '51', miso: '50' } : leo ? { sck: '15', mosi: '16', miso: '14' } : { sck: '13', mosi: '11', miso: '12' }
  spi.onByte = (byte) => cpu.addClockEvent(() => spi.completeTransfer(hooks.spi(pins, byte, now()) & 255), spi.transferCycles)
  return () => { for (const selected of active) selected.stop() }
}

function timerOutputs(cpu: CPU, config: AVRTimerConfig, capture: [Port, number] | undefined, pads: Map<number, PadPin[]>, frequency: number, watched: () => Set<string>, hooks: ChipHooks, now: () => Ns, publish: (pin: PadPin) => void) {
  const timer = new AVRTimer(cpu, config)
  const regs = timer as unknown as TimerRegisters
  const outputs = [
    [pads.get(config.compPortA)?.[config.compPinA], 6, 'ocrA', 'nextOcrA'],
    [pads.get(config.compPortB)?.[config.compPinB], 4, 'ocrB', 'nextOcrB'],
    [pads.get(config.compPortC)?.[config.compPinC], 2, 'ocrC', 'nextOcrC'],
  ] as const
  let updating = false, pending = false
  for (const [pin, shift, key] of outputs) {
    if (!pin) continue
    pin.outputs.push(() => {
      const mode = timer.WGM, com = (timer.TCCRA >> shift) & 3
      const fast = config.bits === 8 ? mode === 3 || mode === 7 : mode >= 5 && mode <= 7 || mode >= 14
      const phase = config.bits === 8 ? mode === 1 || mode === 5 : mode >= 1 && mode <= 3 || mode >= 8 && mode <= 11
      const top = timer.TOP, divider = config.dividers[timer.CS]
      const hz = frequency / (divider * (fast ? top + 1 : 2 * top))
      if (watched().has(pin.io) || com < 2 || !(fast || phase) || !top || !divider || hz < 200) return false
      if (pin.gpio.pinState(pin.index) >= PinState.Input) return false
      const compare = regs[key]
      let duty = Math.min(1, fast ? (compare + 1) / (top + 1) : compare / top)
      if (com === 3) duty = 1 - duty
      if (pin.hz !== hz || pin.duty !== duty) {
        pin.hz = hz
        pin.duty = duty
        hooks.pwm(pin.io, duty, hz, now())
      }
      return true
    })
  }
  function refresh() {
    for (const [pin] of outputs) if (pin) publish(pin)
  }
  const count = timer.count
  function nextTick() {
    if (!regs.divider) return
    const value = timer.debugTCNT, top = timer.TOP, mode = timer.WGM
    const phase = config.bits === 8 ? mode === 1 || mode === 5 : mode >= 1 && mode <= 3 || mode >= 8 && mode <= 11
    const up = !phase || regs.countingUp
    let ticks = up ? top + Number(!phase) - value : value
    const nextMatch = (compare: number) => up ? compare - value : value - compare
    const a = nextMatch(regs.ocrA), b = nextMatch(regs.ocrB), c = nextMatch(regs.ocrC)
    if (a > 0 && a < ticks) ticks = a
    if (b > 0 && b < ticks) ticks = b
    if (config.OCRC && c > 0 && c < ticks) ticks = c
    if (!phase && !value && ticks === top + 1 && top) ticks = top
    cpu.addClockEvent(timer.count, regs.lastCycle + regs.divider * Math.max(1, ticks) - cpu.cycles)
  }
  timer.count = (reschedule = true, external = false) => {
    const old = config.OCRC ? timer.debugTCNT : 0, dividerChanged = regs.updateDivider
    count(false, external)
    // avr8js services channel C compare matches but omits its Fast PWM bottom edge.
    if (config.OCRC && timer.debugTCNT < old) {
      const mode = timer.WGM, com = (timer.TCCRA >> 2) & 3
      if (com >= 2 && (mode >= 5 && mode <= 7 || mode >= 14)) cpu.gpioByPort[config.compPortC]?.timerOverridePin(config.compPinC, com === 2 ? 2 : 3)
    }
    if (pending && !updating) {
      refresh()
      pending = outputs.some(([pin, , key, next]) => pin && regs[key] !== regs[next])
    }
    if (reschedule) {
      if (dividerChanged) cpu.clearClockEvent(timer.count)
      nextTick()
    }
  }
  for (const address of [config.TCCRA, config.TCCRB, config.OCRA, config.OCRB, config.OCRC, config.ICR, config.TCNT]) {
    if (!address) continue
    const write = cpu.writeHooks[address]
    cpu.writeHooks[address] = (value, old, addr, mask) => {
      updating = true
      if (!regs.updateDivider && !regs.tcntUpdated) timer.count(false)
      const result = write(value, old, addr, mask)
      updating = false
      pending = outputs.some(([pin, , key, next]) => pin && regs[key] !== regs[next])
      refresh()
      if (address !== config.TCCRB && address !== config.TCNT && !regs.updateDivider && !regs.tcntUpdated) {
        cpu.clearClockEvent(timer.count)
        nextTick()
      }
      return result
    }
  }
  const captured = { address: config.captureInterrupt, flagMask: 0x20, enableMask: 0x20, flagRegister: config.TIFR, enableRegister: config.TIMSK }
  if (capture) {
    const [letter, bit] = capture
    let sequence = 0
    cpu.gpioByPort[port[letter].PORT].externalClockListeners[bit] = (level) => {
      const current = ++sequence
      if (level !== !!(timer.TCCRB & 0x40)) return
      const latch = () => {
        if (current !== sequence || [8, 10, 12, 14].includes(timer.WGM)) return
        cpu.readData(config.TCNT)
        regs.icr = timer.debugTCNT
        cpu.setInterruptFlag(captured)
      }
      if (timer.TCCRB & 0x80) cpu.addClockEvent(latch, 4)
      else latch()
    }
    cpu.readHooks[config.ICR] = () => {
      regs.highByteTemp = regs.icr >> 8
      return regs.icr & 255
    }
    cpu.readHooks[config.ICR + 1] = () => regs.highByteTemp
  }
  const interrupts = [
    [config.ovfInterrupt, config.TOV, config.TOIE], [config.compAInterrupt, config.OCFA, config.OCIEA],
    [config.compBInterrupt, config.OCFB, config.OCIEB], [config.compCInterrupt, config.OCFC, config.OCIEC],
  ].filter(([address]) => address).map(([address, flagMask, enableMask]) => ({ address, flagMask, enableMask, flagRegister: config.TIFR, enableRegister: config.TIMSK }))
  if (capture) interrupts.push(captured)
  cpu.writeHooks[config.TIFR] = (value, _, __, mask) => {
    for (const line of interrupts) cpu.clearInterruptByFlag(line, value & mask)
    return true
  }
  cpu.writeHooks[config.TIMSK] = (value) => {
    for (const line of interrupts) cpu.updateInterruptEnable(line, value)
  }
  return timer
}

function adcFor(cpu: CPU, mega: boolean, leo: boolean, tiny: boolean, high: number) {
  const channels = new Map<string, number>()
  const mux: ADCMuxConfiguration = {}
  const numbers = leo ? [7, 6, 5, 4, 1, 0, 8, 10, 11, 12, 13, 9] : Array.from({ length: mega ? 16 : 8 }, (_, i) => i)
  for (const [i, channel] of numbers.entries()) {
    channels.set('A' + i, channel)
    if (leo && i >= 6) channels.set(['4', '6', '8', '9', '10', '12'][i - 6], channel)
    mux[channel < 8 ? channel : 0x20 + channel - 8] = { type: ADCMuxInputType.SingleEnded, channel }
  }
  if (tiny) {
    channels.clear()
    for (const [channel, io] of ['5', '2', '4', '3'].entries()) channels.set(io, channel)
  }
  const config: ADCConfig = tiny ? {
    ...adcConfig, ADMUX: 0x27, ADCSRA: 0x26, ADCSRB: 0x23, ADCL: 0x24, ADCH: 0x25, DIDR0: 0x34,
    adcInterrupt: 8, numChannels: 4, muxInputMask: 0xf,
    muxChannels: { 0: mux[0], 1: mux[1], 2: mux[2], 3: mux[3], 12: { type: ADCMuxInputType.Constant, voltage: 1.1 }, 13: { type: ADCMuxInputType.Constant, voltage: 0 } },
    adcReferences: [ADCReference.AVCC, ADCReference.AREF, ADCReference.Internal1V1, ADCReference.Reserved],
  } : mega || leo ? {
    ...adcConfig, adcInterrupt: 58, muxInputMask: 0x3f, numChannels: mega ? 16 : 14,
    muxChannels: { ...mux, 30: { type: ADCMuxInputType.Constant, voltage: 1.1 }, 31: { type: ADCMuxInputType.Constant, voltage: 0 } },
    adcReferences: [ADCReference.AREF, ADCReference.AVCC, mega ? ADCReference.Internal1V1 : ADCReference.Reserved, ADCReference.Internal2V56],
  } : adcConfig
  const adc = new AVRADC(cpu, config)
  adc.avcc = adc.aref = high
  return { adc, channels }
}

// Verify the instructions before folding the register-only tail of micros(). Clock events always split the block.
function pollingLoop(flash: Uint16Array, symbols: ReturnType<typeof elfSymbols>, shifts: number) {
  const matches = (pc: number, words: number[]) => words.every((word, i) => flash[pc + i] === word)
  const tail = [0x2fba, 0x2fa9, 0x2f98, 0x2788, 0x01bc, 0x01cd, 0x0f62, 0x1d71, 0x1d81, 0x1d91,
    0xe040 | shifts, 0x0f66, 0x1f77, 0x1f88, 0x1f99, 0x954a, 0xf7d1, 0x9508]
  const head = [0xb526, 0x9ba8, 0xc005, 0x3f2f, 0xf019, 0x9601, 0x1da1, 0x1db1, 0xbf3f]
  const micros = symbols.get('micros'), start = micros ? micros.start + 19 : 19
  let at = -1
  for (let pc = start; pc >= 19 && pc < (micros ? start + 1 : flash.length); pc++) {
    if (flash[pc] === tail[0] && matches(pc, tail) && matches(pc - head.length, head)) {
      at = pc
      break
    }
  }
  const waits = new Uint8Array(flash.length)
  if (at < 0) return { at, waits, cycles: 0, counter: undefined }
  const startMicros = at - 19
  const counter = flash[startMicros + 3]
  const prefix = [0xb73f, 0x94f8, 0x9180, counter, 0x9190, counter + 1, 0x91a0, counter + 2, 0x91b0, counter + 3]
  const check = [0x940e, startMicros, 0x1968, 0x0979, 0x098a, 0x099b, 0x3e68, 0x4073, 0x0581, 0x0591, 0xf3a8]
  const delays = [...symbols].filter(([name]) => /^delay(?:\.|$)/.test(name)).map(([, range]) => range)
  for (const { start, end } of delays.length ? delays : [{ start: 0, end: flash.length }]) {
    for (let pc = start; pc + check.length <= end; pc++) {
      if (flash[pc] === check[0] && matches(pc, check)) waits[pc] = 1
    }
  }
  return { at, waits, cycles: 10 + shifts * 7, counter: matches(startMicros, prefix) ? counter : undefined }
}

function finishMicros(cpu: CPU, shifts: number, cycles: number) {
  const data = cpu.data
  const ticks = (data[26] << 24) | (data[25] << 16) | (data[24] << 8) | data[18]
  data[27] = data[26]
  data[26] = data[25]
  data[20] = 0
  cpu.dataView.setUint32(22, ticks << shifts, true)
  data[95] = (data[95] & 0xc0) | ((ticks >>> (32 - shifts)) & 1) | (((ticks >>> (25 - shifts)) & 1) << 5) | 2
  cpu.cycles += cycles
  cpu.pc += 17
}

function pollMillis(cpu: CPU) {
  const data = cpu.data, view = cpu.dataView
  const elapsed = (view.getUint32(22, true) - view.getUint32(8, true)) >>> 0
  view.setUint32(22, elapsed, true)
  data[23] -= 3 + Number((elapsed & 255) < 232)
  const high = elapsed >>> 24
  const borrow = (elapsed & 0xffffff) < 1000 ? 1 : 0
  const result = high - borrow
  const negative = (result >> 7) & 1, overflow = ((high & (high ^ result)) >> 7) & 1
  // Match avr8js's CPC flags, including its half-carry calculation.
  data[95] = (data[95] & 0xc0) | ((result & ~high & 1) << 5) | ((negative ^ overflow) << 4) |
    (overflow << 3) | (negative << 2) | (elapsed === 1000 ? 2 : 0) | (elapsed < 1000 ? 1 : 0)
  cpu.cycles += elapsed < 1000 ? 10 : 9
  cpu.pc += elapsed < 1000 ? -2 : 9
}

export const avr: MakeChip = async (program, part, hooks) => {
  const mega = part.chip?.name === 'ATmega2560' || program.fqbn.split(':')[2] === 'mega'
  const leo = part.chip?.name === 'ATmega32U4' || program.fqbn.split(':')[2] === 'leonardo'
  const tiny = part.chip?.name === 'ATtiny85'
  const watchdog = tiny ? tinyWatchdog : watchdogConfig
  const pro = part.id === 'arduino-pro-mini' || program.fqbn.includes('8MHzatmega328')
  const frequency = pro ? 8_000_000 : 16_000_000, cycleNs = 1e9 / frequency, high = pro ? 3.3 : 5
  const files = filesOf(program), names = Object.keys(files).sort()
  const file = names.find((name) => name.endsWith('.ino.hex')) ?? names.find((name) => name.endsWith('.hex') && !name.endsWith('.with_bootloader.hex'))
  if (!file) throw new Error('The build left no program for this board. Compile the sketch again.')
  const hex = new TextDecoder().decode(files[file]), elf = files[file.replace(/\.hex$/, '.elf')]
  const flash = flashHex(hex, tiny ? 8192 : mega ? 262144 : 32768)
  const shifts = pro ? 3 : 2
  const poll = pollingLoop(flash, elfSymbols(elf), shifts)
  const eeprom = new EEPROMMemoryBackend(tiny ? 512 : mega ? 4096 : 1024)
  eeprom.memory.fill(255)
  const visible = new Set(Object.values(part.pins).map((pin) => pin.io))
  const digital = new Map<string, 0 | 1>(), volts = new Map<string, number>()
  const inputs = new Map<number, [string, 0 | 1][]>()
  let cpu: CPU, events: ClockEvents, timer0: AVRTimer
  let pins: Map<string, PadPin>, uart: Map<string, (byte: number) => boolean>, analog: ReturnType<typeof adcFor>
  let watched = new Set<string>(), sleeping = false, deferInterrupt = false, watchdogReset = false, ended = false, idleCycles = 0
  const turned = new Map<number, number>()
  let closeBuses: (() => void) | undefined
  const now = () => Math.round(cpu.cycles * cycleNs)

  function publish(pin: PadPin) {
    for (const pwm of pin.outputs) if (pwm()) return
    const state = pin.gpio.pinState(pin.index), output = state < PinState.Input
    const level = output ? (state as 0 | 1) : (digital.get(pin.io) ?? 0)
    if (pin.state === state && (output ? pin.level === level : true) && !pin.hz) return
    pin.hz = 0
    pin.state = state
    pin.level = level
    hooks.pad(pin.io, { does: output ? 'out' : state === PinState.InputPullUp ? 'up' : 'in', level }, now())
  }

  function setInput(io: string, level: 0 | 1) {
    const pin = pins.get(io)
    if (pin) {
      digital.set(io, level)
      pin.gpio.setPin(pin.index, level === 1)
    }
  }
  function schedule(at: number, levels: [string, 0 | 1][]) {
    cpu.addClockEvent(() => {
      inputs.delete(at)
      for (const [io, level] of levels) setInput(io, level)
    }, at - cpu.cycles)
  }

  function boot(cycles: number, cause: number, wdt = 0) {
    closeBuses?.()
    const previous = pins
    const memory = cpu?.data, ramStart = tiny ? 0x60 : mega ? 0x200 : 0x100
    cpu = new CPU(flash, tiny ? 0x260 - 0x100 : mega ? 8192 + 0x100 : leo ? 2560 : 2048)
    if (memory) cpu.data.set(memory.subarray(ramStart), ramStart)
    cpu.cycles = cycles
    events = cpu as unknown as ClockEvents
    const clock = new AVRClock(cpu, frequency, tiny ? { CLKPR: 0x46 } : undefined)
    cpu.reset = () => { watchdogReset = true }
    new AVRWatchdog(cpu, { ...watchdog, watchdogInterrupt: mega || leo ? 24 : watchdog.watchdogInterrupt }, clock)
    cpu.data[watchdog.MCUSR] = cause
    if (wdt) {
      cpu.writeData(watchdog.WDTCSR, 0x18)
      cpu.writeData(watchdog.WDTCSR, wdt)
    }
    new AVREEPROM(cpu, eeprom, {
      ...(tiny ? tinyEeprom : eepromConfig),
      eepromReadyInterrupt: tiny ? tinyEeprom.eepromReadyInterrupt : mega || leo ? 60 : eepromConfig.eepromReadyInterrupt,
      eraseCycles: eepromConfig.eraseCycles * frequency / 16_000_000, writeCycles: eepromConfig.writeCycles * frequency / 16_000_000,
    })
    pins = new Map()
    const pads = new Map<number, PadPin[]>()
    for (const [letter, labels, config = port[letter]] of tiny ? tinyPorts : mega ? megaPorts : leo ? leoPorts : smallPorts) {
      const gpio = new AVRIOPort(cpu, config), onPort: PadPin[] = []
      for (const [index, io] of labels.split(' ').entries()) {
        if (!visible.has(io)) continue
        const old = previous?.get(io)
        const pin = { io, index, gpio, state: old?.state ?? PinState.Input, level: old?.level ?? 0, hz: old?.hz ?? 0, duty: old?.duty ?? 0, outputs: [] }
        pins.set(io, pin)
        onPort[index] = pin
      }
      pads.set(config.PORT, onPort)
      gpio.addListener(() => { for (const pin of onPort) if (pin) publish(pin) })
    }
    for (const [io, level] of digital) setInput(io, level)
    const timers = tiny ? [tinyTimer0] : mega ? megaTimers : leo ? leoTimers : [timer0Config, timer1Config, timer2Config]
    const capture: ([Port, number] | undefined)[] = tiny ? [] : mega ? [undefined, ['D', 4], undefined, ['E', 7], ['L', 0], ['L', 1]] : leo ? [undefined, ['D', 4], ['C', 7]] : [undefined, ['B', 0]]
    for (const [i, config] of timers.entries()) {
      const timer = timerOutputs(cpu, config, capture[i], pads, frequency, () => watched, hooks, now, publish)
      if (!i) timer0 = timer
    }
    if (tiny) tinyTimer1(cpu, cpu.gpioByPort[tinyPort.PORT])
    analog = adcFor(cpu, mega, leo, tiny, high)
    for (const [io, value] of volts) {
      const channel = analog.channels.get(io)
      if (channel !== undefined) analog.adc.channelValues[channel] = value
    }
    uart = new Map()
    const uarts: [string, string, number, number][] = tiny ? [] : mega ?
      [['0', '1', 0xc0, 25], ['19', '18', 0xc8, 36], ['17', '16', 0xd0, 51], ['15', '14', 0x130, 54]] :
      leo ? [['0', '1', 0xc8, 25]] : [['0', '1', 0xc0, 18]]
    for (const [rx, tx, base, vector] of uarts) uart.set(rx, serial(cpu, frequency, base, vector, tx, hooks, now))
    closeBuses = tiny ? undefined : buses(cpu, frequency, mega, leo, hooks, now)
    if (leo) {
      // The core waits for the PLL to lock before setup() even if its sketch never opens USB.
      cpu.readHooks[0x49] = () => cpu.data[0x49] | (cpu.data[0x49] & 2 ? 1 : 0)
    }
    sleeping = false
    deferInterrupt = false
    watchdogReset = false
    for (const [at, levels] of inputs) {
      if (at > cycles) schedule(at, levels)
      else {
        inputs.delete(at)
        for (const [io, level] of levels) setInput(io, level)
      }
    }
    for (const pin of pins.values()) publish(pin)
  }

  function runEvents(boundary: number) {
    let event = events.nextClockEvent
    while (event && event.cycles <= boundary) {
      events.nextClockEvent = event.next
      cpu.cycles = event.cycles
      event.callback()
      if (watchdogReset) {
        boot(cpu.cycles, 8, cpu.data[watchdog.WDTCSR] & 0x2f)
        return
      }
      if (events.clockEventPool.length < 10) events.clockEventPool.push(event)
      event = events.nextClockEvent
    }
    cpu.cycles = boundary
  }

  function set(io: string, level: 0 | 1, at?: Ns) {
    if (!pins.has(io) || ended) return
    if (at === undefined || at <= now()) {
      setInput(io, level)
      return
    }
    const cycle = Math.ceil(at / cycleNs)
    const existing = inputs.get(cycle)
    if (existing) existing.push([io, level])
    else {
      const levels: [string, 0 | 1][] = [[io, level]]
      inputs.set(cycle, levels)
      schedule(cycle, levels)
    }
  }

  boot(0, 1)
  if (tiny) hooks.said('note', 'ATtiny85 simulation supports GPIO, ADC, PWM and EEPROM. USB, USI and the Timer1 PLL clock require hardware.')
  if (leo) hooks.said('note', 'Leonardo USB Serial and high-speed Timer4 are unavailable. Serial1 uses pins 0 and 1.')

  let pollStart = -1, pollBranch = -1
  const pollCycles = poll.cycles + (mega ? 35 : 33)
  function skipPolls(target: number) {
    const at = cpu.cycles
    // Leave one whole poll to reproduce the registers and stack at the jump destination.
    const next = Math.min(target, (events.nextClockEvent?.cycles ?? Infinity) - 1)
    const count = poll.counter
    if (next - at < pollCycles * 2 || count === undefined || count < (mega ? 0x200 : 0x100) || count + 4 > cpu.data.length ||
        cpu.SP < (mega ? 0x203 : 0x103) || cpu.SP >= cpu.data.length || cpu.nextInterrupt >= 0 ||
        !cpu.interruptsEnabled || cpu.data[1] !== 0 || timer0.WGM !== 3 || timer0.CS !== 3 || cpu.data[0x35] & 1) return
    timer0.count(false)
    const micros = ((cpu.dataView.getUint32(count, true) << 8) | timer0.debugTCNT) << shifts
    const elapsed = (micros - cpu.dataView.getUint32(8, true)) >>> 0
    const safe = at + (1000 - elapsed - (1 << shifts)) * (frequency / 1e6)
    const cycles = (Math.floor((Math.min(next, safe) - at) / pollCycles) - 1) * pollCycles
    if (cycles > 0) {
      cpu.cycles += cycles
      idleCycles += cycles
      cpu.data[95] = (cpu.SREG & 0xc0) | 0x35
    }
  }
  function interrupt() {
    const waking = sleeping
    sleeping = false
    pollStart = -1
    pollBranch = -1
    if (cpu.interruptsEnabled) {
      cpu.tick()
      cpu.cycles += cpu.pc22Bits ? 3 : 2
    }
    if (waking) cpu.cycles += 4
    if (events.nextClockEvent && events.nextClockEvent.cycles <= cpu.cycles) runEvents(cpu.cycles)
  }
  return {
    high,
    get now() { return now() },
    get idle() { return cpu.cycles ? idleCycles / cpu.cycles : 0 },
    run(until) {
      if (ended) return
      const target = Math.ceil(until / cycleNs)
      if (!sleeping && !deferInterrupt && cpu.cycles < target && cpu.nextInterrupt >= 0 && cpu.interruptsEnabled) interrupt()
      while (cpu.cycles < target) {
        const step = cpu
        if (sleeping) {
          if (step.nextInterrupt < 0) {
            const stop = Math.min(target, events.nextClockEvent?.cycles ?? target)
            idleCycles += stop - step.cycles
            runEvents(stop)
            if (cpu !== step || step.nextInterrupt < 0) continue
          }
          interrupt()
          continue
        }
        const pc = step.pc
        if (!tiny && poll.waits[pc]) {
          skipPolls(target)
          pollStart = step.cycles
          pollBranch = pc + 10
        }
        const cycles = step.cycles, opcode = step.progMem[pc]
        deferInterrupt = opcode === 0x9478 || opcode === 0x9518
        if (opcode === 0x9588 && (tiny ? step.data[0x55] & 32 : step.data[0x53] & 1)) sleeping = true
        if (!tiny && pc === poll.at && step.nextInterrupt < 0 && step.data[1] === 0 && Math.min(target, events.nextClockEvent?.cycles ?? target) >= cycles + poll.cycles) {
          finishMicros(step, shifts, poll.cycles)
        } else if (pc === pollBranch - 8 && step.nextInterrupt < 0 && step.data[1] === 0 && Math.min(target, events.nextClockEvent?.cycles ?? target) >= cycles + 10) {
          pollMillis(step)
          if (step.pc === pc - 2) idleCycles += step.cycles - pollStart
        } else {
          avrInstruction(step)
          if (pc === pollBranch && step.pc === pc - 10) idleCycles += step.cycles - pollStart
        }
        if (events.nextClockEvent && events.nextClockEvent.cycles <= step.cycles) runEvents(step.cycles)
        if (cpu !== step) {
          pollStart = -1
          pollBranch = -1
          continue
        }
        if (!deferInterrupt && step.nextInterrupt >= 0 && (sleeping || step.interruptsEnabled)) interrupt()
      }
    },
    set,
    wave(io, steps, at = now()) {
      for (const [level, duration] of steps) {
        set(io, level, at)
        at += duration
      }
    },
    analog(io, value) {
      const channel = analog.channels.get(io)
      if (channel === undefined || !visible.has(io)) return
      volts.set(io, value)
      analog.adc.channelValues[channel] = value
    },
    receive(io, byte) { return !ended && (uart.get(io)?.(byte) ?? false) },
    watch(ios) {
      watched = new Set(ios)
      for (const pin of pins.values()) publish(pin)
    },
    numbers() {
      const at = program.loops
      if (!at) return []
      // Written again each time, because a reset clears the memory.
      let bits = 0
      for (const [slot, value] of turned) {
        cpu.dataView.setFloat32((at.set & 0xffff) + slot * 4, value, true)
        bits += 2 ** slot
      }
      if (bits) cpu.dataView.setUint32(at.bits & 0xffff, bits, true)
      return Array.from({ length: at.count }, (_, n) => cpu.dataView.getFloat32((at.seen & 0xffff) + n * 4, true))
    },
    turn: (slot, value) => void turned.set(slot, value),
    reset() {
      if (ended) return
      pollStart = -1
      pollBranch = -1
      boot(cpu.cycles, 2)
    },
    end() {
      ended = true
      inputs.clear()
      closeBuses?.()
      closeBuses = undefined
      events.nextClockEvent = null
    },
  }
}
