import { z } from 'zod'
import type { TemplateCard } from '../library/model'
import type { Project } from '../studio/model'
import type { WorkKind } from '../work/model'
import type { Where } from '../work/kind'
import { assetInput, layers, pieceInput, pieceOf, place, soundType } from '../library/pieces'
export { assetInput, pieceInput, whereInput } from '../library/pieces'
import { picture as clean } from './downloads'
import { forget, room } from './plan'
import { db, id, Issue, storedFile, storePicture, transaction } from './store'
import { copyTemplate, template } from './templates'
import { itemsOf, keepPicture } from './work'

// What somebody keeps to use again: templates, pieces of files such as a cover, logos and
// other pictures, and sounds. All of it is in the table of templates, each with its own pictures.
export const own = (owner: string) =>
  db.prepare('SELECT card FROM templates WHERE owner=? ORDER BY rowid DESC').all(owner).map((r) => JSON.parse(String(r.card)) as TemplateCard)
const put = (owner: string, card: TemplateCard, items: unknown[] = []) => {
  db.prepare('INSERT INTO templates VALUES(?,?,?,?)').run(owner, card.id, JSON.stringify(card), JSON.stringify(items))
  forget(owner)
  return card
}

export function keepPiece(owner: string, p: Project, input: z.infer<typeof pieceInput>) {
  return transaction(() => {
    const { items, take, word, name: called } = pieceOf(p, p.kind && p.kind !== 'design' ? itemsOf(p) : new Map(), input),
      kind = p.kind ?? 'design',
      key = id()
    room(owner, 0)
    const card = { id: key, kind, title: input.title ?? (called || p.name).slice(0, 100), group: 'Yours', about: '', tags: [] }
    const t = copyTemplate(owner, { ...card, id: p.id, items }, key, take)
    return put(owner, { ...card, parts: 1, piece: { word, take: t.take!, ...(input.page && { page: true }), ...(input.first && { first: true }) } }, t.items)
  })
}

export async function keepAsset(owner: string, input: z.infer<typeof assetInput>) {
  const sent = Buffer.from(input.bytes, 'base64'),
    mime = soundType(sent)
  const about = mime ? undefined : await clean(sent).catch(() => {
    throw new Issue('Use a picture (SVG, PNG, JPEG, WebP) or a sound (MP3, WAV, M4A, OGG).')
  })
  return transaction(() => {
    const key = id(),
      bytes = about?.bytes ?? sent
    room(owner, bytes.length)
    const file = about ? keepPicture(owner, key, bytes) : storePicture(owner, key, bytes)
    return put(owner, {
      id: key,
      kind: 'design',
      title: input.title,
      group: 'Yours',
      about: '',
      tags: [],
      asset: about ? { type: 'picture', file, mime: about.bytes[0] === 60 ? 'image/svg+xml' : 'image/png', width: about.w, height: about.h } : { type: 'sound', file, mime: mime!, seconds: input.seconds, wave: input.wave },
    })
  })
}
// What an agent finds: parts and files of its own, without whole templates.
export const ownFor = (owner: string, words = '') =>
  own(owner)
    .filter((c) => (c.piece || c.asset) && words.toLowerCase().split(/\s+/).every((w) => (c.title + ' ' + (c.piece?.word ?? c.asset!.type) + ' ' + c.kind).toLowerCase().includes(w)))
    .map((c) => ({ id: 'yours/' + c.id, title: c.title, ...(c.piece ? { part: c.piece.word, of: c.kind } : { type: c.asset!.type === 'sound' ? 'sound' : 'graphic', ...(c.asset!.seconds && { seconds: c.asset!.seconds }) }) }))
export function assetOf(owner: string, key: string) {
  const row = db.prepare('SELECT card FROM templates WHERE owner=? AND id=?').get(owner, key)
  const card = row && (JSON.parse(String(row.card)) as TemplateCard),
    bytes = card?.asset && storedFile(owner, card.asset.file, key)
  return bytes ? { card, asset: card.asset!, bytes } : undefined
}
export function assetAnswer(owner: string, key: string) {
  const found = assetOf(owner, key)
  if (!found) throw new Issue('This is no longer in your library.', 404)
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      'Content-Type': found.asset.mime,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  })
}

// The edits that put a piece into a file. Its pictures are copied right away, so they are there
// when the edits arrive.
export async function piecePlaced(owner: string, p: Project, key: string, at: Where) {
  const t = await template(owner, key),
    kind = p.kind as WorkKind
  return place(kind, itemsOf(p), transaction(() => copyTemplate(owner, t, p.id)), at)
}
// For the canvas, which puts layers in by itself. An agent gets layers with IDs of their own.
export async function designPiece(owner: string, key: string, fresh = false) {
  return layers(await template(owner, key), fresh ? id : undefined)
}
