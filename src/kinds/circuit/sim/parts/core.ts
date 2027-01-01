import type { Models } from '../types'
import { ms, us } from '../types'
import { clamp, colors, gives, glow, lamp, lampLife, num, switchTo } from './help'

const button = (a: string, b: string): Models[string] => ({
  inside: () => [switchTo('s', a, b)],
  start: (on) => ({
    press(_name, down) {
      on.put('s', { closed: down })
      on.show({ press: { cap: down } })
    },
  }),
})
const led: Models[string] = {
  inside: (set) => [lamp('lens', 'A', 'K', String(set('color')))],
  start(on) {
    const amps = lampLife(on, () => on.amps('lens')),
      color = colors[String(on.setting('color'))] ?? colors.red
    return {
      tick() {
        const a = amps()
        on.show({ light: { lens: { on: glow(a), color } }, label: a > 0.0002 ? (a * 1000).toFixed(a < 0.01 ? 1 : 0) + ' mA' : undefined })
      },
    }
  },
}
const pot = (feel: (n: string) => string | number | undefined, set: (n: string) => string | number | undefined) => {
  const ohms = num(set('ohms'), 10_000),
    at = clamp(num(feel('turn'), 50) / 100)
  return [Math.max(1, ohms * at), Math.max(1, ohms * (1 - at))]
}
export const core: Models = {
  'led-5mm': led,
  'led-3mm': led,
  'led-rgb-5mm': {
    inside: () => [lamp('r', 'R', 'K', 'red'), lamp('g', 'G', 'K', 'green'), lamp('b', 'B', 'K', 'blue')],
    start(on) {
      const life = ['r', 'g', 'b'].map((c) => lampLife(on, () => on.amps(c)))
      return {
        tick() {
          const v = life.map((f) => glow(f())),
            most = Math.max(...v)
          on.show({ light: { lens: { on: most, color: most ? '#' + v.map((x) => Math.round((x / most) * 255).toString(16).padStart(2, '0')).join('') : undefined } } })
        },
      }
    },
  },
  'resistor-axial': {
    inside: (set) => [{ id: 'r', is: 'resistor', a: '1', b: '2', ohms: num(set('ohms'), 220) }],
    start(on) {
      let hot = 0
      return {
        tick() {
          const a = Math.abs(on.amps('r')),
            watts = a * a * num(on.setting('ohms'), 220)
          hot = watts > 0.6 ? hot + 1 : 0
          if (hot > 1500) on.broke(`Burned out: ${watts.toFixed(1)} W went into a resistor for a quarter of a watt.`)
        },
      }
    },
  },
  'capacitor-electrolytic': { inside: (set) => [{ id: 'c', is: 'capacitor', a: '+', b: '-', farads: num(set('farads'), 330) * 1e-6 }] },
  'diode-1n4007': { inside: () => [{ id: 'd', is: 'diode', a: 'A', k: 'K', drop: 0.93, at: 1 }] },
  'transistor-npn-to92': { inside: () => [{ id: 'q', is: 'npn', b: 'B', c: 'C', e: 'E', gain: 150 }] },
  'button-6mm': button('1.l', '2.l'),
  'potentiometer-10k': {
    inside(set, feel) {
      const [low, high] = pot(feel, set)
      return [
        { id: 'low', is: 'resistor', a: 'SIG', b: 'GND', ohms: low },
        { id: 'high', is: 'resistor', a: 'VCC', b: 'SIG', ohms: high },
      ]
    },
    start(on) {
      const turn = () => {
        const [low, high] = pot(on.feel, on.setting)
        on.put('low', { ohms: low })
        on.put('high', { ohms: high })
        on.show({ turn: num(on.feel('turn'), 50) * 2.7 - 135, label: num(on.feel('turn'), 50) + ' %' })
      }
      turn()
      return { feels: turn }
    },
  },
  'photoresistor-5mm': {
    inside: (_set, feel) => [{ id: 'r', is: 'resistor', a: '1', b: '2', ohms: dark(num(feel('light'), 300)) }],
    start: (on) => ({ feels: () => (on.put('r', { ohms: dark(num(on.feel('light'), 300)) }), on.show({ sense: num(on.feel('light')) / 20_000 })) }),
  },
  // Its volts fall when the soil gets wet.
  'soil-capacitive': { start: gives('AOUT', (on) => 2.9 - 1.55 * clamp(num(on.feel('moisture'), 45) / 100)) },
  'buzzer-passive': {
    inside: () => [{ id: 'coil', is: 'resistor', a: '+', b: '-', ohms: 1500 }],
    start(on) {
      let ups: number[] = []
      on.watch('+', (level, at) => {
        if (level) ups.push(at)
        if (ups.length > 40) ups = ups.slice(-20)
      })
      return {
        tick() {
          const now = on.now()
          while (ups.length && now - ups[0] > 60 * ms) ups.shift()
          const span = ups.length > 2 ? ups.at(-1)! - ups[0] : 0,
            hz = span && now - ups.at(-1)! < 30 * ms ? Math.round((1e9 * (ups.length - 1)) / span) : 0
          on.show({ sound: hz > 20 && hz < 20_000 ? { hz, level: 1 } : undefined, label: hz ? hz + ' Hz' : undefined })
        },
      }
    },
  },
  'buzzer-active': {
    inside: () => [{ id: 'in', is: 'resistor', a: 'S', b: '-', ohms: 10_000 }],
    start: (on) => ({ tick: () => on.show({ sound: on.powered() && on.volts('S') > 1.8 ? { hz: 2300, level: 1 } : undefined }) }),
  },
  'servo-sg90': {
    start(on) {
      let up = 0,
        goal: number | undefined,
        at = 90
      on.watch('PWM', (level, t) => {
        if (level) return void (up = t)
        const wide = (t - up) / us
        if (up && wide > 350 && wide < 2700 && on.powered()) goal = clamp(((wide - 544) / (2400 - 544)) * 180, 0, 180)
      })
      return {
        tick() {
          // 60 degrees in a tenth of a second.
          if (goal === undefined || !on.powered() || Math.abs(goal - at) < 0.05) return
          at += clamp(goal - at, -0.6, 0.6)
          on.show({ turn: Math.round(at * 10) / 10, label: Math.round(at) + '°' })
        },
      }
    },
  },
  'relay-1ch-5v': {
    inside: () => [switchTo('no', 'COM', 'NO'), switchTo('nc', 'COM', 'NC', true), { id: 'in', is: 'resistor', a: 'IN', b: 'GND', ohms: 20_000 }],
    start(on) {
      let was = false,
        due = 0
      return {
        tick() {
          const high = on.volts('IN') > 2,
            pulls = on.powered() && high === (on.setting('on') !== 'low')
          if (pulls === was) due = 0
          else if (++due > 6) {
            was = pulls
            on.put('nc', { closed: !was })
            on.put('no', { closed: was })
          }
          on.show({ closed: { no: was, nc: !was }, light: { power: { on: on.powered() ? 0.8 : 0, color: colors.red }, signal: { on: was ? 1 : 0, color: colors.green } }, label: was ? 'NO closed' : 'NC closed' })
        },
      }
    },
  },
  'hc-sr04': {
    start(on) {
      let up = 0,
        until = 0
      on.drive('ECHO', 0)
      on.watch('TRIG', (level, at) => {
        if (level) return void (up = at)
        if (!on.powered() || at - up < 8 * us || at < until) return
        const cm = num(on.feel('distance'), 60),
          long = Math.round(cm > 400 ? 38 * ms : cm * 58.3 * us)
        until = at + 460 * us + long
        on.wave('ECHO', [[0, 460 * us], [1, long], [0, 10 * us]], at)
        on.show({ sense: clamp(cm / 400), label: cm + ' cm' })
      })
      return {}
    },
  },
  'pir-hc-sr501': {
    start(on) {
      let left = 0
      on.drive('OUT', 0)
      return {
        tick() {
          const seen = on.powered() && on.feel('motion') === 'yes'
          if (seen) {
            if (!left) on.drive('OUT', 1)
            left = 3000
          } else if (left && !--left) on.drive('OUT', 0)
          on.show({ sense: left ? 1 : 0, label: left ? 'sees somebody' : undefined })
        },
      }
    },
  },
  dht22: { start: dht((t, h) => [Math.round(h * 10) >> 8, Math.round(h * 10) & 255, (Math.round(Math.abs(t) * 10) >> 8) | (t < 0 ? 128 : 0), Math.round(Math.abs(t) * 10) & 255]) },
}
const dark = (lux: number) => Math.min(1e6, 12_000 * (10 / Math.max(lux, 0.1)) ** 0.7)
// The chip pulls the line down and lets go, and 40 bits come back.
export function dht(bytes: (temperature: number, humidity: number) => number[], pin = 'DATA'): NonNullable<Models[string]['start']> {
  return (on) => {
    let down = 0,
      busy = 0
    on.watch(pin, (level, at) => {
      if (!level) return void (at >= busy && (down = at))
      if (!down || at < busy || at - down < 0.8 * ms || !on.powered()) return
      down = 0
      const data = bytes(num(on.feel('temperature'), 25), num(on.feel('humidity'), 50))
      const steps: [0 | 1, number][] = [[1, 30 * us], [0, 80 * us], [1, 80 * us]]
      for (const b of [...data, data.reduce((a, v) => a + v, 0) & 255]) for (let i = 7; i >= 0; i--) steps.push([0, 50 * us], [1, ((b >> i) & 1 ? 70 : 27) * us])
      steps.push([0, 50 * us], [1, 5 * us])
      busy = at + steps.reduce((a, s) => a + s[1], 0)
      on.wave(pin, steps, at)
      on.after(busy - at + us, () => on.drive(pin, null))
      on.show({ sense: 1, label: `${on.feel('temperature')} °C, ${on.feel('humidity')} %` })
      on.after(600 * ms, () => on.show({ sense: 0 }))
    })
    return {}
  }
}
