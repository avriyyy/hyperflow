import { escapeXml as esc, link } from '../../work/xml'
import type { DrawTools, Run } from '../../work/kind'
import type { Items } from '../../work/model'
import { paint, pages, colors, type Link, type Page, type Point, type Placed } from './schema'
import { along, dist, scene, type Entry } from './geometry'
export { along } from './geometry'
import { bounds } from './layout'
import { at as around, carried, edge, onPaper, type Shade } from './ground'
import { over } from '../../work/legible'

const estimateWidth = (text: string, size: number) =>
  [...text].reduce((sum, c) => sum + (/\s|[ilI.,]/.test(c) ? 0.28 : c.charCodeAt(0) > 1024 ? 1 : 0.56) * size, 0)

type Labeled = Exclude<Placed, { type: 'ink' }>
export function wrap(n: Labeled, page: Page, tools?: DrawTools) {
  const [padTop, padRight, padBottom, padLeft] = n.labelBox?.padding ?? [4, 8, 4, 8]
  const lineHeight = n.excal?.text?.lineHeight ?? (n.mx ? 1.2 : 1.3)
  const width = n.labelBox
    ? n.w - padLeft - padRight
    :
    n.w *
      (n.type === 'shape'
        ? n.shape === 'diamond'
          ? 0.59
          : n.shape === 'triangle'
            ? 0.46
            : ['ellipse', 'hexagon', 'parallelogram', 'cloud'].includes(n.shape ?? '')
              ? 0.78
              : 1
        : 1) -
    16
  const height = n.labelBox ? n.h - padTop - padBottom
    : n.type === 'shape' && n.shape === 'diamond' ? n.h * 0.58
    : n.type === 'shape' && n.shape === 'ellipse' ? n.h * 0.68
    : n.type === 'table' || n.type === 'group' ? 36 : n.h - 8
  const lines = [{ width: 0, height: 0, parts: [] as { text: string; run: Run; w: number; family: string; size: number; weight: number }[] }]
  for (const run of n.text ?? []) {
    const size = (run.size ?? n.size ?? 15) * (run.up ? 0.75 : 1),
      look = {
        size,
        family: run.code ? 'monospace' : (run.font ?? n.font ?? page.font ?? 'Inter'),
        weight: run.bold ? 700 : n.labelBox ? 400 : n.type === 'table' || n.type === 'group' ? 600 : 500,
        italic: run.italic,
      }
    const font = tools?.font(look) ?? look
    for (const word of run.text.split(/(\n|[^\S\n]+)/)) {
      if (!word) continue
      const w =
        tools?.measure(word, look) ?? estimateWidth(word, size)
      let line = lines.at(-1)!
      if (word === '\n' || (line.width && line.width + w > width && n.labelBox?.wrap !== false && word.trim())) {
        line.height ||= size * lineHeight
        line = { width: 0, height: 0, parts: [] }
        lines.push(line)
        if (word === '\n') continue
      }
      if (!word.trim() && !line.width) continue
      // Position each styled run once. With a separate SVG origin for every
      // word, rounding after zoom could eat spaces, especially in WebKit.
      const previous = line.parts.at(-1)
      if (previous?.run === run) {
        previous.text += word
        previous.w += w
      } else line.parts.push({ text: word, run, w, ...font, size })
      line.width += w
      line.height = Math.max(line.height, size * lineHeight)
    }
  }
  const total = lines.reduce((s, l) => s + l.height, 0)
  return { lines, total, overflow: total > height + 1 || lines.some((l) => l.width > width + 2) }
}
function text(n: Labeled, page: Page, tools: DrawTools) {
  const { lines, total } = wrap(n, page, tools)
  const y = n.mx && n.type === 'group' && n.kind !== 'swimlane' ? (n.header ?? n.h) / 2 : n.type !== 'shape' ? (n.type === 'group' ? (n.header ?? 36) : 36) / 2 : n.shape === 'actor' || n.shape === 'icon' ? n.h - 10 : n.shape === 'triangle' ? n.h * 0.65 : n.h / 2
  const { offset, vertical, horizontal, padding } = n.labelBox ?? {}
  const [padTop, padRight, padBottom, padLeft] = padding ?? [0, 10, 0, 10]
  const height = n.type === 'group' ? n.header ?? (n.kind === 'swimlane' ? 36 : n.h) : n.h
  let top = vertical === 'top' ? padTop : vertical === 'bottom' ? height - padBottom - total : y - total / 2 + (padTop - padBottom) / 2,
    result = ''
  const stored = n.excal?.text, width = stored?.w ?? n.w
  if (stored) top = stored.y
  for (const line of lines) {
    let x = n.align === 'left' ? padLeft : n.align === 'right' ? width - padRight - line.width : (width - line.width + padLeft - padRight) / 2
    x += stored?.x ?? 0
    for (const { run, text, size, family, weight, w } of line.parts) {
      const color = run.color && colors.test(run.color) ? run.color : (n.color ?? '#202b41')
      if (run.mark && colors.test(run.mark))
        result += '<rect x="' + x + '" y="' + top + '" width="' + w + '" height="' + line.height + '" fill="' + run.mark + '"/>'
      if (text.trim()) {
        const svg = `<text x="${x}" y="${top + line.height / 2 + size * (run.up === 'super' ? -0.05 : run.up === 'sub' ? 0.65 : 0.34)}" xml:space="preserve" text-rendering="geometricPrecision" font-family="${esc(family)}" font-size="${size}" font-weight="${weight}" font-style="${run.italic ? 'italic' : 'normal'}" text-decoration="${run.underline ? 'underline' : run.strike ? 'line-through' : 'none'}" fill="${color}">${esc(text)}</text>`
        result += tools.links ? link(run.link, svg) : svg
      }
      x += w
    }
    top += line.height
  }
  if (offset || horizontal === false)
    return `<g transform="translate(${offset?.x ?? 0} ${offset?.y ?? 0})${horizontal === false ? ` rotate(-90 ${n.w / 2} ${n.h / 2})` : ''}">${result}</g>`
  return result
}
const pair = (p: Point) => p.x + ' ' + p.y
function style(n: Link | Placed, page: Page) {
  const { stroke, fill } = paint(n, page)
  const id = 'paint-' + esc(n.id)
  let definition = '', background = fill
  if (n.gradient) {
    const dir = n.gradient.direction
    const ends = dir === 'right' ? [0, 0, 1, 0] : dir === 'left' ? [1, 0, 0, 0] : dir === 'top' ? [0, 1, 0, 0] : [0, 0, 0, 1]
    definition = `<defs><linearGradient id="${id}" x1="${ends[0]}" y1="${ends[1]}" x2="${ends[2]}" y2="${ends[3]}"><stop stop-color="${fill}"/><stop offset="1" stop-color="${n.gradient.color}"/></linearGradient></defs>`
    background = `url(#${id})`
  } else if (fill !== 'none' && !(fill.length === 9 && fill.endsWith('00')) && n.excal?.fillStyle && n.excal.fillStyle !== 'solid') {
    const pattern = n.excal.fillStyle
    const lines = pattern === 'dots' ? `<circle cx="3" cy="3" r="1" fill="${fill}"/>`
      : `<path d="${pattern === 'zigzag' ? 'M0 2L3 5L6 2' : pattern === 'cross-hatch' ? 'M0 0H6M0 0V6' : 'M0 0H6'}" stroke="${fill}" stroke-width="1.5" fill="none"/>`
    definition = `<defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-40)">${lines}</pattern></defs>`
    background = `url(#${id})`
  }
  const alpha = (name: string, value?: number) => value === undefined ? '' : ' ' + name + '="' + value + '"'
  let seed = n.excal?.seed ?? 17
  for (const c of n.id) seed = (seed * 31 + c.charCodeAt(0)) >>> 0
  const jitter = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5) * 2.5
  const draw = (d: string, bg = background) => {
    const path = (p: string, f: string, width: number) =>
      `<path d="${p}" fill="${f}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"${alpha('stroke-opacity', n.strokeOpacity)}${alpha('fill-opacity', n.fillOpacity)} stroke-dasharray="${n.dashPattern?.join(' ') ?? (n.dash === 'dashed' ? '7 5' : n.dash === 'dotted' ? '1 5' : 'none')}"/>`
    const weight = n.weight ?? 1.6
    if (!(n.roughness ?? (page.look === 'sketch' ? 1 : 0)) || !weight) return path(d, bg, weight)
    function rough() {
      let prev: Point | undefined
      return d.replace(/([MLQC]?)(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?) (-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi, (_, op, x, y) => {
        const p = { x: +x + jitter(), y: +y + jitter() },
          last = prev
        prev = p
        return last && op === 'L'
          ? 'Q' + ((p.x + last.x) / 2 + jitter() * 2) + ' ' + ((p.y + last.y) / 2 + jitter() * 2) + ' ' + pair(p)
          : op + pair(p)
      })
    }
    return path(rough(), bg, weight * 0.8) + path(rough(), 'none', weight * 0.48)
  }
  return { draw, stroke, fill, background, definition }
}
function block(n: Placed, page: Page, tools: DrawTools) {
  const { w, h } = n,
    a = w / 2,
    b = h / 2,
    r = Math.min(a, b, n.type === 'ink' ? 0 : (n.radius ?? (n.type === 'shape' && n.shape === 'rectangle' ? 0 : 10)))
  const { draw, stroke, fill, background, definition } = style(n, page)
  if (n.type === 'ink') {
    if (!n.excal) return draw('M' + n.points.map(pair).join('L'))
    const top: Point[] = [], bottom: Point[] = []
    for (const [i, p] of n.points.entries()) {
      const a = n.points[Math.max(0, i - 1)], b = n.points[Math.min(n.points.length - 1, i + 1)]
      const pressure = n.excal.simulatePressure ? 0.6 : n.excal.pressures?.[i] ?? 0.5
      const r = (n.weight ?? 1.6) * (0.5 + pressure), d = dist(a, b) || 1
      const x = (b.y - a.y) * r / d, y = (a.x - b.x) * r / d
      top.push({ x: p.x + x, y: p.y + y })
      bottom.push({ x: p.x - x, y: p.y - y })
    }
    const inside = n.points.length > 2 && dist(n.points[0], n.points.at(-1)!) <= 10 && fill !== 'none'
      ? `<path d="M${n.points.map(pair).join('L')}Z" fill="${background}"/>` : ''
    return definition + inside + `<path d="M${[...top, ...bottom.reverse()].map(pair).join('L')}Z" fill="${stroke}"/>`
  }
  const rect = `M${r} 0L${w - r} 0Q${w} 0 ${w} ${r}L${w} ${h - r}Q${w} ${h} ${w - r} ${h}L${r} ${h}Q0 ${h} 0 ${h - r}L0 ${r}Q0 0 ${r} 0Z`
  const kind = n.type === 'shape' ? n.shape : n.type
  let body = ''
  switch (kind) {
    case 'text':
      break
    case 'picture': {
      const url = n.type === 'shape' && n.picture && tools.picture(n.picture)
      const crop = n.excal?.crop
      body = !url ? draw(rect) + draw(`M0 0L${w} ${h}M0 ${h}L${w} 0`, 'none')
        : crop ? `<svg width="${w}" height="${h}" viewBox="${crop.x} ${crop.y} ${crop.width} ${crop.height}" overflow="hidden" preserveAspectRatio="none"><image width="${crop.naturalWidth}" height="${crop.naturalHeight}" href="${esc(url)}" preserveAspectRatio="none"/></svg>`
        : `<image width="${w}" height="${h}" href="${esc(url)}" preserveAspectRatio="${n.mx?.style?.includes('imageAspect=0;') ? 'none' : 'xMidYMid meet'}"/>`
      break
    }
    case 'actor':
    case 'icon': {
      const icon = n.type === 'shape' && kind === 'icon' ? (n.icon ?? 'server') : 'actor'
      const d = {
        actor: 'M32 18A8 8 0 1 1 32.1 18M32 18L32 40M12 26L52 26M16 61L32 40L48 61',
        server: 'M6 8H58V29H6ZM6 35H58V56H6ZM14 18H21M14 45H21',
        user: 'M32 29A12 12 0 1 1 32.1 29M9 58Q9 37 32 37Q55 37 55 58Z',
        mail: 'M4 12H60V52H4ZM4 12L32 36L60 12',
        check: 'M9 32L26 49L55 15',
        globe: 'M32 60A28 28 0 1 1 32.1 60M32 4Q10 32 32 60Q54 32 32 4M4 32H60',
      }[icon]
      const scale = Math.min(w, n.text?.length ? h - 22 : h) / 68
      body = `<g transform="translate(${a - scale * 32} 0) scale(${scale})"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="${n.weight ?? 2.5}" stroke-linejoin="round" stroke-linecap="round"/></g>`
      break
    }
    case 'ellipse':
      body = draw(
        `M${a} 0C${w * 0.776} 0 ${w} ${h * 0.224} ${w} ${b}C${w} ${h * 0.776} ${w * 0.776} ${h} ${a} ${h}C${w * 0.224} ${h} 0 ${h * 0.776} 0 ${b}C0 ${h * 0.224} ${w * 0.224} 0 ${a} 0Z`,
      )
      break
    case 'diamond':
      body = draw(`M${a} 0L${w} ${b}L${a} ${h}L0 ${b}Z`)
      break
    case 'triangle':
      body = draw(`M${a} 0L${w} ${h}L0 ${h}Z`)
      break
    case 'hexagon':
      body = draw(`M0 ${b}L${w * 0.15} 0L${w * 0.85} 0L${w} ${b}L${w * 0.85} ${h}L${w * 0.15} ${h}Z`)
      break
    case 'parallelogram':
      body = draw(`M${w * 0.18} 0L${w} 0L${w * 0.82} ${h}L0 ${h}Z`)
      break
    case 'note':
      body = draw(`M0 0L${w - 16} 0L${w} 16L${w} ${h}L0 ${h}Z`) + draw(`M${w - 16} 0L${w - 16} 16L${w} 16`, 'none')
      break
    case 'document':
      body = draw(`M0 0L${w} 0L${w} ${h - 9}C${w * 0.6} ${h - 34} ${w * 0.4} ${h + 16} 0 ${h - 9}Z`)
      break
    case 'cylinder':
      body = draw(`M0 10C0 -3 ${w} -3 ${w} 10L${w} ${h - 10}C${w} ${h + 3} 0 ${h + 3} 0 ${h - 10}Z`) + draw(`M0 10C0 23 ${w} 23 ${w} 10`, 'none')
      break
    case 'cloud':
      body = draw(
        `M${w * 0.22} ${h * 0.92}C${-w * 0.06} ${h} ${-w * 0.07} ${h * 0.32} ${w * 0.15} ${h * 0.3}Q${w * 0.23} 0 ${w * 0.4} ${h * 0.12}Q${w * 0.65} ${-h * 0.16} ${w * 0.76} ${h * 0.24}C${w * 1.05} ${h * 0.12} ${w * 1.1} ${h} ${w * 0.77} ${h * 0.9}Q${w * 0.6} ${h * 1.05} ${w * 0.47} ${h * 0.92}Q${w * 0.3} ${h * 1.05} ${w * 0.22} ${h * 0.92}Z`,
      )
      break
    default:
      body = draw(rect)
  }
  if (n.stencil) {
    const s = n.stencil, scale = Math.min(w / s.w, h / s.h)
    const sx = s.fixed ? scale : w / s.w, sy = s.fixed ? scale : h / s.h
    const paint = (c: string) => c === 'stroke' ? stroke : c === 'fill' ? background : c
    body = `<g transform="translate(${(w - s.w * sx) / 2} ${(h - s.h * sy) / 2}) scale(${sx} ${sy})">${s.paths.map((p) =>
      `<path d="${esc(p.d)}" fill="${paint(p.fill)}" stroke="${paint(p.stroke)}" stroke-width="${p.weight ?? n.weight ?? 1.6}" vector-effect="non-scaling-stroke" stroke-linecap="${p.cap ?? 'butt'}" stroke-linejoin="${p.join ?? 'miter'}" stroke-miterlimit="${p.miter ?? 10}" opacity="${p.opacity ?? 1}" stroke-opacity="${n.strokeOpacity ?? 1}" fill-opacity="${n.fillOpacity ?? 1}" stroke-dasharray="${n.dashPattern?.join(' ') ?? (n.dash === 'dashed' ? '7 5' : 'none')}"/>`).join('')}</g>`
  }
  if (n.type === 'group') {
    if (!n.kind || ['group', 'layer'].includes(n.kind)) return ''
    if (n.kind === 'swimlane') {
      const header = n.header ?? 36, vertical = n.labelBox?.horizontal === false
      if (n.bodyFill !== undefined) {
        body = draw(rect, n.bodyFill)
        body += draw(vertical ? `M0 0L${header} 0L${header} ${h}L0 ${h}Z` : `M0 0L${w} 0L${w} ${header}L0 ${header}Z`)
      } else body += draw(vertical ? `M${header} 0L${header} ${h}` : `M0 ${header}L${w} ${header}`, 'none')
    }
    if (n.kind === 'frame') body = `<path d="${rect}" fill="none" stroke="#a5a5a5" stroke-width="1"/>`
  }
  if (n.type === 'table') {
    const step = (h - 36) / n.rows.length
    for (const [i, row] of n.rows.entries()) {
      const top = 36 + i * step,
        y = top + step / 2 + 4.5
      body += `<path d="M0 ${top}H${w}" stroke="${stroke}" opacity="${i ? 0.2 : 1}"/><g font-family="Inter, sans-serif" font-size="13" fill="${n.color ?? '#202b41'}"><text x="10" y="${y}">${esc([row.key, row.name].filter(Boolean).join('  '))}</text><text x="${w - 10}" y="${y}" text-anchor="end" opacity=".75">${esc(row.type)}</text></g>`
    }
  }
  if (n.type === 'shape' && n.lifeline) {
    body += `<path d="M${a} ${h}v${n.lifeline}" stroke="${stroke}" stroke-dasharray="5 5"/>`
    for (const [start, end] of n.activation ?? [])
      body += `<rect x="${a - 5}" y="${start}" width="10" height="${Math.max(1, end - start)}" fill="${fill}" stroke="${stroke}"/>`
  }
  if (n.shapeAngle || (n.mx || n.excal) && (n.flipX || n.flipY)) {
    const flip = n.flipX || n.flipY ? ` translate(${n.flipX ? w : 0} ${n.flipY ? h : 0}) scale(${n.flipX ? -1 : 1} ${n.flipY ? -1 : 1})` : ''
    body = `<g transform="${flip} rotate(${n.shapeAngle ?? 0} ${w / 2} ${h / 2})">${body}</g>`
  }
  if (n.shadow) body = `<g style="filter:drop-shadow(2px 3px 2px #0004)">${body}</g>`
  if (n.type === 'group' && n.kind === 'frame') return definition + body + text({ ...n, align: 'left', labelBox: { vertical: 'bottom', wrap: false, padding: [0, 0, 0, 0], offset: { x: 0, y: -h - 4 } } }, page, tools)
  if (n.mx && n.type === 'group' && n.kind === 'swimlane' && n.labelBox?.horizontal === false) {
    const label = { ...n, type: 'shape' as const, w: h, h: n.header ?? 23, labelBox: { ...n.labelBox, horizontal: true } }
    return definition + body + `<g transform="translate(0 ${h}) rotate(-90)">${text(label, page, tools)}</g>`
  }
  return definition + body + text(n, page, tools)
}

