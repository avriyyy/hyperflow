import type { Host } from '../../work/kind'
import { covers, reshape, rounded, touches, within } from '../../work/hold'
import { newId, slot } from '../../work/model'
import { hex } from './schema'
import { box, project, span } from './timeline'

export const host: Host = {
  place(items, art, where) {
    // A scene that only others show is not among the cuts of the film.
    const part = where.part && items.get(where.part)?.hidden ? where.part : '',
      { film, cuts } = project(items, part),
      cut = cuts.find((c) => c.scene.id === where.part) ?? cuts[0]
    if (!cut) throw Error('Add a scene first.')
    const id = newId(),
      area = within({ x: film.w * 0.1, y: film.h * 0.1, w: film.w * 0.8, h: film.h * 0.8 }, art, Math.min(film.w, film.h) * 0.045)
    return { id, edits: [{ id, data: { type: 'living', in: cut.scene.id, at: slot(cut.layers), ...rounded(area) } }] }
  },
  fit(items, item, ratio) {
    const { film } = project(items)
    const keys = item.keys as Record<string, unknown[]> | undefined
    if (keys?.w?.length || keys?.h?.length) return
    const { x, y, w, h } = box(item as never, film, 0),
      next = rounded(reshape({ x, y, w, h }, ratio, { x: 0, y: 0, w: film.w, h: film.h * 0.95 }))
    return keys?.x?.length || keys?.y?.length ? { w: next.w, h: next.h } : next
  },
  ground(items, id) {
    // Inside a group counts as where the group stands.
    let top = items.get(id)
    for (let i = 0; i < 12 && top?.in && items.get(top.in)?.type === 'group'; i++) top = items.get(top.in)
    const scene = items.get(top?.in ?? ''),
      { film, cuts } = project(items, scene?.hidden ? scene.id : ''),
      cut = cuts.find((c) => c.scene.id === scene?.id)
    let colors = [cut?.scene.background ?? film.background],
      pictures: string[] = []
    const me = cut?.layers.find((l) => l.id === top?.id)
    if (!cut || !me) return { colors, pictures }
    const half = (l: typeof me) => box(l, film, Math.floor(span(l, cut.scene.length) / 2)),
      mine = half(me)
    for (const l of cut.layers) {
      if (l.id === me.id) break
      const b = half(l)
      const filled = l.type === 'shape' && l.fill !== false && (l.shape ?? 'rectangle') in { rectangle: 1, ellipse: 1 },
        tones = l.gradient ? l.gradient.colors.map((c) => c.color) : hex.safeParse(l.color).success ? [l.color!] : [],
        solid = filled && tones.length > 0
      if ((!solid && l.type !== 'picture') || b.opacity < 0.5 || !touches(b, mine)) continue
      if (covers(b, mine)) {
        colors = []
        pictures = []
      }
      if (solid) colors.push(...tones.map((c) => c.slice(0, 7)))
      else if (l.picture) pictures.push(l.picture)
    }
    return { colors: colors.map((c) => c.slice(0, 7)), pictures }
  },
}
