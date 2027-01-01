import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { finished } from '../../studio/model'
import type { WorkFile } from '../file'
import { typing } from '../parts'
import './crew.css'
import { Flowy, type Mood } from './flowy'
import { farewell, moodOf, patience, says, settled, thinking, untilMood } from './mood'
import { Pointer } from './pointer'
import { setDoing, setOpen } from './there'
import { clamp, glide, handOf, meets, touch, type Act, type Box, type Point } from './hand'

// Agents save in quick bursts and then think. What they did is shown one thing after the other,
// so a person sees where it happens. Nothing waits for this: the file is complete all along.
type Step = { act: Act; at: number; span: number; label: string; done?: boolean; moved?: boolean; arrived?: boolean }
type One = {
  id: string
  name: string
  color: string
  label: string
  steps: Step[]
  free: number
  seen: number
  // The words of the newest step stay long enough to be read.
  until: number
  body?: { x: number; y: number; vx: number; vy: number }
  gone?: boolean
  // The height of the line it writes in.
  line?: number
}
type Seen = { id: string; name: string; color: string; mood: Mood; word?: string; leaves: boolean; rests?: boolean }
type Chip = { name: string; color: string; label: string; mood: Mood; follow: boolean }

const lead = 240,
  glow = 620,
  reading = 1500,
  // How long one save may take to be shown, alone and when we go along through several slides.
  budget = 3600,
  journey = 7500,
  // Never further behind than this.
  behind = 4800,
  most = 70,
  // Someone who did nothing for this long is probably watching.
  watching = 9000
