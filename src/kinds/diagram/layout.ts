import { childrenOf, type Items, type Edit, type Item } from '../../work/model'
import { dimensions, ref, type Block, type Box, type Link, type Page, type Point } from './schema'
type Engine = typeof import('@dagrejs/dagre').default
export type Layout = 'LR' | 'TB' | 'tree' | 'mindmap'

export const overlaps = (a: Box, b: Box, g = 0) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g
export function bounds(boxes: Iterable<Box>, pad = 0): Box {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const v of boxes) {
    x = Math.min(x, v.x)
    y = Math.min(y, v.y)
    r = Math.max(r, v.x + v.w)
    b = Math.max(b, v.y + v.h)
  }
  return x === Infinity ? { x: 0, y: 0, w: 0, h: 0 } : { x: x - pad, y: y - pad, w: r - x + pad * 2, h: b - y + pad * 2 }
}
type Vertex = Box & { id: string }
type Pair = [string, string]
// Keep the synchronous server path linear even for a very long chain or a cycle.
function ranks(nodes: Vertex[], edges: Pair[], mode: Layout, gap: number) {
  const byId = new Map(nodes.map((n) => [n.id, n])),
    incoming = new Map<string, string[]>(),
    out = new Map<string, string[]>()
  for (const [a, b] of edges) {
    if (!incoming.has(b)) incoming.set(b, [])
    if (!out.has(a)) out.set(a, [])
    incoming.get(b)!.push(a)
    out.get(a)!.push(b)
  }
  const levels = new Map<string, number>(),
    pending = new Map([...incoming].map(([k, v]) => [k, v.length]))
  const queue = nodes.filter((n) => !pending.has(n.id)).map((n) => n.id)
  const seen = new Set<string>(),
    layers: Vertex[][] = []
  let i = 0,
    next = 0
  while (seen.size < nodes.length) {
    if (i === queue.length) {
      while (seen.has(nodes[next].id)) next++
      queue.push(nodes[next].id)
    }
    const id = queue[i++]
    if (seen.has(id)) continue
    seen.add(id)
    const level = levels.get(id) ?? 0
    ;(layers[level] ??= []).push(byId.get(id)!)
    for (const child of out.get(id) ?? []) {
      if (seen.has(child)) continue
      levels.set(child, Math.max(level + 1, levels.get(child) ?? 0))
      pending.set(child, pending.get(child)! - 1)
      if (!pending.get(child)) queue.push(child)
    }
  }
  const horiz = mode === 'LR' || mode === 'mindmap',
    u = horiz ? 'x' : 'y',
    v = horiz ? 'y' : 'x',
    w = horiz ? 'w' : 'h',
    h = horiz ? 'h' : 'w'
  let along = 0
  const side = new Map<string, number>()
  for (const [depth, layer] of layers.entries()) {
    const order = (n: Vertex) => {
      const ins = incoming.get(n.id) ?? []
      return ins.reduce((s, id) => s + byId.get(id)![v], 0) / (ins.length || 1)
    }
    if (depth) layer.sort((a, b) => order(a) - order(b))
    const span = layer.reduce((m, n) => Math.max(m, n[w]), 0)
    for (const [i, n] of layer.entries())
      side.set(n.id, mode !== 'mindmap' || !depth ? 1 : depth === 1 ? (i % 2 ? -1 : 1) : (side.get(incoming.get(n.id)![0]) ?? 1))
    for (const sign of [1, -1]) {
      const row = layer.filter((n) => side.get(n.id) === sign)
      let across = (gap / 2 - row.reduce((a, n) => a + n[h] + gap / 2, 0)) / 2
      for (const n of row) {
        n[u] = sign === 1 ? along + (span - n[w]) / 2 : layers[0][0][w] - along - (span + n[w]) / 2
        n[v] = across
        across += n[h] + gap / 2
      }
    }
    along += span + gap
  }
  if (mode === 'tree')
    for (const layer of layers.reverse()) {
      let min = -Infinity
      for (const n of layer) {
        const kids = out
          .get(n.id)
          ?.map((k) => byId.get(k)!)
          .filter((c) => c.y > n.y)
        if (kids?.length) n.x = (kids[0].x + kids.at(-1)!.x + kids.at(-1)!.w - n.w) / 2
        n.x = Math.max(min, n.x)
        min = n.x + n.w + gap / 2
      }
    }
}

