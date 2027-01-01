import { useEffect, useMemo, useRef, useState, type PointerEvent as Press } from 'react'
import { Search, X } from 'lucide-react'
import { searchAssets } from '../../library/search'
import { Button, Section } from '../../work/parts'
import { places } from './art/index'
import type { Canvas } from './canvas'
import { groups, type Part } from './kit'
import { parts } from './parts/index'
import { still } from './parts/still'
import { art, artFor } from './render'

// As a picture, not as lines on the page. With more than 200 parts those are 26,000, and WebKit walks through all of them at every press.
const drawn = new Map<string, string>()
export function Picture({ part }: { part: string }) {
  const [, came] = useState(0)
  useEffect(() => {
    let off = false
    // It may have come between drawing and here.
    void Promise.resolve(artFor([part])).then(() => !off && came(1))
    return () => void (off = true)
  }, [part])
  const a = art.get(part),
    { w, h } = places[part] ?? { w: 100, h: 60 }
  if (a && !drawn.has(part)) drawn.set(part, 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Inter, sans-serif"><defs>${a.defs}</defs>${a.body}</svg>`))
  return <img alt="" loading="lazy" decoding="async" draggable={false} width={w} height={h} src={drawn.get(part)} />
}
// Everything that can stand on the table.
export function Shelf({ canvas, close }: { canvas: () => Canvas | undefined; close(): void }) {
  const [words, look] = useState('')
  const found = useMemo(() => (words.trim() ? searchAssets(parts.map((p) => ({ part: p, title: p.name, group: p.group, tags: p.words.split(' ') })), words).map((v) => v.part) : undefined), [words])
  // On a narrow window it lies over the page.
  const done = () => void (innerWidth < 850 && close())
  const cards = (list: Part[]) => (
    <div className="circuit-cards">
      {list.map((p) => (
        <Card key={p.id} part={p} canvas={canvas} put={(at) => (canvas()?.add(p.id, at), done())} />
      ))}
    </div>
  )
  return (
    <aside className="circuit-shelf w-block" aria-label="Parts">
      <header>
        <label>
          <Search />
          <input type="search" placeholder="Search parts" aria-label="Search parts" value={words} onChange={(e) => look(e.target.value)} />
        </label>
        <Button tip="Hide parts" onClick={close}>
          <X />
        </Button>
      </header>
      <div>
        {found ? (
          found.length ? (
            <Section title="Parts found">{cards(found)}</Section>
          ) : (
            <p>No part with this name yet. Try what it does, such as temperature or light.</p>
          )
        ) : (
          groups
            .map((g) => [g, parts.filter((p) => p.group === g)] as const)
            .filter(([, list]) => list.length)
            .map(([g, list]) => (
              <Section key={g} title={g} fold="open">
                {cards(list)}
              </Section>
            ))
        )}
      </div>
    </aside>
  )
}
function Card({ part, canvas, put }: { part: Part; canvas: () => Canvas | undefined; put(at?: [number, number]): void }) {
  const dragged = useRef(false)
  function press(e: Press<HTMLButtonElement>) {
    dragged.current = false
    // A finger scrolls the shelf. Touching a part puts it on the table.
    if (e.button || e.pointerType === 'touch') return
    const start = { x: e.clientX, y: e.clientY },
      own = e.currentTarget,
      stop = new AbortController(),
      { signal } = stop
    let ghost: HTMLElement | undefined
    const over = (v: PointerEvent) => !!document.elementFromPoint(v.clientX, v.clientY)?.closest('.circuit-canvas, .circuit-start')
    const end = (v?: PointerEvent) => {
      stop.abort()
      ghost?.remove()
      const c = canvas()
      if (!ghost || !c || v?.type !== 'pointerup' || !over(v)) return
      put(c.at(c.local(v)))
      c.host.focus({ preventScroll: true })
    }
    window.addEventListener(
      'pointermove',
      (v) => {
        if (!ghost) {
          if (Math.hypot(v.clientX - start.x, v.clientY - start.y) < 5) return
          dragged.current = true
          const z = canvas()?.z ?? 0.45,
            { w, h } = places[part.id]
          ghost = document.createElement('div')
          ghost.className = 'circuit-ghost'
          ghost.append(own.querySelector('img')!.cloneNode())
          ;(ghost.firstElementChild as HTMLElement).style.cssText = `width:${w * z}px;height:${h * z}px`
          document.body.append(ghost)
        }
        ghost.style.translate = `${v.clientX}px ${v.clientY}px`
        ghost.dataset.off = String(!over(v))
      },
      { signal },
    )
    window.addEventListener('pointerup', end, { signal })
    window.addEventListener('pointercancel', end, { signal })
    window.addEventListener('keydown', (v) => v.key === 'Escape' && (v.stopPropagation(), end()), { signal, capture: true })
  }
  return (
    <button
      type="button"
      title={part.name + '. ' + part.about}
      onPointerDown={press}
      onClick={() => {
        if (dragged.current) return
        put()
        canvas()?.host.focus({ preventScroll: true })
      }}
    >
      <Picture part={part.id} />
      <span>{part.name}</span>
      {still.has(part.id) && <small>Wiring only</small>}
    </button>
  )
}
