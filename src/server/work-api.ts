import { fontsIn } from './own-fonts'
import { z } from 'zod'
import type { Project } from '../studio/model'
import { piecePlaced, whereInput } from './shelf'
import { edit, edits, history, keepPicture, open, pull, undo } from './work'
import { find } from './find'
import { Issue, read, storedFile, transaction } from './store'
import { looks } from '../work/kind'
import { raster } from './raster'
import { vector } from './vector'
import { db } from './store'
import { spend } from './plan'

const json = (data: unknown) => Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
const count = z.coerce.number().int().min(0)

function picture(owner: string, file: string, name: string) {
  const bytes = storedFile(owner, z.string().uuid().parse(name), file)
  if (!bytes) throw new Issue('Not found.', 404)
  const svg = bytes[0] === 60
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': svg ? 'image/svg+xml' : 'image/png',
      // An id always names the same bytes.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      ...(svg ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}),
    },
  })
}
export async function workGet(owner: string, url: URL, path: string, signal: AbortSignal) {
  if (path === 'search') return spend(owner, 'searches'), json(find(owner, url.searchParams.get('q')?.slice(0, 200) ?? '').files)
  const [, file, part, name] = path.split('/')
  // What another file can show of this one. Designs can too.
  if (part === 'parts') {
    const { partsIn, thumbnail } = await import('./living'),
      p = read(owner, file)
    if (!name) return json({ name: p.name, rev: p.version, parts: partsIn(p).slice(0, 200) })
    return new Response(new Uint8Array(await thumbnail(owner, p, decodeURIComponent(name))), {
      // The address has the version of the file in it.
      headers: { 'content-type': 'image/webp', 'Cache-Control': 'private, max-age=86400, immutable', 'X-Content-Type-Options': 'nosniff' },
    })
  }
  const { p } = open(owner, file)
  if (part === 'picture') return picture(owner, p.id, name)
  if (part === 'history') return json(history(p.id))
  if (part === 'run' && p.kind === 'circuit') return (await import('./circuit-run')).runStream(p, signal, url.searchParams.get('hidden') === '1')
  if (part) throw new Issue('Not found.', 404)
  return json({
    ...pull(p, count.parse(url.searchParams.get('since') ?? 0)),
    file: { id: p.id, name: p.name, kind: p.kind, folder: p.folder, org: p.org, public: p.public, viewers: p.viewers ?? [], archived: p.archived },
  })
}
export async function workPost(owner: string, person: string, path: string, input: Record<string, unknown>) {
  const [, file, part] = path.split('/')
  const { p } = open(owner, file)
  const by = { by: person }
  // These two draw pictures, which everything else here does without.
  if (part === 'fill') {
    const { fillFromSheet, fillOptions } = await import('./fill')
    return json(await fillFromSheet(owner, p, fillOptions.parse(input)))
  }
  if (part === 'run' && p.kind === 'circuit') return json(await (await import('./circuit-run')).runPost(p, input))
  if (part === 'check') return json((await import('./ready')).checkFile(owner, p))
  if (part === 'place') return json(await piecePlaced(owner, p, z.string().uuid().parse(input.piece), whereInput.parse(input.where ?? {})))
  if (part === 'refresh' || part === 'insert') {
    const living = await import('./living')
    if (part === 'insert') return json(await living.insertion(owner, p, living.insertInput.parse(input)))
    return json({ rev: (await living.renew(owner, p, z.string().max(64).parse(input.item), by, z.enum(looks).optional().parse(input.look))).rev })
  }
  if (part === 'picture') {
    const bytes =
      input.svg !== undefined
        ? vector(z.string().max(500_000).parse(input.svg))
        : await raster(Buffer.from(z.string().max(13_981_016).parse(input.bytes), 'base64'))
    return json({ picture: transaction(() => keepPicture(owner, p.id, bytes)) })
  }
  if (part === 'undo')
    return json({ rev: undo(owner, p, count.parse(input.rev), input.all === true, by).rev })
  if (part) throw new Issue('Not found.', 404)
  // What someone else did in the meantime comes back with the answer.
  const from = count.parse(input.base)
  const { rev } = edit(owner, p, edits.parse(input.edits) as never, {
    ...by,
    label: z.string().max(200).optional().parse(input.label),
  })
  return json({ ...(from === rev - 1 ? { rev, items: [] } : pull(open(owner, file).p, from)) })
}
// What someone with the link sees. They get the content, never who changed what.
export function workShared(url: URL, [part, name]: string[], p: Project, mine: boolean) {
  const owner = String(db.prepare('SELECT owner FROM projects WHERE id=?').get(p.id)!.owner)
  if (part === 'picture') return picture(owner, p.id, name)
  if (part) throw new Issue('Not found.', 404)
  const found = pull(p, count.parse(url.searchParams.get('since') ?? 0))
  return json({
    ...found,
    items: found.items.filter((i) => i.data?.type !== 'comment' && i.data?.type !== 'suggestion'),
    file: { id: p.id, name: p.name, kind: p.kind, mine },
    fonts: fontsIn(owner, found.items),
    mine,
  })
}
