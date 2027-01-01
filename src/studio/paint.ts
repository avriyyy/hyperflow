import type { Graphic, Paint, Placement, Shade } from './model'

// Older layers only store one radius and symmetric padding. The per-corner and
// per-side values override them, so a missing value always has a fallback.
export const cornerKeys = [
  'radiusTL',
  'radiusTR',
  'radiusBR',
  'radiusBL',
] as const
export const sideKeys = ['pt', 'pr', 'pb', 'pl'] as const
// Text whose width follows its content only breaks where the content does, unless
// it reached its largest width.
export function oneLine(i: Placement) {
  const s = i.presentation?.width
  return (
    i.graphic?.type === 'Text' &&
    (s?.mode === 'Hug' || s?.mode === 'Auto') &&
    (s.max === undefined || i.w < s.max)
  )
}
// A box that grows with its text shows all of it, also letters that reach below
// a tight last line. Other boxes cut what does not fit.
export function cutsText(i: Placement) {
  const s = i.presentation?.height
  const grows =
    (s?.mode === 'Hug' || s?.mode === 'Auto') &&
    (s.max === undefined || i.h < s.max)
  return i.graphic?.clip !== false && !grows
}
// Measures text the way .native-copy draws it: with the widths of the font, not
// rounded to the pixels of this screen, so lines break the same everywhere.
export function exactWidths() {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.textRendering = 'geometricPrecision'
  return ctx
}
type Box = { w: number; h: number }
export type Corners = [number, number, number, number]
export const corners = (g?: Partial<Graphic>): Corners => {
  const r = g?.radius ?? 0
  return [
    g?.radiusTL ?? r,
    g?.radiusTR ?? r,
    g?.radiusBR ?? r,
    g?.radiusBL ?? r,
  ]
}
export const cornerCSS = (g: Partial<Graphic>, scale = 1) =>
  corners(g)
    .map((n) => n * scale + 'px')
    .join(' ')
export const hasCorners = (g?: Partial<Graphic>) =>
  cornerKeys.some((key) => g?.[key] !== undefined)
export const hasSides = (p?: Placement['presentation']) =>
  sideKeys.some((key) => p?.[key] !== undefined)
export function insets(p?: Placement['presentation']) {
  const x = p?.px ?? 0,
    y = p?.py ?? 0
  return {
    t: p?.pt ?? y,
    r: p?.pr ?? x,
    b: p?.pb ?? y,
    l: p?.pl ?? x,
  }
}
export function paddingCSS(p?: Placement['presentation']) {
  const { t, r, b, l } = insets(p)
  return [t, r, b, l].map((n) => n + 'px').join(' ')
}

export const alpha = (color: string, opacity = 1) =>
  opacity >= 1
    ? color
    : color +
      Math.round(255 * Math.max(0, opacity))
        .toString(16)
        .padStart(2, '0')
export const glassy = (g: Graphic) =>
  g.backdropBlur !== undefined &&
  ['Frame', 'Rectangle', 'Ellipse'].includes(g.type)
// The solid colour under every extra fill, or undefined when it was removed.
export function baseColor(g: Graphic) {
  if (g.noFill) return undefined
  return alpha(g.fill, g.fillOpacity ?? (glassy(g) ? 0.18 : 1))
}
export const stopsOf = (p: Paint) =>
  [...(p.stops || [])]
    .sort((a, b) => a.at - b.at)
    .map((s) => ({
      at: s.at,
      color: alpha(s.color, (s.opacity ?? 1) * (p.opacity ?? 1)),
    }))
