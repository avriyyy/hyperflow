export type XY = [number, number]
export type Box = [x1: number, y1: number, x2: number, y2: number]
export type Dir = 'left' | 'right' | 'up' | 'down'
export type End = { x: number; y: number; out?: Dir }
export type Ask = { id: string; net: string; a: End; b: End; via?: XY[] }
export type Field = { walls: Box[]; soft: Box[]; pins: XY[] }
export type Way = { points: XY[]; forced?: true }

const pitch = 12.7, epsilon = 1e-7, bend = 54, crossing = 208, clearance = 5
const offsets = [-1, 0, 1]
const side = { right: 0, left: 1, down: 2, up: 3 }
const axis = (d: number) => d >> 1
const sign = (d: number) => d % 2 ? -1 : 1
const direction = (a: XY, b: XY) => Math.abs(a[0] - b[0]) > epsilon ? +(b[0] < a[0]) : 2 + +(b[1] < a[1])
const distance = (a: XY, b: XY) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])
const same = (a: XY, b: XY) => distance(a, b) < epsilon
const on = (v: number, lo: number, hi: number) => v >= lo - epsilon && v <= hi + epsilon
const inside = (p: XY, b: Box) => on(p[0], b[0], b[2]) && on(p[1], b[1], b[3])
const coord = (i: number) => Math.abs(i) > 1e300 ? i * pitch : i * 127 / 10
const pin = (e: End): XY => [e.x, e.y]

type Span = { lo: number; hi: number; line: number; net: number }
// The parts an end lies under. Its cable leaves all of them on the same side.
type Terminal = { p: XY; d?: number; walls?: Box[] }
type Stub = { points: XY[]; cell: number; d: number; cost: number }
const bucket = (n: number) => Math.floor(n / pitch + 0.5)
const blocked = Infinity

function compact(points: XY[]) {
  const out: XY[] = []
  for (const p of points) {
    if (out.length && same(out[out.length - 1], p)) continue
    if (out.length > 1 && direction(out[out.length - 2], out[out.length - 1]) === direction(out[out.length - 1], p)) out.pop()
    out.push(p)
  }
  if (out.length > 1) out[out.length - 1] = points.at(-1)!
  return out
}

function bound(a: number[], n: number) {
  let lo = 0, hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (a[mid] < n) lo = mid + 1
    else hi = mid
  }
  return lo
}

function lines(values: number[], dense: boolean) {
  const indexes = values.map(v => Math.floor(v / pitch)).filter(Number.isFinite).sort((a, b) => a - b)
  const first = indexes[0] ?? 0, last = indexes.at(-1) ?? 0
  if (dense) return Array.from({ length: last - first + 19 }, (_, i) => coord(i + first - 9))
  const selected = new Set<number>([-9, -6, 6, 9].map(i => coord(i < 0 ? first + i : last + i)))
  for (const n of indexes) for (let i = -2; i <= 3; i++) selected.add(coord(n + i))
  return [...selected].sort((a, b) => a - b)
}

class Heap {
  ids = new Int32Array(512)
  scores = new Float64Array(512)
  length = 0

  push(id: number, score: number) {
    if (this.length === this.ids.length) {
      const ids = new Int32Array(this.length * 2), scores = new Float64Array(this.length * 2)
      ids.set(this.ids)
      scores.set(this.scores)
      this.ids = ids
      this.scores = scores
    }
    let at = this.length++
    while (at > 0) {
      const parent = (at - 1) >>> 1
      if (this.scores[parent] <= score) break
      this.ids[at] = this.ids[parent]
      this.scores[at] = this.scores[parent]
      at = parent
    }
    this.ids[at] = id
    this.scores[at] = score
  }

  pop() {
    const id = this.ids[0], last = --this.length, tail = this.scores[last]
    let at = 0
    for (let child = 1; child < last; child = at * 2 + 1) {
      if (child + 1 < last && this.scores[child + 1] < this.scores[child]) child++
      if (this.scores[child] >= tail) break
      this.ids[at] = this.ids[child]
      this.scores[at] = this.scores[child]
      at = child
    }
    this.ids[at] = this.ids[last]
    this.scores[at] = tail
    return id
  }
}

