import { z } from 'zod'
import { run, source } from '../../work/kind'
import type { Item } from '../../work/model'
import { amounts, blends, eases, effects, emphases, loops, looks, properties, shapes, transitions, unknown, ways, type Property } from './catalog'
import { paths } from './paths'

export { properties, type Property }

export const hex = z.string().regex(/^#[\da-f]{6}([\da-f]{2})?$/i)
const ref = z.string().regex(/^[\w-]{1,128}$/),
  name = z.string().max(200)
const frame = z.int().min(0).max(10_000_000),
  duration = frame.min(1)
const n = z.number().min(-100000).max(100000),
  dim = n.min(1),
  pixels = z.int().min(16).max(4096)
const unit = z.number().min(0).max(1)
// A name from a list. A wrong one is answered with the nearest right one.
const oneOf = <T extends string>(what: string, names: readonly T[]) =>
  z
    .string()
    .max(60)
    .refine((s): s is T => names.includes(s as T), { error: (i) => unknown(what, i.input, names) })
export const ease = z.union([z.enum(eases), z.tuple([unit, n, unit, n])], {
  error: 'Use ' + eases.join(', ') + ' or [x1,y1,x2,y2] with x from 0 to 1.',
})
export type Ease = z.infer<typeof ease>
const point = z.strictObject({ frame, value: n, ease: ease.optional() })
export type Point = z.infer<typeof point>
const points = z.array(point).max(1000)
export const repeats = ['loop', 'pingpong'] as const
const repeat = z.enum(repeats)
export const svgPath = z
  .string()
  .min(1)
  .max(20000)
  .refine(
    (d) => {
      try {
        return paths.parse(d).length > 0
      } catch {
        return false
      }
    },
    { error: 'This is not an SVG path. Start with M and use M L H V C S Q T A Z.' },
  )
const numbers = Object.fromEntries(
  Object.entries(amounts)
    .filter(([k]) => k !== 'w' && k !== 'h')
    .map(([k, { range }]) => [k, z.number().min(range[1]).max(range[2]).optional()]),
) as Record<Exclude<Property, 'w' | 'h'>, z.ZodOptional<z.ZodNumber>>
const gradient = z.strictObject({
  kind: z.enum(['linear', 'radial', 'mesh']),
  colors: z
    .array(z.strictObject({ color: hex, at: unit.optional(), x: n.optional(), y: n.optional() }))
    .min(2)
    .max(12),
})
export type Gradient = z.infer<typeof gradient>
// The fields depend on the kind, so the catalogue checks them and not a type for each.
export const effect = z
  .looseObject({
    kind: oneOf('effect', Object.keys(effects)),
    off: z.boolean().optional(),
    keys: z.record(name, points).optional(),
    repeat: z.record(name, repeat).optional(),
    lut: ref.optional(),
  })
  .superRefine((e, ctx) => {
    const known = Object.hasOwn(effects, e.kind) && effects[e.kind]
    if (!known) return
    const names = [...Object.keys(known.amounts), ...Object.keys(known.colors ?? {}), ...Object.keys(known.choices ?? {})]
    const wrong = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: path.split('/'), message })
    const field = (path: string, k: string) =>
      wrong(path, names.length ? unknown('amount of ' + e.kind, k, names) : e.kind + ' has no “' + k.slice(0, 60) + '”.')
    for (const [k, v] of Object.entries(e)) {
      if (['kind', 'off', 'keys', 'repeat'].includes(k) || (k === 'lut' && e.kind === 'lut')) continue
      if (!names.includes(k)) field(k, k)
      else if (Object.hasOwn(known.amounts, k)) {
        const [, low, high] = known.amounts[k]
        if (typeof v !== 'number' || !(v >= low && v <= high)) wrong(k, 'Use a number from ' + low + ' to ' + high + '.')
      } else if (known.colors && Object.hasOwn(known.colors, k)) {
        if (!hex.safeParse(v).success) wrong(k, 'Use a color such as #ee542e.')
      } else if (!known.choices![k].includes(String(v))) wrong(k, 'Use ' + known.choices![k].join(', ') + '.')
    }
    for (const set of ['keys', 'repeat'] as const)
      for (const k of Object.keys(e[set] ?? {})) if (!Object.hasOwn(known.amounts, k)) field(set + '/' + k, k)
  })
