import { linesOf, shares, type Host, type Kind } from '../../work/kind'
import { covers, reshape, room, rounded, touches, within, type Area } from '../../work/hold'
import { newId, slot, type Items } from '../../work/model'
import { contents } from './contents'
import { estimate, flow, tableCells } from './draw'
import { color, grids, place, rect, type Box, type Deck, type Page } from './layout'

const live = (d: Deck): Area => ({ x: d.w * d.margin, y: d.h * 0.088, w: d.w * (1 - 2 * d.margin), h: d.h * 0.808 })
const area = (b: Box): Area => rect(b)
// The next place of the layout that is made for something to look at and still empty.
function open(d: Deck, s: Page, boxes: Box[]) {
  const grid = grids[s.layout ?? 'blank']
  const places = place(
    d,
    s,
    grid.map(({ role }, i) => ({ id: 'slot' + i, at: 'a0', type: 'text', role, slot: 1 + grid.slice(0, i).filter((a) => a.role === role).length })),
  )
  for (const role of ['picture', 'chart', 'table', 'body'])
    for (const p of places) if (p.role === role && !boxes.some((b) => touches(area(b), area(p)))) return area(p)
}
// Where something new goes on this slide, and the empty boxes that make room for it.
function spot(items: Items, part?: string) {
  const { d, pages, boxes, inside } = contents(items)
  const s = pages.find((p) => p.id === part) ?? pages[0]
  if (!s) throw Error('Add a slide first.')
  const all = boxes(s),
    // An empty text box was waiting for this.
    waiting = all.filter((b) => b.type === 'text' && b.role !== 'title' && !b.runs?.some((r) => r.text.trim())),
    full = all.filter((b) => !waiting.includes(b)),
    l = live(d)
  let into = open(d, s, full) ?? room(l, full.filter((b) => !covers(area(b), l)).map(area), d.w * 0.016)
  // No room left: on top, in the middle, for the person to move.
  if (!into || into.w * into.h < l.w * l.h * 0.12) into = { x: l.x + l.w * 0.2, y: l.y + l.h * 0.2, w: l.w * 0.6, h: l.h * 0.6 }
  return { d, into, at: { in: s.id, at: slot(inside(s.id)) }, clear: (box: Area) => waiting.filter((b) => touches(area(b), box) && !b.locked).map((b) => ({ id: b.id, drop: true as const })) }
}
export const adopt: Kind['adopt'] = (items, table, where) => {
  const { d, into, at, clear } = spot(items, where.part),
    id = newId(),
    k = Math.min(d.w / 1920, d.h / 1080)
  if (table.code) {
    // The name on top, the numbers at the side: plain boxes that stay text in PowerPoint.
    const lines = linesOf(table.code),
      digits = String(lines.length).length,
      longest = Math.max(20, ...lines.map((l) => l.reduce((n, r) => n + r.text.length, 0))),
      pad = 16 * k,
      size = Math.round(Math.max(9 * k, Math.min(24 * k, (into.w - 4 * pad) / (0.602 * (longest + digits + 1)), (into.h - 3 * pad) / ((lines.length + 1.6) * 1.3)))),
      top = size * 1.3 + pad,
      box = rounded({ ...into, h: Math.min(into.h, top + lines.length * size * 1.3 + 2 * pad) }),
      side = digits * size * 0.61 + 2 * pad,
      type = { font: 'Courier New', size, lineHeight: 1.3, padding: 0, vertical: 'top', shrink: false },
      all = clear(box),
      put = (data: Record<string, unknown>, part: Area) => ({ id: newId(), data: { in: id, ...type, ...rounded(part), ...data } })
    return { id, edits: [
      ...all,
      { id, data: { type: 'group', ...at, ...box, name: table.title, baseW: box.w, baseH: box.h } },
      put({ type: 'shape', at: 'a0', shape: 'rect', fill: '#fbfafc', stroke: '#d5d5dc', weight: 1 }, { x: 0, y: 0, w: box.w, h: box.h }),
      put({ type: 'shape', at: 'a1', shape: 'rect', fill: '#eef0f3', stroke: '#d5d5dc', weight: 1 }, { x: 0, y: 0, w: box.w, h: top }),
      put({ type: 'text', at: 'a2', runs: [{ text: table.title, bold: true, color: '#22222a' }] }, { x: pad, y: pad / 2, w: box.w - 2 * pad, h: size * 1.3 }),
      put({ type: 'text', at: 'a3', align: 'right', runs: [{ text: lines.map((_, i) => i + 1).join('\n'), color: '#6d6a78' }] }, { x: pad / 2, y: top + pad / 2, w: side - pad, h: box.h - top - pad }),
      put({ type: 'text', at: 'a4', align: 'left', runs: table.code.map((r) => ({ color: '#22222a', ...r })) }, { x: side + pad / 2, y: top + pad / 2, w: box.w - side - pad, h: box.h - top - pad }),
    ] }
  }
  const cells = [table.head, ...table.rows]
  const widths = shares(table).map(v => Math.max(1, Math.round(v * 1000)))
  const columns = table.align && Object.fromEntries(table.align.map((align, i) => [i, { align }]))
  // Give wrapped rows more room. A fixed height per row clips long results
  // even when the lower half of the slide is empty.
  const fields = { type: 'table', ...at, cells, widths, header: true, ...(columns && { columns }) }
  const min = Math.max(1, Math.round(12 * k))
  let size = Math.max(min, Math.round(Math.min(26 * k, into.h / (cells.length * 1.6))))
  for (;;) {
    const candidate: Box = { ...fields, ...into, id, size, font: d.theme.body, color: 'text', children: [] }
    const heights = tableCells(d, candidate).map(row => Math.ceil(Math.max(...row.map(c => flow(c, estimate, c.insets).height)) + size * 0.6))
    const h = heights.reduce((a, b) => a + b, 0)
    if (h <= into.h || size === min) {
      const box = rounded({ ...into, h: Math.min(into.h, h) })
      return { id, edits: [...clear(box), { id, data: { ...fields, ...box, size, heights } }] }
    }
    size = Math.max(min, Math.floor(size * Math.max(0.75, into.h / h)))
  }
}
export const host: Host = {
  place(items, art, where) {
    const { d, into, at, clear } = spot(items, where.part),
      box = rounded(within(into, art, 32 * Math.min(d.w / 1920, d.h / 1080))),
      id = newId()
    return {
      id,
      edits: [
        ...clear(box),
        { id, data: { type: 'image', ...at, ...box, fit: 'contain' } },
      ],
    }
  },
  fit(items, item, ratio) {
    const found = find(items, item.id)
    if (!found || item.fit === 'stretch' || item.crop) return
    const { d, box } = found
    return rounded(reshape(area(box), ratio, live(d)))
  },
  ground(items, id) {
    const found = find(items, id)
    if (!found) return { colors: ['#ffffff'], pictures: [] }
    const { d, s, box, list } = found
    let colors = s.gradient ? [color(d, s.gradient.from), color(d, s.gradient.to)] : [color(d, s.background ?? 'background')],
      pictures = s.picture ? [s.picture] : []
    for (const b of list) {
      if (b.id === found.top) break
      const image = b.type === 'image' && b.picture,
        fill = b.type === 'shape' && b.shape !== 'line' && b.fill ? color(d, b.fill) : undefined
      if ((!image && !fill) || (b.opacity ?? 1) < 0.5 || (fill?.length === 9 && parseInt(fill.slice(7), 16) < 128) || !touches(area(b), box)) continue
      if (covers(area(b), box)) {
        colors = []
        pictures = []
      }
      if (image) pictures.push(image)
      else colors.push(fill!.slice(0, 7))
    }
    return { colors: colors.map((c) => c.slice(0, 7)), pictures }
  },
  points(items, item) {
    const found = find(items, item.id)
    return found ? (found.box.w / found.d.w) * 960 : 0
  },
  least: 9,
}
// Where it stands on its slide, also when it is inside groups.
export function find(items: Items, id: string) {
  const { d, pages, boxes } = contents(items)
  let up = items.get(id)
  const path = new Set([id])
  while (up?.in && items.get(up.in) && items.get(up.in)!.type !== 'slide' && path.size < 60) path.add((up = items.get(up.in)!).id)
  const s = pages.find((p) => p.id === up?.in)
  if (!s) return
  const list = boxes(s)
  let level = list,
    x = 0,
    y = 0,
    k = 1
  for (let depth = 0; depth < 60; depth++) {
    const b = level.find((v) => path.has(v.id))
    if (!b) return
    if (b.id === id) return { d, s, list, top: up!.id, box: { ...b, x: x + b.x * k, y: y + b.y * k, w: b.w * k, h: b.h * k } }
    x += b.x * k
    y += b.y * k
    k *= b.w / (b.baseW ?? b.w)
    level = b.children
  }
}
