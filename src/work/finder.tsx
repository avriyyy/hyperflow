import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, go } from '../studio/client'
import type { Account } from '../studio/model'
import { about, urlOf } from './kinds'
import { linkTo } from './link'
import type { FileKind } from './model'
import { filesOf } from './places'

export type Command = { title: string; hint?: string; keys?: string; icon?: ReactNode; run(): void }
type Found = { id: string; name: string; kind: FileKind; hits: { part?: string; item?: string; cell?: string; text: string }[] }
// Ctrl K: files by name, commands of the open editor, and words inside files.
export function Finder({ a, commands, close }: { a: Account; commands: Command[]; close(): void }) {
  const [q, ask] = useState(''),
    [at, move] = useState(0),
    [inside, found] = useState<Found[]>([])
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = box.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    move(0)
    if (q.trim().length < 3) return found([])
    let off = false
    const timer = setTimeout(
      () =>
        api<Found[]>('search?q=' + encodeURIComponent(q))
          .then((v) => !off && found(v))
          .catch(() => {}),
      180,
    )
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [q])
  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean),
      fits = (text: string) => words.every((w) => text.toLowerCase().includes(w))
    const files = filesOf(a)
      .filter((f) => fits(f.name + ' ' + about(f.kind).title + ' ' + (f.folder ?? '')))
      .slice(0, q ? 8 : 6)
      .map((f) => {
        const Icon = about(f.kind).icon
        return { group: q ? 'Files' : 'Recent files', title: f.name, hint: f.folder || 'Drafts', icon: <Icon />, run: () => go(urlOf(f)) }
      })
    const list = commands
      .filter((c) => fits(c.title))
      .slice(0, q ? 12 : 8)
      .map((c) => ({ ...c, group: 'Commands' }))
    const texts = inside
      .flatMap((f) => f.hits.map((hit) => ({ f, hit })))
      .slice(0, 12)
      .map(({ f, hit }) => {
        const Icon = about(f.kind).icon
        return { group: 'Inside files', title: hit.text, hint: f.name + (hit.cell ? ', ' + hit.cell : ''), icon: <Icon />, run: () => go(linkTo(f, hit.part, hit.item, hit.cell)) }
      })
    return [...files, ...list, ...texts] as (Command & { group: string })[]
  }, [q, a, commands, inside])
  const run = (c?: Command) => {
    if (!c) return
    close()
    c.run()
  }
  return (
    <dialog
      ref={box}
      className="w-finder"
      aria-label="Search"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onPointerDown={(e) => e.target === e.currentTarget && close()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          move((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % Math.max(1, rows.length))
        }
        if (e.key === 'Enter') run(rows[at])
      }}
    >
      <div>
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="w-found"
          aria-activedescendant={rows[at] && 'w-found-' + at}
          placeholder="Find files, commands and words inside files"
          value={q}
          onChange={(e) => ask(e.target.value)}
        />
        <div id="w-found" role="listbox" aria-label="Results">
          {rows.map((r, i) => (
            <div key={r.group + i}>
              {rows[i - 1]?.group !== r.group && <h3>{r.group}</h3>}
              <button
                type="button"
                id={'w-found-' + i}
                role="option"
                aria-selected={i === at}
                tabIndex={-1}
                ref={(el) => {
                  if (i === at) el?.scrollIntoView({ block: 'nearest' })
                }}
                onPointerMove={() => i !== at && move(i)}
                onClick={() => run(r)}
              >
                {r.icon}
                <span>{r.title}</span>
                {(r.keys || r.hint) && <small>{r.keys ?? r.hint}</small>}
              </button>
            </div>
          ))}
          {!rows.length && <p>Nothing has “{q}”.</p>}
        </div>
      </div>
    </dialog>
  )
}
