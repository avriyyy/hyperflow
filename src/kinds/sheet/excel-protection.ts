import { z } from 'zod'
import { attr, escapeXml as e, type Element } from '../../work/xml'

const flags = [
  'sheet', 'objects', 'scenarios', 'formatCells', 'formatColumns', 'formatRows',
  'insertColumns', 'insertRows', 'insertHyperlinks', 'deleteColumns', 'deleteRows',
  'selectLockedCells', 'sort', 'autoFilter', 'pivotTables', 'selectUnlockedCells',
] as const
const password = {
  password: z.string().regex(/^[0-9a-f]{1,4}$/i),
  algorithmName: z.string().regex(/^[a-z\d-]{1,32}$/i),
  hashValue: z.string().regex(/^[a-z\d+/]{1,256}={0,2}$/i),
  saltValue: z.string().regex(/^[a-z\d+/]{1,256}={0,2}$/i),
  spinCount: z.number().int().min(0).max(4294967295),
}
export const protectionSchema = z.strictObject({
  ...Object.fromEntries(flags.map((flag) => [flag, z.boolean()])) as Record<(typeof flags)[number], z.ZodBoolean>,
  ...password,
}).partial()
type Protection = z.infer<typeof protectionSchema>
export function readProtection(node: Element) {
  return protectionSchema.safeParse({
    ...Object.fromEntries(flags.flatMap((k) => {
      const v = attr(node, k)
      return v === undefined ? [] : [[k, v === '1' || v === 'true']]
    })),
    ...Object.fromEntries(Object.keys(password).flatMap((k) => {
      const v = attr(node, k)
      return v === undefined ? [] : [[k, k === 'spinCount' ? Number(v) : v]]
    })),
  })
}
export function protectionXml(value: Protection) {
  return '<sheetProtection' + Object.entries(protectionSchema.parse(value))
    .map(([k, v]) => ' ' + k + '="' + e(typeof v === 'boolean' ? Number(v) : v) + '"').join('') + '/>'
}
