import { useLayoutEffect, useEffect, useRef } from 'react'
import { agents, AgentLogo } from './agents'
import { Flow } from './flow'
import type { Tone } from './shader'

const useBrowserLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect
type Course = (w: number, h: number) => string

// A band of the texture that runs along a course, with agents travelling on
// it. It drifts by itself, or follows whatever `along` says from 0 to 1.
export function Ribbon({
  course,
  width,
  tone = 'rose',
  seed = 1,
  zoom = 2.2,
  carry = 0,
  along,
  className = '',
}: {
  course: Course
  width: (w: number) => number
  tone?: Tone
  seed?: number
  zoom?: number
  // How many agents are on it.
  carry?: number
  along?: { current: number }
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const bed = useRef<{ path: Path2D; length: number; wide: number }>(null)
  const drawn = useRef(along ? 0 : 1)
  useBrowserLayout(() => {
    const el = root.current!.querySelector<HTMLElement>('.hf-flow')!
    const tiles = [...el.querySelectorAll<HTMLElement>('li')]
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let seen = false
    let ask = 0
    let time = 0
    let last = 0
    const place = () => {
      const b = bed.current
      if (!b) return
      const shown = still ? 1 : (along?.current ?? 1)
      drawn.current = Math.min(1, shown * 1.7)
      tiles.forEach((t, i) => {
        const at = along && !still ? shown * 1.45 - 0.1 - i * (1 / tiles.length) * 0.98 : (i / tiles.length + 0.03 + time) % 1
        const p = line.getPointAtLength(b.length * Math.min(1, Math.max(0, at)))
        t.style.transform = `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) translate(-50%,-50%) rotate(${(Math.sin(at * 9) * 7).toFixed(2)}deg)`
        t.style.visibility = at > 0 && at < 1 ? 'visible' : 'hidden'
      })
    }
    const tick = (now: number) => {
      // Forty seconds or so from one end to the other.
      time += Math.min(50, now - last) / 42000
      last = now
      place()
      ask = seen ? requestAnimationFrame(tick) : 0
    }
    const measure = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      const d = course(w, h)
      line.setAttribute('d', d)
      bed.current = { path: new Path2D(d), length: line.getTotalLength(), wide: width(w) }
      place()
    }
    measure()
    const size = new ResizeObserver(measure)
    size.observe(el)
    const look = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting
      if (seen && !still && !ask && tiles.length) {
        last = performance.now()
        ask = requestAnimationFrame(tick)
      }
    })
    look.observe(el)
    return () => {
      cancelAnimationFrame(ask)
      size.disconnect()
      look.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className={'hf-ribbon ' + className} ref={root}>
      <Flow
        tone={tone}
        seed={seed}
        zoom={zoom}
        pose={() => drawn.current}
        shape={(ctx, w, _h, cloth) => {
          const b = bed.current
          if (!b) return
          cloth()
          const k = w / ctx.canvas.clientWidth
          ctx.globalCompositeOperation = 'destination-in'
          ctx.scale(k, k)
          ctx.lineWidth = b.wide
          ctx.lineCap = 'round'
          ctx.setLineDash([b.length * drawn.current, b.length * 2])
          ctx.stroke(b.path)
          ctx.setLineDash([])
          ctx.globalCompositeOperation = 'source-over'
        }}
      >
        {carry > 0 && (
          <ul>
            {Array.from({ length: carry }, (_, i) => agents[i % agents.length]).map(([name, file], i) => (
              <li key={i} aria-hidden={i >= agents.length || undefined}>
                <AgentLogo file={file} name={i < agents.length ? name : ''} />
              </li>
            ))}
          </ul>
        )}
      </Flow>
    </div>
  )
}
