import { z } from 'zod'
import { run, source } from '../../work/kind'
import { itemId, type Item } from '../../work/model'

export const shapes = [
  'rectangle',
  'rounded',
  'ellipse',
  'diamond',
  'parallelogram',
  'cylinder',
  'document',
  'cloud',
  'actor',
  'hexagon',
  'triangle',
  'note',
  'text',
  'icon',
  'picture',
] as const
export const sides = ['left', 'right', 'top', 'bottom'] as const
export const heads = [
  'none',
  'arrow',
  'open',
  'circle',
  'one',
  'many',
  'zeroOne',
  'zeroMany',
  'oneMany',
  'inheritance',
  'aggregation',
  'composition',
] as const
export const colors = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i
const hex = z.string().regex(colors),
  name = z.string().max(200),
  id = z.string().regex(itemId)
const xy = z.number().min(-1e7).max(1e7),
  size = z.number().positive().max(1e6)
const point = z.strictObject({ x: xy, y: xy })
const end = z.union([point, z.strictObject({
  id, side: z.enum(sides).optional(), row: z.number().int().min(0).optional(),
  anchor: point.optional(), offset: point.optional(), fallback: point.optional(),
})])
const excalText = z.strictObject({
  id, x: xy, y: xy, w: size, h: size,
  fontFamily: z.number().int().min(1).max(100).optional(),
  lineHeight: z.number().positive().max(20).optional(),
  original: z.string().max(100_000).optional(),
  angle: xy.optional(),
  verticalAlign: z.enum(['top', 'middle', 'bottom']).optional(),
})
const excalBinding = z.strictObject({ focus: xy.optional(), gap: xy.optional(), fixedPoint: point.optional() })
const excal = z.strictObject({
  type: z.enum(['rectangle', 'diamond', 'ellipse', 'line', 'arrow', 'freedraw', 'text', 'image', 'frame', 'magicframe', 'embeddable', 'iframe']),
  fill: hex.optional(),
  seed: z.number().int().optional(),
  fillStyle: z.enum(['solid', 'hachure', 'cross-hatch', 'zigzag', 'dots']).optional(),
  roundness: z.strictObject({ type: z.number().min(0).max(20), value: xy.optional() }).optional(),
  elbowed: z.boolean().optional(),
  line: z.strictObject({ delta: point, center: point, angle: xy, w: xy, h: xy }).optional(),
  startArrowhead: name.nullable().optional(),
  endArrowhead: name.nullable().optional(),
  startBinding: excalBinding.optional(),
  endBinding: excalBinding.optional(),
  text: excalText.optional(),
  pressures: z.array(z.number().min(0).max(1)).max(8000).optional(),
  simulatePressure: z.boolean().optional(),
  crop: z.strictObject({ x: xy, y: xy, width: size, height: size, naturalWidth: size, naturalHeight: size }).optional(),
}).optional()
const mx = z.strictObject({
  style: z.string().max(200_000).optional(),
  initial: z.string().max(5000).optional(),
  edgeParent: id.optional(),
  source: id.optional(),
  target: id.optional(),
  sourcePoint: point.optional(),
  targetPoint: point.optional(),
  collapsed: z.boolean().optional(),
  layer: z.boolean().optional(),
  relative: z.boolean().optional(),
  offset: point.optional(),
  originalPosition: point.optional(),
  alternate: z.strictObject({ x: xy, y: xy, w: size, h: size }).optional(),
}).optional()
const style = {
  stroke: hex.optional(),
  weight: z.number().min(0).max(100).optional(),
  dash: z.enum(['solid', 'dashed', 'dotted']).optional(),
  locked: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  dashPattern: z.array(z.number().positive().max(1e4)).max(32).optional(),
  hidden: z.boolean().optional(),
  roughness: z.number().min(0).max(10).optional(),
  excal,
  mx,
  gradient: z.strictObject({ color: hex, direction: z.enum(sides) }).optional(),
  shadow: z.boolean().optional(),
  strokeOpacity: z.number().min(0).max(1).optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  role: name.optional(),
}
const box = {
  ...style,
  x: xy.optional(),
  y: xy.optional(),
  w: size.optional(),
  h: size.optional(),
  rotation: xy.optional(),
  shapeAngle: xy.optional(),
  pinned: z.boolean().optional(),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
}
const stencilPaint = z.union([hex, z.enum(['fill', 'stroke', 'none'])])
const stencil = z.strictObject({
  w: size, h: size, fixed: z.boolean().optional(),
  paths: z.array(z.strictObject({
    d: z.string().max(20000).regex(/^[MLQCAZ0-9 .,+eE-]+$/),
    fill: stencilPaint, stroke: stencilPaint,
    weight: z.number().min(0).max(100).optional(),
    opacity: z.number().min(0).max(1).optional(),
    cap: z.enum(['butt', 'round', 'square']).optional(),
    join: z.enum(['miter', 'round', 'bevel']).optional(),
    miter: z.number().min(1).max(100).optional(),
  })).max(300),
})
const label = {
  stencil: stencil.optional(),
  // What draw.io calls the symbol, so it is that symbol there too.
  symbol: z.string().max(200).regex(/^mxgraph\.[\w.()-]+$/).optional(),
  fill: hex.optional(),
  radius: z.number().min(0).max(10000).optional(),
  text: z.array(run).max(2000).optional(),
  align: z.enum(['left', 'center', 'right']).optional(),
  color: hex.optional(),
  font: name.optional(),
  size: z.number().min(1).max(500).optional(),
  labelBox: z.strictObject({
    horizontal: z.boolean().optional(), wrap: z.boolean().optional(),
    vertical: z.enum(['top', 'middle', 'bottom']).optional(),
    padding: z.tuple([xy, xy, xy, xy]).optional(),
    offset: point.optional(),
  }).optional(),
}
export const schema = {
  page: z.strictObject({
    name,
    look: z.enum(['clean', 'sketch']).optional(),
    direction: z.enum(['LR', 'TB']).optional(),
    gap: z.number().min(16).max(500).optional(),
    palette: z
      .array(z.strictObject({ name, value: hex }))
      .max(256)
      .optional(),
    font: name.optional(),
    background: hex.optional(),
    width: size.optional(),
    height: size.optional(),
    exchange: z.enum(['drawio', 'drawio-library', 'excalidraw', 'excalidraw-library']).optional(),
    syntax: z.enum(['flowchart', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', 'mindmap']).optional(),
  }),
  shape: z.strictObject({
    ...box,
    ...label,
    shape: z.enum(shapes).optional(),
    picture: id.optional(),
    source: source.optional(),
    icon: z.enum(['server', 'user', 'mail', 'check', 'globe']).optional(),
    lifeline: size.optional(),
    activation: z
      .array(z.tuple([xy, xy]))
      .max(2000)
      .optional(),
  }),
  group: z.strictObject({ ...box, ...label, kind: z.enum(['group', 'container', 'swimlane', 'layer', 'frame']).optional(), header: size.optional(), bodyFill: hex.optional(), collapsed: z.boolean().optional() }),
  table: z.strictObject({ ...box, ...label, rows: z.array(z.strictObject({ name, key: name.optional(), type: name.optional() })).max(1000) }),
  ink: z.strictObject({ ...box, points: z.array(point).min(2).max(8000) }),
  link: z.strictObject({
    ...style,
    from: end,
    to: end,
    line: z.enum(['straight', 'elbow', 'curved']).optional(),
    start: z.enum(heads).optional(),
    end: z.enum(heads).optional(),
    via: z.array(point).max(8000).optional(),
    label: z.string().max(100_000).optional(),
    text: z.array(run).max(2000).optional(),
    labelStyle: z.strictObject({
      color: hex.optional(), size: z.number().min(1).max(500).optional(), font: name.optional(),
      background: hex.optional(),
    }).optional(),
    labelAt: z.strictObject({ fraction: z.number().min(0).max(1), distance: xy, offset: point }).optional(),
    exact: z.boolean().optional(),
    startLabel: name.optional(),
    endLabel: name.optional(),
    message: xy.optional(),
  }),
}
export type NodeOf<T extends keyof typeof schema> = Item & { type: T } & z.infer<(typeof schema)[T]>
export type Page = NodeOf<'page'>
export type Link = NodeOf<'link'>
export type Block = NodeOf<'shape'> | NodeOf<'group'> | NodeOf<'table'> | NodeOf<'ink'>
export type Point = z.infer<typeof point>
export type Side = (typeof sides)[number]
export type End = z.infer<typeof end>
export type Box = Point & { w: number; h: number }
export type Placed = Block & Box
export const ref = (e: End) => (e && typeof e === 'object' && 'id' in e ? e.id : undefined)
export const words = (v: Item) => {
  const i = v as Block | Link | Page
  switch (i.type) {
    case 'page':
      return i.name
    case 'link':
      return [i.startLabel, i.label, i.endLabel].filter(Boolean).join(' ')
    case 'ink':
      return ''
    default:
      return (
        (i.text?.map((r) => r.text).join('') ?? '') +
        (i.type === 'table' ? i.rows.map((r) => '\n' + [r.key, r.name, r.type].filter(Boolean).join(' ')).join('') : '')
      )
  }
}
export function dimensions(n: Block): Box {
  const special = n.type === 'shape' ? n.shape : n.type
  const [w, h] =
    n.type === 'table'
      ? [224, 36 + 28 * n.rows.length]
      : special === 'group'
        ? [360, 220]
        : special === 'diamond'
          ? [176, 112]
          : special === 'text'
            ? [160, 40]
            : special === 'actor' || special === 'icon'
              ? [88, 96]
              : [160, 68]
  return { x: n.x ?? 0, y: n.y ?? 0, w: n.w ?? w, h: n.h ?? h }
}
export const pages = (items: Map<string, Item>) =>
  [...items.values()].filter((v): v is Page => v.type === 'page').sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id.localeCompare(b.id)))
export function paint(n: Block | Link, page: Page) {
  const brand = page.palette?.find((c) => c.name === n.role)?.value
  const tint = brand
    ? '#' + [1, 3, 5].map((i) => Math.round(255 * 0.86 + parseInt(brand.slice(i, i + 2), 16) * 0.14).toString(16)).join('')
    : undefined
  const clear = n.type === 'shape' && ['text', 'icon', 'actor', 'picture'].includes(n.shape ?? '')
  const stroke = n.stroke ?? brand ?? (n.type === 'link' ? '#758198' : '#38455e')
  const fill =
    n.type === 'ink' || n.type === 'link'
      ? n.excal?.fill ?? 'none'
      : (n.fill ??
        (clear ? '#ffffff00' : tint ? tint : n.type === 'group' ? '#f5f7fb' : n.type === 'shape' && n.shape === 'note' ? '#fff1b8' : '#ffffff'))
  return { stroke, fill }
}
