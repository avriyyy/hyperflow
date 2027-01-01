import { adopt } from './adopt'
import { piece } from './piece'
import type { Kind, Look } from '../../work/kind'
import { BadEdit, newId, run, type Edit, type Items, type Problem } from '../../work/model'
import { leftover } from '../../work/leftover'
import { guide } from './guide'
import { marks } from '../../work/brand'
import { calculated } from './calc'
import { draw } from './draw'
import {
  cellsOf,
  raw,
  Changes,
  col,
  compact,
  display,
  Grid,
  measure,
  matches,
  pages,
  point,
  rect,
  schema,
  styleSchema,
  unpack,
  type Block,
  type Page,
  type Style,
} from './grid'
import { pattern, renamed } from './operations'

export function settle(items: Items, changed: Set<string>, was: Items = items) {
  const edits: Edit[] = [],
    pending = new Map<string, Changes>()
  const titles = new Set<string>()
  for (const p of pages(items)) {
    if (typeof p.name !== 'string') continue
    const name = p.name.toLowerCase()
    if (titles.has(name)) throw new BadEdit('Sheet names must be unique.')
    titles.add(name)
  }
  for (const id of changed) {
    const item = items.get(id)
    if (item?.type !== 'range') continue
    const { at, in: parent, type, id: _, ...data } = item
    const parsed = schema.range.safeParse(data),
      page = parent && items.get(parent)
    if (!parsed.success || !page || page.type !== 'sheet')
      throw new BadEdit('A range needs a sheet, a valid start address and rows of values or cells.')
    const start = point(parsed.data.start)
    let patch = pending.get(page.id)
    if (!patch) pending.set(page.id, (patch = new Changes(new Grid(items, page as Page))))
    parsed.data.rows.forEach((row, y) => row.forEach((v, x) => patch.put({ r: start.r + y, c: start.c + x }, v)))
    edits.push({ id, drop: true })
  }
  for (const patch of pending.values()) edits.push(...patch.edits())
  // Formulas follow a sheet that got another name.
  const names = [...changed].flatMap((id) => {
    const before = was.get(id)?.name,
      page = items.get(id)
    return page?.type === 'sheet' && typeof before === 'string' && before !== page.name ? [{ page: page as Page, before }] : []
  })
  if (!names.length) return edits
  const next: Items = new Map(items)
  for (const [id, v] of run(items, edits).now) v ? next.set(id, v) : next.delete(id)
  return [...edits, ...renamed(next, names)]
}
function contrast(a: string, b: string) {
  const lum = (v: string) =>
    [1, 3, 5].reduce((s, i, k) => {
      const c = parseInt(v.slice(i, i + 2), 16) / 255
      return s + [0.2126, 0.7152, 0.0722][k] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    }, 0.05)
  const ratio = lum(a) / lum(b)
  return Math.max(ratio, 1 / ratio)
}
export const broken = /^#(REF!|DIV\/0!|NAME\?|VALUE!|CIRC!|NUM!|N\/A|ERROR!|SPILL!|CALC!|NIMPL!)/
export function check(items: Items, changed?: Set<string>, ready = false) {
  const out: Problem[] = [],
    names = new Set<string>()
  const warn = (id: string, text: string, repair?: Edit[]) => out.push({ id, level: 'warning', text, ...(repair && { repair }) })
  if (!pages(items).length) return [{ level: 'error' as const, text: 'Add a sheet.' }]
  const values = calculated(items)
  for (const p of pages(items)) {
    const g = new Grid(items, p, values)
    for (const i of [p, ...g.names, ...g.tables]) {
      const key = (i.type === 'sheet' ? 'tab' : 'name') + i.name.toLowerCase()
      if (names.has(key)) warn(i.id, 'Duplicate name ' + i.name + '.')
      names.add(key)
    }
    for (const [key, v] of g.values)
      if (typeof v === 'string' && broken.test(v) && out.length < 200)
        out.push({
          id: p.id,
          cell: key,
          level: 'error',
          text: p.name + '!' + key + ' returns ' + v + (v === '#CIRC!' ? ' (circular reference).' : '.'),
        })
    for (const table of g.tables) {
      const a = rect(table.range)
      if (g.merges.some((b) => b.c <= a.d && b.d >= a.c && b.r <= a.b && b.b >= a.r))
        warn(table.id, 'Unmerge cells inside ' + table.name + '.')
      if (table.header !== false)
        for (let c = a.c; c <= a.d; c++)
          if (!g.text(a.r, c)) {
            warn(table.id, table.name + ' needs a header in ' + col(c) + a.r + '.')
            break
          }
    }
    for (const rule of g.rules)
      if (rule.kind === 'format' && rule.op !== 'colorScale' && rule.op !== 'dataBar' && (!rule.s || items.get(rule.s)?.type !== 'style'))
        warn(rule.id, 'Choose a style for the conditional format.')
    for (const chart of g.charts)
      if (!chart.title.trim() || rect(chart.range).c === rect(chart.range).d)
        warn(chart.id, 'Use a chart title, categories and at least one series.')
    const all =
      !changed ||
      changed.has(p.id) ||
      [...g.rules, ...g.tables].some((t) => changed.has(t.id)) ||
      [...changed].some((id) => items.get(id)?.type === 'style')
    for (const block of g.blocks) {
      if (!all && !changed?.has(block.id)) continue
      for (const k in cellsOf(block)) {
        if (out.length >= 200) return out
        const beforeWarnings = out.length
        const cell = unpack(raw(block, k)),
          { r, c } = point(k),
          v = cell.v ?? g.values.get(k),
          msg = p.name + '!' + k + ' '
        if (v !== undefined && v !== '' && (g.rules.length || g.tables.length)) {
          const meta = g.meta(r, c)
          if (
            meta.rules.some((t) => t.kind === 'validation' && !matches(t, v)) ||
            (meta.choices && !meta.choices.some((o) => o.label === String(v)))
          )
            warn(block.id, msg + 'does not meet its validation rule.')
          if (meta.type && ['number', 'percent', 'money', 'date'].includes(meta.type) && typeof v !== 'number')
            warn(block.id, msg + 'needs a ' + meta.type + ' value.')
        }
        const style = cell.s ?? p.columns?.[col(c)]
        if (style && items.get(style)?.type !== 'style') warn(block.id, msg + 'refers to missing style ' + style + '.')
        const s = g.style(r, c),
          width = g.width(c),
          shown = display(v, s, p.locale)
        if (
          !ready && typeof v === 'string' &&
          !cell.f &&
          s.format !== 'text' &&
          g.meta(r, c).type !== 'text' &&
          /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) &&
          v.length < 16
        )
          warn(block.id, msg + 'stores a number as text.', [{ id: block.id, set: { ['cells/' + k]: compact({ ...cell, v: +v }) } }])
        if (width && (!ready || typeof v === 'number') && shown.length * (s.size ?? 13) * 0.55 + 10 > width && !s.wrap && !g.merges.some((a) => a.r === r && a.c === c))
          warn(block.id, msg + (typeof v === 'number' ? 'will show #####.' : 'may be clipped.'), [
            { id: p.id, set: { ['widths/' + col(c)]: Math.min(2000, Math.ceil(shown.length * (s.size ?? 13) * 0.7 + 18)) } },
          ])
        if ((s.fill || s.color) && contrast(s.fill ?? '#ffffff', s.color ?? '#202931') < (!ready && (s.size ?? 13) >= 24 ? 3 : 4.5))
          warn(block.id, msg + 'has low contrast.')
        if (ready) {
          const text = typeof v === 'string' ? v : ''
          const left = leftover(text)
          if (left) warn(block.id, msg + left)
          if (!cell.f && broken.test(text)) warn(block.id, msg + 'holds the error ' + text + '.')
          for (let i = beforeWarnings; i < out.length; i++) out[i].cell = k
        }
        if (!ready && r > 1 && r < g.b && (cell.f || typeof cell.v === 'number')) {
          const up = g.get(r - 1, c).f,
            down = g.get(r + 1, c).f
          if (up && down) {
            const before = pattern(up, { r: r - 1, c })
            if (before === pattern(down, { r: r + 1, c }) && (!cell.f || before !== pattern(cell.f, { r, c })))
              warn(block.id, msg + (cell.f ? 'differs from the formulas above and below.' : 'is typed inside a formula column.'))
          }
        }
      }
    }
  }
  return out
}
export function outline(items: Items, part?: string) {
  const values = calculated(items),
    lines: string[] = []
  for (const p of pages(items)) {
    if (part && part !== p.id && items.get(part)?.in !== p.id) continue
    const g = new Grid(items, p, values),
      patterns = new Map<string, { example: string; n: number }>()
    lines.push(p.id + ' ' + p.name + ' · ' + g.b + ' rows × ' + g.d + ' columns')
    for (const i of [...g.tables, ...g.names, ...g.charts, ...g.rules])
      lines.push([i.id, i.type, i.name ?? i.title, i.range, JSON.stringify(i.types ?? '')].join(' '))
    const cells = (r: number) => Array.from({ length: Math.min(24, g.d) }, (_, i) => g.text(r, i + 1).slice(0, 60)).join(' | ')
    lines.push(
      'Headers ' + cells(1),
      'Types ' +
        Array.from(
          { length: Math.min(24, g.d) },
          (_, i) => g.meta(2, i + 1).type ?? g.style(2, i + 1).format ?? (g.value(2, i + 1) == null ? 'empty' : typeof g.value(2, i + 1)),
        ).join(' | '),
    )
    for (const r of new Set([2, 3, 4, g.b])) if (r > 1 && r <= g.b) lines.push(r + ' ' + cells(r))
    for (const block of g.blocks)
      for (const k of measure(block).formulas) {
        const f = unpack(raw(block, k)).f!,
          key = pattern(f, point(k)),
          found = patterns.get(key)
        if (found) found.n++
        else if (patterns.size < 24) patterns.set(key, { example: k + ' ' + f.slice(0, 120) + ' → ' + g.values.get(k), n: 1 })
      }
    for (const v of patterns.values()) lines.push(v.example + ' ×' + v.n)
    lines.push(
      'Blocks ' +
        g.blocks
          .slice(0, 32)
          .map((i) => i.id + ' ' + (i.start ?? Object.keys(i.cells)[0] ?? ''))
          .join(', '),
    )
  }
  return lines
    .concat(
      check(items)
        .slice(0, 15)
        .map((i) => i.text),
    )
    .join('\n')
}
const totalRow = (g: Grid) =>
  g.tables
    .find((t) => t.total)
    ?.range.split(':')
    .map(point)
    .at(-1)?.r ??
  (Array.from({ length: Math.min(g.d, 128) }, (_, i) => g.get(g.b, i + 1).f).some((f) => /^=SUM\(/i.test(f ?? '')) ? g.b : 0)
export function look(items: Items): Look {
  const findings: Look['findings'] = []
  const p = pages(items)[0]
  if (p) {
    const g = new Grid(items, p),
      total = totalRow(g)
    for (const [key, title, value] of [
      ['widths', 'Column widths', p.widths],
      ['frozenRows', 'Frozen rows', p.frozenRows],
      ['color', 'Sheet color', p.color],
      ['header', 'Header style', g.style(1, 1)],
      ['total', 'Total row', total ? g.style(total, 1) : undefined],
      ['columns', 'Column formats', Array.from({ length: Math.min(g.d, 128) }, (_, i) => g.style(2, i + 1))],
    ] as const)
      if (
        (value && typeof value !== 'object') ||
        (value && Object.values(value).some((v) => typeof v !== 'object' || Object.keys(v).length))
      )
        findings.push({ key, title, value, detail: p.name })
  }
  return { kind: 'sheet', findings }
}
const borrow: NonNullable<Kind['borrow']> = (items, look) => {
  const p = pages(items)[0]
  if (!p || look.kind !== 'sheet') return []
  const g = new Grid(items, p)
  return look.findings.flatMap(({ key, title, value, detail }) => {
    const edits: Edit[] = []
    if (['widths', 'frozenRows', 'color'].includes(key) && schema.sheet.safeParse({ name: p.name, [key]: value }).success)
      edits.push({ id: p.id, set: { [key]: value } })
    if (['header', 'columns', 'total'].includes(key)) {
      const changes = new Changes(g),
        row = key === 'total' ? totalRow(g) : 1
      if (!row) return []
      const styles = new Map<string, string>()
      for (let c = 1; c <= Math.min(128, g.d); c++) {
        const v = key === 'columns' && Array.isArray(value) ? value[c - 1] : value,
          found = styleSchema.safeParse(v)
        if (!found.success || !Object.keys(found.data).length) continue
        const style: Style = key === 'columns' ? found.data : { ...g.style(row, c), ...found.data },
          str = JSON.stringify(style)
        let id = styles.get(str)
        if (!id) {
          styles.set(str, (id = newId()))
          edits.push({ id, data: { type: 'style', at: 'a0', ...style } })
        }
        if (key === 'columns') edits.push({ id: p.id, set: { ['columns/' + col(c)]: id } })
        else changes.put({ r: row, c }, { ...g.get(row, c), s: id })
      }
      edits.push(...changes.edits())
    }
    return edits.length ? [{ title, why: 'Match ' + detail, on: p.id, edits }] : []
  })
}
export const sheet: Kind = {
  kind: 'sheet',
  title: 'Sheet',
  part: 'sheet',
  schema,
  holds: { '': ['sheet', 'style'], sheet: ['block', 'range', 'chart', 'table', 'rule', 'name'] },
  blank: () => [{ id: newId(), type: 'sheet', at: 'a0', name: 'Sheet 1' }],
  guide,
  settle,
  check,
  outline,
  draw,
  piece,
  adopt,
  dress(items, brand) {
    const palette = marks(brand)
    return palette.length ? pages(items).filter((p) => JSON.stringify(p.palette) !== JSON.stringify(palette)).map((p) => ({ id: p.id, set: { palette } })) : []
  },
  parts(items) {
    return pages(items).filter((p) => !p.state).flatMap((p) => {
      const g = new Grid(items, p)
      return [
        ...g.charts.map((c) => ({ id: c.id, name: c.title || 'Chart', hint: 'Chart on ' + p.name })),
        ...g.tables.map((t) => ({ id: p.id + '!' + t.range, name: t.name, hint: 'Table on ' + p.name })),
        ...(g.blocks.length ? [{ id: p.id + '!*', name: String(p.name), hint: 'All cells' }] : []),
      ]
    })
  },
  look,
  borrow,
  words: (i) =>
    i.type === 'block'
      ? Object.values(cellsOf(i as Block))
          .map((v) => {
            const a = unpack(v)
            return a.f ?? a.v ?? ''
          })
          .join(' ')
      : String(i.name ?? i.title ?? ''),
  // A row has to have all of the words. Its place is the cell with the first one.
  find(i, words) {
    if (i.type !== 'block') return
    const rows = new Map<string, [string, string][]>()
    for (const [cell, v] of Object.entries(cellsOf(i as Block))) {
      const a = unpack(v),
        text = String(a.f ?? a.v ?? '')
      if (!text) continue
      const row = cell.replace(/\D+/, ''),
        list = rows.get(row)
      if (list) list.push([cell, text])
      else rows.set(row, [[cell, text]])
    }
    return [...rows.values()].flatMap((list) => {
      const text = list.map((c) => c[1]).join(' · '),
        low = text.toLowerCase()
      if (!words.every((w) => low.includes(w))) return []
      return [{ text, cell: (list.find((c) => c[1].toLowerCase().includes(words[0])) ?? list[0])[0] }]
    })
  },
}
