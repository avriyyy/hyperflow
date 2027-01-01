import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { maxZoom, minZoom, type Board, type Placement } from './model'
import { shadowsOf } from './paint'
import { zoomBy } from '../work/pinch'

export type Camera = Pick<Board, 'x' | 'y' | 'zoom'>
type ElementRef = RefObject<HTMLDivElement | null>

function windowAt({ x, y, zoom }: Camera, w: number, h: number, margin: number) {
  return {
    left: (-x - margin) / zoom, right: (w - x + margin) / zoom,
    top: (-y - margin) / zoom, bottom: (h - y + margin) / zoom,
    zoom,
  }
}
type Window = ReturnType<typeof windowAt>
// How far a layer paints outside its own box: turned corners, shadows, blur and
// words that do not fit. Never less than it is, sometimes a little more.
const reaches = new WeakMap<Placement, number>()
function reach(i: Placement) {
  const known = reaches.get(i)
  if (known !== undefined) return known
  const g = i.graphic
  let pad = g?.rotation || i.presentation?.angle ? Math.hypot(i.w, i.h) / 2 : 0
  if (!g) pad += 32
  else {
    pad += Math.max(g.effects?.Outline?.amount ?? 0, 3 * (g.effects?.Filters?.amount ?? 0),
      ...shadowsOf(g).map((s) => s.amount + (s.spread ?? 0) + Math.max(Math.abs(s.x ?? 0), Math.abs(s.y ?? 4))))
    if (g.content) {
      const size = Math.max(g.size, ...(g.spans ?? []).map((s) => s.size ?? 0))
      const lines = g.content.split('\n')
      const long = Math.max(...lines.map((l) => l.length)) * size
      const rows = lines.reduce((n, l) => n + 1 + (l.length * size) / Math.max(size, i.w), 0)
      pad += Math.max(0, i.w < size ? long : 0, Math.min(long, rows * size * (g.leading ?? 1.12)) - i.h)
    }
  }
  reaches.set(i, pad)
  return pad
}
export function inView(i: Placement, box: Window) {
  const pad = reach(i)
  return i.x - pad <= box.right && i.x + i.w + pad >= box.left &&
    i.y - pad <= box.bottom && i.y + i.h + pad >= box.top
}

function controller() {
  const listeners = new Set<() => void>()
  const labels = new Map<HTMLElement, number>()
  let pending: Camera | undefined
  return {
    labels,
    // What the labels on the canvas are drawn for.
    zoom: 1,
    snapshot: () => pending,
    publish(value?: Camera) {
      pending = value
      listeners.forEach((fn) => fn())
    },
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => { listeners.delete(fn) }
    },
  }
}
export type CameraStream = ReturnType<typeof controller>
export function useCameraPosition(stream: CameraStream, board: Board) {
  return useSyncExternalStore(stream.subscribe, stream.snapshot, stream.snapshot) ?? board
}

