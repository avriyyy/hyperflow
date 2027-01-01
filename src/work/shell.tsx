import { moduleOf } from '../kinds/modules'
import { ManageAgents } from './manage-agents'
import { Library } from './library'
import { useLocation } from '@tanstack/react-router'
import { Files as FilesHere, PartPicker, useGrounds } from './part-picker'
import { CircleAlert, CloudOff, MessagesSquare, PanelLeft, LibraryBig, ListOrdered, SlidersHorizontal, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Lockup } from '../flow/mark'
import { api, go, loadAccount, message, shell } from '../studio/client'
import type { Account, Project, Summary } from '../studio/model'
import { Agents } from './agents'
import { setTitle, type Seen } from './crew/there'
import { Crew } from './crew/crew'
import { desktop } from './desktop'
import { inside, mention, panel, setFocus, useDesk } from './desk'
import { around, handOf } from './crew/hand'
import { nameOf, short, wordsOf } from './mention'
import { LibraryDialogs } from '../library/keep'
import { Marker } from './marker'
import { QuoteHere, quoted } from './quote'
import { Activity, useTop } from './activity'
import { bringIn } from './bring'
import { accepts } from './files'
import type { EditorProps } from './editor'
import { useItem, useSaving, WorkFile } from './file'
import { Finder, type Command } from './finder'
import { editors, kindList, urlOf } from './kinds'
import type { Brand } from './kind'
import type { FileKind, WorkKind } from './model'
import { Button, Dialog, Place, toast, Toast, typing } from './parts'
import { filesOf, folderOf, keep, kept, orgOf, projectURL, resumeURL } from './places'
import { Save } from './save'
import { Share } from './share'
import { Sidebar } from './sidebar'
import { Tabs, ToAgents, type FileAct } from './tabs'
import { Wear } from './wear'
import { firstName, useNaming } from './naming'
import { keepPart, keepPlace, lastPage, openDraft, partOf } from './spot'

const Home = lazy(() => import('./home').then((m) => ({ default: m.Home })))
const ProjectPage = lazy(() => import('./home').then((m) => ({ default: m.ProjectPage })))
const RecipesPage = lazy(() => import('./recipe-page').then((m) => ({ default: m.RecipesPage })))
const Files = lazy(() => import('../studio/files').then((m) => ({ default: m.Files })))
const Fill = lazy(() => import('./fill').then((m) => ({ default: m.Fill })))
const Ready = lazy(() => import('./ready').then((m) => ({ default: m.Ready })))
const Workspace = lazy(() => import('../studio/project').then((m) => ({ default: m.Workspace })))

// Most files are there before anyone could read this.
const Opening = ({ what = 'file' }) => (
  <p className="w-opening" role="status">
    Opening {what}…
  </p>
)
// Commands an open editor adds to Ctrl K.
export const editorCommands: { list: Command[] } = { list: [] }
export type Add = (kind: FileKind | 'import' | 'template', folder?: string) => void

