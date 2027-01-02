import { listing } from './listing'
import { shares, type Host, type Kind, type Where } from '../../work/kind'
import { inOrder, newId, slot, type Items } from '../../work/model'
import { face, mm, pt, settings, split } from './data'
import { estimate, Layout } from './layout'

// After the chosen block, or at the end. An empty last line is where the next words go, so it stays below.
function spot(items: Items, where: Where) {
  const { styles, blocks } = split(items),
    at = blocks.findIndex((b) => b.id === where.after),
    last = blocks.at(-1),
    index = at >= 0 ? at + 1 : last?.type === 'text' && !last.runs.some((r) => r.text.trim()) ? blocks.length - 1 : blocks.length
  const list = [...items.values()].filter((i) => !i.in && i.type !== 'comment' && i.type !== 'suggestion').sort(inOrder),
    before = blocks[index - 1] ?? styles
  return { index, at: slot(list, list.findIndex((i) => i.id === before.id) + 1) }
}
export const adopt: Kind['adopt'] = (items, table, where) => {
  const id = newId()
  const p = settings(split(items).page),
    column = (p.inner / mm - (p.columns - 1) * p.gap) / p.columns
  if (table.code) return { id, edits: listing(items, table, id, spot(items, where).at) }
  return {
    id,
    edits: [
      {
        id,
        data: {
          type: 'table',
          at: spot(items, where).at,
          header: true,
          widths: shares(table).map((v) => Math.round(v * column * 10) / 10),
          rows: [table.head.map((text) => ({ runs: [{ text, bold: true }] })), ...table.rows.map((r) => r.map((text) => ({ runs: text ? [{ text }] : [] })))],
        },
      },
    ],
  }
}
export const host: Host = {
  place(items, art, where) {
    const { page, styles, blocks } = split(items)
    const p = settings(page),
      column = (p.inner / mm - (p.columns - 1) * p.gap) / p.columns,
      tall = (p.h / mm - p.top - p.bottom) * 0.8
    // Its letters are as large as the words around it, never larger.
    const text = (face(styles).size * pt) / mm
    const { index, at } = spot(items, where)
    let scale = Math.min(column / art.w, tall / art.h, art.text ? text / art.text : 1 / mm)
    // Rather a little smaller than alone on the next page, as long as it reads well.
    const above = index ? new Layout({ ...split(items), blocks: blocks.slice(0, index) }, estimate).frames.at(-1)?.after : undefined
    const left = above ? (p.h - above.y) / mm - p.bottom - 6 : tall,
      small = (left / art.h) * (art.small ?? 0) * (72 / 25.4)
    if (left < art.h * scale && left > art.h * scale * 0.55 && (!art.small || small >= 8)) scale = left / art.h
    const id = newId(),
      round = (n: number) => Math.max(1, Math.round(n * 10) / 10)
    return {
      id,
      edits: [{ id, data: { type: 'image', at, width: round(art.w * scale), height: round(art.h * scale), align: 'center' } }],
    }
  },
  // It keeps its width, unless it would be taller than the page has room for.
  fit(items, item, ratio) {
    const p = settings(split(items).page),
      round = (n: number) => Math.max(1, Math.round(n * 10) / 10),
      width = Math.min(Number(item.width), (p.h / mm - p.top - p.bottom) * 0.8 * ratio)
    return { width: round(width), height: round(width / ratio) }
  },
  ground: () => ({ colors: ['#ffffff'], pictures: [] }),
  points: (_, item) => (Number(item.width) / 25.4) * 72,
  least: 6.5,
}
