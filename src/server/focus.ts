import { z } from 'zod'
import type { Project } from '../studio/model'
import { uid } from './schema'
import { db, read } from './store'
import { itemsOf, kindOf } from './work'

// What a person has open and selected right now, so "build this" means something to an agent they
// talk to elsewhere, such as in their code editor. It is only in memory and only theirs.
export const focusShape = z.strictObject({
  file: uid.optional(),
  part: z.string().max(100).optional(),
  ids: z.array(z.string().max(100)).max(100).default([]),
  names: z.array(z.string().max(200)).max(100).default([]),
  cell: z.string().max(40).optional(),
  quote: z.string().max(2000).optional(),
  // The file of a window that is closing. Another window may be showing a newer one.
  left: uid.optional(),
})
type Focus = z.infer<typeof focusShape> & { at: number }
const focuses = new Map<string, Focus>()
const day = 86400_000
const agents = db.prepare('SELECT 1 FROM grants WHERE owner=? AND revoked=0 AND expires>? LIMIT 1')
// Nobody asks when no agent is connected, so the page then stops telling.
export function keepFocus(owner: string, focus: z.infer<typeof focusShape>) {
  const listening = !!agents.get(owner, Date.now())
  if (focus.left) {
    if (focuses.get(owner)?.file === focus.left) focuses.delete(owner)
  } else if (!listening || !focus.file) focuses.delete(owner)
  else {
    // The last one is the newest, so the first ones go when there are too many.
    focuses.delete(owner)
    focuses.set(owner, { ...focus, at: Date.now() })
    if (focuses.size > 5000) focuses.delete(focuses.keys().next().value!)
  }
  return { listening }
}
export function focusOf(owner: string, link: (p: Project) => string) {
  const f = focuses.get(owner)
  if (!f || Date.now() - f.at > day) return
  let p: Project
  try {
    p = read(owner, f.file!)
  } catch {
    return
  }
  if (p.archived) return
  const kind = p.kind ?? 'design',
    board = kind === 'design' ? p.boards.find((b) => b.id === f.part) : undefined,
    items = kind === 'design' ? undefined : itemsOf(p),
    there = (id: string) => (items ? items.has(id) : !!board?.items.some((i) => i.id === id))
  const selected = f.ids.flatMap((id, i) => (there(id) ? [{ id, ...(f.names[i] ? { name: f.names[i] } : {}) }] : []))
  return {
    fileId: p.id,
    name: p.name,
    kind,
    ...(p.folder ? { project: p.folder } : {}),
    url: link(p),
    ...(board ? { pageId: board.id, page: board.name } : f.part && items?.has(f.part) ? { part: f.part, partName: kindOf(p).words(items.get(f.part)!).trim().split('\n')[0].slice(0, 80) || undefined } : {}),
    ...(selected.length ? { selected } : {}),
    ...(f.cell ? { selectedCells: f.cell } : {}),
    ...(f.quote ? { selectedWords: f.quote } : {}),
    since: Math.round((Date.now() - f.at) / 1000) + ' seconds ago',
  }
}