const moodNow = ({ act, at, span }: Step, now: number): Mood => (typeof act.mood === 'function' ? act.mood((act.even ? Number : glide)(clamp((now - at) / span))) : (act.mood ?? 'move'))
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function Crew({ file, openPart }: { file: WorkFile; openPart(id: string): void }) {
  const root = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const [faces, setFaces] = useState<Seen[]>([]),
    [chip, setChip] = useState<Chip>()
  const move = useRef(openPart)
  move.current = openPart
  const go = useRef<() => void>(undefined)
  useEffect(() => {
    const crew = new Map<string, One>(),
      host = root.current!.parentElement!,
      ctx = canvas.current!.getContext('2d')!,
      still = calm()
    let raf = 0,
      sleep = 0,
      last = performance.now(),
      acted = -watching,
      follow = false,
      scrolled = 0,
      waited = 0,
      dirty = false,
      told = '',
      toldChip = ''

    const request = () => {
      clearTimeout(sleep)
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(tick)
    }
    // After React and the editors have put the change on the page, and before it is painted.
    const soon = () => queueMicrotask(request)
    function finish(one: One) {
      for (const s of one.steps)
        if (!s.done) {
          s.done = true
          s.act.show?.(1, 1, { ctx, color: one.color, now: 0 })
        }
      one.steps = []
      one.free = 0
      dirty = true
    }
    function plan(now: number) {
      const hand = handOf(file)
      if (!hand) return
      const news = file.news.splice(0)
      for (const n of news) {
        const { deed } = n
        if (Date.now() - deed.at > 9000) continue
        let one = crew.get(deed.agent)
        if (!one) crew.set(deed.agent, (one = { id: deed.agent, name: deed.name, color: deed.color, label: '', steps: [], free: 0, seen: now, until: 0 }))
        Object.assign(one, { name: deed.name, color: deed.color, seen: now, gone: false })
        if (!follow && performance.now() - acted > watching && !typing({ target: document.activeElement })) follow = true
        const said = n.changes.flatMap(({ is }) => {
          if ((is?.type !== 'comment' && is?.type !== 'suggestion') || typeof is.on !== 'string') return []
          const on = is.on,
            spot = hand.spot(on)
          return spot ? [touch(on, () => hand.spot(on)?.box(), spot.part)] : []
        })
        let acts = [...hand.acts(n), ...said]
        const room = hand.room()
        // Without going along, only what is on the screen is shown.
        if (!follow || still)
          acts = acts.filter((a) => {
            const b = !a.guide && (!a.part || a.part === hand.part) && a.box()
            return b && (!room || meets(b, room))
          })
        // A few stops tell enough about a change that touches very much.
        if (acts.length > most) {
          const all = acts
          acts = Array.from({ length: most }, (_, i) => all[Math.round((i * (all.length - 1)) / (most - 1))])
        }
        const parts = new Set(acts.map((a) => a.part ?? '')).size
        const own = acts.reduce((s, a) => s + a.ms * (a.gap ?? 0.72), 0) || 1
        const start = Math.min(Math.max(now + (still ? 0 : lead), one.free), now + behind)
        const scale = Math.min(1, Math.max(700, (parts > 1 ? journey : budget) - (start - now) / 2) / own)
        let at = start
        for (const act of acts) {
          const span = Math.max(90, act.ms * Math.max(scale, 0.12))
          one.steps.push({ act, at: still ? now : at, span: still ? 1 : span, label: deed.label })
          at += act.ms * scale * (act.gap ?? 0.72)
        }
        one.free = acts.length ? at : Math.max(now, one.free)
        if (!acts.length) one.label = deed.label
        one.until = one.free + reading
      }
    }
    function size() {
      const w = host.clientWidth,
        h = host.clientHeight,
        d = Math.min(2, devicePixelRatio || 1),
        c = canvas.current!
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
        c.width = Math.round(w * d)
        c.height = Math.round(h * d)
      }
      return d
    }
    function tick(time: number) {
      raf = 0
      const hand = handOf(file)
      if (!hand) return void (file.news.length && !document.hidden && (sleep = window.setTimeout(request, 120)))
      const now = performance.now(),
        dt = clamp((time - last) / 1000, 0, 0.05)
      last = time
      if (file.news.length) plan(now)
      const room = hand.room(),
        origin = host.getBoundingClientRect()
      const drawing = [...crew.values()].some((o) => o.steps.length)
      if (drawing || dirty) {
        const d = size()
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
        ctx.setTransform(d, 0, 0, d, -origin.left * d, -origin.top * d)
        dirty = drawing
      }
      let next = Infinity,
        lively = drawing
      const shown: Seen[] = []
      let head: Chip | undefined
      ctx.save()
      if (room) {
        ctx.beginPath()
        ctx.rect(room.x, room.y, room.w, room.h)
        ctx.clip()
      }
      for (const one of crew.values()) {
        const ink = { ctx, color: one.color, now }
        // The step the cursor is at: the last one that has begun, or is about to.
        let k = one.steps.length - 1
        while (k > 0 && one.steps[k].at - Math.min(160, one.steps[k].span * 0.4) > now) k--
        const step = one.steps[k]
        if (step && !step.done && step.act.part && step.act.part !== hand.part) {
          // On another slide. Whoever follows is taken there, and the show waits for it.
          if (follow && !step.moved) {
            step.moved = true
            waited = now
            move.current(step.act.part)
          }
          if (follow && now - waited < 900) for (const s of one.steps.slice(k)) s.at += dt * 1000
        }
        for (const s of one.steps) {
          if (s.done) continue
          const raw = clamp((now - s.at) / s.span),
            q = clamp((now - s.at - s.span) / glow)
          if (!s.act.part || s.act.part === hand.part) s.act.show?.(still ? 1 : s.act.even ? raw : glide(raw), q, ink)
          if (raw >= 1 && q >= 1) s.done = true
        }
        if (step && !step.done && now >= step.at - 160) one.label = step.label
        const over = one.steps.at(-1)
        const goal = step && (!step.act.part || step.act.part === hand.part) ? step.act.box() : undefined
        if (follow && step && goal && !step.done && time - scrolled > 480) {
          scrolled = time
          hand.follow?.(step.act)
        }
        if (step && goal) {
          const p = clamp((now - step.at) / step.span),
            to: Point & { h?: number } = { ...(step.act.pen?.(step.act.even ? p : glide(p), goal) ?? { x: goal.x + goal.w * glide(p), y: goal.y + goal.h * glide(p) }) }
          if (to.h) one.line = clamp(Math.round(to.h), 12, 72)
          if (room) {
            to.x = clamp(to.x, room.x + 4, room.x + room.w - 12)
            to.y = clamp(to.y, room.y + 4, room.y + room.h - 12)
          }
          to.x -= origin.left
          to.y -= origin.top
          const b = (one.body ??= { x: to.x - 80, y: to.y + 60, vx: 0, vy: 0 })
          // The caret stands behind the last letter in every moment. It does not fly from line to line.
          const types = now >= step.at && moodNow(step, now) === 'type',
            near = Math.hypot(b.x - to.x, b.y - to.y) < 3
          if (still || (types && (step.arrived ||= near))) Object.assign(b, to, { vx: 0, vy: 0 })
          else {
            // A critically damped spring. It keeps its speed when the goal changes.
            const w = types ? 90 : now >= step.at ? (step.act.hold ?? 34) : 24,
              decay = Math.exp(-w * dt)
            for (const [a, v] of [
              ['x', 'vx'],
              ['y', 'vy'],
            ] as const) {
              const off = b[a] - to[a],
                push = (b[v] + w * off) * dt
              b[a] = to[a] + (off + push) * decay
              b[v] = (b[v] - w * push) * decay
            }
          }
          if (Math.hypot(b.vx, b.vy) > 1) lively = true
        }
        const busy = !!over && now < over.at + over.span
        if (over?.done && one.steps.length > 1) one.steps = [over]
        else if (over?.done && !lively && now > over.at + over.span + 2500) one.steps = []
        const agent = file.agents.find((a) => a.id === one.id)
        if (agent?.mood === 'oops') {
          finish(one)
          crew.delete(one.id)
          continue
        }
        if (agent) one.seen = Math.max(one.seen, now - Math.max(0, Date.now() - agent.at))
        const ended = !!agent && (agent.mood === 'done' || finished(agent.action)),
          quiet = one.seen + (ended ? farewell - 300 : thinking),
          leave = one.seen + (ended ? farewell : patience)
        const reads = now < one.until,
          thinks = !busy && !reads && now < quiet,
          leaves = !busy && now > leave
        if (leaves && now > leave + 260) {
          finish(one)
          crew.delete(one.id)
          continue
        }
        // While something is shown it is that. Else it is what the agent said last, or it thinks.
        const at = step && busy && now > step.at - 160 ? step.act : undefined,
          said = agent && moodOf(agent, file.about.kind ?? 'doc'),
          mood: Mood = at ? moodNow(step, now) : ended ? 'done' : said && ['read', 'look', 'ask', 'oops', 'wait'].includes(said) ? said : 'think',
          word = at?.word
        next = Math.min(next, (agent && untilMood(agent)) ?? Infinity, busy ? 0 : (reads ? one.until : now < quiet ? quiet : now < leave ? leave : leave + 260) - now)
        if (one.body && (step || !busy)) shown.push({ id: one.id, name: one.name, color: one.color, mood, word, leaves, rests: !busy && reads && !!over && moodNow(over, now) === 'type' })
        if (busy || reads || thinks) head = { name: one.name, color: one.color, label: reads || busy ? one.label : says[mood], mood, follow }
        place(one, room, origin)
      }
      ctx.restore()
      const sign = room && (hand.sign?.() ?? { x: room.x + room.w / 2, y: room.y + room.h - 12 })
      if (sign) {
        root.current!.style.setProperty('--at-x', Math.round(sign.x - origin.left) + 'px')
        root.current!.style.setProperty('--at-y', Math.round(origin.bottom - sign.y) + 'px')
      }
      tell(shown, head)
      if (document.hidden) return
      if (lively && (drawing || next <= 0)) raf = requestAnimationFrame(tick)
      else if (next < Infinity) sleep = window.setTimeout(request, Math.max(30, next + 10))
    }
    function place(one: One, room: Box | undefined, origin: DOMRect) {
      const el = root.current?.querySelector<HTMLElement>(`[data-agent="${CSS.escape(one.id)}"]`)
      if (!el || !one.body) return
      el.style.transform = `translate3d(${one.body.x.toFixed(1)}px,${one.body.y.toFixed(1)}px,0)`
      if (one.line) el.style.setProperty('--line', one.line + 'px')
      const name = el.lastElementChild as HTMLElement,
        right = room ? room.x + room.w - origin.left : host.clientWidth,
        bottom = room ? room.y + room.h - origin.top : host.clientHeight,
        w = name.offsetWidth
      const side = Math.round(clamp(right - one.body.x - 22 - w, -w - 22, 0)),
        up = Math.round(clamp(bottom - one.body.y - 44, -48, 0))
      name.style.transform = side || up ? `translate(${side}px,${up}px)` : ''
    }
    function tell(list: Seen[], c?: Chip) {
      const a = JSON.stringify(list),
        b = JSON.stringify(c)
      if (a !== told) {
        told = a
        setFaces(list)
        setDoing(file.id, list)
        // The new cursor gets its place before it is painted.
        queueMicrotask(request)
      }
      if (b !== toldChip) {
        toldChip = b
        setChip(c)
      }
    }
    go.current = () => {
      follow = true
      acted = -watching
      request()
    }
    // Who works themselves is not led around and sees everything at once.
    const act = (e: Event) => {
      if (!e.isTrusted || (e.target instanceof Element && e.target.closest('.crew-chip'))) return
      acted = performance.now()
      const was = follow
      follow = false
      if (e.type !== 'wheel') for (const one of crew.values()) if (one.steps.length) finish(one)
      if (was || e.type !== 'wheel') request()
    }
    const back = () => {
      if (!document.hidden) return request()
      for (const one of crew.values()) finish(one)
      file.news = []
    }
    const here = () => setOpen({ id: file.id, agents: file.agents })
    here()
    const off = [file.on('news', soon), file.on('agents', () => (here(), crew.size && request())), () => setOpen()]
    host.addEventListener('pointerdown', act, true)
    host.addEventListener('wheel', act, { capture: true, passive: true })
    window.addEventListener('keydown', act, true)
    document.addEventListener('visibilitychange', back)
    if (file.news.length) request()
    return () => {
      for (const one of crew.values()) finish(one)
      cancelAnimationFrame(raf)
      clearTimeout(sleep)
      off.forEach((f) => f())
      host.removeEventListener('pointerdown', act, true)
      host.removeEventListener('wheel', act, true)
      window.removeEventListener('keydown', act, true)
      document.removeEventListener('visibilitychange', back)
    }
  }, [file])
  return (
    <div className="crew" ref={root}>
      <canvas ref={canvas} aria-hidden />
      {faces.map((f) => (
        <div key={f.id} className="crew-one" data-agent={f.id} data-mood={f.mood} data-leaves={f.leaves} style={{ color: f.color, '--crew': f.color } as CSSProperties} aria-hidden>
          <Pointer mood={f.mood} word={f.word} rests={f.rests} />
        </div>
      ))}
      {chip && (
        <div className="crew-chip" role="status">
          <i>
            <Flowy mood={chip.mood} size={22} ink={chip.color} />
          </i>
          <span>{chip.label}</span>
          {!chip.follow && !settled(chip.mood) && (
            <button type="button" onClick={() => go.current?.()}>
              Follow
            </button>
          )}
        </div>
      )}
    </div>
  )
}
