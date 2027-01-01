import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import type { Project } from '../studio/model'
import { formats, kindFor } from '../work/files'
import type { Item, WorkKind } from '../work/model'
import { models } from '../work/models'
import type { Along } from '../work/task'
import { raster } from './raster'
import { db, id as newId, Issue, root, transaction } from './store'
import { vector } from './vector'
import { fill, keepPicture } from './work'

// Files a person hands to an agent with a message. They stay with the conversation and go
// when it goes. What an agent can read of them is made once, when they arrive, so a file that
// does not open says so before the message is sent.
db.exec(`CREATE TABLE IF NOT EXISTS attached(id TEXT PRIMARY KEY,owner TEXT,task TEXT,name TEXT,kind TEXT,size INTEGER,w INTEGER,h INTEGER,at INTEGER);
CREATE INDEX IF NOT EXISTS attached_to ON attached(task)`)
type Row = Record<string, string | number | null>
const folder = join(root, 'attached')
const at = (id: string, end = '') => join(folder, id + end)
export const most = 10
const largest = 13_000_000,
  // What an agent gets at once, about ten thousand words.
  page = 40_000,
  // Longer texts are cut when they arrive.
  words = 2_000_000,
  sheets = 400
const pdfWords = async (name: string, bytes: Uint8Array) => {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 }).catch((e: Error) => {
    throw new Issue(name + (e.name === 'PasswordException' ? ' is locked with a password. Save it without one and attach it again.' : ' is damaged and cannot be read.'))
  })
  try {
    const list: string[] = []
    let sum = 0
    for (let n = 1; n <= Math.min(pdf.numPages, sheets) && sum < words; n++) {
      const text = (await extractText(pdf, { pages: [n] })).text[0].trim()
      list.push('[Page ' + n + ']\n' + text)
      sum += text.length
    }
    // A scan. Its pages are shown to the agent one by one.
    if (!sum) return ''
    return list.join('\n\n') + (list.length < pdf.numPages ? `\n\n[${pdf.numPages - list.length} more pages were left out]` : '')
  } finally {
    await pdf.loadingTask.destroy()
  }
}
async function opened(name: string, kind: WorkKind, bytes: Uint8Array, keep: (bytes: Uint8Array) => Promise<string>) {
  const ext = name.toLowerCase().split('.').pop()
  const format = (await formats[kind]()).formats.find((f) => f.ext === ext && f.read)!
  try {
    return await format.read!(bytes, { name: titleOf(name), keep })
  } catch (e) {
    throw e instanceof Issue ? e : new Issue(name + ': ' + (e instanceof Error ? e.message : 'it cannot be read.'))
  }
}
const titleOf = (name: string) => name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Untitled'
const pictures = /\.(png|jpe?g|webp|gif|avif|tiff?|svg)$/i
const plain = /\.(md|txt|csv|tsv)$/i