export const paints = (g: Graphic) => g.fills || []
export function paintCSS(p: Paint) {
  if (p.type === 'Solid') {
    const color = alpha(p.color, p.opacity)
    return 'linear-gradient(' + color + ',' + color + ')'
  }
  const stops = stopsOf(p)
    .map((s) => s.color + ' ' + Math.round(s.at * 1000) / 10 + '%')
    .join(',')
  if (p.type === 'Linear')
    return 'linear-gradient(' + (p.angle ?? 180) + 'deg,' + stops + ')'
  if (p.type === 'Radial')
    return 'radial-gradient(50% 50% at 50% 50%,' + stops + ')'
  return 'conic-gradient(from ' + (p.angle ?? 0) + 'deg,' + stops + ')'
}
// One CSS background: extra fills from top to bottom, then the solid colour.
export function backgroundCSS(g: Graphic) {
  if (g.type === 'Shader')
    return (
      'radial-gradient(ellipse farthest-corner at 28% 22%,#fff7dd,' +
      g.fill +
      ' 44%,#2a1960)'
    )
  return (
    [...paints(g).map(paintCSS), baseColor(g)].filter(Boolean).join(',') ||
    'transparent'
  )
}
// Text shows gradients by clipping the same background to its glyphs.
export function textPaint(g: Graphic) {
  return paints(g).length
    ? {
        background: backgroundCSS(g),
        backgroundClip: 'text',
        WebkitBackgroundClip: 'text',
        color: 'transparent',
      }
    : undefined
}
export const newPaint = (type: Paint['type'], color: string): Paint => ({
  type,
  color,
  ...(type === 'Solid'
    ? {}
    : {
        ...(type === 'Linear' ? { angle: 180 } : {}),
        stops: [
          { color, at: 0 },
          { color, at: 1, opacity: 0 },
        ],
      }),
})
// Start and end of a CSS linear gradient in the layer's own pixels.
export function linearLine(p: Paint, { w, h }: Box) {
  const a = ((p.angle ?? 180) * Math.PI) / 180
  const half = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2
  const dx = Math.sin(a) * half,
    dy = -Math.cos(a) * half
  return { x1: w / 2 - dx, y1: h / 2 - dy, x2: w / 2 + dx, y2: h / 2 + dy }
}
// SVG has no conic gradient, so that one falls back to a linear sweep.
export function paintSVG(p: Paint, id: string, box: Box, x = 0, y = 0) {
  const stops = [...(p.stops || [])]
    .sort((a, b) => a.at - b.at)
    .map(
      (s) =>
        '<stop offset="' +
        s.at +
        '" stop-color="' +
        s.color +
        '" stop-opacity="' +
        (s.opacity ?? 1) * (p.opacity ?? 1) +
        '"/>',
    )
    .join('')
  if (p.type === 'Radial')
    return '<radialGradient id="' + id + '">' + stops + '</radialGradient>'
  const l = linearLine(p.type === 'Conic' ? { ...p, angle: 90 } : p, box)
  return (
    '<linearGradient id="' +
    id +
    '" gradientUnits="userSpaceOnUse" x1="' +
    (x + l.x1) +
    '" y1="' +
    (y + l.y1) +
    '" x2="' +
    (x + l.x2) +
    '" y2="' +
    (y + l.y2) +
    '">' +
    stops +
    '</linearGradient>'
  )
}
// The first shadow lives in effects, where variables can follow it.
export const shadowsOf = (g: Graphic): Shade[] => [
  ...(g.effects?.Shadow ? [g.effects.Shadow] : []),
  ...(g.shadows || []),
]
export const shadeValues = (s: Shade) => ({
  x: s.x ?? 0,
  y: s.y ?? 4,
  spread: s.spread ?? 0,
  blur: s.amount,
  color: alpha(s.color, s.opacity ?? 1 / 3),
  inset: !!s.inset,
})
export function shadeCSS(s: Shade, text = false) {
  const { x, y, spread, blur, color, inset } = shadeValues(s)
  return (
    (inset && !text ? 'inset ' : '') +
    x +
    'px ' +
    y +
    'px ' +
    blur +
    'px ' +
    (text ? '' : spread + 'px ') +
    color
  )
}
export const blends = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const
// Outline of a rectangle with its own radius per corner, for SVG.
export function cornerPath({ w, h }: Box, g: Graphic, x = 0, y = 0) {
  let r = corners(g).map((n) => Math.max(0, n))
  // Corners that would overlap shrink together, as they do in CSS.
  const fit = Math.min(
    1,
    w / (r[0] + r[1] || 1),
    w / (r[3] + r[2] || 1),
    h / (r[0] + r[3] || 1),
    h / (r[1] + r[2] || 1),
  )
  r = r.map((n) => n * fit)
  const arc = (n: number, dx: number, dy: number) =>
    'a' + [n, n, 0, 0, 1, dx, dy].join(' ')
  return (
    'M' +
    (x + r[0]) +
    ' ' +
    y +
    'H' +
    (x + w - r[1]) +
    arc(r[1], r[1], r[1]) +
    'V' +
    (y + h - r[2]) +
    arc(r[2], -r[2], r[2]) +
    'H' +
    (x + r[3]) +
    arc(r[3], -r[3], -r[3]) +
    'V' +
    (y + r[0]) +
    arc(r[0], r[0], -r[0]) +
    'Z'
  )
}
