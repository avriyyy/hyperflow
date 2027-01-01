import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button, Segments } from '../../work/parts'
import { Graphics, Sounds } from '../../library/assets'
import type { Asset } from '../../library/model'
import { Find } from '../../library/shelves'
import { findMotion, motionLibrary, motionLabels, motionTabs, recentMotion, usedMotion, type MotionEntry, type MotionTab } from './library'
import { posterOf, previewFor } from './library-preview'

export type Shelf = MotionTab | 'graphics' | 'sounds'
const tabs = [...motionTabs, 'graphics', 'sounds'] as const
const titles = { ...motionLabels, graphics: 'Graphics', sounds: 'Sounds' }
export const dragPreset = 'application/x-hyperflow-motion-preset'
export const dragGraphic = 'application/x-hyperflow-motion-graphic'

// A still picture that is made when it comes into view, and plays under the pointer.
function Tile({ entry, leave, pick }: { entry: MotionEntry; leave: boolean; pick(): void }) {
  const box = useRef<HTMLButtonElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const [still, show] = useState<string>(),
    [plays, play] = useState(false)
  useEffect(() => {
    let drop: (() => void) | undefined
    const eye = new IntersectionObserver(
      ([at]) => {
        drop?.()
        drop = at.isIntersecting ? posterOf(entry, leave, (url) => (show(url), eye.disconnect())) : undefined
      },
      { rootMargin: '60px' },
    )
    eye.observe(box.current!)
    return () => (eye.disconnect(), drop?.())
  }, [entry, leave])
  useEffect(() => {
    if (!plays || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const { p, renderer, first, length } = previewFor(entry, leave)
    const begun = performance.now()
    let raf = 0,
      off = false,
      last = -1
    async function tick(now: number) {
      if (off) return
      const frame = first + (Math.floor(Math.max(0, now - begun) * 0.02) % length)
      if (frame !== last) {
        last = frame
        try {
          await renderer.draw(canvas.current!, p, frame, false, 0.6)
          canvas.current?.setAttribute('data-on', '')
        } catch {
          return
        }
      }
      if (!off) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      off = true
      cancelAnimationFrame(raf)
      renderer.close()
    }
  }, [plays, entry, leave])
  return (
    <button
      ref={box}
      type="button"
      className="motion-tile"
      title={entry.about ?? entry.title}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(dragPreset, JSON.stringify({ id: entry.id, leave }))
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onPointerEnter={() => play(true)}
      onPointerLeave={() => play(document.activeElement === box.current)}
      onFocus={() => play(true)}
      onBlur={() => play(!!box.current?.matches(':hover'))}
      onClick={pick}
    >
      <i>
        {still && <img src={still} alt="" />}
        {plays && <canvas ref={canvas} />}
      </i>
      <span>{entry.title}</span>
    </button>
  )
}

export default function MotionLibrary({
  shelf,
  change,
  close,
  apply,
  add,
  children,
}: {
  shelf: Shelf
  change(shelf: Shelf): void
  close(): void
  apply(entry: MotionEntry, leave: boolean): boolean
  add(file: File, asset: Asset): unknown
  children?: ReactNode
}) {
  const [query, search] = useState(''),
    [group, open] = useState(''),
    [leave, setLeave] = useState(false),
    [used, setUsed] = useState(recentMotion)
  const ref = useRef<HTMLElement>(null),
    list = useRef<HTMLDivElement>(null)
  const asset = shelf === 'graphics' || shelf === 'sounds'
  const all = asset ? [] : motionLibrary.filter((v) => v.type === shelf)
  const names = [...new Set(all.map((v) => v.group))]
  useEffect(() => {
    const from = document.activeElement
    ref.current?.querySelector<HTMLElement>('input')?.focus()
    const update = () => setUsed(recentMotion())
    window.addEventListener(usedMotion, update)
    return () => {
      window.removeEventListener(usedMotion, update)
      if (document.activeElement === document.body && from instanceof HTMLElement && from.isConnected) from.focus()
    }
  }, [])
  useEffect(() => void list.current?.scrollTo(0, 0), [group, query, shelf])
  const recent = used.flatMap((id) => all.find((v) => v.id === id) ?? []).slice(0, 6)
  const found = asset ? [] : findMotion(shelf, query)
  const parts: [string, MotionEntry[], number?][] = query.trim()
    ? [['', found]]
    : group
      ? [[group, all.filter((v) => v.group === group)]]
      : [
          ...(recent.length ? [['Recently used', recent] as [string, MotionEntry[]]] : []),
          ...names.map((name): [string, MotionEntry[], number] => [name, found.filter((v) => v.group === name).slice(0, 6), all.filter((v) => v.group === name).length]),
        ]
  return createPortal(
    <aside
      ref={ref}
      className="motion-library"
      aria-label="Motion library"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        close()
      }}
    >
      <header>
        <strong>Library</strong>
        <Button tip="Close library" onClick={close}>
          <X />
        </Button>
      </header>
      <nav aria-label="Library categories">
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab}
            aria-pressed={tab === shelf}
            onClick={(e) => {
              open('')
              search('')
              change(tab)
              e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' })
            }}
          >
            {titles[tab]}
          </button>
        ))}
      </nav>
      <div className="motion-shelf" ref={list}>
        {children}
        {shelf === 'graphics' && (
          <Graphics
            add={async (f, a) => {
              await add(f, a)
              close()
            }}
            drag={(event, asset, version) => {
              event.dataTransfer.setData(dragGraphic, JSON.stringify({ asset, version }))
              event.dataTransfer.effectAllowed = 'copy'
            }}
          />
        )}
        {shelf === 'sounds' && (
          <Sounds
            add={async (f, a) => {
              await add(f, a)
              close()
            }}
          />
        )}
        {!asset && (
          <>
            <div className="motion-find">
              <Find label={'Search ' + titles[shelf].toLowerCase()} value={query} type={search} />
              {shelf === 'text' && <Segments label="When it plays" value={leave ? 'leave' : 'enter'} set={(v) => setLeave(v === 'leave')} options={[{ value: 'enter', label: 'As it enters', icon: 'In' }, { value: 'leave', label: 'As it leaves', icon: 'Out' }]} />}
            </div>
            {parts.map(([name, items, count]) =>
              !items.length ? null : (
                <section key={name} aria-label={name || 'Results'}>
                  {name && (
                    <header>
                      <h4>{name}</h4>
                      {group ? <Button onClick={() => open('')}>All {titles[shelf].toLowerCase()}</Button> : !!count && count > items.length && <Button onClick={() => open(name)}>See all <small>{count}</small></Button>}
                    </header>
                  )}
                  <div className="motion-tiles">
                    {items.map((v) => (
                      <Tile key={v.id} entry={v} leave={leave} pick={() => apply(v, leave)} />
                    ))}
                  </div>
                </section>
              ),
            )}
            {!!query.trim() && !found.length && <p className="w-note-line">Nothing with these words. Try another one.</p>}
          </>
        )}
      </div>
    </aside>,
    document.querySelector('.motion-studio') ?? document.body,
  )
}
