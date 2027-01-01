import type { Items } from '../../../work/model'
import { partOf } from '../parts/index'
import type { Host } from './host'
import { ms, type Shown } from './types'
import { World, type Link } from './world'

const every = 50
export type Sample = { board: string; t: number; v: number[] }
// Twenty times a second on the board: the numbers of its loops, and what its actuators did to its sensors.
export class Beat {
  private host: Host
  private items: Items
  private world?: World
  private led = new Set<string>()
  // What a person set. The world comes on top of it.
  private base = new Map<string, number>()
  private shown = new Map<string, Shown>()
  private next = 0
  samples: Sample[] = []
  constructor(host: Host, items: Items) {
    this.host = host
    this.items = items
    this.link([...items.values()].filter((i) => i.type === 'world') as unknown as Link[])
  }
  // Sensors that nothing moves any more go back to what the person set.
  link(links: Link[]) {
    for (const key of this.led) this.host.setFeel(...(key.split(' ') as [string, string]), this.at(key))
    this.led = new Set(links.map((l) => l.on + ' ' + l.feel))
    this.world = links.length ? new World(this.items, links) : undefined
  }
  private at(key: string) {
    const [part, feel] = key.split(' ')
    return this.base.get(key) ?? Number(partOf.get(String(this.items.get(part)?.part))?.feels?.[feel]?.start ?? 0)
  }
  feel(part: string, name: string, value: string | number) {
    if (typeof value === 'number') this.base.set(part + ' ' + name, value)
    if (!this.led.has(part + ' ' + name)) this.host.setFeel(part, name, value)
  }
  see(shown: [string, Shown][]) {
    for (const [id, s] of shown) this.shown.set(id, s)
  }
  step() {
    const at = this.host.now / ms
    if (at < this.next) return
    this.next = at + every
    // All zero until the program has been there once.
    for (const [board, v] of this.host.numbers()) if (v.some(Boolean)) this.samples.push({ board, t: Math.round(at) / 1000, v: v.map((n) => +n.toPrecision(6)) })
    for (const s of this.world?.step(every / 1000, (id) => this.shown.get(id), (part, feel) => this.at(part + ' ' + feel)) ?? []) this.host.setFeel(s.part, s.feel, s.value)
  }
}
