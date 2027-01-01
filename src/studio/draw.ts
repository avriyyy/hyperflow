import { z } from 'zod'
import { review } from './critique'
import { bounds, related } from './gestures'
import { reflow, withRuler } from './layout'
import { Issue } from './issue'
import { maxLayers, type Board, type Placement, type Project } from './model'
import type { Rebuilt } from './code-import'
import { applyTokens, bind, cssVars, fields, keepModes, resolveTokens, tokenFields, tokenKinds, validToken } from './tokens'

// How Flowy draws on a page of the site. It writes HTML, which small models know best, and gets
// layers that can be edited. What is there already is changed by the ids that read_file lists.
const id = z.uuid(),
  color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a color such as #1a1a1a.')
const look = {
  name: z.string().trim().min(1).max(100),
  text: z.string().max(6000),
  fill: color,
  size: z.number().min(6).max(240),
  weight: z.number().min(100).max(900),
  leading: z.number().min(0.5).max(8),
  tracking: z.number().min(-100).max(500),
  textAlign: z.enum(['left', 'center', 'right', 'justify']),
  family: z.string().max(100),
  radius: z.number().min(0).max(1500),
  opacity: z.number().min(0).max(1),
  x: z.number().min(-1e6).max(1e6),
  y: z.number().min(-1e6).max(1e6),
  w: z.number().min(1).max(20_000),
  h: z.number().min(1).max(20_000),
  hidden: z.boolean(),
}
const variable = z.string().trim().min(1).max(80)
export const shape = z.object({
  tokens: z.array(z.object({ name: variable, kind: z.enum(tokenKinds), value: z.union([z.string().trim().max(100), z.number()]) })).max(100).optional(),
  page: id.optional().describe('A page from read_file. The first one when left out.'),
  label: z.string().trim().min(1).max(100).describe('What this does, as the user reads it: "Add the pricing section".'),
  add: z
    .array(
      z.object({
        html: z.string().min(1).max(200_000).describe('One element with inline styles in px, such as <div style="width:390px;display:flex;flex-direction:column;gap:16px;padding:24px;background:#fff">…</div>.'),
        into: id.optional().describe('The frame it goes into, at the end. Without it, it is a new frame next to the others.'),
        x: z.number().optional(),
        y: z.number().optional(),
      }),
    )
    .max(12)
    .optional(),
  set: z.array(z.strictObject({ id, variables: z.partialRecord(z.enum(tokenFields), variable).optional(), ...(z.object(look).partial().shape as unknown as { [K in keyof typeof look]: z.ZodOptional<(typeof look)[K]> }) })).max(200).optional(),
  drop: z.array(id).max(200).optional(),
})
const { $schema: _, ...inputSchema } = z.toJSONSchema(shape, { io: 'input', unrepresentable: 'any' })
export const drawing = {
  name: 'edit_design',
  description: 'Draw and change layers of a design. add makes new layers from HTML, set changes single fields of layers, drop removes layers with everything in them. One call is one step the user can take back. The answer lists what does not look right yet.',
  inputSchema,
}
export const drawingGuide = (p?: Project) =>
  `
How to draw in this design:
- New things go in with edit_design and add: HTML with inline styles, sizes in px, layout with display:flex, gap and padding. Give a whole screen a fixed width (390 for a phone, 1440 for a desktop) and build it in two or three calls, a section at a time, with into.
- Use real elements: headings, p, button, inline <svg> or <icon name="Search" size="24"></icon> for Lucide icons. No scripts or classes.` + (p ? ' Use a plain box for a photo.' : ' Use <img src="https://images.example.org/photo.jpg" width="240" height="160"> for a public image that allows cross-origin access. Only the page loads it.') + `
- Make or change tokens by name with tokens, for example [{"name":"color/ink","kind":"Colors","value":"#152030"},{"name":"space","kind":"Dimensions","value":16}]. Use Dimensions for sizes and spacing in px, Font family for a font, Font weight for its weight and Numbers for line height or opacity.
- Use var(--color-ink) and var(--space) in styles, or set a layer with variables such as {"fill":"color/ink","gap":"space"}. read_file gives token names, CSS names and ids. A literal replaces the binding.
- Change what is there with set and the ids from read_file. Do not draw a thing again only to change it.
- One thing is seen first. Few sizes, few colors. Spacing from one scale: small in a group, larger between groups. Text on its ground has a contrast of 4.5 or more. Buttons on a phone are 44 or higher.
- No pill above the headline, no purple gradients, no glow, no rows of the same card with an icon, no invented customers or figures.` +
  (p?.tokens?.length ? '\n- Colors, sizes and spaces of this file, to be used as var(--name): ' + p.tokens.slice(0, 120).map((t) => cssVars(p.tokens).get(t.id) + ' ' + t.value).join(', ') + '.' : '')

