import { ms, us, type Element, type Model, type Models, type PartCtx, type Shown } from '../types'
import { clamp, colors, num, switchTo } from './help'

const resistor = (id: string, a: string, b: string, ohms: number): Element => ({ id, is: 'resistor', a, b, ohms })
const source = (id: string, a: string, b: string, volts: number, ohms: number, open = false): Element => ({ id, is: 'source', a, b, volts, ohms, open })
const diode = (id: string, a: string, k: string, drop = 0.7, at = 0.01, zener?: number): Element => ({ id, is: 'diode', a, k, drop, at, zener })
const coil = (id: string, a: string, b: string, henries: number, ohms: number): Element => ({ id, is: 'inductor', a, b, henries, ohms })
const across = (on: PartCtx, a: string, b: string) => on.volts(a) - on.volts(b)
const high = (on: PartCtx, pin: string, threshold = 2) => on.volts(pin) > threshold
const capacitor: Model = {
  inside: (set) => [{ id: 'c', is: 'capacitor', a: '1', b: '2', farads: num(set('capacitance'), 100) * 1e-9 }],
}
const supply = (a: string, b: string, volts: number, ohms: number): Model => ({
  inside: () => [source('supply', a, b, volts, ohms)],
})
const battery = (volts: number, ohms: number) => supply('+', '-', volts, ohms)

function motor(volts: number, stall: number, running: number, rpm: number, time: number, reversible = true): Model {
  const ohms = volts / stall, back = volts - running * ohms
  return {
    inside: () => [source('winding', '+', '-', 0, ohms)],
    start(on) {
      let speed = 0, emf = 0, shown = 0
      on.amps('winding')
      return {
        tick() {
          const applied = on.amps('winding') * ohms + emf
          const goal = clamp(applied / volts, reversible ? -2 : 0, 2)
          speed += (goal - speed) / time
          if (Math.abs(speed) < 0.0005) speed = 0
          const next = Math.round(speed * back * 250) / 250
          if (next !== emf) on.put('winding', { volts: emf = next })
          const turns = Math.round(speed * rpm / 6) / 10
          if (turns !== shown) on.show({ spin: shown = turns, label: Math.round(turns * 60) + ' rpm' })
        },
      }
    },
  }
}

function load(ohms: number, measure: (volts: number) => number, show: (value: number) => Shown, a = '+', b = '-', henries = 0, lag = 0, warm?: true): Model {
  return {
    inside: () => [henries ? coil('load', a, b, henries, ohms) : resistor('load', a, b, ohms)],
    start(on) {
      let was: number | undefined,
        mean = 0
      on.amps('load')
      return {
        tick() {
          mean += (measure(on.amps('load', warm) * ohms) - mean) / (1 + lag)
          const next = Math.round(mean)
          if (next !== was) on.show(show(was = next))
        },
      }
    },
  }
}
const solenoid = (ohms: number, name: string) => load(ohms, (v) => Number(Math.abs(v) >= 8), (on) => ({ closed: { [name]: !!on }, label: on ? 'Energized' : 'Released' }), '+', '-', 0.05)

function servo(): Model {
  return {
    inside: () => [resistor('motor', 'VCC', 'GND', 600)],
    start(on) {
      let up: number | undefined, goal = 90, angle = 90, draw = false
      on.watch('SIG', (level, at) => {
        if (level) return void (up = at)
        const wide = up === undefined ? 0 : (at - up) / us
        up = undefined
        if (wide > 350 && wide < 2700 && on.powered()) goal = clamp((wide - 544) / (2400 - 544)) * 180
      })
      return {
        tick() {
          const moving = on.powered() && Math.abs(goal - angle) > 0.05
          if (moving !== draw) on.put('motor', { ohms: (draw = moving) ? 10 : 600 })
          if (!moving) return
          angle += clamp(goal - angle, -0.4, 0.4)
          on.show({ turn: Math.round(angle * 10) / 10, label: Math.round(angle) + '°' })
        },
      }
    },
  }
}

