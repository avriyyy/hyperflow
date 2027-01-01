import { ms, second, us, type Element, type Models, type PartCtx } from '../types'
import { clamp, colors, num, switchTo } from './help'

const momentary = (a: string, b: string, nc?: string): Models[string] => ({
  inside: () => [switchTo('no', a, b), ...(nc ? [switchTo('nc', a, nc, true)] : [])],
  start: (on) => ({
    press(name, down) {
      on.put('no', { closed: down })
      if (nc) on.put('nc', { closed: !down })
      on.show({ press: { [name]: down } })
    },
  }),
})
const toggle = (a: string, b: string, c?: string): Models[string] => ({
  inside: () => [switchTo('a', a, b, !!c), ...(c ? [switchTo('b', a, c)] : [])],
  start(on) {
    let state = false, held = false
    return {
      press(name, down) {
        if (down && !held) {
          state = !state
          on.put('a', { closed: c ? !state : state })
          if (c) on.put('b', { closed: state })
          on.show({ press: { [name]: state } })
        }
        held = down
      },
    }
  },
})
const ntc = (temperature: number) => 10_000 * Math.exp(3950 * (1 / (temperature + 273.15) - 1 / 298.15))
const lm35 = (on: PartCtx) => Math.max(0, num(on.feel('temperature'), 25) * 0.01)
const gates = (count: number, operation: (a: number, b: number) => number, unary = false): Models[string] => ({
  start(on) {
    const outputs: (number | null | undefined)[] = Array(count).fill(undefined)
    const update = (i: number) => {
      const a = on.level(`${i + 1}A`), b = unary ? 0 : on.level(`${i + 1}B`)
      const value = on.powered() ? operation(a, b) as 0 | 1 : null
      if (outputs[i] === value) return
      outputs[i] = value
      on.drive(`${i + 1}Y`, value)
    }
    for (let i = 0; i < count; i++) {
      on.watch(`${i + 1}A`, () => update(i))
      if (!unary) on.watch(`${i + 1}B`, () => update(i))
    }
    return { tick() { for (let i = 0; i < count; i++) update(i) } }
  },
})
type Level = 0 | 1
const bit = (value: boolean | number): Level => value ? 1 : 0
const resistor = (id: string, a: string, b: string, ohms: number): Element => ({ id, is: 'resistor', a, b, ohms })
const feelNumber = (on: PartCtx, name: string) => num(on.feel(name))
const percent = (on: PartCtx, name: string) => clamp(feelNumber(on, name) / 100)
const selected = (on: PartCtx, name: string) => on.feel(name) === '1' || on.feel(name) === 1
const output = (on: PartCtx, pin: string) => {
  let last: Level | null | undefined
  return (value: Level | null) => {
    if (value === last) return
    last = value
    on.drive(pin, value)
  }
}
const analog = (on: PartCtx, pin: string) => {
  let last: number | null | undefined
  return (value: number | null) => {
    if (value === last) return
    last = value
    if (value === null) on.drive(pin, null)
    else on.analog(pin, value)
  }
}
const read = (on: PartCtx, pin: string, supply = 'VCC') => bit(on.volts(pin) > on.volts(supply) / 2)
const watch = (on: PartCtx, pins: string[], update: () => void) => {
  for (const pin of pins) on.watch(pin, update)
}
const half = (on: PartCtx, pin: string, action: (level: Level) => void, supply = 'VCC') => {
  let last: Level = 0
  const update = () => {
    const level = read(on, pin, supply)
    if (level === last) return
    last = level
    action(level)
  }
  on.watch(pin, update)
  return update
}
const track = (id: string, a: string, w: string, b: string, f: number) => [
  resistor(id + 'low', a, w, Math.max(1, 10_000 * f)),
  resistor(id + 'high', w, b, Math.max(1, 10_000 * (1 - f))),
]
const moveTrack = (on: PartCtx, id: string, f: number) => {
  on.put(id + 'low', { ohms: Math.max(1, 10_000 * f) })
  on.put(id + 'high', { ohms: Math.max(1, 10_000 * (1 - f)) })
}
const slider = (turn: boolean): Models[string] => ({
  inside: (_set, feel) => track('track', '1', '2', '3', clamp(num(feel('turn'), 50) / 100)),
  start(on) {
    const move = () => {
      const f = percent(on, 'turn')
      moveTrack(on, 'track', f)
      on.show({ ...(turn ? { turn: 270 * f - 135 } : {}), label: Math.round(f * 100) + ' %' })
    }
    return { feels: move }
  },
})
const keyMatrix = (rows: string[]): Models[string] => {
  const keys = rows.join('')
  const names = [...keys].map((key) => 'key-' + (key === '*' ? 'star' : key === '#' ? 'hash' : key))
  return {
    inside: () => names.map((name, i) => switchTo(name, 'R' + (1 + Math.floor(i / rows[0].length)), 'C' + (1 + i % rows[0].length))),
    start(on) {
      const held: Record<string, boolean> = {}
      return {
        press(name, down) {
          const key = names[/^\d+$/.test(name) ? Number(name) : names.indexOf(name)]
          if (!key || Boolean(held[key]) === down) return
          on.put(key, { closed: down })
          held[key] = down
          on.show({ press: { ...held } })
        },
      }
    },
  }
}

