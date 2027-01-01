import type { Kind } from '../../work/kind'
import { contents } from './contents'
import { find } from './host'

export const piece: Kind['piece'] = {
  // What stood in a place of the layout keeps this place as numbers.
  cut(items, item) {
    const box = item.type !== 'slide' && find(items, item.id)?.box
    if (!box) return item
    const round = (n: number) => Math.round(n * 100) / 100
    return { ...item, x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) }
  },
  // Slides of another size: as large as it fits, in the middle.
  fit(from, to) {
    const a = contents(from).d,
      b = contents(to).d,
      k = Math.min(b.w / a.w, b.h / a.h),
      left = (b.w - a.w * k) / 2,
      up = (b.h - a.h * k) / 2
    const scaled = (v: unknown) => (typeof v === 'number' ? Math.round(v * k * 100) / 100 : undefined)
    return (item, root) => {
      if ((a.w === b.w && a.h === b.h) || item.type === 'slide' || (!root && from.get(item.in ?? '')?.type !== 'slide')) return item
      const next = { ...item } as Record<string, unknown>
      if (typeof item.x === 'number') next.x = scaled(item.x)! + left
      if (typeof item.y === 'number') next.y = scaled(item.y)! + up
      for (const key of ['w', 'h', 'size']) if (typeof item[key] === 'number') next[key] = scaled(item[key])
      if (Array.isArray(item.runs)) next.runs = item.runs.map((r) => (r.size ? { ...r, size: scaled(r.size) } : r))
      return next as typeof item
    }
  },
}
