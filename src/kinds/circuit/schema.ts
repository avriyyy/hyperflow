import { z } from 'zod'
import { itemId, type Item } from '../../work/model'
import { partOf } from './parts/index'

const xy = z.number().min(-1e6).max(1e6),
  id = z.string().regex(itemId),
  end = z.string().max(90).regex(/^[\w-]{1,64}\.[\w.+/'-]{1,24}$/, 'An end is a part and a pin, such as esp.D4 or bb.a12.'),
  hex = z.string().regex(/^#[0-9a-f]{6}$/i)
export const schema: Record<string, z.ZodType> = {
  part: z.strictObject({
    part: z.string().refine((v) => partOf.has(v), { error: (i) => `There is no part "${i.input}". get_file_guide with the topic parts lists them.` }),
    name: z.string().max(60).optional(),
    x: xy.optional(),
    y: xy.optional(),
    turn: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
    flip: z.boolean().optional(),
    // The breadboard it stands in, and the hole of its first pin.
    on: id.optional(),
    hole: z.string().max(8).optional(),
    mountedOn: id.optional(),
    set: z.record(z.string().max(30), z.union([z.string().max(60), z.number()])).optional(),
    locked: z.boolean().optional(),
  }),
  wire: z.strictObject({ a: end, b: end, color: hex.optional(), via: z.array(z.tuple([xy, xy])).max(60).optional() }),
  code: z.strictObject({ name: z.string().min(1).max(80).regex(/^[\w.-]+$/), for: id, text: z.string().max(300_000) }),
  // An actuator that moves what a sensor feels while the simulation runs (sim/world.ts).
  world: z.strictObject({
    by: id,
    on: id,
    feel: z.string().max(30),
    reach: z.number().min(-1e6).max(1e6),
    seconds: z.number().min(0.01).max(3600),
    back: z.number().min(0.01).max(3600).optional(),
    delay: z.number().min(0).max(60).optional(),
  }),
  note: z.strictObject({ x: xy, y: xy, w: z.number().min(40).max(5000).optional(), text: z.string().max(4000) }),
}
export type Code = Item & { name: string; for: string; text: string }
export type Note = Item & { x: number; y: number; w?: number; text: string }
