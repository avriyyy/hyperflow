import { shares, type Kind } from '../../work/kind'
import { inOrder, many, newId } from '../../work/model'
import { col } from './grid'

// On a page of its own, so it cannot run into what is there.
export const adopt: Kind['adopt'] = (items, table) => {
  const id = newId(),
    bold = newId(),
    all = [...items.values()],
    names = new Set(all.filter((i) => i.type === 'sheet').map((i) => String(i.name).toLowerCase())),
    [a, b] = many(2, all.filter((i) => !i.in).sort(inOrder).at(-1)?.at)
  const base = table.title.replace(/[\\/?*:[\]]/g, ' ').slice(0, 27)
  let name = base
  for (let n = 2; names.has(name.toLowerCase()); n++) name = base + ' ' + n
  const numbers = (v: string) => (/^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/.test(v) ? Number(v) : v.startsWith('=') ? { v } : v || null)
  return {
    id,
    edits: [
      { id: bold, data: { type: 'style', at: a, bold: true } },
      { id, data: { type: 'sheet', at: b, name, frozenRows: 1, widths: Object.fromEntries(shares(table).map((v, i) => [col(i + 1), Math.round(Math.max(64, v * table.head.length * 130))])) } },
      { id: newId(), data: { type: 'range', in: id, at: 'a0', start: 'A1', rows: [table.head.map((v) => ({ v, s: bold })), ...table.rows.map((r) => r.map(numbers))] } },
    ],
  }
}
