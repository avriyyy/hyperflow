import { z } from 'zod'
import { run, source } from '../../work/kind'
import { layouts, shapes, chartTypes, roles } from './choices'
import { directions, effects, starts } from './animation'

const hex = z.string().regex(/^#[\da-f]{6}([\da-f]{2})?$/i)
const paint = z.union([
  hex,
  z.enum(['background', 'surface', 'text', 'muted', 'accent', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'accent7']),
])
const family = z.string().trim().min(1).max(80)
const theme = z
  .strictObject({
    background: hex,
    surface: hex,
    text: hex,
    muted: hex,
    accent: hex,
    accent2: hex,
    accent3: hex,
    accent4: hex,
    accent5: hex,
    accent6: hex,
    accent7: hex,
    heading: family,
    body: family,
  })
  .partial()
export type Theme = Required<z.infer<typeof theme>>
const num = z.number().min(-1e6).max(1e6)
const dim = z.number().positive().max(1e6)
const fontSize = z.number().min(1).max(2000)
const id = z.string().regex(/^[\w-]{1,128}$/)
const name = z.string().max(200).optional()
const unit = z.number().min(0).max(1)
const animation = z.strictObject({
  effect: z.enum(effects),
  order: z.number().int().min(0).max(1e6).optional(),
  start: z.enum(starts).optional(),
  duration: z.number().int().min(0).max(600000).optional(),
  delay: z.number().int().min(0).max(600000).optional(),
  direction: z.enum(directions).optional(),
  paragraph: z.union([z.literal('each'), z.number().int().min(0).max(7999)]).optional(),
})
export type Animation = z.infer<typeof animation>
const box = {
  name,
  animations: z.array(animation).max(100).optional(),
  slot: z.number().int().min(1).max(12).optional(),
  role: z.enum(roles).optional(),
  x: num.optional(),
  y: num.optional(),
  w: dim.optional(),
  h: dim.optional(),
  rotate: num.optional(),
  locked: z.boolean().optional(),
  opacity: unit.optional(),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
}
const paragraph = z.strictObject({
  align: z.enum(['left', 'center', 'right', 'justify']).optional(),
  list: z.enum(['none', 'bullet', 'number']).optional(),
  level: z.number().int().min(0).max(8).optional(),
  lineHeight: z.number().min(0.5).max(5).optional(),
  spaceBefore: num.nonnegative().optional(),
  spaceAfter: num.nonnegative().optional(),
  firstIndent: num.optional(),
  leftIndent: num.nonnegative().optional(),
  bulletColor: paint.optional(),
  bulletChar: z.string().min(1).max(8).regex(/^[^\r\n\t]+$/).optional(),
})
const runs = z.array(run.extend({ color: paint.optional(), mark: paint.optional() })).max(8000)
const type = {
  ...paragraph.shape,
  runs: runs.optional(),
  paragraphs: z.array(paragraph).max(8000).optional(),
  size: fontSize.optional(),
  font: family.optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  color: paint.optional(),
  vertical: z.enum(['top', 'middle', 'bottom']).optional(),
  shrink: z.boolean().optional(),
  padding: num.nonnegative().optional(),
}
const path = z
  .string()
  .max(150000)
  .regex(/^[Mm][MmLlHhVvCcSsQqTtAaZzEe0-9.,+\s-]*$/)
const border = { fill: paint.optional(), stroke: paint.optional(), weight: num.nonnegative().optional() }
const radius = num.nonnegative().optional()
const page = z.number().min(32).max(10000)
const deck = z.strictObject({
  w: page.optional(),
  h: page.optional(),
  theme: theme.optional(),
  margin: num.min(0).max(0.4).optional(),
  scale: z.strictObject({ title: fontSize.optional(), body: fontSize.optional(), caption: fontSize.optional() }).optional(),
  footer: z.string().max(500).optional(),
  numbers: z.boolean().optional(),
  footerY: unit.optional(),
})
const slide = z.strictObject({
  name,
  layout: z.enum(layouts).optional(),
  background: paint.optional(),
  picture: id.optional(),
  gradient: z.strictObject({ from: paint, to: paint, angle: num.optional() }).optional(),
  notes: z.string().max(100000).optional(),
  transition: z.enum(['none', 'fade', 'push', 'wipe', 'zoom']).optional(),
  hidden: z.boolean().optional(),
})
const cells = z
  .array(z.array(z.string().max(4000)).min(1).max(40))
  .min(1)
  .max(200)
const edge = z.strictObject({ color: paint.optional(), weight: num.nonnegative().optional(), none: z.boolean().optional() })
const cellStyle = z.strictObject({
  fill: paint.optional(),
  color: paint.optional(),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  size: fontSize.optional(),
  align: paragraph.shape.align,
  vertical: type.vertical,
  padding: num.nonnegative().optional(),
  insets: z.strictObject({ top: num.nonnegative(), right: num.nonnegative(), bottom: num.nonnegative(), left: num.nonnegative() }).partial().optional(),
  borders: z.strictObject({ top: edge, right: edge, bottom: edge, left: edge }).partial().optional(),
})
export type CellStyle = z.infer<typeof cellStyle>
const row = z.number().int().min(0).max(199)
const column = z.number().int().min(0).max(39)
const cellKey = z.string().regex(/^(?:0|[1-9]\d?|1\d\d),(?:[0-9]|[1-3]\d)$/)
const merge = z.strictObject({ row, column, rowspan: row.min(1).max(200), colspan: column.min(1).max(40) })
export type Merge = z.infer<typeof merge>
const data = z
  .array(
    z
      .array(z.union([z.string().max(500), z.number()]))
      .min(2)
      .max(13),
  )
  .min(2)
  .max(201)
export const schema = {
  deck,
  slide,
  text: z.strictObject({ ...box, ...type, runs }),
  shape: z.strictObject({ ...box, ...type, ...border, shape: z.enum(shapes), radius, path: path.optional() }),
  image: z.strictObject({
    ...box,
    picture: id,
    alt: z.string().max(2000).optional(),
    source: source.optional(),
    radius,
    fit: z.enum(['cover', 'contain', 'stretch']).optional(),
    crop: z
      .strictObject({ left: unit, right: unit, top: unit, bottom: unit })
      .refine((c) => c.left + c.right < 1 && c.top + c.bottom < 1)
      .optional(),
  }),
  table: z.strictObject({
    ...box, cells,
    size: fontSize.optional(),
    header: z.boolean().optional(),
    widths: z.array(dim).max(40).optional(),
    heights: z.array(dim).max(200).optional(),
    cellText: z.record(cellKey, z.string().max(4000)).optional(),
    styles: z.record(cellKey, cellStyle).optional(),
    rows: z.record(z.string().regex(/^(?:0|[1-9]\d?|1\d\d)$/), cellStyle).optional(),
    columns: z.record(z.string().regex(/^(?:[0-9]|[1-3]\d)$/), cellStyle).optional(),
    merges: z.array(merge).max(4000).optional(),
  }),
  chart: z.strictObject({ ...box, chart: z.enum(chartTypes), data, colors: z.array(paint).min(1).max(12).optional() }),
  icon: z.strictObject({ ...box, ...border, path, viewW: dim.optional(), viewH: dim.optional() }),
  group: z.strictObject({ ...box, baseW: dim.optional(), baseH: dim.optional() }),
}
