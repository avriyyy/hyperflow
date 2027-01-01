import { z } from "zod";
import { spanFields, tokenFields, tokenKinds } from "../studio/tokens";
import { blends } from "../studio/paint";
import { maxLayers, maxSize, minSize, maxZoom, minZoom } from "../studio/model";
export const name = z.string().trim().min(1).max(100);
export const text = z.string().max(150000);
export const uid = z.string().uuid();
const size = z.number().min(minSize).max(maxSize);
export const coord = z.number().min(-100000).max(100000);
export const mode = z.literal("canvas").default("canvas");
const sizing = z.object({
  mode: z
    .enum(["Fixed", "Relative", "Hug", "Fill", "Auto", "Calculate"])
    .optional(),
  percent: z.number().min(0).max(1000).optional(),
  offset: z.number().min(-maxSize).max(maxSize).optional(),
  min: size.optional(),
  max: size.optional(),
});
const commentMessage = z.object({
  body: z.string().trim().max(1000),
  author: z.string().max(254).optional(),
  created: z.number().optional(),
  mentions: z.array(z.string().max(254)).max(50).optional(),
  files: z
    .array(
      z.object({
        id: uid,
        name: z.string().min(1).max(255),
        image: z.boolean().optional(),
      }),
    )
    .max(5)
    .optional(),
  reactions: z
    .record(z.string().max(12), z.array(z.string().max(254)).max(100))
    .optional(),
});
export const presentation = z.object({
  width: sizing.optional(),
  height: sizing.optional(),
  horizontal: z.enum(["both", "scale"]).optional(),
  vertical: z.enum(["both", "scale"]).optional(),
  flow: z.enum(["Freeform", "Flex", "Grid", "Block"]).optional(),
  distribute: z.boolean().optional(),
  column: z.boolean().optional(),
  gap: z.number().min(0).max(3000).optional(),
  rowGap: z.number().min(0).max(3000).optional(),
  align: z.number().int().min(0).max(8).optional(),
  px: z.number().min(0).max(3000).optional(),
  py: z.number().min(0).max(3000).optional(),
  pt: z.number().min(0).max(3000).optional(),
  pr: z.number().min(0).max(3000).optional(),
  pb: z.number().min(0).max(3000).optional(),
  pl: z.number().min(0).max(3000).optional(),
  wrap: z.boolean().optional(),
  absolute: z.boolean().optional(),
  blend: z.enum(blends).optional(),
  mx: z.number().min(0).max(3000).optional(),
  my: z.number().min(0).max(3000).optional(),
  ratio: z.boolean().optional(),
  flipX: z.boolean().optional(),
  flipY: z.boolean().optional(),
  angle: z.number().min(-360).max(360).optional(),
  alpha: z.number().min(0).max(1).optional(),
  tint: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  stroke: z.number().min(0).max(12).optional(),
  anchorX: z.number().min(0).max(1).optional(),
  anchorY: z.number().min(0).max(1).optional(),
});
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const unit = z.number().min(0).max(1);
const offset = z.number().min(-500).max(500);
const shade = z.object({
  color: hex,
  amount: z.number().min(0).max(80),
  x: offset.optional(),
  y: offset.optional(),
  spread: offset.optional(),
  opacity: unit.optional(),
  inset: z.boolean().optional(),
});
const paint = z
  .object({
    type: z.enum(["Solid", "Linear", "Radial", "Conic"]),
    color: hex,
    opacity: unit.optional(),
    angle: z.number().min(-360).max(360).optional(),
    stops: z
      .array(z.object({ color: hex, opacity: unit.optional(), at: unit }))
      .min(2)
      .max(12)
      .optional(),
  })
  .refine((p) => p.type === "Solid" || p.stops, "A gradient needs stops.");
const corner = z.number().min(0).max(1500).optional();
// How part of a text differs from the rest of its layer.
const spanLook = {
  weight: z.number().min(100).max(900).optional(),
  italic: z.boolean().optional(),
  decoration: z.enum(["underline", "strike", "none"]).optional(),
  fill: hex.optional(),
  fillOpacity: unit.optional(),
  size: z.number().min(6).max(240).optional(),
  family: z.string().max(100).optional(),
  tracking: z.number().min(-100).max(500).optional(),
  leading: z.number().min(0.5).max(8).optional(),
};
const letter = z.number().int().min(0).max(6000);
const span = z
  .object({
    start: letter,
    end: letter,
    ...spanLook,
    tokens: z.partialRecord(z.enum(spanFields), uid).optional(),
  })
  .refine((s) => s.end > s.start, "A style needs letters.");
