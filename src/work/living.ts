import { z } from 'zod'
import { related } from '../studio/gestures'
import type { Placement, Project } from '../studio/model'
import { groundKey, looks, type Art, type Drawing, type Ground, type Kind, type Part, type Source, type Where } from './kind'
import { alpha, contrast, dark, ends, luminance, mix, readable } from './legible'
import { run, type Edit, type Items, type WorkKind } from './model'
import { models } from './models'
import { Issue } from '../studio/issue'

export type File = Pick<Project, 'id' | 'name' | 'kind' | 'version' | 'archived'> & { items: Items; design?: Project }
export type Painter<T> = {
  open(id: string): Promise<File>
  shades(file: string, id: string): Promise<string[]>
  frame(p: Project, items: Placement[], frame: Placement, width: number): Promise<T>
  draw(file: string, kind: WorkKind, items: Items, part?: string, on?: string[]): Promise<{ drawing: Drawing; paint(d: Drawing, width: number): Promise<T> } | undefined>
  keep(file: string, image: T, edge?: string): Promise<string>
}
const kindOf = (p: File) => {
  if (!p.kind || p.kind === 'design') throw new Issue('This file is a design. Use the design tools.')
  return models[p.kind]
}

// Parts of one file inside another: a diagram in a document, a chart on a slide. The
// other file keeps a picture, so it always has something to show, and knows where it is
// from, so the picture can follow.

const look = z.enum(looks)
type Look = z.infer<typeof look>
export const paper = '#ffffff'
// Only these draw on a page of their own colour that they can do without.
const loose = (kind?: string) => kind === 'diagram' || kind === 'sheet' || kind === 'circuit'

const frames = (p: File) =>
  p.design!.boards.flatMap((b) => b.items.filter((i) => !i.hidden && i.graphic?.type === 'Frame' && !b.items.some((v) => v.id === i.parentFrame)).map((item) => ({ item, board: b })))

export function partsIn(p: File): Part[] {
  const kind = p.kind ?? 'design'
  if (kind === 'design') return frames(p).map(({ item, board }) => ({ id: item.id, name: item.graphic!.name || 'Frame', hint: p.design!.boards.length > 1 ? board.name : undefined }))
  return models[kind].parts?.(p.items) ?? []
}

// How large its letters are, from the drawing itself.
function letters(svg: string): { text?: number; small?: number } {
  const seen = new Map<number, number>()
  for (const [, tag, words] of svg.matchAll(/<text\b([^>]*)>([^<]*)</g)) {
    const size = Number(/font-size="([\d.]+)"/.exec(tag)?.[1])
    if (size && words.trim()) seen.set(size, (seen.get(size) ?? 0) + words.length)
  }
  const sizes = [...seen].sort((a, b) => a[0] - b[0])
  if (!sizes.length) return {}
  let half = sizes.reduce((n, [, c]) => n + c, 0) / 2
  return { small: sizes[0][0], text: sizes.find(([, c]) => (half -= c) <= 0)![0] }
}
// A drawing on a page of its own colour, with the same room on all sides.
function onPage(d: Drawing, fill: string): Drawing {
  const room = Math.round(Math.max(16, Math.min(40, Math.min(d.w, d.h) * 0.08))),
    w = d.w + room * 2,
    h = d.h + room * 2
  return {
    w,
    h,
    svg:
      `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg"><rect width="${w}" height="${h}" rx="${room / 2}" fill="${fill}"/>` +
      d.svg.replace('<svg ', `<svg x="${room}" y="${room}" width="${d.w}" height="${d.h}" `) +
      '</svg>',
  }
}
// The darkest and the lightest of a picture, without the few pixels at either end.
export function shades(data: ArrayLike<number>, channels: number) {
  const list: string[] = []
  for (let i = 0; i < data.length; i += channels) list.push('#' + ((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]).toString(16).padStart(6, '0'))
  list.sort((a, b) => luminance(a) - luminance(b))
  return [list[Math.floor(list.length * 0.04)], list[Math.floor(list.length * 0.96)]]
}
async function colorsOf<T>(painter: Painter<T>, file: string, ground: Ground) {
  const list = ground.colors.filter((c) => alpha(c) === 1)
  for (const id of ground.pictures) list.push(...(await painter.shades(file, id)))
  return ends(list.length ? list : [paper])
}

