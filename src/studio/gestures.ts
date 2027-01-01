import { maxSize, minSize, type Placement } from './model'
import { cornerKeys, corners } from './paint'

type Box = Pick<Placement, 'x' | 'y' | 'w' | 'h'>
export function bounds(items: Box[]) {
  const x = Math.min(...items.map((i) => i.x)),
    y = Math.min(...items.map((i) => i.y))
  return {
    x,
    y,
    w: Math.max(...items.map((i) => i.x + i.w)) - x,
    h: Math.max(...items.map((i) => i.y + i.h)) - y,
  }
}

export function contains(parent: Box, child: Box) {
  return (
    parent.x <= child.x &&
    parent.y <= child.y &&
    parent.x + parent.w >= child.x + child.w &&
    parent.y + parent.h >= child.y + child.h
  )
}

// The lookup belongs to one layout pass. Reflow can mutate the same array.
export function frameLookup(items: Placement[]) {
  const frames = items.filter((i) => i.graphic?.type === 'Frame')
  const byId = new Map(frames.map((f) => [f.id, f]))
  const cache = new Map<Placement, Placement | undefined>()
  return (i: Placement) => {
    if (cache.has(i)) return cache.get(i)
    const f = parentOf(i, frames, byId)
    cache.set(i, f)
    return f
  }
}

export function parentOf(
  i: Placement,
  items: Placement[],
  byId?: Map<string, Placement>,
): Placement | undefined {
  const pinned = !i.parentFrame || i.id === i.parentFrame ? undefined : byId ? byId.get(i.parentFrame) : items.find(
    (f) =>
      f.id !== i.id && f.id === i.parentFrame && f.graphic?.type === 'Frame',
  )
  if (pinned || i.explicitParent) return pinned
  // Resizing a parent can temporarily make it smaller than a grandchild.
  const descendant = (candidate: Placement) => {
    if (i.graphic?.type !== 'Frame') return false
    let id = candidate.parentFrame
    const seen = new Set<string>()
    while (id && !seen.has(id)) {
      if (id === i.id) return true
      seen.add(id)
      id = (byId ? byId.get(id) : items.find((f) => f.id === id))?.parentFrame
    }
    return false
  }
  let best: Placement | undefined
  for (const f of items) {
    if (
      f.graphic?.type === 'Frame' &&
      f.id !== i.id &&
      f.parentFrame !== i.id &&
      f.w * f.h > i.w * i.h &&
      (!best || f.w * f.h < best.w * best.h) &&
      contains(f, i) &&
      !descendant(f)
    ) best = f
  }
  return best
}
export function ancestors(i: Placement, items: Placement[], parent = (v: Placement) => parentOf(v, items)) {
  const path: Placement[] = []
  const seen = new Set([i.id])
  for (
    let f = parent(i);
    f && !seen.has(f.id);
    f = parent(f)
  ) {
    seen.add(f.id)
    path.unshift(f)
  }
  return path
}
export function related(items: Placement[], ids: string[]) {
  const picked = new Set(ids)
  if (!items.some((f) => f.graphic?.type === 'Frame' && picked.has(f.id)))
    return items.filter((i) => picked.has(i.id))
  const parent = frameLookup(items)
  return items.filter((i) => {
    if (picked.has(i.id)) return true
    const seen = new Set<string>()
    for (let f = parent(i); f && !seen.has(f.id); f = parent(f)) {
      if (picked.has(f.id)) return true
      seen.add(f.id)
    }
    return false
  })

}

export function marquee(items: Placement[], box: Box) {
  const hits = items.filter(
    (i) =>
      !i.hidden &&
      !i.locked &&
      (i.graphic?.type === 'Frame'
        ? contains(box, i)
        : i.x < box.x + box.w &&
          i.x + i.w > box.x &&
          i.y < box.y + box.h &&
          i.y + i.h > box.y),
  )
  const frames = hits.filter((i) => i.graphic?.type === 'Frame')
  return hits
    .filter(
      (i) =>
        !frames.some((f) => f !== i && contains(f, i) && f.w * f.h > i.w * i.h),
    )
    .map((i) => i.id)
}