type Bridge = { enable: string; in1: string; in2: string; out1: string; out2: string }
function bridge(motorPin: string, minimum: number, rails: (on: PartCtx) => boolean, channels: Bridge[], drop: number, ohms: number, brake = false, regulator = false): Model {
  return {
    inside: () => [
      ...(regulator ? [source('logic', '5V', 'GND', 5, 0.5, true)] : []),
      ...channels.flatMap(({ out1, out2 }) => [out1, out2].flatMap((out) => [
        source(out + 'h', motorPin, out, drop, ohms, true),
        source(out + 'l', out, 'GND', drop, ohms, true),
        diode(out + 'flyh', out, motorPin, 0.8, 0.1),
        diode(out + 'flyl', 'GND', out, 0.8, 0.1),
      ])),
    ],
    start(on) {
      let logic = false
      const updates = channels.map(({ enable, in1, in2, out1, out2 }) => {
        let last1 = 0, last2 = 0
        const output = (pin: string, was: number, next: number) => {
          if (was === next) return
          if (was) on.put(pin + (was > 0 ? 'h' : 'l'), { open: true })
          if (next) on.put(pin + (next > 0 ? 'h' : 'l'), { open: false })
        }
        const update = () => {
          const a = high(on, in1), b = high(on, in2), enabled = high(on, enable)
          const live = on.volts(motorPin) >= minimum && rails(on)
          const one = live && enabled && (!brake || a !== b) ? (a ? 1 : -1) : live && brake && (!enabled || (a && b)) ? -1 : 0
          const two = live && enabled && (!brake || a !== b) ? (b ? 1 : -1) : live && brake && (!enabled || (a && b)) ? -1 : 0
          output(out1, last1, one)
          output(out2, last2, two)
          last1 = one
          last2 = two
        }
        on.watch(enable, update)
        on.watch(in1, update)
        on.watch(in2, update)
        if (brake) on.watch('STBY', update)
        return update
      })
      return {
        tick() {
          if (regulator) {
            const input = on.volts(motorPin)
            const powered = input >= 7 && input <= 12
            if (logic !== powered) on.put('logic', { open: !(logic = powered) })
          }
          for (const update of updates) update()
        },
      }
    },
  }
}
const pair = (enable: string, first: number, second: number): Bridge => ({ enable, in1: 'IN' + first, in2: 'IN' + second, out1: 'OUT' + first, out2: 'OUT' + second })

function relays(count: number): Model {
  const channels = Array.from({ length: count }, (_, i) => {
    const number = i + 1, suffix = i ? '.' + number : ''
    return { input: 'IN' + number, com: 'COM' + suffix, no: 'NO' + suffix, nc: 'NC' + suffix, coil: 'coil' + number, lit: String(number) }
  })
  const rail = count === 2 ? 'VCC' : 'JD-VCC'
  return {
    inside: () => channels.flatMap((c) => [
      switchTo(c.no, c.com, c.no), switchTo(c.nc, c.com, c.nc, true),
      resistor(c.input, 'VCC', c.input, 2200), resistor(c.coil, rail, 'GND', 1e9),
    ]),
    start(on) {
      let ready: boolean | undefined
      const contacts = Object.fromEntries(channels.flatMap((c) => [[c.no.toLowerCase(), false], [c.nc.toLowerCase(), true]]))
      const updates = channels.map((c) => {
        let closed = false, waiting = 0
        return (powered: boolean) => {
          const next = powered && on.volts(c.input) < 1.5
          if (next === closed) {
            waiting = 0
            return
          }
          if (++waiting < (next ? 10 : 5)) return
          closed = next
          waiting = 0
          on.put(c.coil, { ohms: next ? 70 : 1e9 })
          on.put(c.nc, { closed: !next })
          on.put(c.no, { closed: next })
          contacts[c.no.toLowerCase()] = next
          contacts[c.nc.toLowerCase()] = !next
          on.show({ closed: { ...contacts }, light: { [c.lit]: { on: next ? 1 : 0, color: colors.red } } })
        }
      })
      on.show({ closed: { ...contacts } })
      return {
        tick() {
          const powered = on.volts('VCC') >= 4.2 && on.volts(rail) >= 3.7
          if (powered !== ready) on.show({ light: { power: { on: (ready = powered) ? 0.8 : 0, color: colors.red } } })
          for (const update of updates) update(powered)
        },
      }
    },
  }
}

