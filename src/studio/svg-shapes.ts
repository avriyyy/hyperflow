// Turns the markup of an icon into plain shapes that a design tool can edit.
type Matrix = [number, number, number, number, number, number]
export type Curve = {
  // Start, then three points per curve. Straight lines have no bend.
  from: [number, number]
  steps: { to: [number, number]; bend?: [number, number, number, number] }[]
  closed: boolean
}
export type Ink = {
  color: string
  opacity: number
  gradient?: {
    round: boolean
    stops: { color: string; opacity: number; at: number }[]
    // From the square Figma keeps gradients in to pixels of the drawing.
    m: Matrix
  }
}
// Shapes that are only visible inside an outline.
export type ClippedShapes = { clip: Curve[]; even: boolean; inside: DrawingPart[] }
export type DrawingPart = VectorShape | ClippedShapes
export type VectorShape = {
  curves: Curve[]
  even: boolean
  fill?: Ink
  stroke?: Ink & { width: number; cap: string; join: string; dash: number[] }
  opacity: number
}
type Look = {
  fill: string
  stroke: string
  color: string
  width: number
  cap: string
  join: string
  dash: string
  even: boolean
  fillOpacity: number
  strokeOpacity: number
  opacity: number
}
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
const numbers = (text: string) =>
  (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || []).map(Number)
