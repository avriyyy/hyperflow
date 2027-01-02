import { strFromU8 } from 'fflate'
import type { Reading } from '../../work/files'
import { between, newId, type Item } from '../../work/model'
import { attr as a, kid as k, kids, every, nameOf as tag, parseXml, type Element } from '../../work/xml'
import { unzipOffice } from '../../work/zip'
import { blank, crossReference, face, hang, latex, level, marker, pageSetup, papers, pattern, plain, role, roles, schema, settings, split, type DocRun, type Page, type Style, type Styles, type Table, type TextBlock } from './data'

import { readSources, wordCitation } from './word-sources'
import { cleanName } from './fields'
import { fromOmml } from './omml'
import { citation, citationStyles, sourceFields } from './sources'

const val = (e: Element | undefined, n: string) => a(k(e, n), 'val')
const yes = (e?: Element) => (e ? !['0', 'off', 'false', 'none'].includes(a(e, 'val') ?? '') : undefined)
const mm = (v: number) => Math.round(((v * 25.4) / 1440) * 100) / 100
const hex = (v?: string) => (v && /^[a-f0-9]{6}$/i.test(v) ? '#' + v.toLowerCase() : undefined)
const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
function align(v?: string): Style['align'] {
  return v === 'center'
    ? 'center'
    : v === 'right' || v === 'end'
      ? 'right'
      : v === 'left' || v === 'start'
        ? 'left'
        : v === 'both' || v === 'distribute'
          ? 'justify'
          : undefined
}
const asName = (value: string) => {
  const n = value
      .replace(/[^\p{L}\d _.-]/gu, '')
      .trim()
      .slice(0, 48),
    s = n.toLowerCase().replaceAll(' ', '')
  return s === 'normal' || s === 'bodytext'
    ? 'body'
    : s === 'listparagraph'
      ? 'list'
      : Object.hasOwn(roles, s)
        ? s
        : ['constructor', 'prototype', '__proto__', ''].includes(n)
          ? 'Paragraph'
          : n
}
function paragraph(pr?: Element, type: Style = {}): Style {
  const sp = k(pr, 'spacing'),
    ind = k(pr, 'ind'),
    rule = a(sp, 'lineRule') ?? 'auto',
    // Newer files say start and end.
    left = a(ind, 'left') ?? a(ind, 'start'),
    right = a(ind, 'right') ?? a(ind, 'end')
  const amount = Number(a(sp, 'line'))
  const line = rule === 'auto' ? amount / 240 : undefined
  const lineHeight = !Number.isFinite(amount) ? undefined : rule === 'exact' || rule === 'atLeast' ? { rule, points: Math.max(0, amount / 20) } as const : null
  const list = k(pr, 'tabs') ? kids(k(pr, 'tabs')) : undefined
  const tabs = list && [
    ...(type.tabs ?? []).filter((v) => !list.some((t) => Math.abs(mm(Number(a(t, 'pos'))) - v.at) < 0.1)),
    ...list.filter((t) => ['left', 'start', 'center', 'right', 'end', 'decimal'].includes(a(t, 'val') ?? '') && Number(a(t, 'pos')) >= 0).map((t) => {
      const how = a(t, 'val')!
      return clean({
        at: mm(Number(a(t, 'pos'))),
        align: how === 'center' ? ('center' as const) : ['right', 'end', 'decimal'].includes(how) ? ('right' as const) : undefined,
        dots: ['dot', 'middleDot', 'hyphen', 'underscore'].includes(a(t, 'leader') ?? '') || undefined,
      })
    }),
  ].sort((x, y) => x.at - y.at).slice(0, 20)
  return clean({
    before: a(sp, 'before') ? Math.max(0, Number(a(sp, 'before')) / 20) : undefined,
    after: a(sp, 'after') ? Math.max(0, Number(a(sp, 'after')) / 20) : undefined,
    line: line ? Math.round(Math.max(0.5, Math.min(12, line)) * 1000) / 1000 : undefined,
    lineHeight,
    tabs,
    align: align(val(pr, 'jc')),
    left: left ? Math.max(0, mm(Number(left))) : undefined,
    right: right ? Math.max(0, mm(Number(right))) : undefined,
    first: a(ind, 'firstLine') || a(ind, 'hanging') ? mm(Number(a(ind, 'firstLine') ?? 0)) || 0 - mm(Number(a(ind, 'hanging') ?? 0)) : undefined,
    keep: yes(k(pr, 'keepNext')),
    widow: yes(k(pr, 'widowControl')),
    contextual: yes(k(pr, 'contextualSpacing')),
    pageBreak: yes(k(pr, 'pageBreakBefore')),
  })
}
export async function readWord(bytes: Uint8Array, r: Reading) {
  const notes = new Set<string>()
  const zip = unzipOffice(bytes, 'Word', 100_000_000, (name) => name.startsWith('word/') || /^customXml\/item\d+\.xml$/.test(name))
  const xml = (path: string) => (zip['word/' + path] ? parseXml(strFromU8(zip['word/' + path])) : undefined)
  const document = xml('document.xml'),
    body = k(document, 'document', 'body')
  if (!body) throw Error('There is no document in this Word file.')
  const items = blank().slice(0, 2),
    { page, styles } = split(items)
  let at = 'a1'
  const append = (type: string, fields: object) => {
    const item = { id: newId(), at: (at = between(at)), type, ...clean(fields) }
    items.push(item)
    return item
  }
  const relationships = (path: string) =>
    new Map(every(xml('_rels/' + path + '.rels'), 'Relationship').map((v) => [a(v, 'Id'), a(v, 'Target')?.replace(/^\/word\//, '')]))
  const rels = relationships('document.xml'),
    theme = xml(rels.get('rIdTheme') ?? 'theme/theme1.xml')
  const major = a(k(every(theme, 'majorFont')[0], 'latin'), 'typeface'),
    minor = a(k(every(theme, 'minorFont')[0], 'latin'), 'typeface')
  const numbering = xml('numbering.xml'),
    abstracts = new Map(every(numbering, 'abstractNum').map((v) => [a(v, 'abstractNumId'), v])),
    nums = new Map(every(numbering, 'num').map((v) => [a(v, 'numId'), v]))
  const tokens: Record<string, string> = { decimal: '{1}', decimalZero: '{01}', upperLetter: '{A}', lowerLetter: '{a}', upperRoman: '{I}', lowerRoman: '{i}' }
  const counters = new Map<string, number[]>()
  function numberingAt(pr?: Element) {
    const num = k(pr, 'numPr'),
      id = val(num, 'numId'),
      l = Number(val(num, 'ilvl') ?? 0)
    if (!id || id === '0') return
    const n = nums.get(id),
      abs = abstracts.get(val(n, 'abstractNumId')),
      lvl =
        k(
          kids(n, 'lvlOverride').find((v) => Number(a(v, 'ilvl')) === l),
          'lvl',
        ) ?? kids(abs, 'lvl').find((v) => Number(a(v, 'ilvl')) === l)
    const bullet = val(lvl, 'numFmt') === 'bullet',
      sign = (val(lvl, 'lvlText') ?? '').trim(),
      suffix = val(lvl, 'suff') === 'space' ? 'space' : val(lvl, 'suff') === 'nothing' ? 'nothing' : 'tab'
    const levelOf = (i: number) =>
      k(kids(n, 'lvlOverride').find((v) => Number(a(v, 'ilvl')) === i), 'lvl') ?? kids(abs, 'lvl').find((v) => Number(a(v, 'ilvl')) === i)
    const pattern = bullet
      ? // Symbol and Wingdings keep their signs where other fonts have none.
        (({ '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf02d': '-', o: '○' }) as Record<string, string>)[sign] ?? (/^[\ue000-\uf8ff]?$/.test(sign) ? '•' : sign)
      : sign.replace(/%(\d)/g, (_, i) => yes(k(lvl, 'isLgl')) ? '{1}' : tokens[val(levelOf(Number(i) - 1), 'numFmt') ?? 'decimal'] ?? '{1}').slice(0, 40)
    // Counts as Word does. Called once for each paragraph, in order.
    const count = () => {
      const counts = counters.get(id) ?? []
      counters.set(id, counts)
      const from = (i: number) => Number(val(kids(n, 'lvlOverride').find((v) => Number(a(v, 'ilvl')) === i), 'startOverride') ?? val(levelOf(i), 'start') ?? 1)
      for (let i = l + 1; i < counts.length; i++) {
        const restart = Number(val(levelOf(i), 'lvlRestart') ?? i)
        if (restart && l < restart) delete counts[i]
      }
      for (let i = 0; i < l; i++) counts[i] ??= from(i)
      return (counts[l] = counts[l] === undefined ? from(l) : counts[l] + 1)
    }
    const { left, first, tabs } = paragraph(k(lvl, 'pPr'))
    return { suffix: suffix as NonNullable<Style['suffix']>, list: bullet ? ('bullet' as const) : ('number' as const), level: Math.max(0, Math.min(8, l)), pattern, count, ind: clean({ left, first, tabs }) }
  }
  // The number of a heading, by the short names there are for the usual ones.
  function headingNumber(depth: number, pattern: string): Style {
    const usual = { decimal: Array(depth).fill('{1}').join('.'), chapter: 'BAB {I}', alpha: '{A}.', roman: '{I}.', number: '{1}.' }
    const found = Object.entries(usual).find(([, v]) => v === pattern)?.[0] as Style['numbering']
    return !pattern ? { numbering: 'none' } : found ? { numbering: found } : { numbering: 'number', marker: pattern }
  }
  function marks(pr?: Element): Partial<DocRun> {
    const fonts = k(pr, 'rFonts'),
      theme = a(fonts, 'asciiTheme') ?? a(fonts, 'hAnsiTheme'),
      up = val(pr, 'vertAlign')
    const font =
      a(fonts, 'ascii') ?? a(fonts, 'hAnsi') ?? (theme?.startsWith('major') ? major : theme?.startsWith('minor') ? minor : undefined)
    const size = Number(val(pr, 'sz')) / 2
    return clean({
      font: font?.slice(0, 80),
      size: size || undefined,
      bold: yes(k(pr, 'b')),
      italic: yes(k(pr, 'i')),
      underline: yes(k(pr, 'u')),
      strike: yes(k(pr, 'strike')),
      color: hex(val(pr, 'color')),
      mark: hex(a(k(pr, 'shd'), 'fill')),
      up: up === 'superscript' ? ('super' as const) : up === 'subscript' ? ('sub' as const) : undefined,
    })
  }
  function style(pr?: Element, rpr?: Element, from: Style = {}) {
    const { font, size, bold, italic, color } = marks(rpr)
    return clean({ ...paragraph(pr, { ...from, ...clean({ font, size }) }), font, size, weight: bold == null ? undefined : bold ? 700 : 400, italic, color })
  }
  const sheet = xml('styles.xml'),
    defaults = every(sheet, 'docDefaults')[0],
    defaultPr = k(defaults, 'rPrDefault', 'rPr')
  const normal = style(k(defaults, 'pPrDefault', 'pPr'), defaultPr)
  const defs = new Map(kids(k(sheet, 'styles'), 'style').map((s) => [a(s, 'styleId')!, s]))
  const names = new Map<string, string>(),
    cache = new Map<string, Style>()
  const byName: Record<string, Style> = Object.create(null)
  function resolve(id: string, depth = 0): Style {
    if (cache.has(id)) return cache.get(id)!
    const s = defs.get(id)
    if (!s || depth > 30) return normal
    const pr = k(s, 'pPr'),
      d = Number(val(pr, 'outlineLvl')),
      label = asName(val(s, 'name') ?? id),
      name = label !== 'appendix' && d >= 0 && d < 4 ? 'heading' + (d + 1) : label
    names.set(id, name)
    const parent = val(s, 'basedOn'),
      above = parent ? resolve(parent, depth + 1) : normal,
      num = numberingAt(pr),
      f = { ...above, ...num?.ind, ...style(pr, k(s, 'rPr'), above) }
    if (level(name) && name !== 'appendix') {
      if (num) Object.assign(f, headingNumber(level(name), num.pattern), { suffix: num.suffix })
      else if (val(k(pr, 'numPr'), 'numId') === '0') f.numbering = 'none'
    }
    cache.set(id, f)
    return f
  }
  for (const [id, s] of defs)
    if (a(s, 'type') === 'paragraph') {
      const f = resolve(id)
      byName[names.get(id)!] = f
      if (a(s, 'default') === '1') byName.body = f
    }
  byName.body ??= normal
  // Word writes in black unless it is told otherwise.
  if (!byName.body.color) byName.body = { ...byName.body, color: '#000000' }
  styles.names = byName
  page.language = val(defaultPr, 'lang') ?? val(k(defs.get('Normal'), 'rPr'), 'lang') ?? 'en-US'
  const tabStop = Number(val(k(xml('settings.xml'), 'settings'), 'defaultTabStop'))
  if (tabStop >= 60 && tabStop !== 720) page.tab = mm(tabStop)
  // What a paragraph gets from its style or one that this is based on.
  function inherited<T>(id: string, get: (pr?: Element) => T | undefined, depth = 0): T | undefined {
    const s = defs.get(id)
    if (!s || depth > 30) return undefined
    const parent = val(s, 'basedOn')
    return get(k(s, 'pPr')) ?? (parent ? inherited(parent, get, depth + 1) : undefined)
  }
  const sections = every(body, 'sectPr')
  const variables = new Map(every(xml('settings.xml'), 'docVar').map((v) => [a(v, 'name'), a(v, 'val')]))
  const visibility = variables.get('HyperflowShowPageNumbers')
  const storedStyle = citationStyles.find((style) => style === variables.get('HyperflowCitationStyle'))
  if (storedStyle) page.citationStyle = storedStyle
  function stored(name: string): unknown {
    try { return JSON.parse(variables.get(name) ?? 'null') } catch { return undefined }
  }
  const sourceIds = new Map<string, string>()
  const savedSources = stored('HyperflowSources')
  if (Array.isArray(savedSources)) for (const value of savedSources.slice(0, 5000)) {
    if (!value || typeof value !== 'object' || typeof value.id !== 'string' || sourceIds.has(value.id)) continue
    const { id, type: _, at: __, in: ___, ...source } = value
    const parsed = sourceFields.safeParse(source)
    if (parsed.success) sourceIds.set(id, append('source', parsed.data).id)
  }
  const wordSourceIds = new Map<string, string>()
  for (const path of Object.keys(zip)) {
    if (!/^customXml\/item\d+\.xml$/.test(path)) continue
    const record = readSources(strFromU8(zip[path]))
    if (!record) continue
    if (!page.citationStyle && record.style) page.citationStyle = record.style
    for (const { id, source } of record.sources.slice(0, 5000)) {
      if (wordSourceIds.has(id)) continue
      const own = /^hfSource(\d+)$/.exec(id)
      const known = own && Array.isArray(savedSources) ? sourceIds.get(savedSources[Number(own[1]) - 1]?.id) : undefined
      wordSourceIds.set(id, known ?? append('source', source).id)
    }
  }
  function readGeometry(sect: Element | undefined, page: Partial<Page>, index: number) {
    const sz = k(sect, 'pgSz'),
      mar = k(sect, 'pgMar'),
      cols = k(sect, 'cols'),
      number = k(sect, 'pgNumType')
    if (sz) {
      const w = mm(Number(a(sz, 'w'))),
        h = mm(Number(a(sz, 'h')))
      page.landscape = a(sz, 'orient') === 'landscape' || w > h
      const [width, height] = page.landscape ? [h, w] : [w, h]
      const match = Object.entries(papers).find(([, v]) => Math.abs(v[0] - width) < 0.3 && Math.abs(v[1] - height) < 0.3)
      if (match) page.paper = match[0] as Page['paper']
      else if (width && height) Object.assign(page, { paper: 'custom', width, height })
    }
    for (const key of ['top', 'right', 'bottom', 'left'] as const) if (a(mar, key)) page[key] = mm(Math.abs(Number(a(mar, key))))
    page.columns = Math.max(1, Math.min(8, Number(a(cols, 'num') ?? 1)))
    if (a(cols, 'space')) page.gap = mm(Number(a(cols, 'space')))
    page.differentFirst = yes(k(sect, 'titlePg')) ?? false
    if (a(number, 'start')) page.start = Number(a(number, 'start'))
    const fmt = a(number, 'fmt')
    if (fmt && ['decimal', 'upperRoman', 'lowerRoman', 'upperLetter', 'lowerLetter'].includes(fmt)) page.numbers = fmt as Page['numbers']
    if (visibility?.[index] === '0') page.showNumbers = false
    else if (visibility) page.showNumbers = true
  }
  readGeometry(sections[0], page, 0)
  const targets = new Map<string, string>()
  const referenceRuns: DocRun[] = []
  function capture(el: Element, id: string) {
    for (const book of every(el, 'bookmarkStart')) {
      const name = a(book, 'name')
      if (name) {
        targets.set(name, id)
        if (/^hf\d+[tne]$/.test(name)) targets.set(name.slice(0, -1), id)
      }
    }
  }
  function referenceRun(value: unknown) {
    const parsed = crossReference.safeParse(value)
    if (!parsed.success) return undefined
    const run: DocRun = { text: '\uFFFC', reference: parsed.data }
    referenceRuns.push(run)
    return run
  }
  function instruction(el: Element) {
    return [...every(el, 'fldSimple').map((v) => a(v, 'instr')), every(el, 'instrText').map((v) => v.textContent).join('')]
      .filter(Boolean).join(' ')
  }
  // A content control of Word that asks for words is a field here.
  function fieldName(sdt: Element) {
    const pr = k(sdt, 'sdtPr')
    if (kids(pr).some((v) => ['picture', 'checkbox', 'docPartObj', 'docPartList', 'citation', 'bibliography', 'group', 'repeatingSection', 'equation'].includes(tag(v)))) return ''
    return cleanName(val(pr, 'alias') ?? '')
  }
  function nameRuns(rs: DocRun[], from: number, name: string, sdt: Element) {
    const own = rs.splice(from)
    if (own.some((r) => r.citation || r.equation || r.reference)) return void rs.push(...own)
    const waits = yes(k(sdt, 'sdtPr', 'showingPlcHdr'))
    if (own.length && !waits && plain(own).trim()) return void rs.push(...own.map((r) => ({ ...r, field: name })))
    // The gray is the one Word gives to its own hints.
    const { color: _, text: __, field: ___, ...look } = own[0] ?? {}
    rs.push({ ...look, text: '{{' + name + '}}' })
  }
  function readRuns(el: Element) {
    const rs: DocRun[] = []
    function children(v: Element, link?: string) {
      const list = kids(v)
      for (let i = 0; i < list.length; i++) {
        if (a(k(list[i], 'fldChar'), 'fldCharType') === 'begin') {
          let end = i + 1, depth = 1
          while (end < list.length) {
            const type = a(k(list[end], 'fldChar'), 'fldCharType')
            if (type === 'begin') depth++
            if (type === 'end' && !--depth) break
            end++
          }
          const code = list.slice(i + 1, end).flatMap((item) => kids(item, 'instrText')).map((v) => v.textContent).join('')
          const cite = wordCitation(code, wordSourceIds)
          if (cite) {
            rs.push({ text: '\uFFFC', citation: cite })
            i = end
            continue
          }
        }
        walk(list[i], link)
      }
    }
    function walk(v: Element, link?: string) {
      const n = tag(v)
      if (['del', 'moveFrom', 'pPr', 'rPr', 'drawing', 'pict', 'instrText', 'tblPr'].includes(n)) return
      if (n === 'oMath') {
        const parsed = latex.safeParse(fromOmml(v))
        if (parsed.success) rs.push({ text: '\uFFFC', equation: parsed.data })
        else notes.add('An unsupported Word equation was skipped.')
        return
      }
      if (n === 'sdt') {
        const control = val(k(v, 'sdtPr'), 'tag')
        if (control?.startsWith('HyperflowReference')) {
          const run = referenceRun(stored(control))
          if (run) { rs.push(run); return }
        }
        if (control?.startsWith('HyperflowCitation')) {
          const saved = citation.safeParse(stored(control))
          if (saved.success) {
            rs.push({ text: '\uFFFC', citation: { ...saved.data, sources: saved.data.sources.map((s) => ({ ...s, id: sourceIds.get(s.id) ?? s.id })) } })
            return
          }
        }
        const name = control?.startsWith('Hyperflow') ? '' : fieldName(v)
        if (name) {
          const from = rs.length
          children(v, link)
          nameRuns(rs, from, name, v)
          return
        }
      }
      if (n === 'fldSimple') {
        if (/^\s*SEQ\s+Hyperflow(?:Chapter|Appendix)\s+\\h\b/i.test(a(v, 'instr') ?? '')) return
        const cite = wordCitation(a(v, 'instr') ?? '', wordSourceIds)
        if (cite) { rs.push({ text: '\uFFFC', citation: cite }); return }
        const match = /\b(PAGEREF|REF)\s+([\w-]{1,64})/i.exec(a(v, 'instr') ?? '')
        if (match) {
          const run = referenceRun({ id: match[2], format: /^PAGEREF$/i.test(match[1]) ? 'page' : 'label' })
          if (run) { rs.push(run); return }
        }
      }
      if (n === 'hyperlink') {
        const ref = rels.get(a(v, 'id')) ?? (a(v, 'anchor') ? '#' + a(v, 'anchor') : '')
        if (/^(https?:|mailto:|#)/i.test(ref)) link = ref.replace(/^HTTPS?:/i, (x) => x.toLowerCase())
      }
      if (n === 'r') {
        const pr = k(v, 'rPr'),
          s = defs.get(val(pr, 'rStyle') ?? '')
        const text = kids(v)
          .map((c) =>
            tag(c) === 't'
              ? c.textContent
              : tag(c) === 'tab'
                ? '\t'
                : tag(c) === 'br' && a(c, 'type') === 'page'
                  ? '\f'
                  : ['cr', 'br'].includes(tag(c))
                    ? '\n'
                  : '',
          )
          .join('')
        if (text) rs.push(clean({ text, ...marks(k(s, 'rPr')), ...marks(pr), link }))
        return
      }
      children(v, link)
    }
    walk(el)
    return rs
  }
  const saved = new Map<string, string>()
  async function pictures(el: Element, links: ReturnType<typeof relationships>, geometry: Partial<Page>, header = false, first = false) {
    for (const d of every(el, 'drawing')) {
      const anchor = k(d, 'anchor'),
        frame = anchor ?? k(d, 'inline'),
        extent = k(frame, 'extent'),
        path = links.get(a(every(d, 'blip')[0], 'embed'))
      if (!path || !zip['word/' + path]) {
        notes.add('A linked or unavailable image was skipped.')
        continue
      }
      let picture = saved.get(path)
      if (!picture)
        try {
          picture = await r.keep(zip['word/' + path])
          saved.set(path, picture)
        } catch {
          notes.add('An unsupported image could not be stored.')
          continue
        }
      const width = Number(a(extent, 'cx')) / 36000 || 25,
        height = Number(a(extent, 'cy')) / 36000 || width
      function pos(axis: string) {
        const v = k(frame, 'position' + axis),
          mode = a(v, 'relativeFrom'),
          align = k(v, 'align')?.textContent
        const pg = settings(geometry as Page), horizontal = axis === 'H'
        const margin = ['margin', 'column', 'character'].includes(mode ?? '')
        const start = margin ? horizontal ? pg.left : pg.top : 0
        const end = margin ? horizontal ? pg.right : pg.bottom : 0
        const size = horizontal ? width : height
        const space = (horizontal ? pg.w : pg.h) * 25.4 / 96 - size - start - end
        return (
          start +
          (align === 'right' || align === 'bottom'
            ? space
            : align === 'center'
              ? space / 2
              : Number(k(v, 'posOffset')?.textContent ?? 0) / 36000)
        )
      }
      const wrap = anchor && (k(anchor, 'wrapSquare') || k(anchor, 'wrapTight') || k(anchor, 'wrapThrough')),
        // Words stay above and below it, so it has a line of its own.
        alone = anchor && !header && k(anchor, 'wrapTopAndBottom')
      const vertical = a(k(frame, 'positionV'), 'relativeFrom'),
        along = !header && ['paragraph', 'line'].includes(vertical ?? '')
      const fixed =
        header || (anchor && !wrap)
          ? along
            ? clean({ x: pos('H'), y: pos('V'), from: 'paragraph' as const, flow: alone ? true : undefined })
            : clean({ x: pos('H'), y: pos('V'), page: header ? 1 : undefined, repeat: header && !first ? true : undefined, follow: header ? undefined : true, flow: alone ? true : undefined })
          : undefined
      const src = every(d, 'srcRect')[0],
        edge = (key: string) => Number(a(src, key) ?? 0) / 1e5 || undefined
      const crop = clean({ left: edge('l'), top: edge('t'), right: edge('r'), bottom: edge('b') })
      append('image', {
        picture,
        width,
        height,
        alt: a(k(frame, 'docPr'), 'descr')?.slice(0, 500) || undefined,
        fixed,
        crop: Object.keys(crop).length ? crop : undefined,
        wrap:
          wrap && !fixed ? (k(frame, 'positionH', 'align')?.textContent === 'right' || pos('H') > 90 ? 'right' : 'left') : undefined,
        align: !anchor ? align(val(k(el, 'pPr'), 'jc')) : undefined,
      })
    }
  }
  async function readBands(sect: Element | undefined, page: Partial<Page>, includePictures: boolean) {
    const mar = k(sect, 'pgMar')
    for (const ref of kids(sect).filter((v) => ['headerReference', 'footerReference'].includes(tag(v)))) {
      const path = rels.get(a(ref, 'id')),
        first = a(ref, 'type') === 'first',
        header = tag(ref) === 'headerReference'
      if (a(ref, 'type') === 'even') {
        notes.add('Even pages use the default running text.')
        continue
      }
      if (!path) continue
      const part = xml(path),
        root = kids(part)[0]
      if (!root) continue
      if (includePictures) await pictures(root, relationships(path), page, true, first)
      const band: Page['header'] = {},
        key = first ? (header ? 'firstHeader' : 'firstFooter') : header ? 'header' : 'footer'
      const distance = a(mar, header ? 'header' : 'footer')
      if (distance) band.distance = mm(Number(distance))
      for (const para of every(root, 'p')) {
        const f = marks(every(para, 'rPr')[0])
        Object.assign(band, clean({ size: f.size, font: f.font, color: f.color }))
        let str = '',
          inside = false
        function field(s: string) {
          return /\bSTYLEREF\s+(?:1|"Heading 1")/i.test(s) ? '{chapter}' : /\bNUMPAGES\b/i.test(s) ? '{pages}' : /\bPAGE\b/i.test(s) ? '{page}' : ''
        }
        function scan(v: Element) {
          if (tag(v) === 'fldSimple') {
            str += field(a(v, 'instr') ?? '')
            return
          }
          if (tag(v) === 'fldChar') inside = a(v, 'fldCharType') !== 'end'
          if (tag(v) === 'instrText') str += field(v.textContent ?? '')
          if (!inside && tag(v) === 't') str += v.textContent
          if (tag(v) === 'tab' && v.parentNode?.nodeName.endsWith(':r')) str += '\t'
          kids(v).forEach(scan)
        }
        scan(para)
        const parts = str.split('\t')
        parts.forEach((s, i) => {
          const position = align(val(k(para, 'pPr'), 'jc'))
          const side =
            parts.length === 1
              ? position === 'center' || position === 'right'
                ? position
                : 'left'
              : i === 0
                ? 'left'
                : i === 1
                  ? 'center'
                  : 'right'
          if (s) band[side] = [band[side], s].filter(Boolean).join('\n').slice(0, 500)
        })
      }
      page[key] = band
    }
  }
  await readBands(sections[0], page, true)
  // What a cell says, line by line. Word wraps lines in controls and puts tables inside tables;
  // the rows of those are lines here, with a tab between the cells.
  function linesOf(box: Element, depth = 0): DocRun[][] {
    return kids(box).flatMap((el) => {
      if (tag(el) === 'p') return [readRuns(el)]
      if (tag(el) === 'tbl') {
        notes.add('A table inside a table became lines of text.')
        if (depth > 7) return []
        return kids(el, 'tr').map((tr) =>
          kids(tr, 'tc').flatMap((tc, i) => [...(i ? [{ text: '\t' }] : []), ...linesOf(tc, depth + 1).flatMap((line, n) => [...(n && line.length ? [{ text: ' ' }] : []), ...line])]),
        )
      }
      if (!['sdt', 'sdtContent', 'ins', 'moveTo', 'customXml'].includes(tag(el))) return []
      const lines = linesOf(el, depth), name = tag(el) === 'sdt' ? fieldName(el) : ''
      if (name && lines.length === 1 && !lines[0].some((r) => r.field || r.text.includes('{{'))) nameRuns(lines[0], 0, name, el)
      return lines
    })
  }
  function readTable(el: Element) {
    const pr = k(el, 'tblPr')
    function tableProperty(name: string) {
      let style = val(pr, 'tblStyle')
      for (let depth = 0; style && depth < 30; depth++) {
        const definition = defs.get(style), property = k(definition, 'tblPr', name)
        if (property) return property
        style = val(definition, 'basedOn')
      }
    }
    const borders = k(pr, 'tblBorders') ?? tableProperty('tblBorders')
    const border = kids(borders).find((edge) => !['nil', 'none'].includes(a(edge, 'val') ?? ''))
    const widths = kids(k(el, 'tblGrid'), 'gridCol').map((c) => Math.max(1, mm(Number(a(c, 'w') ?? 1000))))
    const rows: Table['rows'] = [],
      merged = new Map<number, Table['rows'][number][number]>()
    for (const tr of kids(el, 'tr')) {
      const row: Table['rows'][number] = []
      let col = 0
      for (const tc of kids(tr, 'tc')) {
        const cp = k(tc, 'tcPr'),
          span = Math.max(1, Number(val(cp, 'gridSpan') ?? 1)),
          v = k(cp, 'vMerge'),
          up = merged.get(col)
        if (v && a(v, 'val') !== 'restart' && up) up.rows = (up.rows ?? 1) + 1
        else {
          const runs = linesOf(tc).flatMap((line, i) => [...(i ? [{ text: '\n' }] : []), ...line])
          const cell = clean({
            runs,
            span: span > 1 ? span : undefined,
            fill: hex(a(k(cp, 'shd'), 'fill')),
            align: align(val(k(tc, 'p', 'pPr'), 'jc')),
          })
          row.push(cell)
          if (v) merged.set(col, cell)
          else merged.delete(col)
        }
        col += span
      }
      rows.push(row)
      if (!widths.length) widths.push(...Array(col).fill(150 / col))
    }
    if (!rows.length) return
    if (val(pr, 'tblCaption') === 'Signature') {
      const signers = rows[0].map((c) => {
        const lines = plain(c.runs).split('\n'),
          [place, date] = lines[0].split(', ')
        return clean({ name: lines.at(-1), role: lines[1], place, date })
      })
      append('signature', { signers, space: Math.max(0, (plain(rows[0][0].runs).split('\n').length - 4) * 5) })
      return
    }
    const margins = k(pr, 'tblCellMar') ?? tableProperty('tblCellMar')
    const margin = (edge: string, fallback = 0) => {
      const value = a(k(margins, edge), 'w') ?? a(k(margins, edge === 'left' ? 'start' : edge === 'right' ? 'end' : edge), 'w')
      return value === undefined ? fallback : mm(Number(value))
    }
    const data = clean({
      rows,
      program: val(pr, 'tblCaption') === 'HyperflowCode' ? true : undefined,
      cellMargins: { top: margin('top'), bottom: margin('bottom'), left: margin('left', mm(108)), right: margin('right', mm(108)) },
      widths,
      header: yes(k(el, 'tr', 'trPr', 'tblHeader')),
      border: hex(a(border, 'color')),
      stroke: !border ? 0 : a(border, 'sz') ? Number(a(border, 'sz')) / 8 : undefined,
    })
    if (schema.table.safeParse(data).success && JSON.stringify(data).length < 395000) append('table', data)
    else {
      notes.add('An oversized or complex table became paragraphs.')
      for (const row of rows) append('text', { runs: [{ text: row.map((c) => plain(c.runs)).join('\t') }] })
    }
  }
  const footnotes = new Map(every(xml('footnotes.xml'), 'footnote').map((v) => [a(v, 'id'), v]))
  let section = 0
  let pendingTableCaption: { para: Element; text: string; mode?: 'chapter' | 'document' }
    | undefined
  let current: Partial<Page> = page
  const counts: number[] = [], lists: number[] = []
  function readList(code: string) {
    const kind = /\\c\s+"?(Figure|Gambar|Table|Tabel)\b/i.exec(code)?.[1].toLowerCase()
    append('toc', {
      depth: Math.min(4, Number(code.match(/1-(\d)/)?.[1] ?? 4)),
      list: kind ? ['figure', 'gambar'].includes(kind) ? 'figures' : 'tables' : undefined,
      dots: /\\p\s+" "/.test(code) ? false : true,
    })
  }
  async function visit(parent: Element) {
    for (const el of kids(parent)) {
      if (tag(el) === 'sdt' && val(k(el, 'sdtPr'), 'tag') === 'HyperflowList') {
        readList(instruction(el))
        continue
      }
      if (tag(el) === 'sdt' && (val(k(el, 'sdtPr'), 'tag') === 'HyperflowBibliography' || /\bBIBLIOGRAPHY\b/i.test(instruction(el))) && (sourceIds.size || wordSourceIds.size)) {
        append('bibliography', {})
        continue
      }
      if (['sdt', 'sdtContent', 'ins', 'moveTo', 'customXml'].includes(tag(el))) {
        const name = tag(el) === 'sdt' ? fieldName(el) : '', from = items.length
        await visit(el)
        const only = items[from]
        if (name && items.length === from + 1 && only.type === 'text' && !(only.runs as DocRun[]).some((r) => r.field || r.text.includes('{{')))
          nameRuns(only.runs as DocRun[], 0, name, el)
        continue
      }
      if (tag(el) === 'tbl') {
        readTable(el)
        const table = items.at(-1)
        if (table?.type === 'table') {
          capture(el, table.id)
          if (pendingTableCaption) {
            table.caption = pendingTableCaption.text
            if (pendingTableCaption.mode) table.captionNumber = pendingTableCaption.mode
            capture(pendingTableCaption.para, table.id)
          }
        }
        pendingTableCaption = undefined
        continue
      }
      if (tag(el) !== 'p') continue
      const pr = k(el, 'pPr'),
        id = val(pr, 'pStyle') ?? 'Normal',
        name = names.get(id) ?? asName(id),
        look = face(styles as Styles, name),
        rs = readRuns(el),
        mark = rs.length ? undefined : marks(k(pr, 'rPr')),
        fmt: Style = { ...paragraph(pr, { ...look, ...clean({ size: rs[0]?.size, font: rs[0]?.font }) }), ...(mark ? clean({ font: mark.font, size: mark.size }) : {}) },
        ownNumber = val(k(pr, 'numPr'), 'numId'),
        num = numberingAt(pr) ?? (ownNumber === '0' ? undefined : inherited(id, numberingAt))
      const code = instruction(el)
      const sequence = /\bSEQ\s+"?(Figure|Gambar|Table|Tabel|Equation|Persamaan)\b/i.exec(code)
      const mode = sequence ? /\\s\s+1\b/.test(code) ? 'chapter' : 'document' : undefined
      const line = k(pr, 'pBdr', 'bottom'),
        pics = every(el, 'drawing').length
      while (rs[0]?.text.startsWith('\f')) {
        const run = rs[0]
        const leading = /^\f+/.exec(run.text)![0].length
        for (let n = 0; n < leading; n++) append('break', { kind: 'page' })
        run.text = run.text.slice(leading)
        if (!run.text) rs.shift()
      }
      // A page break after the last words starts the next paragraph on a new page.
      let after = 0
      while (rs.at(-1)?.text.endsWith('\f')) {
        const run = rs.at(-1)!
        run.text = run.text.slice(0, -1)
        after++
        if (!run.text) rs.pop()
      }
      const br = every(el, 'br').some((v) => a(v, 'type') === 'page')
      if (pics) await pictures(el, rels, current)
      const refs = every(el, 'footnoteReference')
      let on: string | undefined
      const math = k(el, 'oMathPara') ?? (id === 'HyperflowEquation' ? k(el, 'oMath') : undefined)
      if (/^\s*SEQ\s+Hyperflow(?:Chapter|Appendix)\s+\\h\b/i.test(code)) continue
      if (/\bBIBLIOGRAPHY\b/i.test(code) && wordSourceIds.size) append('bibliography', {})
      else if (math) {
        const parsed = latex.safeParse(fromOmml(math))
        if (parsed.success) {
          const item = append('equation', { latex: parsed.data, numbered: !!sequence || undefined, captionNumber: mode })
          capture(el, item.id)
        } else notes.add('An unsupported Word equation was skipped.')
      } else if (/\bTOC\b/i.test(code)) {
        readList(code)
      } else if (line && !rs.length) append('line', { color: hex(a(line, 'color')), stroke: Number(a(line, 'sz') ?? 8) / 8 })
      else if (name === 'caption') {
        const prev = items.at(-1), next = kids(parent)[kids(parent).indexOf(el) + 1]
        const text = plain(rs).replace(sequence ? /^(?:Figure|Gambar|Table|Tabel|Equation|Persamaan)\s+[A-Z\d]+(?:\.\d+)*\.?\s*/i : /^$/, '').slice(0, 500)
        const table = sequence && /^(table|tabel)$/i.test(sequence[1])
        const captionTarget: Item | undefined = prev && ['image', 'table', 'equation'].includes(prev.type) ? prev : undefined
        if (next && tag(next) === 'tbl' && (table || !captionTarget)) pendingTableCaption = { para: el, text, mode }
        else if (captionTarget) {
          captionTarget.caption = text
          if (mode) captionTarget.captionNumber = mode
          capture(el, captionTarget.id)
        } else append('text', { style: 'caption', runs: rs })
      }
      // A picture beside the words leaves the paragraph it hangs on as high as it was.
      else if (rs.length || (pics && !every(el, 'inline').length && a(k(pr, 'spacing'), 'line') !== '1') || (!pics && !br && !k(pr, 'sectPr') && !refs.length)) {
        const data: Partial<TextBlock> = { runs: rs }
        if (name !== 'body') data.style = name
        const depth = name === 'appendix' ? 0 : level(name)
        if (depth && ownNumber === '0') fmt.numbering = 'none'
        if (depth && num) Object.assign(fmt, headingNumber(depth, num.pattern))
        else if (num && name !== 'appendix') {
          if (name === 'body') data.style = name
          data.list = num.list
          if (num.level) data.level = num.level
          fmt.marker = num.pattern
        }
        if (num && name !== 'appendix') {
          fmt.suffix = num.suffix
          fmt.tabs ??= num.ind.tabs
          // An indent of the paragraph itself comes first, then the one of its number, then its style.
          const place = { ...(num.ind.left === undefined || inherited(id, (v) => (k(v, 'numPr') ? v : undefined)) ? { left: look.left, first: look.first } : num.ind), ...clean({ left: fmt.left, first: fmt.first }) }
          if (!depth) {
            const step = num.level * hang, left = place.left ?? 0, first = place.first ?? 0
            if (first < 0) Object.assign(fmt, !look.left && look.first >= 0 && Math.abs(left - step - hang) < 0.15 && Math.abs(first + hang) < 0.15 ? { left: undefined, first: undefined } : { left, first })
            else Object.assign(fmt, { left, first })
          } else Object.assign(fmt, clean(place))
        }
        if (/^[☐☑] /.test(rs[0]?.text ?? '')) {
          data.list = 'check'
          data.checked = rs[0].text.startsWith('☑')
          rs[0].text = rs[0].text.slice(2)
          if (!rs[0].text) rs.shift()
        }
        // Type that all words share belongs to the paragraph, so its lines are as high as in Word.
        if (rs.length)
          for (const key of ['font', 'size', 'color'] as const) {
            const all = rs[0][key]
            if (all === undefined || rs.some((r) => r[key] !== all)) continue
            Object.assign(fmt, { [key]: all })
            for (const r of rs) delete r[key]
          }
        // Only what differs from its style, so a change of the style still reaches the paragraph.
        for (const [key, value] of Object.entries(fmt))
          if (value === undefined || (!(num && !depth && ['left', 'first'].includes(key)) && JSON.stringify(value) === JSON.stringify(Reflect.get(look, key)))) Reflect.deleteProperty(fmt, key)
        const shown = { type: 'text', id: '', at: '', ...data, format: { ...fmt } } as TextBlock, f = face(styles as Styles, role(shown), fmt)
        if (data.list && data.list !== 'check' && pattern(shown, { ...f, marker: '' }) === fmt.marker) delete fmt.marker
        if (num && num.list === 'number' && name !== 'appendix') {
          // Where our own count would say another number, the paragraph says it.
          const n = num.count(), [c, l] = [counts.slice(), lists.slice()]
          marker(shown, face(styles as Styles, role(shown), fmt), c, l)
          if ((depth ? c[depth - 1] : l[num.level]) !== n && n >= 0 && n < 10000) data.start = n
        }
        marker({ ...shown, start: data.start }, face(styles as Styles, role(shown), fmt), counts, lists)
        if (Object.keys(fmt).length) data.format = fmt
        const item = append('text', data)
        on = item.id
        capture(el, on)
      }
      for (const ref of refs) {
        const foot = footnotes.get(a(ref, 'id'))
        if (foot) append('footnote', { on, runs: readRuns(foot) })
      }
      for (; after; after--) append('break', { kind: 'page' })
      if (k(pr, 'sectPr')) {
        const { start: _, ...previous } = current
        current = previous
        const next = sections[++section]
        readGeometry(next, current, section)
        await readBands(next, current, false)
        const { id: _id, type: _type, at: _at, in: _in, language: _lang, citationStyle: _style, ...fields } = current
        const setup = pageSetup.safeParse(fields)
        append('break', { kind: 'section', setup: setup.success ? setup.data : undefined })
        if (!setup.success) notes.add('Some section settings were outside the supported range.')
        if (val(next, 'type') === 'continuous') notes.add('Continuous sections start on a new page.')

      }
    }
  }
  await visit(body)
  for (const run of referenceRuns) if (run.reference) run.reference.id = targets.get(run.reference.id) ?? run.reference.id
  if (!items.some((i) => i.type === 'text')) append('text', { runs: [] })
  if (every(body, 'del').length || every(body, 'ins').length) notes.add('Tracked changes were accepted.')
  if (every(body, 'pict').length || every(body, 'object').length || every(body, 'txbxContent').length)
    notes.add('Legacy shapes, embedded objects, and text boxes may be missing.')
  if (zip['word/comments.xml']) notes.add('Word comments were omitted.')
  return { items, notes: [...notes] }
}