function switched(a: string, b: string, active: (on: PartCtx) => boolean, elements: Element[] = [], lamp = 'signal'): Model {
  return {
    inside: () => [...elements, switchTo('contact', a, b)],
    start(on) {
      let was: boolean | undefined
      return {
        tick() {
          const next = active(on)
          if (next === was) return
          on.put('contact', { closed: was = next })
          on.show({ closed: { no: next }, label: next ? 'On' : 'Off', light: { [lamp]: { on: next ? 1 : 0, color: colors.red } } })
        },
      }
    },
  }
}

function signalLoad(a: string, b: string, input: string, ohms: number, show: (level: number) => Shown): Model {
  return {
    inside: () => [resistor('input', input, b, 10_000), resistor('load', a, b, 1e9)],
    start(on) {
      let active = false, shown: number | undefined
      const update = () => {
        const next = on.powered() && high(on, input)
        if (next !== active) on.put('load', { ohms: (active = next) ? ohms : 1e9 })
      }
      on.amps('load')
      on.watch(input, update)
      return {
        tick() {
          update()
          const level = Math.round(clamp(on.amps('load') / (5 / ohms)) * 100) / 100
          if (level !== shown) on.show(show(shown = level))
        },
      }
    },
  }
}

const speaker: Model = {
  inside: () => [resistor('voice', '+', '-', 8)],
  start(on) {
    let up: number | undefined, period = 0, hz = 0, positive = false, peak = 0
    const edge = (_level: 0 | 1, at: number) => {
      const volts = across(on, '+', '-')
      peak = Math.max(peak, Math.abs(volts))
      if (positive || volts <= 0.2) {
        if (volts <= 0.2) positive = false
        return
      }
      positive = true
      if (up !== undefined) period = at - up
      up = at
    }
    on.watch('+', edge)
    on.watch('-', edge)
    return {
      tick() {
        const next = up !== undefined && period && on.now() - up < Math.max(2 * period, 30 * ms) ? Math.round(1e9 / period) : 0
        if (next !== hz) on.show({ sound: (hz = next) >= 20 && hz <= 20_000 ? { hz, level: clamp(peak / 5) } : undefined, label: hz ? hz + ' Hz' : undefined })
        if (!hz && up !== undefined && on.now() - up >= 100 * ms) peak = 0
      },
    }
  },
}

const digipot: Model = {
  inside: () => [resistor('high', 'VH', '~w', 10_000), resistor('low', '~w', 'VL', 0.001), source('wiper', '~w', 'VW', 0, 40, true)],
  start(on) {
    let tap = 0, stored = 0, powered = false, rise: number | undefined
    const move = (at: number) => {
      if (tap === at) return
      tap = at
      on.put('high', { ohms: Math.max(0.001, (99 - tap) * 10_000 / 99) })
      on.put('low', { ohms: Math.max(0.001, tap * 10_000 / 99) })
      on.show({ label: tap + '/99' })
    }
    on.watch('CS', (level) => {
      if (level && on.powered() && high(on, 'INC')) stored = tap
    })
    on.watch('INC', (level, at) => {
      if (level) return void (rise = at)
      if (rise !== undefined && at - rise >= us && on.powered() && !high(on, 'CS')) move(clamp(tap + (high(on, 'U/D') ? 1 : -1), 0, 99))
      rise = undefined
    })
    return {
      tick() {
        const next = on.powered()
        if (powered !== next) {
          on.put('wiper', { open: !(powered = next) })
          if (next) move(stored)
          else rise = undefined
        }
      },
      reset: () => move(stored),
    }
  },
}

const phototransistor: Model = {
  inside: () => [
    diode('led', 'A', 'K', 1.2, 0.02),
    diode('collector', 'C', '~c', 0.85, 0.005),
    diode('clamp', 'E', '~c', 0.65, 0.005),
    source('photo', '~c', 'E', 0, 1000, true),
  ],
  start(on) {
    let previous = 0
    on.amps('led')
    return {
      tick() {
        const volts = Math.round(clamp(on.amps('led'), 0, 0.05) * 5000) / 10
        if (previous !== volts) on.put('photo', { open: !(previous = volts), volts: -volts })
      },
    }
  },
}

