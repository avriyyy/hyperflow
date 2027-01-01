import type { Drawing, DrawTools } from '../../work/kind'
import type { Items } from '../../work/model'
import { escapeXml as esc } from '../../work/xml'
import { carry, dark, mix } from '../../work/legible'
import { calculated } from './calc'
import { address, col, contains, display, Grid, pages, point, range, rect, type Cell, type Chart, type Style } from './grid'
import { ordered } from './operations'

const palette = ['#257567', '#4973b5', '#dc8633', '#965daf', '#c74e6a', '#37a5af']
// Excel gets the same ones, so a chart does not change on its way.
export const colorsOf = (chart: Chart, g: Grid) => chart.colors ?? (g.page.palette?.length ? g.page.palette : palette)
// Colors made for white paper, as they are needed on what is behind.
const carrying = (on?: string[]) => ({
  words: (c: string) => (on ? carry(c, '#ffffff', on, 4.5) : c),
  mark: (c: string) => (on ? carry(c, '#ffffff', on, 3) : c),
  // Lines that only guide the eye stay as faint as they are on white.
  faint: (c: string, share: number) => (on ? mix(on[0], dark(on[0]) ? '#ffffff' : '#000000', share) : c),
})
export function chartDrawing(g: Grid, chart: Chart, on?: string[]): Drawing {
  const look = carrying(on)
  const w = chart.width ?? 440,
    h = chart.height ?? 266,
    a = rect(chart.range),
    kind = chart.kind,
    colors = colorsOf(chart, g)
  const color = (i: number) => esc(look.mark(colors[i % colors.length]))
  const rows = (ordered(g) ?? Array.from({ length: Math.min(a.b - a.r, 2000) }, (_, i) => a.r + i + 1))
    .filter((r) => r > a.r && r <= a.b)
    .slice(0, 2000)
  const n = rows.length,
    labels = rows.map((r) => g.text(r, a.c)),
    series = Array.from({ length: Math.min(16, a.d - a.c) }, (_, i) => ({
      label: g.text(a.r, a.c + i + 1),
      values: rows.map((r) => Number(g.value(r, a.c + i + 1)) || 0),
    }))
  let s = on ? '' : '<rect width="100%" height="100%" rx="5" fill="white" stroke="#d9dce1"/>'
  const label = (x: number, y: number, v: string, anchor = 'start', size = 10, fill = '#545d68') =>
    '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '" font-size="' + size + '" fill="' + look.words(fill) + '">' + esc(v) + '</text>'
  // A letter is about half as wide as it is high.
  const short = (v: string, room: number) => (v.length * 5.4 <= room ? v : v.slice(0, Math.max(3, Math.floor(room / 5.4) - 1)).trimEnd() + '…')
  const line = (x: number, y: number, x2: number, y2: number) => '<path d="M' + x + ' ' + y + ' L' + x2 + ' ' + y2 + '" stroke="' + look.faint('#e8ebed', 0.1) + '"/>'
  const bar = (x: number, y: number, width: number, height: number, i: number) =>
    '<rect x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '" fill="' + color(i) + '"/>'
  const legend = chart.legend ?? 'bottom',
    sideLegend = ['left', 'right', 'topRight'].includes(legend)
  const valuesLabel = (title: string, category: string, value: string, percent?: string) =>
    [chart.labels?.showSerName && title, chart.labels?.showCatName && category, chart.labels?.showVal && value,
      chart.labels?.showPercent && percent].filter((v) => v !== false && v !== undefined).join(chart.labels?.separator ?? ', ')
  s += label(16, 25, chart.title, 'start', 14, '#192533')
  if (kind === 'pie' || kind === 'donut') {
    const values = series[0]?.values.map(Math.abs) ?? [],
      sum = values.reduce((a, b) => a + b, 0)
    const radius = Math.min(w * 0.23, (h - 60) / 2),
      x = legend === 'left' ? w * 0.65 : w * 0.32,
      y = h / 2 + 13
    let start = 0
    values.forEach((v, i) => {
      if (!v) return
      const part = v / sum,
        r = kind === 'pie' ? radius / 2 : radius * 0.73,
        circumference = 2 * Math.PI * r
      s +=
        '<circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="' +
        r +
        '" stroke="' +
        color(i) +
        '" stroke-width="' +
        (radius - r) * 2 +
        '" fill="none" stroke-dasharray="' +
        part * circumference +
        ' ' +
        (1 - part) * circumference +
        '" stroke-dashoffset="' +
        -start * circumference +
        '" transform="rotate(-90 ' +
        x +
        ' ' +
        y +
        ')"/>'
      start += part
      const percent = Math.round(part * 100) + '%',
        words = valuesLabel(series[0]?.label ?? '', labels[i], String(v), percent)
      if (words) {
        const theta = (start - part / 2) * Math.PI * 2 - Math.PI / 2
        s += label(x + Math.cos(theta) * radius * 0.75, y + Math.sin(theta) * radius * 0.75, words, 'middle')
      }
      if (legend !== 'none' && i * 19 < h - 65) {
        const lx = legend === 'left' ? 16 : w * 0.62
        s += bar(lx, 46 + i * 19, 9, 9, i) + label(lx + 14, 55 + i * 19, labels[i] + ' ' + percent)
      }
    })
  } else if (n && series.length) {
    const isBar = ['column', 'bar', 'combined'].includes(kind),
      grouped = isBar && (chart.grouping === 'stacked' || chart.grouping === 'percentStacked'),
      percentStacked = grouped && chart.grouping === 'percentStacked',
      columns = kind === 'combined' ? Math.min(series.length, chart.columnSeries ?? 1) : series.length
    const totals = labels.map((_, i) => series.slice(0, columns).reduce((sum, s) => sum + Math.abs(s.values[i]), 0)),
      positive = labels.map(() => 0),
      negative = labels.map(() => 0)
    const positions = series.map(({ values }, j) => values.map((v, i) => {
      if (!grouped || j >= columns) return [0, v]
      const base = v < 0 ? negative : positive,
        from = base[i],
        to = (base[i] += percentStacked ? v / (totals[i] || 1) : v)
      return [from, to]
    }))
    const vals = positions.flat(2),
      min = Math.min(0, ...vals),
      max = Math.max(0, ...vals)
    const rough = (max - min || 1) / 4,
      pow = 10 ** Math.floor(Math.log10(rough))
    const step = ([1, 2, 2.5, 5, 10].find((v) => v * pow >= rough) ?? 10) * pow
    const lo = Math.floor(min / step) * step,
      hi = Math.ceil(max / step) * step || (lo ? 0 : 1)
    const x0 = (kind === 'bar' ? Math.max(48, Math.min(w * 0.34, Math.max(...labels.map((v) => v.length)) * 5.4 + 20)) : 55) + (legend === 'left' ? Math.min(92, w / 5) : 0),
      y0 = legend === 'top' ? 61 : 46,
      W = w - x0 - 18 - (sideLegend && legend !== 'left' ? Math.min(92, w / 5) : 0),
      H = Math.max(20, h - y0 - (legend === 'bottom' ? 49 : 35))
    const scale = (v: number) => (v - lo) / (hi - lo),
      y = (v: number) => y0 + H * (1 - scale(v)),
      x = (v: number) => x0 + W * scale(v)
    const raw = rows.map((r) => Number(g.value(r, a.c))),
      xmin = Math.min(...raw),
      xmax = Math.max(...raw)
    const xpos = (i: number) => x0 + W * (kind === 'scatter' && xmax > xmin ? (raw[i] - xmin) / (xmax - xmin) : (i + 0.5) / n)
    const percent = percentStacked || series.every((_, i) => g.style(rows[0], a.c + i + 1).format === 'percent')
    const fmt = new Intl.NumberFormat(g.page.locale ?? 'en-US', { style: percent ? 'percent' : 'decimal', notation: 'compact', maximumFractionDigits: 1 })
    for (let i = 0; i <= Math.round((hi - lo) / step); i++) {
      const v = lo + step * i
      s +=
        kind === 'bar'
          ? line(x(v), y0, x(v), y0 + H) + label(x(v), y0 + H + 15, fmt.format(v), 'middle')
          : line(x0, y(v), x0 + W, y(v)) + label(x0 - 7, y(v) + 3, fmt.format(v), 'end')
    }
    const every = Math.ceil(n / (kind === 'bar' ? H / 18 : W / 58))
    labels.forEach((v, i) => {
      if (i % every) return
      s +=
        kind === 'bar'
          ? label(x0 - 6, y0 + ((i + 0.5) * H) / n + 3, short(v, x0 - 14), 'end')
          : label(xpos(i), y0 + H + 15, short(v, (W / n) * every - 4), 'middle')
    })
    const axes = chart.axisTitles
    if (axes?.category)
      s += kind === 'bar' ? label(x0 - 12, y0 - 8, axes.category, 'end') : label(x0 + W / 2, y0 + H + 30, axes.category, 'middle')
    if (axes?.value)
      s += kind === 'bar' ? label(x0 + W / 2, y0 + H + 30, axes.value, 'middle') : label(x0 - 7, y0 - 10, axes.value, 'end')
    series.forEach(({ label: title, values }, j) => {
      const k = kind === 'combined' ? (j >= columns ? 'line' : 'column') : kind
      if (k === 'area' || k === 'line') {
        const path = values.map((v, i) => (i ? 'L' : 'M') + xpos(i) + ' ' + y(v)).join(' ')
        if (k === 'area')
          s +=
            '<path d="' +
            path +
            ' L' +
            xpos(n - 1) +
            ' ' +
            y(0) +
            ' L' +
            xpos(0) +
            ' ' +
            y(0) +
            'Z" fill="' +
            color(j) +
            '" opacity=".19"/>'
        s += '<path d="' + path + '" stroke="' + color(j) + '" stroke-width="2.4" fill="none"/>'
      }
      values.forEach((v, i) => {
        const count = grouped ? 1 : columns,
          slot = grouped ? 0 : j,
          [from, to] = positions[j][i]
        if (k === 'column')
          s += bar(xpos(i) + ((slot / count - 0.5) * W * 0.72) / n, Math.min(y(from), y(to)), (W * 0.72) / n / count, Math.abs(y(to) - y(from)), j)
        else if (k === 'bar')
          s += bar(Math.min(x(from), x(to)), y0 + ((i + 0.14 + (0.72 * slot) / count) * H) / n, Math.abs(x(to) - x(from)), (H * 0.72) / n / count, j)
        else if (k === 'scatter' || n <= 25) s += '<circle cx="' + xpos(i) + '" cy="' + y(v) + '" r="3" fill="' + color(j) + '"/>'
        if (chart.labels && n * series.length <= 100) {
          const words = valuesLabel(title, labels[i], String(v), percentStacked ? fmt.format(to - from) : undefined)
          if (words) s += k === 'bar'
            ? label(x(to) + 3, y0 + ((i + 0.5) * H) / n, words)
            : label(xpos(i), y(to) - 4, words, 'middle')
        }
      })
      if (legend !== 'none') {
        const lx = sideLegend ? (legend === 'left' ? 12 : x0 + W + 8) : 16 + (j * (w - 28)) / series.length,
          ly = sideLegend ? (legend === 'topRight' ? 33 : y0) + j * 15 : legend === 'top' ? 35 : h - 13
        s += bar(lx, ly - 8, 9, 9, j) + label(lx + 14, ly, short(title, sideLegend ? 62 : (w - 30) / series.length - 20))
      }
    })
  }
  return {
    w,
    h,
    svg: '<svg viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg" font-family="Arial, sans-serif">' + s + '</svg>',
  }
}

