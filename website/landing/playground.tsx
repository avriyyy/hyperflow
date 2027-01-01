import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Flow } from '../../src/flow/flow'
import { Flowy, type Mood } from '../../src/work/crew/flowy'
import { gsap } from './motion'
import { wordPath } from './word'

const wide = 535.6
// The outlines of the name, letter by letter. Letters with a hole have two.
const outlines = wordPath.split(/(?=M)/)
const holes = [1, 1, 2, 2, 1, 1, 1, 2, 1]
const letters = holes.map((n, i) => outlines.slice(holes.slice(0, i).reduce((a, b) => a + b, 0)).slice(0, n).join(''))
const ends = [65, 133, 199, 263, 311, 348, 376, 440, wide]

// Where Flowy can stand, in the measures of the drawing, and what it does there.
type Spot = { on: number; x: number; y: number; mood: Mood; stay: number; trick?: 'stuck' | 'wheel' }
const route: Spot[] = [
  { on: 0, x: 7.3, y: 5.2, mood: 'look', stay: 0.7 },
  // It fits between the two posts of the H,
  { on: 0, x: 31.3, y: 36.3, mood: 'hello', stay: 1.8 },
  // gets stuck in the y,
  { on: 1, x: 99.7, y: 44, mood: 'oops', stay: 1.5, trick: 'stuck' },
  { on: 2, x: 168, y: 22.4, mood: 'move', stay: 0.15 },
  { on: 3, x: 231, y: 22.4, mood: 'move', stay: 0.15 },
  { on: 4, x: 290, y: 23.6, mood: 'think', stay: 0.9 },
  { on: 5, x: 336, y: 0.4, mood: 'look', stay: 0.8 },
  { on: 6, x: 363.2, y: 3, mood: 'done', stay: 0.7 },
  // and runs in the o like in a wheel.
  { on: 7, x: 408.5, y: 67.6, mood: 'move', stay: 0.4, trick: 'wheel' },
  { on: 8, x: 468, y: 24, mood: 'hello', stay: 1.6 },
]
const touched = [0, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => route[i])
touched[0] = route[1]

