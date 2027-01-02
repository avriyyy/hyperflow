import { copyTemplate, designOf } from './templates'
import type { Template } from '../library/model'
import type { Asset, Project } from '../studio/model'
import { stamp } from '../work/brand'
import { brandTokens, startingIn } from '../work/dress'
import { brandFor, wears } from './brand'
import { create, db, Issue, read, save, saveTokens } from './store'
import { anotherFile, forget } from './plan'
import { fill, removeContent } from './work'
import { forgetFile } from './trail'
import type { FileKind, Item } from '../work/model'

// Files and folders of one account. Folders are plain names, kept apart per
// organization. The web app and agents share these rules.
export function checkOrganization(owner: string, org: string) {
  if (
    org &&
    !db
      .prepare('SELECT 1 FROM organizations WHERE owner=? AND name=?')
      .get(owner, org)
  )
    throw new Issue('Organization not found.')
}
export function checkFolder(owner: string, org: string, folder: string) {
  if (
    folder &&
    !(org
      ? db
          .prepare(
            'SELECT 1 FROM orgfolders WHERE owner=? AND org=? AND name=?',
          )
          .get(owner, org, folder)
      : db
          .prepare('SELECT 1 FROM folders WHERE owner=? AND name=?')
          .get(owner, folder))
  )
    throw new Issue('Project unavailable.')
}
export function createFolder(owner: string, org: string, folder: string) {
  checkOrganization(owner, org)
  const { changes } = org
    ? db
        .prepare('INSERT OR IGNORE INTO orgfolders VALUES(?,?,?)')
        .run(owner, org, folder)
    : db.prepare('INSERT OR IGNORE INTO folders VALUES(?,?)').run(owner, folder)
  if (!changes) throw new Issue('Project already exists.')
}
export function createFile(
  owner: string,
  file: { name: string; temporary?: boolean; context?: string; org?: string; folder?: string; kind?: FileKind; items?: Item[]; template?: Template },
  event: string,
) {
  anotherFile(owner)
  const org = file.org || '',
    folder = file.folder || ''
  checkOrganization(owner, org)
  checkFolder(owner, org, folder)
  const p = create(file.name, file.context || '')
  p.boards[0].mode = 'canvas'
  if (org) p.org = org
  p.folder = folder
  const t = file.template && copyTemplate(owner, file.template, p.id)
  if (t && file.kind && file.kind !== t.kind) throw new Issue('Choose a template of the same kind.')
  const kind = t?.kind ?? file.kind
  const temporary = !!file.temporary && !t && !file.items
  if (kind && kind !== 'design') p.kind = kind
  // The style depends on the kind: documents can have a format of their own.
  const brand = brandFor(owner, p)
  if (kind && kind !== 'design') {
    p.boards = []
    const exact = t?.kind === 'doc' && t.items.some(i => i.type === 'styles' && i.preset)
    fill(p.id, kind, file.items ?? startingIn(exact ? undefined : brand, kind, t?.items), temporary)
  } else {
    if (t) Object.assign(p, designOf(t))
    if (brand) saveTokens(p, brandTokens(p.tokens ?? [], brand))
  }
  if (temporary) {
    p.version = 1
    db.prepare('INSERT INTO blank_files VALUES(?,?,?,?,?)').run(p.id, owner, p.version, JSON.stringify(p), brand ? stamp(brand, kind ?? 'design') : null)
    return p
  }
  // What came from elsewhere keeps its own look until someone asks for the brand.
  if (!file.items) wears(p, brand)
  db.prepare('INSERT OR IGNORE INTO places VALUES(?,?)').run(p.id, Date.now())
  return save(owner, p, event)
}
// Out of the trash for good, with its pictures and everything said in it.
export function purge(owner: string, p: Project) {
  if (!p.archived) throw new Issue('Move this file to the trash first.', 409)
  removeContent(p.id)
  forgetFile(p.id)
  for (const t of ['files', 'comment_files', 'audit', 'retired']) db.prepare(`DELETE FROM ${t} WHERE project=?`).run(p.id)
  for (const t of ['places', 'dressed']) db.prepare(`DELETE FROM ${t} WHERE file=?`).run(p.id)
  // A key for this file alone ends with it. One for all files moves on.
  db.prepare('UPDATE grants SET revoked=1 WHERE project=? AND NOT writeAccess&8').run(p.id)
  db.prepare('DELETE FROM projects WHERE id=? AND owner=?').run(p.id, owner)
  forget(owner)
}
export function listFolders(owner: string) {
  const rows = db
    .prepare(
      "SELECT '' AS org,name FROM folders WHERE owner=? UNION ALL SELECT org,name FROM orgfolders WHERE owner=? ORDER BY org,name",
    )
    .all(owner, owner)
  return {
    folders: rows.map((r) => ({
      name: String(r.name),
      organization: r.org ? String(r.org) : undefined,
    })),
    organizations: db
      .prepare('SELECT name FROM organizations WHERE owner=? ORDER BY name')
      .all(owner)
      .map((r) => String(r.name)),
  }
}
export function listFiles(owner: string) {
  return db
    .prepare(
      "SELECT id,json_extract(data,'$.name') AS name,json_extract(data,'$.kind') AS kind,json_extract(data,'$.org') AS org,json_extract(data,'$.folder') AS folder,json_extract(data,'$.updated') AS updated FROM projects WHERE owner=? AND json_extract(data,'$.archived')=0 ORDER BY lower(json_extract(data,'$.name')),id",
    )
    .all(owner)
    .map((r) => ({
      fileId: String(r.id),
      name: String(r.name),
      kind: String(r.kind ?? 'design'),
      organization: r.org ? String(r.org) : undefined,
      folder: r.folder ? String(r.folder) : undefined,
      updated: new Date(Number(r.updated)).toISOString(),
    }))
}
// The file that holds a page. Page ids are unique, so the text search only
// narrows down which file to open.
export function fileOfPage(owner: string, page: string) {
  return db
    .prepare(
      "SELECT id FROM projects WHERE owner=? AND instr(data,?)>0 AND EXISTS(SELECT 1 FROM json_each(data,'$.boards') WHERE json_extract(value,'$.id')=?)",
    )
    .get(owner, page, page)?.id as string | undefined
}
export { moveLayers, placePage, removePage, unlistIcon } from '../studio/act'
export const isIcon = (a: Asset) =>
  a.kind === 'Logo' && !a.deleted && !a.unlisted && !!a.versions.at(-1)?.vector
