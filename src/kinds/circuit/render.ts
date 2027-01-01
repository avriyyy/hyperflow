import { pictures, places, type Art } from './art/index'
import { bench, isBoard, isJoint, outOf, split, type Bench, type Dir, type Net, type Placed, type WireItem, type XY } from './net'
import { route, type Box, type Way } from './route'

export const art = new Map<string, Art>()
// The pictures of these parts, once. Undefined when they are all here.
export function artFor(ids: Iterable<string>) {
  const missing = [...new Set(ids)].filter((id) => !art.has(id) && pictures[id])
  return missing.length ? Promise.all(missing.map(async (id) => art.set(id, await pictures[id]()))) : undefined
}
// By meaning: ground dark, supply warm, a bus always in its color, the others by turns.
const others = ['#2f9e6b', '#8a5cd6', '#e2761b', '#1c9bb0', '#c2417f', '#7a8a1f', '#5566dd', '#a0522d']
const fixed: Record<string, string> = { SDA: '#3b7dd8', SCL: '#d9a900' }
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const far = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]))
// The cable a part comes with, such as the orange one of a servo, goes on in its color. The red and the black one of a motor do not
// when they go to a transistor: there they would look like supply and ground.
const own = (b: Bench, net: Net) => {
  for (const e of net.pins) {
    const [id, pin] = split(e),
      color = places[b.parts.get(id)?.part.id ?? '']?.leads?.[pin]
    if (color && !/^[+-]$/.test(pin) && Math.min(...rgb(color)) < 190) return color
  }
}
export function colors(b: Bench) {
  const out = new Map<string, string>()
  for (const net of b.nets) {
    const color = net.ground ? '#2b2b33' : net.volts ? (net.volts > 4 ? '#d22f27' : '#ee5a3c') : (fixed[net.name.split(' ')[0]] ?? own(b, net))
    if (color) out.set(net.id, color)
  }
  const used = [...out.values()],
    free = others.filter((c) => !used.some((u) => far(c, u) < 70)),
    turns = free.length ? free : others
  let n = 0
  for (const net of b.nets) if (!out.has(net.id)) out.set(net.id, net.pins.length > 1 ? turns[n++ % turns.length] : turns[0])
  return out
}
export const netOf = (b: Bench, w: WireItem): Net | undefined => b.netOf.get(w.a) ?? b.netOf.get(w.b)
// Every way with what it was laid for. While something is dragged only wires that touch it, or lie under it, are laid again.
export type Laid = { ways: Map<string, Way>; keys: Map<string, string>; walls: Box[] }
const through = (way: Way, box: Box) =>
  way.points.some((p, i, all) => {
    const q = all[i + 1] ?? p
    return Math.max(p[0], q[0]) > box[0] && Math.min(p[0], q[0]) < box[2] && Math.max(p[1], q[1]) > box[1] && Math.min(p[1], q[1]) < box[3]
  })
