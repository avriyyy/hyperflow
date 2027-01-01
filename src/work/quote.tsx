import { Quote } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { focusNow, inside, mention, useFocus } from './desk'
import { spotOf } from './mention'
import type { Spot } from './task'

// Mark a sentence, some cells or a table, and a small button offers to take it into the message to
// an agent. The agent then gets exactly this piece.
type Found = { spot: Spot; key: string; label: string; x: number; y: number }
// What can be seen of the file. On a phone the panel with the agents covers the lower part of it.
function area() {
  const room = document.querySelector('.w-main-area, .infinite')?.getBoundingClientRect(),
    panel = document.querySelector('.w-agents')?.getBoundingClientRect()
  if (!room || !panel || panel.left > room.left || panel.right < room.right) return room
  return new DOMRect(room.x, room.y, room.width, Math.max(0, panel.top - room.top))
}
// A panel that floats lies over the file.
const covered = ({ x, y }: { x: number; y: number }) => !!document.elementFromPoint(x + 14, y + 14)?.closest('.w-agents')

// Words that are marked in the file, wherever its editor lets people write.
function marked() {
  const el = document.activeElement
  if (el instanceof HTMLTextAreaElement) {
    if (!el.closest('.w-main-area, .infinite') || el.closest('.w-float, dialog, [popover]') || el.selectionStart === el.selectionEnd) return
    return { text: el.value.slice(el.selectionStart, el.selectionEnd), rects: [el.getBoundingClientRect()] }
  }
  const s = getSelection()
  if (!s?.rangeCount || s.isCollapsed) return
  const r = s.getRangeAt(0),
    at = r.commonAncestorContainer,
    host = at instanceof Element ? at : at.parentElement
  if (!host?.closest('.w-main-area, .infinite') || host.closest('.w-float, dialog, [popover], aside')) return
  const rects = [...r.getClientRects()].filter((b) => b.width > 1 && b.height > 1)
  return rects.length ? { text: s.toString(), rects } : undefined
}
const inRoom = (x: number, y: number, w: number, room: DOMRect) => ({ x: Math.max(room.left + 6, Math.min(room.right - w - 6, x)), y: Math.max(room.top + 6, Math.min(room.bottom - 34, y)) })
function look(open: boolean): Found | undefined {
  const focus = focusNow(),
    room = area()
  if (!focus || !room) return
  const words = marked(),
    quote = focus.quote ?? words?.text.trim().slice(0, 2000)
  if (words && quote) {
    const spot = spotOf({ ...focus, quote })!
    // Behind the last word, where nothing is covered. A full line has it below its end.
    const low = words.rects.reduce((a, b) => (b.bottom > a.bottom + 2 || (b.bottom > a.bottom - 2 && b.right > a.right) ? b : a))
    if (low.top > room.bottom || low.bottom < room.top) return
    const fits = low.right + 8 + 84 < room.right
    return { spot, key: quote, label: 'Quote', ...inRoom(fits ? low.right + 8 : low.right - 84, fits ? low.top + low.height / 2 - 14 : low.bottom + 6, 84, room) }
  }
  if (document.activeElement?.closest('.w-float input, .w-float textarea')) return
  const one = inside.picked?.(),
    spot = one && (one.always || open) && spotOf(focus)
  if (!spot) return
  const { x, y, w, h } = one.box
  if (y > room.bottom - 20 || y + h < room.top + 20 || x > room.right - 20 || x + w < room.left + 20) return
  const label = ('Quote ' + (spot.cell ?? one.word ?? '')).trim()
  return { spot, key: JSON.stringify(spot), label, ...inRoom(x + w + 8, y + h - 28, 38 + label.length * 7, room) }
}
// What Ctrl+Shift+J takes along.
export const quoted = () => look(true)?.spot ?? spotOf(focusNow())

export function QuoteHere({ open }: { open: boolean }) {
  const focus = useFocus()
  const [found, show] = useState<Found>()
  // Once it is in the message, the button stays away until something else is marked.
  const done = useRef(''),
    shown = useRef(open),
    again = useRef(() => {})
  shown.current = open
  // They stay for as long as the page does. When one comes or goes, WebKit works out every style of the page anew.
  useEffect(() => {
    let raf = 0,
      held = false
    const tell = () => {
      raf ||= requestAnimationFrame(() => {
        raf = 0
        const seen = held ? undefined : look(shown.current),
          next = seen && !covered(seen) ? seen : undefined
        if (next && next.key !== done.current) done.current = ''
        show((was) => (next && next.key === done.current ? undefined : was && next && JSON.stringify(was) === JSON.stringify(next) ? was : next))
      })
    }
    const down = (e: Event) => {
      if ((e.target as Element).closest?.('.w-quote')) return
      held = true
      if ((e.target as Element).closest?.('.w-main-area, .infinite')) done.current = ''
      tell()
    }
    const up = () => {
      held = false
      // The editor first says what was picked.
      setTimeout(tell, 60)
    }
    const list: [EventTarget, string, EventListener][] = [
      [document, 'selectionchange', tell],
      [window, 'pointerdown', down],
      [window, 'pointerup', up],
      [window, 'pointercancel', up],
      [window, 'scroll', tell],
      [window, 'wheel', tell],
      [window, 'keyup', tell],
      [window, 'resize', tell],
    ]
    for (const [on, name, f] of list) on.addEventListener(name, f, { capture: true, passive: true })
    again.current = tell
    return () => {
      cancelAnimationFrame(raf)
      for (const [on, name, f] of list) on.removeEventListener(name, f, true)
    }
  }, [])
  useEffect(() => again.current(), [open, focus])
  if (!found) return null
  return (
    <button
      type="button"
      className="w-quote"
      style={{ left: found.x, top: found.y }}
      title="Quote to agent · Ctrl Shift J"
      onPointerDown={(e) => e.preventDefault()}
      onClick={() => {
        done.current = found.key
        show(undefined)
        mention(found.spot)
      }}
    >
      <Quote />
      {found.label}
    </button>
  )
}