const mosfet = (is: 'nmos' | 'pmos', threshold: number, ohms: number): Model => ({
  inside: () => [{ id: 'q', is, g: 'G', d: 'D', s: 'S', threshold, ohms }],
})

function regulator(input: string, ground: string, output: string, minimum: number, target: number, mode: 'linear' | 'buck' | 'boost', drop: number, limit: number): Model {
  return {
    inside: () => [source('out', output, ground, target, 1, true), resistor('in', input, ground, 1e9)],
    start(on) {
      const set = num(on.setting('volts'), target)
      let lastVolts = 0, lastOhms = 1e9, lastResistance = 1
      on.amps('out')
      return {
        tick() {
          const vin = across(on, input, ground)
          const want = vin < minimum ? 0 : mode === 'boost' ? Math.max(set, vin - drop) : Math.min(set, vin - drop)
          const vout = Math.round(Math.max(want, 0) * 100) / 100
          const amps = Math.max(0, -on.amps('out'))
          const draw = vout && vin > 0 ? 0.005 + amps * (mode === 'linear' ? 1 : vout / (vin * 0.85)) : 0
          const ohms = draw ? Math.round(vin / draw * 100) / 100 : 1e9
          const load = amps ? Math.max(0, across(on, output, ground)) / amps : Infinity
          const resistance = Math.max(0.15, Math.round((vout / limit - load) * 100) / 100)
          if (lastVolts !== vout || lastResistance !== resistance) on.put('out', { open: !(lastVolts = vout), volts: vout, ohms: lastResistance = resistance })
          if (Math.abs(ohms - lastOhms) > Math.max(0.01, ohms * 0.015)) on.put('in', { ohms: lastOhms = ohms })
        },
      }
    },
  }
}
const fixed = (volts: number, input = 'INPUT', output = 'OUTPUT', drop = 2, limit = 1.5) => regulator(input, 'GND', output, drop + 1, volts, 'linear', drop, limit)
const converter = (minimum: number, target: number, mode: 'buck' | 'boost', limit: number) => regulator('IN+', 'IN-', 'OUT+', minimum, target, mode, mode === 'buck' ? 0.6 : 0.4, limit)

const lm317: Model = {
  inside: () => [source('pass', 'INPUT', 'OUTPUT', 3, 1, true), resistor('bias', 'INPUT', 'ADJUST', 150_000)],
  start(on) {
    let last: number | undefined
    return {
      tick() {
        const headroom = across(on, 'INPUT', 'ADJUST')
        const next = headroom > 1.25 ? Math.round(Math.max(2.5, headroom - 1.25) * 100) / 100 : undefined
        if (next === last) return
        last = next
        on.put('pass', { open: next === undefined, volts: next ?? 0, ohms: 0.15 })
      },
    }
  },
}

function mains(a: string, b: string, out: string, ground: string, volts: number, ohms: number): Model {
  return {
    inside: () => [source('out', out, ground, volts, ohms, true), resistor('input', a, b, 200_000)],
    start(on) {
      let powered = false
      return {
        tick() {
          const live = Math.abs(across(on, a, b)) >= 85
          if (powered !== live) on.put('out', { open: !(powered = live) })
        },
      }
    },
  }
}

