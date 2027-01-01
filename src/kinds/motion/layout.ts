import { escapeXml as esc } from '../../work/xml'
import type { DrawTools } from '../../work/kind'
import { amount, clamp, easing, groupLength, maskLayers, matrix, missingMask, number, views, type Project, type View } from './timeline'
import { effects } from './catalog'
import { plan } from './scenes'
import { gradientOf, ink, shapeParts, type Paint, type Part } from './shapes'
import { textParts } from './text'
import type { EffectItem, Film } from './schema'

export { ink, plan, type Part }
export function parts(v: View, film: Film, tools: DrawTools): Part[] {
  const { l, w, h, frame } = v
  if (l.type === 'chart') {
    const data = l.data!,
      step = w / data.length,
      peak = Math.max(1, ...data)
    return data.map((n, i) => {
      const height = ((h * n) / peak) * easing(clamp((frame - i * film.fps * 0.04) / (film.fps * 0.5)), 'out')
      return { x: i * step, y: h - height, w: step * 0.8, h: height, color: l.color ?? ink, radius: step * 0.06 }
    })
  }
  if (l.type === 'shape') return shapeParts(v)
  return l.runs ? textParts(v, film, tools) : []
}
// The amounts of an effect at a frame, with the normal ones filled in.
export function effectAt(e: EffectItem, frame: number) {
  const known = effects[e.kind]
  const n: Record<string, number> = {}
  for (const [k, range] of Object.entries(known.amounts)) n[k] = amount(e as never, k, frame, range as never)
  const c: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...known.colors, ...Object.fromEntries(Object.entries(known.choices ?? {}).map(([k, v]) => [k, v[0]])) }))
    c[k] = typeof e[k] === 'string' ? (e[k] as string) : v
  return { kind: e.kind, n, c, lut: e.lut }
}
export type EffectNow = ReturnType<typeof effectAt>
export const effectsAt = (v: View) => (v.l.effects ?? []).filter((e) => !e.off && Object.hasOwn(effects, e.kind)).map((e) => effectAt(e, v.frame))
export const cropOf = (v: View) => {
  const get = (k: 'cropLeft' | 'cropRight' | 'cropTop' | 'cropBottom') => number(v.l, k, v.frame),
    x = get('cropLeft') * v.w,
    y = get('cropTop') * v.h
  return { x, y, w: Math.max(0, v.w * (1 - get('cropRight')) - x), h: Math.max(0, v.h * (1 - get('cropBottom')) - y) }
}

