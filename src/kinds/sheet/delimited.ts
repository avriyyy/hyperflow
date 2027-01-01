import { newId, type Item, type Items } from '../../work/model'
import { pack, Changes, col, compact, Grid, pages, parseInput, type Page, type Values } from './grid'
import { ordered } from './operations'

export function readRows(text: string, sep: string) {
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch !== '"') field += ch
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else quoted = false
    } else if (ch === '"' && !field) quoted = true
    else if (ch === sep) {
      row.push(field)
      field = ''
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      field = ''
      row = []
    } else field += ch
  }
  if (field || row.length || text.endsWith('""')) {
    row.push(field)
    rows.push(row)
  }
  return rows
}
export const encodeField = (s: string, sep: string) => (s.includes(sep) || /["\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s)
function decode(bytes: Uint8Array) {
  const little = (bytes[0] === 255 && bytes[1] === 254) || bytes[1] === 0
  const big = (bytes[0] === 254 && bytes[1] === 255) || bytes[0] === 0
  try {
    return new TextDecoder(little ? 'utf-16le' : big ? 'utf-16be' : 'utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}
export function readText(bytes: Uint8Array, tsv: boolean) {
  const text = decode(bytes),
    hint = text.match(/^sep=(.)\r?\n/i)
  const sep =
    hint?.[1] ??
    (tsv
      ? '\t'
      : [',', ';', '\t', '|']
          .map((sep) => {
            const counts = readRows(text.slice(0, 3000), sep)
              .slice(0, 15)
              .map((row) => row.length)
            return { sep, score: counts.filter((n) => n > 1 && n === counts[0]).length * 100 + (counts[0] ?? 0) }
          })
          .sort((a, b) => b.score - a.score)[0].sep)
  const rows = readRows(text.slice(hint?.[0].length ?? 0), sep)
  const id = rows
    .slice(0, 80)
    .some((row) => row.some((v) => /^Rp|^[+-]?\d+(?:\.\d{3})*,\d{1,2}%?$|^(?:1[3-9]|[2-3]\d)\/\d\d?\/\d{4}/.test(v)))
  const page: Page = { id: newId(), at: 'a0', type: 'sheet', name: 'Sheet 1', locale: id ? 'id-ID' : 'en-US', widths: {} }
  const items: Item[] = [page],
    changes = new Changes(new Grid(new Map(), page)),
    styles = new Map<string, string>()
  rows.forEach((row, y) =>
    row.forEach((v, x) => {
      if (!v) return
      const { cell, format } = parseInput(v, page.locale, false)
      if (format) {
        let style = styles.get(format)
        if (!style) {
          styles.set(format, (style = newId()))
          items.push({ id: style, type: 'style', at: 'a0', format })
        }
        cell.s = style
      }
      if (v.length > 13) page.widths![col(x + 1)] = Math.min(420, Math.max(page.widths![col(x + 1)] ?? 0, v.length * 8 + 16))
      changes.put({ r: y + 1, c: x + 1 }, compact(cell))
    }),
  )
  return { items: items.concat([...changes.fresh.values()].map(pack)), notes: [] as string[] }
}
export function writeText(items: Items, sep: string, values: Values) {
  const list = pages(items),
    g = new Grid(items, list[0], values),
    lines: string[] = [],
    notes: string[] = []
  if (g.b * g.d > 5000000) throw Error('Choose a smaller range for text export.')
  if (list.length > 1) notes.push('Only the first sheet was written.')
  if ([...items.values()].some((i) => !['block', 'sheet'].includes(i.type)) || Object.keys(g.page).length > 4)
    notes.push('Text files omit formatting, layout, charts, table definitions, rules, names and comments.')
  let formula = false,
    escaped = false
  const rows = ordered(g) ?? Array.from({ length: g.b }, (_, i) => i + 1)
  if (rows.length < g.b) notes.push('Filtered and hidden rows were omitted.')
  for (const r of rows) {
    const fields: string[] = []
    for (let c = 1; c <= g.d; c++) {
      if (g.get(r, c).f) formula = true
      const v = g.value(r, c)
      let s = typeof v === 'number' ? String(v) : g.text(r, c)
      if (typeof v === 'number' && g.style(r, c).format === 'date' && v >= 1 && v <= 2958465)
        s = new Date((v - 25569) * 86400000).toISOString().slice(0, 10)
      if (typeof v === 'string' && /^[\s]*[=+@-]/.test(s)) {
        s = "'" + s
        escaped = true
      }
      fields.push(encodeField(s, sep))
    }
    lines.push(fields.join(sep))
  }
  if (formula) notes.push('Formulas became their calculated values.')
  if (escaped) notes.push('Text that could run as a formula was prefixed with an apostrophe.')
  return { data: '\ufeff' + lines.join('\r\n'), notes }
}
