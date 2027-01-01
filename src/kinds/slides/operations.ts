import { many, newId, slot, type Edit, type Item } from '../../work/model'
import type { WorkFile } from '../../work/file'
import { bounds, rect, type Box, type Deck, type Rect } from './layout'

export function snapshot(file: WorkFile, ids: string[]) {
  const collect = (id: string): Item[] => [file.get(id)!, ...file.in(id).flatMap((c) => collect(c.id))]
  return ids.flatMap(collect)
}
export function copies(file: WorkFile, items: Item[], page: string, boxes: Box[], offset = 24) {
  const ids = new Map(items.map((i) => [i.id, newId()]))
  const roots = items.filter((i) => !ids.has(i.in ?? '')),
    slides = roots[0]?.type === 'slide'
  const list = file.in(slides ? '' : page)
  const idx = slides ? list.findIndex((i) => i.id === page) + 1 : list.length
  const keys = many(roots.length, list[idx - 1]?.at, list.slice(idx).find((i) => i.at > (list[idx - 1]?.at ?? ''))?.at)
  const edits = items.map((item) => {
    const root = roots.indexOf(item),
      b = boxes.find((v) => v.id === item.id)
    const base =
      root < 0
        ? { in: ids.get(item.in!) }
        : slides
          ? { at: keys[root] }
          : {
              in: page,
              at: keys[root],
              x: Number(b?.x ?? item.x ?? 90) + offset,
              y: Number(b?.y ?? item.y ?? 90) + offset,
              ...(b ? { w: b.w, h: b.h } : {}),
            }
    const id = ids.get(item.id)!
    return { id, data: { ...item, ...base, id } }
  })
  return { edits, ids: roots.map((r) => ids.get(r.id)!), slides }
}
export function group(list: Box[], parent: string): { edits: Edit[]; ids: string[] } {
  const id = newId(),
    r = bounds(list)
  const edits: Edit[] = [{ id, data: { type: 'group', in: parent, at: list.at(-1)!.at, ...r, baseW: r.w, baseH: r.h } }]
  for (const b of list)
    edits.push({
      id: b.id,
      set: {
        ...rect(b),
        in: id,
        x: b.x - r.x,
        y: b.y - r.y,
        ...(b.type === 'text' || b.type === 'shape'
          ? { size: b.size, bold: b.bold, italic: b.italic ?? null, color: b.color, vertical: b.vertical ?? null, align: b.align ?? null }
          : {}),
      },
    })
  return { edits, ids: [id] }
}
export function ungroup(b: Box, list: Item[]) {
  const keys = many(b.children.length, b.at, list.find((i) => i.at > b.at)?.at)
  const sx = b.w / (b.baseW ?? b.w),
    sy = b.h / (b.baseH ?? b.h),
    angle = ((b.rotate ?? 0) * Math.PI) / 180
  const edits: Edit[] = b.children.map((c, i) => {
    const w = c.w * sx,
      h = c.h * sy,
      x = c.x * sx + w / 2 - b.w / 2,
      y = c.y * sy + h / 2 - b.h / 2
    return {
      id: c.id,
      set: {
        in: b.in,
        at: keys[i],
        x: b.x + b.w / 2 + x * Math.cos(angle) - y * Math.sin(angle) - w / 2,
        y: b.y + b.h / 2 + x * Math.sin(angle) + y * Math.cos(angle) - h / 2,
        w,
        h,
        rotate: (b.rotate ?? 0) + (c.rotate ?? 0),
        ...(c.runs ? { size: c.size * sy, runs: c.runs.map((r) => (r.size ? { ...r, size: r.size * sy } : r)) } : {}),
      },
    }
  })
  edits.push({ id: b.id, drop: true })
  return { edits, ids: b.children.map((c) => c.id) }
}
export function arrange(list: Box[], action: string, d: Deck, others: Item[]) {
  if (action === 'front' || action === 'back') {
    const keys = action === 'front' ? many(list.length, others.at(-1)?.at) : many(list.length, undefined, others[0]?.at)
    return list.map((b, i) => ({ id: b.id, set: { at: keys[i] } }))
  }
  const horizontal = ['left', 'center', 'right', 'horizontal'].includes(action),
    axis = horizontal ? 'x' : 'y',
    size = horizontal ? 'w' : 'h'
  const area = list.length === 1 ? { x: 0, y: 0, w: d.w, h: d.h } : bounds(list)
  const sorted = [...list].sort((a, b) => a[axis] - b[axis])
  const gap = (area[size] - list.reduce((n, b) => n + b[size], 0)) / Math.max(1, list.length - 1)
  let value = area[axis]
  return sorted.map((b) => {
    const pos = ['horizontal', 'vertical'].includes(action)
      ? value
      : area[axis] +
        (area[size] - b[size]) * (action === 'center' || action === 'middle' ? 0.5 : action === 'right' || action === 'bottom' ? 1 : 0)
    value += gap + b[size]
    return { id: b.id, set: { [axis]: pos } }
  })
}
export function snap(d: Deck, rect: Rect, others: Rect[], axis: 'x' | 'y', threshold: number) {
  const key = axis === 'x' ? 'w' : 'h',
    span = d[key],
    margin = axis === 'x' ? d.margin * span : 0.088 * span
  const targets = [0, margin, span / 2, span - margin, span]
  const edges = others.map((o) => [o[axis], o[axis] + o[key]]).sort((a, b) => a[0] - b[0])
  const starts: number[] = []
  edges.forEach(([a, b], i) => {
    targets.push(a, (a + b) / 2, b)
    if (i) {
      const prev = edges[i - 1],
        gap = a - prev[1]
      if (gap > 0) {
        starts.push(b + gap, prev[0] - gap - rect[key])
        if (gap >= rect[key]) starts.push(prev[1] + (gap - rect[key]) / 2)
      }
    }
  })
  let delta = threshold,
    guide: number | undefined
  for (const offset of [0, rect[key] / 2, rect[key]])
    for (const target of offset === 0 ? [...starts, ...targets] : targets) {
      const diff = target - rect[axis] - offset
      if (Math.abs(diff) < Math.abs(delta)) {
        delta = diff
        guide = target
      }
    }
  return { delta: guide === undefined ? 0 : delta, guide }
}
export function addItem(file: WorkFile, parent: string, fields: Record<string, unknown>) {
  const id = newId()
  return { id, data: { in: parent, at: slot(file.in(parent)), ...fields } }
}
