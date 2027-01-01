import type { DocFormat } from '../../work/kind'
import type { Edit, Item, Items } from '../../work/model'
import { borrow, look } from './borrow'
import { roles, type Page, type Style } from './data'

// The format all documents of a project share: paper, margins, page numbers, the look of text and
// headings, tables. It comes from one document, so nobody has to describe it.
const page = ['paper', 'margins', 'columns', 'language', 'header', 'footer', 'first', 'numbers', 'table']
export const taken = (key: string) => page.includes(key) || (key.startsWith('style.') && Object.hasOwn(roles, key.slice(6)))
// Of the lines at the edge only the page numbers. The words there belong to the example.
function edges(value: unknown) {
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([band, v]) => {
      if (!v || typeof v !== 'object') return [band, v]
      const kept = Object.fromEntries(
        Object.entries(v).flatMap(([k, s]) => {
          if (k !== 'left' && k !== 'center' && k !== 'right') return [[k, s]]
          const page = String(s).match(/\{page\}(?:\D{0,6}\{pages\})?/)
          return page ? [[k, page[0]]] : []
        }),
      )
      return [band, kept.left || kept.center || kept.right ? kept : null]
    }),
  )
}
export function formatOf(items: Items, from: string): DocFormat {
  return {
    from,
    findings: look(items)
      .findings.filter((f) => taken(f.key))
      .map(({ key, value }) => ({ key, value: key === 'header' || key === 'footer' ? edges(value) : value })),
  }
}
// What has to change so that a document has this format. Its words stay.
export function wearFormat(items: Items, format: DocFormat): Edit[] {
  const findings = format.findings.filter((f) => taken(f.key)).map((f) => ({ ...f, title: f.key, detail: '' }))
  return borrow(items, { kind: 'doc', findings }, (id) => id).flatMap((s) => s.edits)
}
// In a few words, for people and agents.
export function tellFormat(format: DocFormat): string[] {
  const find = (key: string) => format.findings.find((f) => f.key === key)?.value as Record<string, unknown> | undefined
  const paper = find('paper'),
    margins = find('margins'),
    body = find('style.body') as Style | undefined,
    head = find('style.heading1') as Style | undefined,
    columns = Number(find('columns')?.columns ?? 1)
  const cm = (v: unknown) => +(Number(v) / 10).toFixed(2)
  return [
    ...(paper ? [[paper.paper === 'custom' ? 'Own size' : paper.paper, paper.landscape ? 'landscape' : '', columns > 1 ? columns + ' columns' : ''].filter(Boolean).join(', ')] : []),
    ...(margins ? ['Margins ' + ['left', 'top', 'right', 'bottom'].map((k) => cm(margins[k])).join(' · ') + ' cm'] : []),
    ...(body ? [body.font + ' ' + body.size + ', line ' + body.line] : []),
    ...(head && head.numbering !== 'none' ? ['Headings ' + { chapter: 'BAB I', decimal: '1, 1.1', roman: 'I, II', alpha: 'A, B', number: '1., 2.' }[head.numbering ?? 'decimal']] : []),
  ]
}

const book = (page: Partial<Page>, names: Record<string, Style>): Items =>
  new Map(
    ([
      { type: 'page', id: 'page', at: 'a0', ...page },
      { type: 'styles', id: 'styles', at: 'a1', names },
    ] as Item[]).map((i) => [i.id, i]),
  )
const times = { font: 'Times New Roman', color: '#000000' },
  number = { font: 'Times New Roman', size: 12, color: '#000000' }
