import type { Kind } from '../../work/kind'
import { project } from './timeline'

export const piece: Kind['piece'] = {
  // A layer begins where the film stands now, and keeps its distance to the middle.
  fit(from, to, take, where) {
    const a = project(from).film,
      b = project(to).film
    const starts = take.map((id) => Number(from.get(id)?.start ?? 0)),
      first = Math.min(...starts),
      begin = where.start === undefined ? 0 : where.start - first
    const by = { x: (b.w - a.w) / 2, y: (b.h - a.h) / 2 }
    return (item, root) => {
      if (!root || item.type === 'scene') return item
      const next = { ...item, ...(begin && { start: Math.max(0, Number(item.start ?? 0) + begin) }) } as typeof item
      for (const k of ['x', 'y'] as const) {
        if (!by[k]) continue
        if (typeof item[k] === 'number') next[k] = item[k] + by[k]
        const points = (item.keys as Record<string, { value: number }[]> | undefined)?.[k]
        if (points) next.keys = { ...(next.keys as object), [k]: points.map((p) => ({ ...p, value: p.value + by[k] })) }
      }
      return next
    }
  },
}