class Lanes {
  dims: number[][]
  width: number
  offsets: number[]
  hard: Uint8Array
  terrain: Float32Array
  owner: Int32Array
  crosses: Float32Array
  score: Float64Array
  seen: Int32Array
  from: Int32Array
  stamp = 0
  queue = new Heap()
  wires = [new Map<number, Span[]>(), new Map<number, Span[]>()]
  holes = [new Map<number, XY[]>(), new Map<number, XY[]>()]

  field: Field
  weight: number

  constructor(field: Field, pins: XY[], ends: XY[], legs: XY[], incremental: boolean) {
    this.field = field
    this.weight = field.walls.length < 30 ? 1.15 : incremental ? 2.5 : 1.75
    const geometry = [...field.walls, ...field.soft]
    const values = [0, 1].map(i => [...ends.map(p => p[i]), ...geometry.flatMap(box => [box[i], box[i + 2]])])
    const sizes = values.map(v => v.reduce((a, b) => Math.max(a, b), -Infinity) - v.reduce((a, b) => Math.min(a, b), Infinity))
    this.dims = values.map((v, i) => lines(v, (sizes[i] / pitch + 20) * (sizes[1 - i] / pitch + 20) < 175_000))
    for (let a = 0; a < 2; a++) {
      const k = 1 - a, gaps = new Set<number>(), axisLines = this.dims[a]
      for (const p of field.walls) for (const q of field.walls) {
        const gap = q[a] - p[a + 2]
        if (gap <= epsilon || gap >= pitch || Math.min(p[k + 2], q[k + 2]) <= Math.max(p[k], q[k])) continue
        const first = axisLines[bound(axisLines, p[a + 2] + epsilon)] ?? Infinity
        if (first >= q[a] - epsilon) gaps.add(p[a + 2] + gap / 2)
      }
      // A leg whose neighbor hole is closer than the next lane turns off right beside its part.
      for (const p of legs) for (const b of field.walls) if (inside(p, b)) for (const [edge, s] of [[b[a], -1], [b[a + 2], 1]])
        if (pins.some(h => Math.abs(h[k] - p[k]) < epsilon && (h[a] - edge) * s > 0 && (h[a] - edge) * s < pitch * 1.5)) gaps.add(edge + s * 4)
      if (gaps.size) this.dims[a] = [...axisLines, ...gaps].sort((p, q) => p - q)
    }
    if (this.dims[0].length * this.dims[1].length > 250_000) this.dims = this.dims.map(a => a.filter((_, i) => i % Math.ceil(a.length / 500) === 0))
    this.width = this.dims[0].length
    this.offsets = [1, this.width]
    const count = this.width * this.dims[1].length
    this.hard = new Uint8Array(count * 2)
    this.terrain = new Float32Array(count * 2)
    this.owner = new Int32Array(count * 2)
    this.crosses = new Float32Array(count * 2)
    this.score = new Float64Array(count * 4)
    this.seen = new Int32Array(count * 4)
    this.from = new Int32Array(count * 4)
    for (const b of field.soft) this.paint(b, this.terrain, 1)
    for (const b of field.walls) {
      this.paint(b, this.hard, 1)
      this.paint([b[0] - clearance, b[1] - clearance, b[2] + clearance, b[3] + clearance], this.terrain, 2)
    }
    for (const p of pins) {
      this.paint([p[0], p[1], p[0], p[1]], this.hard, 1)
      this.paint([p[0] - clearance, p[1] - clearance, p[0] + clearance, p[1] + clearance], this.terrain, 1.6)
      for (let a = 0; a < 2; a++) this.add(this.holes[a], p[1 - a], p)
    }
  }

  add<T>(map: Map<number, T[]>, line: number, value: T) {
    const key = bucket(line), list = map.get(key)
    if (list) list.push(value)
    else map.set(key, [value])
  }

