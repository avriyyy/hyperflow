import type { Host } from '../../work/kind'
import { alpha, over } from '../../work/legible'
import { childrenOf, newId, slot } from '../../work/model'
import { behind } from './ground'
import { extent, scene } from './geometry'
import { paint, pages, type Placed } from './schema'

export const host: Host = {
  place(items, art, where) {
    const page = pages(items).find((p) => p.id === where.part) ?? pages(items)[0]
    if (!page) throw Error('Add a page first.')
    const { nodes, box } = scene(items, page)
    const scale = Math.min(1, 480 / art.w, 480 / art.h),
      w = Math.round(art.w * scale),
      h = Math.round(art.h * scale)
    const free = where.x !== undefined && where.y !== undefined
    const x = free ? where.x! - w / 2 : nodes.size ? box.x + box.w + 48 : 0,
      y = free ? where.y! - h / 2 : nodes.size ? box.y + (box.h - h) / 2 : 0
    const id = newId()
    return {
      id,
      edits: [{ id, data: { type: 'shape', shape: 'picture', in: page.id, at: slot(childrenOf(items.values()).get(page.id) ?? []), x: Math.round(x), y: Math.round(y), w, h } }],
    }
  },
  fit: (_, item, ratio) => ({ h: Math.max(1, Math.round(Number(item.w ?? 160) / ratio)) }),
  ground(items, id) {
    let up = items.get(id)
    while (up?.in && items.get(up.in)) up = items.get(up.in)
    const page = pages(items).find((p) => p.id === up?.id)
    if (!page) return { colors: ['#ffffff'], pictures: [] }
    const s = scene(items, page),
      me = s.nodes.get(id)
    if (!me) return { colors: ['#ffffff'], pictures: [] }
    const below: { box: ReturnType<typeof extent>; fill: string }[] = []
    for (const e of s.index.all) {
      if (e.item.id === id) break
      const n = e.item
      if (n.type === 'link' || n.type === 'ink' || (n.type === 'group' && (!n.kind || n.kind === 'group'))) continue
      const { fill } = paint(n, page)
      if (alpha(fill) > 0.1) below.push({ box: extent(n as Placed), fill: over(fill, '#ffffff') })
    }
    return { colors: behind(extent(me), ['#ffffff'], below), pictures: [] }
  },
}
