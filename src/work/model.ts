// What every kind of file is made of. A file is a set of small items, and every
// change, by a person or an agent, is a list of edits to them.
export const workKinds = ['slides', 'doc', 'sheet', 'diagram', 'motion', 'circuit'] as const
export type WorkKind = (typeof workKinds)[number]
export type FileKind = 'design' | WorkKind
export type Item = {
  id: string
  type: string
  // The item that holds it, such as a slide, a sheet or a page.
  in?: string
  // Its place among its neighbours. See between().
  at: string
  [field: string]: unknown
}
export type Edit =
  // A whole new item. It replaces one with the same id.
  | { id: string; data: Omit<Item, 'id'> & { id?: string } }
  // Single fields: a path such as "style/size", and null to remove it.
  | { id: string; set: Record<string, unknown> }
  // Takes away the item. What it holds goes with it, see withInside().
  | { id: string; drop: true }
export type Change = { rev: number; at: number; by: string; agent?: string; label: string }
export type Pull = { rev: number; items: { id: string; data: Item | null }[]; whole?: boolean }
export type Problem = { id?: string; cell?: string; level: 'error' | 'warning'; text: string; repair?: Edit[] }

export const limits = { items: 60_000, item: 400_000, edits: 5000, file: 40_000_000 }
export const itemId = /^[\w-]{1,64}$/

export const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12)

const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
// A key that sorts between two others, so moving something changes one item.
// It starts with a whole number, which counts up at the end of a list and down at
// its start, so the keys of long lists stay short. The first letter says how many
// digits the number has: a is one, b is two, and Z, Y and so on lie before zero.
const lengthOf = (head: string) => (head >= 'a' ? head.charCodeAt(0) - 96 : 91 - head.charCodeAt(0))
const wholeOf = (key: string) => key.slice(0, lengthOf(key[0]) + 1)
export const orderKey = (key: string) =>
  /^[A-Za-z][0-9A-Za-z]{1,120}$/.test(key) && key.length > lengthOf(key[0]) && (key.length === lengthOf(key[0]) + 1 || !key.endsWith('0'))
