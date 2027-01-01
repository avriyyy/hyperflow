import { linesOf, shares, type Host, type Kind, type Where } from '../../work/kind'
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
  if (table.code) {
    // A plain table, as other programs know it: the name on top, the numbers at the side, and small enough that no line breaks.
    const lines = linesOf(table.code),
      font = 'Courier New',
      room = (chars: number, size: number) => ((chars * size * 0.602) / 72) * 25.4 + 4,
      digits = String(lines.length).length,
      longest = Math.max(1, ...lines.map((l) => l.reduce((n, r) => n + r.text.length, 0))),
      size = [9, 8.5, 8, 7.5, 7].find((s) => room(digits, s) + room(longest, s) <= column) ?? 7,
      side = Math.round(room(digits, size) * 10) / 10,
      fits = Math.max(10, Math.floor(((((column - side - 4) / 25.4) * 72) / (size * 0.602)))),
      rows = [],
      gap = { text: '\n', font, size }
    // A row stays on one page, so a long program has several.
    for (let from = 0; from < lines.length; from += 40) {
      const part = lines.slice(from, from + 40)
      rows.push([
        { runs: [{ text: part.map((l, i) => from + i + 1 + '\n'.repeat(Math.max(0, Math.ceil(l.reduce((n, r) => n + r.text.length, 0) / fits) - 1))).join('\n'), font, size, color: '#6d6a78' }], align: 'right' },
        { runs: part.flatMap((l, i) => [...(i ? [gap] : []), ...l.map((r) => ({ ...r, font, size }))]) },
      ])
    }
    return {
      id,
      edits: [{ id, data: { type: 'table', at: spot(items, where).at, header: true, border: '#d5d5dc', widths: [side, Math.round((column - side) * 10) / 10], rows: [[{ runs: [{ text: table.title, font, size, bold: true }], span: 2 }], ...rows] } }],
    }
  }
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
