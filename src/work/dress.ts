import type { Token } from '../studio/model'
import { artwork } from './brand'
import type { Brand } from './kind'
import { run, type Item, type Items, type WorkKind } from './model'
import { models } from './models'

// What a new file is made of when its project has a style, here and on the site.
export function startingIn(brand: Brand | undefined, kind: WorkKind, initial = models[kind].blank()): Item[] {
  const items: Items = new Map(initial.map((i) => [i.id, i]))
  const edits = brand && models[kind].dress?.(items, brand)
  if (edits) for (const [id, item] of run(items, edits).now) if (item) items.set(id, item)
  return [...items.values()]
}
const slug = (name: string) => name.toLowerCase().trim().replace(/\s*\/\s*/g, '-')
// In a design the brand is a set of tokens. Layers point to them, so they follow.
export function brandTokens(list: Token[], brand?: Brand): Token[] {
  if (!brand) return list
  const wanted: [string, Token['kind'], string][] = [
    ...brand.colors.map((c): [string, Token['kind'], string] => ['brand/' + slug(c.name), 'Colors', c.value.toLowerCase()]),
    ...(['heading', 'body'] as const).flatMap((k): [string, Token['kind'], string][] => (brand[k] ? [['brand/font-' + k, 'Font family', brand[k]!]] : [])),
  ]
  const next = [...artwork(list, brand)]
  for (const [name, kind, value] of wanted) {
    const i = next.findIndex((t) => t.name === name && t.kind === kind)
    if (i < 0) next.push({ id: crypto.randomUUID(), name, kind, value, set: 'Brand' })
    else {
      const { alias: _, modes: __, ...t } = next[i]
      if (t.value !== value || next[i].alias) next[i] = { ...t, value }
    }
  }
  return next
}