const missing = (p: File) => new Issue('This part is no longer in ' + p.name + '.')
// The part as it looks on these colours.
export async function sketch<T>(painter: Painter<T>, p: File, item: string | undefined, how: Look, on: string[]) {
  const kind = p.kind ?? 'design'
  if (kind === 'design') {
    const found = item ? frames(p).find((f) => f.item.id === item) : frames(p)[0]
    if (!found) throw missing(p)
    const { item: frame, board } = found
    const sizes = related(board.items, [frame.id]).flatMap((i: Placement) => (i.graphic?.type === 'Text' && !i.hidden ? [i.graphic.size] : [])).sort((a, b) => a - b)
    const art: Art = { w: frame.w, h: frame.h, small: sizes[0], text: sizes[sizes.length >> 1] }
    return {
      art,
      paint: (width: number) => painter.frame(p.design!, board.items, frame, Math.min(width, (8000 * frame.w) / frame.h)),
    }
  }
  const items = p.items,
    base = item?.split('!')[0]
  if (base && !items.has(base) && !/^page-\d+$/.test(base) && !models[kind].parts?.(items).some((v) => v.id === item)) throw missing(p)
  const free = loose(kind),
    // On a photo with dark and light places no colour is right, so it brings its page.
    paged = free && (how === 'page' || (how === 'auto' && !readable(on)))
  const made = await painter.draw(p.id, kind, items, item, free ? (paged || how === 'clear' ? [paper] : on) : undefined)
  if (!made) throw new Issue('There is no picture of this kind of file.')
  const d = paged ? onPage(made.drawing, paper) : made.drawing
  return { art: { w: d.w, h: d.h, ...(d.letters ?? letters(d.svg)) } satisfies Art, paint: (width: number) => made.paint(d, width) }
}
// Twice as fine as it is large, within reason.
const wide = (a: Art) => Math.round(Math.max(900, Math.min(2600, a.w * 2.5)))
async function finish<T>(painter: Painter<T>, target: File, from: File, item: string | undefined, how: Look, ground: Ground) {
  const on = await colorsOf(painter, target.id, ground)
  const { art, paint } = await sketch(painter, from, item, how, on)
  const png = await paint(wide(art))
  const edge = !loose(from.kind) && on.every((c) => contrast(c, on[0]) < 3) ? mix(on[0], dark(on[0]) ? paper : '#000000', 0.2) : undefined
  const source: Source = {
    file: from.id,
    ...(item ? { item } : {}),
    rev: from.version,
    look: how,
    ground: groundKey(ground),
    ratio: art.w / art.h,
    ...(art.small ? { small: art.small / art.w } : {}),
  }
  return { art, source, png, edge }
}
function hostOf(p: File): Kind & { host: NonNullable<Kind['host']> } {
  const kind = kindOf(p)
  if (!kind.host) throw new Issue('Parts of other files cannot go into ' + (kind.kind === 'sheet' ? 'a sheet' : 'this file') + '.')
  return kind as ReturnType<typeof hostOf>
}
async function sourceOf<T>(painter: Painter<T>, target: File, file: string) {
  if (file === target.id) throw new Issue('Choose another file.')
  const from = await painter.open(file)
  if (from.archived) throw new Issue('The other file is in the trash.')
  // A file that already shows this one, even through others, would show itself.
  const seen = new Set([file]),
    todo = [from]
  for (let p = todo.pop(); p; p = todo.pop())
    for (const id of usedBy(p.items)) {
      if (id === target.id) throw new Issue(from.name + ' already uses ' + target.name + ', so this would be circular.')
      if (seen.has(id)) continue
      seen.add(id)
      try {
        todo.push(await painter.open(id))
      } catch {
        // Its source is gone. Nothing leads further from there.
      }
    }
  return from
}
export const usedBy = (items: Items) =>
  [...items.values()].flatMap((i) => {
    const file = (i.source as Source | undefined)?.file
    return typeof file === 'string' ? [file] : []
  })
const after = (items: Items, edits: Edit[]) => {
  const next: Items = new Map(items)
  for (const [id, item] of run(items, edits).now) if (item) next.set(id, item)
    else next.delete(id)
  return next
}

