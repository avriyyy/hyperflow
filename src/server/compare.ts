import { cellsOf, type Block } from '../kinds/sheet/grid'
import type { Project } from '../studio/model'
import { bounds } from '../work/plan'
import type { Item } from '../work/model'
import { itemsAt, itemsOf, kindOf, placeOf } from './work'

const short = (v: unknown) => {
  const text = typeof v === 'string' ? v : JSON.stringify(v)
  return text === undefined ? null : text.length > 160 ? text.slice(0, 157) + '…' : typeof v === 'object' ? text : v
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const wordsIn = (v: unknown) => (Array.isArray(v) && v.length && v.every((r) => typeof r?.text === 'string') ? v.map((r) => r.text).join('') : undefined)

function differences(a: Record<string, unknown>, b: Record<string, unknown>, path = '', out: Record<string, unknown> = {}) {
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[key],
      y = b[key]
    if (same(x, y) || (!path && ['id', 'at', 'in', 'type'].includes(key))) continue
    if (plain(x) && plain(y)) differences(x, y, path + key + '/', out)
    else {
      const before = wordsIn(x),
        after = wordsIn(y)
      out[path + key] = before !== undefined && before === after ? 'Only the look of the words changed.' : [short(before ?? x ?? null), short(after ?? y ?? null)]
    }
  }
  return out
}
// What is different between two revisions of a file, as short as it can be said.
export function compare(p: Project, from: number, to = p.version) {
  const kind = kindOf(p),
    old = itemsAt(p, from),
    now = to >= p.version ? itemsOf(p) : itemsAt(p, to)
  const added: unknown[] = [],
    removed: unknown[] = [],
    changed: unknown[] = [],
    moved: string[] = []
  let letters = 0,
    more = 0
  const add = (list: unknown[], v: unknown) => {
    if (letters > bounds.compared) return more++
    letters += JSON.stringify(v).length
    list.push(v)
  }
  const about = (i: Item) => ({ id: i.id, type: i.type, text: short(kind.words(i)) || undefined })
  const cells = (i?: Item) => (i?.type === 'block' ? (cellsOf(i as unknown as Block) as Record<string, unknown>) : {})
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(id),
      b = now.get(id)
    if (a === b || same(a, b)) continue
    if ((a ?? b)!.type === 'block') add(changed, { id: (a ?? b)!.in, cells: differences(cells(a), cells(b)) })
    else if (!a) add(added, { ...about(b!), at: placeOf(p, now, id) })
    else if (!b) add(removed, about(a))
    else {
      const fields = differences(a, b)
      if (Object.keys(fields).length) add(changed, { id, type: b.type, fields, at: placeOf(p, now, id) })
      if (a.at !== b.at || a.in !== b.in) moved.push(id)
    }
  }
  return {
    from,
    to: Math.min(to, p.version),
    ...(added.length ? { added } : {}),
    ...(removed.length ? { removed } : {}),
    ...(changed.length ? { changed } : {}),
    ...(moved.length ? { moved: moved.slice(0, 100) } : {}),
    ...(more ? { more: more + ' further differences. Compare revisions that lie closer together.' } : {}),
    ...(!added.length && !removed.length && !changed.length && !moved.length ? { note: 'Nothing is different.' } : {}),
  }
}
