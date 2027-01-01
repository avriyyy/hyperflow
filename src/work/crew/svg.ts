import { clamp, glide, part, settle, spring, typed, type Typing } from './hand'

// Slides and diagrams are drawn as SVG. These set a few styles on what is there and take them
// away again at the end. They may run on a new drawing at any time.
type Drawn = SVGElement & { style: CSSStyleDeclaration }
const styles = ['opacity', 'fillOpacity', 'clipPath', 'scale', 'translate', 'transformBox', 'transformOrigin', 'strokeDasharray', 'strokeDashoffset'] as const
export function clean(root?: Element | null) {
  if (!root) return
  for (const el of [root, ...root.querySelectorAll('[data-crew]')] as Drawn[]) {
    if (el.dataset.crew === undefined) continue
    for (const s of styles) el.style[s] = ''
    if (el.dataset.crew === 'line') el.removeAttribute('pathLength')
    delete el.dataset.crew
  }
}
function put(el: Element, set: Partial<Record<(typeof styles)[number], string>>, as = '') {
  const e = el as Drawn
  if (e.dataset.crew !== 'line') e.dataset.crew = as
  Object.assign(e.style, set)
}
export const fade = (el: Element, p: number) => put(el, { opacity: p >= 1 ? '' : String(p) })
// Lines of text are typed one after the other. The last lines asked about are remembered,
// because this runs in every frame.
let last: { text: string; typing: Typing } | undefined
const textOf = (list: Element[]) => list.map((el) => el.textContent ?? '').join('\n')
export function typing(list: Element[]) {
  const text = textOf(list)
  if (last?.text !== text) last = { text, typing: typed(text) }
  return last.typing
}
// How much of a line stands there after so many letters, from 0 to 1.
function share(el: Element, n: number) {
  const t = el as SVGTextContentElement,
    all = el.textContent?.length ?? 0
  if (n >= all) return 1
  if (n <= 0) return 0
  try {
    return t.getSubStringLength(0, n) / (t.getComputedTextLength() || 1)
  } catch {
    return n / all
  }
}
// Where the end of what is typed so far stands, and how high that line is.
export function nib(list: Element[], p: number) {
  let left = typing(list).at(p)
  for (const el of list) {
    const n = el.textContent?.length ?? 0
    if (left <= n || el === list.at(-1)) {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width * share(el, left) + 1, y: r.top + r.height / 2, h: r.height }
    }
    left -= n + 1
  }
}
// The place on an outline that is drawn at this moment.
export function tip(el: Element | null | undefined, p: number) {
  const shape = el as SVGGeometryElement | null | undefined,
    m = shape?.getScreenCTM?.()
  if (!m || !shape!.getPointAtLength) return
  const at = shape!.getPointAtLength(shape!.getTotalLength() * p).matrixTransform(m)
  return { x: at.x, y: at.y }
}
export function write(list: Element[], p: number) {
  let left = typing(list).at(p)
  for (const el of list) {
    const own = share(el, left)
    left -= (el.textContent?.length ?? 0) + 1
    put(el, own >= 1 ? { clipPath: '', opacity: '' } : own <= 0 ? { opacity: '0' } : { opacity: '', clipPath: `inset(-20% ${(1 - own) * 100}% -30% -2%)` })
  }
}
const drawn = 'path,rect,ellipse,circle,line,polyline,polygon'
// The outline runs around, then the colour comes in.
export function outline(el: Element, p: number) {
  const s = (el as Drawn).getAttribute('stroke'),
    fill = el.getAttribute('fill')
  if (!s || s === 'none' || s === 'transparent') return void fade(el, part(p, 0.35, 0.9))
  if (p >= 1) return void put(el, { strokeDasharray: '', strokeDashoffset: '', fillOpacity: '' }, 'line')
  el.setAttribute('pathLength', '1')
  const line = glide(part(p, 0, fill && fill !== 'none' ? 0.7 : 1))
  put(el, { strokeDasharray: '1 1', strokeDashoffset: String(1 - line), fillOpacity: String(part(p, 0.5, 1)), opacity: p <= 0 ? '0' : '' }, 'line')
}
export function pop(el: Element, p: number) {
  if (p >= 1) return void put(el, { scale: '', opacity: '' })
  put(el, { transformBox: 'fill-box', transformOrigin: 'center', scale: String(0.8 + 0.2 * spring(p)), opacity: String(clamp(p * 3)) })
}
// A picture opens from one side.
export const open = (el: Element, p: number) => put(el, p >= 1 ? { clipPath: '', opacity: '' } : { opacity: p <= 0 ? '0' : '', clipPath: `inset(0 ${(1 - settle(p)) * 100}% 0 0)` })
const rows = (g: Element) => [...g.querySelectorAll<SVGElement>('[data-bar]')]
// Columns and bars grow from the axis, lines run, rings and areas open. Words come with them.
export function plot(g: Element, p: number) {
  const bars = rows(g)
  bars.forEach((el, i) => {
    const own = settle(part(p, (0.5 * i) / bars.length, 0.5 + (0.5 * i) / bars.length)),
      side = el.dataset.bar === 'x'
    put(el, own >= 1 ? { scale: '' } : { transformBox: 'fill-box', transformOrigin: side ? 'left' : 'bottom', scale: side ? own + ' 1' : '1 ' + own })
  })
  for (const el of g.querySelectorAll('polyline')) outline(el, part(p, 0.1, 0.95))
  for (const el of g.querySelectorAll('polygon')) fade(el, part(p, 0.6, 1))
  const slices = bars.length ? [] : [...g.querySelectorAll('path')]
  slices.forEach((el, i) => fade(el, part(p, (0.7 * i) / slices.length, 0.3 + (0.7 * i) / slices.length)))
  for (const el of g.querySelectorAll('text,rect:not([data-bar])')) fade(el, part(p, 0, 0.35))
}
// Something whose parts are not known more closely: shapes, then the words on them.
export function build(g: Element, p: number, from = 0.5) {
  const words = [...g.querySelectorAll('text')],
    shapes = [...g.querySelectorAll(drawn)].filter((el) => !el.closest('defs,clipPath,mask') && el.getAttribute('fill') !== 'transparent' && el.getAttribute('stroke') !== 'transparent')
  const to = words.length ? Math.min(1, from * 1.4) : 1
  for (const el of shapes) outline(el, part(p, 0, to))
  write(words, part(p, from, 1))
  for (const el of g.querySelectorAll('image')) open(el, part(p, 0.1, 1))
}
export const shift = (g: Element, x: number, y: number) => put(g, { translate: x || y ? `${x}px ${y}px` : '' })
