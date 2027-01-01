import { useBlocker, useNavigate } from '@tanstack/react-router'
import { acknowledge, layoutChanges, mergeCanvas, reconcile } from './concurrent'
import { Notice, type Told } from './notice'
import { withTokens } from './tokens'
import { setOpen } from '../work/crew/there'
import { useEffect, useRef, useState } from 'react'
import { Download, History, Images, Plug, Plus, Settings2, Trash2 } from 'lucide-react'
import {
  ago,
  Failure,
  StudioLoader,
  api,
  Form,
  go,
  message,
  Modal,
  projectURL,
  loadAccount,
  listen,
} from './client'
import {
  fileUrl,
  homeOf,
  isImage,
  latest,
  type Account,
  type AgentSignal,
  type Project,
  type Board,
  type Asset,
} from './model'
import { Editor, download, type Mutate } from './editor'
import { Canvas } from './canvas'
import { FileConnections, NewKey } from './connections'
import { SidePage } from './settings'
import { Tour } from './tour'
import { imageSize } from './graphics'
import { keepPart, partOf } from '../work/spot'

const filePages = [
  ['assets', 'Assets', Images],
  ['agents', 'Connections', Plug],
  ['activity', 'Activity', History],
  ['trash', 'Trash', Trash2],
  ['settings', 'Settings', Settings2],
] as const
// Agents look around a lot. Only what they changed is worth a line.
const looking = /^(get|list|read|find|search|open|take|export)[ _]/i
// Who did what, newest first. The same step many times over is one line.
function Activity({ events }: { events: Project['events'] }) {
  const [shown, show] = useState(40)
  const rows: { who: string; what: string; at: number; times: number }[] = []
  let last = ''
  for (const { text, at } of [...events].sort((a, b) => b.at - a.at)) {
    // A change by an agent is in both lists.
    if (last === text + Math.round(at / 2000)) continue
    last = text + Math.round(at / 2000)
    const [first, name, ...rest] = text.split(' · ')
    const agent = first === 'Agent' && !!rest.length
    if (agent && looking.test(rest[0])) continue
    const step = (agent ? rest.join(' · ') : text).replaceAll('_', ' ')
    const what = step[0].toUpperCase() + step.slice(1),
      who = agent ? name : ''
    const before = rows.at(-1)
    if (before?.who === who && before.what === what) before.times++
    else rows.push({ who, what, at, times: 1 })
  }
  if (!rows.length) return <div className="f-empty">Nothing happened here yet.</div>
  return (
    <div className="setting-card">
      {rows.slice(0, shown).map((v, i) => (
        <div className="set-row set-slim" key={i}>
          <span>
            {v.what}
            {v.times > 1 && <em> × {v.times}</em>}
          </span>
          <small>{v.who || 'You'}</small>
          <time dateTime={new Date(v.at).toISOString()} title={new Date(v.at).toLocaleString()}>
            {ago(v.at)}
          </time>
        </div>
      ))}
      {rows.length > shown && (
        <div className="set-row">
          <span />
          <button className="f-button" onClick={() => show(shown + 100)}>
            Show more
          </button>
        </div>
      )}
    </div>
  )
}
export function Workspace({
  account,
  id,
  view,
  boardId,
  brand,
}: {
  account: Account
  id: string
  view: string
  boardId?: string
  brand?: import('../work/kind').Brand
}) {
  const [p, set] = useState<Project>(),
    [panel, open] = useState(''),
    [asset, select] = useState(''),
    [err, error] = useState(''),
    [q, search] = useState(''),
    [token, key] = useState(''),
    [busy, saving] = useState(false)
  const [following, follow] = useState('')
  // What happened to work that is on its way to the server.
  const [told, tell] = useState<Told>()
  const tries = useRef(0),
    again = useRef(0)
  const navigate = useNavigate()
  const navigation = useRef(0)
  async function switchPage(target: string, hash = '', automatic = false) {
    const request = ++navigation.current
    if (!automatic) follow('')
    try {
      if (pending.current || active.current) await flush()
      if (request !== navigation.current) return
      await navigate({
        to: '/$',
        params: { _splat: projectURL(id, 'canvas/' + target).slice(1) },
        hash,
        replace: automatic,
        resetScroll: false,
      })
    } catch (e) {
      error(message(e))
    }
  }
  const [agents, presence] = useState<AgentSignal[]>([])
  const [audit, log] = useState<Project['events']>([])
  useEffect(() => {
    if (view === 'activity')
      api<Project['events']>('audit/' + id)
        .then(log)
        .catch((e) => error(message(e)))
  }, [id, view])

  const [user, refresh] = useState(account)
  useEffect(() => refresh(account), [account])
  const remote = useRef(0)
  const current = useRef<Project | null>(null),
    pending = useRef<Board | null>(null),
    active = useRef<Promise<void> | null>(null),
    queuedAt = useRef(0),
    timer = useRef(0)
  useEffect(() => {
    api<Project>('project/' + id)
      .then((v) => {
        current.current = v
        set(v)
        const selected = new URLSearchParams(location.search).get('asset')
        if (
          selected &&
          v.assets.some(
            (a) =>
              !a.deleted &&
              a.id === selected &&
              (view !== 'canvas' || isImage(a.kind)),
          )
        )
          edit(selected)
      })
      .catch((e) => error(message(e)))
    function reconnect() {
      if (pending.current) save()
    }
    function follow(e: MouseEvent) {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        (!active.current && !pending.current)
      )
        return
      const link = (e.target as HTMLElement).closest<HTMLAnchorElement>(
        'a[href]',
      )
      if (
        !link ||
        link.hasAttribute('download') ||
        link.origin !== location.origin
      )
        return
      e.preventDefault()
      flush()
        .then(() => go(link.href))
        .catch(kept)
    }
    const hide = () => {
      if (document.hidden) reconnect()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('online', reconnect)
    document.addEventListener('click', follow)
    function warn(e: BeforeUnloadEvent) {
      if (pending.current || active.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('online', reconnect)
      document.removeEventListener('click', follow)
    }
  }, [id])
  function close() {
    open('')
    select('')
  }
  function edit(a: string) {
    select(a)
    open('Review')
  }
  useEffect(() => {
    if (view !== 'canvas') return
    let disposed = false,
      pressed = false,
      loading = false,
      wanted = 0,
      retry = 0
    // Layers and the signals about them take separate ways here and an agent
    // can save several times in between. A signal waits for its own version, so
    // no layer shows before its cursor or the other way around.
    let incoming: AgentSignal[] = []
    type Signal = Pick<AgentSignal, 'page' | 'targets'>
    const clocks = new Map<
      string,
      {
        event: number
        start: number
        shown: Signal
        waiting: (Signal & { version: number })[]
      }
    >()
    function publish() {
      const version = current.current?.version
      if (disposed || version === undefined) return
      presence(
        incoming.map((agent) => {
          const clock = clocks.get(agent.id)!
          const ready = clock.waiting.filter((s) => s.version <= version)
          if (ready.length) {
            const { page } = ready.at(-1)!
            clock.waiting = clock.waiting.filter((s) => s.version > version)
            clock.start = Math.max(Date.now(), clock.start + 1)
            clock.shown = {
              page,
              targets: ready
                .filter((s) => s.page === page)
                .flatMap((s) => s.targets),
            }
          }
          return { ...agent, at: clock.start, ...clock.shown }
        }),
      )
    }
    let heard = () => {}
    const down = () => {
      pressed = true
    }
    const up = () => {
      pressed = false
    }
    const blocked = () =>
      pressed ||
      pending.current ||
      active.current ||
      document.activeElement?.matches(
        'textarea,input:not([type=checkbox]),[contenteditable=true]',
      )
    async function receive() {
      clearTimeout(retry)
      if (disposed || loading) return
      if (current.current && current.current.version >= wanted) {
        publish()
        return
      }
      if (!current.current || blocked()) {
        retry = window.setTimeout(receive, 240)
        return
      }
      loading = true
      try {
        const latest = await api<Project>('project/' + id)
        // Newer than the last signal: that one is still on its way.
        if (latest.version > wanted)
          await new Promise<void>((done) => {
            heard = done
            setTimeout(done, 150)
          })
        if (
          !disposed &&
          !blocked() &&
          latest.version > current.current.version
        ) {
          current.current = latest
          remote.current = latest.version
          set(latest)
          publish()
        }
      } catch (e) {
        if (!disposed) error(message(e))
        wanted = 0
      } finally {
        loading = false
        if (!disposed && current.current.version < wanted)
          retry = window.setTimeout(receive, 240)
      }
    }
    const stop = listen('live/' + id, (data: { version: number; agents: AgentSignal[] }) => {
      incoming = data.agents
      for (const a of incoming) {
        const clock = clocks.get(a.id) ?? {
          event: 0,
          start: 0,
          shown: { page: a.page, targets: [] },
          waiting: [],
        }
        clocks.set(a.id, clock)
        if (clock.event === a.at) continue
        clock.event = a.at
        clock.waiting.push({
          version: data.version,
          page: a.page,
          targets: a.targets,
        })
      }
      wanted = data.version
      heard()
      if (!current.current)
        presence(incoming.map((a) => ({ ...a, targets: [] })))
      void receive()
    }, () => presence([]))
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    window.addEventListener('blur', up)
    return () => {
      disposed = true
      stop()
      clearTimeout(retry)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      window.removeEventListener('blur', up)
    }
  }, [view, id])
  function both(base: Board, local: Board, latest: Board) {
    const { board, both, gone } = reconcile(base, local, latest)
    if (both || gone)
      merged.current = {
        kind: 'merged',
        title: both ? 'Merged with changes made elsewhere' : 'A layer you changed was deleted elsewhere',
        text: both ? 'You and someone else changed the same layer. Where you both did, yours stays.' : undefined,
      }
    return board
  }
  const merged = useRef<Told | undefined>(undefined)
  // Work that could not be saved stays in this tab and is sent again by itself.
  function kept(e: unknown) {
    const status = e instanceof Failure ? e.status : 0
    const offline = !navigator.onLine || e instanceof TypeError
    if (offline || status >= 500 || status === 409 || status === 429) {
      tell({
        kind: 'waiting',
        title: offline ? 'No connection' : 'Not saved yet',
        text: 'Your changes are safe in this tab and will be saved by themselves.',
      })
      clearTimeout(again.current)
      again.current = window.setTimeout(save, Math.min(20000, 2000 * 2 ** tries.current++))
    } else tell({ kind: 'stopped', title: 'This change was not saved', text: message(e) })
  }
  function save() {
    clearTimeout(again.current)
    flush()
      .then(() => {
        tries.current = 0
        tell(merged.current)
        merged.current = undefined
      })
      .catch(kept)
  }
  useEffect(() => () => clearTimeout(again.current), [])
  function flush(): Promise<void> {
    clearTimeout(timer.current)
    if (active.current) return active.current
    if (!pending.current) return Promise.resolve()
    const run = async () => {
      while (pending.current) {
        const board = pending.current
        queuedAt.current = 0
        pending.current = null
        try {
          const base = current.current!
          const saved = base.boards.find((v) => v.id === board.id)
          if (!saved) throw Error('Page unavailable.')
          const prior = withTokens(saved, base.tokens, base.themes)
          // Camera positions are per tab. A late response cannot move other viewers.
          const local = { ...board, x: prior.x, y: prior.y, zoom: prior.zoom }
          let candidate = local,
            against = base,
            original = prior,
            version = base.version,
            v: Project
          for (let attempt = 0; ; attempt++) {
            try {
              const reply = await api<Parameters<typeof acknowledge>[2]>('layout', {
                ...layoutChanges(original, candidate),
                project: id,
                version,
              })
              v = acknowledge(against, candidate, reply)
              break
            } catch (e) {
              const conflict = e instanceof Failure && e.status === 409
              const transient =
                e instanceof TypeError ||
                (e instanceof Failure && e.status >= 500)
              // An agent can save many times a second, so conflicts get longer.
              if (
                attempt >= (conflict ? 12 : 3) ||
                (!conflict && !transient) ||
                !navigator.onLine
              )
                throw e
              await new Promise((resolve) =>
                setTimeout(resolve, conflict ? Math.min(600, 70 * 2 ** attempt) * (0.6 + Math.random() * 0.4) : 350 * 2 ** attempt),
              )
              const fresh = await api<Project>('project/' + id)
              const found = fresh.boards.find((b) => b.id === board.id)
              if (fresh.archived || !found) throw e
              const latest = withTokens(found, fresh.tokens, fresh.themes)
              if (JSON.stringify(latest) === JSON.stringify(candidate)) {
                v = fresh
                break
              }
              candidate = mergeCanvas(prior, local, latest) ?? both(prior, local, latest)
              against = fresh
              original = latest
              version = fresh.version
            }
          }
          if (version !== base.version) {
            const latest = withTokens(
              v.boards.find((b) => b.id === board.id)!,
              v.tokens,
              v.themes,
            )
            // A following gesture is based on the local edit just acknowledged.
            if (pending.current)
              pending.current = mergeCanvas(local, pending.current, latest) ?? both(local, pending.current, latest)
            remote.current = v.version
          }
          current.current = v
          if (!pending.current) set(v)
        } catch (e) {
          pending.current ??= board
          throw e
        }
      }
    }
    active.current = run().finally(() => {
      active.current = null
      saving(false)
    })
    return active.current
  }
  useBlocker({
    enableBeforeUnload: false,
    shouldBlockFn: async ({ action }) => {
      if (action === 'BACK' || action === 'FORWARD' || action === 'GO')
        follow('')
      if (!pending.current && !active.current) return false
      try {
        await flush()
        return false
      } catch (e) {
        kept(e)
        return true
      }
    },
  })
  function schedule(board: Board) {
    queuedAt.current ||= Date.now()
    pending.current = board
    saving(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(
      save,
      Math.max(0, Math.min(320, 1500 - (Date.now() - queuedAt.current))),
    )
  }
  async function mutate(action: string, data: Record<string, unknown> = {}) {
    await flush()
    const input = { ...data, project: id, version: current.current!.version }
    if (action === 'export') {
      const res = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      })
      if (!res.ok) throw Error((await res.json()).message)
      download(await res.blob(), 'product-kit.zip')
      close()
      return undefined
    }
    const send = () =>
      api<Project | { token: string; project: Project }>(action, input)
    const response = await send().catch(async (e) => {
      // Only rebase explicit membership changes. Never retry a visibility
      // change against a file moved to another workspace in the meantime.
      if (
        action !== 'access' ||
        !data.viewer ||
        !(e instanceof Failure) ||
        e.status !== 409
      )
        throw e
      const latest = await api<Project>('project/' + id)
      if (
        latest.archived ||
        latest.org !== current.current?.org ||
        pending.current ||
        active.current
      )
        throw e
      input.version = latest.version
      return send()
    })
    const next = 'token' in response ? response.project : response
    if (
      next.version > input.version + 1 ||
      current.current!.version < input.version
    )
      remote.current = next.version
    current.current = next
    set(next)
    error('')
    close()
    if ('token' in response) key(response.token)

    if (action === 'archive') {
      await loadAccount().catch(() => undefined)
      go('/app')
    }
    if (action === 'board') await switchPage(next.boards.at(-1)!.id)
    if (['grant', 'revoke'].includes(action))
      refresh(await loadAccount())
    return next
  }
  useEffect(() => setOpen({ id, agents }), [id, agents])
  useEffect(() => () => setOpen(), [])
  const participant = agents.find((a) => a.id === following)
  useEffect(() => {
    if (!following) return
    if (!participant) {
      follow('')
      return
    }
    const target = participant.page
    if (
      !target ||
      !p?.boards.some((b) => b.id === target && b.mode !== 'paper') ||
      target === boardId ||
      busy ||
      pending.current ||
      active.current
    )
      return
    void switchPage(target, '', true)
  }, [participant, following, p, busy, id, boardId])
  if (!p && !err) return <StudioLoader label="Loading file data…" />
  if (!p)
    return (
      <div className="empty">
        <h1>This file cannot be opened</h1>
        <p>{err}</p>
        <a className="f-button" href="/app">
          Home
        </a>
      </div>
    )
  const boards = p.boards.filter((b) => b.mode !== 'paper')
  const newPage = () =>
    mutate('board', {
      name: 'Page ' + (boards.length + 1),
      mode: 'canvas',
    }).catch((e) => error(message(e)))
  if (!boards.length && !p.archived)
    return (
      <div className="empty">
        <a href="/app">Home</a>
        <button className="primary" onClick={newPage}>
          Add canvas
        </button>
        {err}
      </div>
    )
  const from = boardId || new URLSearchParams(location.search).get('page') || partOf(id)
  const board = withTokens(
    boards.find((b) => b.id === from) || boards[0] || p.boards[0],
    p.tokens,
    p.themes,
  )
  if (view === 'canvas' && board) keepPart(id, board.id)
  const a = p.assets.find((a) => a.id === asset)
  const approved = p.assets.filter((a) => a.approved && !a.deleted)
  const visible = p.assets.filter(
    (a) =>
      a.deleted === (view === 'trash') &&
      (view !== 'assets' || isImage(a.kind)) &&
      (view !== 'brand' ||
        ['Logo', 'Brand kit', 'Design tokens'].includes(a.kind)) &&
      (view !== 'documents' || !isImage(a.kind)) &&
      [a.title, a.folder, a.tags, a.kind]
        .join(' ')
        .toLowerCase()
        .includes(q.toLowerCase()),
  )
  const path = (v: string) =>
    projectURL(
      id,
      v === 'canvas'
        ? 'canvas/' + board.id
        : v + (v.includes('/') ? '' : '?page=' + board.id),
    )
  async function place(a: Asset, pin?: string) {
    const file = (a.versions.find((v) => v.id === pin) || latest(a)).file
    const size = file ? await imageSize(fileUrl(file)) : { w: 316, h: 238 }
    await flush()
    const b = current.current!.boards.find((b) => b.id === board.id)!
    if (b.mode === 'paper') throw Error('Switch to a canvas first.')
    await mutate('layout', {
      board: {
        ...b,
        items: [
          ...b.items,
          {
            id: crypto.randomUUID(),
            asset: a.id,
            pin,
            x: (62 - b.x) / b.zoom,
            y: (108 - b.y) / b.zoom,
            ...size,
          },
        ],
      },
    })
    if (view !== 'canvas') go(path('canvas/' + b.id))
  }
  async function removePage(target: string) {
    await flush()
    const index = boards.findIndex((b) => b.id === target)
    const next = boards[index ? index - 1 : 1]
    if (!next) throw Error('A file needs at least one page.')
    // Leave the page first so nothing can save onto it after deletion.
    if (target === board.id) await switchPage(next.id)
    try {
      await mutate('removeBoard', { board: target })
    } catch (e) {
      error(message(e))
      throw e
    }
  }
  const canvas = view === 'canvas'
  return (
    <div className="project">
      {told ? (
        <Notice
          told={told}
          retry={told.kind === 'merged' ? undefined : save}
          copy={
            pending.current && told.kind === 'stopped'
              ? () => download(new Blob([JSON.stringify(pending.current)]), 'layout.json')
              : undefined
          }
          close={told.kind === 'merged' ? () => tell(undefined) : undefined}
        />
      ) : (
        err && <Notice told={{ kind: 'problem', title: err }} close={() => error('')} />
      )}
      {p.archived ? (
        <div className="empty">
          <h1>{p.name} is in the trash</h1>
          <p>Restore it to open its pages again.</p>
          <Form action="Restore file" submit={() => mutate('archive')} />
          <a className="textlink" href="/app">
            Home
          </a>
        </div>
      ) : canvas ? (
        <>
        <Tour a={account} page="canvas" />
        <Canvas
          remoteVersion={remote.current}
          agents={agents}
          following={following}
          follow={follow}
          key={board.id}
          project={{
            ...p,
            boards,
            assets: p.assets.filter((a) => isImage(a.kind)),
          }}
          mutate={mutate}
          memberCount={
            1 + account.members.filter((v) => v.org === (p.org || '')).length
          }
          photo={account.profile?.photo}
          email={account.user.email}
          people={[
            { name: account.user.name, email: account.user.email },
            ...account.members.filter((v) => v.org === (p.org || '')),
            ...(p.viewers || []).map((email) => ({ email, name: email })),
          ]}
          owner={account.user.name}
          brand={brand}
          home={homeOf(account)}
          status={busy ? 'Saving…' : pending.current ? 'Unsaved' : 'Saved'}
          board={board}
          switchPage={switchPage}
          save={schedule}
          open={(s) => (s === 'New page' ? newPage() : open(s))}
          edit={edit}
          removePage={removePage}
        />
        </>
      ) : (
        <SidePage
          back={{ label: 'Back to canvas', href: path('canvas') }}
          title={<span>{p.name}</span>}
          wide={!['activity', 'settings', 'agents', 'context'].includes(view)}
          groups={[
            {
              links: filePages.map(([key, label, icon]) => ({
                label,
                icon,
                href: path(key),
                current: view === key,
              })),
            },
          ]}
        >
          <div className="page-head">
            <h1>{filePages.find(([key]) => key === view)?.[1] ?? view[0].toUpperCase() + view.slice(1)}</h1>
            {['assets', 'documents', 'brand'].includes(view) && (
              <>
                {!!approved.length && (
                  <button className="f-button" onClick={() => open('Export kit')}>
                    <Download />
                    Export approved
                  </button>
                )}
                <button className="f-button primary" onClick={() => open('Import image')}>
                  <Plus />
                  Import image
                </button>
              </>
            )}
          </div>
          {view === 'context' ? (
            <div className="setting-card">
              <Form
                action="Confirm context"
                submit={(d) => mutate('context', Object.fromEntries(d))}
              >
                <label className="set-row set-tall">
                  Brief and decisions
                  <textarea rows={15} name="context" defaultValue={p.context} />
                </label>
                <small>
                  Included in product kits and shared with agents you allow it.
                </small>
              </Form>
            </div>
          ) : view === 'activity' ? (
            <Activity events={[...p.events, ...audit]} />
          ) : view === 'settings' ? (
            <>
              <div className="setting-card">
                <Form
                  action="Save name"
                  submit={(d) => mutate('rename', Object.fromEntries(d))}
                >
                  <label className="set-row">
                    File name
                    <input name="name" maxLength={100} required defaultValue={p.name} />
                  </label>
                </Form>
              </div>
              <h2>Trash</h2>
              <div className="setting-card">
                <div className="set-row">
                  <span>
                    Move this file to the trash
                    <small>
                      Its public link, invitations and agent keys stop working.
                      You can restore the file later.
                    </small>
                  </span>
                  <button className="f-button" onClick={() => open('Move to trash')}>
                    Move to trash
                  </button>
                </div>
              </div>
            </>
          ) : view === 'agents' ? (
            <>
              <FileConnections
                p={p}
                boards={boards}
                grants={user.grants.filter((g) => g.project === id)}
                mutate={mutate}
              />
              {token && (
                <NewKey token={token} back={path('canvas')} close={() => key('')} />
              )}
            </>
          ) : (
            <>
              {(!!visible.length || !!q) && (
                <input
                  type="search"
                  className="page-search"
                  placeholder={view === 'trash' ? 'Search the trash' : 'Search by name, type or tag'}
                  aria-label="Search assets"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
              )}
              <div className="asset-grid">
                {visible.map((a) => {
                  const r = latest(a)
                  return (
                    <div className="asset-card" key={a.id}>
                      <button disabled={a.deleted} onClick={() => edit(a.id)}>
                        <span>
                          {r.file ? <img alt="" loading="lazy" src={fileUrl(r.file)} /> : a.kind}
                        </span>
                        <b>{a.title}</b>
                      </button>
                      <small>
                        {[
                          a.kind === 'Logo' && r.vector ? 'Icon' : a.kind,
                          a.versions.length > 1 && a.versions.length + ' versions',
                          r.id === a.approved && 'Approved',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                      {a.deleted && (
                        <Form action="Restore" submit={() => mutate('trash', { asset: a.id })} />
                      )}
                    </div>
                  )
                })}
              </div>
              {!visible.length && (
                <div className="f-empty">
                  {q
                    ? 'Nothing matches “' + q + '”.'
                    : view === 'trash'
                      ? 'Pictures and icons you delete from this file wait here.'
                      : 'Pictures and icons of this file show up here.'}
                </div>
              )}
            </>
          )}
        </SidePage>
      )}
      {panel && (
        <Modal title={a?.title || panel} close={close}>
          {panel === 'Move to trash' ? (
            <Form
              action="Move to trash"
              cancel={close}
              submit={() => mutate('archive')}
            >
              <p>
                {p.name} · Its public link, invitations and agent keys stop
                working. You can restore the file from Trash in All files.
              </p>
            </Form>
          ) : panel === 'Image library' ? (
            <div className="u-stack">
              <p>Place an imported image on {board.name}.</p>
              {p.assets
                .filter((a) => !a.deleted && isImage(a.kind))
                .map((a) => (
                  <div className="u-row" key={a.id}>
                    <button onClick={() => edit(a.id)}>{a.title} ↗</button>
                    <Form action="Place" submit={() => place(a)} />
                  </div>
                ))}
              <button onClick={() => open('Import image')}>Import image</button>
            </div>
          ) : panel === 'Export kit' ? (
            approved.length ? (
              <Form
                action="Download ZIP"
                submit={(d) => mutate('export', { assets: d.getAll('assets') })}
              >
                <p>
                  Includes confirmed context, manifest and selected approved
                  revisions.
                </p>
                {approved.map((a) => (
                  <label className="inline" key={a.id}>
                    <input
                      type="checkbox"
                      name="assets"
                      value={a.id}
                      defaultChecked
                    />
                    {a.title} · v
                    {a.versions.findIndex((r) => r.id === a.approved) + 1}
                  </label>
                ))}
              </Form>
            ) : (
              <p>Open a file and approve a version to include it in a kit.</p>
            )
          ) : (
            <Editor
              a={a}
              boardId={canvas ? board.id : undefined}
              mutate={mutate}
              placements={p.boards.reduce(
                (n, b) => n + b.items.filter((i) => i.asset === a?.id).length,
                0,
              )}
              assets={p.assets}
              place={(pin) => place(a!, pin)}
            />
          )}
        </Modal>
      )}
    </div>
  )
}