export async function attach(owner: string, name: string, bytes: Uint8Array): Promise<Along> {
  name = name.replace(/[\u0000-\u001f/\\]/g, ' ').trim().slice(-120) || 'File'
  if (!bytes.length) throw new Issue(name + ' is empty.')
  if (bytes.length > largest) throw new Issue(name + ' is larger than 13 MB.')
  let kind: string,
    keep = bytes,
    text: string | undefined,
    size: { w?: number; h?: number } = {}
  const work = kindFor(name)
  if (pictures.test(name)) {
    kind = 'picture'
    try {
      if (/\.svg$/i.test(name)) keep = vector(new TextDecoder().decode(bytes))
      // Photos of a phone are larger than anyone needs here.
      else keep = await sharp(bytes, { limitInputPixels: 120e6 }).rotate().resize(2400, 2400, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 7 }).toBuffer()
      const { width, height } = await sharp(keep).metadata()
      size = { w: width, h: height }
    } catch {
      throw new Issue(name + ' cannot be read as a picture.')
    }
  } else if (/\.pdf$/i.test(name)) {
    kind = 'pdf'
    text = await pdfWords(name, bytes)
  } else if (work && !plain.test(name)) {
    kind = work
    const { items } = await opened(name, work, bytes, async () => newId())
    const all = new Map(items.map((i) => [i.id, i]))
    await models[work].prepareDrawing?.(all)
    text = models[work].outline(all)
  } else {
    kind = work ?? 'text'
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      text = '\0'
    }
    if (text.includes('\0')) throw new Issue(name + ' is no kind of file an agent can read. Pictures, PDF, Word, Excel, PowerPoint, draw.io and text work.')
  }
  const id = newId()
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  writeFileSync(at(id), keep, { mode: 0o600 })
  if (text !== undefined) writeFileSync(at(id, '.txt'), text.slice(0, words), { mode: 0o600 })
  db.prepare('INSERT INTO attached VALUES(?,?,?,?,?,?,?,?,?)').run(id, owner, null, name, kind, bytes.length, size.w ?? null, size.h ?? null, Date.now())
  for (const r of db.prepare('SELECT id FROM attached WHERE task IS NULL AND at<?').all(Date.now() - 86400_000)) drop(String(r.id))
  return { id, name, kind, size: bytes.length, ...size } as Along
}
function drop(id: string) {
  db.prepare('DELETE FROM attached WHERE id=?').run(id)
  rmSync(at(id), { force: true })
  rmSync(at(id, '.txt'), { force: true })
}
export const detachAll = (task: string) => db.prepare('SELECT id FROM attached WHERE task=?').all(task).forEach((r) => drop(String(r.id)))
// They belong to a conversation as soon as the message is sent.
export function send(owner: string, task: string, ids: string[]): Along[] {
  return ids.map((id) => {
    const r = db.prepare('SELECT * FROM attached WHERE id=? AND owner=? AND (task IS NULL OR task=?)').get(id, owner, task)
    if (!r) throw new Issue('Attach that file again. It waited too long.')
    db.prepare('UPDATE attached SET task=? WHERE id=?').run(task, id)
    return { id, name: String(r.name), kind: r.kind, size: Number(r.size), ...(r.w ? { w: Number(r.w), h: Number(r.h) } : {}) } as Along
  })
}
export async function attachedPicture(owner: string, id: string) {
  const r = db.prepare("SELECT 1 FROM attached WHERE id=? AND owner=? AND kind='picture'").get(id, owner)
  if (!r) throw new Issue('Not found.', 404)
  return new Uint8Array(await sharp(readFileSync(at(id)), { limitInputPixels: 40e6 }).resize(640, 640, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer())
}

// ---- For the agent ----
export function attachedTo(owner: string, id: string, mine: (task: string) => boolean) {
  const r = db.prepare('SELECT * FROM attached WHERE id=? AND owner=?').get(id, owner) as Row | undefined
  if (!r?.task || !mine(String(r.task))) throw new Issue('There is no such attachment in this task.', 404)
  return r
}
export const seen = (r: Row) => sharp(readFileSync(at(String(r.id))), { limitInputPixels: 40e6 }).resize(1568, 1568, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 86 }).toBuffer()
export function wordsOf(r: Row, from = 0) {
  const all = readFileSync(at(String(r.id), '.txt'), 'utf8')
  return { text: all.slice(from, from + page), ...(from + page < all.length ? { next: from + page, of: all.length } : {}) }
}
// A page of a scan as a picture, and which one comes next.
export async function pageOf(r: Row, page = 1) {
  const { readPdf } = await import('../kinds/doc/pdf')
  const found = new Map<string, Uint8Array>(),
    bytes = new Uint8Array(readFileSync(at(String(r.id))))
  const { getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(bytes.slice(), { verbosity: 0 }),
    count = pdf.numPages
  await pdf.loadingTask.destroy()
  if (page > count) throw new Issue('This scan has ' + count + (count === 1 ? ' page.' : ' pages.'))
  const { items } = await readPdf(bytes, { name: String(r.name), keep: async (b) => (found.set(String(found.size), b), String(found.size - 1)) }, page)
  const sheet = items[0] as Item & { width: number; height: number; landscape?: boolean },
    [w, h] = sheet.landscape ? [sheet.height, sheet.width] : [sheet.width, sheet.height],
    scale = 1568 / Math.max(w, h),
    size = (mm: number) => Math.max(1, Math.round(mm * scale))
  type Piece = { picture: string; width: number; height: number; fixed: { x: number; y: number } }
  const pieces = (items as unknown as Piece[]).filter((i) => i.fixed)
  const drawn = await Promise.all(
    pieces.map(async (i) => {
      // What hangs over the edge of the paper cannot be laid on it.
      const left = size(Math.max(0, i.fixed.x)) - 1, top = size(Math.max(0, i.fixed.y)) - 1
      const input = await sharp(found.get(i.picture)!, { limitInputPixels: 40e6 }).resize(Math.min(size(i.width), size(w) - left), Math.min(size(i.height), size(h) - top), { fit: 'fill' }).png().toBuffer()
      return { input, left, top }
    }),
  )
  const picture = await sharp({ create: { width: size(w), height: size(h), channels: 3, background: '#fff' } }).composite(drawn).jpeg({ quality: 86 }).toBuffer()
  return { picture, page, of: count, ...(page < count ? { next: page + 1 } : {}) }
}
// The picture as an item of a file can use it, or its markup.
export const bytesOf = (r: Row) => {
  const bytes = readFileSync(at(String(r.id)))
  return bytes[0] === 60 ? vector(bytes.toString()) : bytes
}
export const place = (owner: string, p: Project, r: Row) => {
  const bytes = bytesOf(r)
  return transaction(() => keepPicture(owner, p.id, bytes))
}
// What it is as a file here. A PDF becomes a document.
export function original(r: Row) {
  const kind = r.kind === 'pdf' ? 'doc' : (r.kind as WorkKind)
  if (!models[kind]) throw new Issue('Only documents, sheets, slides and diagrams can become a file.')
  return { name: String(r.name), kind, bytes: new Uint8Array(readFileSync(at(String(r.id)))) }
}
// A document of another program becomes a file of the project, with its format.
export async function openAsFile(owner: string, { name, kind, bytes }: { name: string; kind: WorkKind; bytes: Uint8Array }, where: { org: string; folder: string }, event: string) {
  const { createFile } = await import('./workspace')
  const found = new Map<string, Uint8Array>()
  const { items, notes } = await opened(name, kind, bytes, async (picture) => {
    const key = newId()
    found.set(key, picture[0] === 60 ? vector(new TextDecoder().decode(picture)) : await raster(picture))
    return key
  })
  const p = transaction(() => {
    const p = createFile(owner, { name: titleOf(name), kind, ...where, items: [] }, event)
    let all = JSON.stringify(items)
    for (const [key, bytes] of found) all = all.replaceAll(key, keepPicture(owner, p.id, bytes))
    fill(p.id, kind, JSON.parse(all) as Item[])
    return p
  })
  return { p, notes }
}
