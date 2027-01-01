import { childrenOf, inOrder, many, newId, withInside, type Edit, type Item, type Items, type WorkKind } from './model'
import type { Where } from './kind'
import { moduleOf } from '../kinds/modules'

// A piece of a file that is kept in the library and put into other files: a cover, a slide, a few
// shapes, a scene. It is kept as a small whole file with `take`, the items that make the piece, so
// it can be drawn and opened like any other. Runs on the server and in the browser.
export type Piece = { items: Item[]; take: string[] }
const settings = ['deck', 'page', 'styles', 'film']
const aside = ['comment', 'suggestion', 'chunk', 'media', 'lut', 'marker', 'style', 'source']

// Goes through everything an item names, and puts what f gives in its place.
function named<T>(kind: WorkKind, value: T, f: (id: string) => string, key = ''): T {
  // The end of a wire is a part and its pin: esp.D4.
  const dot = kind === 'circuit' && typeof value === 'string' && moduleOf(kind).refs!.includes(key) ? value.indexOf('.') : -1
  if (typeof value === 'string' && dot > 0) return (f(value.slice(0, dot)) + value.slice(dot)) as T
  if (typeof value === 'string') return (moduleOf(kind).refs?.includes(key) ? f(value) : key === 'link' && value[0] === '#' ? '#' + f(value.slice(1)) : value) as T
  if (Array.isArray(value)) return value.map((v) => named(kind, v, f, key)) as T
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, named(kind, v, f, kind === 'sheet' && key === 'columns' ? 'style' : k)])) as T
}
const namedIn = (kind: WorkKind, i: Item) => {
  const found: string[] = [],
    { id: _, in: __, ...rest } = i
  named(kind, rest, (id) => (found.push(id), id))
  return found
}

// `cut` writes down where something stands that its layout or its group had placed.
export type Cut = (items: Items, item: Item) => Item
export function cutPiece(kind: WorkKind, items: Items, ids: string[], cut: Cut = (_, i) => i): Piece {
  const top = moduleOf(kind).top
  // Parts of a group come with the whole group, so everything keeps its place.
  const whole = (id: string) => {
    let i = items.get(id)
    while (i?.in && (kind === 'sheet' || items.get(i.in)?.in)) i = items.get(i.in)
    return i
  }
  let roots = [...new Set(ids.map(whole))].filter((i): i is Item => !!i && !aside.includes(i.type) && (!settings.includes(i.type) || i.type === top))
  if (roots.some((i) => i.type === top)) roots = roots.filter((i) => i.type === top)
  // Everything on one slide, page or scene.
  else roots = roots.filter((i) => i.in === roots[0].in)
  const holder = roots[0]?.in ? items.get(roots[0].in) : undefined
  const near = holder ? (childrenOf(items.values()).get(holder.id) ?? []) : []
  const inside = withInside(items.values(), roots.map((i) => i.id))
  if (kind === 'diagram' && holder) {
    const holds = (l: Item) => ['from', 'to'].every((k) => !(l[k] as { id?: string })?.id || inside.has((l[k] as { id: string }).id))
    // Lines come along when both of their ends do.
    roots = [...roots.filter((i) => i.type !== 'link'), ...near.filter((i) => i.type === 'link' && holds(i) && (inside.has(i.id) || (i.from as { id?: string }).id))]
    for (const id of [...inside]) if (items.get(id)?.type === 'link' && !roots.some((r) => r.id === id) && items.get(id)?.in === holder.id) inside.delete(id)
    for (const r of roots) inside.add(r.id)
  }
  // Wires come along when both of their ends do, and a board brings its program.
  if (kind === 'circuit') {
    const own = roots.filter((i) => i.type !== 'wire' && i.type !== 'code'),
      has = new Set(own.map((i) => i.id))
    roots = [...own, ...[...items.values()].filter((i) => (i.type === 'wire' && [i.a, i.b].every((e) => has.has(String(e).split('.')[0]))) || (i.type === 'code' && has.has(String(i.for))))]
    inside.clear()
    for (const r of roots) inside.add(r.id)
  }
  if (!roots.length) throw Error('Choose something in the file first.')
  // What it needs: the sound of a clip, the mask of a layer, the source of a citation.
  if (kind !== 'circuit') for (const id of inside) {
    for (const other of namedIn(kind, items.get(id)!)) {
      const i = items.get(other)
      if (!i || inside.has(other) || settings.includes(i.type) || (i.type === top && kind !== 'motion')) continue
      if (i.in && i.in === holder?.id) roots.push(i)
      else if (i.in || (kind === 'doc' && i.type !== 'source')) continue
      for (const v of withInside(items.values(), [other])) inside.add(v)
    }
  }
  const keep = [...items.values()].filter((i) => inside.has(i.id) || (settings.includes(i.type) && i.type !== top) || i === holder)
  const first = new Set(roots.map((i) => i.id))
  return {
    take: roots.sort(inOrder).map((i) => i.id),
    items: keep.sort(inOrder).map((i) => (first.has(i.id) ? cut(items, i) : i === holder && kind === 'slides' ? { id: i.id, type: i.type, at: i.at, layout: 'blank', ...(i.background !== undefined && { background: i.background }) } : i)),
  }
}

