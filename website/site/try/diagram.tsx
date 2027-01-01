import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Workflow } from 'lucide-react'

type Spot = { x: number; y: number }
const steps: { name: string; ask?: boolean }[] = [{ name: 'You ask' }, { name: 'Clear enough?', ask: true }, { name: 'Write the file' }, { name: 'Ask you back' }, { name: 'Check the result' }]
const lines: [number, number, string?][] = [
  [0, 1],
  [1, 2, 'Yes'],
  [1, 3, 'No'],
  [2, 4],
]
// Middles of the shapes, as parts of the width and height.
const wide: Spot[] = [{ x: 0.12, y: 0.5 }, { x: 0.38, y: 0.5 }, { x: 0.64, y: 0.24 }, { x: 0.64, y: 0.78 }, { x: 0.88, y: 0.24 }]
const tall: Spot[] = [{ x: 0.5, y: 0.09 }, { x: 0.5, y: 0.34 }, { x: 0.26, y: 0.64 }, { x: 0.74, y: 0.64 }, { x: 0.26, y: 0.9 }]
export default function Try() {
  const field = useRef<HTMLDivElement>(null),
    held = useRef<{ i: number; dx: number; dy: number }>(null)
  const [size, measure] = useState({ w: 1000, h: 440 }),
    [moved, move] = useState<Spot[]>(),
    [drag, dragging] = useState<number>()
  useEffect(() => {
    const el = field.current!
    const watch = new ResizeObserver(() => measure({ w: el.clientWidth, h: el.clientHeight }))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const phone = size.w < 620,
    at = moved ?? (phone ? tall : wide),
    box = (i: number) => (steps[i].ask ? (phone ? { w: 124, h: 84 } : { w: 158, h: 104 }) : phone ? { w: 128, h: 56 } : { w: 168, h: 64 })
  const put = (i: number, x: number, y: number) => {
    const b = box(i)
    const keep = (v: number, half: number, all: number) => Math.min(all - half - 4, Math.max(half + 4, v)) / all
    move(at.map((s, j) => (j === i ? { x: keep(x, b.w / 2, size.w), y: keep(y, b.h / 2, size.h) } : s)))
  }
  const grab = (e: PointerEvent, i: number) => {
    const r = field.current!.getBoundingClientRect()
    e.currentTarget.setPointerCapture(e.pointerId)
    held.current = { i, dx: at[i].x * size.w - (e.clientX - r.left), dy: at[i].y * size.h - (e.clientY - r.top) }
    dragging(i)
  }
  const pull = (e: PointerEvent) => {
    const h = held.current
    if (!h) return
    const r = field.current!.getBoundingClientRect()
    put(h.i, e.clientX - r.left + h.dx, e.clientY - r.top + h.dy)
  }
  const drop = () => {
    held.current = null
    dragging(undefined)
  }
  // Leaves and enters at the sides that face each other, with one bend in the middle.
  const course = (from: number, to: number) => {
    const a = { x: at[from].x * size.w, y: at[from].y * size.h },
      b = { x: at[to].x * size.w, y: at[to].y * size.h },
      [p, q] = [box(from), box(to)],
      dx = b.x - a.x,
      dy = b.y - a.y,
      flat = Math.abs(dx) - (p.w + q.w) / 2 > Math.abs(dy) - (p.h + q.h) / 2
    const s = flat ? { x: a.x + (Math.sign(dx) * p.w) / 2, y: a.y } : { x: a.x, y: a.y + (Math.sign(dy) * p.h) / 2 },
      e = flat ? { x: b.x - Math.sign(dx) * (q.w / 2 + 3), y: b.y } : { x: b.x, y: b.y - Math.sign(dy) * (q.h / 2 + 3) },
      m = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 }
    const d = flat ? `M${s.x} ${s.y}H${m.x}V${e.y}H${e.x}` : `M${s.x} ${s.y}V${m.y}H${e.x}V${e.y}`
    return { d, m }
  }
  return (
    <div className="try-diagram">
      <div className="flow-field" ref={field}>
        <svg width={size.w} height={size.h} aria-hidden="true">
          <defs>
            <marker id="try-tip" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M1 1.5 8.5 5 1 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
          {lines.map(([a, b]) => (
            <path key={a + '-' + b} d={course(a, b).d} markerEnd="url(#try-tip)" />
          ))}
        </svg>
        {lines.map(([a, b, word]) => {
          const { m } = course(a, b)
          return (
            word && (
              <span key={word} className="flow-word" style={{ left: m.x, top: m.y }}>
                {word}
              </span>
            )
          )
        })}
        {steps.map(({ name, ask }, i) => (
          <button
            key={name}
            type="button"
            data-ask={ask || undefined}
            data-held={drag === i || undefined}
            style={{ left: at[i].x * 100 + '%', top: at[i].y * 100 + '%', width: box(i).w, height: box(i).h }}
            aria-label={name + '. Move it with the arrow keys.'}
            onPointerDown={(e) => grab(e, i)}
            onPointerMove={pull}
            onPointerUp={drop}
            onPointerCancel={drop}
            onKeyDown={(e) => {
              const by = ({ ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] } as Record<string, number[]>)[e.key]
              if (!by) return
              e.preventDefault()
              put(i, at[i].x * size.w + by[0], at[i].y * size.h + by[1])
            }}
          >
            <span>{name}</span>
          </button>
        ))}
      </div>
      <button type="button" className="go quiet" onClick={() => move(undefined)} disabled={!moved}>
        <Workflow aria-hidden />
        Arrange
      </button>
    </div>
  )
}
