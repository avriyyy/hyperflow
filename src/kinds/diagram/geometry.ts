import { childrenOf, type Items, type Item } from '../../work/model'
import { bounds, overlaps } from './layout'
import { dimensions, ref, type Block, type Box, type End, type Link, type Page, type Placed, type Point, type Side } from './schema'
export const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export const plus = (a: Point, b: Point) => ({ x: a.x + b.x, y: a.y + b.y })
export const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export function rotate(p: Point, b: Box, angle = 0) {
  if (!angle) return p
  const c = center(b),
    a = (angle * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a)
  return { x: c.x + (p.x - c.x) * cos - (p.y - c.y) * sin, y: c.y + (p.y - c.y) * cos + (p.x - c.x) * sin }
}
export const pointsBox = (ps: Point[], pad = 0) =>
  bounds(
    ps.map((p) => ({ ...p, w: 0, h: 0 })),
    pad,
  )
export function extent(n: Placed) {
  const { x, y, w, h, rotation } = n
  if (n.type === 'shape' && n.lifeline) return { x, y, w, h: h + n.lifeline }
  return rotation
    ? pointsBox(
        [
          { x, y },
          { x: x + w, y },
          { x, y: y + h },
          { x: x + w, y: y + h },
        ].map((p) => rotate(p, n, rotation)),
      )
    : { x, y, w, h }
}
// Large or page-spanning objects stay in one overflow bucket.
export class Grid<T> {
  cells = new Map<number, T[]>()
  large: T[] = []
  all: T[] = []
  keys(b: Box) {
    const keys: number[] = [],
      right = Math.floor((b.x + b.w) / 320),
      bottom = Math.floor((b.y + b.h) / 320)
    for (let x = Math.floor(b.x / 320); x <= right; x++)
      for (let y = Math.floor(b.y / 320); y <= bottom; y++) {
        if (keys.length === 128) return []
        keys.push(x * 1000000 + y)
      }
    return keys
  }
  add(b: Box, v: T) {
    this.all.push(v)
    const keys = this.keys(b)
    if (!keys.length) this.large.push(v)
    for (const key of keys) {
      const bucket = this.cells.get(key)
      if (bucket) bucket.push(v)
      else this.cells.set(key, [v])
    }
  }
  near(b: Box) {
    const keys = this.keys(b)
    if (!keys.length) return this.all
    const result = new Set(this.large)
    for (const k of keys) for (const v of this.cells.get(k) ?? []) result.add(v)
    return result
  }
}
export function nearest(b: Box, p: Point): Side {
  const { x, y } = minus(p, center(b))
  return Math.abs(x) * b.h > Math.abs(y) * b.w ? (x > 0 ? 'right' : 'left') : y > 0 ? 'bottom' : 'top'
}
export const normals = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } }
export function port(n: Placed, side: Side, row?: number) {
  const d = normals[side],
    p = center(n)
  p.x += (d.x * n.w) / 2
  p.y += (d.y * n.h) / 2
  if (d.x && row !== undefined && n.type === 'table') p.y = n.y + 36 + ((row + 0.5) * (n.h - 36)) / Math.max(1, n.rows.length)
  if (n.type === 'shape' && d.x) {
    if (n.shape === 'triangle') p.x -= (d.x * n.w) / 4
    if (n.shape === 'parallelogram') p.x -= d.x * n.w * 0.09
  }
  return rotate(p, n, n.rotation)
}
export function hits(a: Point, b: Point, r: Box, pad = 0) {
  let lo = 0,
    hi = 1
  for (const k of ['x', 'y'] as const) {
    const s = r[k] - pad,
      e = r[k] + (k === 'x' ? r.w : r.h) + pad,
      d = b[k] - a[k]
    if (!d) {
      if (a[k] <= s || a[k] >= e) return false
      continue
    }
    const m = (s - a[k]) / d,
      n = (e - a[k]) / d
    lo = Math.max(lo, Math.min(m, n))
    hi = Math.min(hi, Math.max(m, n))
    if (lo >= hi) return false
  }
  return true
}
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y
function simplify(ps: Point[]) {
  const out: Point[] = []
  for (const p of ps) {
    const a = out.at(-2),
      b = out.at(-1)
    if (b && same(b, p)) continue
    if (
      a &&
      b &&
      ((a.x === b.x && b.x === p.x && (p.y - b.y) * (b.y - a.y) >= 0) || (a.y === b.y && b.y === p.y && (p.x - b.x) * (b.x - a.x) >= 0))
    )
      out.pop()
    out.push(p)
  }
  return out.length > 1 ? out : [ps[0], ps.at(-1)!]
}
export function along(ps: Point[], fraction: number, normal = 0) {
  let left = ps.reduce((sum, p, i) => i ? sum + dist(ps[i - 1], p) : sum, 0) * fraction
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1], b = ps[i], length = dist(a, b)
    if (length && (left <= length || i === ps.length - 1)) {
      const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length
      return { x: a.x + dx * left + dy * normal, y: a.y + dy * left - dx * normal }
    }
    left -= length
  }
  return { ...ps.at(-1)! }
}
export function route(l: Link, nodes: Map<string, Placed>, obstacles: Grid<Placed>) {
  const resolve = (e: End) => ('id' in e ? nodes.get(e.id) : undefined)
  const one = resolve(l.from),
    two = resolve(l.to)
  const anchor = (e: End, n?: Placed) => (n ? center(n) : 'x' in e ? e : e.fallback ?? { x: 0, y: 0 })
  const src = anchor(l.from, one),
    dst = anchor(l.to, two)
  if (l.message !== undefined) {
    const y = l.message,
      x = src.x
    return x === dst.x
      ? [
          { x, y },
          { x: x + 54, y },
          { x: x + 54, y: y + 22 },
          { x, y: y + 22 },
        ]
      : [
          { x, y },
          { x: dst.x, y },
        ]
  }
  function connect(e: End, n: Placed | undefined, target: Point, self: Side) {
    if (l.mx && n && 'id' in e && !e.anchor && !e.side && l.line === 'straight') {
      const centerPoint = center(n), toward = rotate(target, n, -(n.rotation ?? 0))
      const dx = toward.x - centerPoint.x, dy = toward.y - centerPoint.y
      const x = dx / (n.w / 2), y = dy / (n.h / 2)
      const size = n.type === 'shape' && n.shape === 'ellipse' ? Math.hypot(x, y)
        : n.type === 'shape' && n.shape === 'diamond' ? Math.abs(x) + Math.abs(y) : Math.max(Math.abs(x), Math.abs(y))
      const end = size ? rotate({ x: centerPoint.x + dx / size, y: centerPoint.y + dy / size }, n, n.rotation) : port(n, self)
      return { end, stub: end }
    }
    if (!n || !('id' in e)) return { end: anchor(e, n), stub: anchor(e, n) }
    const side =
      e.side ??
      (one === two
        ? self
        : e.row !== undefined
          ? target.x < center(n).x
            ? 'left'
            : 'right'
          : nearest(n, rotate(target, n, -(n.rotation ?? 0))))
    const end = e.anchor
      ? rotate(plus({ x: n.x + e.anchor.x * n.w, y: n.y + e.anchor.y * n.h }, e.offset ?? { x: 0, y: 0 }), n, n.rotation)
      : port(n, side, e.row),
      d = normals[side]
    const stub = rotate(plus(rotate(end, n, -(n.rotation ?? 0)), { x: d.x * 18, y: d.y * 18 }), n, n.rotation)
    return { end, stub }
  }
  // A return edge needs its own corridor outside the forward branch.
  if (
    !l.exact &&
    !l.mx &&
    one &&
    two &&
    one !== two &&
    'id' in l.from &&
    'id' in l.to &&
    l.from.side &&
    l.from.side === l.to.side &&
    !l.via?.length &&
    l.line !== 'straight'
  ) {
    const side = l.from.side,
      p = port(one, side, l.from.row),
      q = port(two, side, l.to.row)
    const k = side === 'top' || side === 'bottom' ? 'y' : 'x'
    const v = side === 'top' || side === 'left' ? Math.min(p[k], q[k]) - 36 : Math.max(p[k], q[k]) + 36
    return [p, { ...p, [k]: v }, { ...q, [k]: v }, q]
  }
  const { end: a, stub: s } = connect(l.from, one, l.mx ? l.via?.[0] ?? dst : dst, 'right'),
    { end: b, stub: t } = connect(l.to, two, l.mx ? l.via?.at(-1) ?? src : src, 'top')
  if (l.exact) return [a, ...(l.via ?? []), b]
  if (l.via?.length) {
    if (l.line === 'straight') return [a, ...l.via, b]
    const path = [a, ...l.via, b]
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1],
        q = path[i]
      if (p.x !== q.x && p.y !== q.y) path.splice(i++, 0, i === 2 ? { x: q.x, y: p.y } : { x: p.x, y: q.y })
    }
    return simplify(path)
  }
  if (l.line === 'straight' && one !== two) return [a, b]
  const midX = (s.x + t.x) / 2,
    midY = (s.y + t.y) / 2
  const across = (x: number) => [s, { x, y: s.y }, { x, y: t.y }, t],
    down = (y: number) => [s, { x: s.x, y }, { x: t.x, y }, t]
  const options = s.x !== a.x ? [across(midX), down(midY)] : [down(midY), across(midX)]
  options.push([s, { x: s.x, y: t.y }, t], [s, { x: t.x, y: s.y }, t])
  const blocked = new Set<Placed>()
  function clear(ps: Point[]) {
    const area = pointsBox(ps, 10)
    let ok = true
    for (const original of obstacles.near(area)) {
      const n = nodes.get(original.id) ?? original
      if (n.type === 'group' || n.type === 'ink' || !overlaps(n, area)) continue
      for (let i = 1; i < ps.length; i++)
        if (hits(ps[i - 1], ps[i], n, 6)) {
          blocked.add(n)
          ok = false
          break
        }
    }
    return ok
  }
  for (const path of options) if (clear(path)) return simplify([a, ...path, b])
  const box = bounds(blocked, 16)
  const around = [down(box.y), down(box.y + box.h), across(box.x), across(box.x + box.w)]
  const length = (p: Point[]) => p.reduce((d, v, i) => (i ? d + dist(v, p[i - 1]) : 0), 0)
  for (const path of around.sort((a, b) => length(a) - length(b))) if (clear(path)) return simplify([a, ...path, b])
  return simplify([a, ...around[0], b])
}
export type Entry = { item: Placed | Link; box: Box; points?: Point[]; index: number; clip?: Box }
export function scene(items: Items, page: Page, inside: Pick<Map<string, Item[]>, 'get'> = childrenOf(items.values()), lazy = false) {
  const nodes = new Map<string, Placed>(),
    links: Link[] = [],
    obstacles = new Grid<Placed>(),
    index = new Grid<Entry>(),
    entries = new Map<string, Entry>(),
    attached = new Map<string, Link[]>()
  function visit(parent: string, offset: Point, depth: number, hidden = false, clip?: Box) {
    if (depth > 60) return
    for (const raw of inside.get(parent) ?? []) {
      const it = hidden && !raw.hidden ? { ...raw, hidden: true } : raw
      if (clip) clips.set(it.id, clip)
      if (it.type === 'link') {
        const l = it as Link
        const shift = (p: End) => ('id' in p ? p.fallback ? { ...p, fallback: plus(p.fallback, offset) } : p : plus(p, offset))
        links.push(offset.x || offset.y ? { ...l, from: shift(l.from), to: shift(l.to), via: l.via?.map((v) => plus(v, offset)) } : { ...l })
      } else {
        const node = it as Block,
          box = dimensions(node),
          n = { ...node, x: box.x + offset.x, y: box.y + offset.y, w: box.w, h: box.h }
        nodes.set(n.id, n)
        obstacles.add(extent(n), n)
        if (n.type === 'group') visit(n.id, n, depth + 1, !!(n.hidden || n.collapsed), n.kind === 'frame' ? n : clip)
      }
    }
  }
  const clips = new Map<string, Box>()
  visit(page.id, { x: 0, y: 0 }, 0)
  function add(item: Placed | Link, box: Box, points?: Point[]) {
    const entry: Entry = { item, box, points, index: entries.size, clip: clips.get(item.id) }
    if (!points && item.type === 'link')
      Object.defineProperty(entry, 'points', { enumerable: true, get: () => (points ??= route(item, nodes, obstacles)) })
    entries.set(item.id, entry)
    index.add(box, entry)
  }
  for (const n of nodes.values()) if (n.type === 'group') add(n, extent(n))
  const pairs = new Set<string>()
  for (const l of links) {
    if ('id' in l.from && 'id' in l.to && !l.mx && !l.exact && !l.from.side && !l.to.side && l.message === undefined) {
      const a = nodes.get(l.from.id),
        b = nodes.get(l.to.id)
      if (a && b && pairs.has(b.id + '>' + a.id)) {
        const side = page.direction === 'TB' ? (a.x >= b.x ? 'right' : 'left') : a.y >= b.y ? 'bottom' : 'top'
        l.from = { ...l.from, side }
        l.to = { ...l.to, side }
      }
      pairs.add(l.from.id + '>' + l.to.id)
    }
    for (const id of [ref(l.from), ref(l.to)])
      if (id) {
        if (!attached.has(id)) attached.set(id, [])
        attached.get(id)!.push(l)
      }
    const pad = Math.max(16, Math.max(l.label?.length ?? 0, l.startLabel?.length ?? 0, l.endLabel?.length ?? 0) * 3.8)
    const labelTarget = (id?: string) => {
      const target = id ? entries.get(id)?.points : undefined
      return target ? along(target, 0.5) : undefined
    }
    l.from = labelTarget(l.mx?.source) ?? l.from
    l.to = labelTarget(l.mx?.target) ?? l.to
    const a = 'id' in l.from ? nodes.get(l.from.id) : undefined,
      b = 'id' in l.to ? nodes.get(l.to.id) : undefined
    if (lazy && a && b && !l.via?.length && l.message === undefined) {
      // Index by the endpoint envelope first. Route on demand when the link enters the viewport.
      add(l, bounds([a, b], pad + 36))
    } else {
      const p = route(l, nodes, obstacles)
      add(l, pointsBox(p, pad), p)
    }
  }
  for (const n of nodes.values()) if (n.type !== 'group') {
    const edge = n.mx?.edgeParent ? entries.get(n.mx.edgeParent) : undefined
    if (edge?.points) {
      const position = n.mx?.originalPosition, offset = n.mx?.offset ?? { x: 0, y: 0 }
      const p = along(edge.points, ((position?.x ?? 0) + 1) / 2, position?.y ?? 0)
      n.x = p.x + offset.x - n.w / 2
      n.y = p.y + offset.y - n.h / 2
      if (edge.item.hidden) n.hidden = true
    }
    add(n, extent(n))
  }
  if (page.exchange) {
    const order = [...entries.values()].sort((a, b) => a.item.at < b.item.at ? -1 : a.item.at > b.item.at ? 1 : a.index - b.index)
    index.cells.clear()
    index.all.length = index.large.length = 0
    entries.clear()
    for (const [i, e] of order.entries()) {
      e.index = i
      entries.set(e.item.id, e)
      index.add(e.box, e)
    }
  }
  return { page, entries, nodes, links, index, obstacles, attached, box: bounds(index.all.filter((e) => !e.item.hidden && (e.item.type !== 'group' || e.item.kind !== 'layer')).map((e) => e.box)) }
}
export type Scene = ReturnType<typeof scene>
