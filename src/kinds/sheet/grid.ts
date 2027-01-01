import { z } from 'zod'
import { ConditionalFormats } from './conditional'
import { protectionSchema } from './excel-protection'
import { BadEdit, inOrder, newId, type Edit, type Item, type Items } from '../../work/model'

export type Point = { r: number; c: number }
export type Box = Point & { b: number; d: number }
export const MAXR = 1048576,
  MAXC = 16384
export function col(c: number): string {
  return c > 0 ? col(Math.floor((c - 1) / 26)) + String.fromCharCode(65 + ((c - 1) % 26)) : ''
}
export function num(s: string) {
  let n = 0
  for (let i = 0; i < s.length; i++) n = 26 * n + s.charCodeAt(i) - 64
  return n
}
export function point(s: string): Point {
  let i = 0
  while (s.charCodeAt(i) >= 65 && s.charCodeAt(i) <= 90) i++
  return { c: num(s.slice(0, i)), r: +s.slice(i) }
}
export const address = ({ r, c }: Point) => col(c) + r
export const box = (a: Point, b: Point = a): Box => ({
  r: Math.min(a.r, b.r),
  b: Math.max(a.r, b.r),
  c: Math.min(a.c, b.c),
  d: Math.max(a.c, b.c),
})
export function rect(s: string) {
  const [a, b = a] = s.split(':')
  return box(point(a), point(b))
}
export const ref = (a: Box) => address(a) + (a.r === a.b && a.c === a.d ? '' : ':' + col(a.d) + a.b)
export const contains = (a: Box, r: number, c: number) => r >= a.r && r <= a.b && c >= a.c && c <= a.d
export function* area(a: Box) {
  for (let r = a.r; r <= a.b; r++) for (let c = a.c; c <= a.d; c++) yield { r, c }
}
const letter = z
  .string()
  .regex(/^[A-Z]{1,3}$/)
  .refine((s) => num(s) <= MAXC)
const row = z.number().int().min(1).max(MAXR)
const addr = z
  .string()
  .regex(/^[A-Z]{1,3}[1-9]\d{0,6}$/)
  .refine((s) => point(s).c <= MAXC && point(s).r <= MAXR)
export const range = z
  .string()
  .refine((s) => s.split(':').length <= 2 && s.split(':').every((v) => addr.safeParse(v).success), 'Use an A1 reference or A1:B5 range.')
