import type { WorkFile } from '../../work/file'
import { newId, slot, withInside, type Edit, type Item } from '../../work/model'
import { flatten } from './layout'
import { box, matrix, number, span, type Cut } from './timeline'
import type { Film, Layer, Point } from './schema'

// What holds a layer, from the nearest group up to the scene.
export function above(file: WorkFile, l?: Item) {
  const list: Layer[] = []
  for (let at = l?.in && file.get(l.in); at && list.length < 12; at = at.in ? file.get(at.in) : undefined) list.push(at as Layer)
  return list
}
// The frame of the film a layer counts its start from, and how long what holds it plays.
export function timeOf(file: WorkFile, l: Item, cut: Cut | undefined, total: number) {
  if (!l.in || !cut) return { base: 0, room: total }
  let base = cut.start,
    room = cut.scene.length
  for (const g of above(file, l).reverse().slice(1)) {
    base += (g.start ?? 0) - (g.offset ?? 0)
    room = span(g, room) + (g.offset ?? 0)
  }
  return { base, room }
}
// A layer with everything in it under new ids. The first edit is the layer itself.
export function copyOf(file: WorkFile, l: Item, patch: Record<string, unknown>): Edit[] {
  const ids = new Map<string, string>(),
    all: Item[] = []
  const take = (i: Item) => {
    ids.set(i.id, newId())
    all.push(i)
    file.in(i.id).forEach(take)
  }
  take(l)
  return all.map((i) => {
    const data = { ...i, id: ids.get(i.id)!, ...(i === l ? patch : { in: ids.get(i.in!)! }) } as Layer
    if (data.mask && ids.has(data.mask.layer)) data.mask = { ...data.mask, layer: ids.get(data.mask.layer)! }
    return { id: data.id, data }
  })
}
const shifted = (l: Layer, name: 'x' | 'y', by: number, now: number): Record<string, unknown> => {
  const points = l.keys?.[name]
  return points?.length ? { ['keys/' + name]: points.map((pt: Point) => ({ ...pt, value: pt.value + by })) } : { [name]: now + by }
}
const tidy = (n: number) => Math.round(n * 100) / 100
// Puts layers of one place into a new group that fits around them. Masks go along.
export function group(file: WorkFile, ids: string[], film: Film, base: number, frame: number) {
  const all = file.in(file.get(ids[0])?.in) as Layer[],
    picked = new Set(ids)
  for (let before = 0; before !== picked.size;) {
    before = picked.size
    for (const l of all) if (l.mask && (picked.has(l.id) || picked.has(l.mask.layer))) picked.add(l.id).add(l.mask.layer)
  }
  const list = all.filter((l) => picked.has(l.id))
  if (!list.length) return
  const xs: number[] = [],
    ys: number[] = []
  for (const l of list) {
    const local = Math.max(0, frame - base - (l.start ?? 0) + (l.offset ?? 0)),
      rect = box(l, film, local),
      m = flatten(matrix(l, film, local, rect), rect)
    for (const [x, y] of [
      [0, 0],
      [rect.w, 0],
      [0, rect.h],
      [rect.w, rect.h],
    ]) {
      xs.push(m[0] * x + m[2] * y + m[4])
      ys.push(m[1] * x + m[3] * y + m[5])
    }
  }
  const x = Math.floor(Math.min(...xs)),
    y = Math.floor(Math.min(...ys)),
    w = Math.max(1, Math.ceil(Math.max(...xs)) - x),
    h = Math.max(1, Math.ceil(Math.max(...ys)) - y)
  const id = newId(),
    last = all.indexOf(list.at(-1)!)
  const edits: Edit[] = [{ id, data: { type: 'group', name: 'Group', in: list[0].in, at: slot(all, last + 1), x, y, w, h } }]
  for (const l of list) edits.push({ id: l.id, set: { in: id, ...shifted(l, 'x', -x, l.x ?? 0), ...shifted(l, 'y', -y, l.y ?? 0) } })
  return { id, edits }
}
// Lets the layers of a group go, where they stand at this frame. `lost` tells that
// the group did more than that, such as effects.
export function ungroup(file: WorkFile, g: Layer, film: Film, base: number, frame: number) {
  const all = file.in(g.in),
    inside = file.in(g.id) as Layer[],
    at = Math.max(0, frame - base - (g.start ?? 0) + (g.offset ?? 0)),
    rect = box(g, film, at),
    m = matrix(g, film, at, rect),
    scale = number(g, 'scale', at),
    late = (g.start ?? 0) - (g.offset ?? 0)
  let next = all
  const edits: Edit[] = []
  let index = all.findIndex((i) => i.id === g.id) + 1
  for (const l of inside) {
    const start = (l.start ?? 0) + late,
      place = slot(next, index)
    const local = Math.max(0, at - (l.start ?? 0) + (l.offset ?? 0)),
      own = box(l, film, local),
      ax = own.w * number(l, 'anchorX', local),
      ay = own.h * number(l, 'anchorY', local)
    const from = [own.x + ax, own.y + ay],
      q = m[6] * from[0] + m[7] * from[1] + m[8] || 1
    const to = [(m[0] * from[0] + m[1] * from[1] + m[2]) / q, (m[3] * from[0] + m[4] * from[1] + m[5]) / q]
    const set: Record<string, unknown> = {
      in: g.in,
      at: place,
      ...shifted(l, 'x', tidy(to[0] - from[0]), l.x ?? 0),
      ...shifted(l, 'y', tidy(to[1] - from[1]), l.y ?? 0),
    }
    if (rect.rotate && !l.keys?.rotate?.length) set.rotate = (l.rotate ?? 0) + rect.rotate
    if (scale !== 1 && !l.keys?.scale?.length) set.scale = (l.scale ?? 1) * scale
    if (rect.opacity !== 1 && !l.keys?.opacity?.length) set.opacity = (l.opacity ?? 1) * rect.opacity
    if (late) {
      set.start = Math.max(0, start)
      if (start < 0) set.offset = (l.offset ?? 0) - start
    }
    edits.push({ id: l.id, set })
    next = [...next.slice(0, index), { ...l, at: place }, ...next.slice(index)]
    index++
  }
  // Naming what lies deeper keeps it from going with the group.
  const kept = new Set(inside.map((l) => l.id))
  for (const id of withInside(file.items.values(), kept)) if (!kept.has(id)) edits.push({ id, set: {} })
  edits.push({ id: g.id, drop: true })
  const lost = !!(g.effects?.length || g.mask || g.blend || Object.keys(g.keys ?? {}).length || g.route || g.tiltX || g.tiltY || g.skewX || g.skewY)
  return { edits, lost }
}
// What goes with layers that are removed: clips and tables nobody else uses, and masks.
export function removal(file: WorkFile, ids: string[]): Edit[] {
  const gone = withInside(file.items.values(), ids),
    edits: Edit[] = ids.map((id) => ({ id, drop: true })),
    loose = new Set<string>()
  const uses = (i: Item) => [String((i as Layer).media ?? ''), ...((i as Layer).effects ?? []).map((e) => e.lut ?? '')].filter(Boolean)
  for (const id of gone) uses(file.get(id)!).forEach((u) => loose.add(u))
  for (const i of file.items.values()) {
    if (gone.has(i.id)) continue
    uses(i).forEach((u) => loose.delete(u))
    if ((i as Layer).mask && gone.has((i as Layer).mask!.layer)) edits.push({ id: i.id, set: { mask: null } })
  }
  for (const id of loose) if (['media', 'lut'].includes(file.get(id)?.type ?? '')) edits.push({ id, drop: true })
  return edits
}
// A scene that shows itself, over others or not, has no end.
export function shows(file: WorkFile, scene: string, wanted: string, seen = new Set<string>()): boolean {
  if (scene === wanted) return true
  if (seen.has(scene)) return false
  seen.add(scene)
  const look = (id: string): boolean =>
    (file.in(id) as Layer[]).some((l) => (l.type === 'nest' ? shows(file, l.scene!, wanted, seen) : l.type === 'group' && look(l.id)))
  return look(scene)
}