export function resizeItems(
  items: Placement[],
  ids: string[],
  box: Box,
  edge: string,
  dx: number,
  dy: number,
  uniform: boolean,
  scale: boolean,
  center: boolean,
) {
  const left = edge.includes('w'),
    top = edge.includes('n')
  const sx = left ? -1 : edge.includes('e') ? 1 : 0,
    sy = top ? -1 : edge.includes('s') ? 1 : 0
  let kx = 1 + (sx * dx * (center ? 2 : 1)) / box.w,
    ky = 1 + (sy * dy * (center ? 2 : 1)) / box.h
  const targets = items.filter((i) => ids.includes(i.id) && !i.locked)
  const limitX = maxSize / Math.max(...targets.map((i) => i.w)),
    limitY = maxSize / Math.max(...targets.map((i) => i.h))
  if (uniform) {
    const k = Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky
    kx = ky = Math.min(limitX, limitY, Math.max(minSize / box.w, minSize / box.h, k))
  } else {
    kx = Math.min(limitX, Math.max(minSize / box.w, kx))
    ky = Math.min(limitY, Math.max(minSize / box.h, ky))
  }
  const x = box.x + box.w * (center || !sx ? 0.5 : left ? 1 : 0),
    y = box.y + box.h * (center || !sy ? 0.5 : top ? 1 : 0)
  return items.map((i) =>
    !targets.includes(i)
      ? i
      : {
          ...i,
          x: x + (i.x - x) * kx,
          y: y + (i.y - y) * ky,
          w: Math.max(minSize, i.w * kx),
          h: Math.max(minSize, i.h * ky),
          graphic:
            scale && i.graphic
              ? {
                  ...i.graphic,
                  size: Math.max(6, Math.min(240, i.graphic.size * kx)),
                  radius: Math.min(1500, i.graphic.radius * kx),
                  ...Object.fromEntries(
                    cornerKeys
                      .filter((key) => i.graphic![key] !== undefined)
                      .map((key) => [
                        key,
                        Math.min(1500, i.graphic![key]! * kx),
                      ]),
                  ),
                }
              : i.graphic,
        },
  )
}

