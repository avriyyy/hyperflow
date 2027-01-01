import { ChevronLeft, ExternalLink, FileSearch } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, loadAccount, message } from '../studio/client'
import type { Account, Summary } from '../studio/model'
import type { WorkFile } from './file'
import { groundKey, type Part, type Source, type Where } from './kind'
import { about, urlOf } from './kinds'
import type { Edit, Item, WorkKind } from './model'
import { Button, Dialog, Section, Select, toast } from './parts'
import { folderOf, tabsOf } from './places'
import './parts.css'

// Parts of one file inside another. The shell gives the account, editors call
// partPicker.open() from their insert menu and draw <Linked> for what came from there.
type Ask = { file: WorkFile; where?: Where; done?: (id: string) => void }
export const partPicker: { open: (ask: Ask) => void } = { open: () => {} }
export const Files = createContext<Account | undefined>(undefined)

// These have tables of their own. A sheet takes nothing else.
const takes = (file: WorkFile) => ['doc', 'slides', 'sheet'].includes(file.about.kind!)
const only = (file: WorkFile) => file.about.kind === 'sheet'
type Found = { name: string; rev: number; parts: Part[] }
const partsOf = (id: string) => api<Found>('work/' + id + '/parts')
// The picture and everything around it is made on the server. It comes back as an edit, so
// undo takes it away like anything else that was added.
async function insert({ file, where, done }: Ask, from: Summary, item?: string, as?: 'table') {
  await file.flush()
  const made = await api<{ id: string; edits: Edit[]; from: string }>('work/' + file.id + '/insert', { from: from.id, item, where, as })
  file.edit(made.edits, (as ? (item && made.edits.some((e) => 'data' in e && e.data?.type === 'text') ? 'Added a program of ' : 'Added a table of ') : 'Added a part of ') + made.from)
  done?.(made.id)
}