function step(whole: string, by: 1 | -1): string {
  const head = whole[0],
    list = [...whole.slice(1)]
  for (let i = list.length - 1; i >= 0; i--) {
    const n = digits.indexOf(list[i]) + by
    if (n >= 0 && n < digits.length) {
      list[i] = digits[n]
      return head + list.join('')
    }
    list[i] = by > 0 ? digits[0] : digits.at(-1)!
  }
  const next = head === 'Z' && by > 0 ? 'a' : head === 'a' && by < 0 ? 'Z' : String.fromCharCode(head.charCodeAt(0) + by)
  return next + (by > 0 ? digits[0] : digits.at(-1)!).repeat(lengthOf(next))
}
// The middle of two fractions. They never end in the lowest digit.
function half(a: string, b?: string): string {
  let same = 0
  if (b !== undefined) while ((a[same] ?? digits[0]) === b[same]) same++
  if (same) return b!.slice(0, same) + half(a.slice(same), b!.slice(same))
  const low = a ? digits.indexOf(a[0]) : 0,
    high = b === undefined ? digits.length : digits.indexOf(b[0])
  if (high - low > 1) return digits[(low + high) >> 1]
  if (b !== undefined && b.length > 1) return b[0]
  return digits[low] + half(a.slice(1))
}
export function between(a?: string, b?: string): string {
  if (a && b && a >= b) throw Error('These keys are not in order.')
  if (!a && !b) return 'a0'
  if (!a) {
    const whole = wholeOf(b!)
    return whole < b! ? whole : step(whole, -1)
  }
  const whole = wholeOf(a)
  if (!b) return step(whole, 1)
  if (whole === wholeOf(b)) return whole + half(a.slice(whole.length), b.slice(whole.length))
  const next = step(whole, 1)
  return next < b ? next : whole + half(a.slice(whole.length))
}
export function many(count: number, a?: string, b?: string): string[] {
  if (!count) return []
  if (b === undefined) {
    const list: string[] = []
    for (let i = 0; i < count; i++) list.push((a = between(a)))
    return list
  }
  const middle = between(a, b),
    before = (count - 1) >> 1
  return [...many(before, a, middle), middle, ...many(count - 1 - before, middle, b)]
}
export const inOrder = (a: Item, b: Item) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// The key for something new at this place in a list. Two people can have given two
// items the same key at the same moment, so it looks for one that is higher.
export function slot(list: Item[], index = list.length) {
  const a = list[index - 1]?.at
  let next = index
  while (a && list[next] && list[next].at <= a) next++
  return between(a, list[next]?.at)
}

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const unsafe = /(^|\/)(__proto__|prototype|constructor)(\/|$)/
// Lists are replaced as a whole. Only fields of objects have a path.
export function get(item: unknown, path: string): unknown {
  let v = item
  for (const key of path.split('/')) {
    if (!plain(v) || !Object.hasOwn(v, key)) return undefined
    v = v[key]
  }
  return v
}
function put(v: Record<string, unknown>, keys: string[], value: unknown): Record<string, unknown> {
  const [key, ...rest] = keys
  if (!rest.length) {
    if (value !== null && value !== undefined) return { ...v, [key]: value }
    if (!Object.hasOwn(v, key)) return v
    const { [key]: _, ...others } = v
    return others
  }
  const inner = plain(v[key]) ? (v[key] as Record<string, unknown>) : undefined
  if (!inner && (value === null || value === undefined)) return v
  return { ...v, [key]: put(inner ?? {}, rest, value) }
}
export class BadEdit extends Error {}
export function apply(item: Item | undefined, edit: Edit): Item | undefined {
  if ('drop' in edit) return undefined
  if ('data' in edit) return { ...edit.data, id: edit.id } as Item
  if (!item) throw new BadEdit('There is no item ' + edit.id + ' to change.')
  let next: Record<string, unknown> = item
  for (const [path, value] of Object.entries(edit.set)) {
    if (!path || path === 'id' || unsafe.test(path)) throw new BadEdit('The field ' + path + ' cannot be set.')
    next = put(next, path.split('/'), value)
  }
  return next as Item
}
// The edit that brings back what was there.
export function inverse(item: Item | undefined, edit: Edit): Edit {
  if (!item) return { id: edit.id, drop: true }
  if (!('set' in edit)) return { id: edit.id, data: item }
  const set: Record<string, unknown> = {}
  for (const path of Object.keys(edit.set)) {
    // A path may make objects on its way. Then the first new one goes away again.
    const keys = path.split('/')
    // Table cell dictionaries can be created independently by different editors.
    if (item.type === 'table' && /^(0|[1-9]\d{0,2}),(0|[1-9]\d?)$/.test(keys[1] ?? '') && (keys[0] === 'styles' || keys[0] === 'cellText')) {
      set[path] = get(item, path) ?? null
      continue
    }
    let known = 1
    while (known < keys.length && plain(get(item, keys.slice(0, known).join('/')))) known++
    const at = keys.slice(0, known).join('/')
    set[at] = get(item, at) ?? null
  }
  return { id: edit.id, set }
}
export type Items = Map<string, Item>
// Runs edits one after the other and says what they touched and how to go back.
export function run(items: { get(id: string): Item | undefined }, edits: Edit[]) {
  const now = new Map<string, Item | undefined>()
  const back: Edit[] = []
  for (const edit of edits) {
    const before = now.has(edit.id) ? now.get(edit.id) : items.get(edit.id)
    if ('drop' in edit && !before) continue
    back.unshift(inverse(before, edit))
    now.set(edit.id, apply(before, edit))
  }
  return { now, back }
}
export function childrenOf(items: Iterable<Item>) {
  const inside = new Map<string, Item[]>()
  for (const i of items) {
    const list = inside.get(i.in ?? '')
    if (list) list.push(i)
    else inside.set(i.in ?? '', [i])
  }
  for (const list of inside.values()) list.sort(inOrder)
  return inside
}
// Dropping a slide also drops what is on it.
export function withInside(items: Iterable<Item>, ids: Iterable<string>) {
  const inside = childrenOf(items),
    all = new Set<string>(),
    next = [...ids]
  for (let id; (id = next.pop()) !== undefined;) {
    if (all.has(id)) continue
    all.add(id)
    for (const child of inside.get(id) ?? []) next.push(child.id)
  }
  return all
}

// Agents say where something goes in words: after or before a neighbour, else at
// the end. Here that becomes an order key.
export function seat(items: Items, edits: (Edit & { after?: string; before?: string })[]): Edit[] {
  const made = new Map<string, Item>()
  const known = (id: string) => made.get(id) ?? items.get(id)
  const lists = new Map<string, Item[]>()
  const inside = childrenOf(items.values())
  const list = (id = '') => {
    if (!lists.has(id)) lists.set(id, [...(inside.get(id) ?? [])])
    return lists.get(id)!
  }
  return edits.map(({ after, before, ...edit }) => {
    if ('drop' in edit) return edit as Edit
    const old = known(edit.id)
    const data = 'data' in edit ? edit.data : undefined
    if (data?.at || (!data && !after && !before)) return edit as Edit
    const next = after ?? before
    const parent = ((data ? data.in : (edit as { set: Record<string, unknown> }).set.in) as string | undefined) ?? (next ? known(next)?.in : old?.in)
    const all = list(parent).filter((i) => i.id !== edit.id)
    let i = all.length
    if (next) {
      const found = all.findIndex((v) => v.id === next)
      if (found < 0) throw new BadEdit(`Item ${edit.id}: ${next} is not in the same place.`)
      i = found + (after ? 1 : 0)
    }
    const at = slot(all, i)
    const seated = { ...(old ?? { id: edit.id, type: '' }), ...data, id: edit.id, at, ...(parent ? { in: parent } : {}) } as Item
    all.splice(i, 0, seated)
    lists.set(parent ?? '', all)
    made.set(edit.id, seated)
    return data
      ? { id: edit.id, data: { ...data, at, ...(parent ? { in: parent } : {}) } }
      : { id: edit.id, set: { ...(edit as { set: Record<string, unknown> }).set, at, ...(parent !== old?.in ? { in: parent ?? null } : {}) } }
  })
}
