import { AsyncLocalStorage } from 'node:async_hooks'
import { z } from 'zod'
import { askFonts, takenName, type OwnFont } from '../studio/fonts'
import { cleanFont, readFont } from '../work/sfnt'
import { limitsOf } from './plan'
import { db, digest, id, Issue, origin, roomFor, transaction } from './store'

// Fonts of an account. Names mean something else for everybody, so a request says
// once whose files it is about, and everything it calls finds the right ones.
const whose = new AsyncLocalStorage<{ owner?: string }>()
export const asking = <T>(fn: () => T) => whose.run({}, fn)
export function about(owner: string) {
  const now = whose.getStore()
  if (now) now.owner = owner
}
const select = db.prepare('SELECT id,family,weight,italic FROM own_fonts WHERE owner=? ORDER BY family COLLATE NOCASE,italic,weight')
// For a moment only: another server can work on the same data while a version changes.
const lists = new Map<string, { at: number; list: OwnFont[] }>()
export function fontsOf(owner: string): OwnFont[] {
  const last = lists.get(owner)
  if (last && Date.now() - last.at < 5000) return last.list
  const list: OwnFont[] = []
  for (const r of select.all(owner)) {
    if (list.at(-1)?.name !== r.family) list.push({ name: String(r.family), faces: [] })
    list.at(-1)!.faces.push({ id: String(r.id), weight: Number(r.weight), ...(r.italic ? { italic: true } : {}) })
  }
  if (lists.size > 500) lists.clear()
  lists.set(owner, { at: Date.now(), list })
  return list
}
askFonts(() => {
  const owner = whose.getStore()?.owner
  return owner ? fontsOf(owner) : []
}, origin)
// Only the ones a shared file is set in.
export function fontsIn(owner: string, file: unknown) {
  const all = fontsOf(owner)
  if (!all.length) return
  const text = JSON.stringify(file).toLowerCase()
  const used = all.filter((f) => text.includes(JSON.stringify(f.name.toLowerCase())))
  return used.length ? used : undefined
}

const shape = z.object({
  family: z.string().trim().min(1).max(80).regex(/^[^"\\<>;{}\p{Cc}]+$/u, 'A font name cannot have quotes, brackets or semicolons.'),
  weight: z.number().int().min(100).max(900).multipleOf(100),
  italic: z.boolean().default(false),
  bytes: z.string().min(100).max(13_333_336),
})
// One weight at a time. The same weight again takes the place of the old one.
export function addFont(owner: string, input: unknown) {
  const v = shape.parse(input)
  const taken = takenName(v.family)
  if (taken) throw new Issue(taken + ' is in the list already, for everybody. Choose it there.', 409)
  let bytes: Uint8Array
  try {
    const raw = Buffer.from(v.bytes, 'base64')
    if (readFont(raw).closed) throw new Error('The maker of this font does not allow it to be used in other files.')
    bytes = cleanFont(raw)
  } catch (e) {
    throw new Issue(e instanceof RangeError ? 'This font file is damaged.' : (e as Error).message, 400)
  }
  const added = id()
  transaction(() => {
    const known = fontsOf(owner),
      same = known.find((f) => f.name.toLowerCase() === v.family.toLowerCase())
    const { fonts } = limitsOf(owner)
    if (!same && known.length >= fonts) throw new Issue(`You have ${fonts} fonts of your own, which is the most for one account.`, 402)
    const family = same?.name ?? v.family
    db.prepare('DELETE FROM own_fonts WHERE owner=? AND family=? AND weight=? AND italic=?').run(owner, family, v.weight, v.italic ? 1 : 0)
    roomFor(owner, bytes.length)
    db.prepare('INSERT INTO own_fonts VALUES(?,?,?,?,?,?,?,?)').run(added, owner, family, v.weight, v.italic ? 1 : 0, Date.now(), digest(bytes), bytes)
    lists.delete(owner)
  })
  return fontsOf(owner)
}
const named = (owner: string, name: unknown) => {
  const found = fontsOf(owner).find((f) => f.name === name)
  if (!found) throw new Issue('This font is gone already.', 404)
  return found
}
// How many files name a font, before somebody takes it away.
export function filesWith(owner: string, name: string) {
  const { name: family } = named(owner, name)
  return Number(
    db
      .prepare(
        `SELECT count(*) n FROM projects p WHERE p.owner=?1 AND (instr(lower(p.data),?2) OR EXISTS(SELECT 1 FROM items i WHERE i.file=p.id AND instr(lower(i.data),?2)))`,
      )
      .get(owner, JSON.stringify(family.toLowerCase()))!.n,
  )
}
export function removeFont(owner: string, name: unknown) {
  const { name: family } = named(owner, name)
  db.prepare('DELETE FROM own_fonts WHERE owner=? AND family=?').run(owner, family)
  lists.delete(owner)
  return fontsOf(owner)
}
