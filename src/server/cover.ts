import sharp from 'sharp'
import { coverView, shape } from '../studio/cover'
import type { Project } from '../studio/model'
import { render } from './render'
import { workCover } from './work-draw'

// The picture of a file on its card, drawn the way the canvas draws it.
const kept = new Map<string, Buffer>()
let last: Promise<unknown> = Promise.resolve()

async function draw(owner: string, p: Project) {
  const view = coverView(p)
  if (!view) return
  const { items, main, from, crop, scale, background } = view
  const { bytes } = await render(items, main, { owner, project: p.id, assets: p.assets, sees: () => true }, {
    format: 'png',
    // The height of a very long page is limited, only its top is needed.
    scale: Math.min(scale, 16000 / from.h),
  })
  const picture = sharp(bytes)
  if (crop) return picture.resize(shape.w).extract({ left: 0, top: 0, width: shape.w, height: Math.min(shape.h, Math.floor((from.h * shape.w) / from.w)) }).webp({ quality: 82 }).toBuffer()
  return sharp({ create: { width: shape.w, height: shape.h, channels: 4, background: background || '#f5f5f5' } })
    .composite([{ input: await picture.toBuffer() }])
    .webp({ quality: 86 })
    .toBuffer()
}
export async function cover(owner: string, p: Project) {
  const key = p.id + ':' + p.version
  // One at a time, so a page full of files does not slow the editor down.
  const mine = last.then(async () => {
    if (kept.has(key)) return kept.get(key)
    const bytes = await (p.kind && p.kind !== 'design' ? workCover(owner, p, shape) : draw(owner, p))
    if (bytes) {
      for (const old of kept.keys()) if (old.startsWith(p.id + ':')) kept.delete(old)
      kept.set(key, bytes)
      if (kept.size > 200) kept.delete(kept.keys().next().value!)
    }
    return bytes
  })
  last = mine.catch(() => {})
  return mine
}
