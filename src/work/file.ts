import { useCallback, useRef, useSyncExternalStore } from 'react'
import { api, Failure, listen, loadAccount } from '../studio/client'
import type { Deed } from '../studio/model'
import { keepPast, pastOf, type Step } from './past'
import { childrenOf, inOrder, run, withInside, type Edit, type FileKind, type Item, type Items, type Pull } from './model'

export type About = {
  id: string
  name: string
  kind: FileKind
  folder?: string
  org?: string
  public?: boolean
  viewers?: string[]
  archived?: boolean
  mine?: boolean
}
export type SaveState = 'saved' | 'saving' | 'offline' | 'stopped'
export type News = { deed: Deed; changes: { id: string; was?: Item; is?: Item }[] }

// One open file. Editors read items from it and change them with edit(). It keeps
// the server, other tabs and agents in step and knows how to undo.
//
// What is shown is always: what the server has, with the edits on top that it does
// not have yet. So nobody waits for the network and nothing jumps back.
export class WorkFile {
  items: Items = new Map()
  about!: About
  rev = 0
  state: SaveState = 'saved'
  trouble = ''
  readonly readOnly: boolean
  allowEdit?: (edits: Edit[]) => boolean
  // Agents that are here now.
  agents: import('../studio/model').AgentSignal[] = []
  // What an agent did a moment ago, until the crew has shown it.
  news: News[] = []
  private deeds: Deed[] = []
  private inside?: Map<string, Item[]>
  // The server's version of every item an unsaved edit has changed.
  private base = new Map<string, Item | undefined>()
  private queue: { edits: Edit[]; label: string }[] = []
  private sending?: { edits: Edit[]; label: string }[]
  private past: Step[] = []
  private future: Step[] = []
  private timer = 0
  private tries = 0
  private stream?: () => void
  private wanted = 0
  private pulling = false
  private closed = false
  private listeners = new Map<string, Set<() => void>>()
  private dirty = new Set<string>()

  readonly id: string
  private shared: boolean

