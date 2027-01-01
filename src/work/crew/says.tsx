import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { settled } from './mood'
import { Word } from './pointer'
import type { Seen } from './there'

// Work is going on, so its tab may move.
export const busy = (a: Seen) => a.mood !== 'wait' && !settled(a.mood)

// What an agent says, below its face at the start of the tabs. An agent that only waits says nothing.
export function Says({ who }: { who: Seen }) {
  const box = useRef<HTMLSpanElement>(null)
  const [left, place] = useState<number>()
  useLayoutEffect(() => {
    const home = box.current!.parentElement!
    const measure = () => {
      const faces = [...home.querySelectorAll<HTMLElement>('[data-agent]')].filter((f) => f.offsetWidth)
      const r = (faces.find((f) => f.dataset.agent === who.id) ?? faces[0])?.getBoundingClientRect()
      place(r && Math.round(r.left + r.width / 2 - 3 - home.getBoundingClientRect().left))
    }
    measure()
    // The canvas brings its own faces, a little later.
    const size = new ResizeObserver(measure)
    size.observe(home)
    return () => size.disconnect()
  }, [who.id])
  return (
    <span ref={box} className="w-says" data-mood={who.mood} aria-hidden style={{ '--crew': who.color, left, visibility: left === undefined ? 'hidden' : undefined } as CSSProperties}>
      <Word mood={who.mood} />
    </span>
  )
}
