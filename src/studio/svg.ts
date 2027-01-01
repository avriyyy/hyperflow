import { familyOf, quoted } from './fonts'
import { cuts, paintOrder, turnedCut } from './gestures'
import type { Graphic, Paint, Placement } from './model'
import { isRich, type Look } from './rich-text'
import { strokeOf, textLayout, type Run, type Type } from './text-layout'
import {
  baseColor,
  cornerPath,
  corners,
  glassy,
  linearLine,
  cutsText,
  paints,
  shadeValues,
  shadowsOf,
  stopsOf,
} from './paint'

// Draws layers as one SVG without a browser. The order and the values follow
// the CSS of the canvas, so a server picture matches what people see.
type Box = { x: number; y: number; w: number; h: number }
export type Media = {
  // Markup of an icon, already scoped to unique ids, or a link to a bitmap.
  svg?: string
  href?: string
  // Shown when the reader may not see the file behind a layer.
  hidden?: boolean
}
const n = (v: number) => String(Math.round(v * 1000) / 1000)
export const escapeXML = (v: string) =>
  v
    // Characters XML forbids would make the whole picture unreadable.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
    )
const solid = (color: string) => {
  const a = color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1
  return (
    'fill="' +
    color.slice(0, 7) +
    '"' +
    (a < 1 ? ' fill-opacity="' + n(a) + '"' : '')
  )
}
const channels = (color: string) =>
  [1, 3, 5, 7].map((k) =>
    color.length > k ? parseInt(color.slice(k, k + 2), 16) / 255 : 1,
  )