export function Playground() {
  const box = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null),
    dips = useRef(letters.map(() => 0)),
    paths = useRef<Path2D[]>(null),
    call = useRef<(on: number) => void>(null)
  const [mood, feel] = useState<Mood>('hello')
  useEffect(() => {
    const el = body.current!,
      still = matchMedia('(prefers-reduced-motion: reduce)')
    const me = { ...route[1], turn: 0, sx: 1, sy: 1 }
    let k = 1,
      over = false,
      seen = false,
      wanted: Spot | undefined,
      wake = () => {}
    // It is squeezed at the feet and turns around its middle, 14 above them.
    const place = () => {
      const a = (me.turn / 180) * Math.PI
      gsap.set(el, { x: (me.x - 14 * Math.sin(a)) * k, y: (me.y + dips.current[me.on] - 14 + 14 * Math.cos(a)) * k, rotation: me.turn, scaleX: me.sx, scaleY: me.sy })
    }
    const size = new ResizeObserver(([e]) => {
      k = e.contentRect.width / wide
      place()
    })
    size.observe(box.current!)
    if (still.matches) return () => size.disconnect()
    const until = (t: gsap.core.Animation) => new Promise<void>((ok) => t.eventCallback('onComplete', ok))
    const rest = (s: number) =>
      new Promise<void>((ok) => {
        const t = gsap.delayedCall(s, ok)
        wake = () => (t.kill(), ok())
      })
    const push = (on: number, deep: number) => {
      const d = dips.current as unknown as gsap.TweenTarget
      gsap.killTweensOf(d, String(on))
      gsap
        .timeline({ onUpdate: place })
        .to(d, { [on]: deep, duration: 0.09, ease: 'power2.out' })
        .to(d, { [on]: 0, duration: 0.9, ease: 'elastic.out(1.1, 0.32)' })
    }
    async function hop(to: Spot) {
      const from = { x: me.x, y: me.y },
        far = Math.abs(to.x - from.x),
        high = 22 + far * 0.17 + Math.max(0, from.y - to.y) * 0.5
      await until(gsap.to(me, { sx: 1.16, sy: 0.8, turn: 0, duration: 0.13, ease: 'power2.out', onUpdate: place }))
      push(me.on, 3)
      const p = { at: 0 },
        flip = far > 46 ? 360 * Math.sign(to.x - from.x) : 0
      me.sx = 0.92
      me.sy = 1.12
      me.on = to.on
      await until(
        gsap.to(p, {
          at: 1,
          duration: 0.4 + far / 420,
          ease: 'none',
          onUpdate() {
            const v = p.at
            me.x = from.x + (to.x - from.x) * v
            me.y = from.y + (to.y - from.y) * v - 4 * high * v * (1 - v)
            me.turn = flip * v * v * (3 - 2 * v)
            place()
          },
        }),
      )
      me.turn = 0
      push(to.on, 5.5)
      gsap.timeline({ onUpdate: place }).to(me, { sx: 1.2, sy: 0.76, duration: 0.08 }).to(me, { sx: 1, sy: 1, duration: 0.6, ease: 'elastic.out(1, 0.4)' })
    }
    async function play() {
      let at = 1
      while (!over) {
        if (!seen) {
          await new Promise<void>((ok) => (wake = ok))
          continue
        }
        const go = wanted ?? route[(at = (at + 1) % route.length)]
        if (wanted) at = route.indexOf(wanted)
        wanted = undefined
        // Back to the start is a long way, so it leaves to the right and drops in from above.
        if (at === 0 && me.on === letters.length - 1) {
          feel('move')
          await hop({ ...go, on: 8, x: wide + 60, y: 120 })
          Object.assign(me, { x: 7.3, y: -150, on: 0 })
          await rest(0.5)
        }
        feel(go.trick === 'stuck' ? 'move' : go.mood)
        await hop(go)
        feel(go.mood)
        if (go.trick === 'stuck') await until(gsap.to(me, { turn: 11, duration: 0.09, repeat: 9, yoyo: true, delay: 0.35, onUpdate: place }))
        if (go.trick === 'wheel') {
          await until(gsap.to(me, { turn: 720, duration: 1.9, delay: 0.25, ease: 'power1.inOut', onUpdate: () => (place(), void (dips.current[7] = Math.sin(me.turn / 28) * 0.9)) }))
          me.turn = dips.current[7] = 0
          feel('done')
        }
        if (!wanted) await rest(go.stay)
      }
    }
    call.current = (on) => {
      const to = touched[on]
      if (me.on === on || wanted === to) return
      wanted = to
      wake()
    }
    const watch = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting
      if (seen) wake()
    })
    watch.observe(box.current!)
    void play()
    return () => {
      over = true
      call.current = null
      size.disconnect()
      watch.disconnect()
      gsap.killTweensOf([me, dips.current])
      wake()
    }
  }, [])
  const find = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * wide
    call.current?.(ends.findIndex((v) => x <= v))
  }
  return (
    <div className="playground" ref={box} onPointerMove={find} onPointerDown={find} aria-hidden>
      <Flow
        className="ending-word"
        seed={6}
        zoom={1.5}
        shape={(ctx, w, _h, cloth) => {
          paths.current ??= letters.map((d) => new Path2D(d))
          cloth()
          ctx.globalCompositeOperation = 'destination-in'
          ctx.scale(w / wide, w / wide)
          // One path, because each further one would cut away the letters before it.
          const all = new Path2D()
          paths.current.forEach((p, i) => all.addPath(p, new DOMMatrix().translate(0, dips.current[i])))
          ctx.fill(all)
          ctx.globalCompositeOperation = 'source-over'
        }}
      />
      <div className="playground-flowy" ref={body}>
        <Flowy mood={mood} />
      </div>
    </div>
  )
}
