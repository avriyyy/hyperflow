import { properties, transitions, ways, type Property } from './catalog'
import { active, clamp, easing, number, visible, type Project, type View } from './timeline'
import type { Layer, Scene } from './schema'
import { ink, mixColor, outline } from './shapes'

export type Way = (typeof ways)[number]
// Where one scene stands during a transition, and the part of it that shows.
export type Move = { scene: number; x: number; y: number; scale: number; alpha: number; clip?: string }
const steps: Record<Way, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }

function half(angle: number, t: number, w: number, h: number) {
  const a = (angle * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a),
    ends = [0, w * cos, h * sin, w * cos + h * sin],
    low = Math.min(...ends),
    edge = low + (Math.max(...ends) - low) * t,
    far = 2 * (w + h)
  const at = (n: number, side: number) => (n * cos - side * sin).toFixed(3) + ' ' + (n * sin + side * cos).toFixed(3)
  return `M${at(edge, -far)}L${at(edge, far)}L${at(low - far, far)}L${at(low - far, -far)}Z`
}
export function moves(kind: string, t: number, w: number, h: number, way: Way = 'left', angle = 0): Move[] {
  const at = (scene: number, more: Partial<Move> = {}): Move => ({ scene, x: 0, y: 0, scale: 1, alpha: 1, ...more })
  const [dx, dy] = steps[way],
    out = { x: dx * t * w, y: dy * t * h },
    into = { x: dx * (t - 1) * w, y: dy * (t - 1) * h }
  if (kind === 'push') return [at(0, out), at(1, into)]
  if (kind === 'cover') return [at(0), at(1, into)]
  if (kind === 'slide') return [at(1), at(0, out)]
  if (kind === 'wipe') return [at(0), at(1, { clip: half(angle, t, w, h) })]
  if (kind === 'iris') {
    const r = (Math.hypot(w, h) / 2) * t
    return [at(0), at(1, { clip: `M${w / 2 - r} ${h / 2}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0Z` })]
  }
  if (kind === 'clock') {
    const r = Math.hypot(w, h),
      a = t * 2 * Math.PI
    const clip =
      t >= 1
        ? `M0 0H${w}V${h}H0Z`
        : `M${w / 2} ${h / 2}V${h / 2 - r}A${r} ${r} 0 ${t > 0.5 ? 1 : 0} 1 ${w / 2 + r * Math.sin(a)} ${h / 2 - r * Math.cos(a)}Z`
    return [at(0), at(1, { clip })]
  }
  if (kind === 'blinds') {
    const flat = dy !== 0,
      full = flat ? h : w,
      strip = full / 10
    const clip = Array.from({ length: 10 }, (_, i) => {
      const long = strip * t + (t > 0 ? 0.5 : 0),
        from = dx + dy > 0 ? i * strip : (i + 1) * strip - long
      return flat ? `M0 ${from}H${w}v${long}H0Z` : `M${from} 0h${long}V${h}H${from}Z`
    }).join('')
    return [at(0), at(1, { clip })]
  }
  if (kind === 'zoom') return [at(0, { scale: 1 + 0.8 * t }), at(1, { scale: 1.3 - 0.3 * t, alpha: t })]
  return [at(0), at(1, { alpha: t })]
}
const content = (l: Layer) =>
  JSON.stringify([
    l.type,
    l.runs,
    l.picture,
    l.tsx,
    l.values,
    l.media,
    l.data,
    l.scene,
    l.shape,
    l.d,
    l.gradient,
    l.effects,
    l.fill,
    l.type === 'group' ? l.id : 0,
  ])
