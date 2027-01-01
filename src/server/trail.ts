import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { Project } from '../studio/model'
import type { Activity, TakenBack } from '../work/trail'
import { bounds } from '../work/plan'
import type { Edit } from '../work/model'
import { changes, hintsOf } from './hints'
import { touched } from './live'
import { rulesFor } from './rules'
import { db, Issue, read, root, save } from './store'
import { editAll, onlyBy, undoingAgent, type Who } from './work'

// What each key did, in which files, and the way back. Files made of items keep every
// step with the key that made it. A design is one piece, so it is kept as it was before
// an agent began, again after a while of work.
db.exec(`
CREATE TABLE IF NOT EXISTS trail(n INTEGER PRIMARY KEY,grantId TEXT,file TEXT,tool TEXT,first INTEGER,last INTEGER,times INTEGER);
CREATE INDEX IF NOT EXISTS trail_of ON trail(grantId,file,tool,last);
CREATE INDEX IF NOT EXISTS trail_in ON trail(file);
CREATE TABLE IF NOT EXISTS manners(grantId TEXT PRIMARY KEY,suggest INTEGER);
`)
const day = 86_400_000
const lately = db.prepare('SELECT n FROM trail WHERE grantId=? AND file=? AND tool=? AND last>? ORDER BY last DESC LIMIT 1')
let written = 0
// The same tool in the same file within a few minutes is one line.
export function note(grant: string, file: string, tool: string) {
  const now = Date.now()
  const prior = tool === 'made' ? undefined : lately.get(grant, file, tool, now - bounds.sitting)
  if (prior) return void db.prepare('UPDATE trail SET last=?,times=times+1 WHERE n=?').run(now, prior.n)
  db.prepare('INSERT INTO trail(grantId,file,tool,first,last,times) VALUES(?,?,?,?,?,1)').run(grant, file, tool, now, now)
  if (written++ % 200 === 0) {
    db.prepare('DELETE FROM trail WHERE last<?').run(now - bounds.trail * day)
    sweep(now)
  }
}

// ---- Designs as they were ----
const attic = join(root, 'earlier')
const seen = new Map<string, number>()
type Kept = { path: string; grant: string; file: string; at: number }
const kept = (): Kept[] =>
  existsSync(attic)
    ? readdirSync(attic).flatMap((f) => {
        const [grant, file, at] = f.split('.')
        return at ? [{ path: join(attic, f), grant, file, at: Number(at) }] : []
      })
    : []
function sweep(now: number) {
  for (const k of kept()) if (now - k.at > bounds.earlier * day) rmSync(k.path, { force: true })
}
export function keepEarlier(grant: string, p: Project) {
  const key = grant + '.' + p.id,
    now = Date.now()
  if (!seen.has(key)) {
    if (seen.size > 2000) seen.clear()
    seen.set(key, Math.max(0, ...kept().filter((k) => k.grant === grant && k.file === p.id).map((k) => k.at)))
  }
  if (now - seen.get(key)! < bounds.sitting) return
  mkdirSync(attic, { recursive: true, mode: 0o700 })
  writeFileSync(join(attic, key + '.' + now + '.gz'), gzipSync(JSON.stringify(p), { level: 3 }), { mode: 0o600 })
  seen.set(key, now)
}
export function forgetFile(file: string) {
  db.prepare('DELETE FROM trail WHERE file=?').run(file)
  for (const k of kept()) if (k.file === file) rmSync(k.path, { force: true })
}
// A design goes back whole. Its name, place and people stay, and so do pictures that came
// since, out of sight, because a page that is open may still show them.
export function putBack(owner: string, p: Project, old: Project, event: string) {
  const { name, folder, org, archived, pinned, version, events } = p
  const pictures = p.assets.filter((a) => !old.assets.some((b) => b.id === a.id)).map((a) => ({ ...a, unlisted: true }))
  return save(owner, { ...old, public: p.public, viewers: p.viewers, name, folder, org, archived, pinned, version, events, assets: [...old.assets, ...pictures] } as Project, event)
}

// ---- Suggestions instead of edits ----
export const keySuggests = (grant: string) => !!db.prepare('SELECT suggest FROM manners WHERE grantId=?').get(grant)?.suggest
export const keySuggest = (grant: string, on: boolean) =>
  void db.prepare('INSERT INTO manners VALUES(?,?) ON CONFLICT(grantId) DO UPDATE SET suggest=excluded.suggest').run(grant, +on)
// A file the agent made itself, and that nobody else has changed, is its own draft.
export function onlySuggests(owner: string, grant: Record<string, unknown>, p: Project) {
  if (!keySuggests(String(grant.id)) && !rulesFor(owner, p)?.suggest) return false
  const mine = 'Agent · ' + grant.name + ' · '
  if (!p.events.at(-1)?.text.startsWith(mine)) return true
  return p.kind && p.kind !== 'design' ? !onlyBy(p.id, String(grant.id)) : p.events.some((e) => !e.text.startsWith(mine))
}

