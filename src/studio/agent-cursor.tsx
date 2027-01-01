import { useCameraPosition, type CameraStream } from "./camera";
import { cornerCSS, textPaint } from './paint'
import { typed, type Typing } from '../work/crew/hand'
import type { Mood } from '../work/crew/flowy'
import { farewell, moodOf, patience, thinking } from '../work/crew/mood'
import { arrow, Pointer } from '../work/crew/pointer'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { finished, type AgentSignal, type Board, type Placement } from './model'

export const profileColor = '#c2266f'
const cursor = (path: string, x: number, y: number, fallback: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='-1 -1 18 18'><path d='${path}' fill='black' stroke='white' stroke-width='1.3' stroke-linejoin='round'/></svg>`,
  ).replace(/'/g, '%27')}") ${x} ${y}, ${fallback}`
// Your own cursor stays black. Colours belong to the others in the file.
export const profileStyle = {
  '--profile-color': profileColor,
  '--pointing-cursor': cursor(arrow, 2, 2, 'default'),
  '--commenting-cursor': cursor(
    'M1 15V8A7 7 0 1 1 8 15Z',
    2,
    16,
    'crosshair',
  ),
} as React.CSSProperties

type Step = AgentSignal['targets'][number] & {
  start: number
  // How long drawing this layer takes.
  span: number
  // Slow steps are drawn from corner to corner, fast ones cascade.
  slow: boolean
  // Letters come one by one, and the caret stands behind the last of them.
  types?: Typing
  // What was left until the start when its outline was first rendered.
  wait?: number
}
type Act = { event: number; steps: Step[]; free: number }
type Reveal = { kind: string; until: number; style: React.CSSProperties }
// Agents save in quick bursts and then think. Every change joins the end of
// what is still being shown, so a new one never cuts off the one before it.
export type Stage = {
  page: string
  acts: Map<string, Act>
  reveals: Map<string, Reveal>
  // Layers that have been on screen.
  known: Map<string, Placement>
  items?: Placement[]
  // Layers that were already there and moved or changed at this time.
  glide: Set<string>
  beat: number
}
export const newStage = (): Stage => ({
  page: '',
  acts: new Map(),
  reveals: new Map(),
  known: new Map(),
  glide: new Set(),
  beat: 0,
})
const lead = 260,
  slowest = 460,
  quickest = 38,
  budget = 3000,
  longest = 5200
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Plans when each layer appears. Only the look waits. The saved layout and
// hit boxes stay intact.
export function rehearse(stage: Stage, agents: AgentSignal[], board: Board) {
  const now = Date.now()
  if (stage.page !== board.id) {
    stage.page = board.id
    stage.acts.clear()
    stage.reveals.clear()
  }
  for (const [id, r] of stage.reveals)
    if (r.until < now) stage.reveals.delete(id)
  for (const agent of agents) {
    let act = stage.acts.get(agent.id)
    if (act?.event === agent.at || agent.page !== board.id) continue
    if (!act) stage.acts.set(agent.id, (act = { event: 0, steps: [], free: 0 }))
    act.event = agent.at
    if (!agent.targets.length || now - agent.at > 4600) continue
    const created = agent.targets.filter(
      (t) => t.created && !stage.reveals.has(t.id),
    )
    const changed = agent.targets.filter((t) => !t.created)
    // Only layers that change get a transition. One on every layer would cost
    // frames on a large page.
    const glide = new Set(changed.map((t) => t.id))
    for (const i of board.items) {
      const old = stage.known.get(i.id)
      if (
        old &&
        (old.x !== i.x || old.y !== i.y || old.w !== i.w || old.h !== i.h)
      )
        glide.add(i.id)
    }
    if (glide.size) {
      stage.beat = agent.at
      stage.glide = glide
    }
    // A few stops tell enough about a change that touches many layers.
    const stops = Math.min(changed.length, 5)
    const targets = [
      ...created,
      ...Array.from(
        { length: stops },
        (_, k) =>
          changed[Math.round((k * (changed.length - 1)) / Math.max(1, stops - 1))],
      ),
    ]
    const first = Math.min(Math.max(now + lead, act.free), now + longest)
    const pace = Math.min(
      slowest,
      Math.max(
        quickest,
        Math.max(600, budget - (first - now)) / Math.max(1, targets.length),
      ),
    )
    const slow = pace > 200
    const span = slow ? pace * 0.62 : 340
    const starts = new Map<string, { at: number; span: number; types?: Typing }>()
    // Typing takes the time it needs, as long as there is not too much of it.
    const words = targets.map((t) => (slow && t.created && letters ? textOf(board, t.id) : undefined)?.slice(0, 600)),
      typings = words.map((v) => (v ? typed(v, 1600) : undefined)),
      extra = typings.reduce((s, v) => s + (v ? Math.max(0, v.ms + 140 - pace) : 0), 0),
      share = Math.min(1, 2600 / (extra || 1))
    let at = first
    act.steps = act.steps.filter((s) => s.start + s.span > now - 1500)
    targets.forEach((t, k) => {
      const types = typings[k],
        more = types ? Math.max(0, types.ms + 140 - pace) * share : 0,
        step = { at, span: span + (types ? Math.min(types.ms, pace + more - 140) - span : 0), types }
      act.steps.push({ ...t, start: at, span: step.span, slow, types })
      if (t.created) starts.set(t.id, step)
      at += pace + more
    })
    // Wrappers that Hyperflow added around new layers appear with their content.
    const fresh = board.items.filter(
      (i) => !stage.known.has(i.id) && !stage.reveals.has(i.id),
    )
    for (let turn = 0; turn < 8; turn++) {
      const before = starts.size
      for (const i of fresh) {
        const at = i.parentFrame && !starts.has(i.parentFrame) && starts.get(i.id)
        if (at && fresh.some((f) => f.id === i.parentFrame))
          starts.set(i.parentFrame!, at)
      }
      if (starts.size === before) break
    }
    for (const i of board.items) {
      const step = starts.get(i.id)
      if (!step) continue
      const { at: start, span } = step
      stage.reveals.set(i.id, {
        kind: !slow ? 'pop' : step.types ? 'type' : i.graphic?.type === 'Text' ? 'text' : i.graphic ? 'draw' : 'pop',
        until: start + span + 1200,
        style: {
          animationDelay: Math.round(start - now) + 'ms',
          animationDuration: Math.round(span) + 'ms',
        },
      })
    }
    act.free = at + (slow ? pace * 0.2 : 0)
  }
  if (stage.items !== board.items) {
    stage.items = board.items
    stage.known = new Map(board.items.map((i) => [i.id, i]))
  }
  return stage
}

// Letters that are not typed yet are transparent. The browser knows where each of them is, also
// when the lines break. Text filled with a gradient is wiped open instead.
const letters = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined'
const textOf = (board: Board, id: string) => {
  const g = board.items.find((i) => i.id === id)?.graphic
  return g?.type === 'Text' && !textPaint(g) && !g.spans?.some((s) => s.fill?.includes('gradient')) ? g.content : undefined
}
const hidden = new Map<string, Range>()
function hide(id: string, range?: Range) {
  const old = hidden.get(id)
  if (!old && !range) return
  let all = CSS.highlights.get('untyped')
  if (!all) CSS.highlights.set('untyped', (all = new Highlight()))
  if (old && old !== range) all.delete(old)
  if (range) {
    hidden.set(id, range)
    all.add(range)
  } else hidden.delete(id)
}
// Shows the first letters of a layer and says where the next one goes, in pixels of the window.
function type(world: Element | null | undefined, id: string, n: number) {
  const el = world?.querySelector('[data-placement="' + CSS.escape(id) + '"] > .native-copy')
  if (!el) return
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let left = n,
    node = walk.nextNode() as Text | null,
    last: [Text, number] | undefined
  while (node && left >= node.length) {
    left -= node.length
    if (node.length) last = [node, node.length]
    node = walk.nextNode() as Text | null
  }
  if (!node) hide(id)
  else {
    if (left) last = [node, left]
    const range = hidden.get(id) ?? document.createRange()
    range.setStart(node, left)
    range.setEndAfter(el.lastChild!)
    hide(id, range)
  }
  const spot = document.createRange()
  if (last) {
    spot.setStart(last[0], last[1] - 1)
    spot.setEnd(last[0], last[1])
  } else if (node) spot.setEnd(node, 1)
  const boxes = spot.getClientRects(),
    r = boxes[boxes.length - 1]
  return r && { x: last ? r.right : r.left, y: r.top + r.height / 2, h: r.height }
}

const lineOf = (board: Board, id?: string) => {
  const i = id && board.items.find((i) => i.id === id)
  return i && i.graphic?.type === 'Text' ? Math.min(i.h, (i.graphic.size) * 1.25) : 22
}
const ease = (n: number) => {
  const t = Math.max(0, Math.min(1, n))
  return t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2
}

export function AgentCursor({
  stream,
  track,
  agent,
  board,
  stage,
}: {
  stream: CameraStream
  track?: (x: number, y: number) => void
  agent: AgentSignal
  board: Board
  stage: Stage
}) {
  const [view, show] = useState({ on: false, step: 0, idle: false, thinks: false })
  const overlay = useRef<HTMLDivElement>(null)
  const pointer = useRef<HTMLDivElement>(null)
  // Position and speed in canvas units, so panning never drags the cursor.
  const body = useRef<{ x: number; y: number; vx: number; vy: number }>(null)
  const camera = useCameraPosition(stream, board)
  const latest = useRef({ board, track, agent })
  latest.current = { board, track, agent }
  const samePage = agent.page === board.id
  const steps = (samePage && stage.acts.get(agent.id)?.steps) || []

  function place() {
    const at = body.current,
      el = pointer.current
    if (!at || !el) return
    let { x, y, zoom } = stream.snapshot() ?? latest.current.board
    // The camera glides while following, and the cursor has to glide with it.
    const world =
      latest.current.track &&
      overlay.current?.parentElement?.querySelector<HTMLElement>('.world')
    if (world) {
      const m = new DOMMatrix(getComputedStyle(world).transform)
      x = m.e
      y = m.f
      zoom = m.a
    }
    const px = x + at.x * zoom,
      py = y + at.y * zoom,
      { w, h, tag } = room.current
    el.style.transform = `translate3d(${px.toFixed(2)}px,${py.toFixed(2)}px,0)`
    // The name stays inside the canvas.
    const side = Math.round(Math.max(-tag - 24, Math.min(0, w - px - 24 - tag))),
      up = Math.round(Math.max(-50, Math.min(0, h - py - 48)))
    const shift = `translate(${side}px,${up}px)`,
      name = el.lastElementChild as HTMLElement
    if (name.style.transform !== shift) name.style.transform = shift
  }
  // From the window to the canvas, with the camera as it is at this moment.
  function toCanvas(p: { x: number; y: number }) {
    const el = overlay.current!,
      from = el.getBoundingClientRect(),
      world = el.parentElement?.querySelector<HTMLElement>('.world'),
      m = world && new DOMMatrix(getComputedStyle(world).transform)
    return m ? { x: (p.x - from.left - m.e) / m.a, y: (p.y - from.top - m.f) / m.a } : p
  }
  const room = useRef({ w: 0, h: 0, tag: 0 })
  useLayoutEffect(() => {
    room.current = {
      w: overlay.current?.clientWidth ?? 0,
      h: overlay.current?.clientHeight ?? 0,
      tag: (pointer.current?.lastElementChild as HTMLElement)?.offsetWidth ?? 0,
    }
    place()
  })
  useEffect(() => {
    if (!samePage) {
      body.current = null
      show({ on: false, step: 0, idle: false, thinks: false })
      return
    }
    let frame = 0,
      timer: ReturnType<typeof setTimeout> | undefined,
      last = performance.now(),
      followed = 0,
      told = '',
      arrived = ''
    const still = calm()
    function tell(on: boolean, step: number, idle: boolean, thinks = false) {
      const key = [on, step, idle, thinks].join(':')
      if (key === told) return
      told = key
      show({ on, step, idle, thinks })
    }
    function run(time: number) {
      const act = stage.acts.get(agent.id),
        now = Date.now(),
        dt = Math.min(0.05, Math.max(0, (time - last) / 1000))
      last = time
      if (!act?.steps.length) return
      const list = act.steps
      let k = list.length - 1
      while (k > 0 && list[k].start - (list[k].slow ? 170 : 60) > now) k--
      const s = list[k],
        layer = latest.current.board.items.find((i) => i.id === s.id),
        text = layer?.graphic?.type === 'Text'
      // Reduced motion shows the end at once.
      const end = list.at(-1)!
      const over = end.start + end.span
      const p = still ? 1 : ease((now - s.start) / s.span)
      const world = overlay.current?.parentElement?.querySelector<HTMLElement>('.world')
      // Steps it is past are complete, and the next ones wait without a letter.
      if (letters && !still)
        list.forEach((v, j) => {
          if (!v.types || v === s) return
          if (j < k) hide(v.id)
          else if (j < k + 3 && !hidden.has(v.id)) type(world, v.id, 0)
        })
      const caret = s.types && !still ? type(world, s.id, s.types.at((now - s.start) / s.span)) : undefined
      const goal = caret ? toCanvas(caret) : s.created
        ? { x: s.x + s.w * p, y: s.y + s.h * (text ? 0.62 : p) }
        : { x: s.x + s.w / 2, y: s.y + s.h / 2 }
      const at = (body.current ??= {
        x: goal.x - 90 / latest.current.board.zoom,
        y: goal.y + 60 / latest.current.board.zoom,
        vx: 0,
        vy: 0,
      })
      if (still || (caret && now >= s.start && (arrived === s.id || Math.hypot(at.x - goal.x, at.y - goal.y) * latest.current.board.zoom < 3))) {
        arrived = caret ? s.id : ''
        Object.assign(at, goal, { vx: 0, vy: 0 })
      }
      else {
        // A critically damped spring. It keeps its speed when the goal changes.
        const w = caret && now >= s.start ? 90 : s.slow && now >= s.start ? 34 : 19,
          decay = Math.exp(-w * dt)
        for (const [q, v] of [
          ['x', 'vx'],
          ['y', 'vy'],
        ] as const) {
          const off = at[q] - goal[q],
            push = (at[v] + w * off) * dt
          at[q] = goal[q] + (off + push) * decay
          at[v] = (at[v] - w * push) * decay
        }
      }
      place()
      const { track: camera, agent: a } = latest.current
      if (camera && time - followed > 340) {
        followed = time
        camera(s.x + s.w / 2, s.y + s.h / 2)
      }
      const rest = now > over + 800
      const done = finished(a.action)
      const leave = done ? over + farewell : Math.max(over, a.at) + patience
      const quiet = Math.max(over, a.at) + thinking
      const thinks = rest && !done && now < quiet
      if (now > leave) {
        tell(false, k, true)
        return
      }
      tell(true, now < s.start ? k - 0.5 : k, rest, thinks)
      const zoom = latest.current.board.zoom
      const moving =
        Math.hypot(at.vx, at.vy) * zoom > 1 ||
        Math.hypot(at.x - goal.x, at.y - goal.y) * zoom > 0.3
      if (!rest || moving) frame = requestAnimationFrame(run)
      else timer = setTimeout(run, (thinks ? quiet : leave) - now + 20, time)
    }
    frame = requestAnimationFrame(run)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [agent.at, agent.action, samePage, board.id, !!track])
  // Nothing stays hidden when it leaves in the middle of a word.
  useEffect(
    () => () => {
      if (letters) for (const v of stage.acts.get(agent.id)?.steps ?? []) hide(v.id)
    },
    [agent.id, board.id],
  )
  const [shown, keep] = useState(false)
  useEffect(() => {
    if (view.on) return keep(true)
    const t = setTimeout(() => {
      keep(false)
      body.current = null
    }, 240)
    return () => clearTimeout(t)
  }, [view.on])
  if (!samePage || !steps.length || (!view.on && !shown)) return null
  const index = Math.floor(view.step),
    now = Date.now()
  const pressed =
    view.on && !view.idle && view.step === index && !!steps[index]?.slow &&
    now < (steps[index]?.start ?? 0) + (steps[index]?.span ?? 0)
  // The step it is at, and between two steps what it said last.
  const step = steps[Math.max(0, Math.ceil(view.step))],
    said = moodOf(agent, 'design'),
    kind = board.items.find((i) => i.id === step?.id)?.graphic?.type
  const mood: Mood = !view.idle && step ? (step.id === 'cursor' ? 'look' : kind === 'Text' ? 'type' : !step.created ? 'paint' : 'draw') : finished(agent.action) ? 'done' : said === 'read' || said === 'look' || said === 'ask' || said === 'wait' ? said : 'think'
  const box = (s: Step) => ({
    left: camera.x + s.x * camera.zoom,
    top: camera.y + s.y * camera.zoom,
    width: s.w * camera.zoom,
    height: s.h * camera.zoom,
  })
  return (
    <div
      className="agent-overlay"
      aria-hidden
      ref={overlay}
      style={{ color: agent.color, '--crew': agent.color, '--line': Math.max(14, Math.min(72, lineOf(board, steps[Math.max(0, Math.ceil(view.step))]?.id) * camera.zoom)) + 'px' } as React.CSSProperties}
    >
      {steps.slice(0, index + 4).map((s, k) => {
        if (!s.w || view.idle || k < index - 12) return
        s.wait ??= Math.round(s.start - now)
        if (s.start + s.span + 700 < now) return
        const g = board.items.find((i) => i.id === s.id)?.graphic
        return (
          <div
            key={s.id + s.start}
            className="agent-outline"
            data-draw={!!s.created && s.slow}
            data-text={g?.type === 'Text'}
            style={
              {
                ...box(s),
                '--stroke': Math.round(s.span) + 'ms',
                '--wait': s.wait + 'ms',
                borderRadius:
                  g?.type === 'Ellipse' ? '50%' : cornerCSS(g || {}, camera.zoom),
              } as React.CSSProperties
            }
          />
        )
      })}
      <div
        ref={pointer}
        className="agent-pointer"
        data-name={agent.name}
        data-pressed={pressed}
        data-mood={mood}
        data-leaving={!view.on}
      >
        <Pointer mood={mood} />
      </div>
    </div>
  )
}
