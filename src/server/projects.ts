import { z } from 'zod'
import { coverPage } from '../studio/cover'
import type { Project, Summary } from '../studio/model'
import type { Brand } from '../work/kind'
import { brandShape } from '../work/shapes'
import { db, id, Issue, read, save, storedFile, transaction } from './store'
import { copyContent, keepPicture } from './work'
import { checkFolder } from './workspace'

// A project is a folder with an order for its files and a brand they share.
// The lists show every file of a person, and a design can be megabytes. What the
// list needs from one is read again only after a change.
const known = new Map<string, { version: number; summary: Summary }>()
export function summaries(owner: string): Summary[] {
  const whole = db.prepare('SELECT data FROM projects WHERE id=?')
  return db
    .prepare('SELECT p.id,p.version,l.n,d.stamp FROM projects p LEFT JOIN places l ON l.file=p.id LEFT JOIN dressed d ON d.file=p.id WHERE p.owner=?')
    .all(owner)
    .map((row) => {
      const key = String(row.id)
      let at = known.get(key)
      if (at?.version !== row.version) {
        const p = JSON.parse(String(whole.get(key)!.data)) as Project
        at = { version: p.version, summary: summary(p) }
        if (known.size > 5000) known.clear()
        known.set(key, at)
      }
      return { ...at!.summary, ...(row.n === null ? {} : { place: Number(row.n) }), ...(row.stamp ? { brand: String(row.stamp) } : {}) }
    })
    .sort((a, b) => b.updated - a.updated)
}
export function blankTabs(owner: string) {
  return db.prepare('SELECT data FROM blank_files WHERE owner=?').all(owner)
    .map((row) => summary(JSON.parse(String(row.data)) as Project))
}
function summary(p: Project): Summary {
  const picture = p.assets.find((a) => !a.deleted && a.versions.at(-1)?.file)
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    archived: p.archived,
    org: p.org,
    public: p.public,
    updated: p.updated,
    activity: p.events[0]?.text,
    version: p.version,
    thumbnail: p.thumbnail,
    drawn: !!coverPage(p) || (!!p.kind && p.kind !== 'design'),
    count: p.boards.filter((b) => b.mode !== 'paper').length,
    folder: p.folder,
    pinned: p.pinned,
    cover: picture?.versions.at(-1)?.file,
  }
}

const files = z.array(z.string().uuid()).max(2000)
// The order of the tabs. It is no change to the files themselves.
export function arrange(owner: string, input: unknown) {
  const mine = db.prepare('SELECT 1 FROM projects WHERE id=? AND owner=?'),
    put = db.prepare('INSERT INTO places VALUES(?,?) ON CONFLICT(file) DO UPDATE SET n=excluded.n')
  transaction(() => files.parse(input).forEach((file, n) => mine.get(file, owner) && put.run(file, n)))
}
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
// A copy next to the original. It has its own pictures and is shared with nobody.
export function duplicate(owner: string, file: string) {
  const from = read(owner, file)
  const key = id()
  const fresh = new Map<string, string>([[from.id, key]])
  if (!from.kind || from.kind === 'design')
    for (const r of db.prepare('SELECT id FROM files WHERE owner=? AND project=?').all(owner, from.id)) {
      const bytes = storedFile(owner, String(r.id), from.id)
      if (bytes) fresh.set(String(r.id), keepPicture(owner, key, bytes))
    }
  const p = JSON.parse(JSON.stringify(from).replace(uuid, (v) => fresh.get(v) ?? v)) as Project
  Object.assign(p, { id: key, version: 0, name: (from.name + ' copy').slice(0, 100), events: [], public: false, viewers: [], pinned: false })
  for (const b of p.boards) delete (b as { comments?: unknown }).comments
  if (p.kind && p.kind !== 'design') copyContent(owner, from.id, key)
  const made = save(owner, p, 'Copied from ' + from.name)
  // Right behind the original.
  const place = db.prepare('SELECT n FROM places WHERE file=?').get(from.id)
  if (place) db.prepare('INSERT INTO places VALUES(?,?)').run(key, Number(place.n) + 0.5)
  db.prepare('INSERT INTO dressed SELECT ?,stamp FROM dressed WHERE file=?').run(key, from.id)
  return made
}

export function brandOf(owner: string, org = '', folder = ''): Brand | undefined {
  const row = db.prepare('SELECT data FROM brands WHERE owner=? AND org=? AND folder=?').get(owner, org, folder)
  return row && JSON.parse(String(row.data))
}
export function setBrand(owner: string, org: string, folder: string, input: unknown) {
  if (!folder) throw new Issue('Drafts have no brand. Move the file to a project first.')
  checkFolder(owner, org, folder)
  const brand = brandShape.parse(input)
  db.prepare('INSERT INTO brands VALUES(?,?,?,?) ON CONFLICT(owner,org,folder) DO UPDATE SET data=excluded.data').run(owner, org, folder, JSON.stringify(brand))
  return brand
}