const tp4056: Model = {
  inside: () => [
    source('out', 'OUT+', 'OUT-', 0, 1, true),
    source('charge', 'B+', 'B-', 4.2, 0.85, true),
    switchTo('return', 'B-', 'OUT-'),
    resistor('in', 'IN+', 'IN-', 1e9),
  ],
  start(on) {
    let last = 0, resistance = 0.85, charging = false, closed = false
    on.amps('charge')
    return {
      tick() {
        const input = across(on, 'IN+', 'IN-'), cell = across(on, 'B+', 'B-')
        const enabled = input >= 4.5 && cell <= 4.201
        const limit = cell < 2.9 ? 0.1 : 1
        const ohms = Math.max(0.85, Math.round((4.2 - cell) / limit * 100) / 100)
        if (enabled !== charging || resistance !== ohms) on.put('charge', { open: !(charging = enabled), ohms: resistance = ohms })
        const next = cell >= 2.4 && cell < 4.35
        if (next !== closed) on.put('return', { closed: closed = next })
        const amps = Math.round((enabled ? Math.max(0, -on.amps('charge')) + 0.005 : 0) * 100) / 100
        if (amps !== last) on.put('in', { ohms: (last = amps) ? input / amps : 1e9 })
      },
    }
  },
}

const bms: Model = switched('B-', 'P-', (on) => {
  const a = across(on, 'B1', 'B-'), b = across(on, 'B2', 'B1'), c = across(on, 'B+', 'B2')
  return a >= 2.5 && a <= 4.25 && b >= 2.5 && b <= 4.25 && c >= 2.5 && c <= 4.25
}, [source('out', 'P+', 'P-', 0, 1, true)])

const solarController: Model = {
  inside: () => [
    diode('block', 'PV+', '~pv', 0.55, 1),
    switchTo('charge', '~pv', 'BAT+'),
    switchTo('load', 'BAT+', 'LOAD+'),
  ],
  start(on) {
    let charge = false, load = false
    return {
      tick() {
        const volts = across(on, 'BAT+', 'BAT-')
        const cells = volts > 18 ? 2 : 1
        const nextLoad = volts > cells * (load ? 10.8 : 11.8)
        const nextCharge = nextLoad && volts < cells * (charge ? 14.4 : 13.6)
        if (charge !== nextCharge) on.put('charge', { closed: charge = nextCharge })
        if (load !== nextLoad) on.put('load', { closed: load = nextLoad })
      },
    }
  },
}

const triac: Model = {
  inside: () => [switchTo('contact', 'MT2', 'MT1'), diode('gate+', 'G', 'MT1', 0.75, 0.01), diode('gate-', 'MT1', 'G', 0.75, 0.01)],
  start(on) {
    let state = false, direction = 0
    on.amps('contact')
    on.amps('gate+')
    on.amps('gate-')
    return {
      tick() {
        const amps = on.amps('contact'), sign = Math.sign(amps)
        const triggered = Math.max(on.amps('gate+'), on.amps('gate-')) >= 0.01
        const next = triggered || (state && Math.abs(amps) >= 0.01 && (!direction || sign === direction))
        direction = sign
        if (next !== state) on.put('contact', { closed: state = next })
      },
    }
  },
}

function lowSide(powerPin: string, minimum: number, pins: [string, string][], drop: number, ohms: number, clampPin = powerPin): Model {
  return {
    inside: () => pins.flatMap(([input, output]) => [
      resistor(input, input, 'GND', 15_000),
      source(output, output, 'GND', drop, ohms, true),
      diode(output + 'fly', output, clampPin, 0.8, 0.1),
    ]),
    start(on) {
      const updates = pins.map(([input, output]) => {
        let active = false
        const update = () => {
          const next = on.volts(powerPin) >= minimum && high(on, input)
          if (next !== active) on.put(output, { open: !(active = next) })
        }
        on.watch(input, update)
        return update
      })
      return { tick: () => { for (const update of updates) update() } }
    },
  }
}

