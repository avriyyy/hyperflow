import type { AVRIOPort, CPU } from 'avr8js'

// AVRIOPort's internal timer override modes.
const PinOverrideMode = { None: 0, Enable: 1, Set: 2, Clear: 3, Toggle: 4 } as const

const TCNT1 = 0x4f, TCCR1 = 0x50, GTCCR = 0x4c, OCR1C = 0x4d, TIFR = 0x58, TIMSK = 0x59
const interrupt = (address: number, mask: number) => ({
  address, flagRegister: TIFR, flagMask: mask, enableRegister: TIMSK, enableMask: mask,
})
const overflow = interrupt(4, 4)
const channels = [
  { control: TCCR1, compare: 0x4e, pin: 1, match: interrupt(3, 64) },
  { control: GTCCR, compare: 0x4b, pin: 4, match: interrupt(9, 32) },
]

// The Digistump Arduino core uses Timer1 for millis(). Schedule its next
// compare or rollover so prescaled clocks do not cost one event per tick.
export function tinyTimer1(cpu: CPU, port: AVRIOPort) {
  const data = cpu.data
  let count = 0, since = cpu.cycles, divider = 0
  const pwm = (control: number) => !!(data[control] & 64)
  const mode = (control: number) => (data[control] >> 4) & 3
  const period = () => (data[TCCR1] & 128 || pwm(TCCR1) || pwm(GTCCR) ? data[OCR1C] : 255) + 1
  const distance = (to: number) => to > count ? to - count : period() - count + to

  function schedule() {
    if (!divider) return
    const top = period()
    const ticks = Math.min(top - count, ...channels.map(({ compare }) => data[compare] < top ? distance(data[compare]) : Infinity))
    cpu.addClockEvent(tick, since + ticks * divider - cpu.cycles)
  }
  function advance() {
    if (!divider) return
    const ticks = Math.floor((cpu.cycles - since) / divider)
    if (!ticks) return
    since += ticks * divider
    count = (count + ticks) % period()
  }
  function tick() {
    advance()
    const rollover = count === 0
    if (rollover && (period() === 256 || pwm(TCCR1) || pwm(GTCCR))) cpu.setInterruptFlag(overflow)
    for (const channel of channels) {
      const { control, compare, pin, match } = channel
      const matched = count === data[compare]
      if (matched) cpu.setInterruptFlag(match)
      const output = mode(control)
      if (pwm(control) && output >= 2) {
        if (matched || rollover) {
          const high = matched ? output === 3 : output === 2
          port.timerOverridePin(pin, high ? PinOverrideMode.Set : PinOverrideMode.Clear)
        }
      } else if (matched && output) {
        port.timerOverridePin(pin, [PinOverrideMode.None, PinOverrideMode.Toggle, PinOverrideMode.Clear, PinOverrideMode.Set][output])
      }
    }
    schedule()
  }

  cpu.readHooks[TCNT1] = () => (advance(), count)
  for (const register of [TCCR1, GTCCR, OCR1C, TCNT1, ...channels.map(({ compare }) => compare)]) {
    cpu.writeHooks[register] = (value, old) => {
      cpu.clearClockEvent(tick)
      advance()
      if (register === TCNT1) count = value
      data[register] = register === GTCCR ? value & ~2 : value
      count %= period()
      if (register === TCCR1 || (register === GTCCR && value & 2)) {
        const clock = data[TCCR1] & 15
        divider = clock ? 2 ** (clock - 1) : 0
        since = cpu.cycles
      }
      for (const { control, pin } of channels) if (register === control && (value & 48) !== (old & 48))
        port.timerOverridePin(pin, value & 48 ? PinOverrideMode.Enable : PinOverrideMode.None)
      schedule()
      return true
    }
  }
  const timer0Flags = cpu.writeHooks[TIFR]
  cpu.writeHooks[TIFR] = (value, old, addr, mask) => {
    timer0Flags?.(value, old, addr, mask)
    data[TIFR] = old & ~value
    for (const flag of [overflow, ...channels.map(({ match }) => match)]) cpu.clearInterruptByFlag(flag, value)
    return true
  }
  const timer0Mask = cpu.writeHooks[TIMSK]
  cpu.writeHooks[TIMSK] = (value, old, addr, mask) => {
    timer0Mask?.(value, old, addr, mask)
    for (const flag of [overflow, ...channels.map(({ match }) => match)]) cpu.updateInterruptEnable(flag, value)
  }
}
