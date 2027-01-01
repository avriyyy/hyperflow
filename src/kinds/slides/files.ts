import { writeTiming } from './timing'
import { sides } from './table'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { Format, Writing } from '../../work/files'
import type { Items } from '../../work/model'
import { escapeXml as esc } from '../../work/xml'
import { color, foot, heading, type Box } from './layout'
import { contents } from './model'
import { simplePath } from '../../studio/svg-shapes'
import { flow, groundOf, indents, inkOn, palette, paragraphs, series, shapePath, slideGround, tableGrid, heights, widths } from './draw'
import { read } from './read'

const roles: Record<string, string> = {
  text: 'dk1',
  background: 'lt1',
  muted: 'dk2',
  surface: 'lt2',
  accent: 'accent1',
  accent2: 'accent2',
  accent3: 'accent3',
  accent4: 'accent4',
  accent5: 'accent5',
  accent6: 'accent6',
}
const unit = (number: number) => Math.round(number * 6350)
const percent = (n: number) => Math.round(n * 100000)
const shapeNames: Record<string, string> = {
  rect: 'rect',
  ellipse: 'ellipse',
  triangle: 'triangle',
  line: 'line',
  arrow: 'rightArrow',
  star: 'star5',
}
const family = (font: string) => '<a:latin typeface="' + esc(font) + '"/>'
function geometry(b: Box) {
  const { w, h } = b
  if (b.radius && (!b.shape || b.shape === 'rect')) {
    const radius = Math.min(50000, percent(b.radius / Math.min(w, h)))
    return '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ' + radius + '"/></a:avLst></a:prstGeom>'
  }
  return '<a:prstGeom prst="' + (shapeNames[b.shape ?? 'rect'] ?? 'rect') + '"><a:avLst/></a:prstGeom>'
}
function custom(b: Box) {
  const path = shapePath(b),
    tokens = (/[ast]/i.test(path) ? simplePath(path) : path).match(/[a-z]|[-+]?(?:\d*\.)?\d+(?:e[+-]?\d+)?/gi) ?? []
  let x = 0,
    y = 0,
    cmd = '',
    out = '',
    i = 0
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) cmd = tokens[i++]
    const key = cmd.toUpperCase(),
      relative = cmd !== key
    if (key === 'Z') {
      out += '<a:close/>'
      cmd = ''
      continue
    }
    if (!['H', 'V', 'M', 'L', 'C', 'Q'].includes(key)) return
    const tag = key === 'M' ? 'moveTo' : key === 'C' ? 'cubicBezTo' : key === 'Q' ? 'quadBezTo' : 'lnTo'
    const startX = x,
      startY = y
    out += '<a:' + tag + '>'
    for (let j = 0; j < (key === 'C' ? 3 : key === 'Q' ? 2 : 1); j++) {
      if (key !== 'V') x = +tokens[i++] + (relative ? startX : 0)
      if (key !== 'H') y = +tokens[i++] + (relative ? startY : 0)
      if (!Number.isFinite(x + y)) return
      out += '<a:pt x="' + Math.round(x * 1000) + '" y="' + Math.round(y * 1000) + '"/>'
    }
    out += '</a:' + tag + '>'
    if (key === 'M') cmd = relative ? 'l' : 'L'
  }
  return (
    '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst><a:path w="' +
    Math.round((b.viewW ?? 100) * 1000) +
    '" h="' +
    Math.round((b.viewH ?? 100) * 1000) +
    '">' +
    out +
    '</a:path></a:pathLst></a:custGeom>'
  )
}
function xfrm(b: Box, frame = false) {
  const tag = frame ? 'p:xfrm' : 'a:xfrm'
  return (
    '<' +
    tag +
    ' rot="' +
    Math.round((b.rotate ?? 0) * 60000) +
    '" flipH="' +
    Number(!!b.flipX) +
    '" flipV="' +
    Number(!!b.flipY) +
    '"><a:off x="' +
    unit(b.x) +
    '" y="' +
    unit(b.y) +
    '"/><a:ext cx="' +
    unit(b.w) +
    '" cy="' +
    unit(b.h) +
    '"/>' +
    (b.type === 'group' ? '<a:chOff x="0" y="0"/><a:chExt cx="' + unit(b.baseW ?? b.w) + '" cy="' + unit(b.baseH ?? b.h) + '"/>' : '') +
    '</' +
    tag +
    '>'
  )
}
async function write(items: Items, w: Writing) {
  const { d, pages, boxes } = contents(items),
    notes = new Set<string>()
  const Pptx = (await import('pptxgenjs')).default,
    ppt = new Pptx()
  ppt.defineLayout({ name: 'Deck', width: d.w / 144, height: d.h / 144 })
  ppt.layout = 'Deck'
  ppt.title = w.name
  ppt.theme = { headFontFace: d.theme.heading, bodyFontFace: d.theme.body }
  function paint(c: string, opacity = 1) {
    const hex = color(d, c),
      alpha = opacity * (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1)
    const tag = roles[c] ? 'schemeClr' : 'srgbClr'
    return (
      '<a:' +
      tag +
      ' val="' +
      (roles[c] ?? hex.slice(1, 7)) +
      '">' +
      (alpha < 1 ? '<a:alpha val="' + percent(alpha) + '"/>' : '') +
      '</a:' +
      tag +
      '>'
    )
  }
  const fill = (c: string, opacity = 1) => '<a:solidFill>' + paint(c, opacity) + '</a:solidFill>'
  const assets = new Map<string, Awaited<ReturnType<Writing['picture']>>>()
  const media = new Map<string, Uint8Array>()
  const records = pages.map((s, index) => {
    const page = ppt.addSlide()
    if (s.notes) page.addNotes(s.notes)
    const list = [...boxes(s), ...foot(d, s, index)]
    const collect = (list: Box[], from?: string) =>
      list.forEach((b, i) => {
        const ground = groundOf(d, list.slice(0, i), b, from)
        if (b.type === 'chart') {
          const ink = inkOn(d, ground).theme.text.slice(1, 7)
          const data = series(b),
            c = b.chart!,
            pie = c === 'pie' || c === 'donut'
          page.addChart(ppt.ChartType[c === 'column' ? 'bar' : c === 'donut' ? 'doughnut' : c], data, {
            x: b.x / 144,
            y: b.y / 144,
            w: b.w / 144,
            h: b.h / 144,
            barDir: c === 'bar' ? 'bar' : 'col',
            barGrouping: 'clustered',
            showLegend: pie || data.length > 1,
            legendPos: pie ? 'r' : 't',
            chartColors: palette(d, b)
              .slice(0, pie ? undefined : data.length)
              .map((c) => c.slice(1, 7)),
            catAxisLabelColor: ink,
            valAxisLabelColor: ink,
            legendColor: ink,
            showTitle: false,
          })
          if (b.opacity !== undefined) notes.add('PowerPoint charts use solid colours.')
          if (b.data?.[0][0]) notes.add('The top-left grid heading is omitted from chart series.')
          if (b.data?.slice(1).some((row) => row.slice(1).some((v) => !Number.isFinite(+v)))) notes.add('Nonnumeric chart entries became zero.')
          if (pie && data.length > 1) notes.add('Pie and donut charts display the first series in the editor.')
        }
        if (b.picture) assets.set(b.picture, undefined)
        collect(b.children, ground)
      })
    collect(list, slideGround(d, s))
    if (s.picture) assets.set(s.picture, undefined)
    return { s, list }
  })
  for (const id of assets.keys()) assets.set(id, await w.picture(id))
  // PptxGenJS builds the package, notes and embedded Excel workbooks. Emit DrawingML
  // directly for groups and rich text so both use our local coordinates and theme.
  const zip = unzipSync(new Uint8Array((await ppt.write({ outputType: 'arraybuffer' })) as ArrayBuffer))
  function patch(path: string, f: (xml: string) => string) {
    zip[path] = strToU8(f(strFromU8(zip[path])))
  }
  patch('ppt/theme/theme1.xml', (xml) =>
    xml.replace(
      /<a:clrScheme[^>]*>[\s\S]*?<\/a:clrScheme>/,
      () =>
        '<a:clrScheme name="Deck">' +
        Object.entries({ ...roles, hlink: 'hlink', folHlink: 'folHlink' })
          .map(
            ([key, tag]) =>
              '<a:' + tag + '><a:srgbClr val="' + color(d, key.endsWith('link') ? 'accent' : key).slice(1, 7) + '"/></a:' + tag + '>',
          )
          .join('') +
        '</a:clrScheme>',
    ),
  )
  records.forEach(({ s, list }, i) => {
    const path = 'ppt/slides/slide' + (i + 1) + '.xml'
    const chartIds = Array.from(strFromU8(zip[path]).matchAll(/<c:chart r:id="([^"]+)"/g), (m) => m[1])
    const shapeIds = new Map<string, number>()
    let count = 1,
      links = ''
    function rel(type: string, target: string, external = false) {
      const id = 'link' + links.length
      links +=
        '<Relationship Id="' +
        id +
        '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' +
        type +
        '" Target="' +
        esc(target) +
        '"' +
        (external ? ' TargetMode="External"' : '') +
        '/>'
      return id
    }
    function blip(id: string, b?: Box) {
      const asset = assets.get(id)
      if (!asset) {
        notes.add('A missing picture could not be included.')
        return ''
      }
      const svg = asset.type === 'image/svg+xml',
        file = id + (svg ? '.svg' : '.png')
      if (svg) notes.add('SVG pictures need a recent version of PowerPoint.')
      media.set(file, asset.bytes)
      const link = rel('image', '../media/' + file)
      const crop = { top: 0, right: 0, bottom: 0, left: 0, ...b?.crop }
      const pad = { left: 0, top: 0, right: 0, bottom: 0 }
      const ratio = b?.fit === 'stretch' ? 0 : shapeOf(asset.bytes, svg)
      if (Number.isFinite(ratio) && ratio > 0) {
        // The picture lies in the frame before it is cropped, and the box is a window to it.
        const across = 1 - crop.left - crop.right,
          down = 1 - crop.top - crop.bottom,
          frame = (((b?.w ?? d.w) / across) * down) / (b?.h ?? d.h)
        const wide = b?.fit === 'contain' ? ratio > frame : ratio < frame
        const iw = wide ? 1 : ratio / frame,
          ih = wide ? frame / ratio : 1
        for (const [a, z, size, room] of [
          ['left', 'right', iw, across],
          ['top', 'bottom', ih, down],
        ] as const) {
          const before = crop[a] - (1 - size) / 2,
            after = crop[z] - (1 - size) / 2
          crop[a] = Math.max(0, before) / size
          crop[z] = Math.max(0, after) / size
          pad[a] = Math.max(0, -before) / room
          pad[z] = Math.max(0, -after) / room
        }
      }
      return (
        '<a:blip r:embed="' +
        link +
        '">' +
        (b?.opacity != null ? '<a:alphaModFix amt="' + percent(b.opacity) + '"/>' : '') +
        '</a:blip><a:srcRect l="' +
        percent(crop.left) +
        '" t="' +
        percent(crop.top) +
        '" r="' +
        percent(crop.right) +
        '" b="' +
        percent(crop.bottom) +
        '"/><a:stretch><a:fillRect l="' +
        percent(pad.left) +
        '" r="' +
        percent(pad.right) +
        '" t="' +
        percent(pad.top) +
        '" b="' +
        percent(pad.bottom) +
        '"/></a:stretch>'
      )
    }
    let groupScale = 1
    function tx(b: Box, cell = false) {
      const shrink = groupScale * (b.shrink ? flow(b, w.tools).scale : 1)
      const tag = cell ? 'a:txBody' : 'p:txBody'
      const pad = cell ? 0 : unit(b.padding ?? 0)
      const anchor = b.vertical === 'middle' ? 'ctr' : b.vertical === 'bottom' ? 'b' : 't'
      return (
        '<' +
        tag +
        '><a:bodyPr anchor="' +
        anchor +
        '" lIns="' +
        pad +
        '" rIns="' +
        pad +
        '" tIns="' +
        pad +
        '" bIns="' +
        pad +
        '"><a:noAutofit/></a:bodyPr><a:lstStyle/>' +
        paragraphs(b)
          .map((p) => {
            const align = { left: 'l', center: 'ctr', right: 'r', justify: 'just' }[p.align ?? 'left']
            const bullet =
              p.list === 'bullet' ? '<a:buChar char="' + esc(p.bulletChar ?? '•') + '"/>' : p.list === 'number' ? '<a:buAutoNum type="arabicPeriod"/>' : '<a:buNone/>'
            const { left, first } = indents(p, b.size)
            const lineSize = p.runs.length ? Math.max(...p.runs.map((r) => r.size ?? b.size)) : b.size
            const spacing = (tag: string, value = 0) =>
              '<a:' + tag + '><a:spcPts val="' + Math.min(158400, Math.round(value * 50 * shrink)) + '"/></a:' + tag + '>'
            return (
              '<a:p><a:pPr lvl="' +
              (p.level ?? 0) +
              '" algn="' +
              align +
              '" marL="' +
              Math.min(51206400, unit(left * shrink / groupScale)) +
              '" indent="' +
              Math.max(-51206400, Math.min(51206400, unit(first * shrink / groupScale))) +
              '"><a:lnSpc><a:spcPts val="' +
              Math.min(158400, Math.round(lineSize * (p.lineHeight ?? 1.16) * 50 * shrink)) +
              '"/></a:lnSpc>' +
              spacing('spcBef', p.spaceBefore) +
              spacing('spcAft', p.spaceAfter) +
              (p.bulletColor && p.list !== 'none' ? '<a:buClr>' + paint(p.bulletColor) + '</a:buClr>' : '') +
              bullet +
              '</a:pPr>' +
              p.runs
                .map((r) => {
                  const font =
                    r.font ??
                    (r.code
                      ? 'Courier New'
                      : b.font === (heading(b.role) ? d.theme.heading : d.theme.body)
                        ? heading(b.role)
                          ? '+mj-lt'
                          : '+mn-lt'
                        : b.font)
                  let link = ''
                  if (r.link?.startsWith('#')) notes.add('Internal links became plain text.')
                  else if (r.link) link = '<a:hlinkClick r:id="' + rel('hyperlink', r.link, true) + '"/>'
                  return (
                    '<a:r><a:rPr sz="' +
                    Math.max(100, Math.min(400000, Math.round((r.size ?? b.size) * 50 * shrink))) +
                    '" b="' +
                    Number(r.bold ?? b.bold ?? false) +
                    '" i="' +
                    Number(r.italic ?? b.italic ?? false) +
                    '" u="' +
                    ((r.underline ?? b.underline) ? 'sng' : 'none') +
                    '" strike="' +
                    (r.strike ? 'sngStrike' : 'noStrike') +
                    '" baseline="' +
                    (r.up === 'super' ? 30000 : r.up === 'sub' ? -25000 : 0) +
                    '">' +
                    fill(r.color ?? b.color, b.opacity) +
                    (r.mark ? '<a:highlight>' + paint(r.mark) + '</a:highlight>' : '') +
                    family(font) +
                    link +
                    '</a:rPr><a:t>' +
                    esc(r.text) +
                    '</a:t></a:r>'
                  )
                })
                .join('') +
              '</a:p>'
            )
          })
          .join('') +
        '</' +
        tag +
        '>'
      )
    }
    function emit(b: Box): string {
      const name = b.name ?? b.role ?? b.type
      const shape = ++count
      if (b.type !== 'image' || assets.get(b.picture!)) shapeIds.set(b.id, shape)
      const nv = '<p:cNvPr id="' + shape + '" name="' + esc(name) + '" descr="' + esc(b.alt) + '"/>'
      if (b.locked) notes.add('Object locks were removed.')
      if (b.shrink) notes.add('Auto-shrinking text became fixed-size text.')
      if (b.runs?.some((r) => r.code)) notes.add('Code runs use Courier New.')
      if (b.source) notes.add('Linked content became a picture of its last state.')
      if (b.type === 'group') {
        if (b.opacity !== undefined) notes.add('Group opacity was removed.')
        const prev = groupScale
        groupScale *= b.h / (b.baseH ?? b.h)
        const inner = b.children.map(emit).join('')
        groupScale = prev
        return (
          '<p:grpSp><p:nvGrpSpPr>' + nv + '<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>' + xfrm(b) + '</p:grpSpPr>' + inner + '</p:grpSp>'
        )
      }
      if (b.type === 'image') {
        const image = blip(b.picture!, b)
        return image
          ? '<p:pic><p:nvPicPr>' +
              nv +
              '<p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill>' +
              image +
              '</p:blipFill><p:spPr>' +
              xfrm(b) +
              geometry(b) +
              '</p:spPr></p:pic>'
          : ''
      }
      if (b.type === 'table' || b.type === 'chart') {
        const chart = b.type === 'chart'
        if (!chart && b.opacity !== undefined) notes.add('Tables use opaque fills in PowerPoint.')
        const tall = chart ? [] : heights(b)
        const body = chart
          ? '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="' + chartIds.shift() + '"/>'
          : '<a:tbl><a:tblPr firstRow="' +
            Number(b.header !== false) +
            '"/><a:tblGrid>' +
            widths(b)
              .map((v) => '<a:gridCol w="' + unit(v) + '"/>')
              .join('') +
            '</a:tblGrid>' +
            tableGrid(d, b)
              .map((row, i) => '<a:tr h="' + unit(tall[i]) + '">' + row.map((c) => {
                const m = c.merge
                const across = !!m && c.column > m.column,
                  down = !!m && c.row > m.row
                const span = !across && m && m.colspan > 1 ? ' gridSpan="' + m.colspan + '"' : ''
                const rows = !down && m && m.rowspan > 1 ? ' rowSpan="' + m.rowspan + '"' : ''
                const margins = sides.map((side, k) => ' mar' + ['T', 'R', 'B', 'L'][k] + '="' + Math.min(2147483647, unit(c.insets?.[side] ?? c.padding)) + '"').join('')
                const edges = [3, 1, 0, 2].map((k) => {
                  const edge = c.borders?.[sides[k]]
                  const tag = 'a:ln' + ['T', 'R', 'B', 'L'][k]
                  return '<' + tag + (edge?.weight ? ' w="' + Math.min(20116800, unit(edge.weight)) + '"' : '') + '>' +
                    (edge && !edge.none && edge.weight !== 0 ? fill(edge.color ?? 'text') : '<a:noFill/>') + '</' + tag + '>'
                }).join('')
                return '<a:tc' + span + rows + (across ? ' hMerge="1"' : '') + (down ? ' vMerge="1"' : '') + '>' +
                  tx(c, true) + '<a:tcPr anchor="' + (c.vertical === 'top' ? 't' : c.vertical === 'bottom' ? 'b' : 'ctr') + '"' +
                  margins + '>' + edges + fill(c.fill) + '</a:tcPr></a:tc>'
              }).join('') + '</a:tr>')
              .join('') +
            '</a:tbl>'
        return (
          '<p:graphicFrame><p:nvGraphicFramePr>' +
          nv +
          '<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
          xfrm(b, true) +
          '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/' +
          (chart ? 'chart' : 'table') +
          '">' +
          body +
          '</a:graphicData></a:graphic></p:graphicFrame>'
        )
      }
      const text = b.type === 'text',
        line = b.shape === 'line'
      let geom = geometry(b)
      if (b.path) {
        const path = custom(b)
        if (path) geom = path
        else {
          const file = 'path' + media.size + '.svg'
          media.set(
            file,
            strToU8(
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
                (b.viewW ?? 100) +
                ' ' +
                (b.viewH ?? 100) +
                '" preserveAspectRatio="none"><path d="' +
                esc(b.path) +
                '" fill="' +
                color(d, b.fill ?? 'accent') +
                '"/></svg>',
            ),
          )
          notes.add('Paths with arcs or smooth curves became SVG pictures.')
          return (
            '<p:pic><p:nvPicPr>' +
            nv +
            '<p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' +
            rel('image', '../media/' + file) +
            '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>' +
            xfrm(b) +
            geom +
            '</p:spPr></p:pic>'
          )
        }
      }
      return (
        '<p:sp><p:nvSpPr>' +
        nv +
        '<p:cNvSpPr txBox="' +
        Number(text) +
        '"/><p:nvPr/></p:nvSpPr><p:spPr>' +
        xfrm(b) +
        geom +
        (text || line ? '<a:noFill/>' : fill(b.fill ?? 'accent', b.opacity)) +
        '<a:ln w="' +
        unit((b.weight ?? (line ? 5 : 2)) * (b.type === 'icon' ? b.w / (b.viewW ?? 100) : 1)) +
        (b.type === 'icon' ? '" cap="rnd' : '') +
        '">' +
        (b.stroke || line ? fill(b.stroke ?? 'accent', b.opacity) : '<a:noFill/>') +
        (b.type === 'icon' ? '<a:round/>' : '') +
        '</a:ln></p:spPr>' +
        (b.runs ? tx(b) : '') +
        '</p:sp>'
      )
    }
    const g = s.gradient,
      img = s.picture ? blip(s.picture) : ''
    const bg = img
      ? '<a:blipFill>' + img + '</a:blipFill>'
      : g
        ? '<a:gradFill><a:gsLst><a:gs pos="0">' +
          paint(g.from) +
          '</a:gs><a:gs pos="100000">' +
          paint(g.to) +
          '</a:gs></a:gsLst><a:lin ang="' +
          Math.round(((((g.angle ?? 0) % 360) + 360) % 360) * 60000) +
          '" scaled="1"/></a:gradFill>'
        : fill(s.background ?? 'background')
    const body = list.map(emit).join('')
    const transition = s.transition && s.transition !== 'none'
      ? '<p:transition><p:' + s.transition + (s.transition === 'zoom' ? ' dir="in"' : s.transition === 'wipe' ? ' dir="r"' : '') + '/></p:transition>'
      : ''
    const timing = writeTiming(list, shapeIds)
    patch(path, (xml) =>
      xml
        .replace('<p:sld ', '<p:sld show="' + Number(!s.hidden) + '" ')
        .replace(/<p:cSld[^>]*>/, () => '<p:cSld name="' + esc(s.name ?? s.layout ?? '') + '"><p:bg><p:bgPr>' + bg + '</p:bgPr></p:bg>')
        .replace(/<\/p:grpSpPr>[\s\S]*?<\/p:spTree>/, () => '</p:grpSpPr>' + body + '</p:spTree>')
        .replace('</p:sld>', transition + timing + '</p:sld>'),
    )
    patch('ppt/slides/_rels/slide' + (i + 1) + '.xml.rels', (xml) => xml.replace('</Relationships>', () => links + '</Relationships>'))
  })
  for (const [file, bytes] of media) zip['ppt/media/' + file] = new Uint8Array(bytes)
  patch('[Content_Types].xml', (xml) =>
    ['svg', 'png'].reduce(
      (a, k) =>
        a.includes('Extension="' + k + '"')
          ? a
          : a.replace('</Types>', '<Default Extension="' + k + '" ContentType="image/' + (k === 'svg' ? 'svg+xml' : 'png') + '"/></Types>'),
      xml,
    ),
  )
  if (d.footer || d.numbers) notes.add('Footers and slide numbers became editable text boxes.')
  if (pages.some((s) => s.layout && s.layout !== 'blank')) notes.add('Layouts became positioned objects on the slide master’s blank layout.')
  return { data: zipSync(zip, { level: 5 }), notes: [...notes] }
}
// Width by height of a PNG or an SVG.
function shapeOf(bytes: Uint8Array, svg: boolean) {
  if (svg) {
    const tag = /<svg\b[^>]*>/.exec(strFromU8(bytes))?.[0] ?? ''
    const [, , w, h] = (/\sviewBox="([^"]*)"/.exec(tag)?.[1] ?? '').trim().split(/[\s,]+/).map(Number)
    // Without a view box its own size gives the shape.
    return w / h || parseFloat(/\swidth="([\d.]+)/.exec(tag)?.[1] ?? '') / parseFloat(/\sheight="([\d.]+)/.exec(tag)?.[1] ?? '')
  }
  if (bytes.length < 24) return 0
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  return view.getUint32(16) / view.getUint32(20)
}

export const formats: Format[] = [
  { ext: 'pptx', title: 'PowerPoint', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', write, read },
]