const joystick: Models[string] = {
  inside: (_set, feel) => [
    ...track('x', 'GND', 'VRx', '+5V', clamp((num(feel('x')) + 100) / 200)),
    ...track('y', 'GND', 'VRy', '+5V', clamp((num(feel('y')) + 100) / 200)),
    switchTo('push', 'SW', 'GND'),
  ],
  start: (on) => ({
    feels(axis) {
      if (axis === 'x' || axis === 'y') moveTrack(on, axis, clamp((feelNumber(on, axis) + 100) / 200))
    },
    press(name, down) {
      if (name !== 'cap' && name !== '0') return
      on.put('push', { closed: down })
      on.show({ press: { cap: down } })
    },
  }),
}
const encoder: Models[string] = {
  inside: () => [
    resistor('clk', '+', 'CLK', 10_000), resistor('dt', '+', 'DT', 10_000),
    switchTo('clock', 'CLK', 'GND'), switchTo('data', 'DT', 'GND'), switchTo('push', 'SW', 'GND'),
  ],
  start(on) {
    let destination = Math.round(feelNumber(on, 'turn')), position = destination, phase = 0, direction = 0
    return {
      tick() {
        if (!on.powered()) {
          if (phase) {
            on.put('clock', { closed: false })
            on.put('data', { closed: false })
          }
          position = destination
          phase = 0
          return
        }
        if (!phase) direction = Math.sign(destination - position)
        if (!direction) return
        const first = direction > 0 ? 'clock' : 'data', second = direction > 0 ? 'data' : 'clock'
        if (phase === 0 || phase === 2) on.put(first, { closed: phase === 0 })
        else on.put(second, { closed: phase === 1 })
        phase = (phase + 1) % 4
        if (!phase) {
          position += direction
          on.show({ turn: 18 * position, label: position + ' clicks' })
        }
      },
      feels(name) {
        if (name === 'turn') destination = Math.round(feelNumber(on, name))
      },
      press(name, down) {
        if (name === 'shaft' || name === '0') on.put('push', { closed: down })
      },
    }
  },
}

