import { childrenOf, type Item, type Items } from '../../work/model'
import { amounts, type Range } from './catalog'
import { paths } from './paths'
import type { Film, Scene, Layer, Ease, Point, Property } from './schema'

export const clamp = (v: number, max = 1, min = 0) => Math.max(min, Math.min(max, v))
export function easing(x: number, e: Ease = 'linear') {
  if (e === 'in') return x * x * x
  if (e === 'out') return 1 - (1 - x) ** 3
  if (e === 'smooth') return x * x * (3 - 2 * x)
  if (e === 'spring') return x === 1 ? 1 : 1 - Math.exp(-7 * x) * Math.cos(11 * x)
  if (e === 'hold') return x < 1 ? 0 : 1
  if (e === 'back') return 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2
  if (e === 'elastic') return x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1
  if (e === 'bounce') {
    for (const [from, middle, base] of [
      [2.5 / 2.75, 2.625 / 2.75, 0.984375],
      [2 / 2.75, 2.25 / 2.75, 0.9375],
      [1 / 2.75, 1.5 / 2.75, 0.75],
    ])
      if (x >= from) return 7.5625 * (x - middle) ** 2 + base
    return 7.5625 * x * x
  }
  if (!Array.isArray(e)) return x
  const cubic = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t * t + t ** 3
  let l = 0,
    h = 1
  for (let i = 0; i < 16; i++) {
    const t = (l + h) / 2
    if (cubic(e[0], e[2], t) < x) l = t
    else h = t
  }
  return cubic(e[1], e[3], (l + h) / 2)
}
export const settings = (i?: Item) => ({ id: 'film', at: 'Zz', type: 'film', w: 1920, h: 1080, fps: 30, background: '#f6f0df', ...i }) as Film
// `only` opens one scene as if it were the whole film.
export function arrange(top: Item[], inside: (id: string) => Item[], only = '') {
  const film = settings(top.find((i) => i.type === 'film'))
  const all = top.filter((i) => i.type === 'scene').map((i) => ({ ...i, length: Number(i.length ?? 4 * film.fps) }) as Scene)
  const scenes = all.filter((i) => (only ? i.id === only : !i.hidden))
  let total = 0
  const cuts = scenes.map((scene, index) => {
    const start = total
    const overlap =
      scene.transition && scene.transition.kind !== 'cut'
        ? Math.min(scene.transition.length, Math.floor(Math.min(scene.length, scenes[index + 1]?.length ?? 0) / 2))
        : 0
    total += scene.length - overlap
    return { scene, start, end: start + scene.length, overlap, layers: inside(scene.id) as Layer[] }
  })
  return {
    film,
    cuts,
    total,
    scenes: all,
    audio: (only ? [] : top.filter((i) => i.type === 'audio')) as Layer[],
    markers: (only ? [] : top.filter((i) => i.type === 'marker')) as Layer[],
    inside,
  }
}
export function project(items: Items, only = '') {
  const tree = childrenOf(items.values())
  return arrange(tree.get('') ?? [], (id) => tree.get(id) ?? [], only)
}
export type Project = ReturnType<typeof project>
export type Cut = Project['cuts'][number]
export const span = (l: Layer, length: number) => l.length ?? Math.max(1, length - (l.start ?? 0))
export const active = (p: Project, f: number) => p.cuts.filter((c) => f >= c.start && f < c.end)
type Keyed = { keys?: Record<string, Point[] | undefined>; repeat?: Record<string, string | undefined> }
// The value of a track of keys at a frame.
export function keyed(points: Point[], frame: number, repeat?: string) {
  if (repeat && points.length > 1) {
    const first = Math.min(...points.map((pt) => pt.frame)),
      length = Math.max(...points.map((pt) => pt.frame)) - first
    if (length > 0 && frame > first) {
      const at = (frame - first) % (repeat === 'pingpong' ? 2 * length : length)
      frame = first + (at > length ? 2 * length - at : at)
    }
  }
  let a, b
  for (const pt of points) {
    if (pt.frame <= frame && (!a || pt.frame > a.frame)) a = pt
    if (pt.frame > frame && (!b || pt.frame < b.frame)) b = pt
  }
  return !a ? b!.value : !b ? a.value : a.value + (b.value - a.value) * easing((frame - a.frame) / (b.frame - a.frame), a.ease)
}
export function amount(from: Keyed & Record<string, unknown>, name: string, frame: number, [normal, low, high]: Range) {
  const points = from.keys?.[name],
    own = from[name]
  const value = points?.length ? keyed(points, frame, from.repeat?.[name]) : typeof own === 'number' ? own : normal
  return clamp(value, high, low)
}
export const number = (l: Layer, name: Property, frame: number) => amount(l as never, name, frame, amounts[name].range)
export function box(l: Layer, film: { w: number; h: number }, frame: number) {
  const get = (name: Property) => number(l, name, frame)
  const rect = {
    x: get('x'),
    y: get('y'),
    w: l.keys?.w?.length || l.w !== undefined ? get('w') : film.w,
    h: l.keys?.h?.length || l.h !== undefined ? get('h') : film.h,
    rotate: get('rotate'),
    opacity: get('opacity'),
  }
  if (l.route) {
    const spot = paths.pointAt(l.route, get('travel'))
    rect.x += spot.x - rect.w * get('anchorX')
    rect.y += spot.y - rect.h * get('anchorY')
    if (l.turn) rect.rotate += spot.angle
  }
  return rect
}
export type Box = ReturnType<typeof box>
export type Matrix = [number, number, number, number, number, number, number, number, number]
// From the box of a layer to the scene, by rows. The last row is 0 0 1 without a tilt.
export function matrix(l: Layer, film: { w: number; h: number }, frame: number, rect = box(l, film, frame)): Matrix {
  const get = (name: Property) => number(l, name, frame),
    turn = Math.PI / 180
  const ax = rect.w * get('anchorX'),
    ay = rect.h * get('anchorY'),
    scale = get('scale'),
    sx = scale * (l.flipX ? -1 : 1),
    sy = scale * (l.flipY ? -1 : 1)
  const cos = Math.cos(rect.rotate * turn),
    sin = Math.sin(rect.rotate * turn),
    kx = Math.tan(get('skewX') * turn),
    ky = Math.tan(get('skewY') * turn)
  const a = (cos - sin * ky) * sx,
    c = (cos * kx - sin) * sy,
    b = (sin + cos * ky) * sx,
    d = (sin * kx + cos) * sy
  const tx = get('tiltX') * turn,
    ty = get('tiltY') * turn,
    x = rect.x + ax,
    y = rect.y + ay
  const e = -a * ax - c * ay,
    f = -b * ax - d * ay
  if (!tx && !ty) return [a, c, e + x, b, d, f + y, 0, 0, 1]
  const depth = get('perspective')
  const X = [Math.cos(ty), 0],
    Y = [Math.sin(ty) * Math.sin(tx), Math.cos(tx)],
    Z = [-Math.sin(ty) * Math.cos(tx), Math.sin(tx)]
  const row = (r: number[]) => [r[0] * a + r[1] * b, r[0] * c + r[1] * d, r[0] * e + r[1] * f]
  const p = row(X),
    q = row(Y),
    w = row(Z).map((n) => -n / depth)
  w[2] += 1
  return [...p.map((n, i) => n + x * w[i]), ...q.map((n, i) => n + y * w[i]), ...w] as Matrix
}
export function position(l: Layer, frame: number, values: Partial<Record<Property, number>>) {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(values) as Property[]) {
    const [, min, max] = amounts[k].range,
      value = clamp(values[k]!, max, min),
      pts = l.keys?.[k]
    if (pts?.length)
      out['keys/' + k] = [...pts.filter((pt) => pt.frame !== frame), { ...pts.find((pt) => pt.frame === frame), frame, value }].sort(
        (a, b) => a.frame - b.frame,
      )
    else out[k] = value
  }
  return out
}
// Two placements, by rows: first b, then a.
export const multiply = (a: number[], b: number[]) => a.map((_, i) => [0, 1, 2].reduce((n, k) => n + a[i - (i % 3) + k] * b[k * 3 + (i % 3)], 0))
// What shows at a frame of a scene or a group that is `length` frames long.
export function views(list: Layer[], t: number, length: number, film: { w: number; h: number }) {
  return list.flatMap((l) => {
    const at = t - (l.start ?? 0),
      own = span(l, length)
    if (at < 0 || at >= own) return []
    const frame = at + (l.offset ?? 0)
    return [{ l, frame, remaining: own - 1 - at, ...box(l, film, frame) }]
  })
}
export type View = ReturnType<typeof views>[number]
// A mask stays off the stage even before its target starts. A morph can include two scenes.
export function maskLayers(p: Project, list: View[]) {
  const parents = new Set(list.map(({ l }) => l.in ?? ''))
  return new Set([...parents].flatMap((parent) =>
    (p.inside(parent) as Layer[]).flatMap((l) => l.mask && l.mask.layer !== l.id ? [l.mask.layer] : []),
  ))
}
export function missingMask(p: Project, l: Layer) {
  const id = l.mask?.layer
  return !!id && id !== l.id && !l.mask?.invert && p.inside(l.in ?? '').some((i) => i.id === id)
}
export const visible = (c: Cut, f: number, film: Film) => views(c.layers, f - c.start, c.scene.length, film)
// How long a group plays, for the layers in it.
export const groupLength = (v: View) => v.frame + v.remaining + 1
export const nameOf = (l: Layer) =>
  l.name ||
  l.runs
    ?.map((r) => r.text)
    .join('')
    .trim()
    .slice(0, 60) ||
  l.type[0].toUpperCase() + l.type.slice(1)
export const inputsOf = (l: Layer) => Object.fromEntries(Object.entries(l.inputs ?? {}).map(([k, v]) => [k, l.values?.[k] ?? v.default]))
export const clock = (frame: number, fps: number) =>
  [Math.floor(frame / fps / 60), Math.floor(frame / fps) % 60, frame % fps].map((n) => String(n).padStart(2, '0')).join(':')
