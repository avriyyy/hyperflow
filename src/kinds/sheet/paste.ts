import { escapeXml as escape } from '../../work/xml'
import { newId, type Edit } from '../../work/model'
import { Changes, col, compact, Grid, matches, parseInput, styleSchema, safeLink, noteSchema, type Box, type Style, type Cell, type Point } from './grid'
import { readRows, encodeField } from './delimited'
import { offset } from './operations'

export class Styles {
  ids = new Map<string, string>()
  edits: Edit[] = []
  constructor(g: Grid) {
    for (const i of g.items.values())
      if (i.type === 'style') {
        const { id, type, at, ...style } = i
        this.ids.set(JSON.stringify(style), id)
      }
  }
  add(style: Style) {
    const clean = styleSchema.parse(style),
      k = JSON.stringify(clean)
    let id = this.ids.get(k)
    if (!id) {
      this.ids.set(k, (id = newId()))
      this.edits.push({ id, data: { type: 'style', at: 'a0', ...clean } })
    }
    return id
  }
}
export function copy(g: Grid, a: Box, data: DataTransfer) {
  const rows: string[] = []
  let html = '<table>'
  for (let r = a.r; r <= a.b; r++) {
    const row: string[] = []
    html += '<tr>'
    for (let c = a.c; c <= a.d; c++) {
      const text = g.text(r, c),
        s = g.style(r, c),
        v = g.get(r, c)
      const css = [
        'font-weight:' + (s.bold ? 'bold' : 'normal'),
        s.italic ? 'font-style:italic' : '',
        'font-size:' + (s.size ?? 13) + 'px',
        s.fill ? 'background-color:' + s.fill : '',
        s.color ? 'color:' + s.color : '',
        s.align ? 'text-align:' + s.align : '',
        s.underline ? 'text-decoration:underline' : '',
        ...Object.entries(s.borders ?? {}).map(([k, v]) => 'border-' + k + ':1px solid ' + v),
      ]
        .filter(Boolean)
        .join(';')
      html +=
        '<td style="' + escape(css) + '" data-hf="' + escape(JSON.stringify({ v: v.v, f: v.f, link: v.link, note: v.note, r, c, s })) + '">' + escape(text) + '</td>'
      row.push(encodeField(text, '\t'))
    }
    html += '</tr>'
    rows.push(row.join('\t'))
  }
  data.setData('text/plain', rows.join('\r\n'))
  data.setData('text/html', html + '</table>')
}
function color(raw: string) {
  if (/^#[0-9a-f]{6}$/i.test(raw)) return raw
  const m = raw.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
  return m
    ? '#' +
        m
          .slice(1)
          .map((s) => (+s).toString(16).padStart(2, '0'))
          .join('')
    : undefined
}
function htmlStyle(el: HTMLElement): Style {
  const s = el.style
  const style: Style = {}
  if (s.fontWeight === 'bold' || +s.fontWeight >= 600 || el.querySelector('b,strong') || el.tagName === 'TH') style.bold = true
  if (s.fontStyle === 'italic' || el.querySelector('i,em')) style.italic = true
  if (s.textDecoration.includes('underline') || el.querySelector('u')) style.underline = true
  if (s.fontSize) {
    const n = parseFloat(s.fontSize) * (s.fontSize.endsWith('pt') ? 4 / 3 : 1)
    if (n >= 5 && n <= 200) style.size = n
  }
  if (s.fontFamily) style.font = s.fontFamily.split(',')[0].replaceAll('"', '').slice(0, 80)
  if (s.textAlign === 'left' || s.textAlign === 'right' || s.textAlign === 'center') style.align = s.textAlign
  if (s.color) style.color = color(s.color)
  if (s.backgroundColor) style.fill = color(s.backgroundColor)
  for (const k of ['left', 'right', 'top', 'bottom'] as const) {
    const v = color(s.getPropertyValue('border-' + k + '-color'))
    if (v) (style.borders ??= {})[k] = v
  }
  return style
}
export function entered(g: Grid, p: Point, raw: string, styles: Styles, formula = true): Cell {
  const { r, c } = p,
    { type, choices } = g.meta(r, c),
    s = g.style(r, c)
  const { cell, format } =
    choices || type === 'text' || s.format === 'text'
      ? { cell: { v: raw } as Cell, format: undefined }
      : parseInput(raw, g.page.locale, formula)
  const before = g.get(r, c)
  cell.s = before.s
  cell.link = before.link
  cell.note = before.note
  if (format && format !== s.format) cell.s = styles.add({ ...s, format })
  return cell
}
export function validate(g: Grid, p: Point, cell: Cell) {
  if (cell.f || cell.v === undefined) return
  const { rules, choices } = g.meta(p.r, p.c)
  if ((choices && !choices.some((o) => o.label === cell.v)) || rules.some((rule) => rule.kind === 'validation' && !matches(rule, cell.v)))
    throw Error(col(p.c) + p.r + ' does not meet the validation rule.')
}
export function paste(g: Grid, p: Point, data: DataTransfer) {
  // Template content is inert. Only plain text and whitelisted style fields leave it.
  const fragment = document.createElement('template')
  fragment.innerHTML = data.getData('text/html')
  const table = fragment.content.querySelector('table')
  const rows = table ? Array.from(table.rows, (row) => Array.from(row.cells)) : readRows(data.getData('text/plain'), '\t')
  const patch = new Changes(g),
    styles = new Styles(g)
  let width = 1
  rows.forEach((row, i) =>
    row.forEach((el, j) => {
      const r = p.r + i,
        c = p.c + j
      width = Math.max(width, j + 1)
      const text = typeof el === 'string' ? el : (el.textContent ?? '')
      let cell = entered(g, { r, c }, text, styles)
      if (typeof el !== 'string') {
        let style = htmlStyle(el)
        if (el.dataset.hf) {
          const src = JSON.parse(el.dataset.hf)
          style = styleSchema.parse(src.s)
          cell = { note: noteSchema.safeParse(src.note).data, v: src.v, f: src.f && offset(src.f, r - src.r, c - src.c), link: typeof src.link === 'string' ? safeLink(src.link) : undefined }
          if (!['undefined', 'number', 'boolean', 'string'].includes(typeof cell.v)) throw Error('Invalid cell value.')
        } else if (el.dataset.sheetsFormula?.startsWith('=')) cell = { f: el.dataset.sheetsFormula }
        else if (el.dataset.sheetsValue) {
          const value = JSON.parse(el.dataset.sheetsValue)
          if (typeof value?.[3] === 'number') cell.v = value[3]
          else if (typeof value?.[4] === 'boolean') cell.v = value[4]
          else if (typeof value?.[2] === 'string') cell = { v: value[2] }
        }
        if (Object.keys(style).length) cell.s = styles.add({ ...g.style(r, c), ...style })
      }
      validate(g, { r, c }, cell)
      patch.put({ r, c }, compact(cell))
    }),
  )
  return { edits: [...styles.edits, ...patch.edits()], selection: { ...p, b: p.r + Math.max(0, rows.length - 1), d: p.c + width - 1 } }
}
