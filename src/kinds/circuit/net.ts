import type { Item, Items } from '../../work/model'
import { topOf, type Top } from './top'
import { places } from './art/index'
import type { Part, Pin } from './kit'
import { shieldPins } from './shields'
import { partOf } from './parts/index'

export type XY = [x: number, y: number]
export type Dir = 'left' | 'right' | 'up' | 'down'
export type PartItem = Item & { part: string; name?: string; x?: number; y?: number; turn?: number; flip?: boolean; on?: string; hole?: string; mountedOn?: string; set?: Record<string, string | number>; locked?: boolean }
export type WireItem = Item & { a: string; b: string; color?: string; via?: XY[] }
// A part where it stands: pins, box and the way each pin looks.
export type Placed = { id: string; item: PartItem; part: Part; x: number; y: number; w: number; h: number; turn: number; box: [number, number, number, number]; pins: Map<string, XY>; top?: Top }
export type Net = { id: string; name: string; pins: string[]; ground?: true; volts?: number }

export const pitch = 25.4
// A drop of solder where cables meet. It has no size worth going around, and cables leave it to all sides.
export const isJoint = (p?: Part) => p?.id === 'wire-joint'
export const isBoard = (p?: Part) => p?.group === 'Breadboards'
// The holes of a breadboard in words.
export function holes(p: Part) {
  const all = Object.keys(places[p.id]?.pins ?? {}),
    most = (of: RegExp) => Math.max(0, ...all.map((h) => Number(of.exec(h)?.[1] ?? 0))),
    rail = most(/^top\+(\d+)$/)
  return `the holes a1 to j${most(/^a(\d+)$/)}` + (rail ? ` and the rails top+1 to top+${rail}, top-, bot+ and bot-` : ', no rails')
}
// "esp.D4" and "bb.top+3": the name of a part has no dot, the name of a pin can have one.
export const split = (end: string): [string, string] => {
  const i = end.indexOf('.')
  return i < 0 ? [end, ''] : [end.slice(0, i), end.slice(i + 1)]
}
// Mirrored first, then turned.
const spin = (x0: number, y: number, w: number, h: number, turn: number, flip = false, x = flip ? w - x0 : x0): XY => (turn === 90 ? [h - y, x] : turn === 180 ? [w - x, h - y] : turn === 270 ? [y, w - x] : [x, y])

// A strip of metal under the holes, by the name of any of them.
export function strip(hole: string) {
  const m = /^(top|bot)([+-])\d+$/.exec(hole)
  if (m) return m[1] + m[2]
  const n = /^([a-j])(\d+)$/.exec(hole)
  return n ? n[2] + (n[1] <= 'e' ? 'a' : 'f') : hole
}