function marker(head: Link['end'], p: Point, q: Point, stroke: string, under = '#ffffff', native?: { name?: string; size?: number; weight?: number; fill?: boolean }) {
  if (!head || head === 'none') return ''
  const angle = (Math.atan2(p.y - q.y, p.x - q.x) * 180) / Math.PI
  const many = head.endsWith('Many') || head === 'many'
  let d = {
    arrow: 'M0 0L-10 -5L-10 5Z',
    open: 'M-10 -5L0 0L-10 5',
    circle: '',
    one: 'M-6 -7V7',
    many: '',
    oneMany: '',
    zeroOne: '',
    zeroMany: '',
    inheritance: 'M0 0L-15 -8V8Z',
    aggregation: 'M0 0L-9 -6L-18 0L-9 6Z',
    composition: 'M0 0L-9 -6L-18 0L-9 6Z',
  }[head]
  if (native?.name === 'classic' || native?.name === 'classicThin') d = 'M0 0L-10 -5L-7 0L-10 5Z'
  const scale = native ? ` scale(${(native.size ?? 8) / 8})` : ''
  const fill = native?.fill === false ? under : head === 'arrow' || head === 'composition' || native?.fill && head === 'circle' ? stroke : head === 'open' ? 'none' : under
  return `<g transform="translate(${pair(p)}) rotate(${angle})${scale}" stroke="${stroke}" stroke-width="${native?.weight ?? 1.6}" fill="${fill}"><path d="${d}"/>${many ? '<path d="M0 -7L-11 0L0 7" fill="none"/>' : ''}${head === 'oneMany' ? '<path d="M-15 -7V7"/>' : head === 'zeroOne' ? '<path d="M-6 -7V7"/>' : ''}${head.startsWith('zero') || head === 'circle' ? '<circle cx="' + (head === 'circle' ? -4 : -17) + '" r="4"/>' : ''}</g>`
}
// Where the words on a link stand.
const labelsOf = (l: Link, ps: Point[]) =>
  [l.startLabel, l.label, l.endLabel].flatMap((text, i) => {
    if (!text) return []
    const position = i === 1 ? l.labelAt : undefined
    const f = position?.fraction ?? [0.16, 0.5, 0.84][i]
    const p = along(ps, f, position?.distance)
    if (position) {
      p.x += position.offset.x
      p.y += position.offset.y
    }
    return [{ text, at: { x: p.x, y: p.y - (l.message !== undefined || i !== 1 ? 13 : 0) } }]
  })