  constructor(id: string, shared = false) {
    this.id = id
    this.shared = this.readOnly = shared
  }
  private get from() {
    return (this.shared ? 'preview/' : 'work/') + this.id
  }
  // Stores a picture with the file and gives its id for an item.
  async upload(picture: Blob) {
    const svg = picture.type === 'image/svg+xml'
    const bytes = new Uint8Array(await picture.arrayBuffer())
    let text = ''
    for (let i = 0; !svg && i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
    return (await api<{ picture: string }>('work/' + this.id + '/picture', svg ? { svg: await picture.text() } : { bytes: btoa(text) })).picture
  }
  picture(id: string) {
    return '/api/' + this.from + '/picture/' + id
  }
  async open() {
    const found = await api<Pull & { file: About }>(this.from)
    this.about = found.file
    this.take(found)
    if (!this.closed && !this.shared) this.listen()
    if (!this.readOnly) {
      void this.recall()
      addEventListener('pagehide', this.left)
    }
    return this
  }
  close() {
    this.closed = true
    this.stream?.()
    removeEventListener('pagehide', this.left)
    clearTimeout(this.noting)
    void this.flush().then(() => !this.waiting && this.note(), () => {})
  }
  // The undo steps of the last time, when nothing else happened to the file since.
  private async recall() {
    const old = await pastOf(this.id)
    if (!old || this.closed || old.rev !== this.rev || this.past.length || this.future.length || this.waiting) return
    this.past = old.past
    this.future = old.future
    this.hear('state')
  }
  private noting = 0
  // The window goes before the last steps were written down.
  private left = () => {
    // An edit that is on its way makes the next revision.
    if (this.sending && !this.queue.length) this.note(this.rev + 1)
    else if (this.noting && !this.waiting) this.note()
  }
  private note(rev = this.rev) {
    clearTimeout(this.noting)
    this.noting = 0
    if (!this.readOnly) void keepPast(this.id, rev, this.past, this.future).catch(() => {})
  }
  private noteSoon() {
    clearTimeout(this.noting)
    if (!this.closed && (this.past.length || this.future.length)) this.noting = window.setTimeout(() => !this.waiting && this.note(), 600)
  }
  private hear(what: string) {
    this.listeners.get(what)?.forEach((f) => f())
  }

  // Reading

  get(id: string) {
    return this.items.get(id)
  }
  // The items something holds, in order. Without an id: the top of the file.
  in(id = ''): Item[] {
    this.inside ??= childrenOf(this.items.values())
    return this.inside.get(id) ?? []
  }
  // Calls back when this item, the list inside an item ("in:" + id) or anything
  // ("*") changes.
  on(what: string, call: () => void) {
    const list = this.listeners.get(what) ?? new Set()
    this.listeners.set(what, list.add(call))
    return () => {
      list.delete(call)
      if (!list.size) this.listeners.delete(what)
    }
  }
  private tell(ids: Iterable<string>, before: (id: string) => Item | undefined) {
    const heard = new Set<() => void>()
    const hear = (what: string) => this.listeners.get(what)?.forEach((f) => heard.add(f))
    for (const id of ids) {
      hear(id)
      const was = before(id),
        is = this.items.get(id)
      if (was?.in !== is?.in || was?.at !== is?.at || !was !== !is) {
        if (was) hear('in:' + (was.in ?? ''))
        if (is) hear('in:' + (is.in ?? ''))
      }
    }
    hear('*')
    heard.forEach((f) => f())
  }
  private put(now: Map<string, Item | undefined>) {
    const old = new Map([...now.keys()].map((id) => [id, this.items.get(id)]))
    for (const [id, item] of now) {
      const was = old.get(id)
      if (item) this.items.set(id, item)
      else this.items.delete(id)
      if (!this.inside || was === item) continue
      if (was && item && was.in === item.in && was.at === item.at) {
        // Most edits change an item in its place. The list stays sorted.
        const list = this.inside.get(item.in ?? '')
        const i = list?.indexOf(was) ?? -1
        if (list && i >= 0) {
          const next = list.slice()
          next[i] = item
          this.inside.set(item.in ?? '', next)
          continue
        }
      }
      if (was) {
        const list = this.inside.get(was.in ?? '')
        if (list)
          this.inside.set(
            was.in ?? '',
            list.filter((v) => v !== was),
          )
      }
      if (item) {
        const list = [...(this.inside.get(item.in ?? '') ?? [])]
        let lo = 0,
          hi = list.length
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          if (inOrder(list[mid], item) < 0) lo = mid + 1
          else hi = mid
        }
        list.splice(lo, 0, item)
        this.inside.set(item.in ?? '', list)
      }
    }
    this.tell(now.keys(), (id) => old.get(id))
  }

  // Changing

  // Everything that is given at once is one step for undo.
  // A string joins nearby edits. A unique symbol joins one complete gesture.
  edit(edits: Edit[], label = 'Edited', join?: string | symbol) {
    if (this.readOnly || !edits.length || this.allowEdit?.(edits) === false) return
    const drops = edits.flatMap((e) => ('drop' in e ? [e.id] : []))
    if (drops.length) {
      const named = new Set(edits.map((e) => e.id))
      edits = [...edits, ...[...withInside(this.items.values(), drops)].filter((id) => !named.has(id)).map((id) => ({ id, drop: true as const }))]
    }
    const { back } = this.now(edits, label)
    const last = this.past.at(-1),
      at = Date.now()
    if (join && last?.join === join && (typeof join === 'symbol' || at - last.at < 1000))
      this.past[this.past.length - 1] = { ...last, edits: [...last.edits, ...edits], back: [...back, ...last.back], at }
    else this.past.push({ edits, back, label, at, join })
    if (this.past.length > 300) this.past.shift()
    this.future = []
    this.hear('state')
  }
  private now(edits: Edit[], label: string) {
    const step = run(this.items, edits)
    for (const id of step.now.keys()) if (!this.base.has(id)) this.base.set(id, this.items.get(id))
    this.put(step.now)
    const last = this.queue.at(-1)
    if (last?.label === label) last.edits.push(...edits)
    else this.queue.push({ edits: [...edits], label })
    // Large pastes go in several parts.
    for (let all = this.queue.at(-1)!; all.edits.length > 4000; all = this.queue.at(-1)!) this.queue.push({ edits: all.edits.splice(4000), label })
    this.soon()
    return step
  }
  get canUndo() {
    return this.past.length > 0 && this.allowEdit?.(this.past.at(-1)!.back) !== false
  }
  get canRedo() {
    return this.future.length > 0 && this.allowEdit?.(this.future.at(-1)!.edits) !== false
  }
  undo() {
    if (!this.canUndo) return
    const step = this.past.pop()
    if (!step) return
    this.now(this.possible(step.back), 'Undid ' + step.label)
    this.future.push(step)
    this.hear('state')
    return step
  }
  redo() {
    if (!this.canRedo) return
    const step = this.future.pop()
    if (!step) return
    this.now(this.possible(step.edits), step.label)
    this.past.push({ ...step, join: undefined })
    this.hear('state')
    return step
  }
  // Someone else may have removed what an old step was about.
  private possible(edits: Edit[]) {
    const here = new Map<string, boolean>()
    return edits.filter((e) => {
      if ('set' in e && !(here.get(e.id) ?? this.items.has(e.id))) return false
      here.set(e.id, !('drop' in e))
      return true
    })
  }