export function useCamera(
  board: Board, view: ElementRef, world: ElementRef,
  commit: (c: Camera) => void, remember: (c: Camera) => void,
  blocked: () => boolean, unfollow: () => void,
) {
  const [stream] = useState(controller)
  const overlays = useRef<HTMLDivElement>(null)
  const percent = useRef<HTMLButtonElement>(null)
  const [box, update] = useState(() => windowAt(board, innerWidth, innerHeight, 240))
  const current = useRef({ board, commit, remember, blocked, unfollow, box })
  const frame = useRef(0), timer = useRef(0)
  const target = useRef<Camera | undefined>(undefined)
  const size = useRef({ w: 0, h: 0 })
  const shown = useRef<Camera>(board)

  function refresh(c: Camera, settled = false) {
    const { w, h } = size.current
    const last = current.current.box
    const next = windowAt(c, w, h, 96)
    // Keep an overview on the compositor during a pinch. Restore detail at
    // rest or sooner if the user continues into a close-up.
    const moreDetail = last.zoom < .1 && c.zoom >= .25
    if (!settled && !moreDetail && next.left >= last.left && next.right <= last.right &&
        next.top >= last.top && next.bottom <= last.bottom) return
    const margin = current.current.board.items.length > 1000 && c.zoom < .1 ? 400 : 240
    const area = windowAt(c, w, h, settled ? margin : moreDetail ? 120 : 360)
    // The world glides to where an agent works, so what it leaves stays drawn.
    if (view.current?.dataset.following === 'true') {
      const from = windowAt(shown.current, w, h, 0)
      area.left = Math.min(area.left, from.left)
      area.top = Math.min(area.top, from.top)
      area.right = Math.max(area.right, from.right)
      area.bottom = Math.max(area.bottom, from.bottom)
    }
    shown.current = c
    current.current.box = area
    update(area)
  }
  const labelZoom = useRef(0)
  function paint(c: Camera) {
    const { x, y, zoom } = c
    stream.zoom = zoom
    const canvas = view.current!, layer = world.current!
    layer.style.transform = `translate(${x}px,${y}px) scale(${zoom})`
    canvas.style.backgroundPosition = `${x}px ${y}px`
    canvas.style.backgroundSize = Math.max(10, zoom * 24) + 'px ' + Math.max(10, zoom * 24) + 'px'
    const style = overlays.current!.style
    style.setProperty('--cx', x + 'px')
    style.setProperty('--cy', y + 'px')
    if (style.getPropertyValue('--zoom') !== String(zoom)) {
      style.setProperty('--zoom', String(zoom))
      percent.current!.textContent = Math.round(zoom * 100) + '%'
    }
    // Updating hundreds of label widths invalidates layout on every wheel tick.
    // Scale them with the world until the camera settles.
    if (target.current && current.current.board.items.length > 1000 && stream.labels.size >= 60) {
      labelZoom.current = 0
    } else if (labelZoom.current !== zoom) {
      labelZoom.current = zoom
      stream.labels.forEach((width, el) => {
        el.style.transform = 'scale(' + 1 / zoom + ')'
        el.style.width = Math.max(80, width * zoom) + 'px'
      })
    }
  }
  function move(c: Camera) {
    target.current = c
    if (frame.current) return
    // Only while it moves: at rest the browser has to draw sharp at any zoom.
    world.current!.style.willChange = 'transform'
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      const next = target.current!
      paint(next)
      stream.publish(next)
      refresh(next)
      current.current.remember(next)
    })
  }
  function finish(cancel = false) {
    clearTimeout(timer.current)
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const c = target.current
    if (!c) return
    target.current = undefined
    world.current!.style.willChange = ''
    const next = cancel ? current.current.board : c
    paint(next)
    stream.publish()
    current.current.remember(next)
    refresh(next, true)
    if (!cancel) current.current.commit(next)
  }
  useLayoutEffect(() => {
    current.current = { board, commit, remember, blocked, unfollow, box }
  })
  useLayoutEffect(() => {
    if (target.current) return
    paint(board)
    refresh(board, true)
  }, [board.x, board.y, board.zoom])
  useLayoutEffect(() => {
    const el = view.current!
    function resize() {
      size.current = { w: el.clientWidth, h: el.clientHeight }
      refresh(target.current ?? current.current.board, true)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    function wheel(e: WheelEvent) {
      e.preventDefault()
      if (current.current.blocked()) return
      if (!target.current) current.current.unfollow()
      let { x, y, zoom } = target.current ?? current.current.board
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect()
        const px = e.clientX - r.left, py = e.clientY - r.top
        const z = Math.min(maxZoom, Math.max(minZoom, zoom * zoomBy(e, .0015)))
        x = px - (px - x) * z / zoom
        y = py - (py - y) * z / zoom
        zoom = z
      } else {
        const step = e.deltaMode === 1 ? 16 : 1
        const horizontal = e.shiftKey && !e.deltaX
        x -= step * (horizontal ? e.deltaY : e.deltaX)
        y -= step * (horizontal ? 0 : e.deltaY)
      }
      move({ x, y, zoom })
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => finish(), 150)
    }
    // Hit testing and keyboard commands must see the last wheel delta.
    // Holding Ctrl to zoom repeats its own key.
    function settle(e: Event) {
      if (e instanceof KeyboardEvent && /^(Control|Meta|Shift|Alt)$/.test(e.key)) return
      if (target.current && !current.current.blocked()) flushSync(() => finish())
    }
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('pointerdown', settle, true)
    window.addEventListener('keydown', settle, true)
    return () => {
      clearTimeout(timer.current)
      cancelAnimationFrame(frame.current)
      observer.disconnect()
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('pointerdown', settle, true)
      window.removeEventListener('keydown', settle, true)
    }
  }, [])
  return { overlays, percent, stream, box, move, finish, target }
}