// Paint enclosing frames before their contents, preserving sibling order.
// What clipping frames leave visible of each layer. A frame cuts everything
// inside it, also a layer that is larger than the frame. The corners belong to
// the frame whose edge does the cutting.
export type Cut = Box & { corners: number[] }
export function cuts(items: Placement[], moving?: string[]) {
  const found = new Map<string, Cut>()
  if (!items.some((i) => i.graphic?.type === 'Frame' && i.graphic.clip))
    return found
  const frames = items.filter((i) => i.graphic?.type === 'Frame')
  const byId = new Map(frames.map((f) => [f.id, f]))
  const inside = new Map<string, Cut | undefined>()
  const held = new Set(moving)
  const above = (i: Placement) => {
    const f = i.explicitParent
      ? i.parentFrame === i.id
        ? undefined
        : byId.get(i.parentFrame ?? '')
      : parentOf(i, frames, byId)
    // What someone drags shows whole, also outside the frame it came from.
    return f && held.has(i.id) && !held.has(f.id) ? undefined : f
  }
  // The visible part of a frame, for the layers in it.
  const within = (f: Placement, depth = 0): Cut | undefined => {
    if (inside.has(f.id)) return inside.get(f.id)
    inside.set(f.id, undefined)
    const parent = depth < 100 ? above(f) : undefined
    const outer = parent && within(parent, depth + 1)
    let cut = outer
    if (f.graphic!.clip) {
      const round = corners(f.graphic!)
      if (!outer) cut = { x: f.x, y: f.y, w: f.w, h: f.h, corners: round }
      else {
        const x = Math.max(f.x, outer.x),
          y = Math.max(f.y, outer.y),
          right = Math.min(f.x + f.w, outer.x + outer.w),
          bottom = Math.min(f.y + f.h, outer.y + outer.h)
        const l = x === f.x,
          t = y === f.y,
          r = right === f.x + f.w,
          b = bottom === f.y + f.h
        cut = {
          x,
          y,
          w: Math.max(0, right - x),
          h: Math.max(0, bottom - y),
          corners: [l && t, r && t, r && b, l && b].map((own, k) =>
            own ? round[k] : 0,
          ),
        }
      }
    }
    inside.set(f.id, cut)
    return cut
  }
  for (const i of items) {
    const parent = above(i)
    const cut = parent && within(parent)
    if (cut) found.set(i.id, cut)
  }
  return found
}
// The same cut as seen from a layer that is turned or mirrored, as points
// inside its own box. The frame around it stays upright.
export function turnedCut(i: Placement, cut: Cut): [number, number][] | undefined {
  const p = i.presentation
  const turn = i.graphic?.rotation ?? p?.angle ?? 0
  if (!(turn % 360) && !p?.flipX && !p?.flipY) return
  const fit = Math.min(1, ...[[0, 1, cut.w], [3, 2, cut.w], [0, 3, cut.h], [1, 2, cut.h]].map(([a, b, side]) => side / (cut.corners[a] + cut.corners[b] || 1)))
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
  return cut.corners.flatMap((corner, k) => {
    const r = Math.max(0, corner * fit)
    // Clockwise from the top left, each corner a short row of points.
    const x = k === 0 || k === 3 ? cut.x + r : cut.x + cut.w - r,
      y = k < 2 ? cut.y + r : cut.y + cut.h - r
    const count = r ? 12 : 0
    return Array.from({ length: count + 1 }, (_, n): [number, number] => {
      const a = Math.PI + (k + (count ? n / count : 0)) * (Math.PI / 2)
      const dx = x + r * Math.cos(a) - i.x - i.w / 2,
        dy = y + r * Math.sin(a) - i.y - i.h / 2
      return [
        (dx * cos + dy * sin) * (p?.flipX ? -1 : 1) + i.w / 2,
        (dy * cos - dx * sin) * (p?.flipY ? -1 : 1) + i.h / 2,
      ]
    })
  })
}
export function paintOrder(items: Placement[]) {
  const parent = frameLookup(items)
  const children = new Map<string, Placement[]>()
  for (const i of items) {
    const key = parent(i)?.id || ''
    if (!children.has(key)) children.set(key, [])
    children.get(key)!.push(i)
  }
  const out: Placement[] = []
  const seen = new Set<string>()
  function paint(i: Placement) {
    if (seen.has(i.id)) return
    seen.add(i.id)
    if (i.hidden) return
    out.push(i)
    children.get(i.id)?.forEach(paint)
  }
  children.get('')?.forEach(paint)
  return out
}

// Measurements are in document units. The canvas transforms the lines, not the labels.
export function distances(a: Box, b: Box) {
  const lines: (Box & { value: number })[] = []
  const horizontalGap = a.x + a.w < b.x || b.x + b.w < a.x
  const verticalGap = a.y + a.h < b.y || b.y + b.h < a.y
  const inside = contains(a, b) || contains(b, a)
  for (const axis of ['x', 'y'] as const) {
    const horizontal = axis === 'x',
      cross = horizontal ? 'y' : 'x',
      size = horizontal ? 'w' : 'h',
      other = horizontal ? 'h' : 'w'
    const lo = Math.max(a[cross], b[cross]),
      hi = Math.min(a[cross] + a[other], b[cross] + b[other])
    const mid =
      lo <= hi
        ? (lo + hi) / 2
        : horizontal
          ? a.y < b.y
            ? a.y + a.h
            : a.y
          : b.x < a.x
            ? b.x + b.w
            : b.x
    function add(from: number, to: number) {
      const value = Number(Math.abs(to - from).toFixed(2))
      if (!value) return
      const start = Math.min(from, to)
      lines.push(
        horizontal
          ? { x: start, y: mid, w: value, h: 0, value }
          : { x: mid, y: start, w: 0, h: value, value },
      )
    }
    const start = a[axis],
      end = start + a[size],
      target = b[axis],
      far = target + b[size]
    if (end <= target) add(end, target)
    else if (far <= start) add(far, start)
    else if (inside || (!horizontalGap && !verticalGap)) {
      add(start, target)
      add(end, far)
    }
  }
  return lines
}

