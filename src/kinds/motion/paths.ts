export type Curve = number[]
export type Sub = { curves: Curve[]; closed: boolean }
export type Spot = { x: number; y: number; angle: number }

// One closed function without anything from outside, because its text also runs in
// the sandbox of code layers.
export function pathTools() {
  const spaces = /[\s,]*/y,
    number = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/iy
  const known = new Map<string, Sub[]>()
  function read(d: string): Sub[] {
    const subs: Sub[] = []
    let i = 0,
      x = 0,
      y = 0,
      sx = 0,
      sy = 0,
      px = 0,
      py = 0,
      last = '',
      count = 0
    let sub: Sub | undefined
    const skip = () => {
      spaces.lastIndex = i
      spaces.exec(d)
      i = spaces.lastIndex
    }
    const num = () => {
      skip()
      number.lastIndex = i
      const m = number.exec(d)
      if (!m) throw Error('The path needs a number at character ' + (i + 1) + '.')
      i = number.lastIndex
      const n = Number(m[0])
      if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw Error('A number in the path is too large.')
      return n
    }
    const flag = () => {
      skip()
      const c = d[i++]
      if (c !== '0' && c !== '1') throw Error('The arc needs 0 or 1 at character ' + i + '.')
      return c === '1'
    }
    const curve = (a: number, b: number, c: number, e: number, tx: number, ty: number) => {
      if (++count > 5000) throw Error('The path has too many pieces. Keep it under 5000.')
      if (!sub) subs.push((sub = { curves: [], closed: false }))
      sub.curves.push([x, y, a, b, c, e, tx, ty])
      x = tx
      y = ty
    }
    const line = (tx: number, ty: number) => curve(x + (tx - x) / 3, y + (ty - y) / 3, x + ((tx - x) * 2) / 3, y + ((ty - y) * 2) / 3, tx, ty)
    function arc(rx: number, ry: number, turn: number, large: boolean, sweep: boolean, tx: number, ty: number) {
      rx = Math.abs(rx)
      ry = Math.abs(ry)
      if (!rx || !ry || (x === tx && y === ty)) return line(tx, ty)
      const phi = (turn * Math.PI) / 180,
        cos = Math.cos(phi),
        sin = Math.sin(phi)
      const dx = (x - tx) / 2,
        dy = (y - ty) / 2
      const x1 = cos * dx + sin * dy,
        y1 = -sin * dx + cos * dy
      const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
      if (grow > 1) {
        rx *= Math.sqrt(grow)
        ry *= Math.sqrt(grow)
      }
      const under = rx * rx * y1 * y1 + ry * ry * x1 * x1
      const f = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - under) / under))
      const cx1 = (f * rx * y1) / ry,
        cy1 = (-f * ry * x1) / rx
      const cx = cos * cx1 - sin * cy1 + (x + tx) / 2,
        cy = sin * cx1 + cos * cy1 + (y + ty) / 2
      const from = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx)
      let by = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - from
      if (sweep && by < 0) by += 2 * Math.PI
      if (!sweep && by > 0) by -= 2 * Math.PI
      const steps = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-9)),
        step = by / steps,
        k = (4 / 3) * Math.tan(step / 4)
      const at = (px: number, py: number) => [cx + cos * px * rx - sin * py * ry, cy + sin * px * rx + cos * py * ry]
      for (let n = 0; n < steps; n++) {
        const a = from + n * step,
          b = a + step
        const [ax, ay] = at(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a))
        const [bx, by] = at(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b))
        const [ex, ey] = n === steps - 1 ? [tx, ty] : at(Math.cos(b), Math.sin(b))
        curve(ax, ay, bx, by, ex, ey)
      }
    }
    for (skip(); i < d.length; skip()) {
      let c = d[i]
      if (/[a-z]/i.test(c)) i++
      else if (last && last !== 'z') c = last === 'm' ? 'l' : last === 'M' ? 'L' : last
      else throw Error('The path cannot be read at character ' + (i + 1) + '.')
      if (!last && !/m/i.test(c)) throw Error('A path starts with M.')
      const C = c.toUpperCase(),
        rel = c !== C,
        ox = rel ? x : 0,
        oy = rel ? y : 0
      if (C === 'Z') {
        if (sub) {
          if (Math.hypot(x - sx, y - sy) > 1e-6) line(sx, sy)
          sub.closed = true
        }
        x = sx
        y = sy
        sub = undefined
      } else if (C === 'M') {
        x = sx = num() + ox
        y = sy = num() + oy
        sub = undefined
      } else if (C === 'L') line(num() + ox, num() + oy)
      else if (C === 'H') line(num() + ox, y)
      else if (C === 'V') line(x, num() + oy)
      else if (C === 'C' || C === 'S') {
        const smooth = C === 'S',
          mirror = /[cs]/i.test(last)
        const a = smooth ? (mirror ? 2 * x - px : x) : num() + ox,
          b = smooth ? (mirror ? 2 * y - py : y) : num() + oy
        px = num() + ox
        py = num() + oy
        curve(a, b, px, py, num() + ox, num() + oy)
      } else if (C === 'Q' || C === 'T') {
        const mirror = /[qt]/i.test(last)
        if (C === 'Q') {
          px = num() + ox
          py = num() + oy
        } else {
          px = mirror ? 2 * x - px : x
          py = mirror ? 2 * y - py : y
        }
        const tx = num() + ox,
          ty = num() + oy
        curve(x + ((px - x) * 2) / 3, y + ((py - y) * 2) / 3, tx + ((px - tx) * 2) / 3, ty + ((py - ty) * 2) / 3, tx, ty)
      } else if (C === 'A') arc(num(), num(), num(), flag(), flag(), num() + ox, num() + oy)
      else throw Error('The path has an unknown letter “' + c + '”.')
      last = C === 'Z' ? 'z' : c
    }
    return subs
  }
  function parse(d: string) {
    let subs = known.get(d)
    if (!subs) {
      subs = read(d)
      if (known.size > 300) known.clear()
      known.set(d, subs)
    }
    return subs
  }
  const r = (n: number) => +n.toFixed(3)
  const write = (subs: Sub[]) =>
    subs
      .filter((s) => s.curves.length)
      .map(
        (s) =>
          'M' + r(s.curves[0][0]) + ' ' + r(s.curves[0][1]) + s.curves.map((c) => 'C' + c.slice(2).map(r).join(' ')).join('') + (s.closed ? 'Z' : ''),
      )
      .join('')
  const spot = (c: Curve, t: number) => {
    const u = 1 - t,
      a = u * u * u,
      b = 3 * u * u * t,
      e = 3 * u * t * t,
      f = t * t * t
    return [a * c[0] + b * c[2] + e * c[4] + f * c[6], a * c[1] + b * c[3] + e * c[5] + f * c[7]]
  }
  const tables = new WeakMap<Curve, number[]>()
  // How far along the curve each of 24 steps is.
  function table(c: Curve) {
    let list = tables.get(c)
    if (!list) {
      list = [0]
      let [x, y] = c
      for (let i = 1; i <= 24; i++) {
        const [a, b] = spot(c, i / 24)
        list.push(list[i - 1] + Math.hypot(a - x, b - y))
        x = a
        y = b
      }
      tables.set(c, list)
    }
    return list
  }
  const long = (c: Curve) => table(c)[24]
  const of = (d: string | Sub[]) => (typeof d === 'string' ? parse(d) : d)
  const length = (d: string | Sub[]) => of(d).reduce((n, s) => n + s.curves.reduce((m, c) => m + long(c), 0), 0)
  function when(c: Curve, at: number) {
    const list = table(c)
    if (at <= 0 || !list[24]) return 0
    if (at >= list[24]) return 1
    let i = 1
    while (list[i] < at) i++
    return (i - 1 + (at - list[i - 1]) / (list[i] - list[i - 1])) / 24
  }
  // Where one is after a part of the whole length, from 0 to 1, and which way it goes.
  function pointAt(d: string | Sub[], part: number): Spot {
    const all = of(d).flatMap((s) => s.curves)
    if (!all.length) return { x: 0, y: 0, angle: 0 }
    let left = Math.max(0, Math.min(1, part)) * all.reduce((n, c) => n + long(c), 0),
      i = 0
    while (i < all.length - 1 && left > long(all[i])) left -= long(all[i++])
    const c = all[i],
      t = when(c, left),
      [x, y] = spot(c, t),
      [ax, ay] = spot(c, Math.max(0, t - 0.01)),
      [bx, by] = spot(c, Math.min(1, t + 0.01))
    return { x, y, angle: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI }
  }
  function piece(c: Curve, a: number, b: number): Curve {
    const split = (c: Curve, t: number): [Curve, Curve] => {
      const m = (i: number, k: number, list: number[]) => list[i] + (list[k] - list[i]) * t
      const p = [m(0, 2, c), m(1, 3, c), m(2, 4, c), m(3, 5, c), m(4, 6, c), m(5, 7, c)]
      const q = [m(0, 2, p), m(1, 3, p), m(2, 4, p), m(3, 5, p)]
      const e = [m(0, 2, q), m(1, 3, q)]
      return [
        [c[0], c[1], p[0], p[1], q[0], q[1], e[0], e[1]],
        [e[0], e[1], q[2], q[3], p[4], p[5], c[6], c[7]],
      ]
    }
    let part = b < 1 ? split(c, b)[0] : c
    if (a > 0) part = split(part, a / b)[1]
    return part
  }
  // The piece of a path between two parts of its length.
  function cut(d: string | Sub[], from: number, to: number): Sub[] {
    const subs = of(d)
    if (from <= 0 && to >= 1) return subs
    if (to <= from) return []
    const total = length(subs),
      a = from * total,
      b = to * total
    let at = 0
    return subs
      .map((s) => {
        const curves: Curve[] = []
        for (const c of s.curves) {
          const n = long(c)
          if (n && at + n > a && at < b) {
            const start = when(c, a - at),
              end = when(c, b - at)
            if (end > start) curves.push(piece(c, start, end))
          }
          at += n
        }
        return { curves, closed: false }
      })
      .filter((s) => s.curves.length)
  }
  // The middle and the winding decide how the points of two shapes pair up.
  const pairs = new Map<string, [number[][], number[][], boolean][]>()
  function pair(a: string, b: string) {
    const key = a + '|' + b
    const found = pairs.get(key)
    if (found) return found
    const A = parse(a).filter((s) => s.curves.length),
      B = parse(b).filter((s) => s.curves.length)
    const marks = (s: Sub) => {
      const all = length([s]) || 1
      let n = 0
      return s.curves.map((c) => (n += long(c)) / all)
    }
    const area = (list: number[][]) => list.reduce((n, p, i) => n + p[0] * list[(i + 1) % list.length][1] - p[1] * list[(i + 1) % list.length][0], 0)
    const wrap = (n: number) => ((n % 1) + 1) % 1
    const out = Array.from({ length: Math.max(A.length, B.length) }, (_, i) => {
      const s = A[i % A.length],
        t = B[i % B.length],
        closed = s.closed && t.closed
      const go = (sub: Sub, n: number) => {
        const p = pointAt([sub], n)
        return [p.x, p.y]
      }
      let shift = 0,
        way = 1
      if (closed) {
        const test = Array.from({ length: 48 }, (_, k) => k / 48),
          from = test.map((k) => go(s, k))
        way = area(from) * area(test.map((k) => go(t, k))) < 0 ? -1 : 1
        const middle = (list: number[][]) => [0, 1].map((k) => list.reduce((n, p) => n + p[k], 0) / list.length)
        const ring = Array.from({ length: 192 }, (_, k) => go(t, k / 192))
        const [ma, mb] = [middle(from), middle(ring)]
        let best = Infinity
        for (const c of [...ring.keys()].map((k) => k / 192)) {
          let sum = 0
          for (let k = 0; k < 48; k++) {
            const q = ring[Math.round(wrap(c + (way * k) / 48) * 192) % 192]
            sum += (from[k][0] - ma[0] - q[0] + mb[0]) ** 2 + (from[k][1] - ma[1] - q[1] + mb[1]) ** 2
          }
          if (sum < best - 1e-6) {
            best = sum
            shift = c
          }
        }
        const corner = [0, ...marks(t)].find((m) => Math.abs(m - shift) < 1 / 180)
        if (corner !== undefined) shift = corner
      }
      // The corners of both shapes stay sharp, so they are among the points.
      const spots = [
        ...Array.from({ length: 97 }, (_, k) => k / 96),
        ...marks(s),
        ...marks(t).map((m) => (closed ? wrap(way * (m - shift)) : m)),
      ].sort((a, b) => a - b)
      const steps = spots.filter((n, k) => !k || n - spots[k - 1] > 1e-5).slice(0, 1500)
      return [steps.map((n) => go(s, n)), steps.map((n) => go(t, closed ? wrap(shift + way * n) : n)), closed] as [number[][], number[][], boolean]
    })
    if (pairs.size > 60) pairs.clear()
    pairs.set(key, out)
    return out
  }
  // One shape on its way to another.
  function morph(a: string, b: string, t: number) {
    if (t <= 0 || a === b) return a
    if (t >= 1) return b
    if (!parse(a).length || !parse(b).length) return t < 0.5 ? a : b
    return pair(a, b)
      .map(
        ([from, to, closed]) =>
          from.map((p, i) => (i ? 'L' : 'M') + r(p[0] + (to[i][0] - p[0]) * t) + ' ' + r(p[1] + (to[i][1] - p[1]) * t)).join('') +
          (closed ? 'Z' : ''),
      )
      .join('')
  }
  function bounds(d: string | Sub[]) {
    let x = Infinity,
      y = Infinity,
      right = -Infinity,
      bottom = -Infinity
    for (const s of of(d))
      for (const c of s.curves)
        for (let i = 0; i <= 12; i++) {
          const [a, b] = spot(c, i / 12)
          x = Math.min(x, a)
          y = Math.min(y, b)
          right = Math.max(right, a)
          bottom = Math.max(bottom, b)
        }
    return x > right ? { x: 0, y: 0, w: 0, h: 0 } : { x, y, w: right - x, h: bottom - y }
  }
  const place = (d: string | Sub[], sx: number, sy: number, x = 0, y = 0): Sub[] =>
    of(d).map((s) => ({ ...s, curves: s.curves.map((c) => c.map((n, i) => (i % 2 ? n * sy + y : n * sx + x))) }))
  return { parse, write, length, pointAt, cut, morph, bounds, place }
}
export const paths = pathTools()