export const linkLabels = (link: Link, points: Point[], tools?: DrawTools) =>
  labelsOf(link, points).map(({ text, at }) => ({
    text,
    at,
    box: around(at, (tools?.measure(text, { family: 'Inter', size: 13, weight: 500 }) ?? estimateWidth(text, 13)) + 10, 20),
  }))
export function wire(l: Link, ps: Point[], page: Page, tools: DrawTools, shade?: Shade) {
  const { draw, stroke, fill, definition } = style(l, page)
  let path = 'M' + pair(ps[0])
  for (let i = 1; i < ps.length; i++) {
    const p = ps[i],
      next = ps[i + 1]
    if (next && (l.line === 'curved' || (!l.mx && !l.exact && l.line !== 'straight') || l.mx?.style?.includes('rounded=1;'))) {
      const r = Math.min(l.line === 'curved' ? 60 : 7, dist(ps[i - 1], p) / 2, dist(p, next) / 2)
      const toward = (q: Point) => pair(along([p, q], r / (dist(p, q) || 1)))
      path += 'L' + toward(ps[i - 1]) + 'Q' + pair(p) + ' ' + toward(next)
    } else path += 'L' + pair(p)
  }
  const filled = l.excal?.type === 'line' && ps.length > 2 && dist(ps[0], ps.at(-1)!) <= 10 && fill !== 'none'
  let line = filled ? definition + draw(path + 'Z') : draw(path, 'none')
  const labels = linkLabels(l, ps, tools)
  if (shade?.halo) line = `<path d="${path}" fill="none" stroke="${shade.halo}" stroke-width="${(l.weight ?? 1.6) + 4}" stroke-linejoin="round"/>` + line
  // Without a page behind it the line opens for the words, so no patch shows.
  if (shade && labels.length && !l.mx && !l.excal) {
    const id = 'gap-' + esc(l.id),
      { x, y, w, h } = bounds(ps.map((p) => ({ ...p, w: 0, h: 0 })), 40)
    line =
      `<mask id="${id}" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff"/>` +
      labels.map((v) => `<rect x="${v.box.x}" y="${v.box.y}" width="${v.box.w}" height="${v.box.h}" rx="4" fill="#000000"/>`).join('') +
      `</mask><g mask="url(#${id})">${line}</g>`
  }
  const nativeHead = (side: 'start' | 'end') => {
    if (!l.mx) return
    const style = l.mx.style ?? ''
    return {
      name: style.match(new RegExp('(?:^|;)' + side + 'Arrow=([^;]+)'))?.[1] ?? (side === 'end' ? 'classic' : undefined),
      size: Number(style.match(new RegExp('(?:^|;)' + side + 'Size=([\\d.]+)'))?.[1] ?? 8) || 8,
      fill: !style.includes(side + 'Fill=0;'),
      weight: l.weight,
    }
  }
  let svg = line + marker(l.start, ps[0], ps[1], stroke, shade?.under, nativeHead('start')) +
    marker(l.end ?? 'arrow', ps.at(-1)!, ps.at(-2)!, stroke, shade?.under, nativeHead('end'))
  for (const [i, { text: value, at, box }] of labels.entries()) {
    if ((l.mx || l.excal) && i === (l.startLabel ? 1 : 0) && value === l.label) {
      const stored = l.excal?.text, look = l.labelStyle, size = look?.size ?? 13
      const lines = value.split('\n').length, height = lines * size * 1.2
      const width = stored?.w ?? Math.max(...value.split('\n').map((line) => tools.measure(line, { family: look?.font ?? 'Helvetica', size, weight: 400 })), 1) + 6
      const x = stored ? ps[0].x + stored.x : at.x - width / 2, y = stored ? ps[0].y + stored.y : at.y - height / 2
      const label = { id: l.id, at: l.at, type: 'shape' as const, x: 0, y: 0, w: width, h: height, size, font: look?.font, color: look?.color,
        text: l.text?.length ? l.text : [{ text: value }], labelBox: { wrap: false, padding: [0, 0, 0, 0] as [number, number, number, number] } }
      svg += `<g transform="translate(${x} ${y})">${look?.background && !(look.background.length === 9 && look.background.endsWith('00')) ? `<rect width="${width}" height="${height}" fill="${look.background}"/>` : ''}${text(label, page, tools)}</g>`
      continue
    }
    if (!shade) svg += `<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="4" fill="#ffffff"/>`
    svg += `<text x="${at.x}" y="${at.y + 4.5}" text-anchor="middle" fill="${shade?.ink(box) ?? '#283449'}" font-family="Inter, sans-serif" font-size="13" font-weight="500">${esc(value)}</text>`
  }
  return svg
}
export function render(e: Entry, page: Page, tools: DrawTools, shade?: Shade, paper?: string) {
  if (paper) ({ entry: e, shade } = onPaper(e, page, paper))
  const n = e.item
  if (n.hidden) return ''
  const drawing = n.type === 'link'
    ? wire(n, e.points!, page, tools, shade)
    : `<g transform="translate(${pair(n)}) rotate(${n.rotation ?? 0} ${n.w / 2} ${n.h / 2})">${!n.mx && !n.excal && (n.flipX || n.flipY) ? `<g transform="translate(${n.flipX ? n.w : 0} ${n.flipY ? n.h : 0}) scale(${n.flipX ? -1 : 1} ${n.flipY ? -1 : 1})">${block(n, page, tools)}</g>` : block(n, page, tools)}</g>`
  const visible = n.opacity === undefined ? drawing : `<g opacity="${n.opacity}">${drawing}</g>`
  const clip = e.clip
  return clip ? `<defs><clipPath id="clip-${esc(n.id)}"><rect x="${clip.x}" y="${clip.y}" width="${clip.w}" height="${clip.h}"/></clipPath></defs><g clip-path="url(#clip-${esc(n.id)})">${visible}</g>` : visible
}
export function draw(items: Items, part: string | undefined, tools: DrawTools) {
  const page = pages(items).find((p) => p.id === part) ?? pages(items)[0]
  const s = page && scene(items, page)
  if (tools.on && s) {
    const list = carried(s.index.all, page, tools.on)
    const b = bounds(list.flatMap(({ entry: e }) => edge(e, page, tools, (ps) => labelsOf(e.item as Link, ps))))
    const w = Math.max(1, Math.ceil(b.w)),
      h = Math.max(1, Math.ceil(b.h))
    return {
      w,
      h,
      svg: `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><g transform="translate(${(w - b.w) / 2 - b.x} ${(h - b.h) / 2 - b.y})">${list.map((v) => render(v.entry, page, tools, v.shade)).join('')}</g></svg>`,
    }
  }
  const b = s?.box ?? { x: 0, y: 0, w: 0, h: 0 },
    w = Math.ceil(b.w + 64),
    h = Math.ceil(b.h + 64),
    paper = over(page?.background ?? '#ffffff', '#ffffff')
  return {
    w,
    h,
    svg: `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><rect width="${w}" height="${h}" fill="${page?.background ?? '#ffffff'}"/><g transform="translate(${32 - b.x} ${32 - b.y})">${s?.index.all.map((e) => render(e, page, tools, undefined, paper)).join('') ?? ''}</g></svg>`,
  }
}