// Keep the radius constant on screen, including at fractional zoom.
export const magnetRadius = 5
export function snapResize(
  items: Placement[],
  ids: string[],
  box: Box,
  edge: string,
  dx: number,
  dy: number,
  zoom: number,
) {
  const frames = items.filter((i) => i.graphic?.type === 'Frame')
  const active = items.find((i) => ids.includes(i.id))
  const parent = active && parentOf(active, frames)
  const peers = items.filter(
    (i) =>
      !i.hidden &&
      !ids.includes(i.id) &&
      (i === parent || parentOf(i, frames) === parent),
  )
  const guides: Box[] = []
  const delta = { x: dx, y: dy }
  for (const axis of ['x', 'y'] as const) {
    const horizontal = axis === 'x',
      size = horizontal ? 'w' : 'h',
      cross = horizontal ? 'y' : 'x',
      other = horizontal ? 'h' : 'w'
    if (!(horizontal ? /[ew]/ : /[ns]/).test(edge)) continue
    const origin =
      box[axis] + (edge.includes(horizontal ? 'e' : 's') ? box[size] : 0)
    const raw = origin + delta[axis]
    let best = magnetRadius / zoom
    let guide: Box | undefined
    for (const i of peers) {
      for (const fraction of [0, 0.5, 1]) {
        const target = i[axis] + i[size] * fraction
        const diff = Math.abs(target - raw)
        if (diff > best) continue
        best = diff
        delta[axis] = target - origin
        const min = Math.min(i[cross], box[cross]),
          max = Math.max(i[cross] + i[other], box[cross] + box[other])
        guide = horizontal
          ? { x: target, y: min, w: 0, h: max - min }
          : { x: min, y: target, w: max - min, h: 0 }
      }
    }
    if (guide) guides.push(guide)
  }
  return { ...delta, guides }
}

// Allocate IDs once per gesture so toggling Alt can reuse the same preview.
export function copyDragTree(items: Placement[], selection: string[]) {
  const selected = items.filter(
    (i) => selection.includes(i.id) && !i.locked && !i.hidden,
  )
  const source = related(
    items,
    selected.map((i) => i.id),
  )
  const ids = new Map<string, string>(
    source.map((i) => [i.id, crypto.randomUUID()]),
  )
  const groups = new Map<string, string>()
  const linked = new Set(
    source.filter((i) => i.component).flatMap((i) => related(source, [i.id])),
  )
  const copies = source.map((i) => {
    if (i.group && !groups.has(i.group))
      groups.set(i.group, crypto.randomUUID())
    const parent = parentOf(i, items)
    return {
      ...i,
      id: ids.get(i.id)!,
      ...(linked.has(i) ? { sourceLayer: i.id } : {}),
      ...(i.component
        ? {
            component: false,
            instanceOf: i.id,
            sourceLayer: i.id,
            variants: undefined,
            variantBase: undefined,
          }
        : {}),
      group: i.group ? groups.get(i.group) : undefined,
      parentFrame: parent ? (ids.get(parent.id) ?? parent.id) : undefined,
    }
  })
  return {
    items: copies,
    ids: copies.map((i) => i.id),
    selection: selected.map((i) => ids.get(i.id)!),
  }
}
