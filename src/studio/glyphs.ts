// Reads letter shapes from a TrueType file. Other programs need them to show a
// text before they lay it out themselves.
export type Letter = {
  // In em. Undefined for characters the font does not have.
  advance: number
  // Curves in em with y upwards: M x y, L x y, Q x y x y, Z.
  path: (string | number)[]
}
export type LetterFont = (char: number) => Letter | undefined
type Point = { x: number; y: number; on: boolean }

export function readFont(data: ArrayBuffer): LetterFont {
  const v = new DataView(data)
  const tables = new Map<string, number>()
  for (let k = 0, count = v.getUint16(4); k < count; k++) {
    const at = 12 + 16 * k
    const name = [0, 1, 2, 3]
      .map((n) => String.fromCharCode(v.getUint8(at + n)))
      .join('')
    tables.set(name, v.getUint32(at + 8))
  }
  const table = (name: string) => {
    const at = tables.get(name)
    if (at === undefined) throw Error('Font has no outlines.')
    return at
  }
  const head = table('head'),
    loca = table('loca'),
    glyf = table('glyf'),
    hmtx = table('hmtx'),
    cmap = table('cmap')
  const em = v.getUint16(head + 18),
    long = v.getInt16(head + 50) === 1,
    count = v.getUint16(table('maxp') + 4),
    metrics = v.getUint16(table('hhea') + 34)

  const maps: { rank: number; at: number; format: number }[] = []
  for (let k = 0, n = v.getUint16(cmap + 2); k < n; k++) {
    const platform = v.getUint16(cmap + 4 + 8 * k),
      at = cmap + v.getUint32(cmap + 8 + 8 * k),
      format = v.getUint16(at)
    if ((platform === 0 || platform === 3) && (format === 4 || format === 12))
      maps.push({ rank: format, at, format })
  }
  const map = maps.sort((a, b) => b.rank - a.rank)[0]
  function find(char: number) {
    if (!map) return 0
    if (map.format === 12) {
      let low = 0,
        high = v.getUint32(map.at + 12) - 1
      while (low <= high) {
        const mid = (low + high) >> 1,
          at = map.at + 16 + 12 * mid
        if (char < v.getUint32(at)) high = mid - 1
        else if (char > v.getUint32(at + 4)) low = mid + 1
        else return v.getUint32(at + 8) + char - v.getUint32(at)
      }
      return 0
    }
    if (char > 0xffff) return 0
    const size = v.getUint16(map.at + 6)
    const ends = map.at + 14,
      starts = ends + size + 2,
      deltas = starts + size,
      ranges = deltas + size
    for (let k = 0; k < size; k += 2) {
      if (char > v.getUint16(ends + k)) continue
      const start = v.getUint16(starts + k)
      if (char < start) return 0
      const range = v.getUint16(ranges + k),
        delta = v.getUint16(deltas + k)
      if (!range) return (char + delta) & 0xffff
      const id = v.getUint16(ranges + k + range + 2 * (char - start))
      return id && (id + delta) & 0xffff
    }
    return 0
  }

  function contours(id: number, depth = 0): Point[][] {
    if (id >= count || depth > 6) return []
    const [from, to] = [id, id + 1].map((k) =>
      long ? v.getUint32(loca + 4 * k) : 2 * v.getUint16(loca + 2 * k),
    )
    if (to <= from) return []
    let at = glyf + from
    const parts = v.getInt16(at)
    at += 10
    if (parts < 0) {
      const out: Point[][] = []
      for (let more = true; more; ) {
        const flags = v.getUint16(at),
          child = v.getUint16(at + 2)
        at += 4
        const words = flags & 1
        const dx = words ? v.getInt16(at) : v.getInt8(at),
          dy = words ? v.getInt16(at + 2) : v.getInt8(at + 1)
        at += words ? 4 : 2
        const f = () => {
          at += 2
          return v.getInt16(at - 2) / 16384
        }
        let a = 1,
          b = 0,
          c = 0,
          d = 1
        if (flags & 8) a = d = f()
        else if (flags & 64) [a, d] = [f(), f()]
        else if (flags & 128) [a, b, c, d] = [f(), f(), f(), f()]
        // Offsets can also name points to align. No common font does that.
        const [x, y] = flags & 2 ? [dx, dy] : [0, 0]
        for (const line of contours(child, depth + 1))
          out.push(
            line.map((p) => ({
              x: a * p.x + c * p.y + x,
              y: b * p.x + d * p.y + y,
              on: p.on,
            })),
          )
        more = !!(flags & 32)
      }
      return out
    }
    const ends = Array.from({ length: parts }, (_, k) =>
      v.getUint16(at + 2 * k),
    )
    at += 2 * parts
    at += 2 + v.getUint16(at)
    const total = (ends.at(-1) ?? -1) + 1
    const flags: number[] = []
    while (flags.length < total) {
      const flag = v.getUint8(at++)
      flags.push(flag)
      if (flag & 8)
        for (let n = v.getUint8(at++); n > 0; n--) flags.push(flag)
    }
    const axis = (short: number, same: number) => {
      let value = 0
      return flags.slice(0, total).map((flag) => {
        if (flag & short) value += flag & same ? v.getUint8(at++) : -v.getUint8(at++)
        else if (!(flag & same)) {
          value += v.getInt16(at)
          at += 2
        }
        return value
      })
    }
    const xs = axis(2, 16),
      ys = axis(4, 32)
    return ends.map((end, k) =>
      Array.from({ length: end + 1 - (k ? ends[k - 1] + 1 : 0) }, (_, n) => {
        const p = (k ? ends[k - 1] + 1 : 0) + n
        return { x: xs[p], y: ys[p], on: !!(flags[p] & 1) }
      }),
    )
  }
  const middle = (a: Point, b: Point): Point => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    on: true,
  })
  const known = new Map<number, Letter | undefined>()
  return (char) => {
    if (known.has(char)) return known.get(char)
    const id = find(char)
    let letter: Letter | undefined
    if (id) {
      const path: Letter['path'] = []
      const put = (name: string, ...points: Point[]) =>
        path.push(name, ...points.flatMap((p) => [p.x / em, p.y / em]))
      for (const line of contours(id)) {
        if (line.length < 2) continue
        const first = line.findIndex((p) => p.on)
        const start = first < 0 ? middle(line[0], line.at(-1)!) : line[first]
        const rest =
          first < 0
            ? line
            : [...line.slice(first + 1), ...line.slice(0, first)]
        put('M', start)
        let bend: Point | undefined
        for (const p of [...rest, start]) {
          if (p.on) {
            if (bend) put('Q', bend, p)
            else put('L', p)
            bend = undefined
          } else {
            // Two bends in a row have a hidden point halfway.
            if (bend) put('Q', bend, middle(bend, p))
            bend = p
          }
        }
        path.push('Z')
      }
      letter = {
        advance:
          v.getUint16(hmtx + 4 * Math.min(id, metrics - 1)) / em,
        path,
      }
    }
    known.set(char, letter)
    return letter
  }
}