const colors = ['color', 'strokeColor', 'borderColor', 'shadowColor', 'background', 'highlight'] as const
// A layer on its way from one scene to the next. Two different contents fade into each other.
function between(a: View, b: View, t: number): View[] {
  const set: Record<string, unknown> = {},
    keyed = (l: Layer, k: Property) => l[k] !== undefined || !!l.keys?.[k]?.length
  const rect = { ...b }
  for (const k of ['x', 'y', 'w', 'h', 'rotate', 'opacity'] as const) set[k] = rect[k] = a[k] + (b[k] - a[k]) * t
  // The route is already in x and y.
  for (const k of properties)
    if (!(k in set) && (keyed(a.l, k) || keyed(b.l, k))) {
      const from = number(a.l, k, a.frame)
      set[k] = from + (number(b.l, k, b.frame) - from) * t
    }
  for (const k of colors) {
    // Text and shapes without a color are dark, so they have one to start from.
    const [from, to] = [a.l[k] ?? (k === 'color' && b.l[k] ? ink : undefined), b.l[k] ?? (k === 'color' && a.l[k] ? ink : undefined)]
    if (from && to) set[k] = mixColor(from, to, t)
  }
  const still = { keys: undefined, repeat: undefined, route: undefined, turn: undefined, enter: undefined, leave: undefined }
  const blend = (v: View, alpha: number, more: object = {}): View => ({
    ...v,
    ...rect,
    frame: v.frame,
    remaining: v.remaining,
    opacity: rect.opacity * alpha,
    l: { ...v.l, ...set, ...still, ...more } as Layer,
  })
  if (a.l.type === 'shape' && b.l.type === 'shape' && a.l.shape !== 'orbit' && b.l.shape !== 'orbit' && content(a.l) !== content(b.l)) {
    const edge = (v: View) => outline(v.l, rect.w, rect.h, (k) => number(v.l, k, v.frame))
    const [from, to] = [edge(a), edge(b)]
    if (from && to) return [blend(b, 1, { shape: 'path', d: from, view: undefined, morphTo: to, morph: t })]
  }
  return content(a.l) === content(b.l) ? [blend(b, 1)] : [blend(a, 1 - t), blend(b, t)]
}
function morph(a: View[], b: View[], t: number) {
  const taken = new Set<View>()
  const pairs = b.map((v) => {
    const from = v.l.name ? a.find((o) => o.l.name === v.l.name && !taken.has(o) && o.l.type !== 'adjust') : undefined
    if (from) taken.add(from)
    return from ? between(from, v, t) : [{ ...v, opacity: v.opacity * t }]
  })
  return [...a.filter((v) => !taken.has(v)).map((v) => ({ ...v, opacity: v.opacity * (1 - t) })), ...pairs.flat()]
}
export type Shown = { background: string; views: View[]; scene: Scene; frame: number }
// Everything a frame of the film is made of.
export function plan(p: Project, f: number) {
  const clips = active(p, f).slice(-2),
    first = clips[0]?.scene.transition
  const kind = clips.length > 1 && first && Object.hasOwn(transitions, first.kind) ? first.kind : 'cut'
  const raw = clips.length > 1 ? clamp((f - clips[1].start + 1) / clips[0].overlap) : 0,
    t = easing(raw, first?.ease ?? 'smooth')
  let scenes: Shown[] = clips.map((c) => ({
    background: c.scene.background ?? p.film.background,
    views: visible(c, f, p.film),
    scene: c.scene,
    frame: f - c.start,
  }))
  const { w, h } = p.film
  if (clips.length > 1 && kind === 'cut') scenes = scenes.slice(1)
  if (kind === 'morph') {
    const [a, b] = scenes
    scenes = [{ ...b, background: mixColor(a.background, b.background, t), views: morph(a.views, b.views, clamp(t, 1.5, -0.5)) }]
  }
  const spec = transitions[kind],
    way = first?.way ?? spec.way
  return {
    scenes,
    kind,
    t,
    raw,
    way,
    angle: first?.angle ?? spec.angle,
    softness: first?.softness ?? spec.softness,
    color: first?.color ?? spec.color,
    gl: !!spec.gl && scenes.length > 1,
    moves: scenes.length > 1 ? moves(kind, t, w, h, way, first?.angle ?? spec.angle) : [{ scene: 0, x: 0, y: 0, scale: 1, alpha: 1 } as Move],
  }
}
export type Plan = ReturnType<typeof plan>
