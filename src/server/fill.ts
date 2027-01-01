import type { z } from 'zod'
import { split } from '../kinds/doc/data'
import { Layout } from '../kinds/doc/layout'
import type { Project } from '../studio/model'
import { fillOptions, prepareFill, titled, type Found } from '../work/fill-sheet'
import type { Item } from '../work/model'
import { lineRuler } from './render'
import { db, Issue, read, storedFile, transaction } from './store'
import { fill, itemsOf, keepPicture, kindOf, open } from './work'
import { picture, picturesOf } from './work-draw'
import { createFile } from './workspace'

export { fillInput, fillOptions, type Filled } from '../work/fill-sheet'

// Pictures of this project by the words that describe them.
function shelf(owner: string, near: Project) {
  const names = new Map<string, Found>()
  const add = (name: unknown, at: Found) => {
    if (typeof name === 'string' && name.trim() && !names.has(titled(name))) names.set(titled(name), at)
  }
  const where = "p.owner=? AND json_extract(p.data,'$.archived')=0 AND COALESCE(json_extract(p.data,'$.org'),'')=? AND COALESCE(json_extract(p.data,'$.folder'),'')=?"
  const place = [owner, near.org ?? '', near.folder ?? '']
  for (const r of db.prepare(`SELECT i.file,i.data FROM items i JOIN projects p ON p.id=i.file WHERE ${where} AND instr(i.data,'"picture":')>0`).all(...place)) {
    const item = JSON.parse(String(r.data)) as Item
    if (typeof item.picture !== 'string') continue
    for (const name of [item.alt, item.name]) add(name, { file: String(r.file), id: item.picture })
  }
  for (const r of db.prepare(`SELECT p.id FROM projects p WHERE ${where} AND COALESCE(json_extract(p.data,'$.kind'),'design')='design'`).all(...place))
    for (const a of read(owner, String(r.id)).assets) {
      const id = !a.deleted && a.versions.at(-1)?.file
      if (id) add(a.title, { file: String(r.id), id })
    }
  return names
}

export async function fillFromSheet(owner: string, template: Project, input: z.infer<typeof fillOptions>, who: { event?: string; nonce?: string } = {}) {
  if (template.archived || (template.kind !== 'doc' && template.kind !== 'slides')) throw new Issue('Open a document or slides to fill.')
  const kind = template.kind,
    { p: sheet } = open(owner, input.sheetId)
  if (sheet.archived || sheet.kind !== 'sheet' || (sheet.org ?? '') !== (template.org ?? '') || (sheet.folder ?? '') !== (template.folder ?? ''))
    throw new Issue('Choose a sheet of the same project.')
  const { result, groups } = await prepareFill({ ...template, items: itemsOf(template) }, { ...sheet, items: itemsOf(sheet) }, input, {
    most: 200,
    shelf: async () => shelf(owner, template),
    size: (file, id) => storedFile(owner, id, file)?.length,
    async preview(items, seen) {
      const show = (id: string) => (seen.has(id) ? picturesOf(owner, seen.get(id)!.file)(id) : undefined)
      const png = await picture(kindOf(template), items, undefined, show, 640, 'webp')
      return 'data:image/webp;base64,' + png.toString('base64')
    },
    async layout(all) {
      const ruler = lineRuler()
      const make = () => new Layout(split(all), { measure: ruler.measure, font: ruler.family, picture: () => undefined })
      let l = make()
      for (let i = 0; i < 6 && (await ruler.learn()); i++) l = make()
      return l
    },
  })
  if (input.dryRun) return result
  const { files } = result
  return transaction(() => {
    const prior = who.nonce && db.prepare('SELECT result FROM requests WHERE owner=? AND nonce=?').get(owner, who.nonce)
    if (prior) return { ...result, files: JSON.parse(String(prior.result)) as typeof files }
    for (const { name, make } of groups) {
      const p = createFile(owner, { name, kind, org: template.org, folder: template.folder, items: [] }, who.event ?? 'Filled from ' + sheet.name)
      const kept = new Map<string, string>()
      const keep = (at: Found) => {
        if (!kept.has(at.id)) {
          const bytes = storedFile(owner, at.id, at.file)
          if (!bytes) throw new Issue('A picture is missing. Replace it and try again.')
          kept.set(at.id, keepPicture(owner, p.id, bytes))
        }
        return kept.get(at.id)!
      }
      fill(p.id, kind, make(keep))
      files.push({ fileId: p.id, name })
    }
    if (who.nonce) db.prepare('INSERT INTO requests VALUES(?,?,?)').run(owner, who.nonce, JSON.stringify(files))
    return result
  })
}
