import { related } from './gestures'
import type { Placement, Project } from './model'
import { rotatedBounds } from './svg'

// What of a design its card shows, for the app and for the page that draws it in a browser.
export const shape = { w: 640, h: 388 }
export function coverPage(p: Project) {
  const seen = (i: Placement) => !i.hidden
  const page = p.boards
    .filter((b) => b.mode !== 'paper' && b.items.some(seen))
    .sort((a, b) => Number(b.id === p.thumbnail) - Number(a.id === p.thumbnail))[0]
  if (!page) return
  const chosen = page.items.filter((i) => p.thumbnailLayers?.includes(i.id) && seen(i))
  const items = (chosen.length ? related(page.items, chosen.map((i) => i.id)) : page.items)
  return { items, background: page.background }
}
export function coverView(p: Project) {
  const page = coverPage(p)
  if (!page) return
  const { items } = page
  const area = rotatedBounds(items.filter((i) => !i.hidden))
  // Long screens would be a thin strip, so the top of the main one is shown.
  const tall = area.h * shape.w > area.w * shape.h * 1.5
  const main = tall
    ? items
        .filter((i) => !i.hidden && !items.some((v) => v.id === i.parentFrame) && i.graphic?.type === 'Frame')
        .sort((a, b) => b.w - a.w || a.x - b.x)[0]
    : undefined
  const from = main ?? area
  const long = (from.h * shape.w) / from.w > shape.h
  const crop = !!main && long && main.w > 600
  const scale = crop ? shape.w / from.w : Math.min(1, (shape.w - 48) / from.w, (shape.h - 48) / from.h)
  return { items, main, from, crop, scale, background: page.background }
}
