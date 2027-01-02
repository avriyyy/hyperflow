import { between, newId, slot, withInside, type Edit, type Item } from '../../work/model'
import type { WorkFile } from '../../work/file'
import type { Run } from '../../work/kind'
import { dimensions, ref, type Block, type Link, type Point, type End, type Page, type Side } from './schema'
import { minus, plus, type Scene } from './geometry'
import { bounds, overlaps } from './layout'

const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
// Both label editors show plain text. Keep the styling of the unchanged parts
// when editing a caption beneath a bold title or correcting a single word.
export function editLabel(runs: Run[] = [], value: string): Run[] {
  const old = runs.map((r) => r.text).join('')
  if (old === value) return runs
  if (!value || runs.length < 2) return [{ ...runs[0], text: value }]
  let start = 0, end = old.length, stop = value.length
  while (start < end && old[start] === value[start]) start++
  if (start === end) {
    const last = runs.at(-1)!
    return [...runs.slice(0, -1), { ...last, text: last.text + value.slice(start) }]
  }
  while (end > start && stop > start && old[end - 1] === value[stop - 1]) {
    end--
    stop--
  }
  let offset = 0
  return runs.flatMap((run) => {
    const from = offset
    offset += run.text.length
    if (offset <= start) return [run]
    if (from > start && from >= end) return [run]
    const text = run.text.slice(0, Math.max(0, start - from)) +
      (from <= start ? value.slice(start, stop) : '') + run.text.slice(Math.max(0, end - from))
    return text ? [{ ...run, text }] : []
  })
}

