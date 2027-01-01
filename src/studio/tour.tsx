import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, message } from './client'
import type { Account, Tour as Page } from './model'

type Step = { at: string; title: string; text: string; touch?: string }
const guide: Record<Page, Step[]> = {
  files: [
    { at: '.w-kinds', title: 'Make something', text: 'Pick a kind and the file is there, or let an agent make one for you.' },
    { at: '.w-tree', title: 'Projects', text: 'Project files open as tabs. Files outside projects are in Drafts.', touch: 'Projects are in the menu. Their files open as tabs.' },
    { at: '.w-find', title: 'Search', text: 'Finds files, commands and words inside files.' },
    { at: '.w-me', title: 'Your account', text: 'Settings, connected agents, the docs and this tour.' },
  ],
  canvas: [
    {
      at: '.d-card[data-side=left]',
      title: 'Layers, components and tokens',
      text: 'Use the tabs on the left to find layers, reuse components and edit named colors and sizes.',
      touch: 'Open this for the layers, components and tokens of the file.',
    },
    {
      at: '.bottom-tools',
      title: 'Tools',
      text: 'Draw frames and shapes, write text or leave a comment. Point at a tool to see its key.',
      touch: 'Draw frames and shapes, write text or leave a comment.',
    },
    {
      at: '.d-card[data-side=right]',
      title: 'Properties',
      text: 'Select something and its size, color and layout show up here.',
    },
    { at: '.d-share', title: 'Share', text: 'Invite people to look at this file, or make a public link.' },
    { at: '.canvas-help', title: 'Help', text: 'Shortcuts, docs and this tour are behind the question mark.' },
  ],
}
// Only what is on the screen: a phone hides the panels.
function find(at: string) {
  const el = document.querySelector<HTMLElement>(at)
  const r = el?.getBoundingClientRect()
  if (!el || !r?.width || !r.height || !el.checkVisibility({ visibilityProperty: true })) return
  const middle = r.x + r.width / 2
  return middle > 0 && middle < innerWidth ? el : undefined
}

const again = 'show-me-around'
export const showAround = () => dispatchEvent(new Event(again))
// The account on screen may be older than this.
const seen = new Set<Page>()

// Points at the parts of a page, one after the other.
export function Tour({ a, page }: { a: Account; page: Page }) {
  const [steps, go] = useState<Step[]>([]),
    [n, move] = useState(0)
  useEffect(() => {
    const start = () => {
      move(0)
      go(guide[page].filter((s) => find(s.at)))
    }
    addEventListener(again, start)
    const fresh = a.tours.includes(page) && !seen.has(page)
    // Let the page arrive first.
    const timer = fresh ? window.setTimeout(start, 700) : 0
    return () => {
      removeEventListener(again, start)
      window.clearTimeout(timer)
    }
  }, [page])
  if (!steps[n]) return null
  return (
    <Card
      steps={steps}
      n={n}
      move={move}
      close={() => {
        go([])
        if (!a.tours.includes(page) || seen.has(page)) return
        seen.add(page)
        api('toured', { tour: page }).catch((e) => console.warn(message(e)))
      }}
    />
  )
}

type Box = { x: number; y: number; w: number; h: number }
const gap = 14,
  edge = 12
// Next to what it is about, on the first side with enough room.
function place(t: Box, w: number, h: number) {
  const inX = (x: number) => Math.max(edge, Math.min(x, innerWidth - w - edge))
  const inY = (y: number) => Math.max(edge, Math.min(y, innerHeight - h - edge))
  const below = t.y + t.h + gap,
    above = t.y - gap - h,
    right = t.x + t.w + gap,
    left = t.x - gap - w
  if (below + h + edge <= innerHeight) return { x: inX(t.x), y: below }
  if (above >= edge) return { x: inX(t.x + t.w / 2 - w / 2), y: above }
  if (right + w + edge <= innerWidth) return { x: right, y: inY(t.y + 64) }
  if (left >= edge) return { x: left, y: inY(t.y + 64) }
  return { x: inX((innerWidth - w) / 2), y: innerHeight - h - edge }
}

function Card({ steps, n, move, close }: { steps: Step[]; n: number; move: (n: number) => void; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null),
    card = useRef<HTMLDivElement>(null),
    next = useRef<HTMLButtonElement>(null)
  const [spot, put] = useState<Box & { cx: number; cy: number }>()
  const step = steps[n],
    last = n === steps.length - 1
  // Before anything is measured: a closed dialog has no size.
  useLayoutEffect(() => {
    const d = dialog.current!
    const back = document.activeElement as HTMLElement | null
    d.showModal()
    next.current?.focus()
    // It opens in its place, and only moves from there on.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => (d.dataset.placed = ''))))
    return () => {
      cancelAnimationFrame(frame)
      d.close()
      if (back?.isConnected) back.focus({ preventScroll: true })
    }
  }, [])
  useLayoutEffect(() => {
    find(step.at)?.scrollIntoView({ block: 'nearest' })
    const measure = () => {
      const r = find(step.at)?.getBoundingClientRect()
      if (!r) return
      // A little air around it, without leaving the screen.
      const x = Math.max(4, r.x - 6),
        y = Math.max(4, r.y - 6)
      const box = { x, y, w: Math.min(r.right + 6, innerWidth - 4) - x, h: Math.min(r.bottom + 6, innerHeight - 4) - y }
      const at = place(box, card.current!.offsetWidth, card.current!.offsetHeight)
      put({ ...box, cx: at.x, cy: at.y })
    }
    measure()
    addEventListener('resize', measure)
    addEventListener('scroll', measure, true)
    return () => {
      removeEventListener('resize', measure)
      removeEventListener('scroll', measure, true)
    }
  }, [step])
  return (
    <dialog
      ref={dialog}
      className="tour"
      aria-labelledby="tour-title"
      aria-describedby="tour-text"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // The canvas has keys of its own.
        e.stopPropagation()
        if (e.key === 'ArrowRight' && !last) move(n + 1)
        if (e.key === 'ArrowLeft' && n) move(n - 1)
      }}
    >
      <i className="tour-spot" style={spot && { translate: `${spot.x}px ${spot.y}px`, width: spot.w, height: spot.h }} />
      <div ref={card} className="tour-card" style={spot && { translate: `${spot.cx}px ${spot.cy}px` }}>
        <div aria-live="polite">
          <h2 id="tour-title">{step.title}</h2>
          <p id="tour-text">{(matchMedia('(pointer: coarse)').matches && step.touch) || step.text}</p>
        </div>
        <div className="tour-do">
          <small>
            {n + 1} of {steps.length}
          </small>
          {!last && (
            <button type="button" className="tour-skip" onClick={close}>
              Skip
            </button>
          )}
          {n > 0 && (
            <button type="button" className="f-button" onClick={() => move(n - 1)}>
              Back
            </button>
          )}
          <button ref={next} type="button" className="f-button primary" onClick={() => (last ? close() : move(n + 1))}>
            {last ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