export type Bench = { parts: Map<string, Placed>; wires: WireItem[]; seat: Map<string, string>; nets: Net[]; netOf: Map<string, Net>; missing: { wire: WireItem; end: string }[] }
// Where everything stands and what is connected. Nothing of it is saved, so nothing can disagree with the drawing.
// `above` shows what stands in a breadboard from above. Its legs and all that is connected are the same.
export function bench(items: Items, above = false): Bench {
  const parts = new Map<string, Placed>(),
    wires: WireItem[] = [],
    list: PartItem[] = []
  for (const i of items.values())
    if (i.type === 'part' && partOf.has(String(i.part))) list.push(i as PartItem)
    else if (i.type === 'wire') wires.push(i as WireItem)
  function place(item: PartItem, x: number, y: number) {
    const part = partOf.get(item.part)!,
      top = above && item.on ? topOf(item.part) : undefined,
      art = top ?? places[item.part],
      turn = item.turn ?? 0,
      w0 = art?.w ?? 100,
      h0 = art?.h ?? 60,
      [w, h] = turn % 180 ? [h0, w0] : [w0, h0]
    const pins = new Map<string, XY>()
    for (const [name, [px, py]] of Object.entries(art?.pins ?? {})) {
      const [a, b] = spin(px, py, w0, h0, turn, item.flip)
      pins.set(name, [x + a, y + b])
    }
    parts.set(item.id, { id: item.id, item, part, x, y, w, h, turn, box: [x, y, x + w, y + h], pins, ...(top && { top }) })
  }
  for (const i of list) if (!i.on) place(i, i.x ?? 0, i.y ?? 0)
  // What stands in a breadboard has the place of its first pin, so it moves along.
  for (const i of list)
    if (i.on) {
      const hole = parts.get(i.on)?.pins.get(i.hole ?? ''),
        art = (above && topOf(i.part)) || places[i.part],
        first = art && Object.values(art.pins)[0]
      if (!hole || !first) place(i, i.x ?? 0, i.y ?? 0)
      else {
        const [a, b] = spin(first[0], first[1], art.w, art.h, i.turn ?? 0, i.flip)
        place(i, hole[0] - a, hole[1] - b)
      }
    }
  const root = new Map<string, string>()
  const find = (k: string): string => {
    let r = k
    while (root.has(r) && root.get(r) !== r) r = root.get(r)!
    while (root.get(k) !== r && root.has(k)) {
      const next = root.get(k)!
      root.set(k, r)
      k = next
    }
    if (!root.has(r)) root.set(r, r)
    return r
  }
  const join = (a: string, b: string) => {
    const [x, y] = [find(a), find(b)]
    if (x !== y) root.set(x, y)
  }
  const node = (id: string, pin: string) => {
    const p = parts.get(id)
    return isBoard(p?.part) ? id + '.' + strip(pin) : id + '.' + pin
  }
  // Which hole a leg is in: found by its place, on every breadboard that lies under it.
  const seat = new Map<string, string>()
  const boards = [...parts.values()].filter((p) => isBoard(p.part))
  const holes = new Map<string, Map<string, string>>()
  const cell = (x: number, y: number) => Math.round(x / 4) + ',' + Math.round(y / 4)
  for (const b of boards) {
    const at = new Map<string, string>()
    for (const [name, [x, y]] of b.pins) at.set(cell(x, y), name)
    holes.set(b.id, at)
  }
  for (const p of parts.values()) {
    if (p.item.on)
      for (const [pin, [x, y]] of p.pins)
        for (const b of boards) {
          if (b.id !== p.item.on) continue
          const at = holes.get(b.id)!
          let found: string | undefined
          for (const dx of [0, -4, 4]) for (const dy of [0, -4, 4]) found ??= at.get(cell(x + dx, y + dy))
          if (found) {
            seat.set(p.id + '.' + pin, b.id + '.' + found)
            join(p.id + '.' + pin, node(b.id, found))
          }
        }
    const host = p.item.mountedOn ? parts.get(p.item.mountedOn) : undefined
    if (host) for (const [from, to] of shieldPins(p.part, host.part)) join(node(p.id, from), node(host.id, to))
    for (const [first, ...rest] of p.part.joins ?? []) for (const other of rest) join(p.id + '.' + first, p.id + '.' + other)
  }
  const missing: Bench['missing'] = []
  for (const w of wires) {
    const ends = [w.a, w.b].map((end) => {
      const [id, pin] = split(end)
      if (!parts.get(id)?.pins.has(pin)) missing.push({ wire: w, end })
      return node(id, pin)
    })
    join(ends[0], ends[1])
  }
  const groups = new Map<string, string[]>()
  for (const p of parts.values())
    if (!isBoard(p.part))
      for (const pin of p.pins.keys()) {
        const r = find(p.id + '.' + pin)
        groups.set(r, [...(groups.get(r) ?? []), p.id + '.' + pin])
      }
  const nets: Net[] = [],
    netOf = new Map<string, Net>(),
    byRoot = new Map<string, Net>(),
    names = new Map<string, number>()
  const about = (end: string): Pin | undefined => {
    const [id, pin] = split(end)
    return parts.get(id)?.part.pins[pin]
  }
  // Those between parts first, so their numbers have no gaps.
  const between = (pins: string[]) => pins.some((p) => split(p)[0] !== split(pins[0])[0])
  for (const [r, pins] of [...groups].sort((a, b) => Number(between(b[1])) - Number(between(a[1])))) {
    const all = pins.map(about),
      volts = all.map((p) => p?.gives).filter((v) => v !== undefined)
    const net: Net = { id: r, name: '', pins }
    if (all.some((p) => p?.ground)) net.ground = true
    if (volts.length) net.volts = Math.max(...volts)
    const signal = pins.find((e) => about(e)?.io) ?? pins.find((e) => !isJoint(parts.get(split(e)[0])?.part)) ?? pins[0]
    let name = net.ground ? 'GND' : net.volts ? net.volts + ' V' : split(signal)[1].replace(/\.\d+$/, '')
    if (!net.ground && !net.volts) {
      const wanted = pins.map((e) => about(e)?.wants).find((v) => v === 'sda' || v === 'scl')
      if (wanted) name = wanted.toUpperCase()
    }
    // Two legs that meet, with no chip and no supply: the legs have no name worth a line.
    if (!net.ground && !net.volts && pins.every((e) => !about(e)?.io && !about(e)?.wants)) name = 'Net'
    const n = (names.get(name) ?? 0) + 1
    names.set(name, n)
    net.name = n > 1 || name === 'Net' ? name + ' ' + n : name
    nets.push(net)
    byRoot.set(r, net)
    for (const p of pins) netOf.set(p, net)
  }
  // Holes too, so a wire that is pulled to one knows where it arrives.
  for (const b of boards)
    for (const hole of b.pins.keys()) {
      const net = byRoot.get(find(node(b.id, hole)))
      if (net) netOf.set(b.id + '.' + hole, net)
    }
  return { parts, wires, seat, nets, netOf, missing }
}
// The way a pin looks out of its part. None in a breadboard.
export function outOf(p: Placed, pin: string, at = p.pins.get(pin)): Dir | undefined {
  if (isBoard(p.part) || isJoint(p.part)) return
  if (!at) return
  const d: [Dir, number][] = [
    ['left', at[0] - p.box[0]],
    ['right', p.box[2] - at[0]],
    ['up', at[1] - p.box[1]],
    ['down', p.box[3] - at[1]],
  ]
  d.sort((a, b) => a[1] - b[1])
  // Not over another pin of its own, such as the sleeve of a plug below its centre.
  const free = d.find(([way]) => {
    const flat = way === 'left' || way === 'right' ? 0 : 1,
      on = way === 'left' || way === 'up' ? -1 : 1
    return ![...p.pins].some(([name, o]) => name !== pin && Math.abs(o[1 - flat] - at[1 - flat]) < 8 && (o[flat] - at[flat]) * on > 1)
  })
  return (free ?? d[0])[0]
}
