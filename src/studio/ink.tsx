import { useEffect, useRef, useState, type PointerEvent as PE } from 'react'
import type { Board } from './model'

// Tools whose drawing is kept as an SVG layer: it takes a color and a stroke like an icon.
export type Ink = 'Polygon' | 'Star' | 'Line' | 'Arrow' | 'Pen' | 'Pencil'
export const isInk = (tool: string): tool is Ink => ['Polygon', 'Star', 'Line', 'Arrow', 'Pen', 'Pencil'].includes(tool)
type Point = { x: number; y: number }
// A point of the pen with the handle that leaves it. The one that arrives mirrors it.
type Knot = Point & { hx: number; hy: number }
export type Drawn = { svg: string; x: number; y: number; w: number; h: number }

const n = (v: number) => +v.toFixed(2)
const line = '#19191e'
const wrap = (w: number, h: number, inside: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}" preserveAspectRatio="none">${inside}</svg>`
const stroke = (width = 2) => `fill="none" stroke="${line}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`

// Corners on an oval that fills the box, moved out so they reach its edges.
function corners(kind: 'Polygon' | 'Star', w: number, h: number) {
  const count = kind === 'Star' ? 10 : 3
  const raw = Array.from({ length: count }, (_, i) => {
    const turn = -Math.PI / 2 + (i * 2 * Math.PI) / count,
      r = kind === 'Star' && i % 2 ? 0.382 : 1
    return { x: Math.cos(turn) * r, y: Math.sin(turn) * r }
  })
  const xs = raw.map((p) => p.x),
    ys = raw.map((p) => p.y),
    [l, t] = [Math.min(...xs), Math.min(...ys)],
    [r, b] = [Math.max(...xs), Math.max(...ys)]
  return raw.map((p) => n(((p.x - l) / (r - l)) * w) + ' ' + n(((p.y - t) / (b - t)) * h)).join('L')
}
export function shape(kind: Exclude<Ink, 'Pen' | 'Pencil'>, a: Point, z: Point): Drawn {
  const box = { x: Math.min(a.x, z.x), y: Math.min(a.y, z.y), w: Math.max(8, Math.abs(z.x - a.x)), h: Math.max(8, Math.abs(z.y - a.y)) }
  if (kind === 'Polygon' || kind === 'Star')
    return { ...box, svg: wrap(box.w, box.h, `<path d="M${corners(kind, box.w, box.h)}Z" fill="#a8a5ff"/>`) }
  // The arrow head may reach past the end, so the box is as big as all of it.
  const lines = [[a, z]]
  if (kind === 'Arrow') {
    const turn = Math.atan2(z.y - a.y, z.x - a.x),
      size = Math.min(12, Math.hypot(z.x - a.x, z.y - a.y) / 2)
    const wing = (by: number) => ({ x: z.x - Math.cos(turn + by) * size, y: z.y - Math.sin(turn + by) * size })
    lines.push([wing(0.55), z, wing(-0.55)])
  }
  return trace(lines.map((l) => 'M' + l.map((p) => p.x + ' ' + p.y).join('L')), lines.flat())
}
// Moves a path to its own box, with room for the round ends of the line.
function trace(paths: string[], points: Point[], closed = false): Drawn {
  const pad = 1,
    x = Math.min(...points.map((p) => p.x)) - pad,
    y = Math.min(...points.map((p) => p.y)) - pad
  const w = Math.max(...points.map((p) => p.x)) + pad - x,
    h = Math.max(...points.map((p) => p.y)) + pad - y
  const d = paths
    .join('')
    .replace(/(-?[\d.]+(?:e-?\d+)?) (-?[\d.]+(?:e-?\d+)?)/g, (_, px, py) => n(px - x) + ' ' + n(py - y))
  return { x, y, w, h, svg: wrap(w, h, `<path d="${d}${closed ? 'Z' : ''}" ${stroke()}/>`) }
}
const bend = (a: Knot, b: Knot) => `C${a.x + a.hx} ${a.y + a.hy} ${b.x - b.hx} ${b.y - b.hy} ${b.x} ${b.y}`
const penPath = (knots: Knot[], closed: boolean) => 'M' + knots[0].x + ' ' + knots[0].y + knots.slice(1).map((k, i) => bend(knots[i], k)).join('') + (closed ? bend(knots.at(-1)!, knots[0]) : '')
export function pen(knots: Knot[], closed: boolean): Drawn {
  // Where the curve really goes, so its box fits.
  const at: Point[] = [knots[0]]
  const pairs = knots.slice(1).map((k, i) => [knots[i], k])
  if (closed) pairs.push([knots.at(-1)!, knots[0]])
  for (const [a, b] of pairs)
    for (let i = 1; i <= 24; i++) {
      const t = i / 24,
        u = 1 - t
      const mix = (p: number, q: number, r: number, s: number) => u * u * u * p + 3 * u * u * t * q + 3 * u * t * t * r + t * t * t * s
      at.push({ x: mix(a.x, a.x + a.hx, b.x - b.hx, b.x), y: mix(a.y, a.y + a.hy, b.y - b.hy, b.y) })
    }
  return trace([penPath(knots, closed)], at, closed)
}
// Leaves out points that lie on the way anyway.
function thin(points: Point[], slack: number): Point[] {
  if (points.length < 3) return points
  const a = points[0],
    z = points.at(-1)!,
    long = Math.hypot(z.x - a.x, z.y - a.y) || 1
  let far = 0,
    at = 0
  points.forEach((p, i) => {
    const off = Math.abs((z.x - a.x) * (a.y - p.y) - (a.x - p.x) * (z.y - a.y)) / long
    if (off > far) [far, at] = [off, i]
  })
  return far <= slack ? [a, z] : [...thin(points.slice(0, at + 1), slack).slice(0, -1), ...thin(points.slice(at), slack)]
}
export function pencil(points: Point[], zoom: number): Drawn {
  const p = thin(points, 1.2 / zoom)
  const knots = p.map((v, i) => {
    const a = p[Math.max(0, i - 1)],
      b = p[Math.min(p.length - 1, i + 1)]
    return { ...v, hx: (b.x - a.x) / 6, hy: (b.y - a.y) / 6 }
  })
  return pen(knots, false)
}