const near = (n: number) => +n.toFixed(4)
class Svg {
  defs = ''
  private count = 0
  private id(make: (id: string) => string) {
    const id = 'm' + this.count++
    this.defs += make(id)
    return id
  }
  // An 8-digit color as two attributes, which every reader of SVG knows.
  color(name: 'fill' | 'stroke' | 'stop-color' | 'flood-color', c: string) {
    const o = { fill: 'fill-opacity', stroke: 'stroke-opacity', 'stop-color': 'stop-opacity', 'flood-color': 'flood-opacity' }[name]
    return `${name}="${esc(c.slice(0, 7))}"` + (c.length > 7 ? ` ${o}="${near(parseInt(c.slice(7), 16) / 255)}"` : '')
  }
  paints(p: Paint) {
    if (typeof p === 'string') return [p]
    const { base, line, spots } = gradientOf(p)
    const stops = (list: [number, string][]) => list.map(([at, c]) => `<stop offset="${near(at)}" ${this.color('stop-color', c)}/>`).join('')
    const out = base ? [base] : []
    if (line)
      out.push(
        `url(#${this.id((id) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${near(line.from[0])}" y1="${near(line.from[1])}" x2="${near(line.to[0])}" y2="${near(line.to[1])}">${stops(line.stops)}</linearGradient>`)})`,
      )
    for (const s of spots)
      out.push(
        `url(#${this.id((id) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${near(s.x)}" cy="${near(s.y)}" r="${near(s.r)}">${stops(s.stops)}</radialGradient>`)})`,
      )
    return out
  }
  clip(d: string) {
    return `clip-path="url(#${this.id((id) => `<clipPath id="${id}"><path d="${esc(d)}"/></clipPath>`)})"`
  }
  filter(body: string, big = false) {
    const room = big ? 'x="-100%" y="-100%" width="300%" height="300%"' : 'x="0" y="0" width="100%" height="100%"'
    return `filter="url(#${this.id((id) => `<filter id="${id}" ${room} color-interpolation-filters="sRGB">${body}</filter>`)})"`
  }
  mask(body: string, luma: boolean, invert: boolean, w: number, h: number) {
    const flat = luma ? '' : `<feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/>`
    const seen = flat ? `<g ${this.filter(flat, true)}>${body}</g>` : body
    const swap = invert
      ? `<g ${this.filter('<feComponentTransfer><feFuncR type="linear" slope="-1" intercept="1"/><feFuncG type="linear" slope="-1" intercept="1"/><feFuncB type="linear" slope="-1" intercept="1"/></feComponentTransfer>')}><rect width="${w}" height="${h}" fill="#000000"/>${seen}</g>`
      : seen
    return `mask="url(#${this.id((id) => `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">${swap}</mask>`)})"`
  }
}
function svgPart(s: Svg, p: Part) {
  const { x, y, w, h } = p
  let around = ` opacity="${near(p.alpha ?? 1)}"`
  if (p.m) around += ` transform="matrix(${p.m.map(near).join(' ')})"`
  if (p.blur) around += ' ' + s.filter(`<feGaussianBlur stdDeviation="${near(p.blur / 2)}"/>`, true)
  const draw = (paint: string) => {
    if (p.text)
      return `<text ${paint} x="${near(x)}" y="${near(y)}" font-family="${esc(p.font)}" font-weight="${p.weight}" font-size="${near(p.size!)}" font-style="${p.italic ? 'italic' : 'normal'}" text-decoration="${p.underline ? 'underline' : p.strike ? 'line-through' : 'none'}">${esc(p.text)}</text>`
    if (p.d) return `<path ${paint} d="${esc(p.d)}"/>`
    if (p.ellipse)
      return `<ellipse ${paint} cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" transform="rotate(${p.rotate ?? 0} ${x + w / 2} ${y + h / 2})"/>`
    return `<rect ${paint} x="${near(x)}" y="${near(y)}" width="${near(w)}" height="${near(h)}" rx="${near(p.radius ?? 0)}"/>`
  }
  const stroke = p.stroke
    ? s
        .paints(p.stroke.paint)
        .map((c) =>
          draw(
            `fill="none" ${s.color('stroke', c)} stroke-width="${near(p.stroke!.width * (p.text ? 2 : 1))}" stroke-linejoin="${p.stroke!.round || p.text ? 'round' : 'miter'}" stroke-linecap="${p.stroke!.round ? 'round' : 'butt'}"` +
              (p.stroke!.dash ? ` stroke-dasharray="${p.stroke!.dash.join(' ')}" stroke-dashoffset="${near(p.stroke!.shift ?? 0)}"` : ''),
          ),
        )
        .join('')
    : ''
  const fill =
    p.color === 'none'
      ? ''
      : s
          .paints(p.color)
          .map((c) => draw(s.color('fill', c)))
          .join('')
  const body = `<g${around}>${p.text ? stroke + fill : fill + stroke}</g>`
  return p.clip ? `<g ${s.clip(`M${p.clip[0]} ${p.clip[1]}h${p.clip[2]}v${p.clip[3]}h${-p.clip[2]}Z`)}>${body}</g>` : body
}
const luma = [0.2126, 0.7152, 0.0722]
const rows = (r: number[][]) => `<feColorMatrix values="${r.map((l) => l.map(near).join(' ')).join(' ')} 0 0 0 1 0"/>`
const toward = (gray: number[], t: number) => [0, 1, 2].map((i) => [...gray.map((g, k) => g * t + (i === k ? 1 - t : 0)), 0, 0])
const channel = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
// What SVG can show of an effect. The rest only runs in the editor and in exports.
function svgEffect({ kind, n, c }: EffectNow): string {
  const a = n.amount
  const line = (slope: number, intercept: number) => rows([0, 1, 2].map((i) => [0, 1, 2].map((k) => (i === k ? slope : 0)).concat(0, intercept)))
  if (kind === 'blur') return `<feGaussianBlur stdDeviation="${near(a / 2)}"/>`
  if (kind === 'brightness') return line(a, 0)
  if (kind === 'exposure') return line(2 ** a, 0)
  if (kind === 'contrast') return line(a, 0.5 - a / 2)
  if (kind === 'invert') return line(1 - 2 * a, a)
  if (kind === 'saturation') return rows(toward(luma, 1 - a))
  if (kind === 'grayscale') return rows(toward(luma, a))
  if (kind === 'hue') return `<feColorMatrix type="hueRotate" values="${near(a)}"/>`
  if (kind === 'temperature')
    return rows([
      [1 + 0.25 * a, 0, 0, 0, 0],
      [0, 1 + 0.05 * a, 0, 0, 0],
      [0, 0, 1 - 0.25 * a, 0, 0],
    ])
  if (kind === 'tint') return rows(channel(c.color).map((v, i) => [0, 1, 2].map((k) => (i === k ? 1 - a : 0)).concat(0, v * a)))
  if (kind === 'duotone') {
    const dark = channel(c.dark),
      light = channel(c.light)
    return rows([0, 1, 2].map((i) => [...luma.map((g, k) => g * (light[i] - dark[i]) * a + (i === k ? 1 - a : 0)), 0, dark[i] * a]))
  }
  if (kind === 'outline' && a)
    return `<feMorphology in="SourceAlpha" operator="dilate" radius="${near(a)}" result="o"/><feFlood flood-color="${esc(c.color.slice(0, 7))}"/><feComposite in2="o" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>`
  if (kind === 'glow')
    return `<feGaussianBlur stdDeviation="${near(a / 2)}" result="g"/><feMerge>${'<feMergeNode in="g"/>'.repeat(Math.max(1, Math.round(n.strength)))}<feMergeNode in="SourceGraphic"/></feMerge>`
  return ''
}
export function drawFrame(p: Project, f: number, tools: DrawTools) {
  const { film } = p,
    { w, h } = film,
    s = new Svg()
  function layers(list: View[], depth: number, room: { w: number; h: number }): string {
    const masks = maskLayers(p, list)
    let out = ''
    for (const v of list) {
      if (masks.has(v.l.id)) continue
      if (v.l.type === 'adjust') {
        const all = effectsAt(v).map(svgEffect).filter(Boolean)
        // An adjustment that covers everything goes around what is below it.
        for (const fx of all) if (v.opacity > 0) out = `<g ${s.filter(fx)}>${out}</g>`
        continue
      }
      out += layer(v, depth, list, room)
    }
    return out
  }
  function layer(v: View, depth: number, list: View[], room: { w: number; h: number }): string {
    const { l } = v,
      m = matrix(l, film, v.frame, v),
      get = (k: Parameters<typeof number>[1]) => number(l, k, v.frame)
    let body = ''
    const picture = l.picture ?? l.still,
      url = picture && tools.picture(picture)
    if (l.type === 'group') {
      if (depth < 8) body = layers(views(p.inside(l.id) as never, v.frame, groupLength(v), film), depth + 1, room)
    } else if (l.type === 'nest') {
      const scene = p.scenes.find((c) => c.id === l.scene)
      if (scene && depth < 6) {
        const [sx, sy] = fitted(l.fit ?? 'contain', film.w, film.h, v.w, v.h)
        const inside = layers(views(p.inside(scene.id) as never, v.frame, scene.length, film), depth + 2, film)
        body =
          (l.clear ? '' : `<rect width="${v.w}" height="${v.h}" ${s.color('fill', scene.background ?? film.background)}/>`) +
          `<g ${s.clip(`M0 0H${v.w}V${v.h}H0Z`)}><g transform="translate(${near((v.w - film.w * sx) / 2)} ${near((v.h - film.h * sy) / 2)}) scale(${near(sx)} ${near(sy)})">${inside}</g></g>`
      }
    } else if (url) {
      const ratio = { fill: 'none', contain: 'xMidYMid meet', cover: 'xMidYMid slice', none: 'xMidYMid meet' }[l.fit ?? 'fill']
      body = `<image href="${esc(url)}" width="${v.w}" height="${v.h}" preserveAspectRatio="${ratio}"/>`
    } else if (['code', 'picture', 'living', 'video'].includes(l.type)) body = svgPart(s, { x: 0, y: 0, w: v.w, h: v.h, color: '#99999955' })
    else
      body = parts(v, film, tools)
        .map((q) => svgPart(s, q))
        .join('')
    const crop = cropOf(v),
      radius = l.type === 'shape' || l.runs ? 0 : Math.min(get('radius'), crop.w / 2, crop.h / 2)
    if (radius || crop.w < v.w || crop.h < v.h) body = `<g ${s.clip(rounded(crop.x, crop.y, crop.w, crop.h, radius))}>${body}</g>`
    const border = get('borderWidth')
    if (border)
      body += `<path d="${rounded(crop.x + border / 2, crop.y + border / 2, crop.w - border, crop.h - border, Math.max(0, radius - border / 2))}" fill="none" ${s.color('stroke', l.borderColor ?? ink)} stroke-width="${near(border)}"/>`
    for (const fx of effectsAt(v).map(svgEffect)) if (fx) body = `<g ${s.filter(fx, true)}>${body}</g>`
    // SVG has no depth, so a tilt only makes the layer narrower.
    const flat = m[8] === 1 && !m[6] && !m[7]
    const place = flat ? [m[0], m[3], m[1], m[4], m[2], m[5]] : flatten(m, v)
    let around = `opacity="${near(v.opacity)}"`
    if (l.blend && l.blend !== 'normal') around += ` style="mix-blend-mode:${l.blend === 'add' ? 'screen' : l.blend}"`
    let out = `<g transform="matrix(${place.map(near).join(' ')})">${body}</g>`
    const blur = get('shadowBlur'),
      sx = get('shadowX'),
      sy = get('shadowY')
    if (blur || sx || sy) {
      const c = l.shadowColor ?? '#00000066'
      out = `<g ${s.filter(`<feOffset in="SourceAlpha" dx="${near(sx)}" dy="${near(sy)}"/><feGaussianBlur stdDeviation="${near(blur / 2)}" result="b"/><feFlood ${s.color('flood-color', c)}/><feComposite in2="b" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge>`, true)}>${out}</g>`
    }
    const mask = l.mask && list.find((o) => o.l.id === l.mask!.layer && o !== v)
    if (!mask && missingMask(p, l)) return ''
    if (mask && depth < 8)
      out = `<g ${s.mask(layer({ ...mask, l: { ...mask.l, mask: undefined, blend: undefined } }, depth + 1, [], room), l.mask!.by === 'luma', !!l.mask!.invert, w, h)}>${out}</g>`
    return `<g ${around}>${out}</g>`
  }
  const now = plan(p, f)
  let body = ''
  for (const m of now.moves) {
    const shown = now.scenes[m.scene]
    if (!shown) continue
    const inside = `<g opacity="${near(m.alpha)}" transform="translate(${near(m.x + (w * (1 - m.scale)) / 2)} ${near(m.y + (h * (1 - m.scale)) / 2)}) scale(${near(m.scale)})"><rect width="${w}" height="${h}" ${s.color('fill', shown.background)}/>${layers(shown.views, 0, film)}</g>`
    body += m.clip ? `<g ${s.clip(m.clip)}>${inside}</g>` : inside
  }
  return { svg: `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">` + (s.defs && `<defs>${s.defs}</defs>`) + body + '</svg>', w, h }
}
// The nearest flat placement of a tilted layer, taken from three of its corners.
export function flatten(m: number[], v: { w: number; h: number }) {
  const at = (x: number, y: number) => {
    const q = Math.max(0.05, m[6] * x + m[7] * y + m[8])
    return [(m[0] * x + m[1] * y + m[2]) / q, (m[3] * x + m[4] * y + m[5]) / q]
  }
  const c = at(v.w / 2, v.h / 2),
    r = at(v.w, v.h / 2),
    b = at(v.w / 2, v.h),
    l = at(0, v.h / 2),
    t = at(v.w / 2, 0)
  const a = [(r[0] - l[0]) / v.w, (r[1] - l[1]) / v.w, (b[0] - t[0]) / v.h, (b[1] - t[1]) / v.h]
  return [...a, c[0] - (a[0] * v.w) / 2 - (a[2] * v.h) / 2, c[1] - (a[1] * v.w) / 2 - (a[3] * v.h) / 2]
}
export function rounded(x: number, y: number, w: number, h: number, r: number) {
  if (w <= 0 || h <= 0) return 'M0 0Z'
  if (!r) return `M${near(x)} ${near(y)}h${near(w)}v${near(h)}h${near(-w)}Z`
  const a = `a${near(r)} ${near(r)} 0 0 1 `
  return `M${near(x + r)} ${near(y)}h${near(w - 2 * r)}${a}${near(r)} ${near(r)}v${near(h - 2 * r)}${a}${near(-r)} ${near(r)}h${near(2 * r - w)}${a}${near(-r)} ${near(-r)}v${near(2 * r - h)}${a}${near(r)} ${near(-r)}Z`
}
// How much a picture of one size grows in a box of another.
export function fitted(fit: string, w: number, h: number, W: number, H: number): [number, number] {
  if (fit === 'fill') return [W / w, H / h]
  if (fit === 'none') return [1, 1]
  const k = fit === 'cover' ? Math.max(W / w, H / h) : Math.min(W / w, H / h)
  return [k, k]
}