// A project, or an organization to work in with others.
function New({ a, what, close, made }: { a: Account; what: 'project' | 'organization'; close(): void; made(): void }) {
  const [err, fail] = useState('')
  return (
    <Dialog title={'New ' + what} close={close}>
      <form
        className="w-form"
        onSubmit={async (e: FormEvent<HTMLFormElement>) => {
          e.preventDefault()
          const name = String(new FormData(e.currentTarget).get('name')).trim()
          if (!name) return
          try {
            await (what === 'project' ? api('folder', { name, org: orgOf(a) }) : api('organization', { name }))
            if (what === 'organization') localStorage.setItem('current-org:' + a.user.email, name)
            await loadAccount()
            close()
            if (what === 'project') made()
            go(what === 'project' ? projectURL(name) : '/app')
          } catch (e) {
            fail(message(e))
          }
        }}
      >
        <label>
          Name
          <input name="name" maxLength={what === 'project' ? 100 : 60} placeholder={what === 'project' ? 'Client work' : undefined} required />
        </label>
        {err && <p role="alert">{err}</p>}
        <Button className="w-main" type="submit">
          Create {what}
        </Button>
      </form>
    </Dialog>
  )
}
function Trash({ a, file, now, close }: { a: Account; file: Summary; now: boolean; close(): void }) {
  const [err, fail] = useState('')
  const blank = a.blankTabs?.some((p) => p.id === file.id)
  return (
    <Dialog title={blank ? 'Discard this empty tab?' : 'Move ' + file.name + ' to the trash?'} close={close}>
      <p>{blank ? 'An empty tab leaves no file in Trash.' : 'You can restore this file from Trash in All files.'}</p>
      {err && <p role="alert">{err}</p>}
      <div className="w-end">
        <Button onClick={close}>Cancel</Button>
        <Button
          className="w-main"
          onClick={async () => {
            try {
              const latest = await loadAccount()
              const version = blank ? file.version : latest.projects.find((p) => p.id === file.id)!.version
              await api('archive', { project: file.id, version })
              if (now) go(projectURL(folderOf(a, file)))
              await loadAccount()
              close()
            } catch (e) {
              fail(message(e))
            }
          }}
        >
          {blank ? 'Discard' : 'Move to trash'}
        </Button>
      </div>
    </Dialog>
  )
}
function Saving({ file }: { file: WorkFile }) {
  const [state, trouble] = useSaving(file)
  if (file.readOnly) return <span className="w-saving">View only</span>
  return (
    <span className="w-saving" data-state={state} role="status">
      {state === 'saving' ? (
        'Saving'
      ) : state === 'offline' ? (
        <>
          <CloudOff /> Not saved yet. It is safe in this tab.
        </>
      ) : state === 'stopped' ? (
        <>
          <CircleAlert /> {trouble}
        </>
      ) : (
        ''
      )}
    </span>
  )
}

const hiddenTypes = new Set(['block', 'style', 'styles', 'deck', 'film', 'comment', 'suggestion', 'rule'])
const settingsOf = ['deck', 'page', 'styles', 'film']
export type Show = (id: string, cell?: string) => void

