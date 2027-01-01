import { models } from '../work/models'
import {
  BadEdit,
  limits,
  run,
  type Change,
  type Edit,
  type Items,
  type Pull,
  type WorkKind,
} from '../work/model'
import type { Kind } from '../work/kind'
import { outcome, possible, valid, type Outcome } from '../work/change'
import { placeIn } from '../work/link'
import type { Project } from '../studio/model'
import { growing } from './plan'
import { commitBlank, db, digest, id, Issue, read, storedFile, storePicture, transaction } from './store'
import { did, touched } from './live'

// The content of slides, documents, sheets, diagrams and motion. The file itself
// is a row in projects like every other, so names, folders, sharing and the trash
// are not handled here.
db.exec(`
CREATE TABLE IF NOT EXISTS items(file TEXT,id TEXT,rev INTEGER,data TEXT,PRIMARY KEY(file,id));
CREATE INDEX IF NOT EXISTS items_since ON items(file,rev);
CREATE TEMP VIEW IF NOT EXISTS open_items AS SELECT * FROM items UNION ALL SELECT * FROM blank_items;
CREATE TABLE IF NOT EXISTS changes(file TEXT,rev INTEGER,at INTEGER,by TEXT,agent TEXT,label TEXT,back TEXT,PRIMARY KEY(file,rev));
`)
const rows = db.prepare('SELECT id,data FROM open_items WHERE file=? AND data IS NOT NULL')
const since = db.prepare('SELECT id,data FROM items WHERE file=? AND rev>?')
const once = db.prepare('SELECT 1 FROM open_items WHERE file=? AND id=?')
const put = db.prepare(
  'INSERT INTO items VALUES(?,?,?,?) ON CONFLICT(file,id) DO UPDATE SET rev=excluded.rev,data=excluded.data',
)
const size = db.prepare('SELECT count(*) n,coalesce(sum(length(data)),0) bytes FROM open_items WHERE file=? AND data IS NOT NULL')

