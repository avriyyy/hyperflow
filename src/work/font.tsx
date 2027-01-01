import { Check, ChevronDown, Plus, Search } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { families, faceOf, googleFont, knownFamily, loadFace, loadSample, ownFonts, quoted, systemFonts } from '../studio/fonts'
import { Button, Place } from './parts'
import { AddFonts } from './own-fonts'

// Choosing a font is the same everywhere: every family, seen in its own letters.

const groups = ['All', 'Sans', 'Serif', 'Display', 'Hand', 'Mono'] as const
type Group = (typeof groups)[number]
const recentKey = 'work:fonts'
function recent(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    return Array.isArray(list) ? list.filter((v) => typeof v === 'string').slice(0, 6) : []
  } catch {
    return []
  }
}
const remember = (name: string) => localStorage.setItem(recentKey, JSON.stringify([name, ...recent().filter((v) => v !== name)].slice(0, 6)))

const seen = new Set<string>()
// Its letters come when the row is near, so a long list costs nothing.
function Name({ name, sample }: { name: string; sample: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [here, show] = useState(seen.has(name))
  useEffect(() => {
    if (!sample || here) return
    let on = true
    const look = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        look.disconnect()
        const own = googleFont(name) ? undefined : faceOf({ family: name, weight: 400, size: 16 })
        void (own ? loadFace(own) : loadSample(name)).then((ok) => {
          if (ok) seen.add(name)
          if (ok && on) show(true)
        })
      },
      { root: ref.current!.closest('[role=listbox]'), rootMargin: '120px' },
    )
    look.observe(ref.current!)
    return () => {
      on = false
      look.disconnect()
    }
  }, [])
  return (
    <span ref={ref} style={!sample ? { fontFamily: quoted(name) } : here ? { fontFamily: quoted(googleFont(name) ? 'Sample ' + name : faceOf({ family: name, weight: 400, size: 16 })?.name ?? name) } : undefined}>
      {name}
    </span>
  )
}

