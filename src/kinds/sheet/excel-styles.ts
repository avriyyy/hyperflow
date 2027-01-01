import { attr, escapeXml as e, kid, kids, type Element } from '../../work/xml'
import { newId, type Item } from '../../work/model'
import type { Style } from './grid'

export const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
export const rgb = (s: string) => 'FF' + s.slice(1, 7).toUpperCase()
const sides = ['left', 'right', 'top', 'bottom'] as const
function font(s: Style) {
  return (
    '<font>' +
    (s.bold ? '<b/>' : '') +
    (s.italic ? '<i/>' : '') +
    (s.underline ? '<u/>' : '') +
    (s.strike ? '<strike/>' : '') +
    '<sz val="' +
    (s.size ?? 13) * 0.75 +
    '"/><color rgb="' +
    rgb(s.color ?? '#202931') +
    '"/><name val="' +
    e(s.font ?? 'Arial') +
    '"/></font>'
  )
}
const fill = (s: Style) =>
  '<fill><patternFill patternType="' +
  (s.fill ? 'solid' : 'none') +
  '">' +
  (s.fill ? '<fgColor rgb="' + rgb(s.fill) + '"/><bgColor rgb="' + rgb(s.fill) + '"/>' : '') +
  '</patternFill></fill>'
const border = (s: Style) =>
  '<border>' +
  sides
    .map((k) => (s.borders?.[k] ? '<' + k + ' style="thin"><color rgb="' + rgb(s.borders[k]!) + '"/></' + k + '>' : '<' + k + '/>'))
    .join('') +
  '<diagonal/></border>'
