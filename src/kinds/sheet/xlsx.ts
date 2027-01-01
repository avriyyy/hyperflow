import { strToU8, zipSync } from 'fflate'
import { escapeXml as e } from '../../work/xml'
import type { Items } from '../../work/model'
import { absolute, excel, quote } from './calc'
import { cellsOf, Grid, pages, point, rect, col, num, styleOf, safeLink, linkPlace, type Cell, type Values, type Rule, type Value } from './grid'
import { chartXml, drawing, rel } from './excel-charts'
import { formatXml, wrapExtensions } from './excel-conditional'
import { protectionXml } from './excel-protection'
import { printNames, printXml } from './excel-print'
import { writeNotes } from './excel-notes'
import { ExcelStyles, main, rgb } from './excel-styles'
import { ordered } from './operations'

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const mime = 'application/vnd.openxmlformats-officedocument.'
const formula = (v?: Value) =>
  typeof v === 'string' && !v.startsWith('=') ? '&quot;' + e(v.replaceAll('"', '""')) + '&quot;' : e(String(v ?? '').replace(/^=/, ''))
export function writeBook(items: Items, values: Values) {
  const notes = new Set<string>(),
    files: Record<string, Uint8Array> = {},
    styles = new ExcelStyles()
  let types = '',
    sheets = '',
    names = '',
    chartId = 0,
    tableId = 0
  function add(file: string, content: string, type?: string) {
    files[file] = strToU8(xml + content)
    if (type) types += '<Override PartName="/' + file + '" ContentType="' + mime + type + '+xml"/>'
  }
  function rels(file: string, links: string[][]) {
    if (links.length)
      add(
        file,
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          links
            .map(([type, target, mode], i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + rel + '/' + type + '" Target="' + e(target) + '"' + (mode ? ' TargetMode="External"' : '') + '/>')
            .join('') +
          '</Relationships>',
      )
  }
  const book: string[][] = []
  const all = pages(items),
    active = all.findIndex((p) => !p.state)
  if (active < 0 && all.length) notes.add('Excel requires one visible sheet. The first sheet was shown.')
  all.forEach((p, i) => {
    const g = new Grid(items, p, values),
      n = i + 1,
      links: string[][] = []
    const style = (s?: string) => styles.add(styleOf(items, s), p.locale)
    book.push(['worksheet', 'worksheets/sheet' + n + '.xml'])
    sheets += '<sheet name="' + e(p.name) + '" sheetId="' + n + '"' +
      (p.state && (active >= 0 || i > 0) ? ' state="' + p.state + '"' : '') + ' r:id="rId' + n + '"/>'
    names += printNames(p, i)
    for (const t of g.names)
      names += '<definedName name="' + e(t.name) + '">' + e(quote(p.name)) + '!' + absolute(t.range) + '</definedName>'
    // Excel has no place for it, so a hidden name keeps how the sheet writes numbers and dates.
    if (p.locale) names += '<definedName name="_hyperflow_locale" localSheetId="' + i + '" hidden="1">"' + p.locale + '"</definedName>'
    const x = p.frozenColumns ?? 0,
      y = p.frozenRows ?? 0
    let body = '<worksheet xmlns="' + main + '" xmlns:r="' + rel + '">'
    if (p.color || p.print?.fitToPage !== undefined)
      body += '<sheetPr>' + (p.color ? '<tabColor rgb="' + rgb(p.color) + '"/>' : '') +
        (p.print?.fitToPage !== undefined ? '<pageSetUpPr fitToPage="' + Number(p.print.fitToPage) + '"/>' : '') + '</sheetPr>'
    body += '<sheetViews><sheetView workbookViewId="0" showGridLines="' + (p.gridlines === false ? 0 : 1) + '">'
    if (x || y)
      body +=
        '<pane ' +
        (x ? 'xSplit="' + x + '" ' : '') +
        (y ? 'ySplit="' + y + '" ' : '') +
        'topLeftCell="' +
        col(x + 1) +
        (y + 1) +
        '" activePane="' +
        (x && y ? 'bottomRight' : x ? 'topRight' : 'bottomLeft') +
        '" state="frozen"/>'
    body += '</sheetView></sheetViews><sheetFormatPr defaultColWidth="15.2857" defaultRowHeight="20.25"/>'
    const cols = new Set([...Object.keys(p.widths ?? {}), ...Object.keys(p.columns ?? {}), ...(p.hiddenColumns ?? [])])
    if (cols.size)
      body +=
        '<cols>' +
        [...cols]
          .sort((a, b) => num(a) - num(b))
          .map(
            (k) =>
              '<col min="' +
              num(k) +
              '" max="' +
              num(k) +
              '" width="' +
              ((p.widths?.[k] ?? 112) - 5) / 7 +
              '" customWidth="1" style="' +
              style(p.columns?.[k]) +
              '" hidden="' +
              Number(!!p.hiddenColumns?.includes(k)) +
              '"/>',
          )
          .join('') +
        '</cols>'
    const rows = new Map<number, number[]>()
    for (const block of g.blocks)
      for (const a in cellsOf(block)) {
        const { r, c } = point(a)
        if (!rows.has(r)) rows.set(r, [])
        rows.get(r)!.push(c)
      }
    const hidden = new Set(p.hiddenRows)
    if (p.filter) {
      const visible = new Set(ordered(g))
      for (let r = 1; r <= g.b; r++) if (!visible.has(r)) hidden.add(r)
    }
    for (const r of [...Object.keys(p.heights ?? {}).map(Number), ...hidden]) if (!rows.has(r)) rows.set(r, [])
    const cellNotes: [string, NonNullable<Cell['note']>][] = []
    let hyperlinks = ''
    body += '<sheetData>'
    for (const r of [...rows.keys()].sort((a, b) => a - b)) {
      const h = p.heights?.[r]
      body += '<row r="' + r + '"' + (h ? ' ht="' + h * 0.75 + '" customHeight="1"' : '') + (hidden.has(r) ? ' hidden="1"' : '') + '>'
      for (const c of rows.get(r)!.sort((a, b) => a - b)) {
        const a = col(c) + r,
          cell = g.get(r, c),
          v = g.value(r, c),
          s = g.tables.length
            ? styles.add({ ...g.style(r, c, false), ...styleOf(items, cell.s) }, p.locale)
            : style(cell.s ?? p.columns?.[col(c)])
        if (cell.note) cellNotes.push([a, cell.note])
        if (cell.link) {
          const href = safeLink(cell.link),
            place = href && linkPlace(href)
          if (!href) notes.add('An unsupported hyperlink was omitted.')
          else if (place) hyperlinks += '<hyperlink ref="' + a + '" location="' + e(quote(place.sheet) + '!' + place.address) + '"/>'
          else hyperlinks += '<hyperlink ref="' + a + '" r:id="rId' + links.push(['hyperlink', href, 'External']) + '"/>'
        }
        const t =
          typeof v === 'boolean'
            ? 'b'
            : typeof v === 'string'
              ? cell.f
                ? /^#(REF!|NAME\?|N\/A|DIV\/0!|VALUE!|NUM!|NULL!)$/.test(v)
                  ? 'e'
                  : 'str'
                : 'inlineStr'
              : 'n'
        body +=
          '<c r="' +
          a +
          '" s="' +
          s +
          '" t="' +
          t +
          '">' +
          (cell.f ? '<f>' + e(excel(cell.f.slice(1))) + '</f>' : '') +
          (v == null
            ? ''
            : t === 'inlineStr'
              ? '<is><t xml:space="preserve">' + e(v) + '</t></is>'
              : '<v>' + e(typeof v === 'boolean' ? Number(v) : v) + '</v>') +
          '</c>'
      }
      body += '</row>'
    }
    body += '</sheetData>'
    if (p.protection) body += protectionXml(p.protection)
    const region = p.filter?.range ?? p.sort?.range ?? 'A1:' + col(g.d) + g.b
    if (p.filter || p.sort) {
      body += '<autoFilter ref="' + region + '">'
      if (p.filter)
        body +=
          '<filterColumn colId="' +
          Math.max(0, num(p.filter.column) - rect(region).c) +
          '"><customFilters><customFilter val="*' +
          e(p.filter.text) +
          '*"/></customFilters></filterColumn>'
      if (p.sort) {
        const k = p.sort.column
        body +=
          '<sortState ref="' +
          region +
          '"><sortCondition ref="' +
          k +
          (rect(region).r + 1) +
          ':' +
          k +
          rect(region).b +
          '" descending="' +
          Number(p.sort.descending) +
          '"/></sortState>'
        notes.add('The sort condition is saved. Excel may require Reapply to update the order.')
      }
      body += '</autoFilter>'
    }
    if (p.merges?.length)
      body +=
        '<mergeCells count="' + p.merges.length + '">' + p.merges.map((r) => '<mergeCell ref="' + r + '"/>').join('') + '</mergeCells>'
    const validation: Rule[] = []
    let conditionalExtensions = '',
      priority = 0
    for (const t of g.rules) {
      if (t.kind === 'validation') {
        validation.push(t)
        continue
      }
      const dxf = t.s ? styles.diffs.push(styleOf(items, t.s)) - 1 : undefined,
        out = formatXml(t, ++priority, dxf, formula)
      if (!out) {
        notes.add('An unsupported conditional format was omitted.')
        continue
      }
      body += out.xml
      conditionalExtensions += out.extension
    }
    let tables = ''
    for (const t of g.tables) {
      const id = ++tableId,
        a = rect(t.range)
      let cols = ''
      const labels = new Set<string>()
      for (let c = a.c; c <= a.d; c++) {
        const k = col(c),
          type = t.types?.[k]
        let label = (t.header !== false && g.text(a.r, c)) || 'Column' + (c - a.c + 1)
        while (labels.has(label.toLowerCase())) label += '_'
        labels.add(label.toLowerCase())
        cols += '<tableColumn id="' + (c - a.c + 1) + '" name="' + e(label) + '"/>'
        if (type === 'choice' || type === 'checkbox') {
          const choices = type === 'checkbox' ? [{ label: 'TRUE' }, { label: 'FALSE' }] : t.choices?.[k]
          if (choices && a.b > a.r)
            validation.push({
              type: 'rule',
              id: '',
              at: 'a0',
              kind: 'validation',
              range: k + (a.r + Number(t.header !== false)) + ':' + k + a.b,
              op: 'list',
              choices,
            })
          notes.add('Checkboxes and colored choices use Excel lists without chip colors.')
        }
        if (type === 'link') notes.add('Link columns keep their displayed text.')
      }
      const filter = t.header === false ? '' : '<autoFilter ref="' + col(a.c) + a.r + ':' + col(a.d) + (a.b - Number(!!t.total)) + '"/>'
      add(
        'xl/tables/table' + id + '.xml',
        '<table xmlns="' +
          main +
          '" id="' +
          id +
          '" name="' +
          e(t.name) +
          '" displayName="' +
          e(t.name) +
          '" ref="' +
          t.range +
          '" headerRowCount="' +
          Number(t.header !== false) +
          '" totalsRowCount="' +
          Number(!!t.total) +
          '">' +
          filter +
          '<tableColumns count="' +
          labels.size +
          '">' +
          cols +
          '</tableColumns><tableStyleInfo name="TableStyleMedium2" showRowStripes="0"/></table>',
        'spreadsheetml.table',
      )
      tables += '<tablePart r:id="rId' + links.push(['table', '../tables/table' + id + '.xml']) + '"/>'
    }
    const rules = validation.flatMap((t) => {
      const list = t.op === 'list',
        v = t.choices?.map((o) => o.label).join(',') ?? ''
      if (t.op === 'contains' || (list && (!v || v.length > 255 || t.choices?.some((o) => o.label.includes(','))))) {
        notes.add('Unsupported validation or a list too long for Excel was omitted.')
        return []
      }
      if (list && t.choices?.some((o) => o.color)) notes.add('Excel validation lists omit choice colors.')
      return [
        '<dataValidation type="' +
          (list ? 'list' : 'decimal') +
          '" ' +
          (list ? '' : 'operator="' + t.op + '" ') +
          'allowBlank="1" showErrorMessage="1" sqref="' +
          t.range +
          '"><formula1>' +
          formula(list ? v : t.value) +
          '</formula1>' +
          (t.op === 'between' ? '<formula2>' + formula(t.end) + '</formula2>' : '') +
          '</dataValidation>',
      ]
    })
    if (rules.length) body += '<dataValidations count="' + rules.length + '">' + rules.join('') + '</dataValidations>'
    if (hyperlinks) body += '<hyperlinks>' + hyperlinks + '</hyperlinks>'
    if (p.print) body += printXml(p.print)
    if (g.charts.length) {
      const chartLinks: string[][] = []
      for (const chart of g.charts) {
        const id = ++chartId
        if ((rect(chart.range).d - rect(chart.range).c) * (rect(chart.range).b - rect(chart.range).r) > 1000000)
          throw Error('Choose a smaller chart range.')
        add('xl/charts/chart' + id + '.xml', chartXml(chart, g), 'drawingml.chart')
        chartLinks.push(['chart', '../charts/chart' + id + '.xml'])
      }
      add('xl/drawings/drawing' + n + '.xml', drawing(g.charts), 'drawing')
      rels('xl/drawings/_rels/drawing' + n + '.xml.rels', chartLinks)
      body += '<drawing r:id="rId' + links.push(['drawing', '../drawings/drawing' + n + '.xml']) + '"/>'
    }
    if (cellNotes.length) {
      const { comments, vml } = writeNotes(cellNotes)
      add('xl/comments' + n + '.xml', comments, 'spreadsheetml.comments')
      add('xl/drawings/vmlDrawing' + n + '.vml', vml)
      links.push(['comments', '../comments' + n + '.xml'])
      body += '<legacyDrawing r:id="rId' + links.push(['vmlDrawing', '../drawings/vmlDrawing' + n + '.vml']) + '"/>'
    }
    if (tables) body += '<tableParts count="' + g.tables.length + '">' + tables + '</tableParts>'
    if (conditionalExtensions) body += wrapExtensions(conditionalExtensions)
    add('xl/worksheets/sheet' + n + '.xml', body + '</worksheet>', 'spreadsheetml.worksheet')
    rels('xl/worksheets/_rels/sheet' + n + '.xml.rels', links)
    if (p.locale === 'id-ID') notes.add('Excel uses the reader’s regional settings for dates and separators.')
  })
  for (const i of items.values()) {
    if (i.type === 'style' && [i.fill, i.color, ...Object.values(i.borders ?? {})].some((v) => typeof v === 'string' && v.length === 9))
      notes.add('Excel cell colors are opaque.')
    if (i.type === 'table' && i.types) notes.add('Excel infers column types from values and number formats.')
  }
  if ([...items.values()].some((i) => ['comment', 'suggestion'].includes(i.type)))
    notes.add('Workspace comments and suggestions stay in Hyperflow.')
  book.push(['styles', 'styles.xml'])
  add('xl/styles.xml', styles.xml(), 'spreadsheetml.styles')
  add(
    'xl/workbook.xml',
    '<workbook xmlns="' +
      main +
      '" xmlns:r="' +
      rel +
      '"><bookViews><workbookView activeTab="' + Math.max(0, active) + '"/></bookViews><sheets>' +
      sheets +
      '</sheets>' +
      (names ? '<definedNames>' + names + '</definedNames>' : '') +
      '<calcPr fullCalcOnLoad="1"/></workbook>',
    'spreadsheetml.sheet.main',
  )
  rels('xl/_rels/workbook.xml.rels', book)
  rels('_rels/.rels', [['officeDocument', 'xl/workbook.xml']])
  add(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' + types +
      '</Types>',
  )
  return { data: zipSync(files, { level: 4 }), notes: [...notes] }
}
