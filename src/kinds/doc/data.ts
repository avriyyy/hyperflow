import { z } from 'zod'
import { run, source, type Run } from '../../work/kind'
import { citation, citationStyles, references, sourceFields, type Source } from './sources'
import { single } from './metrics'
import { inOrder, itemId, type Item, type Items } from '../../work/model'

export const mm = 96 / 25.4,
  pt = 96 / 72
export const papers = { A4: [210, 297], Letter: [215.9, 279.4], Legal: [215.9, 355.6], F4: [215, 330] }
const size = z.number().min(1).max(1200),
  distance = z.number().min(0).max(1200),
  short = z.string().max(500),
  name = z
    .string()
    .min(1)
    .max(48)
    .regex(/^[\p{L}\d _.-]+$/u)
    .refine((n) => !['__proto__', 'constructor', 'prototype'].includes(n))
const color = z.string().regex(/^#[\da-f]{6}([\da-f]{2})?$/i),
  align = z.enum(['left', 'center', 'right', 'justify'])
const part = z.number().min(-20).max(0.99)
const band = z.strictObject({ left: short, center: short, right: short, distance, font: z.string().max(80), size, color }).partial()
// Where a tab character jumps to, in mm from the left edge of the text column.
const stop = z.strictObject({ at: distance, align: z.enum(['left', 'center', 'right']).optional(), dots: z.boolean().optional() })
export type Stop = z.infer<typeof stop>
const style = z
  .strictObject({
    font: z.string().max(80),
    size,
    weight: z.number().min(100).max(1000),
    italic: z.boolean(),
    color,
    before: distance,
    after: distance,
    line: z.number().min(0.5).max(12),
    lineHeight: z.strictObject({ rule: z.enum(['exact', 'atLeast']), points: distance }).nullable(),
    align,
    left: distance,
    right: distance,
    first: z.number().min(-1200).max(1200),
    numbering: z.enum(['none', 'decimal', 'chapter', 'roman', 'alpha', 'number']),
    // How the number or bullet is written: "{1}.", "{a})", "({i})", "BAB {I}", "{1}.{1}", "-". Empty for the usual one.
    marker: z.string().max(40),
    suffix: z.enum(['auto', 'tab', 'space', 'nothing']),
    tabs: z.array(stop).max(20),
    keep: z.boolean(),
    widow: z.boolean(),
    contextual: z.boolean(),
    pageBreak: z.boolean(),
  })
  .partial()
export const captionNumbering = ['none', 'document', 'chapter'] as const
const captionFields = { caption: short.optional(), captionNumber: z.enum(captionNumbering).optional() }
export const crossReference = z.strictObject({
  id: z.string().regex(itemId, 'Use the ID of the heading or caption.'),
  format: z.enum(['label', 'title', 'page']).optional(),
})
export type CrossReference = z.infer<typeof crossReference>
export const latex = z.string().trim().min(1, 'Enter a LaTeX expression.').max(5000, 'Use up to 5,000 characters of LaTeX.')
const docRun = run.extend({
  color: color.optional(), mark: color.optional(), citation: citation.optional(), equation: latex.optional(), reference: crossReference.optional(),
  // The name of a part that differs each time. While it is empty it stands in the text as {{Name}}.
  field: z.string().min(1).max(80).regex(/^[^{}\n\t]+$/).optional(),
}).refine((r) => {
  const inline = Number(!!r.citation) + Number(!!r.equation) + Number(!!r.reference)
  return !inline || (inline === 1 && r.text === '\uFFFC')
},
  { message: 'Use one citation, equation, or cross-reference in this inline position.', path: ['text'] },
)
export type DocRun = z.infer<typeof docRun>
const runs = z.array(docRun).max(10000)
const cellLook = z.strictObject({ align: align.optional(), fill: color.optional() })
const cell = cellLook.extend({
  runs,
  span: z.number().int().min(1).max(80).optional(),
  rows: z.number().int().min(1).max(1000).optional(),
})
const tableLook = z.strictObject({
  header: z.boolean().optional(),
  border: color.optional(),
  stroke: distance.optional(),
  fill: color.optional(),
  headFill: color.optional(),
  cellMargins: z.strictObject({ top: distance, right: distance, bottom: distance, left: distance }).optional(),
})
const columnLook = cellLook.extend({ font: style.pick({ font: true, size: true, color: true, italic: true, weight: true }).optional() })
// These defaults contain formatting only. No sample cells or example prose.
const preset = z.strictObject({
  lists: z.record(z.string().regex(/^(bullet|number|check)[0-8]$/), style),
  captions: z.strictObject({ table: captionFields.captionNumber, image: captionFields.captionNumber, equation: captionFields.captionNumber }),
  uppercase: z.array(z.number().int().min(1).max(4)).max(4),
  table: tableLook.extend({
    widths: z.array(size).max(80),
    head: z.array(columnLook).max(80),
    cells: z.array(columnLook).max(80),
  }).optional(),
})
export const pageSetup = z
    .strictObject({
      paper: z.enum(['A4', 'Letter', 'Legal', 'F4', 'custom']),
      width: size,
      height: size,
      landscape: z.boolean(),
      top: distance,
      bottom: distance,
      left: distance,
      right: distance,
      columns: z.number().int().min(1).max(8),
      gap: distance,
      tab: z.number().min(1).max(200),
      header: band,
      footer: band,
      differentFirst: z.boolean(),
      firstHeader: band,
      firstFooter: band,
      numbers: z.enum(['decimal', 'upperRoman', 'lowerRoman', 'upperLetter', 'lowerLetter']),
      start: z.number().int().min(0).max(9999),
      showNumbers: z.boolean(),
    })
    .partial()
export const schema = {
  page: pageSetup.extend({ language: z.string().max(35).optional(), citationStyle: z.enum(citationStyles).optional() }),
  source: sourceFields,
  bibliography: z.strictObject({}),
  equation: z.strictObject({ latex, numbered: z.boolean().optional(), ...captionFields }),
  styles: z.strictObject({ names: z.record(name, style).optional(), preset: preset.optional() }),
  text: z.strictObject({
    style: name.optional(),
    runs,
    format: style.optional(),
    list: z.enum(['bullet', 'number', 'check']).optional(),
    level: z.number().int().min(0).max(8).optional(),
    start: z.number().int().min(0).max(9999).optional(),
    checked: z.boolean().optional(),
  }),
  table: tableLook.extend({
    program: z.literal(true).optional(),
    ...captionFields,
    widths: z.array(size).min(1).max(80),
    rows: z.array(z.array(cell).max(80)).min(1).max(1000),
  }),
  image: z.strictObject({
    picture: z.string().regex(/^[\w.-]{1,150}$/),
    width: size,
    height: size.optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
    wrap: z.enum(['left', 'right']).optional(),
    fixed: z
      .strictObject({
        x: z.number(),
        y: z.number(),
        // From the top of the page, or of the paragraph that follows, so it moves along with the words.
        from: z.enum(['page', 'paragraph']).optional(),
        page: z.number().int().min(1).max(60000).optional(),
        repeat: z.boolean().optional(),
        follow: z.boolean().optional(),
        flow: z.boolean().optional(),
      })
      .optional(),
    // Parts of the picture that are cut off. Below zero leaves an empty edge.
    crop: z.strictObject({ left: part, right: part, top: part, bottom: part }).partial().optional(),
    ...captionFields,
    alt: short.optional(),
    source: source.optional(),
  }),
  break: z.strictObject({
    kind: z.enum(['page', 'section']).optional(),
    columns: z.number().int().min(1).max(8).optional(),
    setup: pageSetup.optional(),
  }).refine((b) => !b.setup || b.kind === 'section', { path: ['setup'], message: 'Set kind to section to give this break its own page setup.' }),
  line: z.strictObject({ color: color.optional(), stroke: size.optional() }),
  toc: z.strictObject({ depth: z.number().int().min(1).max(4).optional(), list: z.enum(['contents', 'figures', 'tables']).optional(), dots: z.boolean().optional() }),
  signature: z.strictObject({
    signers: z
      .array(z.strictObject({ name: short, place: short, date: short, role: short }).partial())
      .min(1)
      .max(6),
    space: distance.optional(),
  }),
  footnote: z.strictObject({ on: z.string().max(64).optional(), runs }),
}
type Data<K extends keyof typeof schema> = Item & { type: K } & z.infer<(typeof schema)[K]>
export type Page = Data<'page'>
export type Styles = Data<'styles'>
export type Style = z.infer<typeof style>
export type TextBlock = Data<'text'>
export type Table = Data<'table'>
export type Block = { [K in Exclude<keyof typeof schema, 'page' | 'styles' | 'source'>]: Data<K> }[Exclude<
  keyof typeof schema,
  'page' | 'styles' | 'source'
>]
export const blank = (): Item[] => [
  { type: 'page', id: 'page', at: 'a0' },
  { type: 'styles', id: 'styles', at: 'a1' },
  { type: 'text', id: 'start', at: 'a2', runs: [] },
]
// Only replace the three untouched defaults. An empty page can still have a template.
export function unformatted(items: Items) {
  if (items.size !== 3) return false
  const { blocks, styles, page } = split(items)
  const start = blocks[0]
  return start?.type === 'text' && start.id === 'start' && !words(start).trim() && !start.style && !start.format && !start.list &&
    !start.runs.some(r => Object.keys(r).some(k => k !== 'text')) &&
    page.id === 'page' && styles.id === 'styles' && !styles.preset && !Object.keys(styles.names ?? {}).length &&
    Object.keys(page).every(key => ['type', 'id', 'at'].includes(key))
}
export const defaults = {
  paper: 'A4',
  width: 210,
  height: 297,
  landscape: false,
  top: 25.4,
  bottom: 25.4,
  left: 25.4,
  right: 25.4,
  columns: 1,
  gap: 10,
  tab: 12.7,
  differentFirst: false,
  showNumbers: true,
  numbers: 'decimal',
  start: 1,
  language: 'en-US',
} as const
export function settings(p: Page) {
  const v = { ...defaults, ...p },
    [x, y] = v.paper === 'custom' ? [v.width, v.height] : papers[v.paper]
  const w = (v.landscape ? y : x) * mm,
    h = (v.landscape ? x : y) * mm
  return { ...v, w, h, inner: w - (v.left + v.right) * mm }
}
export function sectionPage(page: Page, section?: Extract<Block, { type: 'break' }>): Page {
  if (!section) return page
  const { start: _, ...base } = page
  return { ...base, ...(section.columns !== undefined ? { columns: section.columns } : {}), ...section.setup, id: section.id }
}
export const base = {
  font: 'Arial',
  size: 11,
  weight: 400,
  color: '#202124',
  before: 0,
  after: 6,
  line: 1.15,
  lineHeight: null as NonNullable<Style['lineHeight']> | null,
  align: 'left',
  left: 0,
  right: 0,
  first: 0,
  keep: false,
  widow: true,
  contextual: false,
  pageBreak: false,
  italic: false,
  numbering: 'none',
  marker: '',
  suffix: 'auto' as const,
  tabs: [],
} satisfies Required<Style>
export type Face = Required<Style>
const heading = (size: number): Style => ({ size, weight: 700, before: 12, after: 6, line: 1, keep: true })
// The height of a line of this type, in points.
export function lineOf(f: Face, size = f.size, font = f.font) {
  const natural = Math.round(size * single(font) * 20)
  if (!f.lineHeight) return Math.floor(natural * f.line + 1e-6) / 20
  const { points, rule } = f.lineHeight
  return rule === 'exact' ? points : Math.max(points, natural / 20)
}
export const roles: Record<string, Style> = {
  body: {},
  title: { ...heading(26), before: 0, weight: 400 },
  subtitle: { size: 15, color: '#545965', after: 14, keep: true },
  heading1: heading(19),
  appendix: { ...heading(19), numbering: 'alpha' },
  heading2: heading(16),
  heading3: heading(14),
  heading4: heading(12),
  quote: { left: 9, italic: true },
  caption: { size: 9, color: '#535964', align: 'center' },
  list: { after: 3 },
  code: { font: 'Courier New', size: 10, line: 1.05 },
}
// Resolve named template styles without renaming them or modifying the file.
const aliases: Record<string, string[]> = {
  body: ['isi', 'isiteks', 'isidokumen', 'bodytext', 'normal', 'paragraph', 'paragraf', 'text'],
  list: ['listparagraph', 'butir', 'daftar'],
  caption: ['keterangan', 'keterangangambar', 'takarir'],
  toc: ['isitoc', 'toc1', 'isidaftarisi'],
  bibliography: ['isidaftarpustaka', 'isipustaka', 'isireferensi', 'bibliographyentry', 'referenceentry'],
  quote: ['blockquote'],
}
const normalizeStyle = (n: string) => n.toLowerCase().replace(/[\s_-]+/g, '').replace(/^h(?=[1-4]$)/, 'heading')
export function roleNamed(n: string) {
  const v = normalizeStyle(n)
  const known = Object.keys(aliases).find(k => aliases[k].includes(v)) ?? v
  return Object.hasOwn(roles, known) ? known : undefined
}
function named(s: Styles, n: string) {
  const names = s.names
  if (!names) return
  if (Object.hasOwn(names, n)) return names[n]
  if (!Object.hasOwn(aliases, n) && !Object.hasOwn(roles, n)) return
  const keys = Object.keys(names)
  for (const alias of [n, ...(aliases[n] ?? [])]) {
    const key = keys.find(k => normalizeStyle(k) === alias)
    if (key) return names[key]
  }
}
export function level(name = '') {
  if (name === 'appendix') return 1
  const match = /^(?:heading[ _-]*|h)([1-4])$/i.exec(name)
  return match ? Number(match[1]) : 0
}
export const role = (b: TextBlock) => b.list && (!b.style || roleNamed(b.style) === 'body') ? 'list' : b.style ?? 'body'
export function face(s: Styles, n = 'body', over?: Style): Face {
  const body = named(s, 'body')
  return {
    ...base,
    ...(n === 'body'
      ? body
      : { font: body?.font ?? base.font, color: body?.color ?? base.color, ...(Object.hasOwn(roles, n) ? roles[n] : {}) }),
    // In a report the list text follows the body’s first-line indent. The
    // marker hangs to its left. An explicit list style takes priority.
    ...(n === 'list' && body && { size: body.size ?? base.size, line: body.line ?? base.line,
      align: body.align === 'justify' ? 'justify' : 'left',
      left: Math.max(0, (body.first ?? 0) - hang),
      lineHeight: body.lineHeight ?? null, before: body.before ?? 0, after: body.after ?? roles.list.after! }),
    ...(n === 'body' ? undefined : named(s, n)),
    ...over,
  }
}
export function contentsFace(styles: Styles): Face {
  return { ...face(styles), left: 0, first: 0, right: 0, before: 0, after: 3, ...named(styles, 'toc'), align: 'left' }
}
export function bibliographyFace({ styles, page }: Book, count: number): Face {
  const style = page.citationStyle ?? 'APA 7'
  const numeric = style === 'IEEE' || style === 'Vancouver'
  const double = style === 'APA 7' || style === 'MLA 9'
  const look = named(styles, 'bibliography')
  const body = face(styles)
  // Make a real column for the widest number, including its brackets and gutter.
  const column = (String(count).length * 0.6 + 1.2) * (look?.size ?? body.size) * pt / mm
  const indent = Math.max(numeric ? column : 0, look?.first && look.first < 0 ? -look.first : double ? 12.7 : 7)
  return { ...body, before: 0, after: double ? 0 : 5, line: double ? 2 : 1, lineHeight: null, ...look,
    align: 'left', left: indent, first: -indent, right: 0, tabs: numeric ? [{ at: indent }] : [] }
}
export function split(items: Items | Item[]) {
  const list = Array.isArray(items) ? items : [...items.values()].sort(inOrder)
  const page = (list.find((i) => i.type === 'page') ?? blank()[0]) as Page,
    styles = (list.find((i) => i.type === 'styles') ?? blank()[1]) as Styles
  const blocks = list.filter((i) => i.type !== 'page' && i.type !== 'styles' && i.type !== 'source' && Object.hasOwn(schema, i.type)) as Block[]
  const sources = list.filter((i): i is Source => i.type === 'source')
  return { page, styles, blocks, sources }
}
export type Book = ReturnType<typeof split>
export const plain = (runs: Run[]) => runs.map((r) => r.text).join('')
// A plain cell editor replaces the words while retaining their typography.
export function cellText(cell: Table['rows'][number][number], text: string): DocRun[] {
  if (!text || !cell.runs.length) return text ? [{ text }] : []
  const { font, size, color, bold, italic, underline, strike } = cell.runs[0]
  return [{ text, font, size, color, bold, italic, underline, strike }]
}
export function bookReferences(book: Book) {
  const citations = book.blocks.flatMap((b) =>
    b.type === 'text' || b.type === 'footnote' ? b.runs : b.type === 'table' ? b.rows.flatMap((row) => row.flatMap((cell) => cell.runs)) : [],
  ).flatMap((r) => r.citation ? [r.citation] : [])
  return references(book.sources, citations, book.page.citationStyle ?? 'APA 7', book.page.language ?? defaults.language)
}
export function words(i: Item) {
  if (i.type === 'source') return String(i.title ?? '')
  const b = i as Block
  switch (b.type) {
    case 'text':
    case 'footnote':
      return plain(b.runs)
    case 'table':
      return b.rows.map((row) => row.map((c) => plain(c.runs)).join('\t')).join('\n')
    case 'signature':
      return b.signers.map((s) => [s.place, s.date, s.role, s.name].filter(Boolean).join(' ')).join('\n')
    case 'equation':
      return b.latex
    case 'image':
      return [b.alt, b.caption].filter(Boolean).join(' ')
    default:
      return ''
  }
}
export function number(n: number, format?: Page['numbers']) {
  if (!n || !format || format === 'decimal') return String(n)
  let result = ''
  if (format.endsWith('Letter'))
    while (n) {
      n--
      result = String.fromCharCode(65 + (n % 26)) + result
      n = Math.floor(n / 26)
    }
  else
    for (const [v, c] of [
      [1000, 'M'],
      [900, 'CM'],
      [500, 'D'],
      [400, 'CD'],
      [100, 'C'],
      [90, 'XC'],
      [50, 'L'],
      [40, 'XL'],
      [10, 'X'],
      [9, 'IX'],
      [5, 'V'],
      [4, 'IV'],
      [1, 'I'],
    ] as const)
      while (n >= v) {
        result += c
        n -= v
      }
  return format.startsWith('lower') ? result.toLowerCase() : result
}
const patterns = { chapter: 'BAB {I}', alpha: '{A}.', roman: '{I}.', number: '{1}.', decimal: '', none: '' }
const bullets = ['•', '○', '▪'],
  orders = ['{1}.', '{a}.', '{i}.']
const digits = { '1': 'decimal', '01': 'decimal', A: 'upperLetter', a: 'lowerLetter', I: 'upperRoman', i: 'lowerRoman' } as const
export const isBullet = (pattern: string) => !/\{(?:1|01|a|A|i|I)\}/.test(pattern)
// How the number of a paragraph is written, with a place for the number of each level.
export function pattern(b: { list?: TextBlock['list']; level?: number; style?: string }, f: Face) {
  const own = f.marker
  if (b.list) {
    const l = b.level ?? 0
    if (b.list === 'check') return ''
    if (b.list === 'bullet') return own && isBullet(own) ? own : bullets[l % 3]
    return own && !isBullet(own) ? own : orders[l % 3]
  }
  const d = level(b.style)
  if (!d || f.numbering === 'none') return ''
  if (own && !isBullet(own)) return own
  return f.numbering === 'decimal' ? Array(d).fill('{1}').join('.') : patterns[f.numbering]
}
// The last place is for the own level, the ones before it for the levels above.
export function written(pattern: string, counts: number[]) {
  const places = pattern.match(/\{(?:1|01|a|A|i|I)\}/g)?.length ?? 0
  let i = counts.length - places
  return pattern.replace(/\{(1|01|a|A|i|I)\}/g, (_, k: keyof typeof digits) => {
    const n = counts[i++] ?? 1
    return k === '01' ? String(n).padStart(2, '0') : number(n, digits[k])
  })
}
export function marker(b: TextBlock, f: Face, counts: number[], lists: number[]) {
  if (b.list) {
    const l = b.level ?? 0
    lists.length = l + 1
    for (let i = 0; i < l; i++) lists[i] ??= 1
    lists[l] = b.start ?? (lists[l] ?? 0) + 1
    return b.list === 'check' ? (b.checked ? '☑' : '☐') : written(pattern(b, f), lists)
  }
  lists.length = 0
  const d = level(b.style)
  if (!d) return ''
  const how = pattern(b, f)
  // A preface has no number, so the chapter after it is still the first one.
  if (!how) {
    counts.length = Math.min(counts.length, d)
    return ''
  }
  counts.length = d
  for (let i = 0; i < d - 1; i++) counts[i] ??= 1
  counts[d - 1] = b.start ?? (counts[d - 1] ?? 0) + 1
  return written(how, counts)
}
// Where the words and the number of a paragraph begin, in mm. A list hangs its number to the left of the words.
export const hang = 6.35
export function indents(b: TextBlock, f: Face) {
  return b.list && f.first >= 0 && (f.suffix === 'auto' || b.format?.first === undefined) ? { left: f.left + ((b.level ?? 0) + 1) * hang, first: -hang + Math.max(0, b.format?.first ?? 0) } : { left: f.left, first: f.first }
}
// Merged cells are present once, at their upper left.
export function grid(t: Table) {
  const until: number[] = []
  return t.rows.map((row, r) => {
    let col = 0
    return row.map((c) => {
      while (until[col] > r) col++
      const start = col
      for (let i = 0; i < (c.span ?? 1); i++) until[col++] = r + (c.rows ?? 1)
      return start
    })
  })
}
