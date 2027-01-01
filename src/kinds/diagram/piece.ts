import type { Kind } from '../../work/kind'
import type { Items } from '../../work/model'
import { scene, type Scene } from './geometry'
import { dimensions, pages, type Block, type End, type Link, type Page } from './schema'

let last: { items: Items; page: string; s: Scene } | undefined
export const piece: Kind['piece'] = {
  cut(items, item) {
    const page = pages(items).find((p) => p.id === item.in)
    if (!page || item.type === 'link') return item
    // Without a place of their own, the shapes are where the page put them.
    if (last?.items !== items || last.page !== page.id) last = { items, page: page.id, s: scene(items, page as Page) }
    const n = last.s.nodes.get(item.id)
    return n ? { ...item, x: n.x, y: n.y } : item
  },
  fit(from, to, take, where) {
    const own = take.map((id) => from.get(id)!).filter((i) => i.type !== 'link' && i.type !== 'page')
    const edges = (list: { x: number; y: number; w: number; h: number }[]) => ({
      x: Math.min(...list.map((b) => b.x)),
      y: Math.min(...list.map((b) => b.y)),
      r: Math.max(...list.map((b) => b.x + b.w)),
      b: Math.max(...list.map((b) => b.y + b.h)),
    })
    const page = pages(to).find((p) => p.id === where.part) ?? pages(to)[0]
    let by = { x: 0, y: 0 }
    if (own.length && page) {
      const me = edges(own.map((i) => dimensions(i as Block)))
      const there = [...scene(to, page).nodes.values()].filter((n) => n.in === page.id)
      // Around the given point, or beside what is there.
      if (where.x !== undefined && where.y !== undefined) by = { x: where.x - (me.x + me.r) / 2, y: where.y - (me.y + me.b) / 2 }
      else if (there.length) {
        const all = edges(there)
        by = { x: all.r + 80 - me.x, y: all.y - me.y }
      }
      by = { x: Math.round(by.x), y: Math.round(by.y) }
    }
    const move = (p: End) => ('id' in p ? p : { ...p, x: p.x + by.x, y: p.y + by.y })
    return (item, root) => {
      if (!root || item.type === 'page') return item
      if (item.type !== 'link') return { ...item, x: Number(item.x ?? 0) + by.x, y: Number(item.y ?? 0) + by.y }
      const l = item as Link
      return { ...item, from: move(l.from), to: move(l.to), ...(l.via && { via: l.via.map(move) }) }
    }
  },
}
