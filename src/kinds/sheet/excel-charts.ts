import { escapeXml as e, attr, every, kid, kids, nameOf, type Element } from '../../work/xml'
import { absolute, quote } from './calc'
import { colorsOf } from './draw'
import { col, point, rect, charts, groupings, labelFields, MAXC, MAXR, schema, type Grid, type Chart, range } from './grid'
import { newId } from '../../work/model'
export const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const a = 'http://schemas.openxmlformats.org/drawingml/2006/main',
  c = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
export function drawing(charts: Chart[]) {
  return (
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="' +
    a +
    '" xmlns:c="' +
    c +
    '" xmlns:r="' +
    rel +
    '">' +
    charts
      .map((chart, i) => {
        const p = point(chart.anchor)
        return (
          '<xdr:oneCellAnchor><xdr:from><xdr:col>' +
          (p.c - 1) +
          '</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>' +
          (p.r - 1) +
          '</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="' +
          Math.round((chart.width ?? 440) * 9525) +
          '" cy="' +
          Math.round((chart.height ?? 266) * 9525) +
          '"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="' +
          (i + 2) +
          '" name="Chart ' +
          (i + 1) +
          '"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="' +
          c +
          '"><c:chart r:id="rId' +
          (i + 1) +
          '"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>'
        )
      })
      .join('') +
    '</xdr:wsDr>'
  )
}
const positions = { bottom: 'b', top: 't', left: 'l', right: 'r', topRight: 'tr' }
const titleXml = (title: string) =>
  '<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>' + e(title) + '</a:t></a:r></a:p></c:rich></c:tx></c:title>'
const titleOf = (node?: Element) =>
  (every(node, 't').map((t) => t.textContent).join('') || kid(node, 'tx', 'strRef', 'strCache', 'pt', 'v')?.textContent || '').slice(0, 255)
