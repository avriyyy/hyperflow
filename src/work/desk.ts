import { useSyncExternalStore } from 'react'
import { desktop } from './desktop'
import { api } from '../studio/client'
import type { Crew, Desk, Spot } from './task'

// What agents do and who listens, the same for every part of the page.
const empty: Desk = { listening: [], tasks: [], there: [] }
let now = empty,
  stream: EventSource | undefined,
  away = 0
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())
function open() {
  if (stream || document.hidden || !listeners.size) return
  stream = new EventSource('/api/desk')
  stream.onmessage = (e) => {
    now = JSON.parse(e.data) as Desk
    tell()
  }
}
function close() {
  stream?.close()
  stream = undefined
}
// A tab nobody looks at asks for nothing. A short look elsewhere does not count.
const look = () => {
  clearTimeout(away)
  if (document.hidden) away = window.setTimeout(close, 20_000)
  else if (desktop) open()
}
function follow(f: () => void) {
  if (!listeners.size) document.addEventListener('visibilitychange', look)
  listeners.add(f)
  if (desktop) open()
  return () => {
    listeners.delete(f)
    if (listeners.size) return
    document.removeEventListener('visibilitychange', look)
    close()
  }
}
export const useDesk = () => useSyncExternalStore(follow, () => now, () => empty)

// The agents this app can start. Asked for once, and again when the person comes back to the
// window: they may have installed one or signed in meanwhile.
type Found = Crew & { known?: boolean; scanFailed?: boolean }
let crew: Found = { auto: false, agents: [] },
  asked = 0
const crowd = new Set<() => void>()
let soon = 0,
  questions = 0,
  answered = 0,
  scanFailures = 0
// Answers can overtake each other. An older one does not take back what a newer one said.
async function hear(question: Promise<Crew>) {
  const n = ++questions,
    v: Found = { ...(await question), known: true }
  if (n < answered) return
  answered = n
  clearTimeout(soon)
  // An update or a sign-in is on: its end shows by itself.
  scanFailures = 0
  if (v.scanning || v.agents.some((r) => r.busy)) soon = window.setTimeout(() => call(true), 1500)
  if (JSON.stringify(v) === JSON.stringify(crew)) return
  crew = v
  crowd.forEach((f) => f())
}
function call(now = false) {
  if (!desktop || document.hidden || (!now && Date.now() - asked < 5000)) return
  const fresh = !now && asked > 0
  asked = Date.now()
  const request = hear(api<Crew>('runners' + (fresh ? '?scan' : '')))
  const number = questions
  void request.catch(() => {
    if (number !== questions) return
    clearTimeout(soon)
    if (++scanFailures <= 3) {
      soon = window.setTimeout(() => call(true), 1000 * 2 ** (scanFailures - 1))
    } else {
      crew = { ...crew, known: true, scanning: false, scanFailed: true }
      crowd.forEach((f) => f())
    }
  })
}
const back = () => call(!!(crew.scanning || scanFailures))
export const lookForRunners = () => hear(api<Crew>('runners?fresh'))
// Turns one on or off, updates it, signs in, or adds one when there is no id.
export async function setRunner(id: string, body: object) {
  await hear(api<Crew>('runners' + (id && '/' + id), body))
  // A faster scan or another tab can overtake a slow model request. Read the cache again.
  if ('do' in body && body.do === 'models' && crew.agents.some(r => r.id === id && r.catalog === 'pending'))
    await hear(api<Crew>('runners'))
}
const none: Found = { auto: false, agents: [] }
export const useRunners = () => useCrew().agents
export const useCrew = () =>
  useSyncExternalStore(
    (f) => {
      if (!crowd.size) {
        call()
        window.addEventListener('focus', back)
        document.addEventListener('visibilitychange', back)
      }
      crowd.add(f)
      return () => {
        crowd.delete(f)
        if (!crowd.size) {
        window.removeEventListener('focus', back)
        document.removeEventListener('visibilitychange', back)
      }
      }
    },
    () => crew,
    () => none,
  )

// The file that is open and what is selected in it. Editors tell it here, and a task takes it along.
// An editor adds what is finer than an item: the cells of a sheet, the words of a paragraph.
export type Focus = { file: string; part?: string; ids: string[]; names: string[]; cell?: string; quote?: string }
let focus: Focus | undefined,
  chosen: Focus | undefined,
  fine: { file: string; cell?: string; quote?: string } | undefined
