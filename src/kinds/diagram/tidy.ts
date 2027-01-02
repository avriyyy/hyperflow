import { BadEdit, inOrder, type Edit, type Items } from '../../work/model'
import { arrange, type Layout } from './layout'
import { compactFlow } from './compact'
import type { Page } from './schema'

// The edits that lay a page out again so nothing overlaps and few lines cross.
export async function tidy(items: Items, { part, direction, ids, compact }: { part?: string; direction?: Layout; ids?: string[]; compact?: boolean }): Promise<{ page: string; list: Edit[] }> {
  const pages = [...items.values()].filter((i) => i.type === 'page').sort(inOrder) as Page[],
    page = part ? pages.find((p) => p.id === part) : pages[0]
  if (!page) throw new BadEdit('There is no page ' + part + '. The pages are ' + pages.map((p) => p.id).join(', ') + '.')
  if (page.syntax === 'sequenceDiagram') throw new BadEdit('A sequence keeps the order of its steps. Move the lifelines with edit_file.')
  const missing = ids?.find((v) => !items.has(v))
  if (missing) throw new BadEdit('There is no item ' + missing + '.')
  const mode = direction ?? page.direction ?? 'LR',
    turned = mode === 'LR' || mode === 'mindmap' ? 'LR' : 'TB'
  const engine = (await import('@dagrejs/dagre')).default
  if (compact) {
    if (ids?.length) throw new BadEdit('Compact flow lays out a whole page. Omit ids or use normal tidy.')
    return { page: page.id, list: compactFlow(items, page, mode, engine) }
  }
  const list: Edit[] = arrange(items, page, mode, ids?.length ? new Set(ids) : undefined, false, engine)
  if (!ids?.length && turned !== (page.direction ?? 'LR')) list.push({ id: page.id, set: { direction: turned } })
  return { page: page.id, list }
}
