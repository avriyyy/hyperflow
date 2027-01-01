import type { Template } from '../model'
import { between, type Item } from '../../work/model'

export function start(kind: Template['kind'], id: string, title: string, group: string, tags: string, about: string) {
  const items: Item[] = []
  const template: Template = { kind, id, title, group, language: tags.startsWith('id ') ? 'id' : 'en', tags: tags.split(' '), about, items }
  function put(type: string, fields: Record<string, unknown>, parent?: string, key = 'part' + items.length) {
    items.push({ id: key, at: between(items.at(-1)?.at), type, ...(parent ? { in: parent } : {}), ...fields })
    return key
  }
  return { template, put }
}