  paint(box: Box, table: Uint8Array | Float32Array, value: number) {
    for (let a = 0; a < 2; a++) {
      const k = 1 - a, along = this.dims[a], across = this.dims[k]
      const lo = Math.max(0, bound(along, box[a] - epsilon) - 1), hi = bound(along, box[a + 2] + epsilon)
      for (let j = bound(across, box[k] - epsilon); j < across.length && across[j] <= box[k + 2] + epsilon; j++)
        for (let i = lo; i < hi && i + 1 < along.length; i++) {
          const edge = (j * this.offsets[k] + i * this.offsets[a]) * 2 + a
          table[edge] = Math.max(table[edge], value)
        }
    }
  }

  clear() {
    this.owner.fill(0)
    this.crosses.fill(0)
    this.wires.forEach(map => map.clear())
  }

  occupy(points: XY[], net: number) {
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i]
      if (same(p, q) || (Math.abs(p[0] - q[0]) > epsilon && Math.abs(p[1] - q[1]) > epsilon)) continue
      const a = axis(direction(p, q)), k = 1 - a, x = this.dims[a], y = this.dims[k]
      const lo = Math.min(p[a], q[a]), hi = Math.max(p[a], q[a]), line = p[k]
      this.add(this.wires[a], line, { lo, hi, line, net })
      const j = bound(y, line - epsilon), base = j * this.offsets[k]
      if (j < y.length && Math.abs(y[j] - line) <= epsilon) {
        for (let l = Math.max(0, bound(x, lo + epsilon) - 1); l + 1 < x.length && x[l] < hi - epsilon; l++) {
          const edge = (base + l * this.offsets[a]) * 2 + a, old = this.owner[edge]
          this.owner[edge] = !old || old === net ? net : -1
        }
      }
      for (let l = bound(x, lo - epsilon); l < x.length && x[l] <= hi + epsilon; l++) {
        const base = l * this.offsets[a]
        for (let m = Math.max(0, j - 1); m <= j && m + 1 < y.length && on(line, y[m], y[m + 1]); m++)
          this.crosses[(base + m * this.offsets[k]) * 2 + k] += crossing / (j < y.length && Math.abs(y[j] - line) <= epsilon ? 2 : 1)
      }
    }
  }

  price(p: XY, q: XY, net: number, tips: XY[], wall?: Box[], other?: Box[]) {
    if (same(p, q)) return 0
    const a = axis(direction(p, q)), k = 1 - a, line = p[k], lo = Math.min(p[a], q[a]), hi = Math.max(p[a], q[a])
    let cost = hi - lo
    for (const b of this.field.walls) {
      if (wall?.includes(b) || other?.includes(b)) continue
      if (on(line, b[k], b[k + 2]) && lo <= b[a + 2] + epsilon && hi >= b[a] - epsilon) return blocked
      if (on(line, b[k] - clearance, b[k + 2] + clearance))
        cost += 2 * Math.max(0, Math.min(hi, b[a + 2] + clearance) - Math.max(lo, b[a] - clearance))
    }
    for (const b of this.field.soft)
      if (on(line, b[k], b[k + 2])) cost += Math.max(0, Math.min(hi, b[a + 2]) - Math.max(lo, b[a]))
    const center = bucket(line), near = bucket(line + epsilon) !== bucket(line - epsilon)
    for (const delta of offsets) {
      if (!delta || near) for (const h of this.holes[a].get(center + delta) ?? [])
        if (Math.abs(h[k] - line) <= epsilon && on(h[a], lo, hi) && !tips.some(p => same(p, h))) return blocked
    }
    for (const delta of offsets) {
      const key = center + delta
      for (const s of this.wires[a].get(key) ?? []) {
        const overlap = Math.min(hi, s.hi) - Math.max(lo, s.lo), gap = Math.abs(line - s.line)
        if (overlap <= epsilon) continue
        // Two cables of one net may share a way, but then a branch no longer shows.
        if (s.net === net) {
          if (gap <= epsilon) cost += overlap
          continue
        }
        if (gap <= epsilon) return blocked
        if (gap < pitch) cost += Math.min(overlap, pitch * 4) * (1 - gap / pitch)
      }
    }
    const across = this.wires[k], first = bucket(lo), last = bucket(hi)
    if (Number.isSafeInteger(first) && Number.isSafeInteger(last) && last - first < across.size) {
      for (let key = first; key <= last; key++) for (const s of across.get(key) ?? [])
        if (s.net !== net && on(s.line, lo, hi) && on(line, s.lo, s.hi)) cost += crossing
    } else for (const spans of across.values()) for (const s of spans)
      if (s.net !== net && on(s.line, lo, hi) && on(line, s.lo, s.hi)) cost += crossing
    return cost
  }

  terminal(e: End): Terminal {
    const p = pin(e), d = e.out === undefined ? undefined : side[e.out]
    if (d === undefined) return { p }
    const walls = this.field.walls.filter(b => inside(p, b))
    return { p, d, walls: walls.length ? walls : undefined }
  }

  stubs(t: Terminal, net: number, tips: XY[], goal: XY, wide: boolean) {
    const { p, d, walls } = t, starts: Stub[] = []
    const add = (x: number, y: number, a: number) => {
      if (x < 0 || y < 0 || x >= this.width || y >= this.dims[1].length) return
      const q: XY = [this.dims[0][x], this.dims[1][y]], corner: XY = [p[0], p[1]]
      corner[a] = q[a]
      if (d !== undefined && (corner[a] - p[a]) * sign(d) <= epsilon) return
      if (walls?.some(b => inside(corner, b))) return
      const points = compact([p, corner, q])
      if (points.length < 2) return
      const first = this.price(p, corner, net, tips, walls)
      if (!Number.isFinite(first)) return
      const cost = first + this.price(corner, q, net, tips) + (points.length === 3 ? bend : 0)
      if (Number.isFinite(cost)) starts.push({ points, cell: x + y * this.width, d: direction(points.at(-2)!, q), cost })
    }
    for (const a of d === undefined ? [0, 1] : [axis(d)]) {
      const k = 1 - a, along = this.dims[a], across = this.dims[k], j = bound(across, p[k] - epsilon)
      const exit = walls && d !== undefined ? walls.map(b => b[a + (sign(d) > 0 ? 2 : 0)]).reduce((m, n) => (n - m) * sign(d) > 0 ? n : m) : p[a]
      const i = bound(along, exit - epsilon), aligned = Math.abs(across[j] - p[k]) <= epsilon
      const toward = goal[a] < p[a] ? -1 : 1
      const edge = (d !== undefined ? sign(d) : toward) > 0 ? i : i - 1
      const launch = (m: number) => {
        for (let n = j - 1; n <= j + (aligned ? 1 : 0); n++) {
          if (a === 0) add(m, n, a)
          else add(n, m, a)
        }
      }
      for (let m = edge - 2; m <= edge + 2; m++) launch(m)
      for (let extra = 3; extra <= 16 && (wide || !starts.length); extra++) {
        if (d === undefined || sign(d) < 0) launch(edge - extra)
        if (d === undefined || sign(d) > 0) launch(edge + extra)
      }
    }
    return starts
  }

  leg(start: Terminal, end: Terminal, net: number, tips: XY[], limit: number, wide = false): { points?: XY[]; cost: number } {
    const p = start.p, q = end.p
    if (p[0] === q[0] && p[1] === q[1]) return { points: [p], cost: 0 }
    if (same(p, q)) return { points: [p, q], cost: 0 }
    let best = blocked, points: XY[] | undefined
    const price = (path: XY[]) => {
      const last = path.length - 1, d = direction(path[0], path[1]), e = direction(path[last], path[last - 1])
      if ((start.d !== undefined && d !== start.d) || (end.d !== undefined && e !== end.d)) return blocked
      if (start.walls?.some(b => inside(path[1], b)) || end.walls?.some(b => inside(path[last - 1], b))) return blocked
      let cost = (last - 1) * bend
      for (let i = 1; i <= last; i++) {
        const p = path[i - 1], q = path[i]
        if (Math.abs(p[0] - q[0]) > epsilon && Math.abs(p[1] - q[1]) > epsilon) return blocked
        if (i < last && (direction(p, q) ^ direction(q, path[i + 1])) === 1) return blocked
        cost += this.price(p, q, net, tips, i === 1 ? start.walls : undefined, i === last ? end.walls : undefined)
      }
      return cost
    }
    for (const corner of [[p[0], q[1]], [q[0], p[1]]] as XY[]) {
      const path = compact([p, corner, q]), cost = price(path)
      if (cost < best) { best = cost; points = path }
    }
    const shortest = distance(p, q) + (Math.abs(p[0] - q[0]) > epsilon && Math.abs(p[1] - q[1]) > epsilon ? bend : 0)
    if (best <= shortest + epsilon) return { points, cost: best }
    const direct = best
    const starts = this.stubs(start, net, tips, q, wide), ends = this.stubs(end, net, tips, p, wide)
    if (!starts.length || !ends.length) return { points, cost: best }
    const targets = new Map<number, Stub[]>()
    const [xs, ys] = this.dims, width = this.width, fringe = [Infinity, Infinity, -Infinity, -Infinity]
    for (const s of ends) {
      const list = targets.get(s.cell)
      if (list) list.push(s)
      else targets.set(s.cell, [s])
      const [x, y] = s.points.at(-1)!
      fringe[0] = Math.min(fringe[0], x)
      fringe[1] = Math.min(fringe[1], y)
      fringe[2] = Math.max(fringe[2], x)
      fringe[3] = Math.max(fringe[3], y)
    }
    const { queue, score, seen, from, owner, crosses, terrain, hard } = this, stamp = ++this.stamp
    const estimate = (x: number, y: number, d: number) => {
      const dx = Math.max(fringe[0] - x, x - fringe[2], 0), dy = Math.max(fringe[1] - y, y - fringe[3], 0)
      return (dx + dy + ((d < 2 ? dy : dx) > epsilon ? bend : 0)) * this.weight
    }
    queue.length = 0
    for (let i = 0; i < starts.length; i++) {
      const s = starts[i], key = s.cell * 4 + s.d, [x, y] = s.points.at(-1)!
      if (seen[key] === stamp && score[key] <= s.cost) continue
      score[key] = s.cost
      from[key] = -i - 1
      seen[key] = stamp
      queue.push(key, s.cost + estimate(x, y, s.d))
    }
    let found = -1, tail: Stub | undefined
    while (queue.length && queue.scores[0] < best && limit-- > 0) {
      const key = queue.pop()
      if (seen[key] < 0) continue
      seen[key] = -stamp
      const cell = key >> 2, d = key & 3, x = cell % width, y = (cell / width) | 0, cost = score[key]
      if (targets.has(cell)) for (const s of targets.get(cell)!) {
        const turn = d ^ s.d
        if (turn === 0) continue
        const sum = cost + s.cost + (turn === 1 ? 0 : bend)
        if (sum < best) { best = sum; found = key; tail = s }
      }
      for (let e = 0; e < 4; e++) {
        if ((e ^ d) === 1) continue
        const nx = x + (e === 0 ? 1 : e === 1 ? -1 : 0), ny = y + (e === 2 ? 1 : e === 3 ? -1 : 0)
        if (nx < 0 || ny < 0 || nx >= width || ny >= ys.length) continue
        const next = nx + ny * width, edge = Math.min(cell, next) * 2 + axis(e), nextKey = next * 4 + e
        if (hard[edge] || (owner[edge] && owner[edge] !== net) || seen[nextKey] === -stamp) continue
        const length = e < 2 ? Math.abs(xs[nx] - xs[x]) : Math.abs(ys[ny] - ys[y])
        const sum = cost + length * (1 + terrain[edge] + (owner[edge] ? 1 : 0)) + crosses[edge] + (e === d ? 0 : bend)
        if (seen[nextKey] === stamp && score[nextKey] <= sum) continue
        score[nextKey] = sum
        from[nextKey] = key
        seen[nextKey] = stamp
        queue.push(nextKey, sum + estimate(xs[nx], ys[ny], e))
      }
    }
    if (tail) {
      const path = [...tail.points]
      let key = found
      while (from[key] >= 0) {
        const cell = key >> 2
        path.push([xs[cell % width], ys[(cell / width) | 0]])
        key = from[key]
      }
      const stub = starts[-from[key] - 1]
      const candidate = compact([...path, ...stub.points.slice().reverse()].reverse())
      const cost = price(candidate)
      if (cost < direct) { points = candidate; best = cost }
      else best = direct
    }
    if (!points && !wide) return this.leg(start, end, net, tips, 160_000, true)
    if (points && Number.isFinite(best)) {
      for (let i = 1; i + 2 < points.length; i++) {
        const a = axis(direction(points[i - 1], points[i])), line = points[i][a]
        for (const n of [points[i - 1][a], points[i + 2][a], line - pitch, line + pitch]) {
          const moved = points.slice(), u = [...points[i]] as XY, v = [...points[i + 1]] as XY
          u[a] = n
          v[a] = n
          moved.splice(i, 2, u, v)
          const path = compact(moved), cost = price(path)
          if (cost + epsilon < best) { best = cost; points = path; break }
        }
      }
    }
    return { points: Number.isFinite(best) ? points : undefined, cost: best }
  }
}

