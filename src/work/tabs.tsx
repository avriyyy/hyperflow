import { desktop } from './desktop'
import { keep, keepChoice } from '../library/keep'
import { Flowy } from './crew/flowy'
import { says, settled } from './crew/mood'
import { busy, Says } from './crew/says'
import { setTitleWords, useThere, type Seen } from './crew/there'
import { ChevronDown, Copy, Ellipsis, FolderInput, LayoutGrid, LayoutTemplate, ListChecks, Pencil, Plug, Plus, Share2, TableProperties, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { api, go, loadAccount, message, shell } from '../studio/client'
import type { Account, Project, Summary } from '../studio/model'
import { about, kindList, urlOf } from './kinds'
import { useDesk } from './desk'
import type { FileKind } from './model'
import { Button, Menu, toast, type Choice } from './parts'
import { rename as renameFile } from './naming'
import { orgOf, projectURL, tabsOf } from './places'
import { openDraft, openDrafts, setDrafts } from './spot'

export type FileAct = (act: 'share' | 'move' | 'trash' | 'fill' | 'check', file: Summary) => void

// What the plus offers: the six kinds, and files from this computer.
export const kindChoices: Choice[] = [
  ...kindList.map(({ kind, title, hint, icon: Icon }) => ({ value: kind as string, label: title, icon: <Icon />, about: hint })),
  '-',
  { value: 'template', label: 'From a template', icon: <LayoutTemplate /> },
  { value: 'import', label: 'From this computer…', icon: <Upload />, about: 'Word, Excel, PowerPoint, draw.io and more' },
]
export function AddMenu({ add, button, at, close }: { add(kind: FileKind | 'import' | 'template'): void; button?: (open: () => void) => React.ReactNode; at?: { x: number; y: number }; close?: () => void }) {
  return <Menu label="Add to this project" options={kindChoices} pick={(v) => add(v as Parameters<typeof add>[0])} button={button} at={at} close={close} />
}

// Keep a steady tint only while the agent is working in this file.
const tint = (who?: Seen) => who && busy(who) ? { 'data-tint': who.mood, style: { '--crew': who.color } as CSSProperties } : undefined

function Switcher({ folder, list, now, who, add, more }: { who?: Seen; folder: string; list: Summary[]; now?: string; add(kind: FileKind | 'import' | 'template'): void; more(file: Summary, at: { x: number; y: number }): void }) {
  const open = list.find((f) => f.id === now),
    Icon = about(open?.kind).icon
  const [adds, adding] = useState<{ x: number; y: number }>()
  const at = useRef<HTMLSpanElement>(null)
  const below = () => {
    const r = at.current!.getBoundingClientRect()
    return { x: r.left, y: r.bottom + 4 }
  }
  return (
    <span className="w-current" ref={at} {...tint(who)}>
      <Menu
        label="Files of this project"
        value={now ?? ''}
        options={[
          { value: '', label: folder || 'Drafts', about: 'Overview', icon: <LayoutGrid /> },
          ...list.map((f) => {
            const Icon = about(f.kind).icon
            return { value: f.id, label: f.name, icon: <Icon /> }
          }),
          '-',
          { value: '+', label: 'Add a file…', icon: <Plus /> },
          ...(open ? [{ value: '…', label: 'Rename, share, move…', icon: <Ellipsis /> }] : []),
        ]}
        pick={(id) => {
          if (id === '+') adding(below())
          else if (id === '…') more(open!, below())
          else go(id ? urlOf(list.find((f) => f.id === id)!) : projectURL(folder))
        }}
        button={(show) => (
          <Button tip="Files of this project" onClick={show}>
            {open && <Icon />}
            <span>{open?.name ?? (folder || 'Drafts')}</span>
            <ChevronDown />
          </Button>
        )}
      />
      {adds && <AddMenu add={add} at={adds} close={() => adding(undefined)} />}
    </span>
  )
}

// The way to the panel for agents. Each agent at work here has its face in it.
// Without the panel it leads to the agents that are connected.
export function ToAgents({ open, flip, seen = [] }: { open?: boolean; flip?(): void; seen?: Seen[] }) {
  const { tasks } = useDesk()
  const asks = tasks.filter((t) => t.state === 'asking').length,
    live = tasks.find((t) => t.state === 'asking') ?? tasks.find((t) => t.state === 'working')
  return (
    <Button
      tip={asks ? `Agents, ${asks} waiting for you` : 'Agents'}
      keys={flip && 'Ctrl J'}
      className="w-to-agents"
      aria-expanded={open}
      onClick={flip ?? (() => go('/app/settings/agents'))}
    >
      {seen.length ? (
        seen.slice(0, 3).map((a) => (
          <i key={a.id} data-agent={a.id}>
            <Flowy mood={a.mood} size={20} ink={a.color} />
          </i>
        ))
      ) : (
        <Flowy mood={asks ? 'ask' : live ? 'think' : 'hello'} size={20} still={!live} ink={live?.color} />
      )}
      {!!asks && <i className="w-dot">{asks}</i>}
    </Button>
  )
}
// The files of a project along the top, whatever kind they are. Dragging one moves it,
// a double click renames it.
export function Tabs({ a, folder, now, add, act, flush, agents }: { agents(seen: Seen[]): ReactNode; flush(file: string): Promise<void>; a: Account; folder: string; now?: string; add(kind: FileKind | 'import' | 'template'): void; act: FileAct }) {
  const org = a.projects.find((p) => p.id === now)?.org ?? undefined
  const where = org ?? orgOf(a)
  const [kept, keepOpen] = useState(() => openDrafts(where))
  const there = useThere((id) => a.projects.find((p) => p.id === id)?.kind ?? 'design'),
    mine = now ? there.get(now) : undefined
  const every = tabsOf(a, folder, org),
    stand = (f: Summary) => kept.indexOf(f.id) + 1 || 99
  // The one an agent works in shows up by itself.
  const files = folder ? every : every.filter((f) => f.id === now || kept.includes(f.id) || there.get(f.id)).sort((x, y) => stand(x) - stand(y))
  useEffect(() => {
    if (folder) return
    if (now) openDraft(where, now)
    keepOpen(openDrafts(where))
  }, [folder, now, where])
  const [order, sort] = useState<string[]>(),
    [naming, name] = useState(''),
    [menu, point] = useState<{ x: number; y: number; file: Summary }>()
  const strip = useRef<HTMLDivElement>(null),
    drag = useRef<{ id: string; x: number; moved: boolean }>(undefined),
    // The click that ends a drag opens nothing.
    dragged = useRef(false)
  const { tasks } = useDesk()
  // Everybody at work in this project, the open file first, each agent once.
  const crew: Seen[] = []
  for (const s of [mine, ...files.map((f) => there.get(f.id))]) if (s && !crew.some((c) => c.id === s.id)) crew.push(s)
  // A task that has not opened a file yet is thought about.
  for (const t of tasks) {
    const id = t.agent?.id ?? t.id
    if (t.state === 'working' && t.folder === folder && !crew.some((c) => c.id === id))
      crew.push({ id, name: t.agent?.name ?? '', color: t.color, project: '', action: '', at: t.changed, mood: 'think' })
  }
  const talks = mine && mine.mood !== 'wait' ? mine : (crew.find((a) => a.mood === 'ask') ?? crew.find((a) => a.mood !== 'wait'))
  const saying = mine ? says[mine.mood] + (settled(mine.mood) ? '' : '…') : ''
  useEffect(() => {
    setTitleWords(saying)
  }, [saying])
  useEffect(() => () => setTitleWords(''), [])
  useEffect(() => {
    keep.flush = flush
  })
  const list = order ? order.map((id) => files.find((f) => f.id === id)).filter((f) => !!f) : files
  useEffect(() => {
    const el = strip.current
    if (!el) return
    // The buttons of an editor arrive later and take room from the tabs.
    const seen = new ResizeObserver(() => el.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    seen.observe(el)
    return () => seen.disconnect()
  }, [now, files.length])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const n = Number(e.key)
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !(n >= 1 && n <= 9)) return
      const to = n === 9 ? list.at(-1) : list[n - 1]
      if (!to) return
      e.preventDefault()
      go(urlOf(to))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function rename(f: Summary, to: string) {
    name('')
    to = to.trim()
    if (!to || to === f.name) return
    try {
      await renameFile(f, to)
    } catch (e) {
      toast.show(message(e))
    }
  }
  // Only takes the tab away. The draft is still under Drafts.
  function shut(f: Summary) {
    const at = list.indexOf(f),
      next = list[at + 1] ?? list[at - 1]
    setDrafts(where, kept.filter((id) => id !== f.id))
    if (f.id === now) go(next ? urlOf(next) : projectURL(folder))
    else keepOpen(openDrafts(where))
  }
  async function pick(what: string, f: Summary) {
    if (what === 'close') return shut(f)
    if (what === 'rename') return name(f.id)
    if (what === 'agents') return go('/app/projects/' + f.id + '/agents')
    if (what === 'format-template') return keep.open({ ...f, format: true })
    if (what === 'keep') return keep.open(f)
    if (what === 'copy')
      try {
        const p = await api<Project>('duplicate', { project: f.id })
        await loadAccount()
        go(urlOf(p))
      } catch (e) {
        toast.show(message(e))
      }
    else act(what as 'share', f)
  }
  function along(x: number) {
    const d = drag.current
    if (!d || (!d.moved && Math.abs(x - d.x) < 6)) return
    d.moved = true
    const ids = list.map((f) => f.id)
    const boxes = [...strip.current!.querySelectorAll<HTMLElement>('[data-tab]')]
    const from = ids.indexOf(d.id)
    let to = boxes.findIndex((b) => {
      const r = b.getBoundingClientRect()
      return x < r.left + r.width / 2
    })
    if (to < 0) to = ids.length
    if (to > from) to--
    if (to === from) return
    ids.splice(to, 0, ...ids.splice(from, 1))
    sort(ids)
  }
  async function drop() {
    const d = drag.current
    drag.current = undefined
    if (!d?.moved) return
    dragged.current = true
    setTimeout(() => (dragged.current = false))
    if (!order) return
    if (!folder) {
      setDrafts(where, order)
      keepOpen(order)
      return sort(undefined)
    }
    // The new order shows at once and the server hears about it afterwards.
    shell.show?.({ ...a, projects: a.projects.map((p) => (order.includes(p.id) ? { ...p, place: order.indexOf(p.id) } : p)) })
    sort(undefined)
    await api('tabs', { files: order }).catch((e) => toast.show(message(e)))
  }
  return (
    <div className="w-tabs" data-naming={naming || undefined}>
      <a className="w-tab w-home" href={projectURL(folder)} data-on={now ? undefined : ''} aria-current={now ? undefined : 'page'} aria-label={(folder || 'Drafts') + ', overview'} title="Overview">
        <LayoutGrid />
      </a>
      <span className="w-crew">
        {agents(crew)}
        {talks && <Says key={talks.id} who={talks} />}
      </span>
      <div
        ref={strip}
        className="w-strip"
        onPointerMove={(e) => along(e.clientX)}
        onPointerUp={() => void drop()}
        onPointerCancel={() => {
          drag.current = undefined
          sort(undefined)
        }}
        onClickCapture={(e) => {
          if (!dragged.current) return
          dragged.current = false
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        {list.map((f) => {
          const Icon = about(f.kind).icon,
            on = f.id === now,
            who = there.get(f.id)
          return (
            <span
              key={f.id}
              data-tab={f.id}
              className="w-tab"
              data-on={on ? '' : undefined}
              {...tint(who)}
              onContextMenu={(e) => {
                e.preventDefault()
                point({ x: e.clientX, y: e.clientY, file: f })
              }}
              onAuxClick={(e) => {
                if (e.button !== 1 || folder) return
                e.preventDefault()
                shut(f)
              }}
              onPointerDown={(e) => {
                if (e.button || naming || (e.target as Element).closest('button')) return
                drag.current = { id: f.id, x: e.clientX, moved: false }
              }}
            >
              {naming === f.id ? (
                <input
                  autoFocus
                  aria-label="File name"
                  defaultValue={f.name}
                  maxLength={100}
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => void rename(f, e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') name('')
                  }}
                />
              ) : (
                <a
                  href={urlOf(f)}
                  draggable={false}
                  title={who ? f.name + ': ' + who.name + ', ' + says[who.mood].toLowerCase() : f.name}
                  aria-current={on ? 'page' : undefined}
                  onDoubleClick={() => name(f.id)}
                >
                  <Icon />
                  <span>{f.name}</span>
                </a>
              )}
              {on && naming !== f.id && (
                <Button
                  tip={'More for ' + f.name}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    point({ x: r.left, y: r.bottom + 4, file: f })
                  }}
                >
                  <Ellipsis />
                </Button>
              )}
              {!folder && naming !== f.id && (
                <Button className="w-close" tip={'Close ' + f.name} onClick={() => shut(f)}>
                  <X />
                </Button>
              )}
            </span>
          )
        })}
      </div>
      <AddMenu
        add={add}
        button={(open) => (
          <Button tip="Add to this project" className="w-add" onClick={open}>
            <Plus />
          </Button>
        )}
      />
      {list.length > 6 && (
        <Menu
          label="All files of this project"
          options={list.map((f) => {
            const Icon = about(f.kind).icon
            return { value: f.id, label: f.name, icon: <Icon /> }
          })}
          value={now}
          pick={(id) => go(urlOf(list.find((f) => f.id === id)!))}
          button={(open) => (
            <Button tip="All files of this project" onClick={open}>
              <ChevronDown />
            </Button>
          )}
        />
      )}
      {/* A phone has room for one name: it opens everything else. */}
      <Switcher who={mine} folder={folder} list={list} now={now} add={add} more={(file, at) => point({ ...at, file })} />
      {menu && (
        <Menu
          key={menu.file.id + menu.x}
          label={menu.file.name}
          at={menu}
          close={() => point(undefined)}
          options={[
            { value: 'rename', label: 'Rename', icon: <Pencil /> },
            { value: 'copy', label: 'Duplicate', icon: <Copy /> },
            ...(folder ? [] : [{ value: 'close', label: 'Close tab', icon: <X /> }]),
            ...(menu.file.kind === 'doc' ? [{ value: 'format-template', label: 'Save as template…', icon: <LayoutTemplate /> }] : []),
            keepChoice,
            ...(menu.file.kind === 'doc' || menu.file.kind === 'slides' ? [{ value: 'fill', label: 'Fill from a sheet…', icon: <TableProperties /> }] : []),
            ...((menu.file.kind ?? 'design') === 'design' ? [] : [{ value: 'check', label: 'Ready to send?', icon: <ListChecks /> }]),
            // Files of the desktop app are on this computer only.
            ...(desktop ? [] : [{ value: 'share', label: 'Share…', icon: <Share2 /> }]),
            ...((menu.file.kind ?? 'design') === 'design' ? [{ value: 'agents', label: 'Connect an agent…', icon: <Plug /> }] : []),
            { value: 'move', label: folder ? 'Move to…' : 'Save to a project…', icon: <FolderInput /> },
            '-',
            { value: 'trash', label: 'Move to trash', icon: <Trash2 />, danger: true },
          ]}
          pick={(v) => void pick(v, menu.file)}
        />
      )}
    </div>
  )
}