const roots = (items: Placement[]) => items.filter((i) => !i.parentFrame && !i.hidden)

export type Drawing = z.infer<typeof shape>
type Read = (html: string, options: { tokens?: Project['tokens']; assets: Project['assets']; room: number }) => Promise<Rebuilt>
export async function prepare(p: Project, v: Drawing, read: Read, ruler?: Parameters<typeof withRuler>[0]) {
  if (!v.add?.length && !v.set?.length && !v.drop?.length && !v.tokens?.length) throw new Issue('Say what to do with add, set, drop or tokens.')
  const b = p.boards.find((b) => b.mode !== 'paper' && (!v.page || b.id === v.page))
  if (!b) throw new Issue('There is no page ' + (v.page ?? '') + '. Read the file again.')
  const arts: Rebuilt['arts'] = [], photos: Rebuilt['photos'] = []
  let items = [...b.items],
    tokens: Project['tokens'],
    missing = 0
  const fresh: string[] = [],
    has = (id: string) => {
      const i = items.find((i) => i.id === id)
      if (!i) throw new Issue('There is no layer ' + id + ' on this page. Read the file again.')
      if (i.locked) throw new Issue('The user locked the layer ' + (i.graphic?.name ?? id) + '. Leave it as it is.')
      return i
    }
  if (v.tokens?.length) {
    const byName = new Map((p.tokens ?? []).map((t) => [t.name, t]))
    for (const { name, kind, value } of v.tokens) {
      const old = byName.get(name)
      if (old && old.kind !== kind) throw new Issue(name + ' is a token of kind ' + old.kind + '.')
      if (!validToken(kind, String(value))) throw new Issue('Invalid value for ' + name + ' (' + kind + ').')
      byName.set(name, { ...old, id: old?.id ?? crypto.randomUUID(), name, kind, value: String(value), alias: undefined })
    }
    if (byName.size > 500) throw new Issue('A design holds at most 500 tokens.')
    try {
      tokens = resolveTokens(keepModes([...byName.values()], p.themes))
    } catch (e) {
      throw new Issue((e as Error).message)
    }
  }
  if (v.drop?.length) {
    v.drop.forEach(has)
    const out = new Set(related(items, v.drop).map((i) => i.id))
    items = items.filter((i) => !out.has(i.id))
  }
  for (const { id, text, name, x, y, w, h, hidden, variables, ...g } of v.set ?? []) {
    const was = has(id)
    if (!was.graphic && (text !== undefined || Object.keys(g).length)) throw new Issue('The layer ' + id + ' is a picture. Only its place and size can be set.')
    if (text !== undefined && was.graphic!.type !== 'Text') throw new Issue('The layer ' + id + ' is no text.')
    // A new look by hand is no longer the token that stood there.
    const own = { ...(was.tokens as Record<string, string> | undefined) }
    for (const k of Object.keys(g)) delete own[k]
    if (w !== undefined) delete own.w
    if (h !== undefined) delete own.h
    let next = { ...was, ...(was.tokens && { tokens: own }), ...(was.graphic && { graphic: { ...was.graphic, ...g, ...(name && { name }), ...(text !== undefined && { content: text, spans: undefined }), ...((g.fill || variables?.fill) && { fills: undefined, noFill: undefined }) } }), ...(hidden !== undefined && { hidden: hidden || undefined }) } as Placement
    const size = { ...was.presentation }
    if (w !== undefined) Object.assign(next, { w }), (size.width = { ...size.width, mode: 'Fixed' })
    if (h !== undefined) Object.assign(next, { h }), (size.height = { ...size.height, mode: 'Fixed' })
    if (was.presentation && (w !== undefined || h !== undefined)) next.presentation = size
    for (const key of tokenFields) {
      const name = variables?.[key]
      if (!name) continue
      const token = (tokens ?? p.tokens)?.find((t) => t.name === name)
      if (!token) throw new Issue('There is no token named ' + name + '.')
      if (fields[key].kind !== token.kind) throw new Issue(key + ' needs a token of kind ' + fields[key].kind + '.')
      if (!next.graphic && fields[key].in === 'graphic') throw new Issue('A picture has no ' + key + '.')
      next = bind(next, key, token)
    }
    const dx = (x ?? was.x) - was.x,
      dy = (y ?? was.y) - was.y,
      along = dx || dy ? new Set(related(items, [id]).map((i) => i.id)) : new Set<string>()
    items = items.map((i) => (i.id === id ? { ...next, x: next.x + dx, y: next.y + dy } : along.has(i.id) ? { ...i, x: i.x + dx, y: i.y + dy } : i))
  }
  if (v.add?.length) {
    for (const a of v.add) {
      const into = a.into ? has(a.into) : undefined
      if (into && into.graphic?.type !== 'Frame') throw new Issue('The layer ' + a.into + ' is no frame, so nothing can go into it.')
      const found = await read(a.html, { tokens: tokens ?? p.tokens, assets: p.assets, room: maxLayers - items.length })
      if (!found.items.length) throw new Issue('This HTML draws nothing.')
      arts.push(...found.arts)
      photos.push(...found.photos)
      const seen = new Set((tokens ?? p.tokens)?.map((t) => t.id)),
        more = found.tokens.filter((t) => !seen.has(t.id))
      if (more.length) tokens = [...(tokens ?? p.tokens ?? []), ...more]
      missing += found.missing
      const list = found.items
      const box = bounds(roots(list)),
        others = roots(items),
        all = others.length ? bounds(others) : undefined
      const x = into ? into.x : (a.x ?? (all ? all.x + all.w + 80 : 0)),
        y = into ? into.y : (a.y ?? (all ? all.y : 0))
      const placed = list.map((i) => ({ ...i, x: Math.round(i.x - box.x + x), y: Math.round(i.y - box.y + y), ...(into && !i.parentFrame && { parentFrame: into.id, explicitParent: true }) }))
      fresh.push(...placed.filter((i) => i.parentFrame === into?.id).map((i) => i.id))
      items = [...items, ...placed]
    }
  }
  const flow = () => reflow(b.items, applyTokens(items, tokens ?? p.tokens))
  items = ruler ? withRuler(ruler, flow) : flow()
  const known = new Map(b.items.map((i) => [i.id, i])),
    left = new Set(items.map((i) => i.id)),
    board = { ...b, items: items.filter((i) => known.get(i.id) !== i), ...(tokens && { tokens }) },
    patch = { removed: [...known.keys()].filter((k) => !left.has(k)), order: items.map((i) => i.id) }
  return { layout: { board, patch }, arts, photos, missing, fresh }
}

export function describeDrawing(p: Project, now: Board | undefined, v: Drawing, made: Awaited<ReturnType<typeof prepare>>) {
  // Only what stands in the frames it just worked in.
  const byId = new Map(now?.items.map((i) => [i.id, i]))
  const top = (id: string) => {
    const seen = new Set<string>()
    while (byId.get(id)?.parentFrame && !seen.has(id)) {
      seen.add(id)
      id = byId.get(id)!.parentFrame!
    }
    return id
  }
  const roots = new Set([...made.fresh, ...(v.set ?? []).map((s) => s.id)].map(top))
  const found = now ? [...roots].slice(0, 6).flatMap((id) => review(now.items, id, now.background, { asked: p.asked }).repair).slice(0, 12) : []
  const missing = made.missing + made.photos.length
  return {
    ...(made.fresh.length && { added: made.fresh.map((id) => ({ id, name: byId.get(id)?.graphic?.name })) }),
    ...(missing && { missing: missing + ' pictures are shown as boxes.' }),
    ...(found.length && { problems: found, note: 'Repair these when the user did not ask for them.' }),
  }
}