type IrListener = (command: number, repeat: boolean) => void
// The host shares its clock function among all contexts on the same bench.
const infrared = new WeakMap<PartCtx['now'], IrListener[]>()
const receivers = (on: PartCtx) => {
  const listeners = infrared.get(on.now) ?? []
  infrared.set(on.now, listeners)
  return listeners
}
const commands = [0x45, 0x46, 0x47, 0x44, 0x40, 0x43, 0x07, 0x15, 0x09, 0x16, 0x19, 0x0d, 0x0c, 0x18, 0x5e, 0x08, 0x1c, 0x5a, 0x42, 0x52, 0x4a]
const irRemote: Models[string] = {
  start(on) {
    const listeners = receivers(on)
    let held = -1, next = 0, lamp = false
    const send = (repeat: boolean) => {
      for (const receive of listeners) receive(commands[held], repeat)
      if (!lamp) on.show({ light: { ir: { on: 1, color: colors.red } }, air: 'sends' })
      lamp = true
      next = on.now() + 110 * ms
    }
    return {
      tick() {
        if (held >= 0 && on.now() >= next) send(true)
        else if (lamp && on.now() >= next - 42 * ms) {
          lamp = false
          on.show({ light: { ir: { on: 0 } }, air: undefined })
        }
      },
      press(name, down) {
        const key = /^(?:key-)?(\d+)$/.exec(name)
        if (!key || commands[Number(key[1])] === undefined) return
        const at = Number(key[1])
        if (down && held !== at) {
          const before = held
          held = at
          on.show({ press: { ...(before < 0 ? {} : { ['key-' + before]: false }), ['key-' + at]: true } })
          send(false)
        } else if (!down && held === at) {
          held = -1
          on.show({ press: { ['key-' + at]: false } })
        }
      },
    }
  },
}
const irReceiver: Models[string] = {
  start(on) {
    const out = output(on, 'OUT')
    let busy = 0
    receivers(on).push((command, repeat) => {
      if (!on.powered() || on.now() < busy) return
      const steps: [Level, number][] = [[0, 9000 * us], [1, (repeat ? 2250 : 4500) * us]]
      if (!repeat) for (const byte of [0, 255, command, command ^ 255])
        for (let i = 0; i < 8; i++) steps.push([0, 562 * us], [1, (byte & (1 << i) ? 1687 : 562) * us])
      steps.push([0, 562 * us], [1, 562 * us])
      busy = on.now() + steps.reduce((duration, step) => duration + step[1], 0)
      on.wave('OUT', steps)
    })
    return { tick() { out(on.powered() ? 1 : null) } }
  },
}

type Sensor = {
  feel: string
  analog?: [pin: string, volts: (value: number, supply: number) => number]
  digital?: [pin: string, active: (value: number) => boolean, mode?: 'high' | 'sink']
  lamp?: string
}
const sensor = ({ feel, analog: a, digital: d, lamp = 'out' }: Sensor): Models[string] => ({
  start(on) {
    const writeAnalog = a && analog(on, a[0]), writeDigital = d && output(on, d[0])
    let value = NaN, supply = NaN, power = false, active = false
    const update = () => {
      const powered = on.powered(), volts = powered ? on.volts('VCC') : 0, sample = feelNumber(on, feel)
      if (sample === value && volts === supply && powered === power) return
      const hit = powered && !!d?.[1](sample)
      if (powered !== power || hit !== active || Number.isNaN(value)) on.show({
        light: { power: { on: bit(powered), color: colors.red }, [lamp]: { on: bit(hit), color: colors.green } },
      })
      value = sample
      supply = volts
      power = powered
      active = hit
      if (a) writeAnalog!(powered ? clamp(a[1](sample, volts), 0, volts) : null)
      if (d) writeDigital!(!powered || (d[2] === 'sink' && !hit) ? null : bit(hit === (d[2] === 'high')))
    }
    return { tick: update, feels: update }
  },
})
const fraction = (v: number, full: number) => clamp(v / full)
const wet = (value: number, supply: number) => supply * (1 - fraction(value, 100))
const ratio = (value: number, supply: number) => supply * fraction(value, 100)
const above = (threshold: number) => (value: number) => value >= threshold
const below = (threshold: number) => (value: number) => value <= threshold
const lightDivider = (lux: number, supply: number) => supply / (1 + 1.2 * (10 / Math.max(lux, 0.1)) ** 0.7)
const mqDivider = (reference: number, exponent: number, load: number) => (ppm: number, supply: number) =>
  supply * load / (load + (Math.max(1, ppm) / reference) ** exponent)