// How a kind makes a piece fit into another file.
export type Fit = (from: Items, to: Items, take: string[], where: Where) => (item: Item, root: boolean) => Item
export function placePiece(kind: WorkKind, to: Items, piece: Piece, where: Where, fit?: Fit): { ids: string[]; edits: Edit[] } {
  const from: Items = new Map(piece.items.map((i) => [i.id, i])),
    top = moduleOf(kind).top
  const roots = piece.take.map((id) => from.get(id)).filter((i): i is Item => !!i)
  if (!roots.length) throw Error('This piece is empty.')
  const whole = roots[0].type === top || !top
  const inside = childrenOf(to.values()),
    all = inside.get('') ?? []
  const parts = all.filter((i) => i.type === top)
  const page = whole ? undefined : (parts.find((i) => i.id === where.part) ?? parts[0])
  if (!whole && !page) throw Error('Add a ' + top + ' first.')
  const body = withInside(piece.items, piece.take)
  const extra = piece.items.filter((i) => !body.has(i.id) && !(settings.includes(i.type) && i.type !== top) && i.id !== roots[0].in)
  const same = (a: Item, b?: Item) => !!b && JSON.stringify({ ...a, at: '' }) === JSON.stringify({ ...b, at: '' })
  // The same style or source is there already.
  const known = new Set(extra.filter((i) => ['style', 'source'].includes(i.type) && same(i, to.get(i.id))).map((i) => i.id))
  const fresh = new Map<string, string>()
  for (const i of [...extra, ...piece.items.filter((v) => body.has(v.id))]) if (!known.has(i.id)) fresh.set(i.id, newId())
  // Between its new neighbours. Two of them can have the same key, so it looks for a higher one.
  const list = page ? (inside.get(page.id) ?? []) : !top ? all.filter((i) => !settings.includes(i.type) && i.type !== 'source') : parts
  const at = where.first ? 0 : page ? list.length : list.findIndex((i) => i.id === (where.after ?? where.part)) + 1 || list.length
  const before = list[at - 1]?.at ?? (page ? undefined : all.filter((i) => list[0] && i.at < list[0].at).at(-1)?.at)
  const suit = fit?.(from, to, piece.take, where) ?? ((i: Item) => i)
  const keys = many(roots.length, before, list.slice(at).find((i) => i.at > (before ?? ''))?.at)
  const last = many(extra.length, keys.at(-1)! > (all.at(-1)?.at ?? '') ? keys.at(-1) : all.at(-1)?.at)
  const edits = [...extra, ...piece.items.filter((i) => body.has(i.id))].flatMap((i): Edit[] => {
    if (known.has(i.id)) return []
    const root = piece.take.indexOf(i.id),
      id = fresh.get(i.id)!
    const { id: _, in: up, ...rest } = suit(i, root >= 0)
    const data = { ...named(kind, rest, (v) => fresh.get(v) ?? v), type: i.type, at: i.at } as Omit<Item, 'id'>
    if (root >= 0) {
      data.at = keys[root]
      if (page) data.in = page.id
    } else if (body.has(i.id) || (up && fresh.has(up))) data.in = fresh.get(up!)!
    else data.at = last[extra.indexOf(i)]
    return [{ id, data }]
  })
  // What holds something comes before it.
  const old = new Map([...fresh].map(([a, b]) => [b, a]))
  const depth = (e: Edit) => {
    let n = 0
    for (let i = from.get(old.get(e.id)!); i?.in && n < 60; i = from.get(i.in)) n++
    return n
  }
  const deep = new Map(edits.map((e) => [e, depth(e)]))
  return { ids: piece.take.map((id) => fresh.get(id)!), edits: edits.sort((a, b) => deep.get(a)! - deep.get(b)!) }
}
