import sharp from 'sharp'
import cards from '../library/cards.json'
import type { Template, TemplateCard } from '../library/model'
import type { Project } from '../studio/model'
import { models } from '../work/models'
import { db, id, Issue, read, storedFile, transaction } from './store'
import { itemsOf, keepPicture } from './work'
import { documentLayout, picture, picturesOf } from './work-draw'
import { render } from './render'
import { forget, room } from './plan'
import { name, uid } from './schema'
import { coverPlan, documentChoice, formatTemplate } from '../kinds/doc/template'
import { split } from '../kinds/doc/data'

const files = import.meta.glob<Template>('../library/templates/*/*.ts', { import: 'default' })
// Show a range of file types before anyone has chosen one.
const first = ['pitch', 'instagram', 'story', 'meeting', 'org', 'sales-dashboard', 'sidang', 'menu', 'app']
const rank = (id: string) => first.includes(id) ? first.indexOf(id) : first.length
const catalog = [...cards].sort((a,b) => rank(a.id) - rank(b.id))
export function templates(owner: string): TemplateCard[] {
  const own = db.prepare('SELECT card FROM templates WHERE owner=? ORDER BY rowid DESC').all(owner)
  return [...own.map((r) => JSON.parse(String(r.card))).filter((c: TemplateCard) => !c.piece && !c.asset), ...catalog]
}
export async function template(owner: string, key: string): Promise<Template> {
  const card = (cards as TemplateCard[]).find((c) => c.id === key)
  if (card) return files['../library/templates/' + card.kind + '/' + key + '.ts']()
  const row = db.prepare('SELECT card,data FROM templates WHERE owner=? AND id=?').get(owner, key)
  if (!row) throw new Issue('Template unavailable.', 404)
  return { ...JSON.parse(String(row.card)), items: JSON.parse(String(row.data)) }
}
type Design = Pick<Project, 'boards' | 'tokens' | 'themes' | 'assets'>
export const designOf = (t: Template) => t.items[0].canvas as Design
export function pages(t: Template) {
  if (t.kind === 'design') return designOf(t).boards
  const parts = models[t.kind].parts?.(new Map(t.items.map((i) => [i.id, i]))) ?? []
  return t.kind === 'sheet' ? parts.filter((p) => p.hint === 'All cells' || p.hint?.startsWith('Chart')) : parts
}
// Pictures have their own lifetime, independent of both the original and future copies.
export function copyTemplate(owner: string, t: Template, to: string, take?: string[]): Template & { take?: string[] } {
  const keys = new Map<string, string>()
  const data = JSON.stringify(t.items)
  if (t.group === 'Yours')
    for (const r of db.prepare('SELECT id FROM files WHERE owner=? AND project=?').all(owner, t.id)) {
      const key = String(r.id)
      if (!data.includes(key)) continue
      const bytes = storedFile(owner, key, t.id)
      if (bytes) keys.set(key, keepPicture(owner, to, bytes))
    }
  if (t.kind === 'design') for (const b of designOf(t).boards) {
    keys.set(b.id, id())
    for (const i of b.items) keys.set(i.id, id())
  }
  const fresh = <T>(v: T): T => v && JSON.parse(JSON.stringify(v).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (v) => keys.get(v) ?? v))
  return { ...t, items: fresh(t.items), ...(take && { take: fresh(take) }) }
}
async function plan(p: Project) {
  if (p.kind !== 'doc') throw new Issue('Select a document to save its format.')
  return coverPlan(await documentLayout(itemsOf(p)), p.version)
}
export async function previewFormat(owner: string, project: unknown, input?: unknown) {
  const p = read(owner, uid.parse(project)), review = await plan(p)
  const choice = input ? documentChoice.parse(input) : { version: review.version, through: review.through, fields: {} }
  const items = formatTemplate(split(itemsOf(p)), review, choice)
  const bytes = choice.through ? await picture(models.doc, new Map(items.map(i => [i.id, i])), 'page-1', picturesOf(owner, p.id), 480, 'webp') : undefined
  return { ...review, image: bytes && 'data:image/webp;base64,' + Buffer.from(bytes).toString('base64') }
}
export async function manageTemplate(owner: string, input: { project?: unknown; title?: unknown; template?: unknown; remove?: unknown; format?: unknown }) {
  const format = input.project && input.format ? await plan(read(owner, uid.parse(input.project))) : undefined
  return transaction(() => {
    if (input.project) {
      const p = read(owner, uid.parse(input.project))
      const { assets, tokens, themes } = p
      const boards = p.boards.filter((b) => b.mode !== 'paper').map(({ comments, ...b }) => b)
      const kind = p.kind ?? 'design', key = id()
      if (format && p.version !== format.version) throw new Issue('The document changed. Review the cover again before saving.')
      const items = format
        ? formatTemplate(split(itemsOf(p)), format, input.format === true
          ? { version: format.version, through: format.through, fields: {} } : documentChoice.parse(input.format))
        : kind === 'design'
        ? [{ id: 'canvas', at: 'a0', type: 'design', canvas: { boards, assets, tokens, themes } }]
        : [...itemsOf(p).values()].filter((i) => !['comment', 'suggestion'].includes(i.type))
      const card = { id: key, kind, title: name.parse(input.title ?? p.name), group: 'Yours',
        about: format ? [format.paper, format.body, format.citation].join(' · ') : '', tags: format ? ['document format'] : [] }
      room(owner, 0)
      const t = copyTemplate(owner, { ...card, id: p.id, items }, key)
      const saved = { ...card, parts: pages(t).length }
      db.prepare('INSERT INTO templates VALUES(?,?,?,?)').run(owner, key, JSON.stringify(saved), JSON.stringify(t.items))
      forget(owner)
      return saved
    }
    const key = uid.parse(input.template)
    const r = db.prepare('SELECT card FROM templates WHERE owner=? AND id=?').get(owner, key)
    if (!r) throw new Issue('Template unavailable.', 404)
    if (input.remove === true) {
      db.prepare('DELETE FROM files WHERE owner=? AND project=?').run(owner, key)
      db.prepare('DELETE FROM templates WHERE owner=? AND id=?').run(owner, key)
      forget(owner)
      return { removed: key }
    }
    const card = { ...JSON.parse(String(r.card)), title: name.parse(input.title) }
    db.prepare('UPDATE templates SET card=? WHERE owner=? AND id=?').run(JSON.stringify(card), owner, key)
    return card
  })
}

