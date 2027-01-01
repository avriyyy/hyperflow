import type { Items } from '../../work/model'
import { calculated } from './calc'
import { Grid, rect, type Page, type Table } from './grid'
import { ordered } from './operations'

// Rows as people see them. `head` is the row with the names when there is no table,
// `only` leaves out all other rows and `most` stops there.
export function rowsOf(items: Items, tableOrSheetId: string, { head = 1, only, most = Infinity }: { head?: number; only?: Set<number>; most?: number } = {}) {
  const columns: string[] = [],
    rows: Record<string, string>[] = [],
    // The number of every row in the sheet, and the columns that start with words.
    numbers: number[] = [],
    texts: string[] = []
  const out = { columns, rows, numbers, texts, more: false }
  const target = items.get(tableOrSheetId)
  const table = target?.type === 'table' ? (target as Table) : undefined
  const p = table ? items.get(table.in!) : target
  if (p?.type !== 'sheet') return out
  const g = new Grid(items, p as Page, calculated(items))
  const a = table ? rect(table.range) : { r: head, c: 1, b: g.b, d: g.d }
  const seen = new Set<string>(),
    typed = new Set<string>()
  for (let c = a.c; c <= a.d; c++) {
    const base = (table?.header !== false && g.text(a.r, c)) || 'Column ' + (c - a.c + 1)
    let name = base,
      n = 2
    while (seen.has(name)) name = base + ' ' + n++
    columns.push(name)
    seen.add(name)
  }
  const from = a.r + Number(table?.header !== false),
    last = a.b - Number(!!table?.total)
  if ((last - from + 1) * columns.length > 3000000) throw Error('Choose a smaller table for filling documents.')
  for (const r of ordered(g) ?? Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => from + i)) {
    if (r < from || r > last || (only && !only.has(r))) continue
    const values = columns.map((_, i) => g.text(r, a.c + i))
    if (!values.some(Boolean)) continue
    if (rows.length >= most) {
      out.more = true
      break
    }
    rows.push(Object.fromEntries(columns.map((s, i) => [s, values[i]])))
    numbers.push(r)
    columns.forEach((s, i) => {
      if (!values[i] || typed.has(s)) return
      typed.add(s)
      if (typeof g.value(r, a.c + i) === 'string') texts.push(s)
    })
  }
  return out
}
