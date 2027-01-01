import { childrenOf, type Items } from '../../work/model'
import { config, place, type Page } from './layout'

export function contents(items: Items) {
  const tree = childrenOf(items.values()),
    inside = (id = '') => tree.get(id) ?? [],
    pages = inside().filter((i) => i.type === 'slide') as Page[]
  const d = config(inside().find((i) => i.type === 'deck'))
  const boxes = (s: Page) => place(d, s, inside(s.id), inside)
  return { d, pages, inside, boxes }
}