// Lies over the canvas while one of these tools is active. The wheel still moves the canvas.
export function InkPad({ kind, view, done, stop }: { kind: Ink; view: Pick<Board, 'x' | 'y' | 'zoom'>; done(drawn: Drawn): void; stop(): void }) {
  const pad = useRef<SVGSVGElement>(null),
    held = useRef(false)
  const [from, start] = useState<Point>(),
    [to, move] = useState<Point>(),
    [trail, follow] = useState<Point[]>([]),
    [knots, tie] = useState<Knot[]>([])
  const at = (e: { clientX: number; clientY: number }): Point => {
    const r = pad.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left - view.x) / view.zoom, y: (e.clientY - r.top - view.y) / view.zoom }
  }
  // Shift keeps a line at 45 degrees and a shape as high as it is wide.
  const steady = (a: Point, z: Point) => {
    const [dx, dy] = [z.x - a.x, z.y - a.y]
    if (kind === 'Line' || kind === 'Arrow') {
      const turn = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4,
        long = Math.hypot(dx, dy)
      return { x: a.x + Math.cos(turn) * long, y: a.y + Math.sin(turn) * long }
    }
    const side = Math.max(Math.abs(dx), Math.abs(dy))
    return { x: a.x + Math.sign(dx || 1) * side, y: a.y + Math.sign(dy || 1) * side }
  }
  const finish = (closed: boolean) => {
    if (knots.length > 1) done(pen(knots, closed))
    else stop()
  }
  useEffect(() => {
    if (kind !== 'Pen') return
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input,textarea,[contenteditable=true]')) return
      if (e.key === 'Enter' || e.key === 'Escape') finish(false)
      else if (e.key === 'Backspace') tie((k) => k.slice(0, -1))
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [kind, knots])
  function down(e: PE) {
    if (e.button) return
    e.stopPropagation()
    e.preventDefault()
    const p = at(e)
    pad.current!.setPointerCapture(e.pointerId)
    held.current = true
    if (kind === 'Pencil') return follow([p])
    if (kind !== 'Pen') {
      start(p)
      return move(p)
    }
    const first = knots[0],
      last = knots.at(-1)
    const near = (k?: Knot) => !!k && Math.hypot(k.x - p.x, k.y - p.y) * view.zoom < 9
    if (knots.length > 2 && near(first)) return finish(true)
    // The second press of a double click ends the line.
    if (near(last)) return finish(false)
    tie([...knots, { ...p, hx: 0, hy: 0 }])
  }
  function drag(e: PE) {
    const p = at(e)
    move(from && e.shiftKey ? steady(from, p) : p)
    if (!held.current) return
    if (kind === 'Pencil') follow((t) => [...t, p])
    else if (kind === 'Pen')
      tie((k) => {
        const last = k.at(-1)
        if (!last) return k
        const [hx, hy] = [p.x - last.x, p.y - last.y]
        return Math.hypot(hx, hy) * view.zoom < 4 ? k : [...k.slice(0, -1), { ...last, hx, hy }]
      })
  }
  function up() {
    if (!held.current) return
    held.current = false
    if (kind === 'Pencil') {
      if (trail.length > 2) done(pencil(trail, view.zoom))
      return follow([])
    }
    if (kind === 'Pen' || !from || !to) return
    const small = Math.hypot(to.x - from.x, to.y - from.y) * view.zoom < 5
    const size = 120 / view.zoom
    done(shape(kind, from, small ? { x: from.x + size, y: from.y + (kind === 'Line' || kind === 'Arrow' ? 0 : size) } : to))
    start(undefined)
  }
  const px = 1 / view.zoom
  let ghost = ''
  if (kind === 'Pencil' && trail.length > 1) ghost = 'M' + trail.map((p) => p.x + ' ' + p.y).join('L')
  if (knots.length) ghost = penPath(to && !held.current ? [...knots, { ...to, hx: 0, hy: 0 }] : knots, false)
  const box = from && to && kind !== 'Pen' && kind !== 'Pencil' ? shape(kind, from, to) : undefined
  return (
    <svg ref={pad} className="ink-pad" onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={() => ((held.current = false), start(undefined), follow([]))}>
      <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
        {box && <image href={'data:image/svg+xml,' + encodeURIComponent(box.svg)} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="none" />}
        {ghost && <path d={ghost} fill="none" stroke={line} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />}
        {knots.map((k, i) => (
          <g key={i}>
            {(k.hx || k.hy) && <path d={`M${k.x - k.hx} ${k.y - k.hy}L${k.x + k.hx} ${k.y + k.hy}`} className="ink-handle" strokeWidth={px} />}
            <circle cx={k.x} cy={k.y} r={4 * px} strokeWidth={1.5 * px} className="ink-knot" />
          </g>
        ))}
      </g>
    </svg>
  )
}
