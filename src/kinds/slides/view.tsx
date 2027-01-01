import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { EyeOff, X, ChevronLeft, ChevronRight, Monitor } from 'lucide-react'
import { useItem, type WorkFile } from '../../work/file'
import { tools, useFonts } from '../../work/draw'
import { Button, toast } from '../../work/parts'
import { type Deck, type Page, place } from './layout'
import { render } from './draw'
import { duration, steps, timeline } from './animation'
import { play } from './play'

export const drawingTools = (file: WorkFile) => tools((id) => file.picture(id))
export const layers = (d: Deck, s: Page, f: WorkFile) => place(d, s, f.in(s.id), (id) => f.in(id))
// Only listen to descendants of this page, including nested groups.
export function useScene(f: WorkFile, id: string) {
  const [rev, refresh] = useState(0)
  useLayoutEffect(() => {
    const clear: (() => void)[] = [],
      notify = () => refresh((n) => n + 1)
    function listen(id: string) {
      clear.push(f.on('in:' + id, notify))
      for (const b of f.in(id)) {
        clear.push(f.on(b.id, notify))
        if (b.type === 'group') listen(b.id)
      }
    }
    listen(id)
    return () => clear.forEach((fn) => fn())
  }, [f, id, rev])
  return rev
}
type View = { f: WorkFile; d: Deck; id: string; index: number }
const Thumbnail = memo(function Thumbnail({ f, d, id, index }: View) {
  const ref = useRef<HTMLSpanElement>(null)
  const page = useItem<Page>(f, id)
  const version = useScene(f, id),
    fonts = useFonts()
  useEffect(() => {
    if (!page) return
    function paint() {
      if (ref.current && page) ref.current.innerHTML = render(d, page, layers(d, page, f), index, drawingTools(f), 'thumb').svg
    }
    if (typeof requestIdleCallback === 'function') {
      const task = requestIdleCallback(paint, { timeout: 300 })
      return () => cancelIdleCallback(task)
    }
    const timer = setTimeout(paint, 40)
    return () => clearTimeout(timer)
  }, [page, d, f, index, version, fonts])
  return <span className="slides-preview" ref={ref} />
})
export function Thumb({ f, d, id, index }: View) {
  const ref = useRef<HTMLSpanElement>(null)
  const page = useItem<Page>(f, id)
  const [visible, show] = useState(false)
  useEffect(() => {
    const watch = new IntersectionObserver(([a]) => show(a.isIntersecting))
    watch.observe(ref.current!)
    return () => watch.disconnect()
  }, [])
  return (
    <>
      <small>
        {index + 1}
        {page?.hidden && <EyeOff />}
      </small>
      <span className="slides-thumb" ref={ref} style={{ aspectRatio: d.w + '/' + d.h, opacity: page?.hidden ? 0.48 : 1 }}>
        {visible && <Thumbnail f={f} d={d} id={id} index={index} />}
      </span>
    </>
  )
}
function Frame({ f, d, id, index, next = false, schedule, step = 0, moving = false }: View & {
  next?: boolean; schedule?: ReturnType<typeof timeline>; step?: number; moving?: boolean
}) {
  const page = useItem<Page>(f, id)
  const rev = useScene(f, id),
    fonts = useFonts(),
    ref = useRef<HTMLDivElement>(null)
  const html = useMemo(() => page ? {
    __html: render(d, page, layers(d, page, f), index, drawingTools(f), next ? 'next' : 'show').svg,
  } : undefined, [d, page, f, next, rev, index, fonts])
  useLayoutEffect(() => {
    if (!schedule || !ref.current) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const root = ref.current
    let clear = play(root, schedule, step, moving && !reduced.matches)
    const change = () => {
      clear()
      clear = play(root, schedule, step, false)
    }
    reduced.addEventListener('change', change)
    return () => {
      reduced.removeEventListener('change', change)
      clear()
    }
  }, [html, schedule, step, moving])
  if (!page) return null
  return (
    <div
      ref={ref}
      className="slides-frame"
      style={{ aspectRatio: d.w + '/' + d.h }}
      data-transition={next ? 'none' : page.transition}
      dangerouslySetInnerHTML={html}
    />
  )
}
function Timer() {
  const [start] = useState(Date.now),
    [seconds, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => clearInterval(t)
  }, [start])
  return (
    <time>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </time>
  )
}
export function Present({
  f,
  d,
  ids,
  start,
  close,
  popup,
  preview = false,
}: {
  f: WorkFile
  d: Deck
  ids: string[]
  start: string
  close: () => void
  popup: Window | null
  preview?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [view, go] = useState({ index: Math.max(0, ids.indexOf(start)), step: 0, moving: true }),
    [black, blank] = useState(false)
  const { index, moving } = view,
    id = ids[index],
    page = useItem<Page>(f, id),
    changes = useScene(f, id)
  const schedule = useMemo(() => timeline(steps(page ? layers(d, page, f) : [])), [d, page, f, changes])
  const step = Math.min(view.step, schedule.length - 1)
  const next = () => {
    if (step < schedule.length - 1) go({ index, step: step + 1, moving: true })
    else if (index < ids.length - 1) go({ index: index + 1, step: 0, moving: true })
    else close()
  }
  const back = () => {
    if (step > 0) go({ index, step: step - 1, moving: false })
    else if (index > 0) go({ index: index - 1, step: Infinity, moving: false })
  }
  useEffect(() => {
    if (!preview || black || step >= schedule.length - 1 || !moving) return
    const ms = Math.max(0, ...schedule[step].map((s) => s.at + duration(s.animation)))
    const timer = setTimeout(() => go({ index, step: step + 1, moving: true }), Math.min(600000, ms) + (step === 0 && !ms ? 300 : 550))
    return () => clearTimeout(timer)
  }, [preview, black, step, schedule, moving, index])
  useLayoutEffect(() => {
    const el = ref.current!
    el.focus()
    void el.requestFullscreen?.().catch(() => {})
    const exit = () => {
      if (!document.fullscreenElement) close()
    }
    document.addEventListener('fullscreenchange', exit)
    return () => {
      document.removeEventListener('fullscreenchange', exit)
      if (document.fullscreenElement === el) void document.exitFullscreen()
      popup?.close()
    }
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      else if (e.key.toLowerCase() === 'b' || e.key === '.') blank(!black)
      else if (['ArrowRight', 'ArrowDown', ' ', 'Enter', 'PageDown'].includes(e.key)) next()
      else if (['ArrowLeft', 'ArrowUp', 'Backspace', 'PageUp'].includes(e.key)) back()
      else if (e.key === 'Home') go({ index: 0, step: 0, moving: false })
      else if (e.key === 'End') go({ index: ids.length - 1, step: Infinity, moving: false })
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', key, true)
    popup?.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key, true)
      popup?.removeEventListener('keydown', key)
    }
  })
  return (
    <div className="slides-show" ref={ref} tabIndex={-1} aria-label="Presentation" onClick={() => (black ? blank(false) : next())}>
      {!black && (
        <>
          <Frame
            key={id}
            f={f}
            id={id}
            d={d}
            schedule={schedule}
            step={step}
            moving={moving}
            index={f
              .in()
              .filter((p) => p.type === 'slide')
              .findIndex((p) => p.id === id)}
          />
          <progress aria-label="Slide progress" value={index + (step + 1) / schedule.length} max={ids.length} />
        </>
      )}
      <div className="slides-controls" onClick={(e) => e.stopPropagation()}>
        <Button tip="Previous slide" onClick={back}>
          <ChevronLeft />
        </Button>
        <span>{index + 1} / {ids.length}{schedule.length > 1 && ' · Step ' + step + ' / ' + (schedule.length - 1)}</span>
        <Button tip="Next slide" onClick={next}>
          <ChevronRight />
        </Button>
        <Button tip="Black screen" keys="B" onClick={() => blank(!black)}>
          <Monitor />
        </Button>
        <Button tip="End presentation" onClick={close}>
          <X />
        </Button>
      </div>
      {popup &&
        !popup.closed &&
        createPortal(
          <main
            style={{
              font: '20px/1.5 system-ui',
              background: '#202127',
              color: 'white',
              minHeight: '100vh',
              padding: '32px',
              boxSizing: 'border-box',
            }}
          >
            <header style={{ display: 'flex', justifyContent: 'space-between' }}>
              <Timer />
              Slide {index + 1} of {ids.length}
              <div>
                <button onClick={back}>Previous</button> <button onClick={next}>Next</button> <button onClick={close}>End</button>
              </div>
            </header>
            <h3>{ids[index + 1] ? 'Next slide' : 'End of presentation'}</h3>
            {ids[index + 1] && (
              <div style={{ maxWidth: '50vw' }}>
                <Frame
                  f={f}
                  d={d}
                  index={f
                    .in()
                    .filter((p) => p.type === 'slide')
                    .findIndex((p) => p.id === ids[index + 1])}
                  id={ids[index + 1]}
                  next
                />
              </div>
            )}
            <h3>Speaker notes</h3>
            <div style={{ whiteSpace: 'pre-wrap' }}>{page?.notes}</div>
          </main>,
          popup.document.body,
        )}
    </div>
  )
}
export function speakerWindow() {
  const popup = window.open('', '_blank', 'popup,width=850,height=780')
  if (!popup) toast.show('Allow pop-ups to see speaker notes.')
  else {
    popup.document.title = 'Presenter view'
    popup.document.body.style.margin = '0'
  }
  return popup
}

