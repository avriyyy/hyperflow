import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Asset, AssetIndex, TemplateCard } from '../library/model'
import { searchAssets } from '../library/search'
import type { Project } from '../studio/model'
import { project } from '../kinds/motion/timeline'
import { childrenOf, itemId, many, newId, slot, type Edit, type Items } from '../work/model'
import { linkTo } from '../work/link'
import { editAll, itemsOf, kindOf, pendingPicture } from './work'
import { Issue } from './store'
import { assetOf, designPiece, own, ownFor, piecePlaced } from './shelf'
import { brandOf } from './projects'
import { applyMotion, closestMotion, findMotion, motionEntry, motionTabs } from '../kinds/motion/library'
import { nearest } from '../kinds/motion/catalog'
import type { uid } from './schema'

const folder = () => process.env.UNIFLOW_LIBRARY_DIR ?? join(process.cwd(), 'public', 'library')
let catalog: { graphics: Asset[]; sounds: Asset[]; ids: Map<string, Asset> } | undefined
function library() {
  if (catalog) return catalog
  const root = folder()
  const read = (file: string) => JSON.parse(readFileSync(join(root, file), 'utf8'))
  const index = read('index.json') as AssetIndex
  const graphics = read(index.shelves.graphics.file) as Asset[]
  const sounds = read(index.shelves.sounds.file) as Asset[]
  return catalog = { graphics, sounds, ids: new Map([...graphics, ...sounds].map((a) => [a.id, a])) }
}
const id = z.string().regex(itemId)
const places = z.strictObject({
  slide: id.optional(),
  scene: id.optional(),
  page: id.optional(),
  after: id.optional(),
  layer: id.optional(),
  leave: z.boolean().optional(),
  startFrame: z.number().int().min(0).optional(),
})
type Place = z.infer<typeof places>
type Access = { p: Project; owner: string; allowed: string[]; grant: Record<string, unknown>; record(tool: string): void }
// A sound as a clip of a film, with its bytes in the file.
export function soundEdits(items: Items, sound: { title: string; mime: string; seconds: number; bytes: Uint8Array; music?: boolean }, place: Pick<Place, 'scene' | 'startFrame'> = {}, volume = 1) {
  const film = project(items)
  const cut = film.cuts.find((c) => c.scene.id === place.scene)
  if (place.scene && !cut) throw new Issue('Sound belongs to the whole video. Choose a scene that plays in it.')
  const start = (cut?.start ?? 0) + (place.startFrame ?? 0)
  if (start >= film.total || (cut && start >= cut.end)) throw new Issue('This start frame is outside the video or scene.')
  const media = newId(), clip = newId(), { bytes, title, mime, seconds } = sound
  const at = slot(childrenOf(items.values()).get('') ?? [])
  const length = Math.min(film.total - start, Math.max(1, Math.round(seconds * film.film.fps)))
  const chunks = many(Math.ceil(bytes.length / 210000)).map((at, k): Edit => ({
    id: newId(), data: { type: 'chunk', in: media, at, bytes: Buffer.from(bytes.subarray(k * 210000, (k + 1) * 210000)).toString('base64') },
  }))
  return { id: clip, media, edits: [
    { id: media, data: { type: 'media', at, name: title, mime, seconds } },
    ...chunks,
    { id: clip, data: { type: 'audio', at, name: title, media, start, length, volume, ...(sound.music && { role: 'music' }) } },
  ] as Edit[] }
}
// One picture, or the layers of a piece from the own library.
export type CanvasAdd = (a: Access, what: { title: string; bytes: Buffer } | { title: string; piece: Awaited<ReturnType<typeof designPiece>> }, page?: string) => Promise<{ ids: string[]; version: number; pageId: string }>
export function libraryTools(server: McpServer, {
  fileInput, access, canEdit, keeps, suggests, announce, canvas, origin,
}: {
  fileInput: { fileId: z.ZodOptional<typeof uid> } | Record<string, never>
  access(fileId?: string): Access
  canEdit: boolean
  // Only a key for all files sees what the account keeps for itself.
  keeps: boolean
  suggests(p: Project): boolean
  announce(action: string, page?: string): void
  canvas?: CanvasAdd
  origin: string
}) {
  const said = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  server.registerTool('list_library', {
    description: 'Find graphics, sounds, music or Motion presets by English or Indonesian words. Use type effect, transition, text, block or caption for Motion presets.' + (keeps ? ' Use type yours for the logos, sounds and parts of files, such as covers, that the user keeps. Look there first for a logo or a cover.' : ''),
    inputSchema: {
      type: z.enum(['graphic', 'sound', 'music', ...(keeps ? (['yours'] as const) : []), ...motionTabs]).optional(),
      words: z.string().max(100).optional(),
      group: z.string().max(60).optional(),
      limit: z.number().int().min(1).max(100).default(24),
    },
  }, ({ type, words, group, limit }) => {
    const a = access()
    a.record('list_library')
    const mine = keeps && (type === 'yours' || (!type && words)) ? ownFor(a.owner, words) : []
    if (type === 'yours') return said(mine.slice(0, limit))
    if (type && type !== 'graphic' && type !== 'sound' && type !== 'music')
      return said(findMotion(type, words, group).slice(0, limit).map(({ id, title, group, about }) => ({ id, title, group, about })))
    const { graphics, sounds } = library()
    const list = type === 'graphic' ? graphics : type ? sounds.filter((a) => a.type === type) : [...graphics, ...sounds]
    const matches = searchAssets(list, words, group && list.find((a) => a.group.toLowerCase() === group.trim().toLowerCase())?.group || group)
    const assets = matches.map(({ id, title, seconds }) => ({ id, title, seconds }))
    const presets = !type && words ? findMotion(undefined, words, group).map(({ id, title }) => ({ id, title })) : []
    return said([...mine, ...presets, ...assets].slice(0, limit))
  })
  if (!canEdit) return
  // A part of a file, such as a cover, with everything that belongs to it.
  async function placed(a: Access, card: TemplateCard, place: Place) {
    const { p, owner } = a,
      label = 'Added ' + card.title,
      part = place.slide ?? place.scene ?? place.page
    if (!card.piece) throw new Issue('This is a whole file. Use its ID as template in create_file.')
    if ((p.kind ?? 'design') === 'design') {
      if (!canvas) throw new Issue('Enable canvas editing first.', 403)
      const result = await canvas(a, { title: card.title, piece: await designPiece(owner, card.id, true) }, place.page)
      return said({ ...result, rev: result.version, id: result.ids[0], url: origin + linkTo(p, result.pageId) })
    }
    if (!(Number(a.grant.writeAccess) & 12)) throw new Issue('Enable file editing first.', 403)
    if (part && !itemsOf(p).has(part)) throw new Issue('There is no slide, scene or page with that ID.')
    const made = await piecePlaced(owner, p, card.id, { part, after: place.after ?? part, start: place.startFrame })
    a.record('add_from_library')
    announce(label, part)
    const [{ rev }] = editAll(owner, [{ p, list: made.edits, who: { label, agent: String(a.grant.id), by: String(a.grant.name) } }])
    return said({ rev, id: made.ids[0], ids: made.ids, url: origin + linkTo(p, part) })
  }
  server.registerTool('add_from_library', {
    description: 'Add one library asset, Motion preset or part the user keeps (yours/…) in one edit. A part goes into files of its own kind: a slide or scene lands after the one you name, single shapes on it. For effects and text presets, set place.layer. Use place.leave for a text exit. Pass place.slide, place.scene, place.page, or place.after to choose where. In Motion, place.startFrame is relative to place.scene when given, or to the start of the film for sound and the start of the chosen scene for graphics. Volume is a multiplier for audio, from 0 to 4. One call is one edit.',
    inputSchema: { ...fileInput, id: z.string().max(140), place: places.optional(), volume: z.number().min(0).max(4).optional() },
  }, async (input: { fileId?: string; id: string; place?: Place; volume?: number }) => {
    const a = access(input.fileId)
    if (suggests(a.p)) throw new Issue('This file only accepts suggestions from agents.', 403)
    const { p, owner } = a
    const place = input.place ?? {}
    const kind = p.kind ?? 'design'
    if (input.id.startsWith('motion/')) {
      const entry = motionEntry(input.id)
      if (!entry) throw new Issue('No preset with that ID. Did you mean “' + closestMotion(input.id) + '”?', 404)
      if (kind !== 'motion') throw new Issue('This preset goes in Motion.')
      if (place.slide || place.page || place.after || input.volume !== undefined) throw new Issue('Use scene, layer or startFrame for this preset.')
      if (!(Number(a.grant.writeAccess) & 12)) throw new Issue('Enable file editing first.', 403)
      const items = itemsOf(p), brand = p.folder ? brandOf(owner, p.org ?? '', p.folder) : undefined
      let list: Edit[]
      try {
        list = applyMotion(items, entry, { ...place, brand })
      } catch (e) {
        throw new Issue(e instanceof Error ? e.message : 'Cannot add this preset.')
      }
      const label = 'Added ' + entry.title
      a.record('add_from_library')
      announce(label, place.scene)
      const [{ rev }] = editAll(owner, [{ p, list, who: { label, agent: String(a.grant.id), by: String(a.grant.name) } }])
      return said({ rev, id: list[0].id, ids: list.map((e) => e.id), url: origin + linkTo(p, place.scene) })
    }
    const { ids } = library()
    const key = keeps && input.id.startsWith('yours/') ? input.id.slice(6) : ''
    const card = key ? own(owner).find((c) => c.id === key) : undefined
    if (key && !card) throw new Issue('This is no longer in the library of the user. Look again with list_library.', 404)
    if (card && !card.asset) return placed(a, card, place)
    const kept = card && assetOf(owner, key)!
    const asset: Asset | undefined = kept
      ? { id: input.id, type: kept.asset.type === 'sound' ? 'sound' : 'graphic', title: card.title, group: 'Yours', tags: [], file: '', mime: kept.asset.mime, seconds: kept.asset.seconds, width: kept.asset.width, height: kept.asset.height, source: 'own' }
      : ids.get(input.id)
    if (!asset) throw new Issue('No asset with that ID. Did you mean “' + nearest(input.id, [...ids.keys()]) + '”?', 404)
    const fields: Record<string, string[]> = { slides: ['slide'], motion: ['scene', 'startFrame'], doc: ['after'], diagram: ['page'], design: ['page'] }
    if (Object.keys(place).some((key) => !fields[kind]?.includes(key))) throw new Issue('This placement does not fit the destination file.')
    if (kind === 'sheet' || (kind !== 'motion' && asset.type !== 'graphic')) throw new Issue('Graphics go in a design, slide, document, diagram or scene. Sounds go in Motion.')
    if (input.volume !== undefined && asset.type === 'graphic') throw new Issue('Volume applies to audio.')
    if (!kept && !/^(?:graphics|sounds)\/[a-z0-9-]+\.(?:svg|mp3)$/.test(asset.file)) throw new Issue('This library file is unavailable.', 404)
    const bytes = kept ? Buffer.from(kept.bytes) : readFileSync(join(folder(), asset.file))
    const label = 'Added ' + asset.title
    if (kind === 'design') {
      if (!canvas) throw new Issue('Enable canvas editing first.', 403)
      const result = await canvas(a, { title: asset.title, bytes }, place.page)
      return said({ ...result, rev: result.version, id: result.ids[0], url: origin + linkTo(p, result.pageId) })
    }
    if (!(Number(a.grant.writeAccess) & 12)) throw new Issue('Enable file editing first.', 403)
    const items = itemsOf(p)
    const part = place.slide ?? place.scene ?? place.page
    const expected = place.slide ? 'slide' : place.scene ? 'scene' : 'page'
    if (part && items.get(part)?.type !== expected) throw new Issue('There is no ' + expected + ' with that ID.')
    if (place.after && (!items.has(place.after) || items.get(place.after)?.in || ['page', 'styles', 'comment', 'suggestion'].includes(items.get(place.after)!.type)))
      throw new Issue('There is no document block with that ID.')
    let made: { id: string; edits: Edit[] }
    const picture = asset.type === 'graphic' ? pendingPicture(owner, p.id, bytes) : undefined
    if (asset.type === 'graphic') {
      const host = kindOf(p).host!
      const ratio = (asset.width ?? 120) / (asset.height ?? 120)
      const max = kind === 'doc' ? 272 : 480
      const art = { w: Math.min(max, max * ratio), h: Math.min(max, max / ratio) }
      made = host.place(items, art, { part, after: place.after })
      // A library graphic is an ordinary picture in the destination.
      made.edits = made.edits.filter((e) => e.id === made.id).map((e) => {
        if (!('data' in e)) return e
        if (kind === 'motion') {
          const start = place.startFrame ?? 0
          const scene = String(e.data.in ?? '')
          const cut = project(items, items.get(scene)?.hidden ? scene : '').cuts.find((c) => c.scene.id === scene)
          if (!cut || start >= cut.scene.length) throw new Issue('This start frame is outside the scene.')
          return { ...e, data: { ...e.data, type: 'picture', name: asset.title.slice(0, 80), start, picture: picture!.id } }
        }
        return { ...e, data: { ...e.data, picture: picture!.id, ...(kind !== 'diagram' && { alt: asset.title.slice(0, 300) }) } }
      })
    } else {
      made = soundEdits(items, { title: asset.title, mime: asset.mime ?? 'audio/mpeg', seconds: asset.seconds ?? 1, bytes, music: asset.type === 'music' }, place, input.volume)
    }
    a.record('add_from_library')
    announce(label, part)
    const [{ rev }] = editAll(owner, [{ p, list: made.edits, who: { label, agent: String(a.grant.id), by: String(a.grant.name) } }], picture?.store)
    return said({ rev, id: made.id, url: origin + linkTo(p, part) })
  })
}