export function arrange(
  items: Items,
  page: Page,
  mode: Layout = page.direction ?? 'LR',
  selection?: Set<string>,
  keep = false,
  engine?: Engine,
  inside = childrenOf(items.values()),
) {
  const edits: Edit[] = [],
    gap = page.gap ?? 96
  const groups = new Map<string, Pair[]>()
  function ancestors(id: string) {
    const path = new Map<string, string>()
    let n = items.get(id)
    while (n?.in && path.size < 62 && !path.has(n.in)) {
      path.set(n.in, n.id)
      n = items.get(n.in)
    }
    return path
  }
  for (const item of items.values())
    if (item.type === 'link') {
      const l = item as Link,
        a = ref(l.from),
        b = ref(l.to)
      if (!a || !b) continue
      const left = ancestors(a),
        right = ancestors(b)
      for (const [parent, one] of left) {
        const two = right.get(parent)
        if (!two) continue
        if (one !== two) {
          if (!groups.has(parent)) groups.set(parent, [])
          groups.get(parent)!.push([one, two])
        }
        break
      }
    }
  function place(parent: Item, all: boolean, depth: number): Box {
    const fixed: Box[] = [],
      vertices: Vertex[] = [],
      original = new Map<string, Block>()
    const margin = parent.type === 'page' ? 0 : 24,
      top = margin ? 48 : 0
    if (depth < 60)
      for (const item of inside.get(parent.id) ?? []) {
        if (item.type === 'link' || item.type === 'ink') continue
        const n = item as Block
        const picked = all || !!selection?.has(n.id)
        const box = dimensions(n)
        const moving = picked && !n.locked && !n.pinned && (!keep || n.x === undefined || n.y === undefined)
        if (n.type === 'group' && !n.locked) {
          const kids = place(n, picked, depth + 1)
          if (kids.w && kids.h && picked) {
            const w = Math.max(120, kids.x + kids.w + margin, n.w ?? 0),
              h = Math.max(72, kids.y + kids.h + margin, n.h ?? 0)
            if (w !== box.w || h !== box.h) edits.push({ id: n.id, set: { w, h } })
            box.w = w
            box.h = h
          }
        }
        if (moving) {
          vertices.push({ ...box, id: n.id })
          original.set(n.id, n)
        } else fixed.push(box)
      }
    if (!vertices.length) return bounds(fixed)
    const edges = (groups.get(parent.id) ?? []).filter(([a, b]) => original.has(a) && original.has(b))
    const origin = bounds(vertices)
    if (engine && vertices.length < 600 && edges.length && ['TB', 'LR'].includes(mode)) {
      const graph = new engine.graphlib.Graph().setGraph({ rankdir: mode, nodesep: gap / 2, ranksep: gap })
      for (const n of vertices) graph.setNode('n' + n.id, { width: n.w, height: n.h })
      for (const [a, b] of edges) graph.setEdge('n' + a, 'n' + b, {})
      engine.layout(graph)
      for (const n of vertices) {
        const p = graph.node('n' + n.id)
        n.x = p.x - n.w / 2
        n.y = p.y - n.h / 2
      }
    } else ranks(vertices, edges, mode, gap)
    const extent = bounds(vertices)
    const start = { x: selection ? origin.x : margin, y: selection ? origin.y : top }
    const here = (a: Box): Point => ({ x: a.x - extent.x + start.x, y: a.y - extent.y + start.y })
    if (keep && fixed.length) {
      const old = bounds(fixed)
      if (mode === 'TB') start.y = old.y + old.h + gap
      else start.x = old.x + old.w + gap
    } else if (fixed.some((n) => overlaps(n, { ...extent, ...here(extent) }))) start.y = bounds(fixed).y + bounds(fixed).h + gap
    for (const n of vertices) {
      const before = original.get(n.id)!
      Object.assign(n, here(n))
      if (before.x !== n.x || before.y !== n.y) edits.push({ id: n.id, set: { x: n.x, y: n.y } })
    }
    return bounds([...fixed, ...vertices])
  }
  place(page, !selection?.size, 0)
  if (!keep) {
    // Corners set by hand belong to where the shapes were.
    const moved = new Set(edits.map((e) => e.id))
    for (const item of items.values())
      if (item.type === 'link' && (item as Link).via?.length && [(item as Link).from, (item as Link).to].some((end) => moved.has(ref(end) ?? ''))) edits.push({ id: item.id, set: { via: null } })
  }
  return edits
}