function transform(text: string): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0]
  for (const [, name, list] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const [a = 0, b, c, d = 0, e = 0, f = 0] = numbers(list)
    const t = Math.tan((a * Math.PI) / 180),
      cos = Math.cos((a * Math.PI) / 180),
      sin = Math.sin((a * Math.PI) / 180)
    if (name === 'matrix') m = times(m, [a, b ?? 0, c ?? 0, d, e, f])
    if (name === 'translate') m = times(m, [1, 0, 0, 1, a, b ?? 0])
    if (name === 'scale') m = times(m, [a, 0, 0, b ?? a, 0, 0])
    if (name === 'skewX') m = times(m, [1, 0, t, 1, 0, 0])
    if (name === 'skewY') m = times(m, [1, t, 0, 1, 0, 0])
    if (name === 'rotate') {
      const x = b ?? 0,
        y = c ?? 0
      m = times(m, [1, 0, 0, 1, x, y])
      m = times(m, [cos, sin, -sin, cos, 0, 0])
      m = times(m, [1, 0, 0, 1, -x, -y])
    }
  }
  return m
}
// An arc as up to four curves.
function arc(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  turn: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): Curve['steps'] {
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (!rx || !ry) return [{ to: [x2, y2] }]
  if (x1 === x2 && y1 === y2) return []
  const cos = Math.cos((turn * Math.PI) / 180),
    sin = Math.sin((turn * Math.PI) / 180)
  const dx = (x1 - x2) / 2,
    dy = (y1 - y2) / 2
  const px = cos * dx + sin * dy,
    py = -sin * dx + cos * dy
  const grow = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2)
  if (grow > 1) {
    rx *= grow
    ry *= grow
  }
  const down = (rx * py) ** 2 + (ry * px) ** 2
  const k =
    (large === sweep ? -1 : 1) *
    Math.sqrt(Math.max(0, ((rx * ry) ** 2 - down) / down))
  const ex = (k * rx * py) / ry,
    ey = (-k * ry * px) / rx
  const cx = cos * ex - sin * ey + (x1 + x2) / 2,
    cy = sin * ex + cos * ey + (y1 + y2) / 2
  const from = Math.atan2((py - ey) / ry, (px - ex) / rx)
  let span = Math.atan2((-py - ey) / ry, (-px - ex) / rx) - from
  if (sweep && span < 0) span += 2 * Math.PI
  if (!sweep && span > 0) span -= 2 * Math.PI
  const count = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-6))
  const part = span / count,
    pull = (4 / 3) * Math.tan(part / 4)
  const point = (a: number, slope: number): [number, number] => {
    const x = rx * (Math.cos(a) - slope * Math.sin(a)),
      y = ry * (Math.sin(a) + slope * Math.cos(a))
    return [cx + cos * x - sin * y, cy + sin * x + cos * y]
  }
  return Array.from({ length: count }, (_, n) => {
    const a = from + n * part,
      b = a + part
    return {
      to: n === count - 1 ? [x2, y2] : point(b, 0),
      bend: [...point(a, pull), ...point(b, -pull)],
    } as Curve['steps'][number]
  })
}
const sizes: Record<string, number> = {
  M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0,
}
export function readPath(d: string): Curve[] {
  const curves: Curve[] = []
  let line: Curve | undefined
  let x = 0,
    y = 0,
    sx = 0,
    sy = 0
  // The last bend, mirrored by the short commands.
  let bx = 0,
    by = 0,
    kind = ''
  for (const [, command, rest] of d.matchAll(
    /([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi,
  )) {
    let name = command.toUpperCase()
    const relative = command !== name
    const size = sizes[name]
    let list: number[]
    if (name === 'A') {
      // Flags may be written without a space after them.
      list = []
      const flat = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/iy
      for (let at = 0; at < rest.length; ) {
        if (/[\s,]/.test(rest[at])) {
          at++
          continue
        }
        if ([3, 4].includes(list.length % 7)) {
          list.push(Number(rest[at++] === '1'))
          continue
        }
        flat.lastIndex = at
        const found = flat.exec(rest)
        if (!found) break
        list.push(Number(found[0]))
        at = flat.lastIndex
      }
    } else list = numbers(rest)
    if (name === 'Z') {
      if (line) line.closed = true
      line = undefined
      x = sx
      y = sy
      kind = 'Z'
      continue
    }
    for (let k = 0; k + size <= list.length; k += size) {
      const a = list.slice(k, k + size)
      const ox = relative ? x : 0,
        oy = relative ? y : 0
      if (name === 'M') {
        x = sx = a[0] + ox
        y = sy = a[1] + oy
        line = { from: [x, y], steps: [], closed: false }
        curves.push(line)
        name = 'L'
        kind = 'M'
        continue
      }
      if (!line) {
        line = { from: [x, y], steps: [], closed: false }
        curves.push(line)
      }
      let nx = x,
        ny = y
      if (name === 'L' || name === 'H' || name === 'V') {
        if (name !== 'V') nx = a[0] + ox
        if (name === 'L') ny = a[1] + oy
        if (name === 'V') ny = a[0] + oy
        line.steps.push({ to: [nx, ny] })
      } else if (name === 'C' || name === 'S') {
        const mirror = kind === 'C' || kind === 'S'
        const [c1x, c1y] =
          name === 'C'
            ? [a[0] + ox, a[1] + oy]
            : mirror
              ? [2 * x - bx, 2 * y - by]
              : [x, y]
        const m = name === 'C' ? 2 : 0
        bx = a[m] + ox
        by = a[m + 1] + oy
        nx = a[m + 2] + ox
        ny = a[m + 3] + oy
        line.steps.push({ to: [nx, ny], bend: [c1x, c1y, bx, by] })
      } else if (name === 'Q' || name === 'T') {
        const mirror = kind === 'Q' || kind === 'T'
        if (name === 'Q') {
          bx = a[0] + ox
          by = a[1] + oy
        } else [bx, by] = mirror ? [2 * x - bx, 2 * y - by] : [x, y]
        const m = name === 'Q' ? 2 : 0
        nx = a[m] + ox
        ny = a[m + 1] + oy
        line.steps.push({
          to: [nx, ny],
          bend: [
            x + (2 / 3) * (bx - x),
            y + (2 / 3) * (by - y),
            nx + (2 / 3) * (bx - nx),
            ny + (2 / 3) * (by - ny),
          ],
        })
      } else {
        nx = a[5] + ox
        ny = a[6] + oy
        line.steps.push(...arc(x, y, a[0], a[1], a[2], !!a[3], !!a[4], nx, ny))
      }
      x = nx
      y = ny
      kind = name
    }
  }
  return curves.filter((c) => c.steps.length)
}
const short = (n: number) => Math.round(n * 1000) / 1000
// The same outline with only straight lines and plain curves, which every program can edit.
export const simplePath = (d: string) =>
  readPath(d)
    .map((c) => 'M' + c.from.map(short).join(' ') + c.steps.map((s) => (s.bend ? 'C' + s.bend.map(short).join(' ') + ' ' : 'L') + s.to.map(short).join(' ')).join('') + (c.closed ? 'Z' : ''))
    .join('')
export const pathOf = (el: Pick<Element, 'tagName' | 'getAttribute' | 'hasAttribute'>) => {
  const n = (key: string) => parseFloat(el.getAttribute(key) || '0') || 0
  const round = (cx: number, cy: number, rx: number, ry: number) =>
    rx > 0 && ry > 0
      ? `M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`
      : ''
  if (el.tagName === 'path') return el.getAttribute('d') || ''
  if (el.tagName === 'line')
    return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`
  if (el.tagName === 'circle') return round(n('cx'), n('cy'), n('r'), n('r'))
  if (el.tagName === 'ellipse') return round(n('cx'), n('cy'), n('rx'), n('ry'))
  if (el.tagName === 'polyline' || el.tagName === 'polygon') {
    const points = numbers(el.getAttribute('points') || '')
    return points.length < 4
      ? ''
      : 'M' +
          points.slice(0, points.length - (points.length % 2)).join(' ') +
          (el.tagName === 'polygon' ? 'Z' : '')
  }
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(n)
  if (w <= 0 || h <= 0) return ''
  const own = (key: string) => (el.hasAttribute(key) ? n(key) : undefined)
  const rx = Math.min(w / 2, own('rx') ?? own('ry') ?? 0),
    ry = Math.min(h / 2, own('ry') ?? own('rx') ?? 0)
  if (!rx || !ry) return `M${x} ${y}h${w}v${h}h${-w}Z`
  const turn = (dx: number, dy: number) => `a${rx} ${ry} 0 0 1 ${dx} ${dy}`
  return (
    `M${x + rx} ${y}h${w - 2 * rx}` + turn(rx, ry) +
    `v${h - 2 * ry}` + turn(-rx, ry) +
    `h${2 * rx - w}` + turn(-rx, -ry) +
    `v${2 * ry - h}` + turn(rx, -ry) + 'Z'
  )
}
const drawn = ['path', 'line', 'circle', 'ellipse', 'polyline', 'polygon', 'rect']
const silent = ['title', 'desc', 'metadata', 'defs']
const names: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  gray: '#808080',
  grey: '#808080',
  yellow: '#ffff00',
  orange: '#ffa500',
}
function readColor(text: string): Ink | undefined {
  const v = text.trim().toLowerCase()
  if (names[v]) return { color: names[v], opacity: 1 }
  const short = /^#([\da-f])([\da-f])([\da-f])([\da-f])?$/.exec(v)
  const full = short
    ? '#' + short.slice(1).map((c) => (c ? c + c : '')).join('')
    : /^#[\da-f]{6}([\da-f]{2})?$/.test(v)
      ? v
      : undefined
  if (full)
    return {
      color: full.slice(0, 7),
      opacity: full.length > 7 ? parseInt(full.slice(7), 16) / 255 : 1,
    }
  if (/^rgba?\(/.test(v) && !v.includes('%')) {
    const [r, g, b, a = 1] = numbers(v)
    return {
      color:
        '#' +
        [r, g, b]
          .map((n) => Math.round(n || 0).toString(16).padStart(2, '0'))
          .join(''),
      opacity: a,
    }
  }
}
export function curveBounds(curves: Curve[]) {
  const all: { x: number; y: number }[] = []
  for (const c of curves) {
    let [x, y] = c.from
    all.push({ x, y })
    for (const s of c.steps) {
      const [ex, ey] = s.to
      all.push({ x: ex, y: ey })
      if (s.bend) {
        const [ax, ay, bx, by] = s.bend
        const at = (t: number, p: number[]) =>
          (1 - t) ** 3 * p[0] +
          3 * (1 - t) ** 2 * t * p[1] +
          3 * (1 - t) * t * t * p[2] +
          t ** 3 * p[3]
        const xs = [x, ax, bx, ex],
          ys = [y, ay, by, ey]
        for (const p of [xs, ys]) {
          const a = -p[0] + 3 * p[1] - 3 * p[2] + p[3],
            b = 2 * (p[0] - 2 * p[1] + p[2]),
            d = p[1] - p[0]
          const root = Math.sqrt(Math.max(0, b * b - 12 * a * d))
          const turns =
            Math.abs(a) < 1e-9
              ? [-d / b]
              : [(-b + root) / (6 * a), (-b - root) / (6 * a)]
          for (const t of turns)
            if (t > 0 && t < 1) all.push({ x: at(t, xs), y: at(t, ys) })
        }
      }
      x = ex
      y = ey
    }
  }
  const xs = all.map((p) => p.x),
    ys = all.map((p) => p.y)
  const x = Math.min(...xs),
    y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
// Undefined when the picture uses something that plain shapes cannot show.
export function readShapes(
  source: string,
  w: number,
  h: number,
  dom: Pick<typeof globalThis, 'DOMParser'> = globalThis,
): DrawingPart[] | undefined {
  const root = new dom.DOMParser().parseFromString(
    source,
    'image/svg+xml',
  ).documentElement
  if (!root || root.tagName !== 'svg') return
  const view = numbers(root.getAttribute('viewBox') || '')
  const [vx, vy, vw, vh] =
    view.length === 4 && view[2] > 0 && view[3] > 0
      ? view
      : [
          0,
          0,
          parseFloat(root.getAttribute('width') || '') || w,
          parseFloat(root.getAttribute('height') || '') || h,
        ]
  if (/none|slice|Min|Max/.test(root.getAttribute('preserveAspectRatio') || ''))
    return
  const k = Math.min(w / vw, h / vh)
  const base: Matrix = [
    k,
    0,
    0,
    k,
    (w - vw * k) / 2 - vx * k,
    (h - vh * k) / 2 - vy * k,
  ]
  const shapes: DrawingPart[] = []
  let failed = false
  const named = new Map<string, Element>()
  const learn = (el: Element) => {
    const id = el.getAttribute('id')
    if (id) named.set(id, el)
    for (let node = el.firstChild; node; node = node.nextSibling)
      if (node.nodeType === 1) learn(node as Element)
  }
  learn(root)
  const target = (value: string) =>
    named.get(/^url\(\s*["']?#([^"')]+)/.exec(value)?.[1] ?? '')
  const elements = (el: Element) => {
    const out: Element[] = []
    for (let node = el.firstChild; node; node = node.nextSibling)
      if (node.nodeType === 1) out.push(node as Element)
    return out
  }
  const styled = (el: Element, key: string) =>
    new RegExp('(?:^|;)\\s*' + key + '\\s*:\\s*([^;]+)').exec(
      el.getAttribute('style') || '',
    )?.[1].trim() || el.getAttribute(key) || ''
  const moved = (curves: Curve[], m: Matrix): Curve[] => {
    const put = (x: number, y: number): [number, number] => [
      m[0] * x + m[2] * y + m[4],
      m[1] * x + m[3] * y + m[5],
    ]
    return curves.map((c) => ({
      from: put(...c.from),
      closed: c.closed,
      steps: c.steps.map((s) => ({
        to: put(...s.to),
        ...(s.bend
          ? {
              bend: [
                ...put(s.bend[0], s.bend[1]),
                ...put(s.bend[2], s.bend[3]),
              ] as [number, number, number, number],
            }
          : {}),
      })),
    }))
  }
  function gradient(el: Element, here: Matrix, shape: Curve[]): Ink | undefined {
    const round = el.tagName === 'radialGradient'
    if (!round && el.tagName !== 'linearGradient') return
    // Values can come from another gradient that this one points to.
    const chain = [el]
    for (let k = 0; k < 5; k++) {
      const last = chain.at(-1)!
      const link = last.getAttribute('href') || last.getAttribute('xlink:href')
      const next = link && named.get(link.slice(1))
      if (!next) break
      chain.push(next)
    }
    const value = (key: string) =>
      chain.map((e) => e.getAttribute(key)).find((v) => v !== null && v !== '')
    if ((value('spreadMethod') || 'pad') !== 'pad') return
    const flat = value('gradientUnits') === 'userSpaceOnUse'
    const number = (key: string, whole: number, or: number) => {
      const text = value(key)
      if (!text) return or
      return text.endsWith('%')
        ? (parseFloat(text) / 100) * (flat ? whole : 1)
        : parseFloat(text) || 0
    }
    const list = (chain.find((e) => elements(e).some((c) => c.tagName === 'stop')) || el)
    let last = 0
    const stops = elements(list)
      .filter((e) => e.tagName === 'stop')
      .flatMap((e) => {
        const text = e.getAttribute('offset') || '0'
        last = Math.max(
          last,
          Math.min(1, Math.max(0, (parseFloat(text) || 0) / (text.endsWith('%') ? 100 : 1))),
        )
        const found = readColor(styled(e, 'stop-color') || '#000000')
        const see = parseFloat(styled(e, 'stop-opacity') || '1')
        return found
          ? [{ color: found.color, opacity: found.opacity * see, at: last }]
          : []
      })
    if (!stops.length) return
    if (stops.length < 2) stops.push({ ...stops[0], at: 1 })
    let own: Matrix
    if (round) {
      const cx = number('cx', vw, flat ? vw / 2 : 0.5),
        cy = number('cy', vh, flat ? vh / 2 : 0.5),
        r = number('r', Math.hypot(vw, vh) / Math.SQRT2, flat ? vw / 2 : 0.5)
      if (
        Math.abs(number('fx', vw, cx) - cx) > r / 50 ||
        Math.abs(number('fy', vh, cy) - cy) > r / 50 ||
        !r
      )
        return
      own = [2 * r, 0, 0, 2 * r, cx - r, cy - r]
    } else {
      const x1 = number('x1', vw, 0),
        y1 = number('y1', vh, 0),
        dx = number('x2', vw, flat ? vw : 1) - x1,
        dy = number('y2', vh, 0) - y1
      if (!dx && !dy) return
      own = [dx, dy, -dy, dx, x1 + dy / 2, y1 - dx / 2]
    }
    own = times(transform(value('gradientTransform') || ''), own)
    if (!flat) {
      const b = curveBounds(shape)
      if (!b.w || !b.h) return
      own = times([b.w, 0, 0, b.h, b.x, b.y], own)
    }
    return {
      color: stops[0].color,
      opacity: 1,
      gradient: { round, stops, m: times(here, own) },
    }
  }
  // The outline of a clip path in pixels of the drawing.
  function outline(el: Element, m: Matrix) {
    if (
      el.tagName !== 'clipPath' ||
      el.getAttribute('clipPathUnits') === 'objectBoundingBox' ||
      styled(el, 'clip-path')
    )
      return
    const here = times(m, transform(el.getAttribute('transform') || ''))
    const curves: Curve[] = []
    let even = false
    for (const c of elements(el)) {
      if (silent.includes(c.tagName)) continue
      if (!drawn.includes(c.tagName) || styled(c, 'clip-path')) return
      even ||= styled(c, 'clip-rule') === 'evenodd'
      curves.push(
        ...moved(
          readPath(pathOf(c)),
          times(here, transform(c.getAttribute('transform') || '')),
        ),
      )
    }
    return curves.length ? { curves, even } : undefined
  }
  function visit(el: Element, m: Matrix, before: Look, shapes: DrawingPart[]) {
    if (failed || silent.includes(el.tagName)) return
    if (!['svg', 'g', ...drawn].includes(el.tagName) || (el !== root && el.tagName === 'svg')) {
      failed = true
      return
    }
    const css = new Map(
      (el.getAttribute('style') || '').split(';').map((row) => {
        const at = row.indexOf(':')
        return [row.slice(0, at).trim(), row.slice(at + 1).trim()] as const
      }),
    )
    const own = (key: string) => css.get(key) || el.getAttribute(key) || ''
    if (own('display') === 'none' || own('visibility') === 'hidden') return
    if (
      ['mask', 'filter', 'mix-blend-mode', 'marker-end', 'marker-start'].some(
        (key) => own(key) && own(key) !== 'none',
      )
    ) {
      failed = true
      return
    }
    const share = (key: string, value: number) => {
      const text = own(key)
      return text
        ? (parseFloat(text) || 0) / (text.endsWith('%') ? 100 : 1)
        : value
    }
    const look: Look = {
      color: own('color') || before.color,
      fill: own('fill') || before.fill,
      stroke: own('stroke') || before.stroke,
      width: own('stroke-width')
        ? parseFloat(own('stroke-width')) || 0
        : before.width,
      cap: own('stroke-linecap') || before.cap,
      join: own('stroke-linejoin') || before.join,
      dash: own('stroke-dasharray') || before.dash,
      even: own('fill-rule') ? own('fill-rule') === 'evenodd' : before.even,
      fillOpacity: share('fill-opacity', before.fillOpacity),
      strokeOpacity: share('stroke-opacity', before.strokeOpacity),
      opacity: before.opacity * share('opacity', 1),
    }
    const here = times(m, transform(own('transform')))
    if (own('clip-path') && own('clip-path') !== 'none') {
      const path = target(own('clip-path'))
      const found = path && outline(path, here)
      if (!found) {
        failed = true
        return
      }
      const group = { clip: found.curves, even: found.even, inside: [] }
      shapes.push(group)
      shapes = group.inside
    }
    if (!drawn.includes(el.tagName)) {
      for (let node = el.firstChild; node; node = node.nextSibling)
        if (node.nodeType === 1) visit(node as Element, here, look, shapes)
      return
    }
    const plain = readPath(pathOf(el))
    if (!plain.length) return
    const ink = (value: string, opacity: number): Ink | undefined => {
      if (!value || value === 'none' || value === 'transparent') return
      const from = value.startsWith('url(') ? target(value) : undefined
      const found = from
        ? gradient(from, here, plain)
        : readColor(value === 'currentColor' ? look.color : value)
      if (!found) {
        failed = true
        return
      }
      return { ...found, opacity: found.opacity * opacity }
    }
    const fill = el.tagName === 'line' ? undefined : ink(look.fill, look.fillOpacity),
      stroke = look.width > 0 ? ink(look.stroke, look.strokeOpacity) : undefined
    if (!fill && !stroke) return
    const curves = moved(plain, here)
    const scale = Math.sqrt(Math.abs(here[0] * here[3] - here[1] * here[2]))
    shapes.push({
      curves,
      even: look.even,
      ...(fill ? { fill } : {}),
      ...(stroke
        ? {
            stroke: {
              ...stroke,
              width: look.width * scale,
              cap: look.cap,
              join: look.join,
              dash:
                look.dash === 'none'
                  ? []
                  : numbers(look.dash).map((n) => n * scale),
            },
          }
        : {}),
      opacity: look.opacity,
    })
  }
  visit(root, base, {
    fill: '#000000',
    stroke: 'none',
    color: '#000000',
    width: 1,
    cap: 'butt',
    join: 'miter',
    dash: 'none',
    even: false,
    fillOpacity: 1,
    strokeOpacity: 1,
    opacity: 1,
  }, shapes)
  return failed ? undefined : shapes
}
