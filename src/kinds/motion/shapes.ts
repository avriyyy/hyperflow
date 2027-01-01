import { clamp, number, type View } from './timeline'
import { paths } from './paths'
import type { Gradient, Layer, Property } from './schema'

export type Paint = string | { kind: Gradient['kind']; colors: Gradient['colors']; angle: number; x: number; y: number; w: number; h: number }
export type Stroke = { paint: Paint; width: number; dash?: number[]; shift?: number; round?: boolean }
// One thing to draw. The canvas and the SVG on the server both read these.
export type Part = {
  x: number
  y: number
  w: number
  h: number
  color: Paint
  alpha?: number
  radius?: number
  ellipse?: boolean
  rotate?: number
  d?: string
  stroke?: Stroke
  // From its own place to the one it is seen at.
  m?: number[]
  blur?: number
  clip?: number[]
  text?: string
  font?: string
  size?: number
  weight?: number
  italic?: boolean
  underline?: boolean
  strike?: boolean
}
export const ink = '#191e24'
type Get = (name: Property) => number
const around = (cx: number, cy: number, rx: number, ry: number, degrees: number) => {
  const a = ((degrees - 90) * Math.PI) / 180
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
}
export const open = (shape?: string) => shape === 'line' || shape === 'arrow'
// The edge of a shape as an SVG path.
export function outline(l: Pick<Layer, 'shape' | 'd' | 'view'>, w: number, h: number, get: Get): string {
  const x = w / 2,
    y = h / 2,
    shape = l.shape ?? 'rectangle'
  if (l.d && (shape === 'path' || shape === 'arrow')) return l.view ? paths.write(paths.place(l.d, w / l.view[0], h / l.view[1])) : l.d
  if (open(shape)) return `M0 ${y}H${w}`
  const full = (rx: number, ry: number, way = 1) => `M${x} ${y - ry}A${rx} ${ry} 0 0 ${way} ${x} ${y + ry}A${rx} ${ry} 0 0 ${way} ${x} ${y - ry}Z`
  if (shape === 'ellipse') return full(x, y)
  if (shape === 'polygon' || shape === 'star') {
    const n = Math.round(get('points')),
      star = shape === 'star',
      count = star ? 2 * n : n
    return (
      Array.from({ length: count }, (_, i) => {
        const k = star && i % 2 ? get('inner') : 1
        return (i ? 'L' : 'M') + around(x, y, x * k, y * k, (i * 360) / count).join(' ')
      }).join('') + 'Z'
    )
  }
  if (shape === 'pie' || shape === 'ring') {
    const from = get('angle'),
      sweep = get('sweep'),
      inner = shape === 'ring' ? Math.min(0.999, get('inner')) : 0
    if (sweep >= 360) return full(x, y) + (inner ? full(x * inner, y * inner, 0) : '')
    if (sweep <= 0) return ''
    const large = sweep > 180 ? 1 : 0,
      a = around(x, y, x, y, from),
      b = around(x, y, x, y, from + sweep)
    const edge = `M${a.join(' ')}A${x} ${y} 0 ${large} 1 ${b.join(' ')}`
    if (!inner) return edge + `L${x} ${y}Z`
    const c = around(x, y, x * inner, y * inner, from + sweep),
      d = around(x, y, x * inner, y * inner, from)
    return edge + `L${c.join(' ')}A${x * inner} ${y * inner} 0 ${large} 0 ${d.join(' ')}Z`
  }
  const r = Math.min(x, y, get('radius'))
  if (!r) return `M0 0H${w}V${h}H0Z`
  return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`
}
export const fillOf = (l: Layer, get: Get, x: number, y: number, w: number, h: number): Paint =>
  l.gradient ? { kind: l.gradient.kind, colors: l.gradient.colors, angle: get('gradientAngle'), x, y, w, h } : (l.color ?? ink)

export function shapeParts(v: View): Part[] {
  const { l, w, h, frame } = v,
    get: Get = (name) => number(l, name, frame),
    color = l.color ?? ink,
    shape = l.shape ?? 'rectangle'
  if (shape === 'orbit') return Array.from({ length: 15 }, (_, i) => ({ x: w * 0.433, y: 0, w: w * 0.134, h, ellipse: true, rotate: i * 12, color }))
  const from = get('from'),
    to = get('to'),
    line = open(shape)
  let width = get('strokeWidth')
  if (line && l.strokeWidth === undefined && !l.keys?.strokeWidth?.length) width = 8
  const whole = from <= 0 && to >= 1
  if (whole && !width && !l.gradient && !l.morphTo && l.fill !== false && (shape === 'rectangle' || shape === 'ellipse'))
    return [{ x: 0, y: 0, w, h, color, radius: Math.min(w / 2, h / 2, get('radius')), ellipse: shape === 'ellipse' }]
  let d = outline(l, w, h, get)
  if (l.morphTo) {
    const other = /^[a-z]{3,}$/.test(l.morphTo) ? outline({ shape: l.morphTo as Layer['shape'] }, w, h, get) : l.morphTo
    d = paths.morph(d, other, get('morph'))
  }
  if (!d) return []
  const cut = whole ? d : paths.write(paths.cut(d, from, to)),
    fill = fillOf(l, get, 0, 0, w, h),
    box = { x: 0, y: 0, w, h },
    out: Part[] = []
  if (!line && l.fill !== false) {
    const shown = width ? d : cut
    if (shown) out.push({ ...box, d: shown, color: fill })
  }
  if (width && cut) {
    const paint = l.strokeColor ?? (line || l.fill === false ? fill : ink),
      dash = get('dash')
    const stroke: Stroke = { paint, width, round: l.round ?? shape !== 'line' }
    if (dash) Object.assign(stroke, { dash: [dash, get('gap') || dash], shift: get('dashShift') })
    out.push({ ...box, d: cut, color: 'none', stroke })
    if (shape === 'arrow') {
      const tip = paths.pointAt(cut, 1),
        long = width * 3.6
      const wing = (by: number) => {
        const a = ((tip.angle + by) * Math.PI) / 180
        return tip.x + long * Math.cos(a) + ' ' + (tip.y + long * Math.sin(a))
      }
      out.push({ ...box, d: `M${wing(145)}L${tip.x} ${tip.y}L${wing(-145)}`, color: 'none', stroke: { paint, width, round: true } })
    }
  }
  return out
}
const channels = (hex: string) => [1, 3, 5, 7].map((i) => (hex.length > i ? parseInt(hex.slice(i, i + 2), 16) : 255))
export function mixColor(a: string, b: string, t: number) {
  const x = channels(a),
    y = channels(b)
  return (
    '#' +
    x
      .map((n, i) =>
        Math.round(n + (y[i] - n) * clamp(t))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
      .replace(/ff$/, (s, at) => (at === 6 ? '' : s))
  )
}
export const faded = (hex: string, alpha: number) => {
  const c = channels(hex)
  return (
    hex.slice(0, 7) +
    Math.round(c[3] * alpha)
      .toString(16)
      .padStart(2, '0')
  )
}
type Line = { from: number[]; to: number[]; stops: [number, string][] }
type Spot = { x: number; y: number; r: number; stops: [number, string][] }
// A gradient as plain numbers: one line, or circles over a plain color.
export function gradientOf(p: Exclude<Paint, string>): { base?: string; line?: Line; spots: Spot[] } {
  const { x, y, w, h, colors, kind } = p,
    a = (p.angle * Math.PI) / 180,
    cx = x + w / 2,
    cy = y + h / 2
  const stops = colors.map((c, i) => [clamp(c.at ?? i / (colors.length - 1)), c.color] as [number, string]).sort((a, b) => a[0] - b[0])
  if (kind === 'radial') return { spots: [{ x: cx, y: cy, r: Math.max(w, h) / 2, stops }] }
  if (kind === 'linear') {
    const cos = Math.cos(a),
      sin = Math.sin(a),
      half = (Math.abs(w * cos) + Math.abs(h * sin)) / 2
    return { line: { from: [cx - cos * half, cy - sin * half], to: [cx + cos * half, cy + sin * half], stops }, spots: [] }
  }
  // Each color of a mesh is a soft circle at its place. The angle turns all places.
  const corners = [
    [0, 0],
    [1, 0.1],
    [0.9, 1],
    [0.05, 0.95],
    [0.5, 0.5],
  ]
  const spots = colors.slice(1).map((c, i) => {
    const px = ((c.x ?? corners[(i + 1) % 5][0]) - 0.5) * w,
      py = ((c.y ?? corners[(i + 1) % 5][1]) - 0.5) * h
    return {
      x: cx + px * Math.cos(a) - py * Math.sin(a),
      y: cy + px * Math.sin(a) + py * Math.cos(a),
      r: Math.max(w, h) * 0.75,
      stops: [0, 0.25, 0.5, 0.75, 1].map((s) => [s, faded(c.color, (1 - s) ** 2 * (1 + 2 * s))] as [number, string]),
    }
  })
  return { base: colors[0].color, spots }
}