const cm = (left: number, top: number, right: number, bottom: number) => ({ left: left * 10, top: top * 10, right: right * 10, bottom: bottom * 10 })
const inch = cm(2.54, 2.54, 2.54, 2.54)
const heads = (list: Style[]) => Object.fromEntries(list.map((s, i) => ['heading' + (i + 1), { ...times, weight: 700, keep: true, ...s }]))
const plainWords = { list: { ...times, size: 12 }, quote: { ...times, size: 12, italic: false, left: 12.7 }, subtitle: { ...times, size: 12, align: 'center' as const } }
// What schools and journals ask for most often. A school may want it a little different, so all of it can be changed after.
const ready: { name: string; about: string; items: () => Items }[] = [
  {
    name: 'Skripsi',
    about: 'A4, margins 4 · 4 · 3 · 3 cm, Times New Roman 12, double spacing, BAB I',
    items: () =>
      book(
        { paper: 'A4', ...cm(4, 4, 3, 3), language: 'id-ID', footer: { ...number, center: '{page}' } },
        {
          ...plainWords,
          body: { ...times, size: 12, line: 2, after: 0, align: 'justify', first: 12.7 },
          title: { ...times, size: 14, weight: 700, align: 'center', line: 1.5 },
          caption: { ...times, size: 11, align: 'center' },
          ...heads([
            { size: 14, align: 'center', numbering: 'chapter', pageBreak: true, before: 0, after: 18, line: 1.5 },
            { size: 12, numbering: 'decimal', before: 12, after: 6, line: 1.5 },
            { size: 12, numbering: 'decimal', before: 12, after: 6, line: 1.5 },
            { size: 12, numbering: 'decimal', before: 12, after: 6, line: 1.5, weight: 400 },
          ]),
        },
      ),
  },
  {
    name: 'APA 7',
    about: 'Letter, 2.54 cm margins, Times New Roman 12, double spacing',
    items: () =>
      book(
        { paper: 'Letter', ...inch, header: { ...number, right: '{page}' } },
        {
          ...plainWords,
          body: { ...times, size: 12, line: 2, after: 0, first: 12.7 },
          title: { ...times, size: 12, weight: 700, align: 'center', line: 2 },
          caption: { ...times, size: 12, align: 'left' },
          ...heads([
            { size: 12, align: 'center', before: 0, after: 0, line: 2 },
            { size: 12, before: 0, after: 0, line: 2 },
            { size: 12, italic: true, before: 0, after: 0, line: 2 },
            { size: 12, first: 12.7, before: 0, after: 0, line: 2 },
          ]),
        },
      ),
  },
  {
    name: 'MLA 9',
    about: 'Letter, 2.54 cm margins, Times New Roman 12, double spacing, plain headings',
    items: () =>
      book(
        { paper: 'Letter', ...inch, header: { ...number, right: '{page}' } },
        {
          ...plainWords,
          body: { ...times, size: 12, line: 2, after: 0, first: 12.7 },
          title: { ...times, size: 12, weight: 400, align: 'center', line: 2 },
          caption: { ...times, size: 12, align: 'center' },
          ...heads([{ size: 12, before: 0, after: 0, line: 2 }, { size: 12, weight: 400, italic: true, before: 0, after: 0, line: 2 }]),
        },
      ),
  },
  {
    name: 'IEEE paper',
    about: 'A4 in two columns, Times New Roman 10, headings I and A',
    items: () =>
      book(
        { paper: 'A4', ...cm(1.43, 1.9, 1.43, 4.3), columns: 2, gap: 4.2 },
        {
          ...plainWords,
          list: { ...times, size: 10 },
          body: { ...times, size: 10, line: 1, after: 0, align: 'justify', first: 3.6 },
          title: { ...times, size: 24, weight: 400, align: 'center', line: 1.1, after: 12 },
          subtitle: { ...times, size: 11, align: 'center' },
          caption: { ...times, size: 8, align: 'left' },
          ...heads([
            { size: 10, weight: 400, align: 'center', numbering: 'roman', before: 8, after: 4, line: 1 },
            { size: 10, weight: 400, italic: true, numbering: 'alpha', before: 6, after: 3, line: 1 },
            { size: 10, weight: 400, italic: true, numbering: 'number', before: 3, after: 0, line: 1 },
          ]),
        },
      ),
  },
  {
    name: 'Office report',
    about: 'A4, 2.5 cm margins, Arial 11, numbered headings',
    items: () =>
      book(
        { paper: 'A4', ...cm(2.5, 2.5, 2.5, 2.5), footer: { font: 'Arial', size: 9, color: '#535964', right: '{page} / {pages}' } },
        {
          body: { font: 'Arial', size: 11, line: 1.4, after: 8 },
          title: { font: 'Arial', size: 26, weight: 700, after: 10 },
          heading1: { font: 'Arial', size: 16, weight: 700, before: 20, after: 8, keep: true, numbering: 'decimal' },
          heading2: { font: 'Arial', size: 13, weight: 700, before: 14, after: 6, keep: true, numbering: 'decimal' },
          heading3: { font: 'Arial', size: 11, weight: 700, before: 10, after: 4, keep: true, numbering: 'decimal' },
        },
      ),
  },
]
export const presets = ready.map(({ name, about }) => ({ name, about }))
export function preset(name: string) {
  const p = ready.find((r) => r.name === name)
  return p && formatOf(p.items(), p.name)
}