// Keep an accurate scroll range while mounting only the slides near the viewport.
export function Filmstrip({ children, index, d, end }: { children: ReactNode[]; index: number; d: Deck; end?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const step = Math.round(Math.max(40, Math.min(150, (60 * d.w) / d.h))) + 10
  const [window, setWindow] = useState({ first: 0, last: 12 })
  useLayoutEffect(() => {
    const el = ref.current!
    function update(reveal = false) {
      let offset = el.scrollLeft
      if (reveal && index >= 0 && (index * step < offset || (index + 1) * step > offset + el.clientWidth)) {
        offset = Math.max(0, index * step - (el.clientWidth - step) / 2)
        requestAnimationFrame(() => (el.scrollLeft = offset))
      }
      const first = Math.max(0, Math.floor(offset / step) - 1),
        last = Math.min(children.length, Math.ceil((offset + el.clientWidth) / step) + 1)
      setWindow((old) => (old.first === first && old.last === last ? old : { first, last }))
    }
    const scroll = () => update()
    // A wheel turns the strip as well.
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      el.scrollLeft += e.deltaY
      e.preventDefault()
    }
    const resize = new ResizeObserver(() => update(true))
    resize.observe(el)
    el.addEventListener('scroll', scroll, { passive: true })
    el.addEventListener('wheel', wheel, { passive: false })
    update(true)
    return () => {
      resize.disconnect()
      el.removeEventListener('scroll', scroll)
      el.removeEventListener('wheel', wheel)
    }
  }, [step, index, children.length])
  const spacer = (count: number) => count > 0 && <div aria-hidden style={{ flex: 'none', width: step * count }} />
  return (
    <div className="slides-strip" ref={ref} style={{ '--slides-step': step + 'px' } as React.CSSProperties}>
      {spacer(window.first)}
      {children.slice(window.first, window.last)}
      {spacer(children.length - window.last)}
      {end}
    </div>
  )
}