  // The server

  private say(state: SaveState, trouble = '') {
    if (this.state === state && this.trouble === trouble) return
    this.state = state
    this.trouble = trouble
    this.hear('state')
  }
  private soon(wait = 350) {
    this.say('saving')
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.flush().catch(() => {}), wait)
  }
  get waiting() {
    return !!this.queue.length || !!this.sending
  }
  private busy?: Promise<void>
  // Sends what is waiting. It ends when everything is saved.
  flush(): Promise<void> {
    clearTimeout(this.timer)
    return (this.busy ??= this.send().finally(() => (this.busy = undefined)))
  }
  private async send() {
    while (this.queue.length) {
      const { label } = this.queue[0]
      const parts = [this.queue.shift()!]
      this.sending = parts
      try {
        const answer = await api<Pull>(this.from, { base: this.rev, label, edits: squeeze(parts[0].edits) })
        this.sending = undefined
        this.tries = 0
        this.settle(parts[0].edits, answer)
      } catch (e) {
        this.sending = undefined
        const status = e instanceof Failure ? e.status : 0
        if (status && status < 500 && status !== 409 && status !== 429 && status !== 401) {
          // The server will never take this. What it has is shown again.
          this.queue = []
          this.past = []
          this.future = []
          const now = new Map(this.base)
          this.base.clear()
          this.put(now)
          this.say('stopped', e instanceof Error ? e.message : '')
          throw e
        }
        this.queue.unshift(...parts)
        this.say('offline')
        clearTimeout(this.timer)
        this.timer = window.setTimeout(() => void this.flush().catch(() => {}), Math.min(20_000, 1500 * 2 ** this.tries++))
        throw e
      }
    }
    this.say('saved')
    this.noteSoon()
  }
  // The server has these edits now.
  private settle(sent: Edit[], answer: Pull) {
    const known = { get: (id: string) => (this.base.has(id) ? this.base.get(id) : this.items.get(id)) }
    // Unless a later answer came first: it has them already, and what others did after them.
    if (answer.rev >= this.rev) for (const [id, item] of run(known, here(known, sent)).now) this.base.set(id, item)
    this.take(answer)
  }
  private take(pull: Pull) {
    const known = this.rev
    // Two questions can be on their way at once, and the older answer may come last.
    if (pull.rev < known) pull = { rev: known, items: [] }
    if (this.rev === 1 && pull.rev > 1 && !this.shared) void loadAccount().catch(() => {})
    this.rev = pull.rev
    const now = new Map<string, Item | undefined>()
    if (pull.whole) {
      const there = new Set(pull.items.map((i) => i.id))
      for (const id of this.items.keys()) if (!there.has(id) && !this.base.has(id)) now.set(id, undefined)
    }
    for (const { id, data } of pull.items)
      if (this.base.has(id)) this.base.set(id, data ?? undefined)
      else now.set(id, data ?? undefined)
    // Edits that are still on their way go on top again.
    const open = [...(this.sending ?? []), ...this.queue].flatMap((q) => q.edits)
    const touched = new Set(open.map((e) => e.id))
    const mine = new Map<string, Item | undefined>()
    for (const e of open) {
      const was = mine.has(e.id) ? mine.get(e.id) : this.base.get(e.id)
      if ('set' in e && !was) continue
      mine.set(e.id, run({ get: () => was }, [e]).now.get(e.id))
    }
    for (const id of this.base.keys()) {
      now.set(id, touched.has(id) ? mine.get(id) : this.base.get(id))
      if (!touched.has(id)) this.base.delete(id)
    }
    for (const [id, item] of now) if (same(item, this.items.get(id))) now.delete(id)
    this.noteSoon()
    if (!now.size) return
    const news = this.told(now, known, pull.whole)
    this.put(now)
    if (!news.length) return
    this.news.push(...news)
    this.listeners.get('news')?.forEach((f) => f())
  }
  // Which of these changes an agent made, and what was there before.
  private told(now: Map<string, Item | undefined>, known: number, whole?: boolean): News[] {
    const left = new Set(whole ? [] : now.keys())
    // The newest step that touched an item gets it.
    const made = this.deeds
      .filter((deed) => deed.rev > known)
      .reverse()
      .map((deed) => ({
        deed,
        changes: deed.ids.flatMap((id) => (left.delete(id) ? [{ id, was: this.items.get(id), is: now.get(id) }] : [])),
      }))
    return made.reverse().filter((n) => n.changes.length)
  }
  private listen() {
    this.stream = listen('live/' + this.id, (data: { version: number; agents: WorkFile['agents']; deeds?: Deed[] }) => {
      this.agents = data.agents
      this.deeds = data.deeds ?? []
      this.listeners.get('agents')?.forEach((f) => f())
      this.wanted = data.version
      void this.catchUp()
    })
  }
  private async catchUp() {
    if (this.pulling || this.closed) return
    this.pulling = true
    try {
      while (this.wanted > this.rev && !this.closed) {
        // An answer to our own edits brings the news as well.
        if (this.busy) await this.busy.catch(() => {})
        if (this.wanted <= this.rev) break
        const found = await api<Pull & { file: About }>(this.from + '?since=' + this.rev)
        this.about = found.file
        this.take(found)
        this.hear('state')
      }
    } catch {
      // The next signal, at most twelve seconds away, tries again.
    } finally {
      this.pulling = false
    }
  }
}
// Edits to an item that someone else removed have nothing to change any more.
function here(items: { get(id: string): Item | undefined }, edits: Edit[]) {
  const made = new Set<string>()
  return edits.filter((e) => {
    if ('data' in e) made.add(e.id)
    return !('set' in e) || made.has(e.id) || !!items.get(e.id)
  })
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
// Many edits to the same fields, such as every step of a drag, are sent as one.
export function squeeze(edits: Edit[]) {
  const out: Edit[] = []
  const at = new Map<string, number>()
  for (const e of edits) {
    const i = at.get(e.id)
    const before = i === undefined ? undefined : out[i]
    if (before && 'set' in before && 'set' in e) {
      const paths = Object.keys(before.set)
      // Only when no path is inside another. The order would matter then.
      if (Object.keys(e.set).every((p) => paths.every((q) => p === q || (!(p + '/').startsWith(q + '/') && !(q + '/').startsWith(p + '/'))))) {
        out[i!] = { id: e.id, set: { ...before.set, ...e.set } }
        continue
      }
    }
    at.set(e.id, out.length)
    out.push(e)
  }
  return out
}

// In React. A part of the page draws again only when its own item changes.
export function useWhen<T>(file: WorkFile, what: string, read: () => T) {
  const on = useCallback((call: () => void) => file.on(what, call), [file, what])
  return useSyncExternalStore(on, read, read)
}
export const useItem = <T extends Item = Item>(file: WorkFile, id: string) => useWhen(file, id, () => file.get(id) as T | undefined)
// The ids of the items inside another, in order. A change to one of them leaves
// the list as it is, so only the part that shows this item draws again.
export function useInside(file: WorkFile, id = '') {
  const kept = useRef<{ ids: string; list: string[] }>({ ids: '', list: [] })
  return useWhen(file, 'in:' + id, () => {
    const list = file.in(id).map((i) => i.id),
      ids = list.join()
    if (kept.current.ids !== ids) kept.current = { ids, list }
    return kept.current.list
  })
}
// Anything in the file. For small parts such as a counter, never for the editor.
export function useAll<T extends string | number | boolean>(file: WorkFile, read: () => T) {
  return useWhen(file, '*', read)
}
export function useSaving(file: WorkFile) {
  return useWhen(file, 'state', () => file.state + '\n' + file.trouble).split('\n') as [SaveState, string]
}
export const useAgents = (file: WorkFile) => useWhen(file, 'agents', () => file.agents)