const id = z.string().regex(/^[\w-]{1,64}$/)
const color = z.string().regex(/^#[0-9a-f]{6}([0-9a-f]{2})?$/i)
const value = z.union([z.number(), z.string().max(32767), z.boolean()])
export function linkPlace(s: string) {
  const m = s.match(/^#?(?:'((?:[^']|'')+)'|([^!']+))!(\$?[A-Z]{1,3}\$?[1-9]\d{0,6})$/i)
  if (!m) return
  const sheet = m[1]?.replaceAll("''", "'") ?? m[2],
    address = m[3].replaceAll('$', '').toUpperCase()
  if (pageName.safeParse(sheet).success && addr.safeParse(address).success) return { sheet, address }
}
export function safeLink(raw: string) {
  const s = raw.trim()
  if (!s || s.length > 2048 || /[\u0000-\u001f\u007f]/.test(s)) return
  const place = linkPlace(s)
  if (place) return "'" + place.sheet.replaceAll("'", "''") + "'!" + place.address
  if (!/^(?:https?:\/\/|mailto:[^?#])/i.test(s)) return
  try {
    const url = new URL(s)
    if (['https:', 'http:', 'mailto:'].includes(url.protocol)) return s
  } catch {
    return
  }
}
export const noteSchema = z.strictObject({ text: z.string().min(1).max(32767), author: z.string().max(255).optional() })
const cell = z
  .strictObject({ v: value.optional(), f: z.string().startsWith('=').max(8192).optional(), s: id.optional(), note: noteSchema.optional(), link: z.string().refine((s) => safeLink(s) !== undefined).optional() })
  .refine((v) => v.f === undefined || v.v === undefined)
const entry = z.union([value, cell])
export const formats = ['general', 'number', 'integer', 'money', 'percent', 'date', 'text'] as const
export const styleSchema = z
  .strictObject({
    format: z.enum(formats),
    code: z.string().max(255),
    font: z.string().max(80),
    size: z.number().min(5).max(200),
    bold: z.boolean(),
    italic: z.boolean(),
    underline: z.boolean(),
    strike: z.boolean(),
    color,
    fill: color,
    borders: z.strictObject({ top: color, left: color, right: color, bottom: color }).partial(),
    align: z.enum(['left', 'center', 'right']),
    wrap: z.boolean(),
    locked: z.boolean(),
    hideFormula: z.boolean(),
  })
  .partial()
export const types = ['text', 'number', 'money', 'percent', 'date', 'checkbox', 'choice', 'link'] as const
export const groupings = ['clustered', 'stacked', 'percentStacked'] as const
export const legends = ['bottom', 'top', 'left', 'right', 'topRight', 'none'] as const
export const labelFields = ['showLegendKey', 'showVal', 'showCatName', 'showSerName', 'showPercent', 'showBubbleSize', 'showLeaderLines'] as const
export const charts = ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter', 'combined'] as const
const choices = z.array(z.strictObject({ label: z.string().max(255), color: color.optional() })).max(500)
const widths = z.record(letter, z.number().min(8).max(2000))
const frozen = z.number().int().min(0).max(10000)
const named = z
  .string()
  .regex(/^[a-zA-Z_][a-zA-Z_0-9.]{0,254}$/)
  .refine((v) => !addr.safeParse(v.toUpperCase()).success, 'Use a name that is not a cell address.')
export const pageName = z
  .string()
  .trim()
  .min(1)
  .max(31)
  .regex(/^[^\\/?*:[\]]+$/)
const printMargin = z.number().min(0).max(100)
const headerText = z.string().max(255)
export const printSchema = z.strictObject({
  orientation: z.enum(['default', 'portrait', 'landscape']),
  paperSize: z.number().int().min(1).max(65535),
  margins: z.strictObject({ left: printMargin, right: printMargin, top: printMargin, bottom: printMargin, header: printMargin, footer: printMargin }).partial(),
  fitToPage: z.boolean(),
  fitToWidth: z.number().int().min(0).max(32767),
  fitToHeight: z.number().int().min(0).max(32767),
  scale: z.number().int().min(10).max(400),
  repeatRows: z.string().regex(/^[1-9]\d{0,6}:[1-9]\d{0,6}$/).refine((s) => {
    const [first, last] = s.split(':').map(Number)
    return first <= last && last <= MAXR
  }),
  area: z.array(range).max(100),
  oddHeader: headerText,
  oddFooter: headerText,
  evenHeader: headerText,
  evenFooter: headerText,
  firstHeader: headerText,
  firstFooter: headerText,
  differentOddEven: z.boolean(),
  differentFirst: z.boolean(),
  scaleWithDoc: z.boolean(),
  alignWithMargins: z.boolean(),
  options: z.strictObject({
    horizontalCentered: z.boolean(), verticalCentered: z.boolean(),
    headings: z.boolean(), gridLines: z.boolean(), gridLinesSet: z.boolean(),
  }).partial(),
}).partial()
export const periods = ['today', 'yesterday', 'tomorrow', 'last7Days', 'thisWeek', 'lastWeek', 'nextWeek', 'thisMonth', 'lastMonth', 'nextMonth'] as const
export const thresholdKinds = ['min', 'max', 'num', 'percent', 'percentile', 'formula'] as const
const threshold = z.strictObject({ type: z.enum(thresholdKinds), value: value.optional() })
const scaleStop = threshold.extend({ color })
export const ruleOps = [
  'greaterThan', 'lessThan', 'equal', 'notEqual', 'greaterThanOrEqual', 'lessThanOrEqual', 'between', 'list', 'contains',
  'colorScale', 'dataBar', 'top', 'duplicates', 'unique', 'date',
] as const
export const schema = {
  sheet: z.strictObject({
    name: pageName,
    color: color.optional(),
    locale: z.enum(['en-US', 'id-ID']).optional(),
    frozenRows: frozen.optional(),
    frozenColumns: frozen.optional(),
    widths: widths.optional(),
    heights: z.record(z.string().regex(/^[1-9]\d{0,6}$/), z.number().min(8).max(600)).optional(),
    hiddenRows: z.array(row).optional(),
    hiddenColumns: z.array(letter).optional(),
    columns: z.record(letter, id).optional(),
    gridlines: z.boolean().optional(),
    print: printSchema.optional(),
    state: z.enum(['hidden', 'veryHidden']).optional(),
    protection: protectionSchema.optional(),
    // What charts without colors of their own are drawn in.
    palette: z.array(color).max(16).optional(),
    merges: z.array(range).optional(),
    filter: z.strictObject({ column: letter, text: z.string().max(255), range: range.optional() }).optional(),
    sort: z.strictObject({ column: letter, descending: z.boolean(), range: range.optional() }).optional(),
  }),
  style: styleSchema,
  block: z
    .strictObject({
      cells: z.record(addr, entry),
      start: addr.optional(),
      rows: z.array(z.array(entry.nullable()).max(32)).max(64).optional(),
    })
    .refine(({ cells, start, rows }) => {
      if (!!rows !== !!start) return false
      let key: number | undefined
      if (start) {
        const p = point(start)
        if ((p.c - 1) % 32 || (p.r - 1) % 64) return false
        key = tile(p)
      }
      for (const a in cells) {
        const k = tile(point(a))
        if (key !== undefined && key !== k) return false
        key = k
      }
      return true
    }, 'Keep a block inside one 64 row by 32 column tile. Use a range to span tiles.'),
  range: z.strictObject({ start: addr, rows: z.array(z.array(entry.nullable())) }),
  table: z.strictObject({
    name: named,
    range,
    header: z.boolean().optional(),
    types: z.record(letter, z.enum(types)).optional(),
    choices: z.record(letter, choices).optional(),
    total: z.boolean().optional(),
  }),
  chart: z.strictObject({
    kind: z.enum(charts),
    range,
    title: z.string().max(255),
    anchor: addr,
    width: z.number().min(180).max(2000).optional(),
    height: z.number().min(120).max(1600).optional(),
    colors: z.array(color).min(1).max(16).optional(),
    grouping: z.enum(groupings).optional(),
    axisTitles: z.strictObject({ category: z.string().max(255), value: z.string().max(255) }).partial().optional(),
    legend: z.enum(legends).optional(),
    labels: z.strictObject({
      ...Object.fromEntries(labelFields.map((k) => [k, z.boolean()])) as Record<(typeof labelFields)[number], z.ZodBoolean>,
      position: z.enum(['bestFit', 'b', 'ctr', 'inBase', 'inEnd', 'l', 'outEnd', 'r', 't']).optional(),
      separator: z.string().max(32).optional(),
    }).partial().optional(),
    columnSeries: z.number().int().min(1).max(256).optional(),
  }),
  rule: z.strictObject({
    kind: z.enum(['format', 'validation']),
    range,
    op: z.enum(ruleOps),
    stops: z.array(scaleStop).min(2).max(3).optional(),
    bar: z.strictObject({
      min: threshold, max: threshold, color, negativeColor: color.optional(),
      minLength: z.number().int().min(0).max(100).optional(),
      maxLength: z.number().int().min(0).max(100).optional(),
      showValue: z.boolean().optional(),
    }).optional(),
    rank: z.number().int().min(1).max(1000).optional(),
    bottom: z.boolean().optional(),
    percent: z.boolean().optional(),
    period: z.enum(periods).optional(),
    priority: z.number().int().min(1).max(2147483647).optional(),
    stop: z.boolean().optional(),
    value: value.optional(),
    end: value.optional(),
    choices: choices.optional(),
    s: id.optional(),
  }),
  name: z.strictObject({ name: named, range }),
}
export type Value = z.infer<typeof value>
export type Cell = z.infer<typeof cell>
export type Entry = z.infer<typeof entry>
export type Style = z.infer<typeof styleSchema>
export type Page = Item & z.infer<typeof schema.sheet>
export type Block = Item & z.infer<typeof schema.block>
export type Table = Item & z.infer<typeof schema.table>
export type Rule = Item & z.infer<typeof schema.rule>
export type Chart = Item & z.infer<typeof schema.chart>
export type Named = Item & z.infer<typeof schema.name>
export type Values = Map<string, Map<string, Value>>
export const unpack = (v?: Entry): Cell =>
  typeof v === 'object' ? { ...v } : typeof v === 'string' && v.startsWith('=') ? { f: v } : v === undefined ? {} : { v }
export function compact(a: Cell): Entry | null {
  if (a.s || a.link || a.note || (typeof a.v === 'string' && a.v.startsWith('='))) return a
  return a.f ?? a.v ?? null
}
export const pages = (items: Items) => [...items.values()].filter((i) => i.type === 'sheet').sort(inOrder) as Page[]
export const styleOf = (items: Items, id?: string): Style => {
  const item = id && items.get(id)
  if (!item || item.type !== 'style') return {}
  const { id: _, type, at, ...rest } = item
  return rest as Style
}
// Only populated tiles exist. The metadata lives as long as the immutable item.
export const tile = ({ r, c }: Point) => ((r - 1) >> 6) * 512 + ((c - 1) >> 5)
// Dense tiles keep their matrix for cheap JSON parsing. Later edits are
// independent path patches above that matrix, with {} masking a cleared cell.
export function pack(b: Block): Block {
  const keys = Object.keys(b.cells)
  if (keys.length < 128 || b.rows) return b
  const p = point(keys[0]),
    r = p.r - ((p.r - 1) % 64),
    c = p.c - ((p.c - 1) % 32)
  const rows: NonNullable<Block['rows']> = []
  for (const a of keys) {
    const q = point(a)
    while (rows.length <= q.r - r) rows.push([])
    const row = rows[q.r - r]
    while (row.length < q.c - c) row.push(null)
    row[q.c - c] = b.cells[a]
  }
  if (rows.reduce((n, v) => n + v.length, 0) > keys.length * 2) return b
  return { ...b, cells: {}, start: address({ r, c }), rows }
}
export function raw(b: Block, key: string, p?: Point): Entry | undefined {
  if (!b.rows || b.cells[key] !== undefined) return b.cells[key]
  const { r, c } = p ?? point(key)
  return b.rows[(r - 1) % 64]?.[(c - 1) % 32] ?? undefined
}
export function cellsOf(block: Block) {
  if (!block.rows) return block.cells
  const cells: Record<string, Entry> = {},
    p = point(block.start!)
  block.rows.forEach((row, y) =>
    row.forEach((v, x) => {
      if (v !== null) cells[col(p.c + x) + (p.r + y)] = v
    }),
  )
  return Object.assign(cells, block.cells)
}
const bounds = new WeakMap<Block, { key: number; b: number; d: number; formulas: string[] }>()
export function measure(block: Block) {
  let size = bounds.get(block)
  if (!size) {
    size = { key: -1, b: 0, d: 0, formulas: [] }
    if (block.rows) {
      const p = point(block.start!)
      size.key = tile(p)
      const labels = Array.from({ length: 32 }, (_, i) => col(p.c + i))
      for (let i = 0; i < block.rows.length; i++) {
        const row = block.rows[i]
        for (let j = 0; j < row.length; j++) {
          const v = row[j]
          if (v === null) continue
          size.b = Math.max(size.b, p.r + i)
          size.d = Math.max(size.d, p.c + j)
          if (typeof v === 'string' ? v.startsWith('=') : typeof v === 'object' && v.f) {
            const k = labels[j] + (p.r + i)
            if (!(k in block.cells)) size.formulas.push(k)
          }
        }
      }
    }
    for (const key in block.cells) {
      const p = point(key),
        v = block.cells[key]
      if (size.key === -1) size.key = tile(p)
      if (p.r > size.b) size.b = p.r
      if (p.c > size.d) size.d = p.c
      if (typeof v === 'string' ? v.startsWith('=') : typeof v === 'object' && v.f) size.formulas.push(key)
    }
    bounds.set(block, size)
  }
  return size
}
export const defaultWidth = 112,
  defaultHeight = 27
export function matches(rule: Rule, v?: Value) {
  const a = rule.value ?? ''
  if (v == null || v === '') return true
  switch (rule.op) {
    case 'list':
      return rule.choices?.some((o) => o.label === String(v))
    case 'contains':
      return String(v).includes(String(a))
    case 'equal':
      return String(v) === String(a)
    case 'notEqual':
      return String(v) !== String(a)
    case 'greaterThan':
      return v > a
    case 'lessThan':
      return v < a
    case 'greaterThanOrEqual':
      return v >= a
    case 'lessThanOrEqual':
      return v <= a
    case 'between':
      return v >= a && v <= (rule.end ?? a)
  }
}
export class Grid {
  items: Items
  page: Page
  blocks: Block[] = []
  tiles = new Map<number, Block[]>()
  tables: Table[] = []
  rules: Rule[] = []
  charts: Chart[] = []
  names: Named[] = []
  conditional = new ConditionalFormats(this)
  merges: Box[]
  values: Map<string, Value>
  b = 1
  d = 1
  constructor(items: Items, page: Page, values?: Values) {
    this.items = items
    this.page = page
    this.values = values?.get(page.id) ?? new Map()
    this.merges = (page.merges ?? []).map(rect)
    for (const i of items.values())
      if (i.in === page.id) {
        if (i.type === 'block') {
          const block = i as Block,
            { key, b, d } = measure(block)
          this.blocks.push(block)
          const list = this.tiles.get(key) ?? []
          list.push(block)
          this.tiles.set(key, list)
          this.b = Math.max(this.b, b)
          this.d = Math.max(this.d, d)
        } else if (i.type === 'table') this.tables.push(i as Table)
        else if (i.type === 'chart') this.charts.push(i as Chart)
        else if (i.type === 'rule') this.rules.push(i as Rule)
        else if (i.type === 'name') this.names.push(i as Named)
      }
    if (this.rules.some((rule) => rule.priority)) this.rules.sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity))
    for (const a of [...this.merges, ...this.tables.map((t) => rect(t.range))]) {
      this.b = Math.max(this.b, a.b)
      this.d = Math.max(this.d, a.d)
    }
  }
  get(r: number, c: number) {
    const a = col(c) + r
    for (const block of this.tiles.get(tile({ r, c })) ?? []) {
      const v = raw(block, a, { r, c })
      if (v !== undefined) return unpack(v)
    }
    return {} as Cell
  }
  locked(r: number, c: number) {
    const s = this.get(r, c).s ?? this.page.columns?.[col(c)]
    return styleOf(this.items, s).locked !== false
  }
  value(r: number, c: number): Value | undefined {
    const a = this.get(r, c)
    return a.v ?? this.values.get(col(c) + r)
  }
  meta(r: number, c: number) {
    const k = col(c),
      table = this.tables.find((t) => contains(rect(t.range), r, c)),
      a = table && rect(table.range),
      header = !!(a && table?.header !== false && r === a.r)
    const type = header ? undefined : table?.types?.[k]
    const rules = this.rules.filter((t) => contains(rect(t.range), r, c))
    const choices =
      (type === 'choice' ? table?.choices?.[k] : undefined) ?? rules.find((t) => t.op === 'list' && t.kind === 'validation')?.choices
    return { type, header, choices, rules, total: !!(table?.total && r === a?.b) }
  }
  style(r: number, c: number, conditional = true, cell = this.get(r, c), meta = this.meta(r, c)): Style {
    const { type, header, rules, choices, total } = meta
    const base: Style = header
      ? { bold: true, fill: '#24554b', color: '#ffffff' }
      : total
        ? { bold: true, borders: { top: '#54786e' } }
        : {}
    if (!type && cell.f && /^=(?:DATE|TODAY|EOMONTH|EDATE|WORKDAY)\(/i.test(cell.f)) base.format = 'date'
    if (type === 'date' || type === 'money' || type === 'percent' || type === 'number') base.format = type
    if (type === 'link') {
      base.color = '#155da0'
      base.underline = true
    }
    const v = cell.v ?? this.values.get(col(c) + r),
      fill = choices?.find((o) => o.label === v)?.color
    if (fill) base.fill = fill
    const column = this.page.columns?.[col(c)]
    if (!column && !cell.s && (!conditional || !rules.length)) return base
    return Object.assign(
      base,
      styleOf(this.items, column),
      styleOf(this.items, cell.s),
      ...(conditional && rules.length ? this.conditional.cell(r, c, v, rules).styles : []),
    )
  }
  width(c: number) {
    const k = col(c)
    return this.page.hiddenColumns?.includes(k) ? 0 : (this.page.widths?.[k] ?? defaultWidth)
  }
  height(r: number) {
    return this.page.hiddenRows?.includes(r) ? 0 : (this.page.heights?.[r] ?? defaultHeight)
  }
  text(r: number, c: number) {
    return display(this.value(r, c), this.style(r, c), this.page.locale)
  }
}
// One patch per existing tile preserves concurrent edits to other cells.
export class Changes {
  grid: Grid
  parts = new Map<string, { block: Block; set: Record<string, Entry | null> }>()
  fresh = new Map<number, Block>()
  constructor(grid: Grid) {
    this.grid = grid
  }
  put(p: Point, v: Entry | null) {
    if (p.r < 1 || p.c < 1 || p.r > MAXR || p.c > MAXC) throw new BadEdit('Outside the sheet.')
    const a = address(p),
      key = tile(p),
      list = this.grid.tiles.get(key)
    const block = list?.find((t) => raw(t, a, p) !== undefined) ?? list?.[0]
    if (block) {
      let part = this.parts.get(block.id)
      if (!part) this.parts.set(block.id, (part = { block, set: {} }))
      part.set['cells/' + a] = v === null && block.rows ? {} : v
    } else {
      let fresh = this.fresh.get(key)
      if (!fresh && v != null) this.fresh.set(key, (fresh = { id: newId(), type: 'block', in: this.grid.page.id, at: 'a0', cells: {} }))
      if (fresh) {
        if (v === null) delete fresh.cells[a]
        else fresh.cells[a] = v
      }
    }
  }
  edits(): Edit[] {
    const out: Edit[] = []
    for (const { block, set } of this.parts.values()) {
      if (Object.keys(set).length < 32) out.push({ id: block.id, set })
      else {
        const cells = { ...block.cells }
        for (const [key, v] of Object.entries(set)) {
          if (v === null) delete cells[key.slice(6)]
          else cells[key.slice(6)] = v
        }
        out.push({ id: block.id, set: { cells } })
      }
    }
    for (const data of this.fresh.values()) if (Object.keys(data.cells).length) out.push({ id: data.id, data: pack(data) })
    return out
  }
}
const numbers = new Map<string, Intl.NumberFormat>(),
  dates = new Map<string, Intl.DateTimeFormat>()
export function display(v: Value | undefined, s: Style = {}, locale = 'en-US') {
  if (v === undefined) return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v !== 'number' || s.format === 'text') return String(v)
  if (s.format === 'date') {
    const date = new Date(Math.round((v - 25569) * 86400000))
    if (!Number.isFinite(date.getTime())) return '#####'
    if (!dates.has(locale))
      dates.set(locale, new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }))
    return dates.get(locale)!.format(date)
  }
  if ((!s.format || s.format === 'general') && !s.code && (locale === 'en-US' || locale === 'id-ID') &&
    Number.isInteger(v) && Math.abs(v) < 1e15 && !Object.is(v, -0)) return String(v)
  const k = locale + s.format + s.code
  if (!numbers.has(k)) {
    const digits = s.code?.match(/\.([0#]+)/)?.[1].length
    const opts: Intl.NumberFormatOptions =
      s.format === 'money'
        ? {
            style: 'currency',
            currencyDisplay: 'narrowSymbol',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
            currency: s.code?.includes('Rp') ? 'IDR' : s.code?.includes('$') ? 'USD' : locale === 'id-ID' ? 'IDR' : 'USD',
          }
        : s.format === 'percent'
          ? { style: 'percent', maximumFractionDigits: 2 }
          : s.format === 'integer'
            ? { maximumFractionDigits: 0 }
            : s.format === 'number'
              ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
              : { useGrouping: false, maximumSignificantDigits: 15 }
    if (digits && digits <= 20) {
      opts.minimumFractionDigits = digits
      opts.maximumFractionDigits = digits
    }
    numbers.set(k, new Intl.NumberFormat(locale, opts))
  }
  return numbers.get(k)!.format(v)
}
export function parseInput(raw: string, locale = 'en-US', formula = true): { cell: Cell; format?: Style['format'] } {
  if (!raw) return { cell: {} }
  if (formula && raw.startsWith('=')) return { cell: { f: raw } }
  if (formula && raw.startsWith("'")) return { cell: { v: raw.slice(1) } }
  const s = raw.trim(),
    id = locale === 'id-ID'
  if (/^(true|false)$/i.test(s)) return { cell: { v: /true/i.test(s) } }
  const parts = s.match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/)
  if (parts) {
    const [a, b, c] = parts.slice(1).map(Number),
      [y, m, d] = a > 999 ? [a, b, c] : [c, id ? b : a, id ? a : b]
    const t = new Date(Date.UTC(y, m - 1, d))
    if (y >= 1900 && y <= 9999 && t.getUTCDate() === d && t.getUTCMonth() === m - 1)
      return { cell: { v: t.getTime() / 86400000 + 25569 }, format: 'date' }
  }
  const cash = /^(?:Rp|\$)\s*/i,
    percent = s.endsWith('%')
  let n = s.replace(cash, '').replace(/%$/, '')
  if (id) n = n.replaceAll('.', '~').replaceAll(',', '.').replaceAll('~', ',')
  if (/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(n) && /\d/.test(n) && !/^0\d/.test(n)) {
    const v = Number(n.replaceAll(',', '')) / (percent ? 100 : 1)
    if (Number.isFinite(v) && n.replace(/\D/g, '').length <= 15)
      return { cell: { v }, format: percent ? 'percent' : cash.test(s) ? 'money' : undefined }
  }
  return { cell: { v: raw } }
}