const watchers = new Set<() => void>()
function tellFocus() {
  const next = chosen && fine?.file === chosen.file ? { ...chosen, ...fine } : chosen
  if (JSON.stringify(next) === JSON.stringify(focus)) return
  focus = next
  watchers.forEach((f) => f())
  clearTimeout(telling)
  telling = window.setTimeout(share, 400)
}
// An agent in another program hears it too, so "build this" works from a code editor. Without a
// connected agent nobody asks, and the page looks again a minute later.
let telling = 0,
  told = '',
  quiet = 0
function share() {
  // A shared link shows a file to somebody whose agents have nothing to do with it.
  if (!location.pathname.startsWith('/app')) return
  clearTimeout(telling)
  const rest = quiet - Date.now()
  if (rest > 0) return void (telling = window.setTimeout(share, rest))
  const { file, part, ids, names, cell, quote } = focus ?? ({} as Partial<Focus>)
  const body = { file, part, ids: ids?.slice(0, 100), names: names?.slice(0, 100).map((n) => n.slice(0, 200)), cell: cell?.slice(0, 40), quote }
  const text = JSON.stringify(body)
  if (text === told) return
  told = text
  api<{ listening: boolean }>('focus', body).then(
    ({ listening }) => {
      if (listening) return
      quiet = Date.now() + 60_000
      told = ''
    },
    () => (told = ''),
  )
}
if (typeof window !== 'undefined') {
  window.addEventListener('focus', () => focus && share())
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return
    told = ''
    share()
  })
  window.addEventListener('pagehide', () => {
    clearTimeout(telling)
    const file = focus?.file
    if (file && told && location.pathname.startsWith('/app'))
      void fetch('/api/focus', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ left: file }) }).catch(() => {})
  })
}
export function setFocus(next?: Focus) {
  chosen = next
  tellFocus()
}
export const focusNow = () => focus
export function setFine(file: string, next: { cell?: string; quote?: string }) {
  fine = { file, ...next }
  tellFocus()
}
// Finds things of the open file by name, for an @ in a message.
type Find = (q: string) => { spot: Spot; hint: string }[]
// And where in the window the selection is. Some things ask to be quoted always, others only while
// the panel with the agents is open.
type Picked = { box: { x: number; y: number; w: number; h: number }; always: boolean; word?: string }
// Where something of the open file is in the window, and the part of the window it can be seen in.
type Place = Picked['box']
export const inside: { find?: Find; empty?(): boolean; picked?(): Picked | undefined; where?(s: Spot): Place[]; room?(): Place | undefined; page?(): { ids: string[]; first: boolean } | undefined } = {}
// What is quoted in a message that is not sent yet, and the colour of who will get it.
type Draft = { spots: Spot[]; ink: string }
const nothing: Draft = { spots: [], ink: '' }
let drafted = nothing
const markers = new Set<() => void>()
export function setDrafted(next?: Draft) {
  drafted = next?.spots.length ? next : nothing
  markers.forEach((f) => f())
}
export const useDrafted = () => useSyncExternalStore((f) => (markers.add(f), () => void markers.delete(f)), () => drafted, () => nothing)
// Something in the file is to be mentioned in the message. The panel opens for it.
const ears = new Set<(s: Spot) => void>()
let waiting: Spot[] = []
export const panel: { open?(): void; fresh?(): void } = {}
// A task that was filled in elsewhere, such as a recipe. The panel begins a conversation with it.
let handed = ''
export function hand(text: string) {
  handed = text
  panel.fresh?.()
}
export function takeHanded() {
  const text = handed
  handed = ''
  return text
}
export function mention(spot: Spot) {
  if (ears.size) return [...ears].at(-1)!(spot)
  waiting.push(spot)
  panel.open?.()
}
export function listenMentions(f: (s: Spot) => void) {
  ears.add(f)
  waiting.splice(0).forEach(f)
  return () => void ears.delete(f)
}
const watch = (f: () => void) => (watchers.add(f), () => void watchers.delete(f))
export const useFocus = () => useSyncExternalStore(watch, () => focus, () => undefined)

// Keep the current conversation. Its composer can mount after the panel opens.
let pendingInsert: { file: string; text: string } | undefined
let composer: { file: string; append(text: string): void } | undefined
export function insertDraft(file: string, text: string) {
  if (composer?.file === file) return composer.append(text)
  pendingInsert = { file, text }
  panel.open?.()
}
export function listenDraft(file: string, append: (text: string) => void) {
  const owner = { file, append }
  composer = owner
  if (pendingInsert?.file === file) {
    const { text } = pendingInsert
    pendingInsert = undefined
    append(text)
  }
  return () => { if (composer === owner) composer = undefined }
}