export type EffectItem = z.infer<typeof effect>
const track = { name: name.optional(), start: frame.optional(), length: duration.optional() }
const layer = {
  ...track,
  ...numbers,
  w: dim.optional(),
  h: dim.optional(),
  keys: z.partialRecord(z.enum(properties), points).optional(),
  repeat: z.partialRecord(z.enum(properties), repeat).optional(),
  offset: frame.optional(),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
  effects: z.array(effect).max(24).optional(),
  blend: oneOf('blend mode', blends).optional(),
  // Another layer in the same place. It only gives its shape and does not show itself.
  mask: z.strictObject({ layer: ref, by: z.enum(['alpha', 'luma']).optional(), invert: z.boolean().optional() }).optional(),
  borderColor: hex.optional(),
  shadowColor: hex.optional(),
  // The way the middle of the layer takes, in pixels of the scene.
  route: svgPath.optional(),
  turn: z.boolean().optional(),
}
const fit = { fit: z.enum(['fill', 'contain', 'cover', 'none']).optional() }
const paint = { gradient: gradient.optional(), strokeColor: hex.optional() }
const anim = oneOf('text look', Object.keys(looks) as (keyof typeof looks)[])
const text = {
  ...layer,
  ...paint,
  runs: z.array(run.extend({ color: hex.optional(), mark: hex.optional() })).max(2000),
  font: z.string().max(80).optional(),
  bold: z.boolean().optional(),
  color: hex.optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  valign: z.enum(['top', 'middle', 'bottom']).optional(),
  enter: anim.optional(),
  leave: anim.optional(),
  loop: oneOf('loop look', Object.keys(loops) as (keyof typeof loops)[]).optional(),
  loopSpeed: z.number().min(0).max(20).optional(),
  enterLength: frame.optional(),
  leaveLength: frame.optional(),
  by: z.enum(['letter', 'word', 'line']).optional(),
  stagger: frame.optional(),
  emphasis: oneOf('emphasis', Object.keys(emphases) as (keyof typeof emphases)[]).optional(),
  emphasisWord: z.int().min(1).max(10000).optional(),
  staggerOrder: z.enum(['start', 'center', 'end', 'random']).optional(),
  seed: frame.optional(),
  background: hex.optional(),
  highlight: hex.optional(),
  fitText: z.boolean().optional(),
  textPath: svgPath.optional(),
  maxWords: z.int().min(1).max(40).optional(),
  karaoke: z.boolean().optional(),
}
const key = z
  .string()
  .regex(/^[A-Za-z][\w-]{0,39}$/)
  .refine((k) => !['constructor', 'prototype'].includes(k))
const value = z.union([n, z.string().max(10000)])
export const input = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('number'), default: n, min: n.optional(), max: n.optional(), step: dim.min(0.0001).optional() }),
  z.strictObject({ type: z.literal('text'), default: z.string().max(10000) }),
  z.strictObject({ type: z.literal('color'), default: hex }),
  z.strictObject({ type: z.literal('picture'), default: z.union([ref, z.literal('')]) }),
  z.strictObject({ type: z.literal('choice'), default: name, options: z.array(name).min(1).max(100) }),
])
export const transition = z.strictObject({
  kind: oneOf('transition', Object.keys(transitions)),
  length: frame,
  way: z.enum(ways).optional(),
  angle: n.optional(),
  softness: unit.optional(),
  color: hex.optional(),
  ease: ease.optional(),
})
export const lutSize = 33
const lutBytes = z
  .string()
  .max(200000)
  .regex(/^[A-Za-z0-9+/]+$/)