const list = (name: string, a: string[]) => '<' + name + ' count="' + a.length + '">' + a.join('') + '</' + name + '>'
export class ExcelStyles {
  all: Style[] = []
  ids = new Map<string, number>()
  diffs: Style[] = []
  constructor() {
    this.add({})
  }
  add(s: Style, locale = 'en-US') {
    const code = s.code ?? (s.format === 'money' ? (locale === 'id-ID' ? '"Rp" #,##0.00' : '"$"#,##0.00') : undefined)
    const style = { ...s, code },
      key = JSON.stringify(style)
    let i = this.ids.get(key)
    if (i === undefined) {
      this.ids.set(key, (i = this.all.length))
      this.all.push(style)
    }
    return i
  }
  xml() {
    const custom: string[] = []
    const xf = this.all.map((s, i) => {
      let n = { number: 4, integer: 3, date: 14, percent: 10, text: 49, money: 7, general: 0 }[s.format ?? 'general']
      if (s.code) {
        n = 164 + custom.length
        custom.push('<numFmt numFmtId="' + n + '" formatCode="' + e(s.code) + '"/>')
      }
      return (
        '<xf xfId="0" fontId="' +
        i +
        '" borderId="' +
        i +
        (s.locked !== undefined || s.hideFormula !== undefined ? '" applyProtection="1' : '') +
        '" fillId="' +
        (i ? i + 1 : 0) +
        '" numFmtId="' +
        n +
        '" applyNumberFormat="1" applyFont="1" applyBorder="1" applyFill="1" applyAlignment="1"><alignment horizontal="' +
        (s.align ?? 'general') +
        '" vertical="center" wrapText="' +
        +!!s.wrap +
        '"/>' +
        (s.locked !== undefined || s.hideFormula !== undefined
          ? '<protection locked="' + Number(s.locked !== false) + '" hidden="' + Number(!!s.hideFormula) + '"/>'
          : '') + '</xf>'
      )
    })
    return (
      '<styleSheet xmlns="' +
      main +
      '">' +
      list('numFmts', custom) +
      list('fonts', this.all.map(font)) +
      list('fills', [fill({}), '<fill><patternFill patternType="gray125"/></fill>', ...this.all.slice(1).map((s) => fill(s))]) +
      list('borders', this.all.map(border)) +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      list('cellXfs', xf) +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      list(
        'dxfs',
        this.diffs.map(
          (s) =>
            '<dxf>' + (s.bold || s.color || s.italic ? font(s) : '') + (s.fill ? fill(s) : '') + (s.borders ? border(s) : '') + '</dxf>',
        ),
      ) +
      '</styleSheet>'
    )
  }
}
export function readColor(a?: Element) {
  const s = attr(a, 'rgb')
  return s && /^[0-9a-f]{6,8}$/i.test(s) ? '#' + s.slice(-6).toLowerCase() : undefined
}
function parseStyle(f?: Element, paint?: Element, b?: Element, align?: Element) {
  const s: Style = {}
  for (const [k, key] of [
    ['b', 'bold'],
    ['i', 'italic'],
    ['u', 'underline'],
    ['strike', 'strike'],
  ] as const)
    if (kid(f, k) && attr(kid(f, k), 'val') !== '0') s[key] = true
  const name = attr(kid(f, 'name'), 'val'),
    sz = Number(attr(kid(f, 'sz'), 'val'))
  if (name) s.font = name.slice(0, 80)
  if (sz) s.size = Math.min(200, Math.max(5, sz / 0.75))
  const color = readColor(kid(f, 'color')),
    p = kid(paint, 'patternFill'),
    fill = readColor(kid(p, 'fgColor')) ?? readColor(kid(p, 'bgColor'))
  if (color) s.color = color
  if (fill && attr(p, 'patternType') !== 'none') s.fill = fill
  for (const side of sides) if (attr(kid(b, side), 'style')) (s.borders ??= {})[side] = readColor(kid(b, side, 'color')) ?? '#222222'
  if (attr(align, 'wrapText') === '1') s.wrap = true
  const pos = attr(align, 'horizontal')
  if (pos === 'center' || pos === 'left' || pos === 'right') s.align = pos
  return s
}
export function readStyles(root: Element | undefined, items: Item[], notes: Set<string>) {
  const fonts = kids(kid(root, 'fonts')),
    fills = kids(kid(root, 'fills')),
    borders = kids(kid(root, 'borders'))
  const custom = new Map(kids(kid(root, 'numFmts')).map((i) => [attr(i, 'numFmtId'), attr(i, 'formatCode')]))
  function save(s: Style) {
    const id = newId()
    items.push({ type: 'style', id, at: 'a0', ...s })
    return id
  }
  const base = kids(kid(root, 'cellStyleXfs'))
  const styles = kids(kid(root, 'cellXfs')).map((x, i) => {
    const protection = kid(x, 'protection') ?? kid(base[Number(attr(x, 'xfId'))], 'protection')
    if (!i && !protection) return undefined
    const s = parseStyle(
      fonts[Number(attr(x, 'fontId'))],
      fills[Number(attr(x, 'fillId'))],
      borders[Number(attr(x, 'borderId'))],
      kid(x, 'alignment'),
    )
    if (attr(protection, 'locked') !== undefined) s.locked = !['0', 'false'].includes(attr(protection, 'locked')!)
    if (attr(protection, 'hidden') !== undefined) s.hideFormula = ['1', 'true'].includes(attr(protection, 'hidden')!)
    const id = attr(x, 'numFmtId'),
      n = Number(id),
      code = custom.get(id)
    if (code) s.code = code.slice(0, 255)
    if ((n >= 14 && n <= 22) || (n >= 45 && n <= 47) || (code && /[ydh]/i.test(code.replace(/"[^"]*"/g, '')))) s.format = 'date'
    else if (n === 9 || n === 10 || code?.includes('%')) s.format = 'percent'
    else if ((n >= 5 && n <= 8) || (n >= 41 && n <= 44) || (code && /[$€£¥]|Rp/.test(code))) s.format = 'money'
    else if (n === 49 || code === '@') s.format = 'text'
    else if (n === 1 || n === 3) s.format = 'integer'
    else if (n || code) s.format = 'number'
    if (code && !['"Rp" #,##0.00', '"$"#,##0.00'].includes(code))
      notes.add('Custom number formats are preserved but may display approximately.')
    return save(s)
  })
  const diffs = kids(kid(root, 'dxfs')).map((x) => save(parseStyle(kid(x, 'font'), kid(x, 'fill'), kid(x, 'border'))))
  return { styles, diffs }
}