const commonCoils = ['BLUE', 'PINK', 'YELLOW', 'ORANGE']
const stepAngle = (angle: number) => (Math.round((((angle % 360) + 360) % 360) * 100) % 36_000) / 100
function stepper(unipolar: boolean): Model {
  return {
    inside: () => unipolar
      ? commonCoils.map((pin) => resistor(pin, 'RED', pin, 50))
      : [resistor('a', 'A+', 'A-', 2.8), resistor('b', 'B+', 'B-', 2.8)],
    start(on) {
      let phase: number | undefined, turns = 0
      const ratio = unipolar ? 63.684 : 1
      const angle = () => {
        let a: number, b: number
        if (unipolar) {
          a = across(on, 'YELLOW', 'BLUE')
          b = across(on, 'ORANGE', 'PINK')
        } else {
          a = across(on, 'A+', 'A-')
          b = across(on, 'B+', 'B-')
        }
        if (Math.abs(a) + Math.abs(b) < 0.1) {
          phase = undefined
          return
        }
        const next = Math.atan2(b, a)
        if (phase !== undefined) {
          const moved = Math.atan2(Math.sin(next - phase), Math.cos(next - phase))
          turns += moved / (Math.PI / 2) * (unipolar ? 360 / 32 : 1.8) / ratio
        }
        if (phase !== next) {
          phase = next
          const at = stepAngle(turns)
          on.show({ turn: at, label: Math.round(turns * 10) / 10 + '°' })
        }
      }
      return { tick: angle }
    },
  }
}

type StepDriver = {
  motor: string
  minimum: number
  logic?: string
  ready?: boolean
  enable: string
  steps: (on: PartCtx) => number
  outputs: [string, string, string, string]
  reverse?: boolean
}
function stepDriver(driver: StepDriver): Model {
  const [a1, a2, b1, b2] = driver.outputs
  return {
    inside: () => [
      source('a', a1, a2, 0, 1, true), source('b', b1, b2, 0, 1, true),
      resistor('centerA', a2, 'GND', 10_000), resistor('centerB', b2, 'GND', 10_000),
      resistor('input', driver.motor, 'GND', 1e9),
    ],
    start(on) {
      let position = Math.PI / 4, was = -1, volts = 0, load = 1e9
      const advance = () => {
        const motor = on.volts(driver.motor)
        const awake = motor >= driver.minimum && (!driver.logic || on.volts(driver.logic) >= (driver.logic === 'VDD' ? 3 : 2.5)) &&
          (!driver.ready || (high(on, 'RESET') && high(on, 'SLEEP')))
        if (!awake && driver.ready && !high(on, 'RESET')) position = Math.PI / 4
        const active = awake && !high(on, driver.enable)
        const next = active ? position : -1
        const amplitude = active ? Math.min(motor, 3.8) : 0
        if (next === was && amplitude === volts) return
        was = next
        volts = amplitude
        on.put('a', { open: !active, volts: Math.cos(position) * amplitude, ohms: 0.15 })
        on.put('b', { open: !active, volts: Math.sin(position) * amplitude, ohms: 0.15 })
      }
      on.amps('a')
      on.amps('b')
      on.watch('STEP', (level) => {
        if (!level || on.volts(driver.motor) < driver.minimum ||
          (driver.logic && on.volts(driver.logic) < (driver.logic === 'VDD' ? 3 : 2.5)) ||
          (driver.ready && (!high(on, 'RESET') || !high(on, 'SLEEP')))) return
        position += ((high(on, 'DIR') !== !!driver.reverse) ? 1 : -1) * Math.PI / (2 * driver.steps(on))
        position = (position + 2 * Math.PI) % (2 * Math.PI)
        advance()
      })
      return {
        tick() {
          advance()
          const motor = on.volts(driver.motor)
          const power = was === -1 ? 0 : Math.max(0, -on.amps('a') * Math.cos(position) - on.amps('b') * Math.sin(position)) * volts
          const next = power > 0.01 ? Math.round(motor * motor / (power / 0.85 + 0.04)) : 1e9
          if (load !== next) on.put('input', { ohms: load = next })
        },
      }
    },
  }
}

const a4988 = [1, 2, 4, 8, 1, 1, 1, 16]
const drv8825 = [1, 2, 4, 8, 16, 32, 32, 32]
const mode = (on: PartCtx, a: string, b: string, c: string) => Number(high(on, a)) + 2 * Number(high(on, b)) + 4 * Number(high(on, c))
const ulInputs: [string, string][] = [['IN1', 'A'], ['IN2', 'B'], ['IN3', 'C'], ['IN4', 'D']]

