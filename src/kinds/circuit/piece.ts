import type { Kind } from '../../work/kind'
import { bench } from './net'

export const piece: Kind['piece'] = {
  // It may leave its breadboard behind, so it also knows where it lies without one.
  cut(items, item) {
    const p = item.type === 'part' && bench(items).parts.get(item.id)
    return p ? { ...item, x: Math.round(p.x), y: Math.round(p.y) } : item
  },
  fit(from, to, take, where) {
    const own = [...bench(from).parts.values()].filter((p) => take.includes(p.id)).map((p) => p.box),
      there = [...bench(to).parts.values()].map((p) => p.box)
    let by = [0, 0]
    if (own.length) {
      const x = Math.min(...own.map((b) => b[0])),
        y = Math.min(...own.map((b) => b[1])),
        r = Math.max(...own.map((b) => b[2])),
        d = Math.max(...own.map((b) => b[3]))
      // Around the given place, or below what is there.
      if (where.x !== undefined && where.y !== undefined && !there.some((b) => where.x! - (r - x) / 2 < b[2] && where.x! + (r - x) / 2 > b[0] && where.y! - (d - y) / 2 < b[3] && where.y! + (d - y) / 2 > b[1])) by = [where.x - (x + r) / 2, where.y - (y + d) / 2]
      else if (there.length) by = [Math.min(...there.map((b) => b[0])) - x, Math.max(...there.map((b) => b[3])) + 160 - y]
    }
    return (item) => {
      if (item.type !== 'part' && item.type !== 'note') return item
      const { on, hole, mountedOn, ...rest } = item,
        stays = on && take.includes(String(on))
      return { ...rest, x: Math.round(Number(item.x ?? 0) + by[0]), y: Math.round(Number(item.y ?? 0) + by[1]), ...(stays ? { on, hole } : {}), ...(mountedOn && take.includes(String(mountedOn)) ? { mountedOn } : {}) }
    }
  },
}