const tdsVolts = (ppm: number) => {
  let lo = 0, hi = 2.3
  for (let i = 0; i < 18; i++) {
    const v = (lo + hi) / 2
    if ((133.42 * v ** 3 - 255.86 * v ** 2 + 857.39 * v) * 0.5 < ppm) lo = v
    else hi = v
  }
  return (lo + hi) / 2
}
const turbidityVolts = (ntu: number) => (5742.3 + Math.sqrt(Math.max(0, 5742.3 ** 2 - 4 * 1120.4 * (4352.9 + ntu)))) / (2 * 1120.4)
const sensors: Models = {
  'ldr-module': sensor({ feel: 'light', analog: ['AO', lightDivider], digital: ['DO', above(100)] }),
  'soil-resistive-yl69': sensor({ feel: 'moisture', analog: ['AO', wet], digital: ['DO', above(50)] }),
  'water-level-sensor': sensor({ feel: 'level', analog: ['S', (v, supply) => supply * 0.84 * fraction(v, 40)] }),
  'rain-sensor-yl83': sensor({ feel: 'wetness', analog: ['AO', wet], digital: ['DO', above(50)] }),
  'mq2-module': sensor({ feel: 'gas', analog: ['AO', mqDivider(1000, -0.45, 0.5)], digital: ['DO', above(1000)] }),
  'mq135-module': sensor({ feel: 'gas', analog: ['AO', mqDivider(100, -0.48, 0.5)], digital: ['DO', above(100)] }),
  'flame-sensor-module': sensor({ feel: 'infrared', analog: ['AO', wet], digital: ['DO', above(50)] }),
  'sound-sensor-ky037': sensor({ feel: 'sound', analog: ['AO', ratio], digital: ['DO', above(50)] }),
  'ir-obstacle-fc51': sensor({ feel: 'distance', digital: ['OUT', below(15)] }),
  'tcrt5000-line': sensor({ feel: 'reflectance', analog: ['AO', ratio], digital: ['DO', below(50)] }),
  'touch-ttp223': sensor({ feel: 'touch', digital: ['OUT', above(0.5), 'high'], lamp: 'touch' }),
  'vibration-sw420': sensor({ feel: 'vibration', digital: ['DO', above(25)] }),
  'hall-a3144': sensor({ feel: 'magnet', digital: ['OUT', above(1), 'sink'] }),
  'hall-ky024': sensor({ feel: 'field', analog: ['AO', (v, supply) => supply * clamp(0.5 + 0.004 * v)], digital: ['DO', above(25)] }),
  'ph-sensor-module': sensor({ feel: 'ph', analog: ['PO', (v) => 2.5 + (7 - v) / 3.5], digital: ['DO', below(7)] }),
  'tds-sensor-module': sensor({ feel: 'tds', analog: ['A', tdsVolts] }),
  'turbidity-module': sensor({ feel: 'cloudy', analog: ['AO', turbidityVolts], digital: ['DO', above(1500)] }),
}
const contact = (closed: (on: PartCtx) => boolean, initially = false): Models[string] => ({
  inside: () => [switchTo('contact', '1', '2', initially)],
  start(on) {
    const update = () => on.put('contact', { closed: closed(on) })
    return { feels: update }
  },
})
const lineOutputs = Array.from({ length: 5 }, (_, i) => 'OUT' + (i + 1))
const lineSensor: Models[string] = {
  inside: () => lineOutputs.map((pin) => resistor(pin, 'VCC', pin, 10_000)),
  start(on) {
    const pins = lineOutputs.map((pin) => output(on, pin))
    let last = -2
    const update = () => {
      const at = on.powered() ? Math.round(clamp(feelNumber(on, 'line'), -2, 2)) + 2 : -1
      if (at === last) return
      last = at
      for (let i = 0; i < pins.length; i++) pins[i](i === at ? 0 : null)
      on.show({ light: Object.fromEntries(pins.map((_, i) => [String(i + 1), { on: bit(i === at), color: colors.red }])) })
    }
    return { tick: update, feels: update }
  },
}
const radar: Models[string] = {
  inside: () => [resistor('cds', '3V3', 'CDS', 1_000_000)],
  start(on) {
    const out = output(on, 'OUT')
    let until = 0
    const update = () => {
      if (!on.powered()) {
        until = 0
        return out(null)
      }
      if (on.volts('CDS') < 0.7) until = 0
      else if (selected(on, 'motion')) until = on.now() + 2 * second
      out(bit(on.now() < until))
    }
    return { tick: update, feels: update }
  },
}
const pulseSensor: Models[string] = {
  start(on) {
    const out = analog(on, 'S')
    let phase = 0, last = on.now(), lit = false
    return {
      tick() {
        const now = on.now(), powered = on.powered()
        if (powered !== lit) on.show({ light: { led: { on: bit(powered), color: colors.green } } })
        lit = powered
        if (powered) {
          phase = (phase + (now - last) * feelNumber(on, 'bpm') / (60 * second)) % 1
          const beat = Math.exp(-((phase - 0.15) ** 2) / 0.0012) + 0.32 * Math.exp(-((phase - 0.27) ** 2) / 0.0018)
          out(on.volts('+') * (0.5 + 0.25 * beat))
        } else {
          phase = 0
          out(null)
        }
        last = now
      },
    }
  },
}
const flowSensor: Models[string] = {
  start(on) {
    const out = output(on, 'OUT')
    let hz = 0, level: Level = 0, cancel: (() => void) | undefined
    const edge = () => {
      if (!on.powered() || !hz) return
      level = bit(!level)
      out(level)
      cancel = on.after(Math.round(second / (2 * hz)), edge)
    }
    const update = () => {
      const powered = on.powered(), rate = powered ? Math.max(0, feelNumber(on, 'flow')) * 7.5 : 0
      if (rate !== hz) {
        cancel?.()
        hz = rate
        level = 0
        out(powered ? 0 : null)
        if (hz) cancel = on.after(Math.round(second / (2 * hz)), edge)
      } else if (!hz) out(powered ? 0 : null)
    }
    return { tick: update, feels: update }
  },
}