export function layout(g: Grid, r: number, c: number, w: number, h: number, measure: (text: string, s: Style) => number, cell: Cell = g.get(r, c)) {
  const meta = g.meta(r, c),
    style = g.style(r, c, true, cell, meta),
    v = cell.v ?? g.values.get(col(c) + r),
    bar = meta.rules.length ? g.conditional.cell(r, c, v, meta.rules).bar : undefined
  const check = meta.type === 'checkbox'
  let text = check ? (v ? '☑' : '☐') : (display(v, style, g.page.locale) || (v === undefined ? cell.link ?? '' : ''))
  const size = style.size ?? 13,
    align = style.align ?? (check || typeof v === 'boolean' ? 'center' : typeof v === 'number' ? 'right' : 'left')
  const width = Math.max(1, w - (meta.choices ? 24 : 12))
  if (typeof v === 'number' && measure(text, style) > width)
    text = '#'.repeat(Math.max(1, Math.floor(width / Math.max(1, measure('#', style)))))
  const lines: string[] = []
  for (const str of (bar?.showValue === false ? [] : text.split('\n'))) {
    if (!style.wrap) {
      lines.push(str)
      break
    }
    let current = ''
    for (const word of str.split(' ')) {
      if (current && measure(current + ' ' + word, style) > width) {
        lines.push(current)
        current = ''
      }
      current += (current ? ' ' : '') + word
      if (lines.length * size > h) break
    }
    lines.push(current)
  }
  return { style, size, align, lines, choice: !!meta.choices, bar }
}
export function draw(items: Items, part: string | undefined, tools: DrawTools): Drawing {
  const [id, spec] = part?.split('!') ?? [],
    item = items.get(id),
    all = pages(items)
  const p = all.find((p) => p.id === (item?.in ?? id)) ?? all[0]
  if (!p) return { w: 1, h: 1, svg: '<svg viewBox="0 0 1 1" xmlns="http://www.w3.org/2000/svg"/>' }
  const g = new Grid(items, p, calculated(items))
  if (item?.type === 'chart') return chartDrawing(g, item as Chart, tools.on)
  const look = carrying(tools.on)
  // A star is everything that has something in it, however much that is by now.
  const picked = spec === '*' ? 'A1:' + address({ r: g.b, c: g.d }) : (spec ?? item?.range ?? id)
  const custom = range.safeParse(picked).success
  const a = custom ? rect(String(picked)) : { r: 1, c: 1, b: Math.max(12, g.b), d: Math.max(7, g.d) }
  const xs = new Map<number, number>(),
    ys = new Map<number, number>()
  let w = 0,
    h = 0
  for (let c = a.c; c <= a.d && w < (custom ? 5000 : 1250); c++)
    if (g.width(c)) {
      xs.set(c, w)
      w += g.width(c)
    }
  for (const r of ordered(g) ?? Array.from({ length: Math.min(a.b - a.r + 1, 600) }, (_, i) => a.r + i)) {
    if (r < a.r || r > a.b || !g.height(r)) continue
    ys.set(r, h)
    h += g.height(r)
    if (h >= (custom ? 6000 : 740)) break
  }
  let svg = tools.on ? '' : '<rect width="100%" height="100%" fill="white"/>'
  const font = (s: Style) => ({ family: s.font ?? 'Arial', size: s.size ?? 13, weight: s.bold ? 700 : 400, italic: s.italic })
  for (const [r, y] of ys)
    for (const [c, x] of xs) {
      const merge = g.merges.find((a) => contains(a, r, c))
      if (merge && (r !== merge.r || c !== merge.c)) continue
      const W = merge ? (xs.get(merge.d + 1) ?? w) - x : g.width(c),
        H = merge ? (ys.get(merge.b + 1) ?? h) - y : g.height(r)
      const { style: s, size, align, lines, choice, bar } = layout(g, r, c, W, H, (v, s) => tools.measure(v, font(s)))
      svg +=
        '<svg x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        W +
        '" height="' +
        H +
        '" overflow="hidden"><rect width="100%" height="100%" fill="' +
        esc(s.fill ?? (tools.on ? 'none' : 'white')) +
        '" stroke="' +
        (p.gridlines === false ? 'none' : look.faint('#dfe3e8', 0.14)) +
        '"/>'
      if (bar) svg += '<rect x="' + (2 + bar.left * (W - 4)) + '" y="3" width="' + bar.width * (W - 4) + '" height="' + Math.max(0, H - 6) + '" fill="' + esc(bar.color) + '" opacity="0.65"/>'
      const face = tools.font(font(s)),
        ink = s.color ?? '#202931'
      lines.forEach((v, i) => {
        if (v)
          svg +=
            '<text x="' +
            (align === 'right' ? W - 6 : align === 'center' ? W / 2 : 6) +
            '" y="' +
            (H / 2 + size * 0.35 + (i - (lines.length - 1) / 2) * size * 1.2) +
            '" font-family="' +
            esc(face.family) +
            '" font-weight="' +
            face.weight +
            '" font-size="' +
            size +
            '" font-style="' +
            (s.italic ? 'italic' : 'normal') +
            '" text-decoration="' +
            (s.underline ? 'underline' : s.strike ? 'line-through' : 'none') +
            '" text-anchor="' +
            (align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start') +
            '" fill="' +
            esc(s.fill ? ink : look.words(ink)) +
            '">' +
            esc(v) +
            '</text>'
      })
      if (choice) svg += '<path d="M' + (W - 16) + ' ' + (H / 2 - 2) + 'h8l-4 5Z" fill="' + (s.fill ? '#505967' : look.mark('#505967')) + '"/>'
      const paths = { top: 'M0 1h' + W, bottom: 'M0 ' + (H - 1) + 'h' + W, left: 'M1 0v' + H, right: 'M' + (W - 1) + ' 0v' + H }
      for (const [k, v] of Object.entries(s.borders ?? {}))
        svg += '<path d="' + paths[k as keyof typeof paths] + '" stroke="' + esc(s.fill ? v : look.mark(v)) + '"/>'
      svg += '</svg>'
    }
  for (const chart of g.charts) {
    const { r, c } = point(chart.anchor),
      x = xs.get(c),
      y = ys.get(r)
    if (x === undefined || y === undefined) continue
    const d = chartDrawing(g, chart, tools.on)
    svg += d.svg.replace('<svg ', '<svg x="' + x + '" y="' + y + '" width="' + d.w + '" height="' + d.h + '" ')
    if (!custom || spec === '*') {
      w = Math.max(w, x + d.w)
      h = Math.max(h, y + d.h)
    }
  }
  w = Math.max(1, w)
  h = Math.max(1, h)
  return { w, h, svg: '<svg viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">' + svg + '</svg>' }
}
