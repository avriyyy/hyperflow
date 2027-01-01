import { z } from 'zod'
import type { Kind } from './kind'
import { BadEdit, childrenOf, type Item, type Items, type Problem, type WorkKind } from './model'
import { models } from './models'

// How a file is told to an agent, the same in the app and on the web.
export function guideOf(kind: WorkKind) {
  const m = models[kind]
  return (
    m.guide +
    '\n\n# Fields\nEvery item also has id (your own choice: letters, numbers, - and _), type, and "in" for the item that holds it.\nWhat can be in what: ' +
    JSON.stringify(m.holds) +
    '\n' +
    (m.fields ??
      Object.entries(m.schema)
        .map(([type, shape]) => type + ': ' + JSON.stringify(z.toJSONSchema(shape, { io: 'input', unrepresentable: 'any' }), (k, v) => (k === '$schema' || (k === 'additionalProperties' && v === false) ? undefined : v)))
        .join('\n'))
  )
}
export function topicOf(kind: WorkKind, topic: string) {
  const all = models[kind].topics ?? {},
    names = Object.keys(all)
  if (!Object.hasOwn(all, topic)) throw new BadEdit(names.length ? 'There is no topic ' + topic + '. Use ' + names.join(', ') + '.' : 'This guide has no topics. Call it without one.')
  return all[topic]
}
export const troubles = (list: Problem[]) => (list.length ? list.slice(0, 40).map((v) => ({ id: v.id, level: v.level, problem: v.text, repair: v.repair })) : undefined)

// "p2", "page 2" or "2" of a document, as its outline and people write it.
export function paperOf(kind: Kind, items: Items, part: string) {
  const n = kind.on && !items.has(part) ? Number(/^(?:p|page)?[-. ]?(\d{1,4})$/i.exec(part)?.[1]) : 0
  return n > 0 && kind.on!(items, n).length ? n : undefined
}
export const nothing = (kind: Kind, part: string) => new BadEdit('There is no ' + kind.part + ' ' + part + '. Read the file without a part to see the ids.')

export async function readItems(kind: Kind, items: Items, { part, ids }: { part?: string; ids?: string[] }) {
  if (ids) {
    const all = [...new Set(ids)].map((v) => items.get(v) ?? { id: v, missing: true })
    if (JSON.stringify(all).length > 400_000) throw new BadEdit('Together these are too much for one answer. Ask for fewer.')
    return { items: all }
  }
  await kind.prepareDrawing?.(items)
  if (part) {
    const paper = paperOf(kind, items, part)
    if (!paper && !items.has(part)) throw nothing(kind, part)
    const all: Item[] = []
    if (paper) all.push(...kind.on!(items, paper).map((v) => items.get(v)!))
    else {
      const inside = childrenOf(items.values())
      const add = (i: Item) => (all.push(i), inside.get(i.id)?.forEach(add))
      add(items.get(part)!)
    }
    if (JSON.stringify(all).length > 160_000) return { note: 'Too much at once. This is the outline. Read what you need with ids.', outline: kind.outline(items, paper ? String(paper) : part) }
    return { items: all, problems: troubles(kind.check(items, new Set(all.map((i) => i.id)))) }
  }
  const talk = [...items.values()].filter((i) => (i.type === 'comment' && !i.done) || i.type === 'suggestion')
  return {
    outline: kind.outline(items),
    open: talk.length ? talk.map(({ id, type, on, title, thread }) => ({ id, type, on, title, thread })) : undefined,
    problems: troubles(kind.check(items)),
  }
}
