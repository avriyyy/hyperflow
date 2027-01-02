import { strToU8, zipSync } from 'fflate'
import type { Writing } from '../../work/files'
import type { Run } from '../../work/kind'
import type { Items } from '../../work/model'
import { escapeXml as e } from '../../work/xml'
import { bibliographyFace, bookReferences, contentsFace, face, grid, indents, isBullet, level, marker, mm, pattern, role, roles, sectionPage, settings, split, type Block, type DocRun, type Style, type Table, type TextBlock } from './data'
import { Layout } from './layout'
import { equation, prepareEquations } from './equations'
import { toOmml } from './omml'
import { spots } from './fields'
import { targetText } from './structure'
import { writeSources } from './word-sources'

const ns = 'http://schemas.openxmlformats.org/',
  rel = ns + 'officeDocument/2006/relationships',
  wml = ns + 'wordprocessingml/2006/main',
  mathNs = ns + 'officeDocument/2006/math'
const attrs =
  'xmlns:w="' +
  wml +
  '" xmlns:m="' + mathNs +
  '" xmlns:r="' +
  rel +
  '" xmlns:wp="' +
  ns +
  'drawingml/2006/wordprocessingDrawing" xmlns:a="' +
  ns +
  'drawingml/2006/main" xmlns:pic="' +
  ns +
  'drawingml/2006/picture"'
const tw = (mm: number) => Math.round((mm * 1440) / 25.4),
  round = Math.round
