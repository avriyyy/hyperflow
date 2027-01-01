import sharp from 'sharp'
import type { z } from 'zod'
import type { Project } from '../studio/model'
import { insertInput, insertion as insert, paper, partsIn as parts, renew as refresh, shades, sketch, type File, type Painter } from '../work/living'
import { read, storedFile, transaction } from './store'
import { edit, itemsOf, keepPicture } from './work'
import { drawing, picturesOf } from './work-draw'
import { render } from './render'
import { models } from '../work/models'

export { insertInput }
const file = (p: Project): File => ({ ...p, design: p, items: itemsOf(p) })
export const partsIn = (p: Project) => parts(file(p))

// A page of the other file needs an edge where it has the colour of what is behind it.
async function edged(bytes: Uint8Array, color: string) {
  const image = sharp(bytes),
    { width, height } = await image.metadata()
  const line = Math.max(1, Math.round(width / 900))
  const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="${line / 2}" y="${line / 2}" width="${width - line}" height="${height - line}" fill="none" stroke="${color}" stroke-width="${line}"/></svg>`
  return image.composite([{ input: Buffer.from(frame) }]).png().toBuffer()
}
function painter(owner: string) {
  return {
    open: async (id) => file(read(owner, id)),
    async shades(file, id) {
      const bytes = storedFile(owner, id, file)
      if (!bytes) return []
      const { data, info } = await sharp(bytes).resize(40, 40, { fit: 'inside' }).flatten({ background: paper }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      return shades(data, info.channels)
    },
    frame: async (p, items, frame, width) => (await render(items, frame, { owner, project: p.id, assets: p.assets, sees: () => true }, { format: 'png', width })).bytes,
    draw: (file, kind, items, part, on) => drawing(models[kind], items, part, picturesOf(owner, file), on),
    async keep(file, image, edge) {
      const png = edge ? await edged(image, edge) : image
      return transaction(() => keepPicture(owner, file, png))
    },
  } satisfies Painter<Uint8Array>
}
export const insertion = (owner: string, target: Project, input: z.infer<typeof insertInput>) => insert(painter(owner), file(target), input)
export async function renew(owner: string, p: Project, id: string, who: { by: string; agent?: string }, how?: Parameters<typeof refresh>[3]) {
  const { update, label } = await refresh(painter(owner), file(p), id, how)
  const now = read(owner, p.id)
  return edit(owner, now, [update(itemsOf(now))], { ...who, label })
}

// Small pictures for choosing. One at a time, so a long list does not slow the editor.
let last: Promise<unknown> = Promise.resolve()
export function thumbnail(owner: string, p: Project, item: string) {
  const mine = last.then(async () => {
    const { paint } = await sketch(painter(owner), file(p), item, 'page', [paper])
    return sharp(await paint(480)).resize(480, 360, { fit: 'inside' }).webp({ quality: 82 }).toBuffer()
  })
  last = mine.catch(() => {})
  return mine
}
