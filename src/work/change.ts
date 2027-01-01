import { z } from 'zod'
import { shared, type Kind } from './kind'
import { BadEdit, itemId, limits, newId, orderKey, run, seat, withInside, type Edit, type Item, type Items } from './model'

// What a list of edits does to a file, and whether it may. It knows no database, so the app, which
// has one, and the server for agents of the web, which has none, follow the same rules.
const field = z.string().min(1).max(200)
export const edits = z
  .array(
    z.union([
      z.strictObject({ id: z.string().regex(itemId), drop: z.literal(true) }),
      z.strictObject({ id: z.string().regex(itemId), set: z.record(field, z.unknown()) }),
      z.strictObject({ id: z.string().regex(itemId), data: z.record(z.string(), z.unknown()) }),
    ]),
  )
  .max(limits.edits)

// Says what is wrong in words an agent can act on.
export function valid(kind: Kind, item: Item, items: { get(id: string): Item | undefined }) {
  const schema = { ...kind.schema, ...shared }
  const shape = Object.hasOwn(schema, item.type) && schema[item.type]
  if (!shape)
    throw new BadEdit(`Item ${item.id}: there is no type "${item.type}". Use ${Object.keys(schema).join(', ')}.`)
  const { id, type, at, in: parent, ...rest } = item
  if (typeof at !== 'string' || !orderKey(at)) throw new BadEdit(`Item ${id}: "at" is not an order key. Leave "at" out and say where it goes with after or before and the id of another item.`)
  const holder = parent === undefined ? undefined : items.get(String(parent))
  if (parent !== undefined && !holder) throw new BadEdit(`Item ${id}: there is no item ${parent} to be in.`)
  if (!(Object.hasOwn(shared, type) ? !holder : (kind.holds[holder?.type ?? ''] ?? []).includes(type)))
    throw new BadEdit(
      holder
        ? `Item ${id}: a ${holder.type} cannot hold a ${type}. ` + (kind.holds['']?.includes(type) || Object.hasOwn(shared, type) ? 'Leave "in" out, and say where it goes with after or before.' : `It goes in: ${Object.keys(kind.holds).filter((k) => k && kind.holds[k]!.includes(type)).join(', ')}.`)
        : `Item ${id}: a ${type} has to be in another item. Set "in".`,
    )
  const found = shape.safeParse(rest)
  if (!found.success) {
    const first = found.error.issues[0]
    throw new BadEdit(`Item ${id} (${type}): ${first.path.join('/') || 'fields'}: ${first.message}`)
  }
}

export type Outcome = { now: Map<string, Item | undefined>; back: Edit[]; texts: Map<string, string | null>; grown: number }
// `once` is whether an item was there before. What somebody changed that another one just removed is
// nothing to change any more, and no mistake.
export function outcome(kind: Kind, items: Items, list: Edit[], once: (id: string) => boolean = () => false): Outcome {
  // What an item holds goes with it.
  const drops = list.flatMap((e) => ('drop' in e ? [e.id] : []))
  if (drops.length) {
    const named = new Set(list.map((e) => e.id))
    list = [
      ...list,
      ...[...withInside(items.values(), drops)].filter((id) => !named.has(id)).map((id) => ({ id, drop: true as const })),
    ]
  }
  const made = new Set(list.flatMap((e) => ('data' in e ? [e.id] : [])))
  list = list.filter((e) => !('set' in e) || items.has(e.id) || made.has(e.id) || !once(e.id))
  let step = run(items, list)
  if (kind.settle) {
    const next: Items = new Map(items)
    for (const [id, v] of step.now) v ? next.set(id, v) : next.delete(id)
    const more = kind.settle(next, new Set(step.now.keys()), items)
    if (more.length) step = run(items, [...list, ...more])
  }
  const { now, back } = step
  const view = { get: (id: string) => (now.has(id) ? now.get(id) : items.get(id)) }
  const texts = new Map<string, string | null>()
  let grown = 0
  for (const [id, item] of now) {
    if (item) {
      valid(kind, item, view)
      // No item can be inside itself.
      for (let up = item.in, n = 0; up !== undefined; up = view.get(up)?.in)
        if (up === id || ++n > 60) throw new BadEdit(`Item ${id} cannot be inside itself.`)
    }
    const text = item ? JSON.stringify(item) : null
    if (text && text.length > limits.item) throw new BadEdit(`Item ${id} is too large. Split it.`)
    grown += text?.length ?? 0
    texts.set(id, text)
  }
  // Something that stays cannot lose what it is in.
  const lost = [...now].filter(([, v]) => !v).map(([id]) => id)
  if (lost.length) {
    const gone = new Set(lost)
    for (const [id, item] of now) if (item?.in !== undefined && gone.has(item.in)) throw new BadEdit(`Item ${id} would lose what it is in.`)
  }
  return { now, back, texts, grown }
}

// Edits as an agent writes them, with after and before in place of order keys.
export function asEdits(items: Items, own: Record<string, unknown>[]): Edit[] {
  const list = seat(items, own.map(({ after, before, ...e }) => ({ ...e, ...(after ? { after: String(after) } : {}), ...(before ? { before: String(before) } : {}) })) as never)
  const good = edits.safeParse(list)
  if (!good.success) throw new BadEdit('Every edit needs an id and one of data, set or drop: ' + good.error.issues[0].path.join('/') + '.')
  return list
}
// What an edit is about decides whether it can wait: comments, and taking back an own
// suggestion, never change the content.
const talk = (items: Items, e: Edit, me: string) => {
  const old = items.get(e.id)
  const type = 'data' in e ? e.data.type : old?.type
  return type === 'comment' || (type === 'suggestion' && 'drop' in e && (old!.by as { name: string }).name === me)
}
// The same edits as something the person says yes or no to. Nothing is returned as `key` when none of them has to wait.
export function waiting(items: Items, list: Edit[], by: string, v: { label: string; why?: string; on?: string; asked?: boolean }): { list: Edit[]; later: Edit[]; key?: string } {
  const now = v.asked ? [] : list.filter((e) => talk(items, e, by)),
    later = list.filter((e) => !now.includes(e))
  if (!later.length) return { list, later }
  if (later.length > 500) throw new BadEdit('A suggestion can have 500 edits. Send parts the user can accept one by one.')
  const key = 's' + newId()
  return { list: [...now, ...seat(items, [{ id: key, data: { type: 'suggestion', at: '', title: v.label, why: v.why, on: v.on, edits: later, by: { name: by, agent: true } } }])], later, key }
}
// A later change may have removed what an earlier one was about.
export function possible(items: Items, list: Edit[]) {
  const here = new Map<string, boolean>(),
    exists = (id: string) => here.get(id) ?? items.has(id),
    coming = new Set(list.flatMap((e) => ('data' in e ? [e.id] : [])))
  return list.filter((e) => {
    if ('set' in e && !exists(e.id)) return false
    const holder = 'data' in e ? (e.data.in as string | undefined) : undefined
    if (holder && !exists(holder) && !coming.has(holder)) return false
    here.set(e.id, !('drop' in e))
    return true
  })
}