export const kindOf = (p: Project): Kind => {
  if (!p.kind || p.kind === 'design') throw new Issue('This file is a design. Use the design tools.')
  return models[p.kind]
}
export function open(owner: string, file: string) {
  const p = read(owner, file)
  return { p, kind: kindOf(p) }
}
// The last files that were read. Agents and editors come back to the same one
// many times, and reading a large sheet again each time would be slow.
// Together they stay under a fixed size, because the server has little memory.
const held = new Map<string, { rev: number; items: Items; bytes: number }>()
const room = 30_000_000
function hold(file: string, rev: number, items: Items) {
  held.delete(file)
  held.set(file, { rev, items, bytes: Number(size.get(file)!.bytes) })
  let used = 0
  for (const v of held.values()) used += v.bytes
  for (const [id, v] of held) {
    if (used <= room || id === file) break
    held.delete(id)
    used -= v.bytes
  }
}
export function itemsOf(p: Project): Items {
  const known = held.get(p.id)
  held.delete(p.id)
  if (known && known.rev <= p.version) {
    if (known.rev < p.version)
      for (const r of since.all(p.id, known.rev))
        if (r.data === null) known.items.delete(String(r.id))
        else known.items.set(String(r.id), JSON.parse(String(r.data)))
    hold(p.id, p.version, known.items)
    return known.items
  }
  const items: Items = new Map(rows.all(p.id).map((r) => [String(r.id), JSON.parse(String(r.data))]))
  hold(p.id, p.version, items)
  return items
}
export function pull(p: Project, from = 0): Pull {
  if (from > p.version) from = 0
  const list = from
    ? since.all(p.id, from)
    : rows.all(p.id)
  return {
    rev: p.version,
    ...(!from && { whole: true }),
    items: list.map((r) => ({ id: String(r.id), data: r.data === null ? null : JSON.parse(String(r.data)) })),
  }
}
export { edits } from '../work/change'
const bump = db.prepare(
  "UPDATE projects SET version=version+1,data=json_set(data,'$.version',version+1,'$.updated',?) WHERE id=? AND owner=?",
)
const last = db.prepare('SELECT rev,at,by,agent,label,back FROM changes WHERE file=? ORDER BY rev DESC LIMIT 1')
// A person who types makes one step in the history, not one for every word.
const together = 60_000
export type Who = { by: string; agent?: string; label?: string }
export type Done = { rev: number; changed: Set<string>; items: Items }
export const edit = (owner: string, p: Project, list: Edit[], who: Who): Done => editAll(owner, [{ p, list, who }])[0]
// Several files at once. All of it is saved or nothing is. `also` runs with it.
export function editAll(owner: string, parts: { p: Project; list: Edit[]; who: Who }[], also?: () => void): Done[] {
  const ready = parts.map(({ p, list, who }) => {
    try {
      return prepare(owner, p, list, who)
    } catch (e) {
      if (parts.length > 1 && e instanceof Issue) throw new Issue(p.name + ': ' + e.message + ' Nothing was saved in any of the files.', e.status)
      throw e
    }
  })
  growing(owner, ready.reduce((n, r) => n + r.grown, 0))
  const revs = ready.some((r) => r.changed.size) || also ? transaction(() => (also?.(), ready.map((r) => r.write()))) : []
  return ready.map((r, i) => r.done(revs[i]))
}
// Finds out whether edits would work, without saving them.
export const tryEdits = (owner: string, p: Project, list: Edit[]) => void prepare(owner, p, list, { by: '' })
function prepare(owner: string, p: Project, list: Edit[], who: Who) {
  if (p.archived) throw new Issue('Restore this file before editing.', 409)
  const kind = kindOf(p),
    items = itemsOf(p)
  let step: Outcome
  try {
    step = outcome(kind, items, list, (id) => !!once.get(p.id, id))
  } catch (e) {
    if (e instanceof BadEdit) throw new Issue(e.message)
    throw e
  }
  const { now, back, texts, grown } = step
  if (!now.size) return { grown: 0, changed: new Set<string>(), write: () => undefined, done: (): Done => ({ rev: p.version, changed: new Set(), items }) }
  const total = size.get(p.id)!
  if (Number(total.n) + now.size > limits.items && [...now.keys()].some((id) => now.get(id) && !items.has(id)))
    throw new Issue('This file is full. Continue in a new one.')
  if (Number(total.bytes) + grown > limits.file) throw new Issue('This file is too large. Continue in a new one.')
  const at = Date.now()
  const write = () => {
    commitBlank(owner, p)
    if (!bump.run(at, p.id, owner).changes) throw new Issue('File not found.', 404)
    const rev = Number(db.prepare('SELECT version FROM projects WHERE id=?').get(p.id)!.version)
    for (const [id, text] of texts) put.run(p.id, id, rev, text)
    const label = (who.label || 'Edited').slice(0, 200),
      before = last.get(p.id),
      undo = JSON.stringify(back)
    // An agent takes back single steps by their number, so each of its calls stays one.
    if (
      before &&
      !who.agent &&
      before.by === who.by &&
      before.agent === (who.agent ?? null) &&
      before.label === label &&
      at - Number(before.at) < together &&
      String(before.back).length + undo.length < 200_000
    )
      db.prepare('UPDATE changes SET rev=?,back=? WHERE file=? AND rev=?').run(
        rev,
        JSON.stringify([...back, ...JSON.parse(String(before.back))]),
        p.id,
        before.rev,
      )
    else {
      db.prepare('INSERT INTO changes VALUES(?,?,?,?,?,?,?)').run(p.id, rev, at, who.by, who.agent ?? null, label, undo)
      db.prepare(
        'DELETE FROM changes WHERE file=? AND rev<=(SELECT rev FROM changes WHERE file=? ORDER BY rev DESC LIMIT 1 OFFSET 500)',
      ).run(p.id, p.id)
    }
    return rev
  }
  return {
    grown,
    changed: new Set(now.keys()),
    write,
    done(rev?: number): Done {
      for (const [id, item] of now) item ? items.set(id, item) : items.delete(id)
      p.version = rev!
      p.updated = at
      hold(p.id, rev!, items)
      if (who.agent) did(p.id, who.agent, who.by, who.label ?? 'Edited', rev!, now.keys())
      touched(p.id)
      return { rev: rev!, changed: new Set(now.keys()), items }
    },
  }
}
export const history = (file: string): Change[] =>
  db
    .prepare('SELECT rev,at,by,agent,label FROM changes WHERE file=? ORDER BY rev DESC LIMIT 200')
    .all(file)
    .map((r) => ({
      rev: Number(r.rev),
      at: Number(r.at),
      by: String(r.by),
      ...(r.agent ? { agent: String(r.agent) } : {}),
      label: String(r.label),
    }))
type Step = { rev: number; at: number; agent: string | null; by: string; label: string; back: Edit[] }
const stepsOf = (file: string, where: string, ...values: (string | number)[]): Step[] =>
  db
    .prepare(`SELECT rev,at,agent,by,label,back FROM changes WHERE file=? AND ${where} ORDER BY rev DESC`)
    .all(file, ...values)
    .map((r) => ({ ...r, back: JSON.parse(String(r.back)) }) as Step)