const media = { media: ref, trim: frame.optional() }
export const schema = {
  film: z.strictObject({ w: pixels.optional(), h: pixels.optional(), fps: z.int().min(1).max(60).optional(), background: hex.optional() }),
  scene: z.strictObject({
    name,
    length: duration.optional(),
    transition: transition.optional(),
    background: hex.optional(),
    source: source.optional(),
    // Plays only where another scene shows it.
    hidden: z.boolean().optional(),
  }),
  marker: z.strictObject({ name, start: frame }),
  shape: z.strictObject({
    ...layer,
    ...paint,
    shape: oneOf('shape', shapes).optional(),
    color: hex.optional(),
    // false leaves only the stroke.
    fill: z.boolean().optional(),
    d: svgPath.optional(),
    // The size the path is drawn in. It is then stretched to w and h.
    view: z.tuple([dim, dim]).optional(),
    round: z.boolean().optional(),
    // A shape by name or an SVG path.
    morphTo: z
      .union(
        [
          oneOf(
            'shape',
            shapes.filter((s) => s !== 'orbit'),
          ),
          svgPath,
        ],
        { error: 'Use the name of a shape or an SVG path.' },
      )
      .optional(),
  }),
  group: z.strictObject(layer),
  adjust: z.strictObject(layer),
  nest: z.strictObject({ ...layer, ...fit, scene: ref, clear: z.boolean().optional() }),
  lut: z
    .strictObject({ name, size: z.int().min(2).max(lutSize), bytes: lutBytes })
    .refine((l) => l.bytes.length === Math.ceil((l.size ** 3 * 3) / 3) * 4, { error: 'bytes needs size³ × 3 bytes as base64.', path: ['bytes'] }),
  text: z.strictObject(text),
  caption: z.strictObject(text),
  chart: z.strictObject({ ...layer, data: z.array(n.nonnegative()).min(1).max(256), color: hex.optional() }),
  picture: z.strictObject({ ...layer, ...fit, picture: ref }),
  living: z.strictObject({ ...layer, ...fit, picture: ref, source }),
  code: z.strictObject({
    ...layer,
    tsx: z.string().max(60000),
    inputs: z.record(key, input).optional(),
    values: z.record(key, value).optional(),
    still: ref.optional(),
  }),
  video: z.strictObject({ ...layer, ...fit, ...media, still: ref.optional() }),
  audio: z.strictObject({
    ...track,
    ...media,
    volume: z.number().min(0).max(4).optional(),
    fadeIn: frame.optional(),
    fadeOut: frame.optional(),
    volumeKeys: z.array(z.strictObject({ frame, value: z.number().min(0).max(4), ease: ease.optional() })).max(1000).optional(),
    speed: z.number().min(.25).max(4).optional(),
    reverse: z.boolean().optional(),
    loopAudio: z.boolean().optional(),
    role: z.enum(['voice', 'music', 'sound']).optional(),
    duck: unit.optional(),
    low: z.number().min(-18).max(18).optional(),
    mid: z.number().min(-18).max(18).optional(),
    high: z.number().min(-18).max(18).optional(),
  }),
  media: z.strictObject({ name, mime: z.string().regex(/^(video|audio)\/[\w.+-]+$/), seconds: z.number().nonnegative().max(86400) }),
  chunk: z.strictObject({
    bytes: z
      .string()
      .max(300000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  }),
}
type Data<K extends keyof typeof schema> = z.infer<(typeof schema)[K]>
export type Film = Item & Required<Data<'film'>>
export type Scene = Item & Data<'scene'> & { length: number }
type Any = Data<'chart'> &
  Data<'text'> &
  Data<'shape'> &
  Data<'picture'> &
  Data<'living'> &
  Data<'code'> &
  Data<'video'> &
  Data<'audio'> &
  Data<'nest'>
export type Layer = Item & Partial<Any> & { values?: Record<string, string | number> }
export type Lut = Item & Data<'lut'>
export type Media = Item & Data<'media'>
export const layers = ['code', 'text', 'caption', 'shape', 'picture', 'video', 'living', 'chart', 'group', 'adjust', 'nest']
export const holds = { '': ['film', 'scene', 'audio', 'marker', 'media', 'lut'], scene: layers, group: layers, media: ['chunk'] }