// CSS mixes colours with their opacity applied.
function blend(a: string, b: string, t: number) {
  const p = channels(a),
    q = channels(b)
  const alpha = p[3] + (q[3] - p[3]) * t
  const rgb = [0, 1, 2].map((k) =>
    alpha
      ? (p[k] * p[3] * (1 - t) + q[k] * q[3] * t) / alpha
      : p[k] + (q[k] - p[k]) * t,
  )
  return (
    '#' +
    [...rgb, alpha]
      .map((v) =>
        Math.round(255 * Math.max(0, Math.min(1, v)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
function gradientStops(p: Paint) {
  const stops = stopsOf(p)
  return stops.flatMap((s, k) => {
    const next = stops[k + 1]
    if (
      !next ||
      s.color.slice(0, 7) === next.color.slice(0, 7) ||
      channels(s.color)[3] === channels(next.color)[3]
    )
      return [s]
    // SVG mixes colour and opacity separately. Extra stops follow CSS.
    return [
      s,
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => ({
        at: s.at + ((next.at - s.at) * i) / 8,
        color: blend(s.color, next.color, i / 8),
      })),
    ]
  })
}
function gradient(p: Paint, id: string, box: Box) {
  const stops = gradientStops(p)
    .map(
      (s) =>
        '<stop offset="' +
        n(s.at) +
        '" stop-color="' +
        s.color.slice(0, 7) +
        '" stop-opacity="' +
        n(channels(s.color)[3]) +
        '"/>',
    )
    .join('')
  if (p.type === 'Radial')
    return (
      '<radialGradient id="' +
      id +
      '" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(' +
      n(box.x + box.w / 2) +
      ' ' +
      n(box.y + box.h / 2) +
      ') scale(' +
      Math.max(box.w / 2, 0.001) +
      ' ' +
      Math.max(box.h / 2, 0.001) +
      ')">' +
      stops +
      '</radialGradient>'
    )
  const l = linearLine(p, box)
  return (
    '<linearGradient id="' +
    id +
    '" gradientUnits="userSpaceOnUse" x1="' +
    n(box.x + l.x1) +
    '" y1="' +
    n(box.y + l.y1) +
    '" x2="' +
    n(box.x + l.x2) +
    '" y2="' +
    n(box.y + l.y2) +
    '">' +
    stops +
    '</linearGradient>'
  )
}
// SVG has no conic gradient. Thin wedges draw the same sweep.
function wedges(p: Paint, box: Box) {
  const stops = stopsOf(p)
  const at = (t: number) => {
    const k = stops.findIndex((s) => s.at >= t)
    if (k < 0) return stops.at(-1)!.color
    if (!k) return stops[0].color
    const a = stops[k - 1],
      b = stops[k]
    return blend(a.color, b.color, (t - a.at) / (b.at - a.at || 1))
  }
  const cx = box.x + box.w / 2,
    cy = box.y + box.h / 2,
    r = Math.hypot(box.w, box.h),
    count = 360
  const point = (k: number) => {
    const a = ((k / count) * 360 + (p.angle ?? 0) - 90) * (Math.PI / 180)
    return n(cx + r * Math.cos(a)) + ' ' + n(cy + r * Math.sin(a))
  }
  let out = '<g shape-rendering="crispEdges">'
  for (let k = 0; k < count; k++)
    out +=
      '<path d="M' +
      n(cx) +
      ' ' +
      n(cy) +
      'L' +
      point(k) +
      'L' +
      point(k + 1) +
      'Z" ' +
      solid(at((k + 0.5) / count)) +
      '/>'
  return out + '</g>'
}
function shapePath(i: Placement, grow = 0) {
  const g = i.graphic!,
    w = Math.max(0, i.w + 2 * grow),
    h = Math.max(0, i.h + 2 * grow)
  if (g.type === 'Ellipse')
    return (
      'M' +
      n(-grow) +
      ' ' +
      n(i.h / 2) +
      ['1 1 ' + n(w), '1 1 ' + n(-w)]
        .map((end) => 'a' + n(w / 2) + ' ' + n(h / 2) + ' 0 ' + end + ' 0')
        .join('') +
      'Z'
    )
  const [radiusTL, radiusTR, radiusBR, radiusBL] = corners(g).map((r) =>
    r ? Math.max(0, r + grow) : 0,
  )
  return cornerPath(
    { w, h },
    { ...g, radiusTL, radiusTR, radiusBR, radiusBL },
    -grow,
    -grow,
  )
}
// Degrees a font without italics leans over.
const lean = 14.04
export function rotatedBounds(items: Placement[]): Box {
  const boxes = items.map((i) => {
    const t =
        ((i.graphic?.rotation ?? i.presentation?.angle ?? 0) * Math.PI) / 180,
      c = Math.abs(Math.cos(t)),
      s = Math.abs(Math.sin(t)),
      w = i.w * c + i.h * s,
      h = i.h * c + i.w * s
    return { x: i.x + (i.w - w) / 2, y: i.y + (i.h - h) / 2, w, h }
  })
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  }
}
export function layersToSVG(
  items: Placement[],
  area: Box,
  type: Type,
  media: Map<string, Media>,
  options: {
    // Final size in pixels. The view box stays in canvas units.
    scale?: number
    background?: string
    // The names of the fonts for a picture made here. A file for elsewhere
    // keeps the plain name and weight.
    font?: (g: Look | Graphic) => { family: string; weight: number; slant?: boolean }
    rounds?: boolean
  } = {},
) {
  const { scale = 1, background } = options
  const font =
    options.font ??
    ((g: Look | Graphic): { family: string; weight: number; slant?: boolean } => ({
      family: quoted(familyOf(g)),
      weight: g.weight,
    }))
  const defs: string[] = []
  let ids = 0,
    out = '',
    glass = 0
  const define = (make: (id: string) => string) => {
    const id = 'u' + ++ids
    defs.push(make(id))
    return id
  }
  const visible = paintOrder(items)
  const cut = cuts(items)
  const blur = (radius: number, box: Box, reach: number) =>
    define(
      (id) =>
        '<filter id="' +
        id +
        '" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" x="' +
        n(box.x - reach) +
        '" y="' +
        n(box.y - reach) +
        '" width="' +
        n(box.w + 2 * reach) +
        '" height="' +
        n(box.h + 2 * reach) +
        '"><feGaussianBlur stdDeviation="' +
        n(radius) +
        '"/></filter>',
    )
  // Even-odd is only for shapes with a hole. The renderer would apply it to
  // clipped text as well and punch holes where strokes of a letter overlap.
  const clip = (path: string, transform = '', hole = false) =>
    define(
      (id) =>
        '<clipPath id="' +
        id +
        '"><path d="' +
        path +
        '"' +
        (hole ? ' clip-rule="evenodd"' : '') +
        (transform ? ' transform="' + transform + '"' : '') +
        '/></clipPath>',
    )
  for (const i of visible) {
    const g = i.graphic,
      p = i.presentation
    const turn = g?.rotation ?? p?.angle ?? 0
    const transform =
      'translate(' +
      n(i.x + i.w / 2) +
      ' ' +
      n(i.y + i.h / 2) +
      ')' +
      (turn ? ' rotate(' + n(turn) + ')' : '') +
      (p?.flipX || p?.flipY
        ? ' scale(' + (p.flipX ? -1 : 1) + ' ' + (p.flipY ? -1 : 1) + ')'
        : '') +
      ' translate(' +
      n(-i.w / 2) +
      ' ' +
      n(-i.h / 2) +
      ')'
    const local = { x: 0, y: 0, w: i.w, h: i.h }
    let body = ''
    const frame = cut.get(i.id)
    const turned = frame && turnedCut(i, frame)
    const mask =
      g?.mask === 'circle'
        ? shapePath({ ...i, graphic: { ...g, type: 'Ellipse' } })
        : g?.mask === 'diamond'
          ? 'M' +
            i.w / 2 +
            ' 0L' +
            i.w +
            ' ' +
            i.h / 2 +
            'L' +
            i.w / 2 +
            ' ' +
            i.h +
            'L0 ' +
            i.h / 2 +
            'Z'
          : turned
            ? 'M' + turned.map((v) => v.map(n).join(' ')).join('L') + 'Z'
          : frame
            ? cornerPath(
                frame,
                {
                  ...i.graphic!,
                  radius: 0,
                  radiusTL: frame.corners[0],
                  radiusTR: frame.corners[1],
                  radiusBR: frame.corners[2],
                  radiusBL: frame.corners[3],
                },
                frame.x - i.x,
                frame.y - i.y,
              )
            : ''
    if (g) {
      const text = g.type === 'Text',
        boxed = !text || !!g.background,
        shape = shapePath(i),
        { Border, Outline, Filters } = g.effects || {}
      const shades = shadowsOf(g).map(shadeValues).reverse()
      const everywhere = (reach: number) =>
        'M' +
        n(-reach) +
        ' ' +
        n(-reach) +
        'H' +
        n(i.w + reach) +
        'V' +
        n(i.h + reach) +
        'H' +
        n(-reach) +
        'Z'
      if (glassy(g) && g.backdropBlur && out && glass < 6) {
        glass++
        const id = 'g' + glass
        out = '<g id="' + id + '">' + out + '</g>'
        out +=
          '<g clip-path="url(#' +
          clip(shape, transform) +
          ')"' +
          (g.opacity < 1 ? ' opacity="' + n(g.opacity) + '"' : '') +
          '><use href="#' +
          id +
          '" filter="url(#' +
          blur(g.backdropBlur, area, 0) +
          ')"/></g>'
      }
      const outer = (path: string, reach: number, attributes: string) =>
        '<g clip-path="url(#' +
        clip(everywhere(reach) + shape, '', true) +
        ')"><path d="' +
        path +
        '" ' +
        attributes +
        '/></g>'
      if (boxed)
        for (const s of shades) {
          if (s.inset) continue
          const reach =
            2 * s.blur +
            Math.abs(s.spread) +
            Math.max(Math.abs(s.x), Math.abs(s.y)) +
            2
          body += outer(
            shapePath(i, s.spread),
            reach,
            solid(s.color) +
              ' transform="translate(' +
              n(s.x) +
              ' ' +
              n(s.y) +
              ')"' +
              (s.blur
                ? ' filter="url(#' + blur(s.blur / 2, local, reach) + ')"'
                : ''),
          )
        }
      if (Outline?.amount)
        body += outer(
          shapePath(i, Outline.amount),
          Outline.amount + 2,
          solid(Outline.color),
        )
      const fill = (color: string) =>
        '<path d="' + shape + '" ' + solid(color) + '/>'
      if (g.type === 'Shader') {
        const id = define(
          (id) =>
            '<radialGradient id="' +
            id +
            '" cx="0" cy="0" r="1" gradientTransform="translate(0.28 0.22) scale(1.0182 1.1031)"><stop offset="0" stop-color="#fff7dd"/><stop offset="0.44" stop-color="' +
            g.fill +
            '"/><stop offset="1" stop-color="#2a1960"/></radialGradient>',
        )
        body += '<path d="' + shape + '" fill="url(#' + id + ')"/>'
      } else if (text) {
        if (g.background) body += fill(g.background)
      } else {
        const base = baseColor(g)
        if (base) body += fill(base)
        for (const v of [...paints(g)].reverse())
          body +=
            v.type === 'Solid'
              ? fill(
                  stopsOf({ ...v, stops: [{ color: v.color, at: 0 }] })[0]
                    .color,
                )
              : v.type === 'Conic'
                ? '<g clip-path="url(#' +
                  clip(shape) +
                  ')">' +
                  wedges(v, local) +
                  '</g>'
                : '<path d="' +
                  shape +
                  '" fill="url(#' +
                  define((id) => gradient(v, id, local)) +
                  ')"/>'
      }
      if (boxed) {
        const inner = shades.filter((s) => s.inset)
        if (inner.length || Border?.amount) {
          body += '<g clip-path="url(#' + clip(shape) + ')">'
          for (const s of inner) {
            const reach =
              2 * s.blur +
              Math.abs(s.spread) +
              Math.max(Math.abs(s.x), Math.abs(s.y)) +
              2
            body +=
              '<path fill-rule="evenodd" d="' +
              everywhere(2 * reach) +
              shapePath(i, -s.spread) +
              '" ' +
              solid(s.color) +
              ' transform="translate(' +
              n(s.x) +
              ' ' +
              n(s.y) +
              ')"' +
              (s.blur
                ? ' filter="url(#' + blur(s.blur / 2, local, 2 * reach) + ')"'
                : '') +
              '/>'
          }
          if (Border?.amount)
            body +=
              '<path fill-rule="evenodd" d="' +
              everywhere(2) +
              shapePath(i, -Border.amount) +
              '" ' +
              solid(Border.color) +
              '/>'
          body += '</g>'
        }
      }
      if (text && g.content.trim()) {
        const t = textLayout(i, type)
        const rich = isRich(g)
        // Where glyph advances are rounded at the font size, text is laid out
        // eight times larger. A gradient would be scaled along with it.
        const draw = (attributes: string, chosen: (l: Look) => string | undefined) => {
          const k = options.rounds && !attributes.includes('url(') ? 8 : 1
          const styled = (l: Look) => {
            const f = font(l)
            return (
              ' font-family="' +
              escapeXML(f.family) +
              ', sans-serif" font-size="' +
              n(l.size * k) +
              '" font-weight="' +
              n(f.weight) +
              '" letter-spacing="' +
              n(l.tracking * k) +
              '"' +
              (l.italic && !options.rounds ? ' font-style="italic"' : '')
            )
          }
          const write = (r: Run, y: number, paint: string, more = '') => {
            const slant = options.rounds && r.look.italic && font(r.look).slant
            return (
              '<text' +
              (k === 1 && !slant
                ? ' x="' + n(r.x) + '" y="' + n(y) + '"'
                : ' transform="translate(' +
                  n(r.x) +
                  ' ' +
                  n(y) +
                  ')' +
                  (k === 1 ? '' : ' scale(' + 1 / k + ')') +
                  (slant ? ' skewX(-' + lean + ')' : '') +
                  '"') +
              (rich ? styled(r.look) : '') +
              (paint ? ' ' + paint : '') +
              more +
              // Browsers only look for this on the text itself.
              (/^\s|\s$|\s\s/.test(r.text) ? ' xml:space="preserve"' : '') +
              '>' +
              escapeXML(r.text) +
              '</text>'
            )
          }
          const out = t.lines
            .flatMap((l) =>
              l.runs.map((r) => {
                const paint = chosen(r.look)
                if (paint === undefined || (!r.text.trim() && !r.look.decoration))
                  return ''
                if (!r.look.decoration) return write(r, l.y, paint)
                // A browser draws the line itself, and leaves out the letters
                // that reach through it.
                if (!options.rounds)
                  return write(
                    r,
                    l.y,
                    paint,
                    ' text-decoration="' +
                      (r.look.decoration === 'strike' ? 'line-through' : 'underline') +
                      '"',
                  )
                const s = strokeOf(r.look, type)
                const line = (more: string) =>
                  '<path d="M' +
                  n(r.x) +
                  ' ' +
                  n(l.y + s.y) +
                  'h' +
                  n(r.width) +
                  'v' +
                  s.h +
                  'h' +
                  n(-r.width) +
                  'Z"' +
                  more +
                  '/>'
                if (r.look.decoration === 'strike')
                  return write(r, l.y, paint) + line(paint && ' ' + paint)
                const skip = define(
                  (id) =>
                    '<mask id="' +
                    id +
                    '" maskUnits="userSpaceOnUse" x="' +
                    n(r.x - 1) +
                    '" y="' +
                    n(l.y + s.y - 1) +
                    '" width="' +
                    n(r.width + 2) +
                    '" height="' +
                    n(s.h + 2) +
                    '">' +
                    line(' fill="#ffffff"') +
                    write(
                      r,
                      l.y,
                      'fill="#000000"',
                      ' stroke="#000000" stroke-linejoin="round" stroke-width="' +
                        n(2 * s.h * k) +
                        '"',
                    ) +
                    '</mask>',
                )
                return line((paint && ' ' + paint) + ' mask="url(#' + skip + ')"') + write(r, l.y, paint)
              }),
            )
            .join('')
          return (
            out &&
            '<g' +
              (rich ? '' : styled(t.lines[0].runs[0].look)) +
              ' ' +
              attributes +
              '>' +
              out +
              '</g>'
          )
        }
        const words = (attributes: string) => draw(attributes, () => '')
        let copy = ''
        if (!g.background)
          for (const s of shades) {
            const reach =
              2 * s.blur + Math.max(Math.abs(s.x), Math.abs(s.y)) + g.size
            copy +=
              '<g transform="translate(' +
              n(s.x) +
              ' ' +
              n(s.y) +
              ')"' +
              (s.blur
                ? ' filter="url(#' + blur(s.blur / 2, local, reach) + ')"'
                : '') +
              '>' +
              words(solid(s.color)) +
              '</g>'
          }
        const base = baseColor(g)
        const plain = !paints(g).length
        // Letters with a colour of their own only cover a gradient.
        if (base || plain)
          copy += draw(base ? solid(base) : '', (l) =>
            l.color && plain ? solid(l.color) : base && '',
          )
        for (const v of [...paints(g)].reverse()) {
          if (v.type === 'Solid')
            copy += words(
              solid(
                stopsOf({ ...v, stops: [{ color: v.color, at: 0 }] })[0].color,
              ),
            )
          else if (v.type === 'Conic')
            copy +=
              '<g mask="url(#' +
              define(
                (id) =>
                  '<mask id="' +
                  id +
                  '" maskUnits="userSpaceOnUse" x="' +
                  n(-g.size) +
                  '" y="' +
                  n(-g.size) +
                  '" width="' +
                  n(i.w + 2 * g.size) +
                  '" height="' +
                  n(i.h + 2 * g.size) +
                  '">' +
                  words('fill="#ffffff"') +
                  '</mask>',
              ) +
              ')">' +
              wedges(v, t.box) +
              '</g>'
          else
            copy += words(
              'fill="url(#' + define((id) => gradient(v, id, t.box)) + ')"',
            )
        }
        if (!plain) copy += draw('', (l) => l.color && solid(l.color))
        body +=
          cutsText(i) &&
          (t.overflows ||
            (!g.background && shades.length) ||
            (g.leading ?? 1.12) < 1.05 ||
            g.spans?.some((v) => (v.leading ?? 2) < 1.05))
            ? '<g clip-path="url(#' +
              clip(
                // Letters may lean out sideways. Lines past the box are cut.
                'M' + n(-i.w) + ' 0H' + n(2 * i.w) + 'V' + n(i.h) + 'H' + n(-i.w) + 'Z',
              ) +
              ')">' +
              copy +
              '</g>'
            : copy
      }
      if (Border?.amount && text && !g.background)
        body +=
          '<g clip-path="url(#' +
          clip(shape) +
          ')"><path fill-rule="evenodd" d="' +
          everywhere(2) +
          shapePath(i, -Border.amount) +
          '" ' +
          solid(Border.color) +
          '/></g>'
      if (Filters?.amount)
        body =
          '<g filter="url(#' +
          blur(Filters.amount, local, 3 * Filters.amount + 200) +
          ')">' +
          body +
          '</g>'
    } else {
      const m = media.get(i.id)
      if (m?.svg)
        body = m.svg.replace(
          '<svg ',
          '<svg x="0" y="0" width="' +
            n(i.w) +
            '" height="' +
            n(i.h) +
            '" overflow="hidden" ',
        )
      else if (m?.href)
        body =
          '<image width="' +
          n(i.w) +
          '" height="' +
          n(i.h) +
          '" preserveAspectRatio="xMidYMid meet" href="' +
          m.href +
          '"' +
          imageFilter(p, define, i) +
          '/>'
      else if (m?.hidden)
        body =
          '<rect width="' +
          n(i.w) +
          '" height="' +
          n(i.h) +
          '" rx="' +
          n(Math.min(12, i.w / 4, i.h / 4)) +
          '" fill="#e2e2e9"/>'
    }
    if (!body) continue
    const opacity = g?.opacity ?? p?.alpha ?? 1
    out +=
      '<g transform="' +
      transform +
      '"' +
      (mask ? ' clip-path="url(#' + clip(mask) + ')"' : '') +
      (opacity < 1 ? ' opacity="' + n(opacity) + '"' : '') +
      (p?.blend && p.blend !== 'normal'
        ? ' style="mix-blend-mode:' + p.blend + '"'
        : '') +
      '>' +
      body +
      '</g>'
  }
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" text-rendering="geometricPrecision" width="' +
    Math.max(1, Math.round(area.w * scale)) +
    '" height="' +
    Math.max(1, Math.round(area.h * scale)) +
    '" viewBox="' +
    [area.x, area.y, area.w, area.h].map(n).join(' ') +
    '" preserveAspectRatio="none">' +
    (defs.length ? '<defs>' + defs.join('') + '</defs>' : '') +
    (background
      ? '<rect x="' +
        n(area.x) +
        '" y="' +
        n(area.y) +
        '" width="' +
        n(area.w) +
        '" height="' +
        n(area.h) +
        '" ' +
        solid(background) +
        '/>'
      : '') +
    out +
    '</svg>'
  )
}
// A bitmap icon can be recoloured and outlined, like on the canvas.
function imageFilter(
  p: Placement['presentation'],
  define: (make: (id: string) => string) => string,
  i: Placement,
) {
  if (!p?.tint && !p?.stroke) return ''
  const r = p.stroke || 0
  const id = define(
    (id) =>
      '<filter id="' +
      id +
      '" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" x="' +
      n(-4 * r) +
      '" y="' +
      n(-4 * r) +
      '" width="' +
      n(i.w + 8 * r) +
      '" height="' +
      n(i.h + 8 * r) +
      '">' +
      (p.tint
        ? '<feFlood flood-color="' +
          p.tint +
          '" result="c"/><feComposite in="c" in2="SourceAlpha" operator="in" result="s"/>'
        : '<feOffset in="SourceGraphic" dx="0" dy="0" result="s"/>') +
      (r
        ? '<feMorphology in="SourceAlpha" operator="dilate" radius="' +
          n(r) +
          '" result="d"/><feFlood flood-color="' +
          (p.tint || '#202027') +
          '"/><feComposite in2="d" operator="in" result="o"/><feMerge><feMergeNode in="o"/><feMergeNode in="s"/></feMerge>'
        : '') +
      '</filter>',
  )
  return ' filter="url(#' + id + ')"'
}
