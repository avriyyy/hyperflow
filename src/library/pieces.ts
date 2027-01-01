import { z } from 'zod'
import type { Template } from '../library/model'
import type { Project } from '../studio/model'
import { related } from '../studio/gestures'
import { cutPiece, placePiece } from '../work/part'
import { inOrder, itemId, type Edit, type Item, type Items, type WorkKind } from '../work/model'
import { models } from '../work/models'
import type { Where } from '../work/kind'
import { name, uid } from '../server/schema'
import { Issue } from '../studio/issue'

export const pieceInput = z.object({
  project: uid,
  title: name.optional(),
  ids: z.array(z.string().regex(itemId)).min(1).max(5000),
  // The page of a design, and whether a document gives a whole page of itself.
  board: uid.optional(),
  page: z.boolean().optional(),
  first: z.boolean().optional(),
})
const words = { slide: 'slide', page: 'page', sheet: 'sheet', scene: 'scene' } as Record<string, string>
// The file as small as this piece needs it.
export function pieceOf(p: Project, source: Items, input: z.infer<typeof pieceInput>) {
  if ((p.kind ?? 'design') === 'design') {
    const board = p.boards.find((b) => b.id === input.board) ?? p.boards[0]
    const items = related(board.items, input.ids)
    if (!items.length) throw new Issue('Choose a layer first.')
    const inside = new Set(items.map((i) => i.id)),
      take = items.filter((i) => !i.parentFrame || !inside.has(i.parentFrame))
    const used = new Set(items.map((i) => i.asset))
    // Only the pictures in it, and only as they look now.
    const assets = p.assets.filter((a) => used.has(a.id)).map((a) => ({ ...a, versions: a.versions.filter((v) => v === a.versions.at(-1) || items.some((i) => i.pin === v.id)) }))
    const { comments: _, ...rest } = board
    const left = Math.min(...take.map((i) => i.x)),
      top = Math.min(...take.map((i) => i.y))
    const boards = [{ ...rest, items: items.map((i) => ({ ...i, x: i.x - left, y: i.y - top, parentFrame: inside.has(i.parentFrame ?? '') ? i.parentFrame : undefined })), x: 0, y: 0, zoom: 1 }]
    return {
      items: [{ id: 'canvas', at: 'a0', type: 'design', canvas: { boards, assets, tokens: p.tokens, themes: p.themes } }] as unknown as Item[],
      take: take.map((i) => i.id),
      word: take.length > 1 ? take.length + ' layers' : take[0].graphic?.type === 'Frame' && !take[0].parentFrame ? 'artboard' : 'layer',
      name: take[0].graphic?.name,
    }
  }
  const kind = p.kind as WorkKind
  let found
  try {
    found = cutPiece(kind, source, input.ids, models[kind].piece?.cut)
  } catch (e) {
    throw new Issue((e as Error).message)
  }
  const first = found.items.find((i) => i.id === found.take[0])!,
    n = found.take.length
  const word = input.page ? 'page' : kind === 'doc' ? (n > 1 ? n + ' blocks' : first.type) : words[first.type] ? (n > 1 ? n + ' ' + words[first.type] + 's' : words[first.type]) : n > 1 ? n + ' items' : first.type
  return { ...found, word, name: typeof first.name === 'string' ? first.name : undefined }
}
// The file is read by a browser as nothing else than what it says it is.
const heard: [string, (b: Uint8Array) => boolean][] = [
  ['audio/mpeg', (b) => (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
  ['audio/wav', (b) => said(b, 0) === 'RIFF' && said(b, 8) === 'WAVE'],
  ['audio/ogg', (b) => said(b, 0) === 'OggS'],
  ['audio/mp4', (b) => said(b, 4) === 'ftyp'],
  ['audio/flac', (b) => said(b, 0) === 'fLaC'],
]
const said = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4))
export const assetInput = z.object({
  title: name,
  bytes: z.string().min(4).max(13_000_000),
  seconds: z.number().positive().max(3600).optional(),
  wave: z.string().regex(/^[\da-z]{8,96}$/).optional(),
})
export const soundType = (bytes: Uint8Array) => heard.find(([, is]) => is(bytes))?.[0]

export const whereInput = z.object({
  part: z.string().max(64).optional(),
  after: z.string().max(64).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  first: z.boolean().optional(),
  start: z.number().int().min(0).optional(),
})
export function place(kind: WorkKind, to: Items, t: Template, at: Where) {
  if (!t.piece) throw new Issue('This is a whole file. Make a new file from it.')
  if (t.kind !== kind) throw new Issue(`“${t.title}” is from ${models[t.kind as WorkKind]?.title ?? 'a design'}. It goes into files of the same kind.`)
  const where = { ...at, ...(t.piece.first && { first: true }) },
    { fit, also } = models[kind].piece ?? {}
  let made
  try {
    made = placePiece(kind, to, { items: t.items, take: t.piece.take }, where, fit)
  } catch (e) {
    throw new Issue((e as Error).message)
  }
  const edits: Edit[] = [...(also?.(new Map(t.items.map((i) => [i.id, i])), to) ?? []), ...made.edits]
  if (kind === 'doc' && t.piece.page) {
    // It was a page of its own, so what follows begins on the next one.
    const blocks = [...to.values()].filter((i) => !i.in && !['page', 'styles', 'source', 'comment', 'suggestion', 'footnote'].includes(i.type)).sort(inOrder)
    const i = where.first ? 0 : blocks.findIndex((b) => b.id === where.after) + 1,
      next = i > 0 || where.first ? blocks[i] : undefined
    const apart = (b: Item | undefined) => b?.type === 'text' && !(b.format as { pageBreak?: boolean } | undefined)?.pageBreak
    if (apart(next)) edits.push({ id: next!.id, set: { 'format/pageBreak': true } })
    const root = made.edits.find((e) => e.id === made.ids[0])
    if (!where.first && blocks.length && root && 'data' in root && root.data.type === 'text') root.data = { ...root.data, format: { ...(root.data.format as object), pageBreak: true } }
  }
  return { ids: made.ids, edits, from: t.title }
}

export function layers(t: Template, fresh?: () => string) {
  if (t.kind !== 'design' || t.asset) throw new Issue('This is not from a design.')
  const { boards, assets } = t.items[0].canvas as Pick<Project, 'boards' | 'assets'>
  let items = boards.flatMap((b) => b.items)
  if (fresh) {
    const keys = new Map(items.flatMap((i) => [i.id, ...(i.group ? [i.group] : [])]).map((k) => [k, fresh()]))
    items = JSON.parse(JSON.stringify(items).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, (k) => keys.get(k) ?? k))
  }
  const revisions = Object.fromEntries(items.flatMap((i) => (i.graphic ? [] : [[i.id, i.pin ?? assets.find((a) => a.id === i.asset)?.versions.at(-1)?.id]])))
  return { from: t.id, page: boards[0].id, items, revisions, assets }
}
