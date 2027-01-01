import { contains, col, defaultHeight, defaultWidth, Grid, MAXC, MAXR, num, point, rect, type Box, type Point, type Style } from './grid'
import { ordered } from './operations'
import { layout } from './draw'

export const left = 54,
  top = 27
const accent = '#08785f'
export const refColors = ['#216ddd', '#a343bb', '#d26b13', '#14896c']
export function references(f: string) {
  return [...f.matchAll(/"(?:[^"]|"")*"|\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?/gi)].filter((m) => m[0][0] !== '"')
}
export function font(s: Style) {
  return (
    (s.italic ? 'italic ' : '') +
    (s.bold ? 'bold ' : '') +
    (s.size ?? 13) +
    'px "' +
    (s.font ?? 'Arial').replace(/["\\]/g, '') +
    '",sans-serif'
  )
}
class Axis {
  offsets: Float64Array
  ids?: number[]
  reverse?: Map<number, number>
  count: number
  header: number
  frozen: number
  scroll = 0
  end: number
  start: number
  constructor(count: number, header: number, frozen: number, size: number, custom: Map<number, number>, ids?: number[], last = 0) {
    this.header = header
    this.ids = ids
    this.reverse = ids && new Map(ids.map((v, i) => [v, i + 1]))
    this.count = count - (ids ? last - ids.length : 0)
    this.start = ids ? last - ids.length : 0
    this.frozen = Math.min(this.count, frozen)
    const a = (this.offsets = new Float64Array(this.count + 2))
    a[1] = header
    for (let i = 1; i <= this.count; i++) a[i + 1] = a[i] + (custom.get(this.id(i)) ?? size)
    this.end = a[this.count + 1]
  }
  id(i: number) {
    return this.ids?.[i - 1] ?? i + this.start
  }
  index(n: number) {
    return this.reverse?.get(n) ?? n - this.start
  }
  pos(i: number) {
    return this.offsets[i] - (i <= this.frozen ? 0 : this.scroll)
  }
  pixel(n: number) {
    return this.pos(this.index(n))
  }
  size(i: number) {
    return this.offsets[i + 1] - this.offsets[i]
  }
  get boundary() {
    return this.offsets[this.frozen + 1]
  }
  at(x: number) {
    if (x < this.header) return 0
    if (x >= this.boundary) x += this.scroll
    let lo = 1,
      hi = this.count
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.offsets[mid] <= x) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  visible(length: number) {
    const cells: { id: number; x: number; w: number; i: number; clip: number }[] = []
    for (let i = 1; i <= this.count;) {
      if (i === this.frozen + 1) i = this.at(this.boundary)
      const x = this.pos(i),
        w = this.size(i)
      if (x >= length) break
      if (w) cells.push({ id: this.id(i), x, w, i, clip: i <= this.frozen ? this.header : this.boundary })
      i++
    }
    return cells
  }
  reveal(n: number, length: number) {
    const i = this.index(n)
    if (i <= this.frozen) return this.scroll
    return Math.max(0, this.scroll + Math.min(0, this.pos(i) - this.boundary) + Math.max(0, this.pos(i) + this.size(i) - length))
  }
}
export class View {
  x: Axis
  y: Axis
  constructor(g: Grid) {
    const p = g.page,
      hidden = new Set(p.hiddenRows)
    const widths = new Map(Object.entries(p.widths ?? {}).map(([s, n]) => [num(s), n]))
    for (const k of p.hiddenColumns ?? []) widths.set(num(k), 0)
    const heights = new Map(Object.entries(p.heights ?? {}).map(([s, n]) => [+s, n]))
    for (const r of hidden) heights.set(r, 0)
    this.x = new Axis(MAXC, left, p.frozenColumns ?? 0, defaultWidth, widths)
    this.y = new Axis(Math.min(MAXR, Math.max(100000, g.b + 2000)), top, p.frozenRows ?? 0, defaultHeight, heights, ordered(g), g.b)
  }
  hit(x: number, y: number) {
    const i = this.x.at(x),
      j = this.y.at(y)
    return { c: i ? this.x.id(i) : 0, r: j ? this.y.id(j) : 0 }
  }
  bounds(a: Box) {
    const x = this.x.pixel(a.c),
      y = this.y.pixel(a.r)
    return { x, y, w: this.x.pixel(a.d) + this.x.size(this.x.index(a.d)) - x, h: this.y.pixel(a.b) + this.y.size(this.y.index(a.b)) - y }
  }
}
export function paint(canvas: HTMLCanvasElement, g: Grid, view: View, selected: Box, active: Point, draft: string, comments: Set<string>) {
  const host = canvas.parentElement!,
    W = host.clientWidth,
    H = host.clientHeight,
    scale = window.devicePixelRatio || 1
  if (!W || !H) return
  if (canvas.width !== Math.round(W * scale) || canvas.height !== Math.round(H * scale)) {
    canvas.width = Math.round(W * scale)
    canvas.height = Math.round(H * scale)
    canvas.style.width = W + 'px'
    canvas.style.height = H + 'px'
  }
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  view.x.scroll = host.scrollLeft
  view.y.scroll = host.scrollTop
  let linkColor: string | undefined
  const cols = view.x.visible(W),
    rows = view.y.visible(H)
  function fill(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function line(x: number, y: number, w: number, h: number, color = '#dfe3e7') {
    fill(x, y, w || 1, h || 1, color)
  }
  function corner(x: number, y: number, color: string) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x - 9, y)
    ctx.lineTo(x, y)
    ctx.lineTo(x, y + 9)
    ctx.fill()
  }
  function clip(x: number, y: number, w: number, h: number) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, Math.max(0, w), Math.max(0, h))
    ctx.clip()
  }
  const refs = draft.startsWith('=') ? references(draft).map((m) => rect(m[0].replaceAll('$', '').toUpperCase())) : []
  fill(0, 0, W, H, 'white')
  ctx.textBaseline = 'middle'
  for (const row of rows)
    for (const column of cols) {
      const r = row.id,
        c = column.id,
        x = column.x,
        y = row.x
      const merge = g.merges.find((a) => contains(a, r, c))
      if (merge && (r !== merge.r || c !== merge.c)) continue
      const { w, h } = merge ? view.bounds(merge) : { w: column.w, h: row.w }
      const cut = x < column.clip || y < row.clip
      if (cut) clip(column.clip, row.clip, W, H)
      const cell = g.get(r, c),
        value = cell.v ?? g.values.get(col(c) + r)
      const styled = cell.s || g.page.columns?.[col(c)] || g.tables.length || g.rules.length
      const show = value !== undefined || styled || cell.f || cell.link
      if (show) {
        const {
          style: s,
          lines,
          align,
          size,
          choice,
          bar,
        } = layout(g, r, c, w, h, (t, s) => {
          ctx.font = font(s)
          return ctx.measureText(t).width
        }, cell)
        if (s.fill) fill(x, y, w, h, s.fill)
        clip(x + 2, y + 1, w - 4, h - 2)
        if (bar) {
          ctx.globalAlpha = 0.65
          fill(x + 2 + bar.left * (w - 4), y + 3, bar.width * (w - 4), Math.max(0, h - 6), bar.color)
          ctx.globalAlpha = 1
        }
        ctx.font = font(s)
        if (cell.link && !linkColor) linkColor = getComputedStyle(host).getPropertyValue('--link').trim() || '#155da0'
        const ink = (cell.link && linkColor) || s.color || '#202931'
        ctx.fillStyle = ink
        ctx.textAlign = align
        const start = align === 'center' ? x + w / 2 : align === 'right' ? x + w - 6 : x + 6
        lines.forEach((v, i) => {
          const center = y + h / 2 + 1 + (i - (lines.length - 1) / 2) * size * 1.2
          ctx.fillText(v, start, center)
          if (cell.link || s.underline || s.strike) {
            const len = ctx.measureText(v).width
            line(
              start - (align === 'center' ? len / 2 : align === 'right' ? len : 0),
              center + (s.strike ? 0 : size * 0.45),
              len,
              1,
              ink,
            )
          }
        })
        if (choice) {
          ctx.font = '11px Arial'
          ctx.textAlign = 'right'
          ctx.fillText('▾', x + w - 6, y + h / 2)
        }
        ctx.restore()
        const b = s.borders
        if (b?.top) line(x, y, w, 1, b.top)
        if (b?.left) line(x, y, 1, h, b.left)
        if (b?.right) line(x + w - 2, y, 1, h, b.right)
        if (b?.bottom) line(x, y + h - 2, w, 1, b.bottom)
      }
      if (g.page.gridlines !== false) {
        line(x + w - 1, y, 1, h)
        line(x, y + h - 1, w, 1)
      }
      if (cell.note) corner(x + w, y, '#b43e62')
      if (comments.has(col(c) + r)) corner(x + w - (cell.note ? 10 : 0), y, '#dc8421')
      if (contains(selected, r, c) && (r !== active.r || c !== active.c)) fill(x, y, w, h, '#0d92641a')
      refs.forEach((a, i) => {
        if (contains(a, r, c)) fill(x, y, w, h, refColors[i % 4] + '26')
      })
      if (cut) ctx.restore()
    }
  if (view.x.frozen) line(view.x.boundary - 1, 0, 2, H, '#a6b1bd')
  if (view.y.frozen) line(0, view.y.boundary - 1, W, 2, '#a6b1bd')
  const { x, y, w, h } = view.bounds(selected)
  if (w > 0 && h > 0) {
    ctx.strokeStyle = accent
    ctx.lineWidth = 2
    ctx.strokeRect(x, y, w - 1, h - 1)
    fill(x + w - 5, y + h - 5, 9, 9, 'white')
    fill(x + w - 4, y + h - 4, 7, 7, accent)
  }
  ctx.textAlign = 'center'
  ctx.font = '12px Arial,sans-serif'
  fill(0, 0, W, top, '#f6f7f9')
  fill(0, 0, left, H, '#f6f7f9')
  for (const a of cols) {
    const on = a.id >= selected.c && a.id <= selected.d
    clip(Math.max(a.clip, a.x), 0, a.w + Math.min(0, a.x - a.clip), top)
    if (on) fill(a.x, 0, a.w, top, '#daeee7')
    ctx.fillStyle = on ? accent : '#56606c'
    ctx.fillText(col(a.id), a.x + a.w / 2, top / 2 + 0.5)
    line(a.x + a.w - 1, 0, 1, top)
    ctx.restore()
  }
  for (const a of rows) {
    const on = a.id >= selected.r && a.id <= selected.b
    clip(0, Math.max(a.clip, a.x), left, a.w + Math.min(0, a.x - a.clip))
    if (on) fill(0, a.x, left, a.w, '#daeee7')
    ctx.fillStyle = on ? accent : '#56606c'
    ctx.fillText(String(a.id), left / 2, a.x + a.w / 2 + 0.5)
    line(0, a.x + a.w - 1, left, 1)
    ctx.restore()
  }
  line(0, top - 1, W, 1, '#cbd1d6')
  line(left - 1, 0, 1, H, '#cbd1d6')
  for (const el of host.querySelectorAll<HTMLElement>('[data-anchor]')) {
    const p = point(el.dataset.anchor!)
    el.style.transform = 'translate(' + view.x.pixel(p.c) + 'px,' + view.y.pixel(p.r) + 'px)'
  }
}
