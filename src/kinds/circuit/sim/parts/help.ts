import type { Element, PartCtx, Running } from '../types'

export const clamp = (v: number, least = 0, most = 1) => Math.min(most, Math.max(least, v))
export const num = (v: string | number | undefined, or = 0) => (Number.isFinite(Number(v)) && v !== undefined ? Number(v) : or)
export const colors: Record<string, string> = { red: '#ff3b30', green: '#2fd65b', yellow: '#ffcf33', blue: '#3b7bff', white: '#f4f7ff', orange: '#ff8a1f', warm: '#ffd9a0' }
const drops: Record<string, number> = { red: 1.9, orange: 2, yellow: 2.05, green: 2.2, blue: 3, white: 3 }

export const lamp = (id: string, a: string, k: string, color = 'red'): Element => ({ id, is: 'diode', a, k, drop: drops[color] ?? 2, at: 0.02 })
// How bright it looks: the eye sees a tenth of the current as about a third of the light.
export const glow = (amps: number, full = 0.02) => clamp(amps / full) ** (1 / 2.2)
// An LED of 5 mm lives with 30 mA. With more than twice as much for a moment it is gone.
export function lampLife(on: PartCtx, amps: () => number, most = 0.065) {
  let hot = 0
  return () => {
    const a = amps()
    hot = a > most ? hot + a / most : Math.max(0, hot - 1)
    if (hot > 80) on.broke(`Burned out: ${Math.round(a * 1000)} mA went through it. It needs a resistor.`)
    return a
  }
}
export const switchTo = (id: string, a: string, b: string, closed = false): Element => ({ id, is: 'switch', a, b, closed })
// A part that only tells what a person set, as volts on one pin.
export function gives(pin: string, volts: (on: PartCtx) => number): (on: PartCtx) => Running {
  return (on) => {
    const tell = () => on.powered() && on.analog(pin, volts(on))
    let was = false
    return {
      feels: tell,
      tick() {
        const now = on.powered()
        if (now !== was) (was = now) ? tell() : on.drive(pin, null)
      },
    }
  }
}
