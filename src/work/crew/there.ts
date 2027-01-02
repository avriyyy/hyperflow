import { useEffect, useState, useSyncExternalStore } from 'react'
import { useDesk } from '../desk'
import type { FileKind } from '../model'
import type { There } from '../task'
import type { Mood } from './flowy'
import { moodOf, settled, untilMood } from './mood'

export type Seen = Omit<There, 'mood'> & { mood: Mood }
// The open file hears its agents itself, also in a browser, where the desk is silent.
type Open = { id: string; agents: There[]; doing?: Map<string, Mood> }
let open: Open | undefined
const listeners = new Set<() => void>()
export function setOpen(next?: Open) {
  open = next && { doing: next.id === open?.id ? open.doing : undefined, ...next }
  listeners.forEach((f) => f())
}
// What the cursors in the open file do. They show a change a little after it was made, and
// the words at the tabs should not say something else meanwhile.
export function setDoing(file: string, list: { id: string; mood: Mood }[]) {
  if (open?.id === file) setOpen({ ...open, doing: new Map(list.map((a) => [a.id, a.mood])) })
}
const useOpen = () =>
  useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => open,
    () => undefined,
  )
// The title of the window says what happens in the open file, so it is seen from elsewhere.
let title = ''
const words = { now: '' }
const write = () => title && (document.title = (words.now && words.now + ' · ') + title + ' · Hyperflow')
export const setTitle = (text: string) => ((title = text), void write())
export function setTitleWords(text: string) {
  if (words.now === text) return
  words.now = text
  write()
}
// Who is in which file right now and how it goes, the newest first. A mood ends by itself, so this
// wakes up when the next one ends and not before.
export function useThere(kinds: (file: string) => FileKind) {
  const open = useOpen()
  const { there, tasks } = useDesk()
  const [, wake] = useState(0)
  const all = [...there.filter((a) => a.project !== open?.id || !open.agents.some((v) => v.id === a.id)), ...(open?.agents ?? [])]
  const now = Date.now()
  const next = Math.min(...all.map((a) => untilMood(a, now) ?? Infinity))
  const stamp = all.map((a) => a.id + a.at).join()
  useEffect(() => {
    if (next === Infinity) return
    const timer = setTimeout(() => wake((n) => n + 1), next + 30)
    return () => clearTimeout(timer)
  }, [stamp, next])
  const seen = new Map<string, Seen>()
  for (const a of all.sort((a, b) => b.at - a.at)) {
    const signal = moodOf(a, kinds(a.project), now)
    if (!signal || signal === 'oops' || seen.has(a.project)) continue
    const task = tasks.find(t => t.agent?.id === a.id)
    if ((task?.state === 'stopped' || task?.state === 'done') && (task.changed >= a.at || signal === 'done')) continue
    // A cursor can still be playing back edits after the task has finished.
    const cursor = a.project === open?.id ? open.doing?.get(a.id) : undefined
    const mood = settled(signal) || signal === 'wait' || !cursor || cursor === 'think' ? signal : cursor
    seen.set(a.project, { ...a, mood })
  }
  // An agent this app started is still in its file while it thinks longer than its last step is told.
  for (const t of tasks) {
    const file = t.at ?? t.file?.id
    const id = t.agent?.id ?? t.id
    if (t.state === 'working' && t.run && file && !seen.has(file) && ![...seen.values()].some((a) => a.id === id))
      seen.set(file, { id, name: t.agent?.name ?? '', color: t.color, project: file, action: '', at: t.changed, mood: 'think' })
  }
  return seen
}
