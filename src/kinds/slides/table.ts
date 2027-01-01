import type { Box } from './layout'
import type { CellStyle, Merge } from './schema'

export const sides = ['top', 'right', 'bottom', 'left'] as const
export const cellKey = (row: number, column: number) => row + ',' + column
export const columnCount = (b: Box) => Math.max(...b.cells!.map((row) => row.length))
export const cellText = (b: Pick<Box, 'cells' | 'cellText'>, row: number, column: number) => b.cellText?.[cellKey(row, column)] ?? b.cells![row]?.[column] ?? ''
export function cellStyle(b: Box, row: number, column: number): CellStyle {
  const styles = [b.columns?.[column], b.rows?.[row], b.styles?.[cellKey(row, column)]]
  const result: CellStyle = Object.assign({}, ...styles)
  const insets = Object.assign({}, ...styles.map((s) => s?.padding === undefined ? s?.insets : { top: s.padding, right: s.padding, bottom: s.padding, left: s.padding, ...s.insets }))
  if (Object.keys(insets).length) result.insets = insets
  const borders: NonNullable<CellStyle['borders']> = {}
  for (const side of sides) {
    const border = Object.assign({}, ...styles.map((s) => s?.borders?.[side]))
    if (Object.keys(border).length) borders[side] = border
  }
  if (Object.keys(borders).length) result.borders = borders
  return result
}
export function spans(b: Box) {
  const rows = b.cells!.length,
    cols = columnCount(b)
  const grid: (Merge | undefined)[][] = Array.from({ length: rows }, () => Array(cols))
  for (const m of b.merges ?? []) {
    if (m.row + m.rowspan > rows || m.column + m.colspan > cols || m.rowspan * m.colspan < 2) continue
    const present = grid.slice(m.row, m.row + m.rowspan).some((row) => row.slice(m.column, m.column + m.colspan).some(Boolean))
    if (present) continue
    for (let i = m.row; i < m.row + m.rowspan; i++) grid[i].fill(m, m.column, m.column + m.colspan)
  }
  return grid
}
export function cellRange(b: Box, from: string, to: string) {
  const [a, c] = from.split(',').map(Number),
    [z, d] = to.split(',').map(Number)
  const rows = b.cells!.length,
    cols = columnCount(b)
  let top = Math.min(a, z, rows - 1),
    left = Math.min(c, d, cols - 1),
    bottom = Math.min(Math.max(a, z), rows - 1),
    right = Math.min(Math.max(c, d), cols - 1)
  const grid = spans(b)
  let growing = true
  while (growing) {
    growing = false
    for (let r = top; r <= bottom; r++)
      for (let col = left; col <= right; col++) {
        const m = grid[r][col]
        if (!m) continue
        const before = [top, left, bottom, right].join()
        top = Math.min(top, m.row)
        left = Math.min(left, m.column)
        bottom = Math.max(bottom, m.row + m.rowspan - 1)
        right = Math.max(right, m.column + m.colspan - 1)
        growing ||= before !== [top, left, bottom, right].join()
      }
  }
  return { row: top, column: left, rowspan: bottom - top + 1, colspan: right - left + 1 }
}
export function rangeKeys(m: Merge) {
  return Array.from({ length: m.rowspan }, (_, i) =>
    Array.from({ length: m.colspan }, (_, j) => cellKey(m.row + i, m.column + j)),
  ).flat()
}
export function reshape(b: Box, axis: 'row' | 'column', index: number, action: 'add' | 'remove' | 'before' | 'after') {
  const h = b.cells!.length,
    w = columnCount(b),
    row = axis === 'row',
    count = row ? h : w,
    limit = row ? 200 : 40
  if (action === 'add' && count >= limit || action === 'remove' && count <= 1) return
  const ids = Array.from({ length: count }, (_, i) => i)
  const covering = [...new Set(spans(b).flat().filter((v): v is Merge => !!v))]
  const axisSpan = row ? 'rowspan' : 'colspan'
  function band(at: number) {
    let first = at, end = at + 1
    let changed = true
    while (changed) {
      changed = false
      for (const m of covering) {
        const lo = m[axis], hi = lo + m[axisSpan]
        if (lo >= end || hi <= first || lo >= first && hi <= end) continue
        first = Math.min(first, lo)
        end = Math.max(end, hi)
        changed = true
      }
    }
    return [first, end] as const
  }
  if (action === 'before' || action === 'after') {
    const [first, end] = band(index),
      adjacent = action === 'before' ? first - 1 : end
    if (adjacent < 0 || adjacent >= count) return
    const [lo, hi] = band(adjacent)
    const [a, b, c] = action === 'before' ? [lo, first, end] : [first, lo, hi]
    ids.splice(a, c - a, ...ids.slice(b, c), ...ids.slice(a, b))
  } else if (action === 'add') ids.splice(index + 1, 0, -1)
  else ids.splice(index, 1)
  const rows = row ? ids : Array.from({ length: h }, (_, i) => i)
  const cols = row ? Array.from({ length: w }, (_, i) => i) : ids
  const merges: Merge[] = []
  const retained: { was: Merge; next: Merge }[] = []
  for (const m of covering) {
    const start = row ? m.row : m.column,
      length = row ? m.rowspan : m.colspan
    const members = ids.flatMap((i, j) => i >= start && i < start + length ? [j] : [])
    if (!members.length) continue
    const first = members[0], span = members.at(-1)! - first + 1
    const updated = row ? { ...m, row: first, rowspan: span } : { ...m, column: first, colspan: span }
    if (updated.rowspan * updated.colspan > 1) merges.push(updated)
    if (ids[first] !== start) retained.push({ was: m, next: updated })
  }
  const styles: Record<string, CellStyle> = {},
    text: Record<string, string> = {}
  const cells = rows.map((r, i) => cols.map((c, j) => {
    const from = cellKey(r, c), to = cellKey(i, j)
    if (b.styles?.[from]) styles[to] = b.styles[from]
    if (b.cellText?.[from] !== undefined) text[to] = b.cellText[from]
    return b.cells![r]?.[c] ?? ''
  }))
  for (const { was, next } of retained) {
    const source = cellKey(was.row, was.column), target = cellKey(next.row, next.column)
    cells[next.row][next.column] = b.cells![was.row]?.[was.column] ?? ''
    if (b.styles?.[source]) styles[target] = b.styles[source]
    else delete styles[target]
    if (b.cellText?.[source] !== undefined) text[target] = b.cellText[source]
    else delete text[target]
  }
  return { index: action === 'add' ? index + 1 : action === 'remove' ? Math.min(index, count - 2) : ids.indexOf(index), fields: {
    cells,
    cellText: text,
    styles,
    merges,
    [row ? 'rows' : 'columns']: Object.fromEntries(ids.flatMap((i, j) => {
      const style = (row ? b.rows : b.columns)?.[i]
      return style ? [[j, style]] : []
    })),
    [row ? 'heights' : 'widths']: ids.map((i) => {
      const sizes = row ? b.heights : b.widths
      return sizes?.[i] ?? (i === -1 ? sizes?.[index] : undefined) ?? 1
    }),
  } }
}