const flipFlop: Models[string] = {
  start(on) {
    const channels = [1, 2].map((n) => {
      const q = output(on, n + 'Q'), nq = output(on, n + 'Q_N'),
        d = n + 'D', clear = n + 'CLR', preset = n + 'PRE'
      let value: Level = 0, edge = false
      const update = () => {
        const powered = on.powered(), clr = read(on, clear), pre = read(on, preset)
        if (!powered || !clr) value = 0
        else if (!pre) value = 1
        else if (edge) value = read(on, d)
        edge = false
        q(powered ? bit(!pre || value) : null)
        nq(powered ? bit(!clr || !value) : null)
      }
      const clock = half(on, n + 'CLK', (level) => {
        edge = !!level
        update()
      })
      watch(on, [clear, preset], update)
      return () => { clock(); update() }
    })
    return { tick() { for (const channel of channels) channel() } }
  },
}
const registerPins = [...'ABCDEFGH'].map((letter) => 'Q' + letter)
const shift595: Models[string] = {
  start(on) {
    let shifting = 0, before = 0, stored = 0, softAt = -1
    const serial = output(on, "QH'"), pins = registerPins.map((pin) => output(on, pin))
    const publish = () => {
      const powered = on.powered(), enabled = powered && !read(on, 'OE')
      if (!powered) stored = shifting = 0
      if (!read(on, 'SRCLR')) shifting = 0
      serial(powered ? bit(shifting & 128) : null)
      for (let i = 0; i < pins.length; i++) pins[i](enabled ? bit(stored & (1 << i)) : null)
    }
    const shift = (number: number, count: number) => {
      if (on.powered() && read(on, 'SRCLR')) shifting = ((shifting << count) | number) & 255
      publish()
    }
    const clock = half(on, 'SRCLK', (level) => {
      if (!level) return
      softAt = on.now()
      before = shifting
      shift(read(on, 'SER'), 1)
    })
    const latch = half(on, 'RCLK', (level) => {
      if (level && on.powered()) stored = softAt === on.now() ? before : shifting
      publish()
    })
    watch(on, ['OE', 'SRCLR'], publish)
    on.spi({ sck: 'SRCLK', data: 'SER' }, {
      transfer(byte) {
        if (softAt !== on.now()) shift(byte, 8)
        return 255
      },
    })
    return { tick() { clock(); latch(); publish() } }
  },
}
const parallelPins = Array.from({ length: 8 }, (_, i) => 'D' + i)
const shift165: Models[string] = {
  start(on) {
    let value = 0, clock = false
    const q = output(on, 'QH'), nq = output(on, 'QH_N')
    const update = () => {
      const powered = on.powered(), next = !!(read(on, 'CLK') || read(on, 'CLK_INH'))
      if (!powered) value = 0
      else if (!read(on, 'SH/LD')) {
        value = 0
        for (let i = 0; i < parallelPins.length; i++) value |= read(on, parallelPins[i]) << i
      } else if (next && !clock) value = ((value << 1) | read(on, 'SER')) & 255
      clock = next
      q(powered ? bit(value & 128) : null)
      nq(powered ? bit(!(value & 128)) : null)
    }
    watch(on, ['CLK', 'CLK_INH', 'SH/LD', ...parallelPins], update)
    return { tick: update }
  },
}
const decimalPins = Array.from({ length: 10 }, (_, i) => 'Q' + i)
const decade: Models[string] = {
  start(on) {
    let count = 0, clock = false
    const pins = decimalPins.map((pin) => analog(on, pin)), carry = analog(on, 'CO')
    const update = () => {
      const powered = on.powered(), volts = on.volts('VDD'),
        next = !!(read(on, 'CLK', 'VDD') && !read(on, 'CE', 'VDD'))
      if (!powered || read(on, 'MR', 'VDD')) count = 0
      else if (next && !clock) count = (count + 1) % 10
      clock = next
      for (let i = 0; i < pins.length; i++) pins[i](powered ? i === count ? volts : 0 : null)
      carry(powered ? count < 5 ? volts : 0 : null)
    }
    watch(on, ['CLK', 'CE', 'MR'], update)
    return { tick: update }
  },
}
const muxPins = Array.from({ length: 8 }, (_, i) => 'CH' + i)
const mux: Models[string] = {
  inside: () => muxPins.flatMap((pin) => [switchTo(pin, 'COM', '~' + pin), resistor(pin + 'r', '~' + pin, pin, 470)]),
  start(on) {
    let last = -1, lastResistance = 0
    const update = () => {
      const next = on.powered() && !read(on, 'INH', 'VDD')
        ? read(on, 'A', 'VDD') + 2 * read(on, 'B', 'VDD') + 4 * read(on, 'C', 'VDD') : -1
      const changed = next !== last
      if (changed && last >= 0) on.put(muxPins[last], { closed: false })
      last = next
      if (next < 0) return
      const span = on.volts('VDD') - on.volts('VEE')
      const ohms = Math.round(span < 10 ? 470 - 58 * (span - 5) : 180 - 11 * (clamp(span, 10, 15) - 10))
      if (changed || ohms !== lastResistance) {
        on.put(muxPins[next] + 'r', { ohms })
        lastResistance = ohms
      }
      if (changed) on.put(muxPins[next], { closed: true })
    }
    watch(on, ['A', 'B', 'C', 'INH'], update)
    return { tick: update }
  },
}
const digit = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7c, 0x07, 0x7f, 0x67]
const segmentPins = [...'abcdefg'], bcdPins = [...'ABCD']
const displayDriver: Models[string] = {
  start(on) {
    let latched = 0, held = false
    const pins = segmentPins.map((pin) => analog(on, pin))
    const update = () => {
      const powered = on.powered(), volts = on.volts('VDD'), latch = !!read(on, 'LE', 'VDD')
      if (!powered) latched = 0
      else if (!held || !latch) {
        latched = 0
        for (let i = 0; i < bcdPins.length; i++) latched |= read(on, bcdPins[i], 'VDD') << i
      }
      held = latch
      const bits = !read(on, 'LT', 'VDD') ? 127 : !read(on, 'BL', 'VDD') ? 0 : digit[latched] ?? 0
      for (let i = 0; i < pins.length; i++) pins[i](powered ? bits & (1 << i) ? volts - 0.6 : 0 : null)
    }
    watch(on, [...bcdPins, 'LT', 'BL', 'LE'], update)
    return { tick: update }
  },
}
const timer555: Models[string] = {
  inside: () => [
    resistor('top', 'VCC', 'CONT', 5000), resistor('middle', 'CONT', '~half', 5000), resistor('bottom', '~half', 'GND', 5000),
    switchTo('discharge', 'DISCH', '~sink'), resistor('sink', '~sink', 'GND', 15),
  ],
  start(on) {
    let high = false, discharge = false
    const out = analog(on, 'OUT')
    const update = () => {
      const powered = on.powered(), control = on.volts('CONT')
      if (!powered || on.volts('RESET') < 0.7) high = false
      else if (on.volts('TRIG') < control / 2) high = true
      else if (on.volts('THRES') > control) high = false
      const sink = powered && !high
      if (sink !== discharge) on.put('discharge', { closed: discharge = sink })
      out(powered ? high ? on.volts('VCC') - 1.2 : 0 : null)
    }
    watch(on, ['TRIG', 'RESET'], update)
    return { tick: update }
  },
}
const comparator: Models[string] = {
  start(on) {
    const channels = [1, 2].map((n) => {
      const out = output(on, n + 'OUT'), positive = n + 'IN+', negative = n + 'IN-'
      const update = () => out(on.powered() && on.volts(positive) < on.volts(negative) ? 0 : null)
      watch(on, [positive, negative], update)
      return update
    })
    return { tick() { for (const update of channels) update() } }
  },
}
const amplifier = (single: boolean): Models[string] => ({
  start(on) {
    const channels = (single ? [''] : ['1', '2']).map((n) => {
      const out = analog(on, n + 'OUT'), positive = n + 'IN+', negative = n + 'IN-'
      let slope = 0, value = 0
      return (low: number, high: number, powered: boolean) => {
        if (!powered) {
          slope = value = 0
          return out(null)
        }
        const error = on.volts(positive) - on.volts(negative), gain = single ? 200_000 : 100_000
        const next = clamp(slope < -0.0001 ? value - (error - value / gain) / (slope - 1 / gain) : error * gain, low, high)
        out(next)
        // Read back the settled network to estimate the gain of resistive feedback.
        if (Math.abs(next - value) > 0.001) {
          const measured = (on.volts(positive) - on.volts(negative) - error) / (next - value)
          slope = measured <= 0 && measured >= -1.1 ? measured : 0
        }
        value = next
      }
    })
    return { tick() {
      const low = single ? on.volts('V-') : 0, high = on.volts(single ? 'V+' : 'VCC')
      const powered = single ? high - low >= 20 : on.powered()
      for (const update of channels) update(low + (single ? 2 : 0.02), high - (single ? 2 : 1.5), powered)
    } }
  },
})