// Placed copies keep the markup they show now.
// What was said in a project goes with it. tasks.ts, which knows the conversations, puts itself in here.
export const onLeave = { project(_owner: string, _org: string, _folder: string) {} }
// A new name for a folder, or none to delete it. Its files stay.
export function changeFolder(owner: string, org: string, from: string, to: string) {
  const [table, where, keys] = org
    ? ['orgfolders', 'owner=? AND org=? AND name=?', [owner, org]]
    : ['folders', 'owner=? AND name=?', [owner]]
  const find = (folder: string) =>
    db.prepare(`SELECT 1 FROM ${table} WHERE ${where}`).get(...(keys as string[]), folder)
  if (!find(from)) throw new Issue('Project unavailable.', 404)
  if (to === from) return
  if (to && find(to)) throw new Issue('Project already exists.')
  if (to)
    db.prepare(`UPDATE ${table} SET name=? WHERE ${where}`).run(to, ...(keys as string[]), from)
  else db.prepare(`DELETE FROM ${table} WHERE ${where}`).run(...(keys as string[]), from)
  if (to) db.prepare('UPDATE tasks SET folder=? WHERE owner=? AND org=? AND folder=?').run(to, owner, org, from)
  else onLeave.project(owner, org, from)
  for (const t of ['brands', 'rules'])
    if (to) db.prepare(`UPDATE OR REPLACE ${t} SET folder=? WHERE owner=? AND org=? AND folder=?`).run(to, owner, org, from)
    else db.prepare(`DELETE FROM ${t} WHERE owner=? AND org=? AND folder=?`).run(owner, org, from)
  const files = db
    .prepare("SELECT id FROM projects WHERE owner=? AND json_extract(data,'$.folder')=? AND COALESCE(json_extract(data,'$.org'),'')=?")
    .all(owner, from, org)
    .map((r) => read(owner, String(r.id)))
  for (const p of files) {
    p.folder = to
    save(owner, p, to ? 'Project renamed' : 'Project deleted')
  }
}
export function pin(owner: string, p: Project, pinned: boolean) {
  const count = () =>
    Number(
      db
        .prepare(
          "SELECT COUNT(*) n FROM projects WHERE owner=? AND json_extract(data,'$.archived')=0 AND json_extract(data,'$.pinned')=1 AND COALESCE(json_extract(data,'$.org'),'')=?",
        )
        .get(owner, p.org || '')?.n,
    )
  if (pinned && !p.pinned && count() >= 4)
    throw new Issue('Only four pins are available.')
  p.pinned = pinned
}
// Layers keep their place on the canvas and leave a frame that stays behind.