// Takes back one change, or everything after a moment. It is a new change, so
// taking it back is possible too.
export const undo = (owner: string, p: Project, rev: number, all: boolean, who: Who) => editAll(owner, [undoing(p, rev, all, who)])[0]
export function undoing(p: Project, rev: number, all: boolean, who: Who) {
  const found = stepsOf(p.id, all ? 'rev>?' : 'rev=?', rev)
  if (!found.length) throw new Issue('This change is no longer in the history.', 404)
  return { p, list: possible(itemsOf(p), found.flatMap((s) => s.back)), who: { ...who, label: all ? 'Went back in time' : 'Undid ' + found[0].label }, step: found[0] }
}
// Takes back what one agent did since a moment. What others changed afterwards stays as
// they left it, also when it stands on something the agent made.
export function undoingAgent(p: Project, agent: string, since: number) {
  const first = db.prepare('SELECT min(rev) n FROM changes WHERE file=? AND agent=? AND at>=?').get(p.id, agent, since)!.n
  const items = itemsOf(p),
    others = new Map<string, true | string[]>()
  let list: Edit[] = [],
    steps = 0,
    kept = 0
  for (const s of first === null ? [] : stepsOf(p.id, 'rev>=?', Number(first))) {
    if (s.agent !== agent) {
      for (const e of s.back) {
        const old = others.get(e.id)
        others.set(e.id, 'set' in e && old !== true ? [...(old ?? []), ...Object.keys(e.set)] : true)
      }
      continue
    }
    steps++
    for (const e of s.back) {
      const later = others.get(e.id)
      if (!later) list.push(e)
      else if (later === true || !('set' in e)) kept++
      else {
        const set = Object.fromEntries(Object.entries(e.set).filter(([path]) => !later.some((o) => o === path || o.startsWith(path + '/') || path.startsWith(o + '/'))))
        if (Object.keys(set).length < Object.keys(e.set).length) kept++
        if (Object.keys(set).length) list.push({ id: e.id, set })
      }
    }
  }
  const needed = new Set<string>()
  for (const id of others.keys()) for (let up = items.get(id), n = 0; up && n < 60; up = items.get(up.in ?? ''), n++) needed.add(up.id)
  const all = list.length
  list = list.filter((e) => !('drop' in e && needed.has(e.id)))
  return { steps, kept: kept + all - list.length, list: possible(items, list) }
}
export const onlyBy = (file: string, agent: string) => !db.prepare('SELECT 1 FROM changes WHERE file=? AND agent IS NOT ? LIMIT 1').get(file, agent)
// How a file was after a step.
export function itemsAt(p: Project, rev: number): Items {
  const now = itemsOf(p)
  if (rev >= p.version) return now
  const kept = db.prepare('SELECT count(*) n,min(rev) first FROM changes WHERE file=?').get(p.id)!
  if (Number(kept.n) >= 500 && rev < Number(kept.first) - 1) throw new Issue('The history of this file begins at revision ' + kept.first + '. Compare from there.')
  const items: Items = new Map(now)
  for (const s of stepsOf(p.id, 'rev>?', rev)) for (const [id, v] of run(items, s.back).now) v ? items.set(id, v) : items.delete(id)
  return items
}
// The part, item and address of something in a file.
export function placeOf(p: Project, items: Items, id: string, cell?: string) {
  let top = items.get(id)
  for (let n = 0; top?.in && n < 60; n++) top = items.get(top.in)
  const part = top && kindOf(p).holds[top.type]?.length ? top.id : undefined
  return placeIn(p.kind!, part, items.get(id)?.type === 'block' ? undefined : id, cell)
}
export function removeContent(file: string) {
  held.delete(file)
  db.prepare('DELETE FROM items WHERE file=?').run(file)
  db.prepare('DELETE FROM changes WHERE file=?').run(file)
}
// Puts the first items in a new file, inside the transaction that makes it.
export function fill(file: string, kind: WorkKind, items = models[kind].blank(), temporary = false) {
  const insert = temporary ? db.prepare('INSERT INTO blank_items VALUES(?,?,?,?)') : put
  const all = new Map(items.map((i) => [i.id, i]))
  for (const i of items) {
    try {
      valid(models[kind], i, all)
    } catch (e) {
      throw e instanceof BadEdit ? new Issue(e.message) : e
    }
    insert.run(file, i.id, 1, JSON.stringify(i))
  }
}
// A picture inside such a file. The item keeps the id, and the same picture is
// stored once however often it is used.
export function keepPicture(owner: string, file: string, bytes: Uint8Array) {
  const picture = pendingPicture(owner, file, bytes)
  picture.store()
  return picture.id
}
export function pendingPicture(owner: string, file: string, bytes: Uint8Array) {
  const hash = digest(bytes)
  const known = db.prepare('SELECT id FROM files WHERE owner=? AND project=? AND hash=?').get(owner, file, hash)
  const key = known ? String(known.id) : id()
  return { id: key, store: () => { if (!known) storePicture(owner, file, bytes, hash, key) } }
}
// A copy has its own content. Pictures belong to one file, so they get new ids.
export function copyContent(owner: string, from: string, to: string) {
  const fresh = new Map<string, string>()
  for (const r of db.prepare('SELECT id FROM files WHERE owner=? AND project=?').all(owner, from)) {
    const bytes = storedFile(owner, String(r.id), from)
    if (bytes) fresh.set(String(r.id), keepPicture(owner, to, bytes))
  }
  for (const r of rows.all(from))
    put.run(to, r.id, 1, String(r.data).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (v) => fresh.get(v) ?? v))
}