export const power: Models = {
  'motor-dc-130': motor(6, 1, 0.15, 12_000, 50),
  'motor-gear-n20': motor(6, 0.65, 0.08, 200, 70),
  'motor-tt-gearbox': motor(6, 1, 0.17, 200, 70),
  'fan-dc-40': motor(5, 0.26, 0.12, 5000, 120, false),
  'pump-mini-5v': motor(5, 0.35, 0.17, 3200, 100, false),
  'pump-12v': motor(12, 2, 1.2, 3600, 120, false),
  'vibration-motor': motor(3, 0.13, 0.09, 11_000, 35),
  'l298n-module': bridge('12V', 4.5, (on) => high(on, '5V', 4.5), [pair('ENA', 1, 2), pair('ENB', 3, 4)], 0.7, 0.95, false, true),
  'l293d-dip16': bridge('VCC2', 4.5, (on) => high(on, 'VCC1', 4.5), [pair('EN1', 1, 2), pair('EN2', 3, 4)], 0.8, 1.1),
  'tb6612-module': bridge('VM', 2.5, (on) => on.powered() && high(on, 'STBY'), [
    { enable: 'PWMA', in1: 'AIN1', in2: 'AIN2', out1: 'AO1', out2: 'AO2' },
    { enable: 'PWMB', in1: 'BIN1', in2: 'BIN2', out1: 'BO1', out2: 'BO2' },
  ], 0, 0.25, true),
  'mosfet-module-irf520': lowSide('VCC', 3, [['SIG', 'V-']], 0, 0.6, 'VIN'),
  'stepper-28byj48': stepper(true),
  'uln2003-module': lowSide('VCC', 4.4, ulInputs, 0.65, 3),
  'stepper-nema17': stepper(false),
  'a4988-module': stepDriver({ motor: 'VMOT', minimum: 8, logic: 'VDD', ready: true, enable: 'ENABLE', steps: (on) => a4988[mode(on, 'MS1', 'MS2', 'MS3')], outputs: ['1A', '1B', '2A', '2B'] }),
  'drv8825-module': stepDriver({ motor: 'VMOT', minimum: 8.2, ready: true, enable: 'ENABLE', steps: (on) => drv8825[mode(on, 'M0', 'M1', 'M2')], outputs: ['A1', 'A2', 'B1', 'B2'] }),
  'tmc2209-module': stepDriver({ motor: 'VM', minimum: 4.75, logic: 'VIO', enable: 'EN', steps: () => 8, reverse: true, outputs: ['OA1', 'OA2', 'OB1', 'OB2'] }),
  'servo-mg996r': servo(),
  'bldc-motor-esc': regulator('BAT+', 'BAT-', 'VCC', 6.5, 5, 'buck', 0.6, 1),
  'relay-2ch-5v': relays(2),
  'relay-4ch-5v': relays(4),
  'relay-8ch-5v': relays(8),
  'ssr-25da': switched('1', '2', (on) => high(on, '3', 2.9), [resistor('input', '3', '4', 1500)], 'led'),
  'ssr-module-g3mb': switched('AC1', 'AC2', (on) => on.powered() && high(on, 'CH1'), [resistor('input', 'CH1', 'DC-', 3300)], 'in'),
  'lamp-220v': load(220 ** 2 / 60, (v) => Number(Math.abs(v) >= 100), (on) => ({ light: { bulb: { on, color: colors.warm } } }), 'L', 'N'),
  'solenoid-lock-12v': solenoid(12, 'lock'),
  'solenoid-valve-12v': solenoid(24, 'valve'),
  'buzzer-module': signalLoad('VCC', 'GND', 'I/O', 180, (level) => ({ sound: level ? { hz: 2300, level } : undefined, light: { power: { on: level, color: colors.red } } })),
  'speaker-8ohm': speaker,
  'laser-ky008': signalLoad('+', '-', 'S', 167, (level) => ({ light: { laser: { on: level, color: colors.red } } })),
  'heater-pad': load(7.2, (v) => Math.round(v ** 2 / 0.72), (watts) => ({ label: (watts / 10).toFixed(1) + ' W' }), '+', '-', 0, 200, true),
  'peltier-tec1': load(2, (v) => Math.round(Math.abs(v) * 5), (amps) => ({ label: (amps / 10).toFixed(1) + ' A' }), '+', '-', 0, 200),
  'battery-18650-holder-2': battery(7.4, 0.16),
  'battery-18650': battery(3.7, 0.06),
  'battery-9v': battery(9, 2),
  'battery-aa-holder-2': battery(3, 0.5),
  'battery-aa-holder-4': battery(6, 1),
  'battery-coin-cr2032': battery(3, 20),
  'battery-lipo': battery(3.7, 0.08),
  'usb-5v-supply': supply('VBUS', 'GND', 5, 0.2),
  'power-adapter-12v': battery(12, 0.25),
  'power-supply-12v-psu': mains('L', 'N', '+V', '-V', 12, 0.12),
  'lm7805-to220': fixed(5),
  'lm7812-to220': fixed(12),
  'lm317-to220': lm317,
  'ams1117-module': fixed(3.3, 'VIN', 'VOUT', 1.2, 1),
  'buck-lm2596': converter(4.5, 5, 'buck', 2),
  'buck-mp1584': converter(4.5, 5, 'buck', 2),
  'boost-mt3608': converter(2, 5, 'boost', 1),
  'buck-boost-xl6009': converter(5, 12, 'boost', 1.5),
  'charger-tp4056': tp4056,
  'solar-panel-6v': battery(7.2, 12),
  'solar-panel-20w': battery(22, 4),
  'hi-link-5v': mains('AC1', 'AC2', '+VO', '-VO', 5, 0.3),
  'bms-3s': bms,
  'charge-controller-pwm': solarController,
  'capacitor-ceramic': capacitor,
  'capacitor-film': capacitor,
  'diode-1n4148': { inside: () => [diode('d', 'A', 'K', 0.72, 0.01)] },
  'schottky-1n5819': { inside: () => [diode('d', 'A', 'K', 0.45, 0.5)] },
  'zener-diode': { inside: (set) => [diode('d', 'A', 'K', 0.8, 0.02, num(set('volts'), 5.1))] },
  'bridge-rectifier': { inside: () => [diode('p1', 'AC1', '+'), diode('p2', 'AC2', '+'), diode('n1', '-', 'AC1'), diode('n2', '-', 'AC2')] },
  inductor: { inside: (set) => [coil('l', '1', '2', num(set('inductance'), 100) * 1e-6, 0.2)] },
  'fuse-glass': {
    inside: () => [resistor('fuse', '1', '2', 0.05)],
    start(on) {
      const rated = num(on.setting('amps'), 1)
      let heat = 0
      on.amps('fuse')
      return {
        tick() {
          heat = Math.max(0, heat + (on.amps('fuse') / rated) ** 2 - 1)
          if (heat >= 300) on.broke('Fuse opened from overcurrent.')
        },
      }
    },
  },
  'mosfet-2n7000': mosfet('nmos', 2.1, 3),
  'mosfet-irlz44n': mosfet('nmos', 1.8, 0.035),
  'mosfet-p-irf9540': mosfet('pmos', 3, 0.2),
  'transistor-pnp-to92': { inside: () => [{ id: 'q', is: 'pnp', b: 'B', c: 'C', e: 'E', gain: 100 }] },
  'darlington-tip120': {
    inside: () => [
      { id: 'q1', is: 'npn', b: 'B', c: 'C', e: '~base', gain: 35 },
      { id: 'q2', is: 'npn', b: '~base', c: 'C', e: 'E', gain: 35 },
      resistor('r1', 'B', '~base', 8000), resistor('r2', '~base', 'E', 120),
    ],
  },
  'optocoupler-pc817': phototransistor,
  'resistor-network-8': { inside: (set) => Array.from({ length: 8 }, (_, i) => resistor('r' + (i + 1), 'COM', 'R' + (i + 1), num(set('ohms'), 10_000))) },
  varistor: {
    inside: (set) => {
      const volts = num(set('volts'), 275)
      return [diode('positive', '1', '~mid', 0.7, 0.001, volts), diode('negative', '2', '~mid', 0.7, 0.001, volts)]
    },
  },
  'triac-bt136': triac,
  'potentiometer-digital-x9c': digipot,
}