function List({ value, pick, close, used, from, add }: { value: string; pick(name: string): void; close(): void; used?: string[]; from: HTMLElement; add(): void }) {
  const brand = useContext(Place).brand
  const [query, search] = useState(''),
    [group, only] = useState<Group>('All'),
    [at, move] = useState(0),
    [length, more] = useState(80)
  const box = useRef<HTMLDivElement>(null)
  const words = useDeferredValue(query.trim().toLowerCase())
  const parts = useMemo(() => {
    const all = families().filter((f) => group === 'All' || f.group === group)
    if (words) {
      const first = (n: string) => (n.toLowerCase() === words ? 0 : n.toLowerCase().startsWith(words) ? 1 : 2)
      const found = [...(group === 'All' ? ownFonts().map((f) => f.name) : []), ...all.map((f) => f.name), ...(group === 'All' ? systemFonts : [])].filter((n) => n.toLowerCase().includes(words)).sort((a, b) => first(a) - first(b))
      const out: [string, string[]][] = [['', found.slice(0, length)]]
      // A font of the own computer has no file here, and others may not have it.
      if (!knownFamily(words)) out.push(['Only on computers that have it', [query.trim().slice(0, 80)]])
      return out
    }
    if (group !== 'All') return [['', all.slice(0, length).map((f) => f.name)]] as [string, string[]][]
    const own = [...new Set([brand?.heading, brand?.body].filter((v): v is string => !!v))],
      mine = ownFonts().map((f) => f.name).filter((v) => !own.includes(v)),
      here = [...new Set([value, ...(used ?? [])])].filter((v) => v && !own.includes(v) && !mine.includes(v)),
      last = recent().filter((v) => ![own, mine, here].some((l) => l.includes(v)))
    return [
      ['Brand', own],
      ['Your fonts', mine],
      ['In this file', here],
      ['Recent', last],
      ['On every computer', systemFonts.filter((v) => !here.includes(v))],
      ['All fonts', all.slice(0, length).map((f) => f.name)],
    ] as [string, string[]][]
  }, [words, group, length])
  const flat = parts.flatMap(([, names]) => names)
  useLayoutEffect(() => {
    const el = box.current!,
      r = from.getBoundingClientRect()
    el.showPopover()
    const { width, height } = el.getBoundingClientRect()
    const below = r.bottom + 4 + height < innerHeight || r.top < height
    el.style.left = Math.max(6, Math.min(innerWidth - width - 6, r.right - width > 6 && r.left + width > innerWidth ? r.right - width : r.left)) + 'px'
    el.style.top = Math.max(6, below ? Math.min(r.bottom + 4, innerHeight - height - 6) : r.top - height - 4) + 'px'
    el.querySelector('input')!.focus({ preventScroll: true })
    const away = (e: Event) => !el.contains(e.target as Node) && !from.contains(e.target as Node) && close()
    document.addEventListener('pointerdown', away, true)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('blur', close)
    }
  }, [])
  useEffect(() => {
    void box.current!.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' })
  }, [at, parts])
  const fresh = (set: () => void) => (set(), move(0), more(80), box.current!.querySelector('[role=listbox]')!.scrollTo(0, 0))
  const google = (n: string) => !systemFonts.includes(n) && knownFamily(n) === n
  let n = 0
  // Outside of the panel it belongs to, which has looks of its own for inputs.
  return createPortal(
    <div
      ref={box}
      popover="manual"
      className="w-menu w-fonts"
      role="dialog"
      aria-label="Choose a font"
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
          from.focus({ preventScroll: true })
        } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && flat.length) {
          e.preventDefault()
          move((at + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length)
        } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && flat[at]) {
          e.preventDefault()
          pick(flat[at])
        }
      }}
    >
      <label className="w-search">
        <Search />
        <input
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls="w-font-list"
          aria-activedescendant={flat[at] ? 'w-font-' + at : undefined}
          aria-label="Search fonts"
          placeholder={'Search ' + families().length.toLocaleString('en-US') + ' fonts'}
          maxLength={80}
          value={query}
          onChange={(e) => fresh(() => search(e.target.value))}
        />
      </label>
      <div className="w-groups" role="group" aria-label="Kind of font">
        {groups.map((g) => (
          <button key={g} type="button" aria-pressed={group === g} onClick={() => fresh(() => only(g))}>
            {g}
          </button>
        ))}
      </div>
      <div
        role="listbox"
        id="w-font-list"
        aria-label="Fonts"
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollTop + el.clientHeight * 2 > el.scrollHeight && length < 2000) more(length + 80)
        }}
      >
        {parts.map(
          ([title, names]) =>
            names.length > 0 && (
              <div key={title} role="group" aria-label={title || 'Fonts'}>
                {title && <small>{title}</small>}
                {names.map((name) => {
                  const i = n++
                  return (
                    <button key={name} id={'w-font-' + i} type="button" role="option" tabIndex={-1} aria-selected={name === value} data-at={i === at ? '' : undefined} onPointerMove={() => at !== i && move(i)} onClick={() => pick(name)}>
                      <Name name={name} sample={google(name)} />
                      {name === value && <Check />}
                    </button>
                  )
                })}
              </div>
            ),
        )}
        {!flat.length && <p>No font has this name.</p>}
      </div>
      <button type="button" className="w-font-add" onClick={add}>
        <Plus /> Add your font
      </button>
    </div>,
    from.closest('.work') ?? document.body,
  )
}

export function Font({ label, value, set, used, bare, clear }: { label: string; value?: string; set(name: string | undefined): void; used?: string[]; bare?: boolean; clear?: boolean }) {
  const [open, show] = useState<HTMLElement>(),
    [adding, add] = useState(false)
  const button = useRef<HTMLSpanElement>(null)
  return (
    <>
      <span ref={button} className="w-anchor">
        <Button className={bare ? 'w-select bare' : 'w-select'} tip={label} aria-haspopup="dialog" aria-expanded={!!open} onClick={(e) => show(open ? undefined : e.currentTarget)}>
          {!bare && <small>{label}</small>}
          <span data-none={value ? undefined : ''}>{value || 'Choose a font'}</span>
          <ChevronDown />
        </Button>
      </span>
      {open && (
        <List
          value={value ?? ''}
          used={used}
          from={open}
          close={() => show(undefined)}
          add={() => (show(undefined), add(true))}
          pick={(name) => {
            remember(name)
            show(undefined)
            open.focus({ preventScroll: true })
            // The same one again takes it away, where nothing is a choice too.
            if (name !== value) set(name)
            else if (clear) set(undefined)
          }}
        />
      )}
      {adding && (
        <AddFonts
          close={() => add(false)}
          done={(name) => {
            add(false)
            remember(name)
            set(name)
          }}
        />
      )}
    </>
  )
}