export function route(field: Field, asks: Ask[], keep = new Map<string, Way>()): Map<string, Way> {
  const pending = asks.filter(a => !keep.has(a.id))
  if (!pending.length) return new Map(keep)
  const nets = new Map<string, number>(), ids = new Map(asks.map(a => [a.id, a.net]))
  const net = (id: string) => {
    const name = ids.get(id), token = name === undefined ? 'id:' + id : 'net:' + name
    if (!nets.has(token)) nets.set(token, nets.size + 1)
    return nets.get(token)!
  }
  const pins = asks.flatMap(a => [pin(a.a), pin(a.b)])
  const ends = [...pins, ...pending.flatMap(a => a.via ?? [])]
  const lanes = new Lanes(field, [...field.pins, ...pins], ends, pending.flatMap(a => [pin(a.a), pin(a.b)]), pending.length === 1 && keep.size > 120)
  const ordered = pending.map(a => ({ a, start: lanes.terminal(a.a), end: lanes.terminal(a.b), size: distance(pin(a.a), pin(a.b)) }))
  ordered.sort((p, q) => p.size - q.size || Number(q.start.d !== undefined) + Number(q.end.d !== undefined) -
    Number(p.start.d !== undefined) - Number(p.end.d !== undefined) || (p.a.id < q.a.id ? -1 : p.a.id > q.a.id ? 1 : 0))
  const lay = (order: typeof ordered, limit: number) => {
    let total = 0
    const ways = new Map(keep)
    for (const [id, way] of keep) lanes.occupy(way.points, net(id))
    for (const { a, start, end } of order) {
      const stops = [start, ...(a.via ?? []).map(p => ({ p })), end], tips = [start.p, end.p], token = net(a.id)
      let points = [start.p], forced = false
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1], b = stops[i], size = distance(a.p, b.p)
        const result = lanes.leg(a, b, token, tips, limit + Math.min(20_000, Math.floor(size * 12)))
        total += result.points ? result.cost : 1e9
        if (!result.points) forced = true
        points.push(...(result.points ? result.points.slice(1) : [stops[i].p]))
      }
      if (forced) points = stops.map(s => s.p)
      else lanes.occupy(points, token)
      ways.set(a.id, forced ? { points, forced: true } : { points })
    }
    return { ways, total }
  }
  const first = lay(ordered, pending.length < 60 ? 36_000 : 14_000)
  if (pending.length < 3 || pending.length > 45) return first.ways
  lanes.clear()
  const second = lay(ordered.slice().reverse(), 36_000)
  return second.total < first.total ? second.ways : first.ways
}