// Agents name the words instead of counting letters.
export const words = z.object({
  text: z.string().min(1).max(6000),
  start: letter.optional(),
  ...spanLook,
  variables: z
    .partialRecord(z.enum(spanFields), z.string().trim().min(1).max(80))
    .optional(),
});
export const graphic = z.object({
  fills: z.array(paint).max(8).optional(),
  noFill: z.boolean().optional(),
  shadows: z.array(shade).max(7).optional(),
  radiusTL: corner,
  radiusTR: corner,
  radiusBR: corner,
  radiusBL: corner,
  backdropBlur: z.number().min(0).max(100).optional(),
  fillOpacity: z.number().min(0).max(1).optional(),
  type: z.enum(["Frame", "Text", "Rectangle", "Ellipse", "Shader"]),
  name,
  fill: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use #rrggbb. The name of a token goes in "variables" beside graphic, such as {"fill":"color/accent"}.'),
  content: z.string().max(6000),
  size: z.number().min(6).max(240),
  effects: z
    .partialRecord(
      z.enum(["Border", "Outline", "Shadow", "Filters"]),
      shade,
    )
    .optional(),
  tracking: z.number().min(-100).max(500).optional(),
  leading: z.number().min(0.5).max(8).optional(),
  textAlign: z.enum(["left", "center", "right", "justify"]).optional(),
  vertical: z.enum(["start", "center", "end"]).optional(),
  background: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  mask: z.enum(["circle", "diamond"]).optional(),
  clip: z.boolean().optional(),
  family: z.string().max(100).optional(),
  weight: z.number().min(100).max(900),
  italic: z.boolean().optional(),
  decoration: z.enum(["underline", "strike"]).optional(),
  spans: z.array(span).max(500).optional(),
  radius: z.number().min(0).max(1500),
  opacity: z.number().min(0).max(1),
  rotation: z.number().min(-360).max(360),
});
const bindings = z.partialRecord(z.enum(tokenFields), uid);
export const tokens = z
  .array(
    z.object({
      id: uid,
      name: z.string().trim().min(1).max(80),
      kind: z.enum(tokenKinds),
      value: z.string().trim().max(100),
      alias: uid.optional(),
      modes: z.record(uid, z.object({ value: z.string().trim().max(100), alias: uid.optional() })).optional(),
      set: z.string().trim().max(40).optional(),
    }),
  )
  .max(500);
export const themes = z
  .array(z.object({ id: uid, name: z.string().trim().min(1).max(40), group: z.string().trim().max(40).optional(), on: z.boolean().optional() }))
  .max(24)
  .refine((list) => new Set(list.map((t) => (t.group ?? "") + "/" + t.name.toLowerCase())).size === list.length, "Two themes have the same name.");
const variantStyle = z.object({
  unset: z.array(z.string().max(40)).max(80).optional(),
  tokens: z
    .partialRecord(z.enum(tokenFields), uid.or(z.literal("")))
    .optional(),
  graphic: graphic.omit({ type: true, name: true }).partial().optional(),
  presentation: presentation.optional(),
  w: size.optional(),
  h: size.optional(),
  hidden: z.boolean().optional(),
});
export const variants = z
  .array(
    z.object({
      id: uid,
      name,
      values: z
        .array(z.object({ id: uid, name, edits: z.record(uid, variantStyle) }))
        .min(1)
        .max(64),
    }),
  )
  .max(24);
export const layer = z.object({
  id: uid,
  tokens: bindings.optional(),
  theme: uid.optional(),
  asset: uid,
  x: coord,
  y: coord,
  w: size,
  h: size,
  group: uid.optional(),
  pin: uid.optional(),
  detached: z.boolean().optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  variants: variants.optional(),
  variantBase: z.record(uid, variantStyle).optional(),
  choices: z.record(uid, uid).optional(),
  instanceOf: uid.optional(),
  sourceLayer: uid.optional(),
  component: z.boolean().optional(),
  autoContainer: z.boolean().optional(),
  selectAsUnit: z.boolean().optional(),
  hideLabel: z.boolean().optional(),
  parentFrame: uid.optional(),
  explicitParent: z.boolean().optional(),
  presentation: presentation.optional(),
  graphic: graphic.optional(),
});
export const layout = z.object({
  mode: mode.optional(),
  background: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .optional(),
  comments: z
    .array(
      commentMessage.extend({
        id: uid.optional(),
        x: coord,
        y: coord,
        resolved: z.boolean().optional(),
        replies: z.array(commentMessage).max(200).optional(),
      }),
    )
    .max(200)
    .optional(),
  id: uid,
  name,
  x: coord,
  y: coord,
  zoom: z.number().min(minZoom).max(maxZoom),
  items: z.preprocess(
    // A page that was open while prototypes went away still sends them.
    (list) => (Array.isArray(list) ? list.filter((i) => !i?.prototypeData) : list),
    z.array(layer).max(maxLayers),
  ),
});
