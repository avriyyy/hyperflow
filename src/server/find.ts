import { ancestors } from '../studio/gestures'
import type { Project } from '../studio/model'
import { bounds } from '../work/plan'
import { models } from '../work/models'
import type { FileKind, Item, WorkKind } from '../work/model'
import { db, tidyFile } from './store'

export type Hit = { part?: string; item?: string; cell?: string; text: string }
export type FoundFile = { id: string; name: string; kind: FileKind; org?: string; folder?: string; hits: Hit[] }
type Where = {
  // Only these files, for a key that opens one.
  file?: string
  org?: string
  folder?: string
  // Only these pages of designs, for a key that sees some of them.
  pages?: Set<string>
  most?: number
}

// SQLite only knows the capitals of English. Other letters are compared here afterwards,
// so the database may let a few too many through.
function sieve(word: string) {
  const plain = word.match(/[\x20-\x7e]+/g)?.sort((a, b) => b.length - a.length)[0]
  if (plain) return { sql: 'instr(lower(DATA),?)>0', values: [plain] }
  const forms = [...new Set([word, word.toUpperCase(), word[0].toUpperCase() + word.slice(1)])]
  return { sql: '(' + forms.map(() => 'instr(DATA,?)>0').join(' OR ') + ')', values: forms }
}
// The words around the first one that was found.
function around(text: string, words: string[]) {
  const flat = text.replace(/\s+/g, ' ').trim(),
    at = Math.max(0, flat.toLowerCase().indexOf(words[0]) - 40)
  return (at ? '…' : '') + flat.slice(at, at + 140) + (flat.length > at + 140 ? '…' : '')
}

// Words over the contents of all files, the newest file first. It stops after a fixed
// time, because nothing else runs on the server while it looks.
export function find(owner: string, query: string, { file, org, folder, pages, most = bounds.found }: Where = {}) {
  const words = query.toLowerCase().split(/[\s"\\]+/).filter(Boolean).slice(0, 6)
  const files: FoundFile[] = []
  let count = 0,
    more = false
  if (!words.length) return { files, more }
  const until = performance.now() + bounds.search
  const has = (text: string) => {
    const low = text.toLowerCase()
    return words.every((w) => low.includes(w))
  }
  const sieves = words.map(sieve),
    values = sieves.flatMap((s) => s.values),
    test = (data: string) => sieves.map((s) => s.sql.replaceAll('DATA', data)).join(' AND ')
  const list = db
    .prepare(
      `SELECT id,json_extract(data,'$.name') name,coalesce(json_extract(data,'$.kind'),'design') kind,json_extract(data,'$.org') org,json_extract(data,'$.folder') folder
       FROM projects WHERE owner=? AND json_extract(data,'$.archived')=0 ORDER BY json_extract(data,'$.updated') DESC`,
    )
    .all(owner)
    .filter((p) => (!file || p.id === file) && (org === undefined || (p.org || '') === org) && (folder === undefined || (p.folder || '') === folder))
  const items = db.prepare(`SELECT id,data FROM items WHERE file=? AND data IS NOT NULL AND ${test('data')}`),
    design = db.prepare(`SELECT data FROM projects WHERE id=? AND ${test('data')}`),
    above = db.prepare(`SELECT json_extract(data,'$.in') up FROM items WHERE file=? AND id=?`)
  for (const p of list) {
    if (count >= most || performance.now() > until) {
      more = true
      break
    }
    const id = String(p.id),
      kind = p.kind as FileKind,
      hits: Hit[] = []
    const add = (hit: Hit) => {
      if (count >= most) return (more = true)
      count++
      return void hits.push({ ...hit, text: around(hit.text, words) })
    }
    if (kind === 'design') {
      const row = design.get(id, ...values)
      if (row) inDesign(tidyFile(JSON.parse(String(row.data)) as Project), has, add, pages)
    } else
      for (const r of items.iterate(id, ...values)) {
        const item = JSON.parse(String(r.data)) as Item,
          model = models[kind as WorkKind]
        const found = model.find?.(item, words) ?? [{ text: item.type === 'comment' ? (item.thread as { text: string }[]).map((s) => s.text).join(' ') : model.words(item) }].filter((v) => has(v.text))
        if (!found.length) continue
        let part = item.id
        for (let up = item.in, n = 0; up && n < 60; up = above.get(id, up)?.up as string | undefined, n++) part = up
        const stands = !item.in && !model.holds[item.type]?.length
        if (found.some((v) => add({ ...(stands ? {} : { part }), item: item.id, ...v }))) break
        if (performance.now() > until) {
          more = true
          break
        }
      }
    if (hits.length || has(String(p.name)))
      files.push({ id, name: String(p.name), kind, ...(p.org ? { org: String(p.org) } : {}), ...(p.folder ? { folder: String(p.folder) } : {}), hits })
  }
  return { files, more }
}
function inDesign(p: Project, has: (text: string) => boolean, add: (hit: Hit) => unknown, pages?: Set<string>) {
  for (const b of p.boards) {
    if (b.mode === 'paper' || (pages && !pages.has(b.id))) continue
    if (has(b.name)) add({ part: b.id, text: b.name })
    for (const c of b.comments ?? []) {
      const text = [c.body, ...(c.replies ?? []).map((r) => r.body)].join(' ')
      if (has(text)) add({ part: b.id, text })
    }
    for (const i of b.items) {
      const text = i.graphic?.type === 'Text' ? i.graphic.content : (i.graphic?.name ?? '')
      if (!has(text) || i.hidden || ancestors(i, b.items).some((f) => f.hidden)) continue
      if (add({ part: b.id, item: i.id, text })) return
    }
  }
}
