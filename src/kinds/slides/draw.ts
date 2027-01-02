import type { DrawTools, Run } from '../../work/kind'
import { contrast } from '../../work/legible'
import { escapeXml as esc, link } from '../../work/xml'
import { cellKey, cellStyle, cellText, columnCount, sides, spans } from './table'
import { color, foot, type Box, type Deck, type Page } from './layout'

// The synchronous check has no font service. Use approximate glyph widths, then
// the very same line breaking as the drawing.
export const estimate: DrawTools = {
  measure: (s, f) =>
    [...s].reduce(
      (n, c) => n + (/[ilI.,' !|:]/.test(c) ? 0.27 : /[MW@]/.test(c) ? 0.86 : /[A-Z]/.test(c) ? 0.66 : c.charCodeAt(0) > 0x2fff ? 1 : 0.52),
      0,
    ) *
    f.size *
    (f.weight >= 700 ? 1.04 : 1),
  font: (f) => f,
  picture: () => undefined,
}

export function paragraphs(b: Box) {
  const out: Run[][] = [[]]
  for (const r of b.runs ?? []) {
    r.text.split('\n').forEach((text, i) => {
      if (i) out.push([])
      if (text) out.at(-1)!.push({ ...r, text })
    })
  }
  return out.map((runs, i) => ({
    runs,
    align: b.align ?? 'left',
    level: b.level ?? 0,
    list: b.list ?? 'none',
    lineHeight: b.lineHeight ?? 1.16,
    spaceBefore: b.spaceBefore,
    spaceAfter: b.spaceAfter,
    firstIndent: b.firstIndent,
    leftIndent: b.leftIndent,
    bulletColor: b.bulletColor,
    bulletChar: b.bulletChar,
    ...b.paragraphs?.[i],
  }))
}

export function indents(p: ReturnType<typeof paragraphs>[number], size: number) {
  const list = p.list !== 'none'
  const left = p.leftIndent ?? (p.level + (list ? 1.3 : 0)) * size
  return { left, first: p.firstIndent ?? (list ? -1.3 * size : 0) }
}

export function flow(b: Box, t: DrawTools, insets?: Partial<Record<(typeof sides)[number], number>>) {
  const padding = b.padding ?? 0,
    { top = padding, right = padding, bottom = padding, left: inset = padding } = insets ?? {},
    available = b.w - inset - right
  const block = paragraphs(b)
  function wrap(scale: number) {
    let y = 0,
      width = 0, minX = 0
    const parts: { paragraph: number; x: number; y: number; w: number; look: { size: number; family: string; weight: number; italic?: boolean }; r: Run }[] = []
    let ordinal = 0
    for (const [paragraph, p] of block.entries()) {
      const size = b.size * scale
      const { left, first } = indents(p, size / scale)
      y += (p.spaceBefore ?? 0) * scale
      let x = (left + first) * scale,
        start = parts.length,
        max = 0
      const limit = available
      function end(last = false) {
        const height = max || size
        const stride = height * (p.lineHeight ?? 1.16)
        const free = Math.max(0, limit - x)
        const dx = p.align === 'center' ? free / 2 : p.align === 'right' ? free : 0
        let spaces = 0
        if (!last && p.align === 'justify') for (let i = start; i < parts.length; i++) if (/^\s+$/.test(parts[i].r.text)) spaces++
        let extra = 0
        for (let i = start; i < parts.length; i++) {
          const a = parts[i]
          a.y = y + height * 0.81 + (stride - height) / 2 + (a.r.up === 'super' ? -height * 0.34 : a.r.up === 'sub' ? height * 0.16 : 0)
          a.x += dx + inset + extra
          minX = Math.min(minX, a.x)
          if (spaces && /^\s+$/.test(a.r.text)) extra += free / spaces
        }
        width = Math.max(width, x)
        start = parts.length
        y += stride
        x = left * scale
        max = 0
      }
      function add(r: Run) {
        const look = {
          family: r.font ?? (r.code ? 'monospace' : b.font),
          size: (r.size ?? b.size) * scale * (r.up ? 0.7 : 1),
          weight: (r.bold ?? b.bold) ? 700 : 400,
          italic: r.italic ?? b.italic,
        }
        for (const text of r.text.match(/\S+|[^\S\n]+/gu) ?? []) {
          const w = t.measure(text, look)
          if (x + w > limit && parts.length > start && text.trim()) end()
          if (!text.trim() && x + w > limit) continue
          if (w > limit && text.length > 1) {
            for (const char of text) {
              const cw = t.measure(char, look)
              if (x + cw > limit && parts.length > start) end()
              parts.push({ paragraph, x, y, w: cw, look, r: { ...r, text: char } })
              x += cw
              max = Math.max(max, look.size)
            }
          } else {
            parts.push({ paragraph, x, y, w, look, r: { ...r, text } })
            x += w
            max = Math.max(max, look.size)
          }
        }
      }
      if (p.list !== 'none') {
        add({ text: p.list === 'number' ? String(++ordinal) + '.' : p.bulletChar ?? '•', color: p.bulletColor ?? p.runs[0]?.color })
        x = Math.max(x + size * 0.18, left * scale)
      } else ordinal = 0
      p.runs.forEach(add)
      end(true)
      y += (p.spaceAfter ?? 0) * scale
    }
    const h = y + top + bottom,
      offset = top + Math.max(0, b.h - h) * (b.vertical === 'bottom' ? 1 : b.vertical === 'middle' ? 0.5 : 0)
    return { parts, width: Math.max(minX < 0 ? b.w - minX : 0, width + inset + right), height: h, offset, scale }
  }
  let out = wrap(1)
  if (b.shrink) for (let i = 0; i < 12 && (out.height > b.h || out.width > b.w); i++) out = wrap(out.scale * 0.9)
  return out
}

function text(d: Deck, b: Box, t: DrawTools, insets?: Parameters<typeof flow>[2]) {
  const { parts, offset } = flow(b, t, insets)
  // Keep words on the same baseline together so the painter shapes their spaces.
  const lines: typeof parts = []
  for (const part of parts) {
    const last = lines.at(-1)
    if (last && last.paragraph === part.paragraph && last.look === part.look && last.y === part.y && Math.abs(last.x + last.w - part.x) < 0.001) {
      last.r.text += part.r.text
      last.w += part.w
    } else lines.push(part)
  }
  return lines
    .map(({ paragraph, x, y, w, look, r }) => {
      const font = t.font(look)
      const deco = [(r.underline ?? b.underline) && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ')
      const svg =
        (r.mark
          ? '<rect data-paragraph="' +
            paragraph +
            '" x="' +
            x +
            '" y="' +
            (offset + y - look.size * 0.85) +
            '" width="' +
            w +
            '" height="' +
            look.size * 1.1 +
            '" fill="' +
            color(d, r.mark) +
            '"/>'
          : '') +
        '<text xml:space="preserve" data-paragraph="' +
        paragraph +
        '" x="' +
        x +
        '" y="' +
        (offset + y) +
        '" font-size="' +
        look.size +
        '" font-family="' +
        esc(font.family) +
        '" font-weight="' +
        font.weight +
        '" font-style="' +
        (look.italic ? 'italic' : 'normal') +
        '" text-decoration="' +
        (deco || 'none') +
        '" fill="' +
        color(d, r.color ?? b.color) +
        '">' +
        esc(r.text) +
        '</text>'
      return t.links ? link(r.link, svg) : svg
    })
    .join('')
}
export function series(b: Box) {
  const [header, ...rows] = b.data!
  return header
    .slice(1)
    .map((name, i) => ({
      name: String(name),
      labels: rows.map((row) => String(row[0])),
      values: rows.map((row) => (Number.isFinite(+row[i + 1]) ? +row[i + 1] : 0)),
    }))
}
export const palette = (d: Deck, b: Box) =>
  (b.colors ?? ['accent', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'accent7']).map((c) => color(d, c))
function sizes(count: number, span: number, values?: number[]) {
  const initial = values?.slice(0, count) ?? []
  const average = initial.length ? initial.reduce((a, b) => a + b, 0) / initial.length : 1
  const list = Array.from({ length: count }, (_, i) => initial[i] ?? average)
  const sum = list.reduce((a, b) => a + b, 0)
  return list.map((v) => v / sum * span)
}
export const widths = (b: Box) => sizes(columnCount(b), b.w, b.widths)
export const heights = (b: Box) => sizes(b.cells!.length, b.h, b.heights)
export function tableGrid(d: Deck, b: Box) {
  const cols = widths(b),
    rows = heights(b),
    merging = spans(b)
  let y = 0
  return rows.map((h, i) => {
    let x = 0
    const head = !i && b.header !== false
    const cells = cols.map((w, j) => {
      const merge = merging[i][j],
        covered = !!merge && (merge.row !== i || merge.column !== j)
      const sum = (values: number[], start: number, count: number) => values.slice(start, start + count).reduce((a, b) => a + b, 0)
      const style = cellStyle(b, i, j)
      const box = {
        id: b.id + '-' + i + '-' + j,
        at: 'a0',
        type: 'shape',
        shape: 'rect',
        x, y,
        w: merge && !covered ? sum(cols, j, merge.colspan) : w,
        h: merge && !covered ? sum(rows, i, merge.rowspan) : h,
        font: d.theme.body,
        size: style.size ?? b.size,
        color: style.color ?? (head ? 'background' : 'text'),
        fill: style.fill ?? (head ? 'text' : i % 2 ? 'background' : 'surface'),
        bold: style.bold ?? head,
        italic: style.italic,
        padding: style.padding ?? Math.min(15, h * 0.1),
        vertical: style.vertical ?? 'middle',
        align: style.align,
        runs: [{ text: cellText(b, i, j) }],
        children: [],
        insets: style.insets, borders: style.borders,
        merge, covered, row: i, column: j,
      } satisfies Box & typeof style & { merge: typeof merge; covered: boolean; row: number; column: number }
      x += w
      return box
    })
    y += h
    return cells
  })
}
export const tableCells = (d: Deck, b: Box) => tableGrid(d, b).map((row) => row.filter((c) => !c.covered))

function drawCell(d: Deck, c: ReturnType<typeof tableGrid>[number][number], t: DrawTools) {
  const { w, h } = c
  const points = [[0, 0, w, 0], [w, 0, w, h], [0, h, w, h], [0, 0, 0, h]]
  return '<g data-layer="' + esc(c.id) + '" data-cell="' + cellKey(c.row, c.column) + '" transform="' + transform(c) + '">' +
    '<rect width="' + w + '" height="' + h + '" fill="' + color(d, c.fill) + '"/>' +
    sides.map((side, i) => {
      const edge = c.borders?.[side]
      if (!edge || edge.none || edge.weight === 0) return ''
      const [x1, y1, x2, y2] = points[i]
      return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + color(d, edge.color ?? 'text') +
        '" stroke-width="' + (edge.weight ?? 1) + '"/>'
    }).join('') + text(d, c, t, c.insets) + '</g>'
}
function chart(d: Deck, b: Box, t: DrawTools) {
  const sets = series(b),
    first = sets[0],
    n = first.values.length
  const { w, h } = b,
    colors = palette(d, b),
    ink = color(d, 'text')
  const fontSize = Math.min(w / 26, h / 17, 29),
    font = t.font({ family: d.theme.body, size: fontSize, weight: 400 })
  const label = (x: number, y: number, s: unknown, anchor = 'middle', fill = ink) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" fill="' +
    fill +
    '" text-anchor="' +
    anchor +
    '" font-size="' +
    fontSize +
    '" font-family="' +
    esc(font.family) +
    '">' +
    esc(s) +
    '</text>'
  const rect = (x: number, y: number, w: number, h: number, c: string, more = '') =>
    '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"' + more + '/>'
  let svg = ''
  if (b.chart === 'pie' || b.chart === 'donut') {
    const sum = first.values.reduce((a, v) => a + Math.abs(v), 0) || 1,
      r = Math.min(w * 0.27, h * 0.43),
      cx = w * 0.31,
      cy = h * 0.5
    let a = -Math.PI / 2
    const point = () => [cx + r * Math.cos(a), cy + r * Math.sin(a)].join(' ')
    first.values.forEach((v, i) => {
      const c = colors[i % colors.length],
        from = point(),
        angle = Math.min(Math.PI * 2 - 0.00001, (Math.abs(v) / sum) * Math.PI * 2)
      a += angle
      svg +=
        '<path fill="' +
        c +
        '" d="M ' +
        cx +
        ' ' +
        cy +
        ' L ' +
        from +
        ' A ' +
        r +
        ' ' +
        r +
        ' 0 ' +
        Number(angle > Math.PI) +
        ' 1 ' +
        point() +
        ' Z"/>'
      const y = cy + (i - (n - 1) / 2) * fontSize * 1.6
      svg +=
        rect(w * 0.64, y - fontSize * 0.8, fontSize, fontSize, c) + label(w * 0.64 + fontSize * 1.5, y, first.labels[i] + '   ' + v, 'start')
    })
    return svg + (b.chart === 'donut' ? '<circle cx="' + cx + '" cy="' + cy + '" r="' + r * 0.57 + '" fill="' + d.theme.background + '"/>' : '')
  }
  const bar = b.chart === 'bar',
    values = sets.flatMap((s) => s.values),
    min = Math.min(0, ...values),
    max = Math.max(0, ...values) || (min === 0 ? 1 : 0)
  const left = bar ? w * 0.22 : w * 0.13,
    right = w - fontSize * 2,
    top = fontSize * (sets.length > 1 ? 2.8 : 1.3),
    bottom = h - fontSize * 1.8
  const step = (bar ? bottom - top : right - left) / n,
    thick = (step * 0.68) / sets.length
  const pos = (v: number) => (bar ? left + ((right - left) * (v - min)) / (max - min) : bottom - ((bottom - top) * (v - min)) / (max - min))
  const zero = pos(0)
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4,
      p = pos(v)
    svg += bar
      ? rect(p, top, 1, bottom - top, d.theme.muted.slice(0, 7) + '44') + label(p, bottom + fontSize * 1.3, +v.toPrecision(3))
      : rect(left, p, right - left, 1, d.theme.muted.slice(0, 7) + '44') +
        label(left - fontSize * 0.5, p + fontSize * 0.32, +v.toPrecision(3), 'end')
  }
  first.labels.forEach((s, i) => {
    const mid = step * (i + 0.5)
    svg += bar ? label(left - fontSize * 0.5, top + mid + fontSize * 0.32, s, 'end') : label(left + mid, bottom + fontSize * 1.3, s)
  })
  sets.forEach((s, j) => {
    const c = colors[j % colors.length],
      points: string[] = []
    if (sets.length > 1)
      svg +=
        rect((j * w) / sets.length, 0, fontSize, fontSize, c) + label((j * w) / sets.length + fontSize * 1.5, fontSize * 0.84, s.name, 'start')
    s.values.forEach((v, i) => {
      const base = step * (i + 0.16) + j * thick,
        at = pos(v),
        start = Math.min(zero, at),
        size = Math.abs(zero - at),
        mid = left + (i + 0.5) * step
      if (bar) svg += rect(start, top + base, size, thick * 0.94, c, ' data-bar="x"')
      else if (b.chart === 'column') svg += rect(left + base, start, thick * 0.94, size, c, ' data-bar="y"')
      else points.push(mid + ',' + at)
    })
    if (points.length) {
      if (b.chart === 'area')
        svg +=
          '<polygon points="' +
          (left + 0.5 * step) +
          ',' +
          zero +
          ' ' +
          points.join(' ') +
          ' ' +
          (right - 0.5 * step) +
          ',' +
          zero +
          '" fill="' +
          c +
          '" opacity=".23"/>'
      svg +=
        '<polyline points="' +
        points.join(' ') +
        '" stroke="' +
        c +
        '" stroke-width="' +
        fontSize * 0.18 +
        '" stroke-linejoin="round" fill="none"/>'
    }
  })
  return svg
}

export function shapePath(b: Box) {
  if (b.path) return b.path
  if (b.shape === 'triangle') return 'M50 0L100 100H0Z'
  if (b.shape === 'star') return 'M50 0L61 35H100L69 58L81 96L50 73L19 96L31 58L0 35H39Z'
  if (b.shape === 'arrow') return 'M0 36H66V0L100 50L66 100V64H0Z'
  return 'M0 0H100V100H0Z'
}
export const transform = (b: Box) =>
  'translate(' +
  b.x +
  ' ' +
  b.y +
  ') rotate(' +
  (b.rotate ?? 0) +
  ' ' +
  b.w / 2 +
  ' ' +
  b.h / 2 +
  ')' +
  (b.flipX || b.flipY
    ? ' translate(' + (b.flipX ? b.w : 0) + ' ' + (b.flipY ? b.h : 0) + ') scale(' + (b.flipX ? -1 : 1) + ' ' + (b.flipY ? -1 : 1) + ')'
    : '')
// The colours behind something: a filled shape it lies on, or the slide. Nobody knows them on a picture.
const holds = (a: Box, b: Box) =>
  a.type === 'shape' && !a.rotate && (a.shape === 'rect' || a.shape === undefined) && (a.opacity ?? 1) === 1 && a.x <= b.x + b.w * 0.1 && a.y <= b.y + b.h * 0.1 && a.x + a.w >= b.x + b.w * 0.9 && a.y + a.h >= b.y + b.h * 0.9
export function groundOf(d: Deck, below: Box[], b: Box, from?: string) {
  const card = [...below].reverse().find((a) => holds(a, b) && color(d, a.fill ?? 'accent').length === 7)
  return card ? color(d, card.fill ?? 'accent') : from
}
export const slideGround = (d: Deck, s: Page) => (s.picture ? undefined : color(d, s.gradient?.from ?? s.background ?? 'background').slice(0, 7))
// Charts write with the ink of the deck, or with what can be read where they are.
export function inkOn(d: Deck, ground?: string): Deck {
  if (!ground || !d.theme.text.startsWith('#') || contrast(d.theme.text.slice(0, 7), ground) >= 4.5) return ground ? { ...d, theme: { ...d.theme, background: ground } } : d
  const text = [d.theme.background.slice(0, 7), '#ffffff', '#111111'].find((c) => c.startsWith('#') && contrast(c, ground) >= 4.5) ?? d.theme.text
  return { ...d, theme: { ...d.theme, text, muted: text, background: ground } }
}
export function element(d: Deck, b: Box, t: DrawTools, prefix: string, ground?: string): string {
  const { w, h } = b,
    dim = ' width="' + w + '" height="' + h + '"',
    id = esc(prefix + b.id)
  let inner = ''
  if (b.type === 'group')
    inner =
      '<g transform="scale(' +
      w / (b.baseW ?? w) +
      ' ' +
      h / (b.baseH ?? h) +
      ')">' +
      b.children.map((c, i) => element(d, c, t, prefix, groundOf(d, b.children.slice(0, i), c, ground))).join('') +
      '</g>'
  if (b.type === 'shape' || b.type === 'icon') {
    const line = b.shape === 'line'
    const style =
      ' fill="' +
      (line ? 'none' : color(d, b.fill ?? 'accent')) +
      '" stroke="' +
      (b.stroke || line ? color(d, b.stroke ?? 'accent') : 'none') +
      '" stroke-width="' +
      // An icon grows with its lines. The border of a shape stays as thick as it says.
      (b.weight ?? (line ? 5 : 2)) * (b.type === 'icon' || line || b.shape === 'rect' || b.shape === 'ellipse' ? 1 : (b.viewW ?? 100) / w) +
      (b.type === 'icon' ? '" stroke-linecap="round" stroke-linejoin="round' : '') +
      '"/>'
    inner =
      b.shape === 'rect'
        ? '<rect' + dim + ' rx="' + (b.radius ?? 0) + '"' + style
        : b.shape === 'ellipse'
          ? '<ellipse cx="' + w / 2 + '" cy="' + h / 2 + '" rx="' + w / 2 + '" ry="' + h / 2 + '"' + style
          : line
            ? '<line x2="' + w + '" y2="' + h + '"' + style
            : '<svg' +
              dim +
              ' viewBox="0 0 ' +
              (b.viewW ?? 100) +
              ' ' +
              (b.viewH ?? 100) +
              '" preserveAspectRatio="none"><path d="' +
              esc(shapePath(b)) +
              '"' +
              style +
              '</svg>'
  }
  if (b.type === 'image') {
    const url = t.picture(b.picture!),
      c = b.crop
    const W = w / (1 - (c?.left ?? 0) - (c?.right ?? 0)),
      H = h / (1 - (c?.top ?? 0) - (c?.bottom ?? 0))
    if (url)
      inner =
        '<defs><clipPath id="clip' +
        id +
        '"><rect' +
        dim +
        ' rx="' +
        (b.radius ?? 0) +
        '"/></clipPath></defs><g clip-path="url(#clip' +
        id +
        ')"><image x="' +
        -W * (c?.left ?? 0) +
        '" y="' +
        -H * (c?.top ?? 0) +
        '" width="' +
        W +
        '" height="' +
        H +
        '" href="' +
        esc(url) +
        '" preserveAspectRatio="' +
        (b.fit === 'stretch' ? 'none' : b.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice') +
        '"><title>' +
        esc(b.alt) +
        '</title></image></g>'
  }
  if (b.type === 'chart') inner = chart(inkOn(d, ground), b, t)
  if (b.type === 'table')
    inner = tableCells(d, b)
      .flat()
      .map((cell) => drawCell(d, cell, t))
      .join('')
  if (b.runs) inner += text(d, b, t)
  return '<g data-layer="' + esc(b.id) + '" transform="' + transform(b) + '" opacity="' + (b.opacity ?? 1) + '">' + inner + '</g>'
}
export function render(d: Deck, s: Page, boxes: Box[], index: number, t: DrawTools, prefix = '') {
  const { w, h } = d,
    g = s.gradient,
    id = 'bg' + esc(prefix + s.id)
  const bg = g
    ? '<defs><linearGradient id="' +
      id +
      '" gradientTransform="rotate(' +
      (g.angle ?? 0) +
      ' .5 .5)"><stop stop-color="' +
      color(d, g.from) +
      '"/><stop offset="1" stop-color="' +
      color(d, g.to) +
      '"/></linearGradient></defs>'
    : ''
  const picture = s.picture ? t.picture(s.picture) : undefined
  const svg =
    '<svg viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" xmlns="http://www.w3.org/2000/svg">' +
    bg +
    '<rect width="' +
    w +
    '" height="' +
    h +
    '" fill="' +
    (g ? 'url(#' + id + ')' : color(d, s.background ?? 'background')) +
    '"/>' +
    (picture ? '<image width="' + w + '" height="' + h + '" href="' + esc(picture) + '" preserveAspectRatio="xMidYMid slice"/>' : '') +
    [...boxes, ...foot(d, s, index)].map((b, i, all) => element(d, b, t, prefix, b.type === 'chart' || b.type === 'group' ? groundOf(d, all.slice(0, i), b, slideGround(d, s)) : undefined)).join('') +
    '</svg>'
  return { svg, w, h }
}