export const plain: Models = {
  '74hc00-dip14': gates(4, (a, b) => 1 ^ (a & b)),
  '74hc02-dip14': gates(4, (a, b) => 1 ^ (a | b)),
  '74hc04-dip14': gates(6, (a) => 1 ^ a, true),
  '74hc08-dip14': gates(4, (a, b) => a & b),
  '74hc32-dip14': gates(4, (a, b) => a | b),
  '74hc86-dip14': gates(4, (a, b) => a ^ b),
  'dip-switch-4': {
    inside: () => [1, 2, 3, 4].map((n) => switchTo(String(n), String(n), `${n}.2`)),
    start(on) {
      const states = [false, false, false, false], held = [false, false, false, false]
      return { press(name, down) {
        const i = name.startsWith('slider-') ? Number(name.slice(7)) - 1 : Number(name)
        if (!Number.isInteger(i) || i < 0 || i > 3) return
        if (down && !held[i]) {
          states[i] = !states[i]
          on.put(String(i + 1), { closed: states[i] })
          on.show({ press: { [`slider-${i + 1}`]: states[i] } })
        }
        held[i] = down
      } }
    },
  },
  'button-12mm-cap': momentary('1', '3'),
  'button-arcade': momentary('COM', 'NO', 'NC'),
  'limit-switch': momentary('COM', 'NO', 'NC'),
  'slide-switch-spdt': toggle('COM', 'A', 'B'),
  'toggle-switch': toggle('COM', 'A', 'B'),
  'rocker-switch': toggle('1', '2'),
  'emergency-stop': {
    inside: () => [switchTo('nc', '11', '12', true), switchTo('no', '23', '24')],
    start(on) {
      let state = false, held = false
      return { press(name, down) {
        if (down && !held) {
          state = !state
          on.put('nc', { closed: !state })
          on.put('no', { closed: state })
          on.show({ press: { [name]: state } })
        }
        held = down
      } }
    },
  },
  'ntc-thermistor-10k': {
    inside: (_set, feel) => [{ id: 'r', is: 'resistor', a: '1', b: '2', ohms: ntc(num(feel('temperature'), 25)) }],
    start: (on) => ({ feels: () => on.put('r', { ohms: ntc(num(on.feel('temperature'), 25)) }) }),
  },
  'voltage-sensor-25v': {
    inside: () => [
      { id: 'upper', is: 'resistor', a: 'VCC', b: 'S', ohms: 30_000 },
      { id: 'lower', is: 'resistor', a: 'S', b: 'GND', ohms: 7_500 },
    ],
  },
  'lm35-to92': {
    start(on) {
      let last: number | undefined
      const update = () => {
        const value = on.powered() ? lm35(on) : undefined
        if (value === last) return
        last = value
        if (value === undefined) on.drive('OUT', null)
        else on.analog('OUT', value)
      }
      return { tick: update, feels: update }
    },
  },
  'acs712-module': {
    inside: () => [{ id: 'path', is: 'resistor', a: 'IP+', b: 'IP-', ohms: 0.0012 }],
    start(on) {
      let last: number | undefined
      return { tick() {
        const value = on.powered() ? clamp(on.volts('VCC') * (0.5 + 0.185 * on.amps('path') / 5), 0, on.volts('VCC')) : undefined
        if (value === last) return
        last = value
        if (value === undefined) on.drive('OUT', null)
        else on.analog('OUT', value)
      } }
    },
  },
  ...sensors,
  'button-module-ky004': {
    inside: () => [resistor('pull', '+', 'S', 10_000), switchTo('no', 'S', '-')],
    start: momentary('S', '-').start,
  },
  'potentiometer-slide': slider(false),
  'trimmer-3296': slider(true),
  'joystick-ky023': joystick,
  'rotary-encoder-ky040': encoder,
  'keypad-4x4': keyMatrix(['123A', '456B', '789C', '*0#D']),
  'keypad-4x3': keyMatrix(['123', '456', '789', '*0#']),
  'keypad-1x4-membrane': keyMatrix(['1234']),
  'ir-remote': irRemote,
  'ir-receiver-vs1838b': irReceiver,
  'tilt-sw520d': contact((on) => !selected(on, 'tilted'), true),
  'reed-switch': contact((on) => percent(on, 'magnet') >= 0.5),
  'line-sensor-5ch': lineSensor,
  'rcwl-0516': radar,
  'pulse-sensor': pulseSensor,
  'flow-yf-s201': flowSensor,
  '74hc74-dip14': flipFlop,
  '74hc595-dip16': shift595,
  '74hc165-dip16': shift165,
  'cd4017-dip16': decade,
  'cd4051-dip16': mux,
  'cd4511-dip16': displayDriver,
  'ne555-dip8': timer555,
  'lm393-dip8': comparator,
  'lm358-dip8': amplifier(false),
  'lm741-dip8': amplifier(true),
}