export const insertInput = z.strictObject({
  from: z.string().uuid(),
  item: z.string().max(64).optional(),
  look: look.default('auto'),
  // A table can also become one of this file. Then it is no longer linked.
  as: z.enum(['picture', 'table']).default('picture'),
  where: z
    .strictObject({ part: z.string().max(64).optional(), after: z.string().max(64).optional(), x: z.number().optional(), y: z.number().optional() })
    .default({}),
})
// The edits that put a part of another file here. The caller saves them, so an editor
// can take them back like any other step.
export async function insertion<T>(painter: Painter<T>, target: File, input: z.infer<typeof insertInput>) {
  if (input.as === 'picture') hostOf(target)
  const from = await sourceOf(painter, target, input.from),
    parts = partsIn(from),
    // Only what the list has, or cells of a sheet that were chosen by hand.
    item = input.item ?? parts[0]?.id
  if (!item) throw new Issue(from.name + ' is still empty.')
  const items = target.items
  if (input.as === 'table') {
    const { adopt } = kindOf(target),
      table = from.kind && from.kind !== 'design' ? models[from.kind].table?.(from.items, item) : undefined
    if (!adopt) throw new Issue('This file has no tables.')
    if (table?.code && target.kind === 'sheet') throw new Issue('A sheet takes tables only.')
    if (!table) throw new Issue('This part is not a table. ' + (parts.some((p) => p.table) ? 'These are: ' + parts.filter((p) => p.table).map((p) => p.id).join(', ') + '.' : from.name + ' has none.'))
    return { ...adopt(items, table, input.where as Where), from: from.name, part: table.title }
  }
  const { host } = hostOf(target)
  const put = (art: Art) => {
    try {
      return host.place(items, art, input.where as Where)
    } catch (e) {
      throw new Issue(e instanceof Error ? e.message : String(e))
    }
  }
  // Where it stands decides what is behind it, and that can change its size.
  const first = put((await sketch(painter, from, item, input.look, [paper])).art)
  const trial = after(items, first.edits)
  const made = await finish(painter, target, from, item, input.look, host.ground(trial, first.id))
  const { id, edits } = put(made.art)
  const { name, alt } = told(from, item, parts)
  const picture = await painter.keep(target.id, made.png, made.edge)
  return {
    id,
    edits: edits.map((e): Edit => (e.id === id ? { id, data: { ...(e as { data: object }).data, picture, source: made.source, ...describe(target, alt) } as never } : e)),
    from: from.name,
    part: name,
  }
}
// What it shows, in words, for whoever cannot see it.
function told(from: File, item: string, parts = partsIn(from)) {
  const name = parts.find((p) => p.id === item)?.name,
    base = item.split('!')[0]
  const words = (loose(from.kind) && from.kind !== 'sheet' ? [...from.items.values()].filter((i) => (from.kind === 'circuit' ? base === 'wiring' && i.type === 'part' : i.in === base && i.type !== 'link')).map((i) => models[from.kind as 'diagram'].words(i).trim().split('\n')[0]) : [])
    .filter(Boolean)
    .slice(0, 12)
    .join(', ')
  const title = name && name !== from.name && !/^(Page|Sheet) \d+$/.test(name) ? from.name + ', ' + name : from.name
  return { name, title, alt: (title + (words ? ': ' + words : '')).slice(0, 300) }
}
const describe = (p: File, alt: string) => (p.kind === 'motion' ? { name: alt.slice(0, 80) } : p.kind === 'diagram' ? {} : { alt })

// Draws the part again, for what is behind it now, and keeps its place.
export async function renew<T>(painter: Painter<T>, p: File, id: string, how?: Look) {
  const item = p.items.get(id),
    was = item?.source as Source | undefined
  if (!was || typeof item!.picture !== 'string') throw new Issue('This is not a part of another file.')
  const { host } = hostOf(p),
    from = await sourceOf(painter, p, was.file)
  const made = await finish(painter, p, from, was.item, how ?? was.look ?? 'auto', host.ground(p.items, id))
  const picture = await painter.keep(p.id, made.png, made.edge)
  const update = (items: Items): Edit => {
    const current = items.get(id)
    if (!current || (current.source as Source | undefined)?.file !== was.file || current.picture !== item!.picture) throw new Issue('It was removed or changed in the meantime.')
    const old = was.ratio ?? undefined
    const size = old === undefined || Math.abs(old / made.source.ratio! - 1) > 0.01 ? host.fit(items, current, made.source.ratio!) : undefined
    // Words of its own stay. The ones it got from the diagram follow the diagram.
    const words = (from.kind === 'diagram' || from.kind === 'circuit') && was.item && typeof current.alt === 'string' ? told(from, was.item) : undefined
    const alt = words && String(current.alt).startsWith(words.title + ': ') ? { alt: words.alt } : {}
    return { id, set: { ...size, ...alt, picture, source: made.source } }
  }
  return { update, label: 'Brought a part of ' + from.name + ' up to date' }
}
