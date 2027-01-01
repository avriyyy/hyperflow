import { ancestors, bounds, parentOf, related } from './gestures'
import type { Placement } from './model'

// What people do from the canvas menu and agents through their tools.
export type Order = 'front' | 'forward' | 'backward' | 'back'
export function reorder(items: Placement[], ids: string[], order: Order) {
  const moved = new Set(related(items, ids))
  if (order === 'front' || order === 'back') {
    const block = items.filter((i) => moved.has(i)),
      rest = items.filter((i) => !moved.has(i))
    return order === 'front' ? [...rest, ...block] : [...block, ...rest]
  }
  const list = order === 'forward' ? [...items].reverse() : [...items]
  for (let n = 1; n < list.length; n++)
    if (moved.has(list[n]) && !moved.has(list[n - 1]))
      [list[n], list[n - 1]] = [list[n - 1], list[n]]
  return order === 'forward' ? list.reverse() : list
}
export function flip(items: Placement[], ids: string[], axis: 'x' | 'y') {
  const group = new Set(related(items, ids)),
    r = bounds([...group]),
    key = axis === 'x' ? 'flipX' : 'flipY'
  return items.map((i) =>
    group.has(i)
      ? {
          ...i,
          ...(axis === 'x' ? { x: 2 * r.x + r.w - i.x - i.w } : { y: 2 * r.y + r.h - i.y - i.h }),
          presentation: { ...i.presentation, [key]: !i.presentation?.[key] },
        }
      : i,
  )
}
// Takes frames away and leaves their layers where they are, in the next frame
// around them.
export function unframe(items: Placement[], frames: Placement[]) {
  const outside = (f: Placement) =>
    ancestors(f, items).reverse().find((a) => !frames.includes(a))?.id
  return items
    .filter((i) => !frames.includes(i))
    .map((i) => {
      const frame = parentOf(i, items)
      return frame && frames.includes(frame) ? { ...i, parentFrame: outside(frame) } : i
    })
}
// Puts layers into a frame that is as large as they are together.
export function enclose(items: Placement[], roots: Placement[], frame: Placement) {
  const selected = new Set(roots)
  const first = items.findIndex((i) => selected.has(i))
  const next = items.map((i) => (selected.has(i) ? { ...i, parentFrame: frame.id } : i))
  next.splice(first, 0, { ...frame, parentFrame: parentOf(roots[0], items)?.id })
  return next
}