// A page or a table next to the agents and the properties would be a strip. The properties wait then.
const cramped = (kind: WorkKind) => {
  const work = document.querySelector('.w-card')?.clientWidth ?? innerWidth
  return (kind === 'doc' || kind === 'sheet') && work < 1000
}
// An editor with its toolbar and the cards that float over it.
function Editing({ file, title, name, part: wanted, move, brand, top, over }: { file: WorkFile; title?: string; name: string; part?: string; move(part: string): void; brand?: Brand; top: HTMLElement | null; over?(show: Show): ReactNode }) {
  const kind = file.about.kind as WorkKind,
    Editor = editors[kind],
    // Slides have their panels at the left, so only the comments are at the right.
    own = kind === 'slides'
  const [selected, select] = useState<string[]>([]),
    [card, show] = useState<'props' | 'said' | ''>(() => (!own && innerWidth >= 900 && kept('props', true) && !cramped(kind) ? 'props' : ''))
  const [props, atProps] = useState<HTMLElement | null>(null),
    [bar, atBar] = useState<HTMLElement | null>(null),
    [cell, point] = useState<EditorProps['cell']>()
  const places = useMemo(() => ({ props, tools: bar, top, brand }), [props, bar, top, brand])
  useItem(file, wanted ?? '')
  const part = wanted && file.get(wanted) ? wanted : file.in().find((i) => i.type === moduleOf(kind).top)?.id
  useEffect(() => {
    const names = selected.flatMap((id) => {
      const i = file.get(id)
      return i ? [nameOf(i)] : []
    })
    setFocus({ file: file.id, part, ids: selected, names })
  }, [file, part, selected])
  useEffect(() => () => setFocus(), [file])
  // What an @ in a message to an agent finds in here.
  useEffect(() => {
    inside.find = (q) => {
      const out: ReturnType<NonNullable<typeof inside.find>> = []
      let turn = 0
      const look = (id: string, part?: string) => {
        for (const i of file.in(id)) {
          const top = i.type === moduleOf(kind).top
          if (top) turn++
          const said = wordsOf(i),
            word = i.type[0].toUpperCase() + i.type.slice(1)
          if (!hiddenTypes.has(i.type) && (said || top) && (q ? (said ?? '').toLowerCase().includes(q) || (word + ' ' + turn).toLowerCase().startsWith(q) : top || i.heading || i.style?.toString().startsWith('h')))
            out.push({ spot: { file: file.id, part: top ? i.id : part, ...(top ? {} : { ids: [i.id] }), name: said ? short(said) : word + ' ' + turn }, hint: top ? word + ' ' + turn : word })
          if (out.length > 40) return
          look(i.id, top ? i.id : part)
        }
      }
      look('')
      return out
    }
    return () => void (inside.find = undefined)
  }, [file])
  // Whether there is something to work with yet.
  useEffect(() => {
    const frames = new Set([moduleOf(kind).top, 'page', 'styles', 'deck', 'film', 'style', 'comment', 'suggestion'])
    inside.empty = () => ![...file.items.values()].some((i) => !frames.has(i.type) && (i.type === 'text' ? wordsOf({ ...i, name: undefined }) : true))
    return () => void (inside.empty = undefined)
  }, [file])
  // And what stands at the selection, so that it can be quoted there.
  useEffect(() => {
    inside.picked = () => {
      const hand = handOf(file),
        fine = hand?.picked?.()
      if (fine) return { box: fine, always: true }
      const items = selected.map((id) => file.get(id)).filter((i) => !!i)
      if (kind === 'sheet' ? !items.some((i) => i.type === 'chart') : !items.length || items.every((i) => kind === 'doc' && i.type === 'text')) return
      const boxes = items.flatMap((i) => hand?.spot(i.id)?.box() ?? [])
      const box = around(boxes)
      return box ? { box, always: kind === 'doc' || kind === 'sheet', word: items.length > 1 ? items.length + ' items' : items[0].type } : undefined
    }
    return () => void (inside.picked = undefined)
  }, [file, selected])
  useEffect(() => {
    inside.room = () => handOf(file)?.room()
    inside.where = (s) => {
      const hand = handOf(file)
      if (!hand) return []
      const cells = s.cell && hand.part === s.part ? hand.cells?.(s.cell) : undefined
      if (s.cell) return cells ? [cells] : []
      return (s.ids ?? []).flatMap((id) => {
        const at = hand.spot(id)
        return at && (!at.part || at.part === hand.part) ? (at.box() ?? []) : []
      })
    }
    return () => void (inside.room = inside.where = undefined)
  }, [file])
  const waiting = useTop(file, 'suggestion').length + useTop(file, 'comment').filter((c) => !c.done).length
  useEffect(() => {
    if (part && kind !== 'doc' && !file.readOnly) keepPart(file.id, part)
  }, [file, part])
  const choose = useCallback((ids: string[]) => select((old) => (old.length === ids.length && old.every((v, i) => v === ids[i]) ? old : ids)), [])
  const turn = (to: 'props' | 'said') => {
    const next = card === to ? '' : to
    show(next)
    if (innerWidth >= 900) keep('props', next === 'props')
  }
  function reach(id: string) {
    choose(id ? [id] : [])
    let up = file.get(id)
    while (up?.in) up = file.get(up.in)
    if (up && up.type === moduleOf(kind).top) move(up.id)
    return up
  }
  // From the check: also comments, settings and single cells.
  const visit: Show = (id, cell) => {
    const item = file.get(id),
      said = item?.type === 'comment' || item?.type === 'suggestion'
    const up = reach(said ? String(item.on ?? '') : id)
    if (said) show('said')
    else if (!own && up && !up.in && settingsOf.includes(up.type)) show('props')
    else if (innerWidth < 900) show('')
    if (cell && up) point({ in: up.id, at: cell })
  }
  // From the search and from links of agents: the address names an item, or a cell after "!".
  const hash = useLocation({ select: (l) => l.hash })
  useEffect(() => {
    const [id, cell] = decodeURIComponent(hash).split('!')
    if (id && file.get(id)) visit(id, cell)
  }, [file, hash])
  useEffect(() => {
    if (file.readOnly) return
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return
      const k = e.key.toLowerCase()
      if ((k === 'z' || k === 'y') && !typing(e)) {
        e.preventDefault()
        const again = k === 'y' || e.shiftKey
        if (!(again ? file.redo() : file.undo())) toast.show('Nothing to ' + (again ? 'redo' : 'undo'))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [file])
  useGrounds(file)
  useNaming(file, title)
  const given: EditorProps = { file, part, openPart: move, selected, select: choose, brand, cell }
  return (
    <Place.Provider value={places}>
      <main className="w-main-area" data-kind={kind} data-card={card || undefined} data-own={own || undefined}>
        <Suspense fallback={<Opening />}>
          <Editor {...given} />
        </Suspense>
        <Crew file={file} openPart={move} />
        <div ref={atBar} className="w-tools" role="toolbar" aria-label="Tools" />
        <aside className="w-float" data-open={!!card} aria-label="Panel">
          <header>
            {!own && (
              <Button on={card === 'props'} onClick={() => turn('props')} tip="Properties">
                <SlidersHorizontal />
                <span>Properties</span>
              </Button>
            )}
            <Button on={card === 'said'} onClick={() => turn('said')} tip="Comments and history">
              <MessagesSquare />
              {own && <span>Comments</span>}
              {waiting > 0 && <i className="w-count">{waiting}</i>}
            </Button>
            <Button className="w-shut" onClick={() => show('')} tip="Close">
              <X />
            </Button>
          </header>
          {/* The properties stay in place, so an editor never loses what is in them. */}
          <div ref={atProps} className="w-props" hidden={card !== 'props'} />
          {card === 'props' && !file.readOnly && <Wear file={file} brand={brand} />}
          {card === 'said' && (
            <div className="w-props">
              <Activity
                file={file}
                name={name}
                selected={selected[0]}
                show={reach}
              />
            </div>
          )}
        </aside>
        <Toast />
        <Suspense fallback={null}>{over?.(visit)}</Suspense>
        {!file.readOnly && <PartPicker />}
      </main>
    </Place.Provider>
  )
}
function useWorkFile(id: string, shared = false) {
  const [file, set] = useState<WorkFile>(),
    [err, fail] = useState('')
  useEffect(() => {
    const f = new WorkFile(id, shared)
    let off = false
    fail('')
    f.open().then(
      () => !off && set(f),
      (e) => !off && fail(message(e)),
    )
    const warn = (e: BeforeUnloadEvent) => {
      if (f.waiting) e.preventDefault()
    }
    const hide = () => {
      if (document.hidden && f.waiting) void f.flush().catch(() => {})
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('visibilitychange', hide)
    return () => {
      off = true
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('visibilitychange', hide)
      f.close()
    }
  }, [id, shared])
  return [file, err] as const
}
function OpenFile({ a, id, part, brand, top, asked, done, current }: { current: { current?: WorkFile }; a: Account; id: string; part?: string; brand?: Brand; top: HTMLElement | null; asked?: string; done(): void }) {
  const [file, err] = useWorkFile(id)
  useEffect(() => {
    current.current = file
    return () => { current.current = undefined }
  }, [file, current])
  const move = useCallback((to: string) => shell.open?.(urlOf({ id, kind: 'doc' }, to)), [id])
  // Without a part in the address: the one that was open the last time.
  part ??= partOf(id)
  if (err)
    return (
      <div className="w-empty">
        <h1>This file cannot be opened</h1>
        <p>{err}</p>
        <a href="/app">Home</a>
      </div>
    )
  if (!file) return <Opening />
  const over = (show: Show) =>
    asked === 'fill' ? <Fill a={a} file={file} close={done} /> : asked === 'check' ? <Ready file={file} show={show} close={done} /> : null
  return (
    <FilesHere.Provider value={a}>
      <Editing file={file} title={a.projects.find((p) => p.id === id)?.name} name={a.user.name} part={part} move={move} brand={brand} top={top} over={over} />
      {top && <SaveState file={file} at={top} />}
    </FilesHere.Provider>
  )
}
const SaveState = ({ file, at }: { file: WorkFile; at: HTMLElement }) => createPortal(<Saving file={file} />, at)

const newCommands = (add: Add, folder?: string): Command[] => [
  ...kindList.map(({ kind, title, icon: Icon }) => ({ title: 'New ' + title.toLowerCase(), icon: <Icon />, run: () => add(kind, folder) })),
  { title: 'Recipes', icon: <ListOrdered />, run: () => go('/app/recipes') },
  { title: 'Library', icon: <LibraryBig />, run: () => go('/app/library') },
  { title: 'Settings', icon: <SlidersHorizontal />, run: () => go('/app/settings') },
]
// Everything under /app except the settings: projects at the left, the files of the
// open one as tabs, and the work on one card.
export function Shell(props: { a: Account; path: string; search: string }) {
  // The desktop app starts where it was closed. In a browser the address says where to go.
  const [resume, begun] = useState(() => {
    if (!desktop || props.path !== 'app' || sessionStorage.getItem('return-work')) return
    const last = lastPage(),
      file = last?.match(/^\/app\/(?:file|projects)\/([^/]+)/)?.[1]
    return last && last !== '/app' && (!file || props.a.projects.some((p) => p.id === file && !p.archived)) ? last : undefined
  })
  useEffect(() => {
    if (!resume) return
    begun(undefined)
    go(resume)
  }, [])
  return resume ? <Opening what="workspace" /> : <Room {...props} />
}
function Room({ a, path, search }: { a: Account; path: string; search: string }) {
  const [, view = '', id = '', part, board] = path.split('/')
  const blank = view === 'file' || view === 'projects' ? a.blankTabs?.find((p) => p.id === id) : undefined
  const saved = a
  a = useMemo(() => blank ? { ...saved, projects: [...saved.projects, blank] } : saved, [saved, blank])
  const open = view === 'file' || view === 'projects' ? a.projects.find((p) => p.id === id) : undefined
  const folder = open ? folderOf(a, open) : view === 'project' ? decodeURIComponent(id) : view === 'drafts' ? '' : undefined
  const [side, setSide] = useState(() => kept('side', true)),
    [dialog, ask] = useState<'' | 'project' | 'organization' | 'find'>(''),
    [act, on] = useState<{ what: Parameters<FileAct>[0]; file: Summary }>()
  const [top, atTop] = useState<HTMLElement | null>(null),
    [who, atWho] = useState<HTMLElement | null>(null)
  const [brand, load] = useState<Brand>()
  const [talking, talk] = useState(() => desktop && innerWidth >= 1180 && kept('agents')),
    [task, openTask] = useState(''),
    [float, lift] = useState(() => kept('agents-float'))
  const { tasks, there } = useDesk()
  const discuss = useCallback((on: boolean) => (talk(on), innerWidth >= 1180 && keep('agents', on)), [])
  const show = useCallback((id: string) => (openTask(id), discuss(true)), [])
  panel.open = () => discuss(true)
  panel.fresh = () => show('')
  // Files an agent made are not in the list yet, also the second and third of a task. The one
  // of a task the person started without a file opens by itself, so they see it grow.
  const asked = useRef<{ task: string; at: string }>(undefined)
  const strange = [...tasks.map((t) => t.file?.id), ...tasks.map((t) => t.at), ...there.map((v) => v.project)]
    .filter((id) => id && !a.projects.some((p) => p.id === id))
    .join()
  // Something made with the last breath of a task was never seen in it.
  const over = tasks.filter((t) => t.state !== 'working').length,
    ended = useRef(over)
  useEffect(() => {
    const more = over > ended.current
    ended.current = over
    if (strange || more) void loadAccount().catch(() => {})
  }, [strange, over])
  const made = tasks.find((t) => t.id === asked.current?.task)?.file
  useEffect(() => {
    if (!made || strange.includes(made.id)) return
    if (asked.current?.at === path) go(urlOf(made))
    asked.current = undefined
  }, [made?.id, strange])
  const root = useRef<HTMLDivElement>(null),
    picker = useRef<HTMLInputElement>(null),
    into = useRef('')
  const org = open?.org ?? orgOf(a)
  useEffect(() => {
    load(undefined)
    if (folder) api<Brand | null>('brand?org=' + encodeURIComponent(org) + '&folder=' + encodeURIComponent(folder)).then((b) => load(b ?? undefined), () => {})
  }, [folder, org])
  const title = open?.name ?? (folder === undefined ? '' : folder || 'Drafts')
  useEffect(() => {
    if (title) setTitle(title)
  }, [title, path])
  // An organization that is opened through a link becomes the one at the left.
  useEffect(() => {
    if (open && (open.org ?? '') !== orgOf(a)) {
      localStorage.setItem('current-org:' + a.user.email, open.org ?? '')
      shell.show?.({ ...a })
    }
  }, [open?.id])
  const flip = useCallback(() => {
    // On a small screen it opens over the work and nothing is remembered.
    if (innerWidth < 1180) return void root.current?.toggleAttribute('data-peek')
    setSide((v) => (keep('side', !v), !v))
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.key.toLowerCase() === 's' && !e.shiftKey) {
        e.preventDefault()
        return e.repeat ? undefined : save.current()
      }
      if (e.defaultPrevented) return
      if (e.shiftKey) {
        const spot = desktop && e.key.toLowerCase() === 'j' && quoted()
        if (!spot) return
        e.preventDefault()
        return mention(spot)
      }
      if (e.key.toLowerCase() === 'k') ask('find')
      else if (e.key.toLowerCase() === 'j' && roomy.current) talk((v) => (innerWidth >= 1180 && keep('agents', !v), !v))
      else if (e.key === '\\') flip()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const currentFile = useRef<WorkFile | undefined>(undefined)
  const flush = async (id: string) => {
    if (currentFile.current?.id === id) await currentFile.current.flush()
  }
  // Files save themselves. The keys everybody knows for it ask where a draft belongs, and
  // for any other file they say where it is.
  const save = useRef(() => {}),
    roomy = useRef(false)
  roomy.current = desktop && folder !== undefined
  save.current = () => {
    if (!open || act || dialog) return
    if (!folder) return on({ what: 'move', file: open })
    void flush(open.id).then(
      () => toast.show('Saved in ' + folder),
      (e) => toast.show(message(e)),
    )
  }
  const add: Add = (kind, where = folder ?? '') => {
    if (kind === 'template') return go('/app/library/templates' + (where ? '?folder=' + encodeURIComponent(where) : ''))
    if (kind === 'import') {
      into.current = where
      return picker.current!.click()
    }
    void (async () => {
      try {
        const p = await api<Project>('create', { temporary: true, name: firstName(kind, filesOf(saved, org).map((f) => f.name)), kind, folder: where, org })
        await loadAccount()
        go(urlOf(p))
      } catch (e) {
        toast.show(message(e))
      }
    })()
  }
  async function bring(list: File[]) {
    for (const one of list) {
      toast.show('Opening ' + one.name + '…')
      try {
        const { file, notes } = await bringIn(one, into.current, org)
        await loadAccount()
        go(urlOf(file))
        toast.show(notes.length ? notes.slice(0, 3).join(' ') : one.name + ' is open.')
      } catch (e) {
        toast.show(message(e))
      }
    }
  }
  const away = (e: ReactMouseEvent) => {
    const el = e.target as Element
    if (el.closest('a') || !el.closest('.w-side,.w-show')) root.current?.removeAttribute('data-peek')
  }
  const page = '/' + path
  useEffect(() => {
    sessionStorage.setItem('return-work', page)
    keepPlace(page, org, folder, open?.id)
    if (open && !folder) openDraft(org, open.id)
  }, [page, org, folder])
  // A design has an address of its own. Any other link to it still arrives there.
  const design = view === 'file' && open && (open.kind ?? 'design') === 'design'
  useEffect(() => {
    if (design) go('/app/projects/' + id + '/canvas')
  }, [design, id])
  let content: ReactNode
  if (design) content = <Opening />
  else if (view === 'file' && id) content = <OpenFile current={currentFile} key={id} a={a} id={id} part={part} brand={brand} top={top} asked={act?.file.id === id ? act.what : undefined} done={() => on(undefined)} />
  else if (view === 'projects' && id)
    content = (
      <div className="studio w-design">
        <Place.Provider value={{ props: null, tools: null, top, who, brand }}>
          <Workspace key={id + ((part || 'canvas') === 'canvas' ? '' : '/' + part)} account={a} id={id} view={part || 'canvas'} boardId={board} brand={brand} />
        </Place.Provider>
      </div>
    )
  else if (folder !== undefined) content = <ProjectPage key={folder} a={a} folder={folder} add={add} brand={brand} saved={load} />
  else if (view === 'recipes') content = <RecipesPage a={a} name={decodeURIComponent(id)} />
  else if (view === '') content = <Home a={a} add={add} project={() => ask('project')} />
  else if (view === 'library') content = <Library org={org} tab={id} />
  else
    content = (
      <div className="studio w-old">
        <Files key={path + search} a={a} overview={view === 'overview'} />
      </div>
    )
  // Preserve the conversation when switching between files. Project overviews
  // still show the conversations associated with that project.
  const agents = desktop && folder !== undefined && talking,
    elsewhere = !open && tasks.some((t) => t.id === task && (t.folder !== folder || t.org !== org))
  const toAgents = (seen: Seen[]) => desktop && <ToAgents open={talking} flip={() => discuss(!talking)} seen={seen} />
  return (
    <div className="work" ref={root} data-side={side ? '' : undefined} data-agents={agents ? (float ? 'float' : 'side') : undefined} onClick={away}>
      <Sidebar
        a={saved}
        page={page}
        folder={folder}
        find={() => ask('find')}
        make={() => ask('project')}
        found={() => ask('organization')}
        hide={flip}
        task={agents && !elsewhere ? task : ''}
        open={(t) => {
          show(t.id)
          // The conversation of another project brings its work along.
          if (t.folder !== folder) go(t.file && a.projects.some((p) => p.id === t.file!.id) ? urlOf(t.file) : resumeURL(a, t.folder))
        }}
      />
      {desktop && <ManageAgents />}
      <LibraryDialogs />
      {desktop && open && <Marker file={open.id} />}
      {desktop && open && <QuoteHere open={agents} />}
      {agents && <Agents a={a} folder={folder} file={open?.id} task={elsewhere ? '' : task} open={openTask} started={(t) => { if (!open) asked.current = { task: t.id, at: path }; openTask(t.id) }} close={() => discuss(false)} float={float} lift={(on) => (lift(on), keep('agents-float', on))} />}
      <div className="w-body" data-bare={folder === undefined || undefined}>
        <header className="w-top">
          <Button tip="Menu" className="w-show" onClick={flip}>
            <PanelLeft />
          </Button>
          {folder !== undefined && (
            <Tabs
              flush={flush}
              a={a}
              folder={folder}
              now={open?.id}
              add={add}
              agents={(seen) =>
                toAgents(seen) || (
                  <>
                    <span ref={atWho} className="w-slot w-here" />
                    <ToAgents seen={seen} />
                  </>
                )
              }
              act={(what, file) => {
                // These two work with the open file.
                if ((what === 'fill' || what === 'check') && file.id !== open?.id) go(urlOf(file))
                if (what === 'trash' && file.id === blank?.id) {
                  void flush(file.id).then(() => loadAccount()).then((latest) => {
                    on({ what, file: latest.projects.find((p) => p.id === file.id) ?? file })
                  }).catch((e) => toast.show(message(e)))
                  return
                }
                on({ what, file })
              }}
            />
          )}
          <span className="w-room" />
          <div ref={atTop} className="w-slot" />
          {open && view === 'file' && !desktop && (
            <Button className="w-share" onClick={() => on({ what: 'share', file: open })}>
              Share
            </Button>
          )}
        </header>
        <div
          className="w-card"
          onDragOver={(e) => {
            if (!open && e.dataTransfer.types.includes('Files')) e.preventDefault()
          }}
          onDrop={(e) => {
            if (open || !e.dataTransfer.files.length) return
            e.preventDefault()
            into.current = folder ?? ''
            void bring([...e.dataTransfer.files])
          }}
        >
          <Suspense fallback={<Opening what={view === 'projects' ? 'file' : 'page'} />}>{content}</Suspense>
        </div>
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept={accepts()}
        aria-label="Files from this computer"
        onChange={(e) => {
          const list = [...(e.target.files ?? [])]
          e.target.value = ''
          void bring(list)
        }}
      />
      {view !== 'file' && <Toast />}
      {(dialog === 'project' || dialog === 'organization') && <New a={a} what={dialog} close={() => ask('')} made={() => desktop && innerWidth >= 1180 && discuss(true)} />}
      {dialog === 'find' && <Finder a={a} commands={[...editorCommands.list, ...newCommands(add, folder)]} close={() => ask('')} />}
      {act?.what === 'share' && <Share a={a} file={act.file} close={() => on(undefined)} />}
      {act?.what === 'move' && <Save key={act.file.id} a={a} file={act.file} flush={() => flush(act.file.id)} close={() => on(undefined)} />}
      {act?.what === 'trash' && <Trash a={a} file={act.file} now={act.file.id === open?.id} close={() => on(undefined)} />}
    </div>
  )
}
// What a link opens.
export default function WorkView({ id }: { id: string }) {
  const [file, err] = useWorkFile(id, true)
  const [part, move] = useState<string>(),
    [top, atTop] = useState<HTMLElement | null>(null)
  return (
    <div className="work" data-shared="">
      <div className="w-body">
        <header className="w-top">
          <a href="/" className="w-logo" aria-label="Hyperflow">
            <Lockup />
          </a>
          <b className="w-title">{file?.about.name}</b>
          <span className="w-room" />
          <div ref={atTop} className="w-slot" />
        </header>
        <div className="w-card">{file ? <Editing file={file} name="Guest" part={part} move={move} top={top} /> : err ? <p className="w-empty">{err}</p> : <Opening />}</div>
      </div>
    </div>
  )
}