const val = (k: string, v: unknown) => (v == null ? '' : '<w:' + k + ' w:val="' + e(v) + '"/>')
const tag = (k: string, inside: string) => '<w:' + k + '>' + inside + '</w:' + k + '>'
const toggle = (k: string, v?: boolean) => val(k, v == null ? null : v ? 1 : 0)
const sid = (key: string) => (key === 'body' ? 'Normal' : key.charAt(0).toUpperCase() + key.slice(1))
const text = (s: string) => '<w:t xml:space="preserve">' + e(s) + '</w:t>'
const fieldChar = (type: string) => tag('r', '<w:fldChar w:fldCharType="' + type + '"/>')
const fieldContent = (s: string, xml: string) => '<w:fldSimple w:instr=" ' + e(s) + ' ">' + xml + '</w:fldSimple>'
const field = (s: string, v = '1') => fieldContent(s, tag('r', text(v)))
function runningField(s: string, v: string, pr: string) {
  const boundary = (type: string) => tag('r', pr + '<w:fldChar w:fldCharType="' + type + '"/>')
  return boundary('begin') + tag('r', pr + '<w:instrText xml:space="preserve"> ' + e(s) + ' </w:instrText>') +
    boundary('separate') + tag('r', pr + text(v)) + boundary('end')
}
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
// Word reads the settings of a paragraph only in this order.
const order = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'spacing', 'ind', 'contextualSpacing', 'jc', 'textDirection', 'textAlignment', 'outlineLvl', 'rPr', 'sectPr']
function ordered(pr: string) {
  const parts = pr.match(/<w:(\w+)(?:\s[^>]*)?\/>|<w:(\w+)(?:\s[^>]*)?>[\s\S]*?<\/w:\2>/g) ?? []
  const place = (part: string) => order.indexOf(/^<w:(\w+)/.exec(part)![1])
  return parts.map((part) => [place(part), part] as const).sort((a, b) => a[0] - b[0]).map(([, part]) => part).join('')
}
const pPr = (pr: string) => tag('pPr', ordered(pr))
function properties(f: Style) {
  let out = toggle('keepNext', f.keep) + toggle('pageBreakBefore', f.pageBreak) + toggle('widowControl', f.widow) + toggle('contextualSpacing', f.contextual)
  if (f.tabs?.length)
    out += tag('tabs', f.tabs.map((v) => '<w:tab w:val="' + (v.align ?? 'left') + '"' + (v.dots ? ' w:leader="dot"' : '') + ' w:pos="' + tw(v.at) + '"/>').join(''))
  if (f.line || f.lineHeight !== undefined || f.after != null || f.before != null)
    out +=
      '<w:spacing' +
      (f.before != null ? ' w:before="' + round(f.before * 20) + '"' : '') +
      (f.after != null ? ' w:after="' + round(f.after * 20) + '"' : '') +
      (f.lineHeight ? ' w:line="' + round(f.lineHeight.points * 20) + '" w:lineRule="' + f.lineHeight.rule + '"'
        : f.line || f.lineHeight === null ? ' w:line="' + round((f.line ?? 1) * 240) + '" w:lineRule="auto"' : '') +
      '/>'
  if (f.left != null || f.right != null || f.first != null)
    out +=
      '<w:ind' +
      (f.left != null ? ' w:left="' + tw(f.left) + '"' : '') +
      (f.right != null ? ' w:right="' + tw(f.right) + '"' : '') +
      (f.first != null ? ' w:' + (f.first < 0 ? 'hanging' : 'firstLine') + '="' + tw(Math.abs(f.first)) + '"' : '') +
      '/>'
  return out + val('jc', f.align === 'justify' ? 'both' : f.align)
}
function chars(f: Style & Partial<Run>, lang?: string) {
  const font = f.font ?? (f.code ? 'Courier New' : undefined)
  return tag(
    'rPr',
    (font ? '<w:rFonts w:ascii="' + e(font) + '" w:hAnsi="' + e(font) + '" w:cs="' + e(font) + '"/>' : '') +
      toggle('b', f.bold ?? (f.weight != null ? f.weight >= 600 : undefined)) +
      toggle('i', f.italic) +
      toggle('strike', f.strike) +
      val('color', f.color?.slice(1, 7)) +
      val('sz', f.size ? round(f.size * 2) : null) +
      val('u', f.underline ? 'single' : undefined) +
      (f.mark ? '<w:shd w:fill="' + e(f.mark.slice(1, 7)) + '"/>' : '') +
      val('vertAlign', f.up ? f.up + 'script' : null) +
      val('lang', lang),
  )
}
export async function writeWord(items: Items, writer: Writing) {
  const book = split(items),
    { page, styles, blocks, sources } = book,
    p = settings(page),
    notes = new Set<string>(),
    citations = bookReferences(book),
    docVars = new Map<string, string>()
  await prepareEquations(blocks)
  const layout = new Layout(book, writer.tools)
  const say = layout.say
  const sourceNames = new Map(sources.map((source, i) => [source.id, 'hfSource' + (i + 1)]))
  const namesById = new Map([...layout.structure.targets.keys()].map((id, i) => [id, 'hf' + (i + 1)]))
  let bookmarkId = 0
  function bookmark(name: string, content: string) {
    const id = ++bookmarkId
    return '<w:bookmarkStart w:id="' + id + '" w:name="' + name + '"/>' + content + '<w:bookmarkEnd w:id="' + id + '"/>'
  }

  const zip: Record<string, Uint8Array> = {},
    rels: string[] = [],
    types: string[] = []
  function save(path: string, xml: string, type?: string) {
    zip[path] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml)
    if (type)
      types.push(
        '<Override PartName="/' +
          path +
          '" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.' +
          type +
          '+xml"/>',
      )
  }
  function relationship(kind: string, target: string, list = rels) {
    const id = 'rId' + (list.length + 1)
    list.push(
      '<Relationship Id="' +
        id +
        '" Type="' +
        rel +
        '/' +
        kind +
        '" Target="' +
        e(target) +
        '"' +
        (kind === 'hyperlink' ? ' TargetMode="External"' : '') +
        '/>',
    )
    return id
  }
  const relationships = (list: string[]) =>
    '<Relationships xmlns="' + ns + 'package/2006/relationships">' + list.join('') + '</Relationships>'
  const root: string[] = []
  relationship('officeDocument', 'word/document.xml', root)
  save('_rels/.rels', relationships(root))
  const control = (name: string, content: string) => tag('sdt', tag('sdtPr', val('tag', name)) + tag('sdtContent', content))
  let fieldId = 0
  // A field is a content control, so in Word too it is only clicked and typed over.
  function runs(rs: DocRun[], format?: Style): string {
    const list = spots(rs)
    if (!list.length) return plainRuns(rs, format)
    const slice = (from: number, to: number) => {
      let at = 0
      return rs.flatMap((r) => {
        const start = at
        at += r.text.length
        const text = r.text.slice(Math.max(0, from - start), Math.max(0, to - start))
        return text ? [{ ...r, text }] : []
      })
    }
    let at = 0, out = ''
    for (const s of list) {
      if (s.from < at) continue
      out += plainRuns(slice(at, s.from), format)
      const inner = slice(s.from, s.to)
      const { text: _, field: __, citation: ___, equation: ____, reference: _____, link: ______, ...look } = inner[0]
      out += tag('sdt', tag('sdtPr', chars({ ...format, ...look }) + val('alias', s.name) + val('tag', 'field ' + s.name.slice(0, 50)) + val('id', 41000 + ++fieldId) +
        (s.value ? '' : '<w:showingPlcHdr/>') + '<w:text w:multiLine="1"/>') +
        tag('sdtContent', plainRuns(s.value ? inner : [{ ...look, color: look.color ?? '#6f7680', text: s.name }], format)))
      at = s.to
    }
    return out + plainRuns(slice(at, Infinity), format)
  }
  function plainRuns(rs: DocRun[], format?: Style): string {
    return rs
      .map((r) => {
        if (r.reference) {
          const target = layout.structure.targets.get(r.reference.id), name = namesById.get(r.reference.id)
          const rendered = layout.referenceText(r.reference)
          if (!target || !name) return tag('r', text(rendered))
          const kind = r.reference.format ?? 'label'
          const targetName = name + (kind === 'label' && target.number ? 'n' : 't')
          const command = kind === 'page' ? 'PAGEREF ' + name + 't' :
            'REF ' + targetName + (kind === 'label' && target.kind === 'heading' && target.label ? ' \\n' : '')
          const prefix = kind === 'label' && target.kind !== 'heading' && target.number ? layout.structure.labels[target.kind] + ' ' : ''
          const controlName = 'HyperflowReference' + docVars.size
          docVars.set(controlName, JSON.stringify({ id: name, format: kind }))
          return control(controlName, (prefix ? tag('r', text(prefix)) : '') + field(command + ' \\h', prefix ? target.number : rendered))
        }
        if (r.equation) {
          const result = equation(r.equation, false)
          if (result && 'formula' in result) return toOmml(result.formula.mml)
          notes.add('An invalid equation was included as LaTeX text.')
          return tag('r', text(r.equation))
        }
        if (r.citation) {
          const name = 'HyperflowCitation' + docVars.size
          docVars.set(name, JSON.stringify(r.citation))
          const match = r.citation.sources.every((source) => sourceNames.has(source.id))
          const visible = citations.inlineParts(r.citation).map(part =>
            plainRuns([{ ...r, citation: undefined, text: part.text, link: part.url }], format)).join('')
          const codes = r.citation.sources.map((source, i) => (i ? ' \\m ' : '') + sourceNames.get(source.id) +
            (source.page && !source.page.includes('"') ? ' \\p "' + source.page + '"' : ''))
          return control(name, match && !r.citation.narrative
            ? fieldContent('CITATION ' + codes.join('') + (/^id(?:-|$)/i.test(p.language) ? ' \\l 1057' : ' \\l 1033'), visible)
            : visible)

        }
        if (r.color?.length === 9 || r.mark?.length === 9) notes.add('Word uses opaque text and highlight colors.')
        const run = tag(
          'r',
          chars({ ...format, ...r }) +
            r.text
              .split(/(\n|\t|\f)/)
              .map((v) => (v === '\n' ? '<w:br/>' : v === '\t' ? '<w:tab/>' : v === '\f' ? '<w:br w:type="page"/>' : text(v)))
              .join(''),
        )
        if (!r.link) return run
        const attr = r.link.startsWith('#')
          ? 'w:anchor="' + e(r.link.slice(1)) + '"'
          : 'r:id="' + relationship('hyperlink', r.link) + '"'
        return '<w:hyperlink ' + attr + '>' + run + '</w:hyperlink>'
      })
      .join('')
  }
  const para = (content: string, pr = '') => tag('p', pPr(pr) + content)
  const num = (id: number, l: number) => tag('numPr', val('ilvl', l) + val('numId', id))
  const names = [...new Set([...Object.keys(roles), ...Object.keys(styles.names ?? {})])]
  if (
    names.some((n) => {
      const f = face(styles, n)
      return ![400, 700].includes(f.weight) || f.color.length === 9
    })
  )
    notes.add('Word style weights become regular or bold, with opaque colors.')
  const styleXml = names
    .map((n) => {
      const f = face(styles, n),
        d = level(n)
      return (
        '<w:style w:type="paragraph" w:styleId="' +
        e(sid(n)) +
        '"' +
        (n === 'body' ? ' w:default="1"' : '') +
        '>' +
        val('name', n === 'appendix' ? 'Appendix' : d ? 'heading ' + d : n === 'body' ? 'Normal' : n) +
        val('basedOn', n === 'body' ? null : 'Normal') +
        val('next', 'Normal') +
        '<w:qFormat/>' +
        pPr((d && f.numbering !== 'none' ? num(n === 'appendix' ? 2 : 1, d - 1) : '') + properties(f) + val('outlineLvl', d ? d - 1 : null)) +
        chars(f, p.language) +
        '</w:style>'
      )
    })
    .join('')
  save('word/styles.xml', '<w:styles ' + attrs + '>' + styleXml +
    '<w:style w:type="paragraph" w:styleId="HyperflowEquation">' + val('name', 'Equation') + val('basedOn', 'Normal') +
    '</w:style></w:styles>', 'styles')
  relationship('styles', 'styles.xml')
  // Every row of a pattern is one level. Lists with the same patterns share a definition, and each list
  // begins its own count.
  type Shape = { pattern: string; left: number; first: number; suffix?: Style['suffix'] }[]
  let abstracts = '',
    nums = '',
    numId = 0
  const shapes = new Map<string, number>()
  const formats: Record<string, string> = { '1': 'decimal', '01': 'decimalZero', A: 'upperLetter', a: 'lowerLetter', I: 'upperRoman', i: 'lowerRoman' }
  function defineList(shape: Shape, starts: (number | undefined)[] = [], restart = true) {
    const key = JSON.stringify(shape)
    let id = shapes.get(key)
    if (id === undefined) {
      shapes.set(key, (id = shapes.size + 1))
      const levels = shape.map(({ pattern: how, left, first, suffix }, l) => {
        const places = [...how.matchAll(/\{(1|01|a|A|i|I)\}/g)]
        let n = l + 1 - places.length
        const label = how.replace(/\{(?:1|01|a|A|i|I)\}/g, () => '%' + Math.max(1, ++n))
        const legal = places.length > 1 && places.every((p) => p[1] === '1') &&
          shape.slice(0, l).some((level) => /\{[aAiI]\}/.test(level.pattern))
        return '<w:lvl w:ilvl="' + l + '">' + val('start', 1) + val('numFmt', places.length ? formats[places.at(-1)![1]] : how ? 'bullet' : 'none') +
          (legal ? '<w:isLgl/>' : '') + val('suff', suffix === 'auto' ? 'tab' : suffix) + val('lvlText', label) + val('lvlJc', 'left') +
          (tag('pPr', '<w:ind w:left="' + tw(left) + '" w:hanging="' + tw(-first) + '"/>')) + '</w:lvl>'
      })
      abstracts += '<w:abstractNum w:abstractNumId="' + id + '">' + val('multiLevelType', 'multilevel') + levels.join('') + '</w:abstractNum>'
    }
    const overrides = restart ? shape.map((_, l) => '<w:lvlOverride w:ilvl="' + l + '">' + val('startOverride', starts[l] ?? 1) + '</w:lvlOverride>').join('') : ''
    nums += '<w:num w:numId="' + ++numId + '">' + val('abstractNumId', id) + overrides + '</w:num>'
    return numId
  }
  const headingShape = (over?: { d: number; f: Style }): Shape =>
    [1, 2, 3, 4].map((d) => {
      const f = face(styles, 'heading' + d, over?.d === d ? over.f : undefined)
      const how = pattern({ style: 'heading' + d }, f)
      return { pattern: how, left: f.left, first: Math.min(0, f.first), suffix: f.suffix === 'auto' ? f.first >= 0 ? 'space' : 'tab' : f.suffix }
    })
  const headings = defineList(headingShape(), [], false)
  const appendix = defineList([{ pattern: '{A}.', left: 0, first: 0, suffix: 'space' }], [], false)
  const headingLists = new Map<string, number>()
  // The number of Word for each paragraph that has one.
  const numbered = new Map<string, string>()
  {
    const lists: number[] = [], counts: number[] = []
    let open: { id: number; shape: string[] } | undefined
    const texts = blocks.filter((b): b is TextBlock => b.type === 'text')
    texts.forEach((b, i) => {
      const f = face(styles, role(b), b.format), d = level(b.style), l = b.level ?? 0
      const before = lists.slice()
      marker(b, f, counts, lists)
      if (!b.list || b.list === 'check') {
        open = undefined
        if (!d || b.list || !(b.format?.numbering || b.format?.marker || b.format?.suffix)) return
        if (f.numbering === 'none') return void numbered.set(b.id, num(0, d - 1))
        if (b.style === 'appendix') return void numbered.set(b.id, num(appendix, 0))
        // A heading with a number of its own goes on counting where the others are.
        const key = JSON.stringify([d, f.marker, f.numbering, f.suffix])
        let id = headingLists.get(key)
        if (id === undefined) headingLists.set(key, (id = defineList(headingShape({ d, f }), counts.slice())))
        return void numbered.set(b.id, num(id, d - 1))
      }
      const how = pattern(b, f)
      if (!open || b.start !== undefined || (open.shape[l] ?? how) !== how) {
        // The levels this list uses, up to the paragraph where it ends or changes.
        const shape: Shape = [], own: string[] = [], starts: (number | undefined)[] = before.slice(0, l)
        starts[l] = lists[l]
        for (let j = i; j < texts.length; j++) {
          const v = texts[j], k = v.level ?? 0
          if (!v.list || v.list === 'check' || (j > i && v.start !== undefined)) break
          const vf = face(styles, role(v), v.format), p = pattern(v, vf)
          if (own[k] !== undefined && own[k] !== p) break
          if (own[k] === undefined) {
            own[k] = p
            shape[k] = { pattern: p, ...indents(v, vf), suffix: vf.suffix }
          }
        }
        for (let k = 0; k < 9; k++) shape[k] ??= { pattern: pattern({ list: isBullet(how) ? 'bullet' : 'number', level: k }, { ...f, marker: '' }), left: (k + 1) * 6.35, first: -6.35 }
        open = { id: defineList(shape, starts), shape: own }
      }
      numbered.set(b.id, num(open.id, l))
    })
  }
  save('word/numbering.xml', '<w:numbering ' + attrs + '>' + abstracts + nums + '</w:numbering>', 'numbering')
  relationship('numbering', 'numbering.xml')
  let drawingId = 0
  async function image(b: Extract<Block, { type: 'image' }>, list = rels) {
    const pic = await writer.picture(b.picture)
    if (!pic) {
      notes.add('A missing picture could not be written.')
      return ''
    }
    if (b.source) notes.add('Linked pictures are snapshots in Word.')
    if (pic.type === 'image/svg+xml') notes.add('SVG pictures require a version of Word with SVG support.')
    const path = 'media/image' + ++drawingId + (pic.type === 'image/png' ? '.png' : '.svg')
    zip['word/' + path] = pic.bytes
    const id = relationship('image', path, list),
      extent = 'cx="' + round(b.width * 36000) + '" cy="' + round((b.height ?? b.width) * 36000) + '"'
    const floating = b.fixed || b.wrap
    const pos = (axis: string, v?: number) =>
      '<wp:position' +
      axis +
      ' relativeFrom="' +
      (b.fixed && (axis === 'H' || b.fixed.from !== 'paragraph') ? 'page' : axis === 'H' ? 'column' : 'paragraph') +
      '">' +
      (v == null ? '<wp:align>' + b.wrap + '</wp:align>' : '<wp:posOffset>' + round(v * 36000) + '</wp:posOffset>') +
      '</wp:position' +
      axis +
      '>'
    const start = floating
      ? '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="251658240" behindDoc="' + (b.fixed && !b.fixed.flow ? 1 : 0) + '" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
        pos('H', b.fixed?.x) +
        pos('V', b.fixed?.y ?? 0)
      : '<wp:inline>'
    const graphic =
      '<a:graphic><a:graphicData uri="' +
      ns +
      'drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Picture"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' +
      id +
      '"/>' +
      (b.crop
        ? '<a:srcRect' + (['left', 'top', 'right', 'bottom'] as const).map((k) => (b.crop![k] ? ' ' + k[0] + '="' + round(b.crop![k]! * 1e5) + '"' : '')).join('') + '/>'
        : '') +
      '<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ' +
      extent +
      '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'
    return tag(
      'r',
      tag(
        'drawing',
        start +
          '<wp:extent ' +
          extent +
          '/>' +
          (b.fixed ? b.fixed.flow ? '<wp:wrapTopAndBottom/>' : '<wp:wrapNone/>' : b.wrap ? '<wp:wrapSquare wrapText="bothSides"/>' : '') +
          '<wp:docPr id="' +
          drawingId +
          '" name="Image" descr="' +
          e(b.alt) +
          '"/>' +
          graphic +
          (floating ? '</wp:anchor>' : '</wp:inline>'),
      ),
    )
  }
  async function sect(p: ReturnType<typeof settings>, start: number | undefined, index: number) {
    let refs = ''
    for (const key of ['header', 'footer', 'firstHeader', 'firstFooter'] as const) {
      const header = key.toLowerCase().includes('header'),
        type = header ? 'header' : 'footer',
        first = key.startsWith('first'),
        band = p[key]
      const pics = blocks.filter((b) => b.type === 'image' && b.fixed?.repeat && header && (!first || p.differentFirst))
      if (first && !p.differentFirst) continue
      if (!index && !band && !pics.length) continue
      const path = key + (index || '') + '.xml',
        list: string[] = [],
        tagName = header ? 'hdr' : 'ftr'
      let content = ''
      for (const pic of pics) if (pic.type === 'image') content += await image(pic, list)
      const placements = ['left', 'center', 'right'] as const
      const slots = placements.filter((align) => band?.[align])
      const single = slots.length === 1
      const pr = single ? val('jc', slots[0]) :
        '<w:tabs><w:tab w:val="center" w:pos="' +
        tw(p.inner / mm / 2) +
        '"/><w:tab w:val="right" w:pos="' +
        tw(p.inner / mm) +
        '"/></w:tabs>'
      const fieldStyle = chars({ font: band?.font ?? face(styles).font, size: band?.size ?? 9, color: band?.color ?? '#535964' })
      content += (single ? slots : placements)
        .map((align) =>
          say(band?.[align] ?? '')
            .split(/(\{(?:page|pages|chapter)\})/)
            .map((v) =>
              v === '{page}'
                ? p.showNumbers ? runningField('PAGE', '1', fieldStyle) : ''
                : v === '{pages}'
                  ? p.showNumbers ? runningField('NUMPAGES', String(layout.count), fieldStyle) : ''
                  : v === '{chapter}'
                    ? runningField('STYLEREF 1', '', fieldStyle)
                  : v
                    ? runs([{ text: v, font: band?.font ?? face(styles).font, size: band?.size ?? 9, color: band?.color ?? '#535964' }])
                    : '',
            )
            .join(''),
        )
        .join('<w:r><w:tab/></w:r>')
      save('word/' + path, '<w:' + tagName + ' ' + attrs + '>' + para(content, pr) + '</w:' + tagName + '>', type)
      if (list.length) save('word/_rels/' + path + '.rels', relationships(list))
      refs += '<w:' + type + 'Reference w:type="' + (first ? 'first' : 'default') + '" r:id="' + relationship(type, path) + '"/>'
    }
    return tag(
      'sectPr',
      refs +
        '<w:pgSz w:w="' +
        round(p.w * 15) +
        '" w:h="' +
        round(p.h * 15) +
        '" w:orient="' +
        (p.landscape ? 'landscape' : 'portrait') +
        '"/><w:pgMar w:top="' +
        tw(p.top) +
        '" w:left="' +
        tw(p.left) +
        '" w:right="' +
        tw(p.right) +
        '" w:bottom="' +
        tw(p.bottom) +
        '" w:header="' +
        tw(p.header?.distance ?? 12.7) +
        '" w:footer="' +
        tw(p.footer?.distance ?? 12.7) +
        '" w:gutter="0"/><w:pgNumType w:fmt="' +
        p.numbers +
        '"' +
        (start !== undefined ? ' w:start="' + start + '"' : '') +
        '/><w:cols w:num="' +
        p.columns +
        '" w:space="' +
        tw(p.gap) +
        '"/>' +
        toggle('titlePg', p.differentFirst),
    )
  }
  function table(b: Table, signature = false) {
    const cols = grid(b),
      ws = b.widths.map(tw)
    const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
      .map(
        (k) =>
          '<w:' +
          k +
          ' w:val="' +
          (b.stroke === 0 || (b.program && k === 'insideH') ? 'nil' : 'single') +
          '" w:sz="' +
          round((b.stroke ?? 0.5) * 8) +
          '" w:color="' +
          (b.stroke === 0 ? 'auto' : e((b.border ?? '#a0a5ae').slice(1, 7))) +
          '"/>',
      )
      .join('')
    const margins = b.cellMargins && tag('tblCellMar', Object.entries(b.cellMargins).map(([name, value]) =>
      '<w:' + name + ' w:w="' + tw(value) + '" w:type="dxa"/>').join(''))
    const pr =
      '<w:tblW w:w="' +
      sum(ws) +
      '" w:type="dxa"/>' +
      tag('tblBorders', borders) +
      '<w:tblLayout w:type="fixed"/>' + (margins ?? '') +
      (signature ? val('tblCaption', 'Signature') : b.program ? val('tblCaption', 'HyperflowCode') : '')
    const carry = new Map<number, { until: number; span: number }>()
    const rows = b.rows
      .map((row, r) => {
        let cells = ''
        for (let col = 0; col < ws.length;) {
          const k = cols[r].indexOf(col),
            cell = row[k],
            prior = carry.get(col),
            cont = prior && prior.until > r,
            span = cont ? prior.span : (cell?.span ?? 1)
          if (cell?.rows) carry.set(col, { until: r + cell.rows, span })
          const fill = cell?.fill ?? (!r && b.header ? (b.headFill ?? '#eef0f3') : b.fill)
          const cp =
            '<w:tcW w:w="' +
            sum(ws.slice(col, col + span)) +
            '" w:type="dxa"/>' +
            val('gridSpan', span > 1 ? span : null) +
            val('vMerge', cont ? 'continue' : cell?.rows ? 'restart' : null) +
            (fill ? '<w:shd w:fill="' + e(fill.slice(1, 7)) + '"/>' : '')
          cells += tag(
            'tc',
            tag('tcPr', cp) +
              para(
                (b.program ? plainRuns : runs)((cell?.runs ?? []).map((v) => (!r && b.header ? { bold: true, ...v } : v))),
                b.program ? properties({ before: !r ? 3 : 0, after: !r ? 3 : 0, left: 0, first: 0, right: 0,
                  line: 1.15, align: cell?.align ?? 'left', keep: !r || (r >= b.rows.length - 4 && r < b.rows.length - 1) }) + chars({ font: 'Courier New', size: !r ? 9 : 8 }) :
                  val('jc', cell?.align === 'justify' ? 'both' : cell?.align),
              ),
          )
          col += span
        }
        return tag('tr', tag('trPr', '<w:cantSplit/>' + (!r && b.header ? '<w:tblHeader/>' : '')) + cells)
      })
      .join('')
    return tag('tbl', tag('tblPr', pr) + tag('tblGrid', ws.map((n) => '<w:gridCol w:w="' + n + '"/>').join('')) + rows)
  }
  const footnotes = blocks.filter((b) => b.type === 'footnote')
  if (footnotes.length) {
    const xml =
      '<w:footnote w:id="-1" w:type="separator"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="0" w:type="continuationSeparator"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
      footnotes
        .map((b, i) => '<w:footnote w:id="' + (i + 1) + '">' + para('<w:r><w:footnoteRef/></w:r>' + runs(b.runs)) + '</w:footnote>')
        .join('')
    save('word/footnotes.xml', '<w:footnotes ' + attrs + '>' + xml + '</w:footnotes>', 'footnotes')
    relationship('footnotes', 'footnotes.xml')
  }
  const chapterCaptions = [...layout.structure.targets.values()].some((target) => target.chapter)
  let chapterSeen = false, appendixSeen = false, inAppendix = false
  function numberField(id: string) {
    const target = layout.structure.targets.get(id), name = namesById.get(id)
    if (!target?.number || !name || target.kind === 'heading') return ''
    const parts = target.number.split('.')
    const label = layout.structure.labels[target.kind]
    const chapter = inAppendix ? 'HyperflowAppendix' : 'HyperflowChapter'
    const update = inAppendix ? appendixSeen : chapterSeen
    const chapterCode = 'SEQ ' + chapter + ' \\c' + (inAppendix ? ' \\* ALPHABETIC' : '')
    return bookmark(name + 'n', (target.chapter ? (update ? field(chapterCode, parts[0]) : tag('r', text(parts[0]))) + tag('r', text('.')) : '') +
      field('SEQ ' + label + (target.chapter ? ' \\s 1' : ''), parts.at(-1)))
  }
  function caption(block: Extract<Block, { type: 'image' | 'table' | 'equation' }>) {
    const target = layout.structure.targets.get(block.id)!, name = namesById.get(block.id)!
    if (!block.caption && (!target.number || block.type === 'equation')) return ''
    const label = block.type !== 'equation' && target.number
      ? runs([{ text: layout.structure.labels[block.type] + ' ' }]) + numberField(block.id) + (block.caption ? runs([{ text: '. ' }]) : '')
      : ''
    return para(label + bookmark(name + 't', runs([{ text: block.caption ?? '' }])), val('pStyle', 'Caption'))
  }
  let body = '', currentPage = p, start: number | undefined = p.start, sectionIndex = 0
  const numberVisibility: string[] = []
  // Pictures beside the words hang on the paragraph after them.
  let hanging = ''
  for (const [index, b] of blocks.entries()) {
    if (b.type === 'text') {
      const more = footnotes.map((v, i) => (v.on === b.id ? '<w:r><w:footnoteReference w:id="' + (i + 1) + '"/></w:r>' : '')).join('')
      const d = level(b.style)
      const list = numbered.get(b.id) ?? ''
      const look = { ...b.format }
      if (b.list) {
        const { left, first } = indents(b, face(styles, role(b), b.format))
        Object.assign(look, { left, first })
      }
      const heading = namesById.get(b.id)
      let counter = ''
      if (chapterCaptions && layout.structure.targets.get(b.id)?.opens) {
        inAppendix = b.style === 'appendix'
        if (inAppendix) appendixSeen = true
        else chapterSeen = true
        const code = 'SEQ ' + (inAppendix ? 'HyperflowAppendix' : 'HyperflowChapter') + ' \\h'
        const hidden = (value: string) => tag('r', tag('rPr', '<w:vanish/>') + value)
        const boundary = (type: string) => hidden('<w:fldChar w:fldCharType="' + type + '"/>')
        counter = para(boundary('begin') + hidden('<w:instrText xml:space="preserve"> ' + e(code) +
          ' </w:instrText>') + boundary('separate') + hidden(text('0')) + boundary('end'),
        '<w:keepNext/><w:spacing w:before="0" w:after="0" w:line="1" w:lineRule="exact"/><w:rPr><w:vanish/></w:rPr>')
      }
      const content = runs(b.runs, b.format)
      body += para(
        hanging + (b.list === 'check' ? runs([{ text: b.checked ? '☑ ' : '☐ ' }]) : '') + (heading ? bookmark(heading + 't', content) : content) + more,
        val('pStyle', sid(role(b))) + list + properties(look) + (b.runs.length ? '' : chars({ font: b.format?.font, size: b.format?.size })),
      ) + counter
      hanging = ''
    } else if (b.type === 'break') {
      if (b.kind === 'section') {
        numberVisibility.push(currentPage.showNumbers ? '1' : '0')
        body += para('', await sect(currentPage, start, sectionIndex++))
        currentPage = settings(sectionPage(page, b))
        start = b.setup?.start
      } else body += para('<w:r><w:br w:type="page"/></w:r>')
    } else if (b.type === 'image' && !b.fixed?.repeat) {
      const drawing = await image(b)
      const next = blocks[index + 1]
      if ((b.fixed || b.wrap) && !b.caption && next?.type === 'text' && !face(styles, role(next), next.format).pageBreak) hanging += drawing
      else body += para(drawing, val('jc', b.align) + (b.fixed || b.wrap ? '<w:spacing w:line="1" w:lineRule="exact" w:before="0" w:after="0"/>' : ''))
      body += caption(b)
      if (b.fixed?.page && b.fixed.page > 1) notes.add('Fixed pictures follow the page containing their anchor in Word.')
    } else if (b.type === 'table') body += caption(b) + table(b)
    else if (b.type === 'signature') {
      body += table(
        {
          type: 'table',
          id: b.id,
          at: b.at,
          widths: b.signers.map(() => currentPage.inner / mm / b.signers.length),
          stroke: 0,
          rows: [
            b.signers.map((s) => ({
              align: 'center',
              runs: [
                {
                  text: say([
                    [s.place, s.date].filter(Boolean).join(', '),
                    s.role,
                    '\n'.repeat(round((b.space ?? 17) / 5)) + '________________',
                    s.name,
                  ].join('\n')),
                },
              ],
            })),
          ],
        },
        true,
      )
      notes.add('Signature space is rounded to whole lines.')
    } else if (b.type === 'line')
      body += para(
        '',
        tag(
          'pBdr',
          '<w:bottom w:val="single" w:sz="' +
            round((b.stroke ?? 1) * 8) +
            '" w:color="' +
            e((b.color ?? '#202124').slice(1, 7)) +
            '"/>',
        ),
      )
    else if (b.type === 'equation') {
      const result = equation(b.latex, true)
      if (result && 'formula' in result) {
        const seq = numberField(b.id)
        const label = seq ? '<w:r><w:tab/>' + text('(') + '</w:r>' + seq + tag('r', text(')')) : ''
        const formula = toOmml(result.formula.mml, !seq)
        const available = (currentPage.inner / mm - (currentPage.columns - 1) * currentPage.gap) / currentPage.columns
        const tabs = '<w:tabs><w:tab w:val="center" w:pos="' + tw(available / 2) +
          '"/><w:tab w:val="right" w:pos="' + tw(available) + '"/></w:tabs>'
        body += para((seq ? '<w:r><w:tab/></w:r>' : '') + bookmark(namesById.get(b.id)! + (b.caption ? 'e' : 't'), formula) +
          label, val('pStyle', 'HyperflowEquation') + (seq ? tabs : ''))
      } else {
        body += para(runs([{ text: b.latex }]))
        notes.add('An invalid equation was included as LaTeX text.')
      }
      body += caption(b)
    } else if (b.type === 'bibliography') {
      const look = bibliographyFace(book, citations.entries.length)
      body += control('HyperflowBibliography', citations.entries.map((entry) => {
        const marker = entry.marker ? plainRuns([{ text: entry.marker, link: entry.url }, { text: '\t' }], look) : ''
        const content = plainRuns(entry.runs.map(r => ({ ...r, link: entry.url })), look)
        return para(marker + content, properties(look))
      }).join('') || para(''))
    } else if (b.type === 'toc') {
      const kind = b.list === 'figures' ? 'image' : b.list === 'tables' ? 'table' : 'heading'
      const command = kind === 'heading' ? 'TOC \\o "1-' + (b.depth ?? 4) + '" \\u \\h' :
        'TOC \\c "' + layout.structure.labels[kind] + '" \\h'
      const entries = [...layout.structure.targets].filter(([, t]) => t.kind === kind && t.depth <= (b.depth ?? 4) &&
        (kind === 'heading' || t.number))
      const startField = fieldChar('begin') + tag('r', '<w:instrText xml:space="preserve">' +
        e(' ' + command + (b.dots ? '' : ' \\p " "') + ' ') + '</w:instrText>') + fieldChar('separate')
      const endField = fieldChar('end')
      const look = contentsFace(styles)
      body += control('HyperflowList', entries.map(([id, entry], i) => {
        const page = layout.pageNumber(layout.frames[entry.index].page)
        const tab = '<w:tabs><w:tab w:val="right" w:pos="' + tw(currentPage.inner / mm) +
          (b.dots ? '" w:leader="dot' : '') + '"/></w:tabs>'
        const content = '<w:hyperlink w:anchor="' + namesById.get(id) + 't">' + runs([{ text: targetText(entry) }], look) + '</w:hyperlink>' +
          (page ? '<w:r>' + chars(look) + '<w:tab/>' + text(page) + '</w:r>' : '')
        return para((i ? '' : startField) + content + (i === entries.length - 1 ? endField : ''), tab +
          properties({ ...look, tabs: [], left: (entry.depth - 1) * 4 }))
      }).join('') || para(startField + endField))
      notes.add('Update the contents field in Word after repagination.')
    } else if (b.type === 'footnote' && !blocks.some((x) => x.type === 'text' && x.id === b.on))
      body += para('<w:r><w:footnoteReference w:id="' + (footnotes.indexOf(b) + 1) + '"/></w:r>')
  }
  if ([...items.values()].some((b) => ['comment', 'suggestion'].includes(b.type)))
    notes.add('Workspace comments and pending suggestions stay in Hyperflow.')
  numberVisibility.push(currentPage.showNumbers ? '1' : '0')
  if (numberVisibility.includes('0')) docVars.set('HyperflowShowPageNumbers', numberVisibility.join(''))
  if (sources.length) {
    docVars.set('HyperflowSources', JSON.stringify(sources))
    save('customXml/item1.xml', writeSources(sources, (source) => sourceNames.get(source.id)!, page.citationStyle ?? 'APA 7'))
    relationship('customXml', '../customXml/item1.xml')
  }
  if (page.citationStyle) docVars.set('HyperflowCitationStyle', page.citationStyle)
  save('word/settings.xml', '<w:settings ' + attrs + '>' + val('defaultTabStop', tw(p.tab)) +
    // Otherwise Word opens it as a file of Word 2007 and says so in its title bar.
    tag('compat', '<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>') +
    (docVars.size ? tag('docVars', [...docVars].map(([name, value]) => '<w:docVar w:name="' + e(name) + '" w:val="' + e(value) + '"/>').join('')) : '') +
    '</w:settings>', 'settings')
  relationship('settings', 'settings.xml')
  save('word/document.xml', '<w:document ' + attrs + '>' + tag('body', body + await sect(currentPage, start, sectionIndex)) + '</w:document>', 'document.main')
  save('word/_rels/document.xml.rels', relationships(rels))
  save(
    '[Content_Types].xml',
    '<Types xmlns="' +
      ns +
      'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/>' +
      types.join('') +
      '</Types>',
  )
  return { data: zipSync(zip, { level: 4 }), notes: [...notes] }
}