// ---- For the person ----
const grantOf = (owner: string, id: string) => {
  const g = db.prepare('SELECT id,name FROM grants WHERE id=? AND owner=?').get(id, owner)
  if (!g) throw new Issue('This connection is gone.', 404)
  return { id: String(g.id), name: String(g.name) }
}
const about = db.prepare("SELECT json_extract(data,'$.name') name,coalesce(json_extract(data,'$.kind'),'design') kind,json_extract(data,'$.archived') archived FROM projects WHERE id=? AND owner=?")
export function activity(owner: string, id: string): Activity {
  const g = grantOf(owner, id)
  const files = new Map<string, Activity['files'][number]>()
  const at = (file: string) => {
    let f = files.get(file)
    if (!f) {
      const r = file ? about.get(file, owner) : undefined
      files.set(file, (f = { id: file, name: r ? String(r.name) : file ? 'Deleted file' : 'The workspace', kind: (r?.kind ?? 'design') as Activity['files'][number]['kind'], ...(r?.archived ? { archived: true } : {}), ...(file && !r ? { gone: true } : {}), last: 0, did: [] }))
    }
    return f
  }
  const add = (file: string, when: number, text: string, times: number, changed: boolean) => {
    const f = at(file)
    f.last = Math.max(f.last, when)
    f.did.push({ at: when, text, times, changed })
  }
  const stepped = new Set<string>()
  for (const r of db.prepare('SELECT c.file,c.at,c.label FROM changes c JOIN projects p ON p.id=c.file WHERE c.agent=? AND p.owner=? ORDER BY c.at DESC LIMIT 400').all(g.id, owner)) {
    stepped.add(String(r.file))
    add(String(r.file), Number(r.at), String(r.label), 1, true)
  }
  for (const r of db.prepare('SELECT file,tool,last,times FROM trail WHERE grantId=? ORDER BY last DESC LIMIT 400').all(g.id)) {
    const tool = String(r.tool),
      file = String(r.file)
    // The history of the file says it better.
    if (tool === 'edit_file' && stepped.has(file)) continue
    add(file, Number(r.last), tool === 'made' ? 'Made this file' : hintsOf(tool).title, Number(r.times), tool === 'made' || (changes(tool) && tool !== 'check_file'))
  }
  for (const f of files.values()) f.did.sort((a, b) => b.at - a.at)
  return { suggest: keySuggests(g.id), files: [...files.values()].sort((a, b) => b.last - a.last) }
}
// Takes back everything a key did since a moment, in all files or in none. `look` only says
// what would happen.
export function takeBack(owner: string, id: string, since: number, { look, sure }: { look?: boolean; sure?: boolean }): TakenBack {
  const g = grantOf(owner, id),
    who: Who = { by: 'Hyperflow', label: ('Took back what ' + g.name + ' did').slice(0, 200) },
    mine = 'Agent · ' + g.name + ' · '
  const list = db
    .prepare(
      `SELECT DISTINCT file FROM changes WHERE agent=?1 AND at>=?2 UNION SELECT DISTINCT file FROM trail WHERE grantId=?1 AND last>=?2 AND file<>''`,
    )
    .all(g.id, since)
    .map((r) => String(r.file))
  const files: TakenBack['files'] = [],
    edits: { p: Project; list: Edit[]; who: Who }[] = [],
    saves: (() => void)[] = [],
    news: string[] = []
  let snapshots: Kept[] | undefined
  for (const file of list) {
    const row = about.get(file, owner)
    if (!row || row.archived) continue
    const p = read(owner, file),
      kind = p.kind ?? 'design',
      say = (v: Partial<TakenBack['files'][number]> & { how: 'steps' | 'earlier' | 'trash' | 'stays' }) => files.push({ id: file, name: p.name, kind, ...v }),
      made = db.prepare("SELECT 1 FROM trail WHERE grantId=? AND file=? AND tool='made' AND first>=?").get(g.id, file, since)
    const alone = kind === 'design' ? p.events.every((e) => e.text.startsWith(mine)) : onlyBy(file, g.id)
    if (made && alone) {
      say({ how: 'trash' })
      saves.push(() => save(owner, { ...p, archived: true, public: false, viewers: [] }, 'File archived'))
      continue
    }
    if (kind !== 'design') {
      const back = undoingAgent(p, g.id, since)
      if (!back.steps) continue
      say({ how: back.list.length ? 'steps' : 'stays', steps: back.steps, ...(back.kept ? { kept: back.kept } : {}) })
      if (back.list.length) edits.push({ p, list: back.list, who })
      continue
    }
    const worked = db.prepare('SELECT tool FROM trail WHERE grantId=? AND file=? AND last>=?').all(g.id, file, since)
    if (!worked.some((r) => changes(String(r.tool)))) continue
    snapshots ??= kept().filter((k) => k.grant === g.id).sort((a, b) => a.at - b.at)
    const own = snapshots.filter((k) => k.file === file)
    // The one just before that moment, unless the agent did nothing between them.
    const after = own.findIndex((k) => k.at >= since)
    const before = after < 0 ? own.at(-1) : own[after - 1]
    const between = before && db.prepare('SELECT 1 FROM trail WHERE grantId=? AND file=? AND last>=? AND first<?').get(g.id, file, since, own[after]?.at ?? Infinity)
    const from = between ? before : own[after]
    if (!from) {
      say({ how: 'stays' })
      continue
    }
    const old = JSON.parse(gunzipSync(readFileSync(from.path)).toString()) as Project
    if (old.version === p.version) continue
    const mixed = p.events.slice(0, p.version - old.version).some((e) => !e.text.startsWith(mine))
    say({ how: 'earlier', at: from.at, ...(mixed ? { mixed } : {}) })
    saves.push(() => putBack(owner, p, old, 'Took back what ' + g.name + ' did'))
    news.push(file)
  }
  const mixed = files.filter((f) => f.mixed)
  if (look) return { files }
  if (mixed.length && !sure) throw new Issue('Others changed ' + mixed.map((f) => f.name).join(' and ') + ' after the agent. Those changes go too.', 409)
  editAll(owner, edits, () => saves.forEach((run) => run()))
  news.forEach(touched)
  return { files }
}