function leave([x, y]: XY, over: Box[], legs: XY[], all: Box[]): Dir {
  const ways: [Dir, number][] = [
    ['left', x - Math.min(...over.map((v) => v[0]))],
    ['right', Math.max(...over.map((v) => v[2])) - x],
    ['up', y - Math.min(...over.map((v) => v[1]))],
    ['down', Math.max(...over.map((v) => v[3])) - y],
  ]
  const free = ways.filter(([d, far]) => !legs.some(([a, b]) => {
    const [along, aside] = d === 'left' ? [x - a, b - y] : d === 'right' ? [a - x, b - y] : d === 'up' ? [y - b, a - x] : [b - y, a - x]
    return along > 2 && along < far && Math.abs(aside) < 5
  }) && !all.some((v) => {
    if (over.includes(v)) return false
    const [near, side] = d === 'left' ? [x - v[2], y > v[1] && y < v[3]] : d === 'right' ? [v[0] - x, y > v[1] && y < v[3]] : d === 'up' ? [y - v[3], x > v[0] && x < v[2]] : [v[1] - y, x > v[0] && x < v[2]]
    return side && near >= 0 && near < far
  }))
  return (free.length ? free : ways).sort((a, b) => a[1] - b[1])[0][0]
}
// While dragging, keep stationary wires and stretch only the moving connections.
// Drop runs the full router again, including obstacle avoidance.
export function dragWires(b: Bench, start: Laid): Laid {
  const ways = new Map<string, Way>()
  const pin = (end: string) => {
    const [id, name] = split(end)
    return b.parts.get(id)?.pins.get(name)
  }
  for (const w of b.wires) {
    const a = pin(w.a), z = pin(w.b)
    if (!a || !z) continue
    const old = start.ways.get(w.id), first = old?.points[0], last = old?.points.at(-1)
    if (old && first && last && first[0] === a[0] && first[1] === a[1] && last[0] === z[0] && last[1] === z[1]) ways.set(w.id, old)
    else ways.set(w.id, { points: [a, ...(w.via ?? []), z] })
  }
  return { ways, keys: new Map(), walls: [] }
}
export function lay(b: Bench, was?: Laid): Laid {
  const walls: Box[] = [],
    soft: Box[] = [],
    pins: XY[] = []
  for (const p of b.parts.values()) if (!isJoint(p.part)) (isBoard(p.part) ? soft : walls).push(p.box)
  // Holes that a part lies over are in nobody's way: a cable from one of them goes over the others to the side of that part.
  const covered = walls.slice()
  for (const p of b.parts.values()) for (const at of p.pins.values()) if (!isBoard(p.part) || !covered.some((v) => at[0] > v[0] && at[0] < v[2] && at[1] > v[1] && at[1] < v[3])) pins.push(at)
  for (const l of labels(b)) walls.push(l.box)
  const legs = [...b.parts.values()].filter((p) => !isBoard(p.part)).flatMap((p) => [...p.pins.values()])
  const keys = new Map<string, string>()
  const asks = b.wires.flatMap((w) => {
    const [a, c] = [w.a, w.b].map((end) => {
      const [id, pin] = split(end),
        p = b.parts.get(id),
        at = p?.pins.get(pin)
      if (!at) return
      // A hole under a part that lies over it: the cable comes out on the nearest side where no leg is in its way.
      const over = isBoard(p?.part) ? covered.filter((v) => at[0] > v[0] && at[0] < v[2] && at[1] > v[1] && at[1] < v[3]) : []
      return { x: at[0], y: at[1], out: over.length ? leave(at, over, legs, covered) : p && outOf(p, pin, at) }
    })
    if (!a || !c) return []
    keys.set(w.id, JSON.stringify([a, c, w.via]))
    return [{ id: w.id, net: netOf(b, w)?.id ?? w.id, a, b: c, via: w.via }]
  })
  const old = new Set(was?.walls.map(String)),
    fresh = walls.filter((v) => !old.has(String(v))),
    keep = new Map([...(was?.ways ?? [])].filter(([id, way]) => keys.has(id) && keys.get(id) === was!.keys.get(id) && !fresh.some((v) => through(way, v))))
  return { ways: route({ walls, soft, pins }, asks, keep), keys, walls }
}
export function line(points: XY[], r = 14) {
  let d = `M${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`
  for (let i = 1; i < points.length - 1; i++) {
    const [p, c, n] = [points[i - 1], points[i], points[i + 1]],
      la = Math.hypot(c[0] - p[0], c[1] - p[1]),
      lb = Math.hypot(n[0] - c[0], n[1] - c[1]),
      k = Math.min(r, la / 2, lb / 2)
    if (!la || !lb) continue
    d += `L${(c[0] - ((c[0] - p[0]) / la) * k).toFixed(1)} ${(c[1] - ((c[1] - p[1]) / la) * k).toFixed(1)}Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${(c[0] + ((n[0] - c[0]) / lb) * k).toFixed(1)} ${(c[1] + ((n[1] - c[1]) / lb) * k).toFixed(1)}`
  }
  const end = points.at(-1)!
  return d + `L${end[0].toFixed(1)} ${end[1].toFixed(1)}`
}
// A cable: a pale edge so it can be told from its neighbors, the wire, a light along it, and its two ends.
export function cable(way: Way, color: string, edge = '#fff') {
  const d = line(way.points),
    ends = [way.points[0], way.points.at(-1)!]
  return (
    `<path class="circuit-edge" d="${d}" fill="none" stroke="${edge}" stroke-opacity=".72" stroke-width="11"/>` +
    `<path class="circuit-core" d="${d}" fill="none" stroke="${color}" stroke-width="7.4" stroke-linecap="round" stroke-linejoin="round"${way.forced ? ' stroke-dasharray="14 12"' : ''}/>` +
    `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".26" stroke-width="1.8" stroke-linecap="round"/>` +
    ends.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.4" fill="${color}"/><circle cx="${x}" cy="${y}" r="1.9" fill="#fff"/>`).join('')
  )
}
const bands = ['#1d1b1a', '#7a4a22', '#c8322b', '#e07b1c', '#e6c21f', '#3f9a47', '#2f63c0', '#7d4bb0', '#8b8b8f', '#f2f0ea']
export function bandsOf(ohms: number) {
  let n = ohms,
    zeros = 0
  while (n >= 100 || (n >= 10 && n % 1 === 0 && zeros < 0)) ((n /= 10), zeros++)
  while (n < 10) ((n *= 10), zeros--)
  n = Math.round(n)
  return [bands[Math.floor(n / 10)], bands[n % 10], zeros === -1 ? '#c9a13b' : zeros < -1 ? '#c4c7cb' : bands[zeros], '#c9a13b']
}
// The plastic of a lamp that is off, and its light.
export const plastic: Record<string, string> = { red: '#982d32', green: '#2b7a45', yellow: '#a8862a', blue: '#2c5ba8', white: '#c9ced6', orange: '#a85a22' }
export const lamps: Record<string, string> = { red: '#d7463e', green: '#35a857', yellow: '#e0b21c', blue: '#328cf2', white: '#dfe6ee', orange: '#ee7a1e' }
// A mirrored part keeps its words and its digits readable: they are mirrored once more, each around its own middle.
const again = (x: number) => `translate(${2 * x} 0) scale(-1 1)`
const readable = (s: string) =>
  s
    .replace(/<text\b[^>]*>/g, (tag) => {
      const x = Number(/\sx="([^"]*)"/.exec(tag)?.[1] ?? 0),
        to = /text-anchor="(\w+)"/.exec(tag)?.[1] ?? 'start',
        turn = /\stransform="([^"]*)"/.exec(tag)?.[1] ?? ''
      return tag
        .replace(/\s(text-anchor|transform)="[^"]*"/g, '')
        .replace(/>$/, ` text-anchor="${to === 'middle' ? to : to === 'end' ? 'start' : 'end'}" transform="${turn} ${again(x)}">`)
    })
    .replace(/(<use\b[^>]*data-live="light"[^>]*\/>){7,}/g, (all) => {
      const tops = [...all.matchAll(/data-name="(?:\w+-)?a" data-at="([\d.]+)/g)].map((m) => +m[1])
      return tops.length ? `<g transform="${again((Math.min(...tops) + Math.max(...tops)) / 2)}">${all}</g>` : all
    })
// A part with what is set on it. What moves is written over this by live.ts.
export function body(p: Placed) {
  let s = p.top?.svg ?? art.get(p.item.part)?.body ?? `<rect width="${p.w}" height="${p.h}" rx="8" fill="#d9dbe0"/>`
  const set = p.item.set ?? {}
  if (p.item.part === 'resistor-axial') {
    const list = bandsOf(Number(set.ohms ?? 220))
    s = s.replace(/(<[^>]*data-live="band"[^>]*data-name="(\d)"[^>]*>)/g, (tag, _, n: string) => tag.replace(/\bfill="[^"]*"/, `fill="${list[+n - 1]}"`))
  }
  if (p.item.part === 'led-5mm') s = s.replace(/(<g[^>]*data-live="light"[^>]*?)\bcolor="[^"]*"/, `$1color="${plastic[String(set.color ?? 'red')] ?? plastic.red}"`)
  const [w, h] = p.turn % 180 ? [p.h, p.w] : [p.w, p.h]
  const turn = p.turn === 90 ? `translate(${h} 0) rotate(90)` : p.turn === 180 ? `translate(${w} ${h}) rotate(180)` : p.turn === 270 ? `translate(0 ${w}) rotate(270)` : ''
  return p.item.flip ? `<g data-flip="" transform="${turn}translate(${w} 0) scale(-1 1)">${readable(s)}</g>` : turn ? `<g transform="${turn}">${s}</g>` : s
}
export const defsFor = (ids: Iterable<string>) => [...new Set(ids)].map((id) => art.get(id)?.defs ?? '').join('')
// Breadboards at the bottom, then what stands in them, then what lies on the table. In a breadboard the part whose legs are nearer to
// you stands in front of the ones behind it, whichever came first.
const level = (p: Placed) => (isBoard(p.part) ? 0 : p.item.on ? 1 : 2)
const foot = (p: Placed) => (p.item.on ? Math.round(Math.max(...[...p.pins.values()].map(([, y]) => y))) : 0)
export const order = (a: Placed, b: Placed) => level(a) - level(b) || foot(a) - foot(b) || (a.item.at < b.item.at ? -1 : 1)

// The name of a part beside its picture, where no pin and so no wire is in the way. In a breadboard there is no room for it.
export type Label = { id: string; text: string; x: number; y: number; box: Box }
export function labels(b: Bench): Label[] {
  const size = 24
  return [...b.parts.values()].flatMap((p) => {
    if (p.item.on || !p.item.name || p.w < 140) return []
    const wide = p.item.name.length * size * 0.56,
      ups = [...p.pins].filter(([pin]) => outOf(p, pin) === 'up').map(([, [x]]) => x),
      downs = [...p.pins].filter(([pin]) => outOf(p, pin) === 'down').map(([, [x]]) => x),
      left = p.x,
      free = (xs: number[], from: number) => !xs.some((x) => x > from - 14 && x < from + wide + 14)
    const middle = p.x + (p.w - wide) / 2
    const [x, above] = isBoard(p.part) ? [left, false] : free(ups, middle) ? [middle, true] : free(ups, left) ? [left, true] : free(downs, middle) ? [middle, false] : [left, false]
    const y = above ? p.y - 16 : p.y + p.h + size + 8
    return [{ id: p.id, text: p.item.name, x, y, box: [x, y - size, x + wide, y + 6] as Box }]
  })
}
