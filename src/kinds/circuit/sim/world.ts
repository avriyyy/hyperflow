// What an actuator does to the thing a sensor feels, so that a loop closes: a heater warms the air, a pump wets the soil.
// Not physics of a real room. A thing that answers late and slowly, which is what makes a program easy or hard to tune.
import type { Items } from '../../../work/model'
import { partOf } from '../parts/index'
import type { Shown } from './types'

export type Link = {
  by: string
  on: string
  feel: string
  // How far it moves the sensor when it is fully on for a long time, in the unit of the sensor.
  reach: number
  // How long two thirds of that way take, and the way back when that is slower.
  seconds: number
  back?: number
  // Nothing happens for this long.
  delay?: number
}
type Effect = Omit<Link, 'by' | 'on'>
const warm = (reach: number, seconds: number, delay: number): Effect => ({ feel: 'temperature', reach, seconds, delay }),
  wet: Effect[] = [
    { feel: 'moisture', reach: 60, seconds: 8, back: 90, delay: 0.5 },
    { feel: 'level', reach: 28, seconds: 12, back: 60 },
    { feel: 'flow', reach: 10, seconds: 0.4 },
  ]
const effects: Record<string, Effect[]> = {
  'heater-pad': [warm(60, 25, 1)],
  'peltier-tec1': [warm(-20, 20, 1)],
  'fan-dc-40': [warm(-12, 10, 0.5)],
  'lamp-220v': [{ feel: 'light', reach: 800, seconds: 0.05 }, warm(12, 40, 2)],
  'led-5mm': [{ feel: 'light', reach: 150, seconds: 0.01 }],
  'pump-mini-5v': wet,
  'pump-12v': wet,
  'solenoid-valve-12v': wet,
}
// Relays switch something that is often not in the drawing. What it is follows from what the program wants.
const anything: Effect[] = [warm(30, 20, 1), ...wet, { feel: 'light', reach: 800, seconds: 0.05 }]
const most: Record<string, number> = { 'fan-dc-40': 5000, 'pump-mini-5v': 3200, 'pump-12v': 3600 }

// How much of its full power it works with, 0 to 1.
export function work(part: string, s: Shown | undefined): number {
  if (!s || s.broken) return 0
  if (part === 'heater-pad') return Math.min(1, parseFloat(s.label ?? '0') / 20)
  if (part === 'peltier-tec1') return Math.min(1, parseFloat(s.label ?? '0') / 6)
  if (s.closed) return Number(Object.entries(s.closed).some(([k, v]) => v && !/nc/i.test(k)))
  if (s.spin !== undefined) return Math.min(1, Math.abs(s.spin) / ((most[part] ?? 5000) / 60))
  if (s.light) return Math.max(0, ...Object.values(s.light).map((l) => l.on))
  return 0
}
// Who could move what here. `cools` when the program switches on above its limit.
export function guess(items: Items, feel?: string, cools = false): Link[] {
  const out: Link[] = [],
    parts = [...items.values()].filter((i) => i.type === 'part')
  for (const on of parts)
    for (const name of Object.keys(partOf.get(String(on.part))?.feels ?? {})) {
      if (feel && name !== feel) continue
      const of = (known: (part: string) => Effect[] | undefined) => parts.flatMap((by) => (by.id === on.id ? [] : (known(String(by.part)) ?? []).filter((e) => e.feel === name).map((e) => ({ by: by.id, on: on.id, ...e }))))
      const found = of((p) => (p === 'led-5mm' ? undefined : effects[p])),
        relays = found.length ? [] : of((p) => (/^relay-/.test(p) ? anything : undefined)).map((l) => (l.feel === 'temperature' && cools ? { ...l, reach: -12 } : l)),
        lamps = found.length || relays.length ? [] : of((p) => (p === 'led-5mm' ? effects[p] : undefined))
      out.push(...[...found, ...relays, ...lamps].slice(0, 4))
    }
  return out
}

export class World {
  private links: { l: Link; part: string; now: number; late: number[] }[]
  private items: Items
  constructor(items: Items, links: Link[]) {
    this.items = items
    this.links = links.filter((l) => items.has(l.by) && items.has(l.on)).map((l) => ({ l, part: String(items.get(l.by)!.part), now: 0, late: [] }))
  }
  // Every sensor that has moved. `base` is what the person set: what it would be without any of them.
  step(seconds: number, shown: (part: string) => Shown | undefined, base: (part: string, feel: string) => number): { part: string; feel: string; value: number }[] {
    const sums = new Map<string, { part: string; feel: string; value: number }>()
    for (const w of this.links) {
      const { l } = w
      w.late.push(work(w.part, shown(l.by)))
      const drive = w.late.length > Math.round((l.delay ?? 0) / seconds) ? w.late.shift()! : 0,
        tau = drive < w.now ? (l.back ?? l.seconds) : l.seconds
      w.now += (drive - w.now) * (1 - Math.exp(-seconds / tau))
      const key = l.on + ' ' + l.feel,
        s = sums.get(key) ?? { part: l.on, feel: l.feel, value: base(l.on, l.feel) }
      s.value += l.reach * w.now
      sums.set(key, s)
    }
    for (const s of sums.values()) {
      const can = partOf.get(String(this.items.get(s.part)!.part))?.feels?.[s.feel]
      if (can?.kind === 'number') s.value = Math.min(can.max ?? Infinity, Math.max(can.min ?? -Infinity, s.value))
      s.value = Math.round(s.value * 1000) / 1000
    }
    return [...sums.values()]
  }
}