export function insertion(file: WorkFile, parent: string, data: Record<string, unknown>, id = newId()): Edit {
  return { id, data: { in: parent, at: slot(file.in(parent)), ...data } }
}
export function blockData(tool: string, p: Point, page: Page) {
  const type = tool === 'table' ? 'table' : tool === 'swimlane' || tool === 'container' ? 'group' : 'shape'
  const data = {
    type,
    ...(type === 'group'
      ? { kind: tool, text: [{ text: tool === 'container' ? 'Container' : 'Lane' }] }
      : type === 'table'
        ? { text: [{ text: 'Entity' }], rows: [{ key: 'PK', name: 'id', type: 'int' }] }
        : { shape: tool }),
    ...(page.palette?.[0] && tool !== 'text' ? { role: page.palette[0].name } : {}),
  }
  const b = dimensions(data as Block)
  return { ...data, x: Math.round(p.x - b.w / 2), y: Math.round(p.y - b.h / 2) }
}
export function connected(file: WorkFile, s: Scene, ids: string[]) {
  const all = withInside(file.items.values(), ids)
  for (const l of s.links) if (all.has(ref(l.from) ?? '') && all.has(ref(l.to) ?? '')) all.add(l.id)
  return all
}
export function erase(file: WorkFile, s: Scene, ids: string[]) {
  const all = withInside(
    file.items.values(),
    ids.filter((id) => !file.get(id)?.locked),
  )
  for (const id of all) for (const l of s.attached.get(id) ?? []) all.add(l.id)
  file.edit(
    [...all].map((id) => ({ id, drop: true })),
    'Deleted selection',
  )
}
export function clone(file: WorkFile, list: Item[], page: string, shift: Point, preserveIds = false) {
  const ids = new Map(list.map((i) => [i.id, preserveIds && !file.get(i.id) ? i.id : newId()])),
    selection: string[] = []
  let at = file.in(page).at(-1)?.at
  const edits: Edit[] = []
  for (const i of list) {
    const parent = ids.get(i.in ?? ''),
      id = ids.get(i.id)!
    const data = { ...i, id, in: parent ?? page, at: (at = between(at)) }
    const delta = parent ? { x: 0, y: 0 } : shift
    const mx = (i as Block | Link).mx
    if (mx) {
      const renamed = (id?: string) => id ? ids.get(id) ?? (file.get(id) ? id : undefined) : undefined
      Object.assign(data, { mx: { ...mx, edgeParent: renamed(mx.edgeParent), source: renamed(mx.source), target: renamed(mx.target) } })
    }
    if (i.type === 'link') {
      const translate = (p: End) => 'id' in p ? { ...p, id: ids.get(p.id) ?? p.id, fallback: p.fallback ? plus(p.fallback, delta) : undefined } : plus(p, delta)
      const l = i as Link
      Object.assign(data, {
        from: translate(l.from),
        to: translate(l.to),
        via: l.via?.map(translate),
        ...(l.message === undefined ? {} : { message: l.message + delta.y }),
      })
    } else Object.assign(data, plus(dimensions(i as Block), delta))
    if (!parent && i.type !== 'link') selection.push(id)
    edits.push({ id, data })
  }
  return { edits, selection }
}
export function group(file: WorkFile, s: Scene, ids: string[]) {
  const chosen = ids.map((id) => s.nodes.get(id)).filter((n) => n && !n.locked)
  const first = chosen[0]
  if (!first) return []
  if (first.type === 'group' && chosen.length === 1) {
    const children = file.in(first.id)
    const edits: Edit[] = children.map((i) => {
      const offset = dimensions(file.get(first.id) as Block)
      const move = (v: End) => ('id' in v ? v : plus(v, offset))
      const l = i as Link
      return {
        id: i.id,
        set: {
          in: first.in,
          ...(i.type === 'link' ? { from: move(l.from), to: move(l.to), via: l.via?.map(move) ?? null } : plus(dimensions(i as Block), offset)),
        },
      }
    })
    // WorkFile cascades a drop to unnamed descendants, including grandchildren.
    const direct = new Set(children.map((n) => n.id))
    for (const id of withInside(file.items.values(), direct)) if (!direct.has(id)) edits.push({ id, set: {} })
    file.edit([...edits, { id: first.id, drop: true }], 'Ungrouped shapes')
    return children.map((i) => i.id)
  }
  if (chosen.length < 2 || chosen.some((n) => n?.in !== first.in)) return ids
  const b = bounds(
      chosen.map((n) => dimensions(file.get(n!.id) as Block)),
      12,
    ),
    id = newId()
  const edits: Edit[] = [insertion(file, first.in!, { type: 'group', ...b }, id)]
  for (const n of chosen) edits.push({ id: n!.id, set: { in: id, ...minus(dimensions(file.get(n!.id) as Block), b) } })
  file.edit(edits, 'Grouped shapes')
  return [id]
}
export function order(file: WorkFile, ids: string[], front: boolean) {
  const edits: Edit[] = [],
    parent = file.get(ids[0])?.in,
    list = file.in(parent).slice()
  for (const id of ids) {
    const item = file.get(id)
    if (!item || item.locked || item.in !== parent) continue
    const at = slot(list, front ? list.length : 0),
      copy = { ...item, at }
    if (front) list.push(copy)
    else list.unshift(copy)
    edits.push({ id, set: { at } })
  }
  file.edit(edits, front ? 'Brought to front' : 'Sent to back')
}
export function align(file: WorkFile, ids: string[], action: string) {
  const nodes = ids.map((id) => file.get(id) as Block).filter((i) => i && ['shape', 'table', 'group', 'ink'].includes(i.type) && !i.locked)
  if (!nodes.length || nodes.some((n) => n.in !== nodes[0].in)) return
  const boxes = nodes.map((n) => ({ ...dimensions(n), id: n.id })),
    b = bounds(boxes)
  const vertical = ['top', 'middle', 'bottom', 'vertical'].includes(action),
    k = vertical ? 'y' : 'x',
    size = vertical ? 'h' : 'w'
  const distribute = action === 'vertical' || action === 'horizontal'
  boxes.sort((a, b) => a[k] - b[k])
  let pos = b[k]
  const step = (b[size] - boxes.reduce((s, n) => s + n[size], 0)) / (boxes.length - 1)
  const f = action === 'left' || action === 'top' ? 0 : action === 'center' || action === 'middle' ? 0.5 : 1
  file.edit(
    boxes.map((n) => {
      const v = distribute ? pos : b[k] + (b[size] - n[size]) * f
      pos += step + n[size]
      return { id: n.id, set: { [k]: v } }
    }),
    distribute ? 'Distributed shapes' : 'Aligned shapes',
  )
}
// The next step in the direction of the page, a sibling of this one, or a neighbour at the side somebody clicked.
export function nextShape(file: WorkFile, s: Scene, id: string, sibling: boolean, side?: Side) {
  const n = file.get(id) as Block
  if (!n || (n.type !== 'shape' && n.type !== 'table')) return
  const v = dimensions(n),
    page = s.page,
    horizontal = side ? side === 'left' || side === 'right' : page.direction !== 'TB',
    gap = page.gap ?? 96
  const direction = horizontal !== sibling ? 'x' : 'y',
    other = horizontal ? 'y' : 'x'
  const parent = s.nodes.get(n.in!) ?? { x: 0, y: 0 }
  v[direction] += ((direction === 'x' ? v.w : v.h) + (sibling ? gap / 2 : gap)) * (side === 'left' || side === 'top' ? -1 : 1)
  for (let attempts = 0; attempts < 100; attempts++) {
    const area = { ...v, ...plus(v, parent) }
    if (![...s.obstacles.near(area)].some((m) => m.in === n.in && overlaps(area, m))) break
    v[other] += (other === 'x' ? v.w : v.h) + gap / 2
  }
  const child = newId(),
    edits: Edit[] = [insertion(file, n.in!, { ...n, ...v, id: child, at: slot(file.in(n.in)), text: [], locked: false }, child)]
  const from = sibling ? s.attached.get(id)?.find((l) => ref(l.to) === id)?.from : { id, side }
  if (from) edits.push(insertion(file, page.id, { type: 'link', from, to: { id: child, side: side && opposite[side] }, at: between(slot(file.in(page.id))) }))
  file.edit(edits, sibling ? 'Added a sibling' : 'Added the next step')
  return child
}