let last: Promise<unknown> = Promise.resolve()
const cache = new Map<string, Buffer>()
export async function templatePicture(owner: string, key: string, url: URL) {
  const page = Number(url.searchParams.get('page') ?? 1), width = url.searchParams.has('page') ? 1440 : 600
  const t = await template(owner, key)
  const mine = t.group === 'Yours'
  const k = key + '/' + page + '/' + width
  const drawing = last.then(async () => {
    if (cache.has(k)) return cache.get(k)!
    const parts = pages(t)
    if (mine && ((!parts.length && page === 1) || (parts[page - 1] && t.kind === 'design' && !designOf(t).boards[page - 1].items.some((i) => !i.hidden))))
      return sharp({ create: { width, height: Math.round(width * 0.65), channels: 3, background: '#fff' } }).webp().toBuffer()
    const part = parts[page - 1]
    if (!part) throw new Issue('Page unavailable.', 404)
    let bytes: Buffer
    if (t.kind === 'design') {
      const { boards, assets } = designOf(t), b = boards[page - 1]
      const png = await render(b.items, undefined, { owner, project: key, assets, sees: () => true }, { format: 'png', fit: width, background: b.background })
      bytes = await sharp(png.bytes).webp().toBuffer()
    } else bytes = await picture(models[t.kind], new Map(t.items.map((i) => [i.id, i])), part.id, picturesOf(owner, key), width, 'webp')
    cache.set(k, bytes)
    if (cache.size > 256) cache.delete(cache.keys().next().value!)
    return bytes
  })
  last = drawing.catch(() => {})
  return new Response(new Uint8Array(await drawing), { headers: {
    'Content-Type': 'image/webp', 'Cache-Control': mine ? 'private, no-store' : 'private, max-age=31536000, immutable',
  } })
}
