import { strFromU8 } from 'fflate'
import { attr, every, kid, kids, parseXml, type Element } from '../../work/xml'
import { unzipOffice } from '../../work/zip'
import { many, newId, type Item } from '../../work/model'
import { readStyles, readColor } from './excel-styles'
import { advancedFormat, extensionId, extensions, handledExtension } from './excel-conditional'
import { readProtection } from './excel-protection'
import { readPrint } from './excel-print'
import { readNotes } from './excel-notes'
import { readChart } from './excel-charts'
import { pack, Changes, Grid, area, col, point, rect, range, schema, tile, unpack, compact, safeLink, linkPlace, printSchema, type Page, type Cell, type Table } from './grid'
import { excel } from './calc'
import { offset } from './operations'

function number(el: Element | undefined, k: string, fallback = 0) {
  const n = Number(attr(el, k))
  return Number.isFinite(n) ? n : fallback
}
const yes = (el: Element | undefined, k: string) => ['1', 'true'].includes(attr(el, k) ?? '')
const text = (node?: Element) => node?.textContent ?? ''
const rich = (el: Element) => every(el, 't').map(text).join('')
function literal(s: string) {
  if (s.startsWith('"')) return s.slice(1, -1).replaceAll('""', '"')
  return s && Number.isFinite(+s) ? +s : '=' + s
}
const valid = (s: string) => range.safeParse(s).success
export function readBook(bytes: Uint8Array) {
  const notes = new Set<string>(),
    items: Item[] = []
  const files = unzipOffice(bytes, 'Excel', 160_000_000, (name) => /\.(xml|rels)$/i.test(name))
  const xml = (path: string) => (files[path] ? (parseXml(strFromU8(files[path])).documentElement ?? undefined) : undefined)
  function relationships(path: string) {
    const base = path.slice(0, path.lastIndexOf('/') + 1)
    const rels = kids(xml(base + '_rels/' + path.slice(base.length) + '.rels'))
    const map = new Map<string, { path: string; type: string; external: boolean }>()
    for (const i of rels) {
      const external = attr(i, 'TargetMode') === 'External',
        target = attr(i, 'Target') ?? '',
        type = attr(i, 'Type')?.split('/').at(-1) ?? '',
        parts: string[] = []
      if (external && type !== 'hyperlink') notes.add('External links were not opened.')
      if (!external)
        for (const part of (target.startsWith('/') ? target : base + target).split('/'))
          if (part === '..') parts.pop()
          else if (part && part !== '.') parts.push(part)
      map.set(attr(i, 'Id') ?? '', { path: external ? target : parts.join('/'), type, external })
    }
    return map
  }
  const resolve = (rels: ReturnType<typeof relationships>, el?: Element) => {
    const target = rels.get(attr(el, 'id') ?? '')
    return target && !target.external ? target.path : ''
  }
  const book = xml('xl/workbook.xml'),
    work = relationships('xl/workbook.xml'),
    sheets = kids(kid(book, 'sheets'), 'sheet')
  if (!sheets.length) throw Error('No Excel worksheets found.')
  const keys = many(sheets.length),
    shared = kids(xml('xl/sharedStrings.xml'), 'si').map(rich),
    sheetNames = new Set(sheets.map((sheet) => attr(sheet, 'name')?.toLowerCase()))
  const { styles, diffs } = readStyles(xml('xl/styles.xml'), items, notes)
  const styleMap = new Map(items.map((i) => [i.id, i]))
  if (Object.keys(files).some((s) => /pivot|externalLinks/i.test(s)))
    notes.add('Excel pivot definitions and external connections are omitted.')
  const part = (rels: ReturnType<typeof relationships>, type: string) => xml([...rels.values()].find((r) => r.type === type && !r.external)?.path ?? '')
  const people = part(work, 'person')
  const early = yes(kid(book, 'workbookPr'), 'date1904')
  // Numbers written the Indonesian way in Excel say so in their format.
  const indonesian = items.some((i) => /\[\$[^\]]*-(0*421|id)/i.test(String(i.code ?? '')))
  const tabs: Page[] = []
  sheets.forEach((tab, i) => {
    const path = resolve(work, tab),
      root = xml(path),
      local = relationships(path)
    if (!root) {
      notes.add('An unreadable sheet was skipped.')
      return
    }
    const view = kid(root, 'sheetViews', 'sheetView'),
      pane = kid(view, 'pane')
    const p: Page = {
      id: newId(),
      type: 'sheet',
      at: keys[i],
      name: attr(tab, 'name') ?? 'Sheet ' + (i + 1),
      gridlines: !['0', 'false'].includes(attr(view, 'showGridLines') ?? ''),
      ...(indonesian && { locale: 'id-ID' as const }),
      color: readColor(kid(root, 'sheetPr', 'tabColor')),
      widths: {},
      heights: {},
      hiddenRows: [],
      hiddenColumns: [],
      columns: {},
      merges: [],
    }
    const print = readPrint(root)
    if (print?.success) p.print = print.data
    else if (print) notes.add('Unsupported print settings were omitted.')
    const state = attr(tab, 'state'),
      protection = kid(root, 'sheetProtection')
    if (state === 'hidden' || state === 'veryHidden') p.state = state
    if (protection) {
      const value = readProtection(protection)
      if (value.success) p.protection = value.data
      else {
        p.protection = { sheet: true }
        notes.add('Invalid sheet protection settings were omitted.')
      }
    }
    if (attr(pane, 'state')?.startsWith('frozen')) {
      p.frozenColumns = Math.min(10000, number(pane, 'xSplit'))
      p.frozenRows = Math.min(10000, number(pane, 'ySplit'))
    }
    items.push(p)
    tabs[i] = p
    const change = new Changes(new Grid(new Map(), p)),
      sharedF = new Map<string, { f: string; r: number; c: number }>()
    for (const def of kids(kid(root, 'cols'), 'col')) {
      const first = number(def, 'min'),
        last = Math.min(16384, number(def, 'max'))
      for (let c = Math.max(1, first); c <= last; c++) {
        const k = col(c),
          s = styles[number(def, 'style')]
        if (s) p.columns![k] = s
        if (yes(def, 'hidden')) p.hiddenColumns!.push(k)
        if (attr(def, 'width')) p.widths![k] = Math.max(8, Math.min(2000, Math.round(number(def, 'width') * 7 + 5)))
      }
    }
    let rowNumber = 0
    for (const row of kids(kid(root, 'sheetData'), 'row')) {
      const r = (rowNumber = number(row, 'r', rowNumber + 1))
      if (yes(row, 'hidden')) p.hiddenRows!.push(r)
      if (attr(row, 'ht')) p.heights![r] = Math.min(600, Math.max(8, number(row, 'ht') / 0.75))
      let c = 0
      for (const el of kids(row, 'c')) {
        const key = attr(el, 'r') ?? col(c + 1) + r,
          pos = point(key)
        c = pos.c
        const t = attr(el, 't'),
          raw = text(kid(el, 'v')),
          f = kid(el, 'f'),
          s = styles[number(el, 's')],
          value: Cell = s ? { s } : {}
        if (f) {
          const si = attr(f, 'si'),
            source = si && sharedF.get(si)
          if (text(f)) value.f = '=' + excel(text(f))
          else if (source) value.f = offset(source.f, r - source.r, c - source.c)
          if (si && value.f) sharedF.set(si, { f: value.f, r, c })
          if (!value.f) notes.add('A missing shared formula became its saved result.')
        }
        if (!value.f) {
          if (t === 'inlineStr') value.v = rich(el)
          else if (t === 's') value.v = shared[+raw] ?? ''
          else if (t === 'b') value.v = raw === '1' || raw === 'true'
          else if (t === 'str' || t === 'e' || t === 'd') value.v = raw
          else if (raw !== '') value.v = Number.isFinite(+raw) ? +raw + (early && s && styleMap.get(s)?.format === 'date' ? 1462 : 0) : raw
        }
        if (value.f || s || value.v !== undefined)
          change.put(pos, s || value.f || (typeof value.v === 'string' && value.v.startsWith('=')) ? value : value.v!)
      }
    }
    let linkCount = 0
    for (const el of kids(kid(root, 'hyperlinks'), 'hyperlink')) {
      const a = (attr(el, 'ref') ?? '').replaceAll('$', '').toUpperCase(),
        loc = attr(el, 'location'),
        target = local.get(attr(el, 'id') ?? ''),
        href = safeLink(target?.external && target.type === 'hyperlink' ? target.path + (loc ? '#' + loc : '') : (loc ?? '')),
        place = href && linkPlace(href)
      if (!href || !valid(a) || (place && !sheetNames.has(place.sheet.toLowerCase()))) {
        notes.add('An unsupported hyperlink was omitted.')
        continue
      }
      const box = rect(a)
      linkCount += (box.b - box.r + 1) * (box.d - box.c + 1)
      if (linkCount > 10000) {
        notes.add('Extra hyperlinks were omitted.')
        break
      }
      for (const p of area(box)) {
        const cell = unpack(change.fresh.get(tile(p))?.cells[col(p.c) + p.r])
        if (cell.v === undefined && !cell.f) cell.v = attr(el, 'display')?.slice(0, 32767)
        change.put(p, compact({ ...cell, link: href }))
      }
    }
    for (const [a, note] of readNotes(part(local, 'comments'), part(local, 'threadedComment'), people, notes)) {
      const p = point(a),
        cell = unpack(change.fresh.get(tile(p))?.cells[a])
      change.put(p, compact({ ...cell, note }))
    }
    items.push(...[...change.fresh.values()].map(pack))
    for (const el of kids(kid(root, 'mergeCells'))) {
      const a = attr(el, 'ref') ?? ''
      if (valid(a)) p.merges!.push(a)
    }
    const filter = kid(root, 'autoFilter'),
      region = attr(filter, 'ref'),
      column = kid(filter, 'filterColumn'),
      criterion = kid(column, 'customFilters', 'customFilter')
    if (region && valid(region) && column) {
      if (criterion)
        p.filter = {
          range: region,
          column: col(rect(region).c + number(column, 'colId')),
          text: (attr(criterion, 'val') ?? '').replace(/^\*|\*$/g, ''),
        }
      else notes.add('Complex filters became hidden rows.')
    }
    const sort = every(root, 'sortCondition')[0],
      sorted = attr(sort, 'ref')
    if (sorted && valid(sorted)) p.sort = { range: region, column: col(rect(sorted).c), descending: yes(sort, 'descending') }
    const tables: Table[] = []
    for (const el of kids(kid(root, 'tableParts'))) {
      const t = xml(resolve(local, el)),
        source = attr(t, 'ref') ?? ''
      const data = {
        name: attr(t, 'displayName') ?? attr(t, 'name'),
        range: source,
        header: number(t, 'headerRowCount', 1) > 0,
        total: number(t, 'totalsRowCount') > 0,
      }
      if (!schema.table.safeParse(data).success) {
        notes.add('An unsupported table became ordinary cells.')
        continue
      }
      const table: Table = { type: 'table', in: p.id, id: newId(), at: 'a0', ...schema.table.parse(data), types: {} }
      const a = rect(source),
        g = new Grid(new Map(items.map((v) => [v.id, v])), p)
      for (let c = a.c; c <= a.d; c++) {
        const row = a.r + Number(table.header !== false),
          fmt = g.style(row, c).format,
          v = g.value(row, c)
        table.types![col(c)] =
          fmt === 'date' || fmt === 'money' || fmt === 'percent' || fmt === 'number' ? fmt : typeof v === 'number' ? 'number' : 'text'
      }
      tables.push(table)
      items.push(table)
    }
    const { overrides, standalone } = extensions(root)
    let ruleCount = 0
    function rule(el: Element, target: string, format: boolean) {
      if (++ruleCount > 10000) {
        notes.add('Extra conditional formats or validation rules were omitted.')
        return
      }
      const id = format && extensionId(el)
      const advanced = format && advancedFormat(el, id ? overrides.get(id) : undefined)
      const type = attr(el, 'type'),
        list = type === 'list',
        op = list ? 'list' : (attr(el, 'operator') ?? 'between')
      const args = format ? kids(el, 'formula').map(text) : [text(kid(el, 'formula1')), text(kid(el, 'formula2'))]
      if (
        format
          ? type !== 'cellIs' && !advanced
          : !['list', 'whole', 'decimal', 'date', 'time'].includes(type ?? '') || (list && !args[0].startsWith('"'))
      ) {
        notes.add('An unsupported conditional format or validation rule was skipped.')
        return
      }
      const data = schema.rule.safeParse({
        range: target,
        kind: format ? 'format' : 'validation',
        op,
        ...(list
          ? {
              choices: String(literal(args[0]))
                .split(',')
                .map((label) => ({ label })),
            }
          : advanced ? {} : { value: literal(args[0] ?? ''), end: args[1] ? literal(args[1]) : undefined }),
        ...(advanced || {}),
        s: format && attr(el, 'dxfId') !== undefined ? diffs[number(el, 'dxfId')] : undefined,
        priority: format && number(el, 'priority') > 0 ? number(el, 'priority') : undefined,
        stop: format && yes(el, 'stopIfTrue') ? true : undefined,
      })
      if (!data.success) {
        notes.add('An unsupported rule was skipped.')
        return
      }
      if (list) {
        const a = rect(target),
          table = tables.find((t) => {
            const b = rect(t.range)
            return a.c === a.d && a.c >= b.c && a.c <= b.d && a.r === b.r + Number(t.header !== false) && a.b === b.b
          })
        if (table) {
          const k = col(a.c)
          table.types![k] = args[0] === '"TRUE,FALSE"' ? 'checkbox' : 'choice'
          ;(table.choices ??= {})[k] = data.data.choices!
          return
        }
      }
      if (data.data.stops?.some((v) => v.type === 'formula') || data.data.bar?.min.type === 'formula' || data.data.bar?.max.type === 'formula')
        notes.add('Formula-based scale and bar thresholds are kept for Excel.')
      if (!list && String(data.data.value).startsWith('=')) notes.add('Formula-based rule thresholds are preserved but evaluated as text.')
      items.push({ type: 'rule', id: newId(), in: p.id, at: 'a0', ...data.data })
    }
    const targets = (s: string) => s.trim().split(/\s+/).slice(0, 10000)
    for (const el of kids(root, 'conditionalFormatting'))
      for (const entry of kids(el, 'cfRule')) for (const target of targets(attr(el, 'sqref') ?? '')) rule(entry, target, true)
    for (const [entry, refs] of standalone) for (const target of targets(refs)) rule(entry, target, true)
    for (const el of kids(kid(root, 'dataValidations'), 'dataValidation'))
      for (const target of (attr(el, 'sqref') ?? '').split(' ')) rule(el, target, false)
    for (const d of kids(root, 'drawing')) {
      const file = resolve(local, d),
        drawing = relationships(file)
      for (const anchor of kids(xml(file))) {
        const raw = xml(resolve(drawing, every(anchor, 'chart')[0])),
          chart = raw && readChart(raw, anchor, p.id, notes)
        if (chart) items.push(chart)
        else if (kid(anchor, 'pic')) notes.add('Pictures in Excel sheets were omitted.')
        else notes.add('An unsupported chart or drawing object was skipped.')
      }
    }
    if (kids(kid(root, 'extLst')).some((node) => !handledExtension(node))) notes.add('Unsupported Excel worksheet extensions were omitted.')
  })
  for (const name of kids(kid(book, 'definedNames'))) {
    const key = attr(name, 'name')
    if (key === '_xlnm.Print_Area' || key === '_xlnm.Print_Titles') {
      const page = tabs[number(name, 'localSheetId', -1)],
        value = text(name).slice(0, 16000),
        refs = value.match(/(?:'(?:[^']|'')+'|[^!,]+)![^,]+/g)?.map((s) => s.slice(s.lastIndexOf('!') + 1).replaceAll('$', '')) ?? []
      const data = printSchema.safeParse(key === '_xlnm.Print_Area'
        ? { area: refs }
        : { repeatRows: refs.find((s) => /^\d+:\d+$/.test(s)) })
      if (page && data.success && (data.data.area?.length || data.data.repeatRows)) page.print = { ...page.print, ...data.data }
      if (!page || !data.success || !refs.length || (key === '_xlnm.Print_Titles' && refs.some((r) => !/^\d+:\d+$/.test(r))))
        notes.add('Unsupported print areas or titles were omitted.')
      continue
    }
    if (key === '_hyperflow_locale') {
      const page = tabs[number(name, 'localSheetId')],
        locale = schema.sheet.shape.locale.safeParse(text(name).replaceAll('"', ''))
      if (page && locale.success) page.locale = locale.data
      continue
    }
    const match = text(name).match(/^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/),
      sheet = match && items.find((i) => i.type === 'sheet' && i.name === (match[1]?.replaceAll("''", "'") ?? match[2]))
    const data = schema.name.safeParse({ name: attr(name, 'name'), range: match?.[3].replaceAll('$', '') })
    if (sheet && data.success) items.push({ id: newId(), in: sheet.id, type: 'name', at: 'a0', ...data.data })
    else notes.add('Names outside simple worksheet ranges were omitted.')
  }
  return { items, notes: [...notes] }
}
