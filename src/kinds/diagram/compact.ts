import { BadEdit, childrenOf, run, type Edit, type Items } from '../../work/model'
import { arrange, bounds, type Layout } from './layout'
import { dimensions, ref, type Block, type Link, type Page, type NodeOf } from './schema'
import { wrap } from './render'

type Shape = NodeOf<'shape'>
// Size a new native flow node to its words before assigning ranks. Try a few
// widths so a short title doesn't become a wide banner to fit a second line.
export function fitLabel(shape: Shape, page: Page, fixedWidth?: number) {
  const diamond = shape.shape === 'diamond'
  const oval = shape.shape === 'ellipse'
  const base = dimensions(shape)
  const widths = fixedWidth ? [fixedWidth] : diamond || oval ? [176, 212, 252, 296] : [160, 192, 232, 272, 312]
  for (const w of widths) {
    // Leave room for differences between installed and estimated font widths.
    const measured = wrap({ ...shape, ...base, w: w * 0.93, h: 1e6 }, page)
    if (w !== widths.at(-1) && (measured.overflow || measured.lines.length > (diamond ? 2 : 3))) continue
    const h = Math.ceil(diamond ? (measured.total + 10) / 0.58 : oval ? (measured.total + 10) / 0.68 : measured.total + 24)
    return { w, h: Math.max(diamond ? 100 : 64, h) }
  }
  return base
}

const simple = new Set(['rounded', 'rectangle', 'ellipse', 'diamond', 'parallelogram', 'cylinder', 'document', 'hexagon'])
export const flowNode = (n: Block): n is Shape =>
  n.type === 'shape' && simple.has(n.shape ?? 'rounded') && !n.rotation && !n.excal && !n.mx && !n.labelBox && !n.stencil

// Explicit alternative to Tidy up for a flowchart with hand-placed or pinned
// steps. Keep labels and links, including the pins, in one undoable change.
export function compactFlow(items: Items, page: Page, mode: Layout, engine: Parameters<typeof arrange>[5]): Edit[] {
  const inside = childrenOf(items.values())
  const all = inside.get(page.id) ?? []
  const links = all.filter((b): b is Link => b.type === 'link')
  const connected = new Set(links.flatMap(l => [ref(l.from), ref(l.to)]))
  const blocks = all.filter((b): b is Block => b.type !== 'link')
  const nodes = blocks.filter(n => connected.has(n.id))
  const rest = blocks.filter(n => !connected.has(n.id))
  if (page.exchange || (page.syntax && page.syntax !== 'flowchart') || !links.length || connected.size !== nodes.length ||
      links.some(l => l.locked || l.mx || l.excal || l.exact || l.message !== undefined) ||
      blocks.some(n => n.locked || n.hidden || n.rotation || n.mx || n.excal) || !nodes.every(flowNode) ||
      rest.some(n => !(n.type === 'shape' && ['text', 'note'].includes(n.shape ?? '')) &&
        !(n.type === 'group' && (inside.get(n.id) ?? []).every(v => v.type === 'shape' && !v.locked && ['note', 'text'].includes(String(v.shape))))))
    throw new BadEdit('Compact flow needs connected flowchart shapes and no locked items. Use Tidy up for other diagrams.')
  const direction = mode === 'TB' || mode === 'tree' ? 'TB' : 'LR'
  const gap = Math.min(page.gap ?? 56, 64)
  const draft: Items = new Map([[page.id, { ...page, gap, direction }]])
  const list: Edit[] = []
  for (const n of nodes) {
    const size = Math.max(15, n.size ?? 15)
    const text = n.text?.map(r => r.size && r.size < 13 ? { ...r, size: 13 } : r)
    const fields = { size, ...(text && { text }), ...fitLabel({ ...n, size, text }, page) }
    draft.set(n.id, { ...n, ...fields, pinned: false })
    list.push({ id: n.id, set: fields })
  }
  for (const l of links) {
    const from = { id: ref(l.from)! }, to = { id: ref(l.to)! }
    draft.set(l.id, { ...l, from, to })
  }
  const layout = arrange(draft, draft.get(page.id) as Page, direction, undefined, false, engine)
  for (const [id, value] of run(draft, layout).now) if (value) draft.set(id, value)
  const boxes = nodes.map(n => dimensions(draft.get(n.id) as Block))
  const extent = bounds(boxes)
  const width = Math.max(420, extent.w)
  let y = 0
  for (const n of rest) {
    if (n.type !== 'shape' || n.shape !== 'text') continue
    const h = Math.ceil(wrap({ ...n, ...dimensions(n), w: width }, page).total) + 12
    list.push({ id: n.id, set: { x: 0, y, w: width, h } })
    y += h
  }
  if (y) y += 24
  nodes.forEach((n, i) => list.push({ id: n.id, set: { x: boxes[i].x + (width - extent.w) / 2, y: boxes[i].y + y } }))
  // Put loop labels in their own lane outside the forward path.
  const horizontal = direction === 'LR'
  let lane = 0
  for (const l of links) {
    const from = { id: ref(l.from)! }, to = { id: ref(l.to)! }
    const a = dimensions(draft.get(from.id) as Block), b = dimensions(draft.get(to.id) as Block)
    if (horizontal ? a.x > b.x : a.y > b.y) {
      const side = horizontal ? 'bottom' : 'left'
      const clearance = horizontal ? 32 : Math.max(36, (l.label?.length ?? 0) * 4 + 16)
      const outside = (box: typeof a) => horizontal
        ? { x: box.x + box.w / 2 + (width - extent.w) / 2, y: y + extent.h + clearance + lane }
        : { x: -clearance - lane, y: y + box.y + box.h / 2 }
      list.push({ id: l.id, set: { from: { ...from, side }, to: { ...to, side }, via: [outside(a), outside(b)], labelAt: null } })
      lane += horizontal ? 32 : clearance * 2
    } else list.push({ id: l.id, set: { from, to, via: null, labelAt: null } })
  }
  if (horizontal) y += lane
  y += extent.h + 40
  const notes = rest.filter(n => n.type !== 'shape' || n.shape !== 'text')
  const cols = Math.max(1, Math.min(notes.length, Math.floor(width / 390)))
  const w = Math.floor((width + 20) / cols) - 20
  let row = 0
  for (const [i, note] of notes.entries()) {
    const x = i % cols * (w + 20)
    let h = 0
    if (note.type === 'group') {
      h = 48
      for (const child of inside.get(note.id) ?? []) {
        const size = Math.max(13, Number(child.size ?? 15))
        const box = fitLabel({ ...child, size } as Shape, page, w - 32)
        list.push({ id: child.id, set: { ...box, size, x: 16, y: h } })
        h += box.h + 16
      }
    } else h = fitLabel(note as Shape, page, w).h
    list.push({ id: note.id, set: { x, y, w, h } })
    row = Math.max(h, row)
    if ((i + 1) % cols === 0) { y += row + 20; row = 0 }
  }
  list.push({ id: page.id, set: { direction, gap } })
  return list
}