export function chartXml(chart: Chart, g: Grid) {
  const p = rect(chart.range),
    kind = chart.kind,
    pie = kind === 'pie' || kind === 'donut',
    scatter = kind === 'scatter'
  const prefix = e(quote(g.page.name)) + '!'
  const title = titleXml(chart.title)
  const labels = chart.labels
  const labelXml = labels
    ? '<c:dLbls>' + (labels.position ? '<c:dLblPos val="' + labels.position + '"/>' : '') +
      labelFields.slice(0, -1).filter((k) => labels[k] !== undefined).map((k) => '<c:' + k + ' val="' + Number(labels[k]) + '"/>').join('') +
      (labels.separator !== undefined ? '<c:separator>' + e(labels.separator) + '</c:separator>' : '') +
      (labels.showLeaderLines !== undefined ? '<c:showLeaderLines val="' + Number(labels.showLeaderLines) + '"/>' : '') + '</c:dLbls>'
    : ''
  function data(x: number, numeric: boolean) {
    const key = col(x),
      tag = numeric ? 'num' : 'str',
      n = p.b - p.r
    let pts = ''
    for (let i = 0; i < n; i++) {
      const v = g.value(p.r + 1 + i, x)
      if (v !== undefined && (!numeric || typeof v === 'number')) pts += '<c:pt idx="' + i + '"><c:v>' + e(v) + '</c:v></c:pt>'
    }
    return (
      '<c:' +
      tag +
      'Ref><c:f>' +
      prefix +
      absolute(key + (p.r + 1) + ':' + key + p.b) +
      '</c:f><c:' +
      tag +
      'Cache>' +
      (numeric ? '<c:formatCode>General</c:formatCode>' : '') +
      '<c:ptCount val="' +
      n +
      '"/>' +
      pts +
      '</c:' +
      tag +
      'Cache></c:' +
      tag +
      'Ref>'
    )
  }
  function group(type: string, from: number, to: number) {
    const bar = type === 'column' || type === 'bar',
      tag = (bar ? 'bar' : type === 'donut' ? 'doughnut' : type) + 'Chart'
    let xml = '<c:' + tag + '>'
    const grouping = chart.grouping ?? 'clustered'
    if (bar) xml += '<c:barDir val="' + (type === 'bar' ? 'bar' : 'col') + '"/><c:grouping val="' + grouping + '"/>'

    else if (scatter) xml += '<c:scatterStyle val="marker"/>'
    else if (!pie) xml += '<c:grouping val="standard"/>'
    else xml += '<c:varyColors val="1"/>'
    const cat = scatter ? 'xVal' : 'cat',
      v = scatter ? 'yVal' : 'val'
    for (let x = from; x <= to; x++) {
      const i = x - p.c - 1,
        color = colorsOf(chart, g)[i % colorsOf(chart, g).length],
        label = g.text(p.r, x)
      xml +=
        '<c:ser><c:idx val="' +
        i +
        '"/><c:order val="' +
        i +
        '"/><c:tx><c:strRef><c:f>' +
        prefix +
        absolute(col(x) + p.r) +
        '</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>' +
        e(label) +
        '</c:v></c:pt></c:strCache></c:strRef></c:tx>'
      if (color) xml += '<c:spPr><a:solidFill><a:srgbClr val="' + color.slice(1, 7) + '"/></a:solidFill></c:spPr>'
      xml += '<c:' + cat + '>' + data(p.c, scatter) + '</c:' + cat + '><c:' + v + '>' + data(x, true) + '</c:' + v + '></c:ser>'
    }
    xml += labelXml
    if (bar && grouping !== 'clustered') xml += '<c:overlap val="100"/>'
    if (!pie) xml += '<c:axId val="1"/><c:axId val="2"/>'
    if (type === 'donut') xml += '<c:holeSize val="55"/>'
    return xml + '</c:' + tag + '>'
  }
  function axis(id: number, pos: string) {
    const tag = id === 1 && !scatter ? 'catAx' : 'valAx',
      axisTitle = id === 1 ? chart.axisTitles?.category : chart.axisTitles?.value
    return (
      '<c:' +
      tag +
      '><c:axId val="' +
      id +
      '"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="' +
      pos +
      '"/>' + (axisTitle ? titleXml(axisTitle) : '') + '<c:tickLblPos val="nextTo"/><c:crossAx val="' +
      (3 - id) +
      '"/><c:crosses val="autoZero"/></c:' +
      tag +
      '>'
    )
  }
  const split = Math.min(p.d, p.c + (chart.columnSeries ?? 1))
  const legend = chart.legend === 'none' ? '' : '<c:legend><c:legendPos val="' + positions[chart.legend ?? 'bottom'] + '"/></c:legend>'
  const plot =
    kind === 'combined'
      ? group('column', p.c + 1, split) + (p.d > split ? group('line', split + 1, p.d) : '')
      : group(kind, p.c + 1, pie ? p.c + 1 : p.d)
  return (
    '<c:chartSpace xmlns:c="' +
    c +
    '" xmlns:a="' +
    a +
    '"><c:chart>' +
    title +
    '<c:plotArea><c:layout/>' +
    plot +
    (pie ? '' : axis(1, kind === 'bar' ? 'l' : 'b') + axis(2, kind === 'bar' ? 'b' : 'l')) +
    '</c:plotArea>' + legend + '<c:plotVisOnly val="1"/></c:chart></c:chartSpace>'
  )
}
export function readChart(root: Element, anchor: Element, parent: string, notes: Set<string>): Chart | undefined {
  const plot = every(root, 'plotArea')[0],
    groups = kids(plot).filter((i) => nameOf(i).endsWith('Chart'))
  if (!groups.length) return
  const bars = groups.find((g) => nameOf(g) === 'barChart'),
    lines = groups.find((g) => nameOf(g) === 'lineChart'),
    combined = groups.length === 2 && bars && lines && attr(kid(bars, 'barDir'), 'val') !== 'bar'
  if (groups.length > 1 && !combined) return
  const primary = combined ? bars : groups[0],
    tag = nameOf(primary).replace('Chart', ''),
    columnSeries = combined ? kids(bars, 'ser').length : undefined
  const kind =
    combined
      ? 'combined'
      : tag === 'doughnut'
        ? 'donut'
        : tag === 'bar' && attr(kid(groups[0], 'barDir'), 'val') !== 'bar'
          ? 'column'
          : tag
  if (combined && kids(plot).filter((i) => ['catAx', 'valAx', 'dateAx'].includes(nameOf(i))).length > 2)
    notes.add('Combined charts with a secondary axis use shared axes.')
  const refs = every(plot, 'f').slice(0, 1600)
    .flatMap(
      (f) =>
        (f.textContent ?? '')
          .split('!')
          .at(-1)!
          .replaceAll('$', '')
          .match(/[A-Z]{1,3}\d+/g) ?? [],
    )
    .map(point)
    .filter((p) => p.r >= 1 && p.r <= MAXR && p.c >= 1 && p.c <= MAXC)
  if (!refs.length || !charts.some((k) => k === kind)) return
  const min = Math.min(...refs.map((p) => p.r)),
    r = every(plot, 'tx').length ? min : Math.max(1, min - 1)
  const source =
    col(Math.min(...refs.map((p) => p.c))) + r + ':' + col(Math.max(...refs.map((p) => p.c))) + Math.max(...refs.map((p) => p.r))
  if (!range.safeParse(source).success) return
  const from = kid(anchor, 'from'),
    ext = kid(anchor, 'ext')
  if (!ext) notes.add('Chart offsets and two-cell sizes were approximated.')
  const colors = every(plot, 'ser')
    .map((s) => attr(kid(s, 'spPr', 'solidFill', 'srgbClr'), 'val'))
    .filter((v) => v && /^[\da-f]{6}$/i.test(v))
    .map((v) => '#' + v)
  const rawGroup = attr(kid(primary, 'grouping'), 'val'),
    grouping = groupings.find((v) => v === rawGroup),
    legendNode = kid(root, 'chart', 'legend'),
    position = attr(kid(legendNode, 'legendPos'), 'val'),
    legend = legendNode ? Object.entries(positions).find(([, v]) => v === position)?.[0] ?? 'right' : 'none',
    axes = kids(plot).filter((i) => ['catAx', 'valAx', 'dateAx'].includes(nameOf(i))),
    cat = axes.find((i) => nameOf(i) !== 'valAx') ?? axes[0],
    axisTitles = { category: titleOf(kid(cat, 'title')), value: titleOf(kid(axes.find((v) => v !== cat), 'title')) },
    labelsNode = groups.map((g) => kid(g, 'dLbls')).find(Boolean) ?? every(plot, 'dLbls')[0]
  if (labelsNode && every(plot, 'dLbl').length) notes.add('Individual chart label overrides were omitted.')
  const labels = labelsNode && schema.chart.shape.labels.safeParse({
    ...Object.fromEntries(labelFields.flatMap((k) => {
      const node = kid(labelsNode, k)
      return node ? [[k, !['0', 'false'].includes(attr(node, 'val') ?? '1')]] : []
    })),
    position: attr(kid(labelsNode, 'dLblPos'), 'val'),
    separator: kid(labelsNode, 'separator')?.textContent?.slice(0, 32),
  }).data
  const r0 = Number(kid(from, 'row')?.textContent ?? 0),
    c0 = Number(kid(from, 'col')?.textContent ?? 0)
  if (!Number.isInteger(r0) || !Number.isInteger(c0) || r0 < 0 || c0 < 0 || r0 >= MAXR || c0 >= MAXC) return
  const to = kid(anchor, 'to')
  const size = (tag: 'cx' | 'cy', axis: 'row' | 'col', from: number, unit: number, fallback: number) =>
    Number(attr(ext, tag)) / 9525 || (Number(kid(to, axis)?.textContent) - from) * unit || fallback
  const data = schema.chart.safeParse({
    kind,
    title: titleOf(kid(root, 'chart', 'title')),
    anchor: col(c0 + 1) + (r0 + 1),
    range: source,
    width: Math.max(180, Math.min(2000, size('cx', 'col', c0, 112, 440))),
    height: Math.max(120, Math.min(1600, size('cy', 'row', r0, 27, 266))),
    colors: colors.length ? colors.slice(0, 16) : undefined,
    grouping,
    axisTitles: axisTitles.category || axisTitles.value ? axisTitles : undefined,
    legend,
    labels,
    columnSeries: columnSeries && columnSeries !== 1 ? columnSeries : undefined,
  })
  return data.success ? { type: 'chart', in: parent, at: 'a0', id: newId(), ...data.data } : undefined
}
