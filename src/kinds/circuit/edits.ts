import { inOrder, many, newId, slot, type Edit, type Item, type Items } from '../../work/model'
import { bench, isBoard, pitch, split, strip, type Bench, type PartItem, type Placed, type XY } from './net'
import { places } from './art/index'
import { partOf } from './parts/index'

// What a hand does to a circuit, as edits. The canvas, the keys and the menus all come here.
export const last = (items: Items) => slot([...items.values()].filter((i) => !i.in).sort(inOrder))
// Holes with a leg or the end of a wire in them. A hole takes one.
export function taken(b: Bench, but?: Set<string>) {
  const out = new Set<string>()
  for (const [leg, hole] of b.seat) if (!but?.has(split(leg)[0])) out.add(hole)
  for (const w of b.wires) if (!but?.has(w.id)) (out.add(w.a), out.add(w.b))
  return out
}
const holeAt = (board: Placed, [x, y]: XY, reach: number) => {
  let best: string | undefined,
    far = reach
  for (const [name, [px, py]] of board.pins) {
    const d = Math.hypot(px - x, py - y)
    if (d <= far) ((best = name), (far = d))
  }
  return best
}
// The hole its first pin goes into when it is let go here, if all of its legs find a free one.
export function seatOf(b: Bench, p: Placed, full = taken(b, new Set([p.id]))) {
  if (!p.part.plugs) return
  const legs = [...p.pins.values()]
  for (const board of b.parts.values()) {
    if (!isBoard(board.part) || !legs.length) continue
    const hole = holeAt(board, legs[0], 15)
    if (!hole) continue
    const at = board.pins.get(hole)!,
      dx = at[0] - legs[0][0],
      dy = at[1] - legs[0][1],
      holes = legs.map(([x, y]) => holeAt(board, [x + dx, y + dy], 5))
    if (holes.every((h) => h && !full.has(board.id + '.' + h))) return { on: board.id, hole, holes: holes as string[] }
  }
}
// A free hole on the same strip of metal, for a wire to where a leg already is.
export function beside(b: Bench, end: string, full = taken(b)): string | undefined {
  const [id, hole] = split(b.seat.get(end) ?? end),
    board = b.parts.get(id)
  if (!isBoard(board?.part)) return end
  if (!full.has(id + '.' + hole)) return id + '.' + hole
  const from = board!.pins.get(hole)!,
    under = [...b.parts.values()].filter((p) => p.item.on === id)
  const free = [...board!.pins]
    .filter(([name, [x, y]]) => strip(name) === strip(hole) && !full.has(id + '.' + name) && !under.some((p) => x > p.box[0] && x < p.box[2] && y > p.box[1] && y < p.box[3]))
    .sort((a, c) => Math.hypot(a[1][0] - from[0], a[1][1] - from[1]) - Math.hypot(c[1][0] - from[0], c[1][1] - from[1]))
    .map(([name]) => id + '.' + name)[0]
  // A tall part lies over its whole column. Then the wire goes to its leg.
  return free ?? (b.seat.has(end) ? end : undefined)
}
// Two cables that meet: a joint in the middle of one, which becomes two, and the end for the other.
export function jointOn(items: Items, wire: string, [x, y]: XY): { end: string; edits: Edit[] } {
  const w = items.get(wire)!,
    joint = newId(),
    end = joint + '.1',
    size = places['wire-joint'],
    [first, second] = many(2, last(items)),
    round = (n: number) => Math.round(n * 10) / 10
  return {
    end,
    edits: [
      { id: joint, data: { type: 'part', part: 'wire-joint', x: round(x - size.w / 2), y: round(y - size.h / 2), at: first } },
      { id: newId(), data: { type: 'wire', a: end, b: String(w.b), ...(w.color ? { color: w.color } : {}), at: second } },
      { id: wire, set: { b: end, via: null } },
    ],
  }
}
export const partData = (part: string) => {
  const set = Object.fromEntries(Object.entries(partOf.get(part)?.set ?? {}).map(([k, s]) => [k, s.start]))
  return { type: 'part', part, ...(Object.keys(set).length && { set }) }
}
// A new part, put where it was let go, or in the first place where nothing is.
export function addPart(items: Items, part: string, at?: XY, middle: XY = [0, 0]): Edit | undefined {
  const size = places[part]
  if (!size) return
  const id = newId(),
    data = { ...partData(part), at: last(items) }
  const trial = (x: number, y: number) => bench(new Map([...items, [id, { id, ...data, x, y } as Item]]))
  if (at) {
    const b = trial(at[0] - size.w / 2, at[1] - size.h / 2),
      seat = seatOf(b, b.parts.get(id)!)
    return { id, data: { ...data, ...(seat ? { on: seat.on, hole: seat.hole } : { x: Math.round(at[0] - size.w / 2), y: Math.round(at[1] - size.h / 2) }) } }
  }
  const b = bench(items),
    boxes = [...b.parts.values()].map((p) => p.box)
  // Round and round the middle, further out each time.
  for (let i = 0; i < 400; i++) {
    const r = 34 * Math.sqrt(i) * 2,
      a = i * 2.4,
      x = Math.round(middle[0] + Math.cos(a) * r * 1.4 - size.w / 2),
      y = Math.round(middle[1] + Math.sin(a) * r - size.h / 2)
    if (!boxes.some((v) => x < v[2] + 50 && x + size.w > v[0] - 50 && y < v[3] + 60 && y + size.h > v[1] - 60)) return { id, data: { ...data, x, y } }
  }
  return { id, data: { ...data, x: Math.round(middle[0]), y: Math.round(middle[1]) } }
}
// Copies with the wires between them.
export function copies(items: Items, ids: string[], by = 60): { ids: string[]; edits: Edit[] } {
  const b = bench(items),
    chosen = ids.map((id) => items.get(id)).filter((i): i is Item => !!i && (i.type === 'part' || i.type === 'note')),
    fresh = new Map(chosen.map((i) => [i.id, newId()]))
  const wires = b.wires.filter((w) => fresh.has(split(w.a)[0]) && fresh.has(split(w.b)[0])),
    at = many(chosen.length + wires.length, last(items))
  const edits = chosen.map((i, k): Edit => {
    const { id, name, on, hole, x, y, at: _, ...rest } = i as PartItem,
      p = b.parts.get(id),
      stays = on && fresh.get(on)
    return { id: fresh.get(id)!, data: { ...rest, at: at[k], ...(stays ? { on: stays, hole } : { x: Math.round((p?.x ?? x ?? 0) + by), y: Math.round((p?.y ?? y ?? 0) + by) }) } }
  })
  const moved = (end: string) => fresh.get(split(end)[0]) + '.' + split(end)[1]
  wires.forEach((w, k) => edits.push({ id: newId(), data: { type: 'wire', a: moved(w.a), b: moved(w.b), ...(w.color && { color: w.color }), at: at[chosen.length + k] } }))
  return { ids: [...fresh.values()], edits }
}
export const turned = (items: Items, ids: string[], back = false) => stood(items, ids, (p) => ({ turn: (p.turn + (back ? 270 : 90)) % 360 }))
// Left and right change places as it is seen, whichever way it is turned.
export const flipped = (items: Items, ids: string[]) => stood(items, ids, (p) => ({ turn: (360 - p.turn) % 360, flip: !p.item.flip }))
function stood(items: Items, ids: string[], how: (p: Placed) => { turn: number; flip?: boolean }): Edit[] {
  const b = bench(items)
  return ids.flatMap((id): Edit[] => {
    const p = b.parts.get(id)
    if (!p || p.item.locked) return []
    const now = how(p),
      set = { turn: now.turn || null, ...('flip' in now && { flip: now.flip || null }) },
      swaps = (p.turn + now.turn) % 180 !== 0
    if (!p.item.on) return [{ id, set: swaps ? { ...set, x: Math.round(p.x + (p.w - p.h) / 2), y: Math.round(p.y + (p.h - p.w) / 2) } : set }]
    // In a breadboard it turns around its first leg, or is mirrored in its place. If the others find no hole there, it goes to the nearest place where they do,
    // and only without one it comes out.
    const board = b.parts.get(p.item.on)!,
      full = taken(b, new Set([id])),
      from = board.pins.get(p.item.hole!) ?? [p.x, p.y],
      q = bench(new Map([[board.id, board.item], [id, { ...p.item, ...now }]])).parts.get(id)!,
      // Mirrored it stays where it stood, so its first leg goes to the other end.
      goal = now.flip === undefined ? from : [from[0] + p.x - q.x, from[1] + p.y - q.y],
      near = [...board.pins].map(([hole, at]) => ({ hole, far: Math.hypot(at[0] - goal[0], at[1] - goal[1]) })).filter((v) => v.far < 6 * pitch).sort((a, c) => a.far - c.far)
    for (const { hole } of near) {
      const at = board.pins.get(hole)!,
        [dx, dy] = [at[0] - from[0], at[1] - from[1]]
      const seat = seatOf(b, { ...q, pins: new Map([...q.pins].map(([k, [x, y]]) => [k, [x + dx, y + dy]])) }, full)
      if (seat?.on === board.id) return [{ id, set: { ...set, hole: seat.hole } }]
    }
    return [{ id, set: { ...set, on: null, hole: null, x: Math.round(q.x), y: Math.round(q.y) } }]
  })
}
