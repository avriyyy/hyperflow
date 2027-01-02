import { useRef } from 'react'
import { Flow } from '../../src/flow/flow'
import { Get, type Here } from './get'
import { gsap, ScrollTrigger, useBrowserLayout, useScene } from './motion'
import { Studio } from './studio-window'

const soft = (v: number) => v * v * (3 - 2 * v)
// The ribbon comes in from the right, passes behind the canvas and leaves
// below the text.
const course = (w: number, h: number) => {
  const p = (x: number, y: number) => (x * w).toFixed(1) + ' ' + (y * h).toFixed(1)
  return w < 860
    ? `M${p(1.3, 0.5)}C${p(0.7, 0.5)} ${p(-0.16, 0.5)} ${p(0.06, 0.66)}C${p(0.24, 0.76)} ${p(1.02, 0.6)} ${p(0.94, 0.82)}C${p(0.88, 0.98)} ${p(0.3, 0.9)} ${p(-0.3, 0.98)}`
    : `M${p(1.12, 0.1)}C${p(0.86, -0.02)} ${p(0.5, 0.02)} ${p(0.56, 0.26)}C${p(0.62, 0.5)} ${p(1, 0.34)} ${p(0.97, 0.66)}C${p(0.94, 0.98)} ${p(0.5, 0.86)} ${p(0.34, 0.9)}C${p(0.2, 0.935)} ${p(0.1, 0.99)} ${p(-0.12, 0.93)}`
}

// The app is there from the start. Scrolling brings it forward, while the
// ribbon behind it widens until it is all around.
export function Hero(here: Here) {
  const section = useRef<HTMLElement>(null)
  const progress = useRef(0)
  const path = useRef<{ w: number; h: number; path: Path2D }>(null)
  useBrowserLayout(() => {
    const el = section.current!
    const text = el.querySelector<HTMLElement>('.hero-text')!
    const front = el.querySelector<HTMLElement>('.hero-window')!
    const film = front.querySelector<HTMLElement>('.studio-window')!
    // On narrow screens the copy wraps above the demo. Measure without the scroll transforms.
    const resize = new ResizeObserver(() => {
      const offset = text.offsetHeight + 30 - front.offsetTop - film.offsetTop
      front.style.setProperty('--below-copy', offset + 'px')
    })
    for (const part of [text, front, film]) resize.observe(part)
    return () => resize.disconnect()
  }, [])
  useScene(() => {
    const el = section.current!
    el.dataset.live = 'true'
    const front = el.querySelector<HTMLElement>('.hero-window')!
    const at = { p: 0 }
    gsap
      .timeline({
        defaults: { ease: 'none' },
        scrollTrigger: { trigger: el, start: 'top top', end: 'bottom bottom', scrub: 0.5 },
      })
      .to(
        at,
        {
          p: 1,
          duration: 0.7,
          onUpdate: () => {
            progress.current = at.p
            front.style.setProperty('--p', soft(at.p).toFixed(4))
          },
        },
        0,
      )
      .to(el.querySelector('.hero-text'), { yPercent: -14, autoAlpha: 0, duration: 0.24 }, 0.02)
      .to({}, { duration: 0.3 }, 0.7)
    ScrollTrigger.refresh()
    return () => {
      delete el.dataset.live
      front.style.removeProperty('--p')
      progress.current = 0
    }
  })
  return (
    <section className="hero" ref={section} id="top">
      <div className="hero-stage">
        <Flow
          className="hero-flow"
          seed={1}
          zoom={2}
          pose={() => progress.current}
          shape={(ctx, w, h, cloth) => {
            const k = w / ctx.canvas.clientWidth
            const [cw, ch] = [w / k, h / k]
            if (path.current?.w !== cw || path.current.h !== ch) path.current = { w: cw, h: ch, path: new Path2D(course(cw, ch)) }
            const p = soft(progress.current)
            const from = Math.min(190, Math.max(104, cw * 0.115))
            cloth()
            if (p > 0.985) return
            ctx.globalCompositeOperation = 'destination-in'
            ctx.scale(k, k)
            ctx.lineCap = 'round'
            ctx.lineWidth = from * Math.pow((Math.max(cw, ch) * 1.9) / from, p)
            ctx.stroke(path.current.path)
            ctx.globalCompositeOperation = 'source-over'
          }}
        />
        <div className="hero-text wide">
          <h1>One workspace for you and your agent</h1>
          <p>Write documents, design slides, build sheets, draw diagrams, simulate circuits and create motion graphics. Your files stay on your computer.</p>
          <div>
            <Get {...here} />
            {here.release && (
              <small className="beta-note">
                You may encounter bugs. <a href="/support">Report an issue</a>
              </small>
            )}
          </div>
        </div>
        <div className="hero-window">
          <Studio />
        </div>
      </div>
    </section>
  )
}
