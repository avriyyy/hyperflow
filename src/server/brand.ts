import type { Project } from '../studio/model'
import { plain, stamp } from '../work/brand'
import { brandTokens } from '../work/dress'
import type { Brand } from '../work/kind'
import type { FileKind, Edit } from '../work/model'
import { formatOf } from '../kinds/doc/format'
import { brandOf, setBrand } from './projects'
import { db, Issue, read, save, saveTokens } from './store'
import { edit, itemsOf, kindOf } from './work'

// The brand of a project in its files. A new file starts with it. One that is there
// already takes it when someone asks, and follows from then on.

type Who = { by: string; agent?: string }
export const brandFor = (owner: string, p: Project) => {
  const brand = p.folder ? brandOf(owner, p.org ?? '', p.folder) : undefined
  return plain(brand, p.kind ?? 'design') ? undefined : brand
}
const note = db.prepare('INSERT INTO dressed VALUES(?,?) ON CONFLICT(file) DO UPDATE SET stamp=excluded.stamp')
export const wears = (p: Project, brand?: Brand) => brand && void note.run(p.id, stamp(brand, p.kind ?? 'design'))

function put(owner: string, p: Project, brand: Brand, who: Who) {
  const label = 'Used the style of ' + p.folder
  let rev = p.version
  if ((p.kind ?? 'design') === 'design') {
    const tokens = brandTokens(p.tokens ?? [], brand)
    if (JSON.stringify(tokens) !== JSON.stringify(p.tokens ?? [])) {
      saveTokens(p, tokens)
      rev = save(owner, p, label).version
    }
  } else {
    const edits: Edit[] = kindOf(p).dress?.(itemsOf(p), brand) ?? []
    if (edits.length) rev = edit(owner, p, edits, { ...who, label }).rev
  }
  wears(p, brand)
  return rev
}
// The documents of a project look like this one from now on.
export function takeFormat(owner: string, org: string, folder: string, file: string) {
  const p = read(owner, file)
  if (p.kind !== 'doc') throw new Issue('Take the format from a document.')
  const brand = setBrand(owner, org, folder, { ...(brandOf(owner, org, folder) ?? { colors: [] }), doc: formatOf(itemsOf(p), p.name) })
  if (p.folder === folder && (p.org ?? '') === org) wears(p, brand)
  return brand
}
export async function dressFile(owner: string, file: string, who: Who) {
  const p = read(owner, file),
    brand = brandFor(owner, p)
  if (p.archived) throw new Issue('Restore this file before editing.', 409)
  if (!brand) throw new Issue(p.folder ? 'This project has no style yet.' : 'This file is not in a project.')
  const rev = put(owner, p, brand, who)
  return { rev: await follow(owner, [file], who).then((n) => n.get(file) ?? rev) }
}
// All files that wear an older version, or also those that never had it.
export async function dressProject(owner: string, org: string, folder: string, all: boolean, who: Who) {
  const brand = brandOf(owner, org, folder)
  if (!brand || plain(brand, 'doc')) throw new Issue('This project has no style yet.')
  const files = db
    .prepare(
      `SELECT p.id,d.stamp,coalesce(json_extract(p.data,'$.kind'),'design') kind FROM projects p LEFT JOIN dressed d ON d.file=p.id WHERE p.owner=? AND json_extract(p.data,'$.archived')=0
       AND coalesce(json_extract(p.data,'$.org'),'')=? AND coalesce(json_extract(p.data,'$.folder'),'')=?`,
    )
    .all(owner, org, folder)
    .filter((r) => !plain(brand, r.kind as FileKind) && r.stamp !== stamp(brand, r.kind as FileKind) && (all || r.stamp !== null))
    .map((r) => String(r.id))
  const failed: string[] = []
  for (const id of files) {
    const p = read(owner, id)
    try {
      put(owner, p, brand, who)
    } catch (e) {
      if (!(e instanceof Issue)) throw e
      failed.push(p.name)
    }
  }
  await follow(owner, files, who)
  return { files: files.length - failed.length, failed }
}
// A chart on a slide has the new colors as well, once its sheet has them.
async function follow(owner: string, files: string[], who: Who) {
  const changed = new Set(files),
    revs = new Map<string, number>()
  const linked = db
    .prepare(
      `SELECT i.file,i.id,json_extract(i.data,'$.source.file') f FROM items i JOIN projects p ON p.id=i.file
       WHERE p.owner=? AND json_extract(p.data,'$.archived')=0 AND i.data IS NOT NULL AND instr(i.data,'"source":{')>0 AND json_type(i.data,'$.picture')='text'`,
    )
    .all(owner)
    .filter((r) => changed.has(String(r.f)) || changed.has(String(r.file)))
  if (!linked.length) return revs
  const { renew } = await import('./living')
  for (const r of linked.slice(0, 100))
    try {
      revs.set(String(r.file), (await renew(owner, read(owner, String(r.file)), String(r.id), who)).rev)
    } catch (e) {
      // It keeps its last picture, and the check lists it.
      if (!(e instanceof Issue)) throw e
    }
  return revs
}