export function PartPicker() {
  const [ask, set] = useState<Ask>()
  useEffect(() => {
    partPicker.open = set
    return () => {
      partPicker.open = () => {}
    }
  }, [])
  return ask && <Picker ask={ask} close={() => set(undefined)} />
}
const nearby = (a: Account, file: WorkFile) => {
  const self = a.projects.find((p) => p.id === file.id),
    org = self?.org ?? '',
    here = folderOf(a, self)
  return {
    here,
    near: tabsOf(a, here, org).filter((f) => f.id !== file.id),
    far: a.projects.filter((f) => !f.archived && (f.org ?? '') === org && folderOf(a, f) !== here && f.id !== file.id),
  }
}
function FileList({ file, chosen, choose }: { file: WorkFile; chosen?: Summary; choose(f: Summary): void }) {
  const { here, near, far } = nearby(useContext(Files)!, file)
  const [words, type] = useState('')
  const match = (f: Summary) => f.name.toLowerCase().includes(words.trim().toLowerCase())
  const group = (title: string, list: Summary[]) =>
    list.length > 0 && (
      <div role="group" aria-label={title}>
        <small>{title}</small>
        {list.slice(0, 100).map((f) => {
          const Icon = about(f.kind).icon
          return (
            <button type="button" key={f.id} aria-pressed={chosen?.id === f.id} onClick={() => choose(f)}>
              <Icon />
              <span>{f.name}</span>
            </button>
          )
        })}
      </div>
    )
  const lists = [group(here || 'Drafts', near.filter(match)), group('Other projects', far.filter(match))]
  return (
    <nav aria-label="Files">
      {near.length + far.length > 8 && <input type="search" placeholder="Find a file" aria-label="Find a file" value={words} onChange={(e) => type(e.target.value)} />}
      <div>{lists.some(Boolean) ? lists : <p>{near.length + far.length ? 'No file with this name.' : nothing}</p>}</div>
    </nav>
  )
}
const nothing = 'There is no other file yet. Make a diagram, a sheet or a design first, and it can be shown here.'
function PartList({ ask, from, close }: { ask: Ask; from?: Summary; close?(): void }) {
  const [found, show] = useState<Found>(),
    [busy, wait] = useState<string>(),
    [err, fail] = useState('')
  useEffect(() => {
    if (!from) return
    let off = false
    show(undefined)
    fail('')
    partsOf(from.id).then(
      (v) => !off && show(v),
      (e) => !off && fail(message(e)),
    )
    return () => {
      off = true
    }
  }, [from?.id])
  const list = found?.parts.filter((p) => !only(ask.file) || (p.table && !p.code))
  async function take(item?: string, as?: 'table') {
    if (busy !== undefined || !from) return
    wait(item ?? '')
    fail('')
    try {
      await insert(ask, from, item, as)
      close?.()
    } catch (e) {
      fail(message(e))
    }
    wait(undefined)
  }
  return (
    <section aria-label={from ? 'Parts of ' + from.name : 'Parts'} aria-busy={busy !== undefined || (!!from && !found && !err)}>
      {err && <p role="alert">{err}</p>}
      {!from && <p>Choose a file.</p>}
      {list?.length === 0 && <p>{found!.parts.length ? found!.name + ' has no table that can be taken over. The wiring and the parts of a circuit can.' : found!.name + ' is still empty.'}</p>}
      {found && (
        <ul>
          {list!.map((p) => (
            <li key={p.id}>
              <button type="button" disabled={busy !== undefined} data-busy={busy === p.id || undefined} onClick={() => void take(p.id, only(ask.file) ? 'table' : undefined)}>
                <span>
                  <img src={'/api/work/' + from!.id + '/parts/' + encodeURIComponent(p.id) + '?v=' + found.rev} alt="" loading="lazy" decoding="async" />
                </span>
                <b>{p.name}</b>
                {p.hint && p.hint !== p.name && <small>{p.hint}</small>}
              </button>
              {p.table && takes(ask.file) && !only(ask.file) && (
                <Button className="w-text" disabled={busy !== undefined} onClick={() => void take(p.id, 'table')}>
                  {p.code ? 'Insert as text' : 'Insert as a table'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {from?.kind === 'sheet' && found && !only(ask.file) && found.parts.length > 0 && <Cells parts={found.parts} busy={busy !== undefined} take={take} />}
    </section>
  )
}
const stays = 'A picture stays linked: when the other file changes, you can bring it up to date here. A table or a program as text is yours to edit from then on. Everyone who can see this file can see the picture.'
// Agents and other tabs make files too.
const useNewest = () => useEffect(() => void loadAccount().catch(() => {}), [])
function Picker({ ask, close }: { ask: Ask; close(): void }) {
  useNewest()
  const { near, far } = nearby(useContext(Files)!, ask.file)
  const [picked, choose] = useState<Summary>()
  const chosen = picked ?? near[0]
  return (
    <Dialog title="Insert from a file" close={close} wide>
      {!near.length && !far.length ? (
        <p>{nothing}</p>
      ) : (
        <div className="w-parts">
          <FileList file={ask.file} chosen={chosen} choose={choose} />
          <PartList ask={ask} from={chosen} close={close} />
        </div>
      )}
      <small>{only(ask.file) ? 'It comes as a page of its own that you can edit. It is not linked to the other file.' : stays}</small>
    </Dialog>
  )
}
// The same in a narrow panel: first the files, then what is in one.
export function PartsPanel({ ask }: { ask: Ask }) {
  useNewest()
  const [chosen, choose] = useState<Summary>()
  return (
    <div className="w-parts" data-one>
      {chosen ? (
        <>
          <Button className="w-text" onClick={() => choose(undefined)}>
            <ChevronLeft />
            {chosen.name}
          </Button>
          <PartList ask={ask} from={chosen} />
          <small>{stays}</small>
        </>
      ) : (
        <FileList file={ask.file} choose={choose} />
      )}
    </div>
  )
}
// Any cells of a sheet, for a part of a larger table.
function Cells({ parts, busy, take }: { parts: Part[]; busy: boolean; take(item: string): void }) {
  const tabs = parts.filter((p) => p.id.endsWith('!*')).map((p) => ({ value: p.id.slice(0, -2), label: p.name }))
  const [tab, turn] = useState(tabs[0]?.value)
  if (!tab) return
  return (
    <form
      className="w-cells"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        const cells = String(new FormData(e.currentTarget).get('cells')).replace(/\s/g, '').toUpperCase()
        take(tab + '!' + cells)
      }}
    >
      {tabs.length > 1 && <Select label="Sheet" bare value={tab} options={tabs} set={turn} />}
      <label>
        Only these cells
        <input name="cells" placeholder="A1:D9" pattern="\s*[A-Za-z]{1,3}[1-9]\d{0,6}\s*:\s*[A-Za-z]{1,3}[1-9]\d{0,6}\s*" title="Two corners, such as A1:D9" required />
      </label>
      <Button type="submit" disabled={busy}>
        Insert
      </Button>
    </form>
  )
}

// For the properties of an item that shows a part of another file.
export function Linked({ file, item }: { file: WorkFile; item: Item }) {
  const source = item.source as Source,
    a = useContext(Files)
  const from = a?.projects.find((p) => p.id === source.file)
  const [now, know] = useState<Found>(),
    [gone, lost] = useState(false),
    [busy, wait] = useState(false)
  useEffect(() => {
    let off = false
    const look = () =>
      partsOf(source.file).then(
        (v) => !off && (know(v), lost(false)),
        () => !off && lost(true),
      )
    void look()
    window.addEventListener('focus', look)
    return () => {
      off = true
      window.removeEventListener('focus', look)
    }
  }, [source.file, source.rev])
  async function draw(look?: string) {
    wait(true)
    try {
      await redraw(file, item.id, look)
    } catch (e) {
      toast.show(message(e))
    }
    wait(false)
  }
  const part = now?.parts.find((p) => p.id === source.item)?.name,
    Icon = from ? about(from.kind).icon : FileSearch,
    behind = !!now && now.rev > source.rev
  return (
    <Section title="From another file">
      {from ? (
        <a className="w-from" href={urlOf(from, source.item && !source.item.includes('!') && !source.item.startsWith('page-') && from.kind !== 'sheet' ? source.item : undefined)}>
          <Icon />
          <span>
            <b>{from.name}</b>
            {part && part !== from.name && <small>{part}</small>}
          </span>
          <ExternalLink />
        </a>
      ) : (
        <p>{gone ? 'The other file is no longer there. The picture stays.' : 'A file that is not in your list.'}</p>
      )}
      {!file.readOnly && !gone && (
        <>
          {['diagram', 'sheet', 'circuit'].includes(from?.kind ?? '') && (
            <Select
              label="Colors"
              value={source.look ?? 'auto'}
              options={[
                { value: 'auto', label: 'Fit what is behind', about: 'Lines and words stay readable' },
                { value: 'clear', label: 'As in the file', about: 'No background' },
                { value: 'page', label: 'On white', about: 'With its own background' },
              ]}
              set={(look) => void draw(look)}
            />
          )}
          <Button disabled={busy || !now} className={behind ? 'w-main' : 'w-text'} onClick={() => void draw()}>
            {busy ? 'Drawing…' : behind ? 'Update to the newest version' : now ? 'Up to date' : 'Looking…'}
          </Button>
        </>
      )}
    </Section>
  )
}
export async function redraw(file: WorkFile, item: string, look?: string) {
  await file.flush()
  await api('work/' + file.id + '/refresh', { item, look })
}
// When a slide gets another colour, what stands on it follows by itself.
export function useGrounds(file: WorkFile) {
  const failed = useRef(new Set<string>())
  useEffect(() => {
    if (file.readOnly) return
    let timer = 0,
      busy = false,
      off = false
    async function look() {
      if (busy || off) return
      const linked = [...file.items.values()].filter((i) => (i.source as Source | undefined)?.ground !== undefined && (i.source as Source).look !== 'clear')
      if (!linked.length) return
      const { models } = await import('./models'),
        host = models[file.about.kind as WorkKind].host
      if (!host) return
      busy = true
      for (const i of linked) {
        if (off || !file.get(i.id)) continue
        const now = groundKey(host.ground(file.items, i.id)),
          key = i.id + now
        if (now === (i.source as Source).ground || failed.current.has(key)) continue
        // Once is enough: the check still lists it when it did not work.
        failed.current.add(key)
        await redraw(file, i.id).then(
          () => failed.current.delete(key),
          () => {},
        )
      }
      busy = false
    }
    const stop = file.on('*', () => {
      clearTimeout(timer)
      timer = window.setTimeout(look, 900)
    })
    return () => {
      off = true
      clearTimeout(timer)
      stop()
    }
  }, [file])
}
