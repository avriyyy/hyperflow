import { fontCSS } from './fonts'
import { maxSize, minSize, type Placement, type Sizing } from './model'
import { exactWidths, insets, oneLine } from './paint'
import { isRich } from './rich-text'
import { browserType, textLayout, type Type } from './text-layout'

export { parentOf } from './gestures'
import { frameLookup, ancestors, parentOf, contains, bounds, magnetRadius } from './gestures'
const clamp = (value: number, s?: Sizing) =>
  Math.max(s?.min ?? minSize, Math.min(s?.max ?? maxSize, value))
// Without a browser the server lends a ruler with the widths of the same fonts.
// Text keeps the dimensions it came with where there is none.
type Ruler = (i: Placement) => { w: number; h: number } | undefined
let ruler: Ruler | undefined
export function withRuler<T>(next: Ruler, run: () => T): T {
  const before = ruler
  ruler = next
  try {
    return run()
  } finally {
    ruler = before
  }
}
// The size a text needs, from its lines.
export function measureLines(i: Placement, type: Type) {
  const pad = insets(i.presentation)
  const wide = textLayout({ ...i, w: 1e7 }, type)
  return {
    w: Math.ceil(Math.max(0, ...wide.lines.map((l) => l.width)) + pad.l + pad.r),
    // Adding up lines leaves a trace behind the last digit.
    h: Math.ceil(
      textLayout(i, type).box.h + pad.t + pad.b - (isRich(i.graphic!) ? 1e-6 : 0),
    ),
  }
}
function measure(i: Placement) {
  const g = i.graphic!,
    pad = insets(i.presentation)
  if (typeof document === 'undefined') return ruler?.(i) ?? { w: i.w, h: i.h }
  if (isRich(g)) return measureLines(i, browserType())
  const ctx = exactWidths()
  const { fontFamily, fontWeight, fontStyle = '' } = fontCSS(g)
  ctx.font = fontStyle + ' ' + fontWeight + ' ' + g.size + 'px ' + fontFamily
  ctx.letterSpacing = (g.tracking ?? -0.04 * g.size) + 'px'
  const lines = g.content.replace(/\n$/, '').split('\n'),
    padding = pad.l + pad.r
  const width = Math.ceil(
    Math.max(0, ...lines.map((l) => ctx.measureText(l).width)) + padding,
  )
  // Only a largest width can break a text that follows its content.
  const available = oneLine(i)
    ? (i.presentation?.width?.max ?? Infinity) - padding
    : Math.max(1, i.w - padding)
  let count = lines.length
  for (const line of lines) {
    let run = ''
    for (const word of line.split(' ')) {
      const next = run ? run + ' ' + word : word
      if (run && ctx.measureText(next).width > available) {
        count++
        run = word
      } else run = next
    }
  }
  return {
    w: width,
    h: Math.ceil(count * g.size * (g.leading ?? 1.12) + pad.t + pad.b),
  }
}

// Resolve intrinsic sizes bottom-up, then distribute each parent's remaining space.
export function reflow(previous: Placement[], next: Placement[]) {
  const old = new Map(previous.map((i) => [i.id, i]))
  const items = next.map((i) => ({ ...i }))
  const initial = new Map(items.map((i) => [i.id, { ...i }]))
  const frames = items
    .filter((i) => i.graphic?.type === 'Frame')
    .map((i) => {
      const prior = old.get(i.id)
      return prior
        ? { ...i, x: prior.x, y: prior.y, w: prior.w, h: prior.h }
        : i
    })
  const lookup = frameLookup(frames)
  const groups = new Map<string, Placement[]>()
  const parents = new Map<string, string>()
  for (const i of items) {
    const original = old.get(i.id) ?? i
    const parent = lookup(
      {
        ...original,
        explicitParent: i.explicitParent,
        parentFrame: i.parentFrame,
      },
    )
    let key = parent?.id ?? ''
    for (let k = key; k; k = parents.get(k) || '')
      if (k === i.id) {
        key = ''
        break
      }
    parents.set(i.id, key)
    const p = i.presentation
    const dynamic = [p?.width, p?.height].some(
      (v) => v?.mode && v.mode !== 'Fixed',
    )
    const flow = parent?.presentation?.flow
    i.parentFrame =
      key &&
      (i.explicitParent ||
        (i.parentFrame &&
          (i.graphic?.type === 'Frame' ||
            !parent ||
            parent.w * parent.h <= i.w * i.h ||
            !contains(parent, i))) ||
        dynamic ||
        (flow && flow !== 'Freeform'))
        ? key
        : undefined
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(i)
  }
  const children = (i: Placement) =>
    (groups.get(i.id) || []).filter((c) => !c.hidden)
  const flows = (f: Placement) =>
    !!f.presentation?.flow && f.presentation.flow !== 'Freeform'
  // Absolute layers neither take space nor move with the others.
  const flowing = (f: Placement) =>
    children(f).filter((c) => !flows(f) || !c.presentation?.absolute)
  const wraps = (f: Placement) =>
    f.presentation?.flow === 'Flex' && !!f.presentation.wrap
  const sizing = (c: Placement, d: 'w' | 'h') =>
    d === 'w' ? c.presentation?.width : c.presentation?.height
  const margin = (c: Placement, d: 'w' | 'h') =>
    (d === 'w' ? c.presentation?.mx : c.presentation?.my) || 0
  // Rows of a wrapping row, or columns of a wrapping column.
  function wrapLines(f: Placement, list: Placement[]) {
    const p = f.presentation!,
      main = p.column ? 'h' : 'w',
      cross = p.column ? 'w' : 'h',
      pad = insets(p),
      s = sizing(f, main)
    const gap = main === 'w' ? (p.gap ?? 8) : (p.rowGap ?? 8)
    const hug = s?.mode === 'Hug' || s?.mode === 'Auto'
    const limit =
      (hug ? (s.max ?? maxSize) : f[main]) -
      (main === 'w' ? pad.l + pad.r : pad.t + pad.b)
    // A filling child starts at its minimum and shares what the line has left.
    const basis = (c: Placement) =>
      (sizing(c, main)?.mode === 'Fill' && !c.locked
        ? clamp(0, sizing(c, main))
        : c[main]) +
      2 * margin(c, main)
    const stretches = (c: Placement) =>
      !c.locked &&
      (sizing(c, cross)?.mode === 'Fill' ||
        (sizing(c, cross)?.mode === 'Auto' && c.graphic?.type !== 'Text'))
    const lines: { items: Placement[]; main: number; cross: number }[] = []
    for (const c of list) {
      const line = lines.at(-1),
        next = basis(c)
      if (line && line.main + gap + next <= limit + 0.01) {
        line.items.push(c)
        line.main += gap + next
      } else lines.push({ items: [c], main: next, cross: 0 })
    }
    for (const line of lines) {
      const fixed = line.items.filter((c) => !stretches(c))
      line.cross = Math.max(
        ...(fixed.length ? fixed : line.items).map(
          (c) => c[cross] + 2 * margin(c, cross),
        ),
      )
    }
    return { lines, main, cross, gap, stretches } as const
  }
  function share(fillers: Placement[], space: number, d: 'w' | 'h') {
    let remaining = space
    const list = [...fillers]
    while (list.length) {
      const part = remaining / list.length
      const sizes = list.map((c) => clamp(part, sizing(c, d)))
      const limited = sizes.findIndex((n) => n !== part)
      if (limited < 0) {
        for (const c of list) c[d] = part
        break
      }
      list.splice(limited, 1)[0][d] = sizes[limited]
      remaining -= sizes[limited]
    }
  }
  function placeWrapped(f: Placement, list: Placement[]) {
    const p = f.presentation!,
      pad = insets(p)
    const space = {
      w: Math.max(1, f.w - pad.l - pad.r),
      h: Math.max(1, f.h - pad.t - pad.b),
    }
    for (const c of list) {
      if (c.locked) continue
      for (const d of ['w', 'h'] as const) {
        const s = sizing(c, d)
        if (s?.mode === 'Relative' || s?.mode === 'Calculate')
          c[d] =
            (space[d] * (s.percent ?? 100)) / 100 +
            (s.mode === 'Calculate' ? s.offset || 0 : 0)
        c[d] = clamp(c[d], s)
      }
    }
    const { lines, main, cross, gap, stretches } = wrapLines(f, list)
    const crossGap = main === 'w' ? (p.rowGap ?? 8) : (p.gap ?? 8)
    for (const line of lines) {
      const fillers = line.items.filter(
        (c) => !c.locked && sizing(c, main)?.mode === 'Fill',
      )
      const used = line.items.reduce(
        (n, c) =>
          n + 2 * margin(c, main) + (fillers.includes(c) ? 0 : c[main]),
        gap * (line.items.length - 1),
      )
      share(fillers, space[main] - used, main)
      line.main = line.items.reduce(
        (n, c) => n + c[main] + 2 * margin(c, main),
        gap * (line.items.length - 1),
      )
      if (main === 'w')
        for (const c of line.items)
          if (
            !c.locked &&
            c.graphic?.type === 'Text' &&
            ['Auto', 'Hug'].includes(c.presentation?.height?.mode || '')
          )
            c.h = clamp(measure(c).h, c.presentation?.height)
      const fixed = line.items.filter((c) => !stretches(c))
      line.cross =
        lines.length === 1
          ? space[cross]
          : Math.max(
              ...(fixed.length ? fixed : line.items).map(
                (c) => c[cross] + 2 * margin(c, cross),
              ),
            )
      for (const c of line.items)
        if (stretches(c))
          c[cross] = clamp(
            line.cross - 2 * margin(c, cross),
            sizing(c, cross),
          )
    }
    const ax = ((p.align || 0) % 3) / 2,
      ay = Math.floor((p.align || 0) / 3) / 2
    const [along, across] = main === 'w' ? [ax, ay] : [ay, ax]
    const total = lines.reduce(
      (n, l) => n + l.cross,
      crossGap * (lines.length - 1),
    )
    const origin = { w: f.x + pad.l, h: f.y + pad.t }
    let at = origin[cross] + across * (space[cross] - total)
    for (const line of lines) {
      const extra = Math.max(0, space[main] - line.main)
      const spread =
        p.distribute && line.items.length > 1
          ? extra / (line.items.length - 1)
          : 0
      let from =
        origin[main] + (spread ? 0 : along) * (space[main] - line.main)
      for (const c of line.items) {
        const outer = c[cross] + 2 * margin(c, cross)
        if (!c.locked) {
          c[main === 'w' ? 'x' : 'y'] = from + margin(c, main)
          c[cross === 'w' ? 'x' : 'y'] =
            at + across * (line.cross - outer) + margin(c, cross)
        }
        from += c[main] + 2 * margin(c, main) + gap + spread
      }
      at += line.cross + crossGap
    }
  }
  function tracks(i: Placement) {
    const p = i.presentation || {},
      list = flowing(i),
      flow = p.flow || 'Freeform'
    if (wraps(i) && list.length) {
      const { lines, main } = wrapLines(i, list)
      const length = Math.max(...lines.map((l) => l.main))
      const depth = lines.reduce(
        (n, l) => n + l.cross,
        (main === 'w' ? (p.rowGap ?? 8) : (p.gap ?? 8)) * (lines.length - 1),
      )
      return {
        cols: 1,
        rows: 1,
        w: [length],
        h: [depth],
        gap: 0,
        rowGap: 0,
        width: main === 'w' ? length : depth,
        height: main === 'w' ? depth : length,
      }
    }
    const cols =
      flow === 'Grid'
        ? Math.ceil(Math.sqrt(list.length))
        : flow === 'Block' || p.column
          ? 1
          : list.length
    const rows = Math.ceil(list.length / Math.max(1, cols))
    const w = Array<number>(cols).fill(0),
      h = Array<number>(rows).fill(0)
    list.forEach((v, n) => {
      const x = n % cols,
        y = Math.floor(n / cols)
      w[x] = Math.max(w[x], v.w + 2 * (v.presentation?.mx || 0))
      h[y] = Math.max(h[y], v.h + 2 * (v.presentation?.my || 0))
    })
    const gap = p.gap ?? 8,
      rowGap = p.rowGap ?? 8
    const total = (a: number[], g: number) =>
      a.reduce((x, y) => x + y, 0) + Math.max(0, a.length - 1) * g
    return {
      cols,
      rows,
      w,
      h,
      gap,
      rowGap,
      width: total(w, gap),
      height: total(h, rowGap),
    }
  }
  function intrinsic(i: Placement, up?: Placement) {
    const list = flowing(i)
    children(i).forEach((c) => intrinsic(c, i))
    const p = i.presentation || {},
      pad = insets(p)
    if (i.locked) return
    for (const d of ['w', 'h'] as const) {
      const horizontal = d === 'w',
        s = horizontal ? p.width : p.height
      if (!s) continue
      let n = i[d]
      // A row that hugs is as high as its tallest child needs, also when the
      // children fill it. Otherwise equal cards cut off the longest text.
      const above = up?.presentation
      const stretched =
        !horizontal &&
        s.mode === 'Fill' &&
        flows(i) &&
        !!list.length &&
        above?.flow === 'Flex' &&
        !above.column &&
        ['Hug', 'Auto'].includes(above.height?.mode || '')
      if (s.mode === 'Hug' || s.mode === 'Auto' || stretched) {
        if (i.graphic?.type === 'Text') n = measure(i)[d]
        else if (list.length) {
          if (p.flow && p.flow !== 'Freeform') {
            const track = tracks(i)
            n = (horizontal ? track.width : track.height) +
              (horizontal ? pad.l + pad.r : pad.t + pad.b)
          } else {
            const a = horizontal ? 'x' : 'y'
            n =
              Math.max(...list.map((c) => c[a] + c[d] - i[a])) +
              (horizontal ? pad.r : pad.b)
          }
        }
      }
      i[d] = clamp(n, s)
    }
  }
  function place(f: Placement) {
    const all = children(f)
    if (flows(f)) {
      const list = flowing(f)
      if (wraps(f) && list.length) placeWrapped(f, list)
      else arrange(f, list, false)
      arrange(
        f,
        all.filter((c) => !list.includes(c)),
        true,
      )
    } else arrange(f, all, true)
    all.forEach(place)
  }
  function arrange(f: Placement, list: Placement[], free: boolean) {
    if (!list.length) return
    const inset = insets(f.presentation)
    const before = old.get(f.id) ?? initial.get(f.id)!,
      p = f.presentation || {},
      flow = free ? 'Freeform' : p.flow!
    const cols = tracks(f).cols
    for (const d of ['w', 'h'] as const) {
      const hor = d === 'w',
        axis = hor ? 'x' : 'y',
        pad = hor ? inset.l : inset.t
      const available = Math.max(
          2,
          f[d] - pad - (hor ? inset.r : inset.b),
        ),
        delta = f[d] - before[d],
        ratio = f[d] / before[d]
      const main =
        flow === 'Flex'
          ? hor !== !!p.column
          : !free && (hor ? cols > 1 : cols === 1)
      const gap = hor ? (p.gap ?? 8) : (p.rowGap ?? 8)
      const fillers: Placement[] = []
      let remaining = available - (main ? gap * (list.length - 1) : 0)
      for (const c of list) {
        if (c.locked) {
          if (main) remaining -= c[d]
          continue
        }
        const cp = c.presentation || {},
          s = hor ? cp.width : cp.height,
          anchor = hor ? cp.anchorX : cp.anchorY,
          rule = hor ? cp.horizontal : cp.vertical
        const margin = hor ? cp.mx || 0 : cp.my || 0
        const base = initial.get(c.id)!
        const start = base[axis] - before[axis]
        // A layer that was put somewhere in the same step stays there. Its
        // anchor only follows a frame that changes around it.
        const was = old.get(c.id),
          frame = initial.get(f.id) ?? before
        const put =
          !!was && Math.abs(base[axis] - was[axis] - (frame[axis] - before[axis])) > 0.5
        const crossAuto =
          s?.mode === 'Auto' && !free && !main && c.graphic?.type !== 'Text'
        const fill = s?.mode === 'Fill' || crossAuto
        if (s?.mode === 'Relative' || s?.mode === 'Calculate')
          c[d] =
            (available * (s.percent ?? 100)) / 100 +
            (s.mode === 'Calculate' ? s.offset || 0 : 0)
        else if (fill) {
          if (flow === 'Grid') {
            const n = hor ? cols : Math.ceil(list.length / cols)
            c[d] = (available - gap * (n - 1)) / n - 2 * margin
          } else if (main) fillers.push(c)
          else c[d] = available - 2 * margin
        } else if (free && rule === 'both') c[d] = base[d] + delta
        else if (free && rule === 'scale') c[d] = base[d] * ratio
        if (
          !hor &&
          c.graphic?.type === 'Text' &&
          ['Auto', 'Hug'].includes(s?.mode || '')
        )
          c.h = measure(c).h
        c[d] = clamp(c[d], s)
        if (free)
          c[axis] =
            f[axis] +
            (fill
              ? pad + margin
              : rule === 'scale'
                ? start * ratio
                : start +
                  (rule === 'both' || put
                    ? 0
                    : (delta - (c[d] - (old.get(c.id)?.[d] ?? c[d]))) *
                      (anchor ?? 0)))
        if (main) remaining -= 2 * margin + (fill ? 0 : c[d])
      }
      share(fillers, remaining, d)
    }
    if (!free) {
      const t = tracks(f),
        ax = ((p.align || 0) % 3) / 2,
        ay = Math.floor((p.align || 0) / 3) / 2
      const vertical = flow === 'Block' || !!p.column
      const extra = Math.max(
        0,
        vertical
          ? f.h - inset.t - inset.b - t.height
          : f.w - inset.l - inset.r - t.width,
      )
      const space =
        flow === 'Flex' && p.distribute && list.length > 1
          ? extra / (list.length - 1)
          : 0
      const x =
        f.x +
        inset.l +
        (space && !vertical ? 0 : ax) * (f.w - inset.l - inset.r - t.width)
      const y =
        f.y +
        inset.t +
        (space && vertical ? 0 : ay) * (f.h - inset.t - inset.b - t.height)
      list.forEach((c, n) => {
        if (c.locked) return
        const col = n % cols,
          row = Math.floor(n / cols)
        c.x =
          x +
          (vertical ? 0 : space * n) +
          ax * (t.w[col] - c.w - 2 * (c.presentation?.mx || 0)) +
          t.w.slice(0, col).reduce((a, b) => a + b + t.gap, 0) +
          (c.presentation?.mx || 0)
        c.y =
          y +
          (vertical ? space * n : 0) +
          ay * (t.h[row] - c.h - 2 * (c.presentation?.my || 0)) +
          t.h.slice(0, row).reduce((a, b) => a + b + t.rowGap, 0) +
          (c.presentation?.my || 0)
      })
    }
  }
  const roots = groups.get('') || []
  // Fill can change line breaks. Propagate the measured height back to Hug ancestors.
  for (let pass = 0; pass < Math.min(12, frames.length + 2); pass++) {
    const sizes = items.map((i) => [i.w, i.h])
    roots.forEach((i) => intrinsic(i))
    roots.forEach(place)
    if (items.every((i, k) => i.w === sizes[k][0] && i.h === sizes[k][1])) break
  }
  return items.map((i, k) => {
    const prev = next[k]
    return i.x === prev.x && i.y === prev.y && i.w === prev.w && i.h === prev.h &&
      i.parentFrame === prev.parentFrame && i.presentation === prev.presentation &&
      i.graphic === prev.graphic ? prev : i
  })
}
export function layoutChange(
  items: Placement[],
  item: Placement,
  change: Partial<Placement>,
) {
  return reflow(
    items,
    items.map((i) => (i === item ? { ...i, ...change } : i)),
  )
}

// Hit test the original layout so a growing Hug frame cannot chase the pointer.
type Point = { x: number; y: number }
type Guide = Point & { w: number; h: number; distance?: number }
type SnapOptions = {
  ignoreTargets?: string[]
  zoom?: number
  skipX?: boolean
  skipY?: boolean
  exactX?: boolean
  exactY?: boolean
}
function snapFree(
  items: Placement[],
  roots: Placement[],
  dragged: Set<string>,
  peers: Placement[],
  parent: Placement | undefined,
  options: SnapOptions,
) {
  const guides: Guide[] = []
  const ids = new Set(roots.map((r) => r.id))
  const box = bounds(items.filter((i) => ids.has(i.id)))
  const delta = { x: 0, y: 0 }
  const radius = magnetRadius / (options.zoom || 1)
  for (const axis of ['x', 'y'] as const) {
    if (axis === 'x' ? options.skipX : options.skipY) continue
    // A stationary axis can still show an exact alignment without moving it.
    const tolerance = (axis === 'x' ? options.exactX : options.exactY) ? 0 : radius
    const horizontal = axis === 'x',
      cross = horizontal ? 'y' : 'x',
      size = horizontal ? 'w' : 'h',
      other = horizontal ? 'h' : 'w'
    let best = tolerance + 1
    const lines: Guide[] = []
    const line = (
      a: number,
      b: number,
      at: number,
      distance?: number,
    ): Guide =>
      horizontal
        ? { x: at, y: a, w: 0, h: b - a, distance }
        : { y: at, x: a, h: 0, w: b - a, distance }
    const consider = (d: number, marks: Guide[]) => {
      if (Math.abs(d) > tolerance || Math.abs(d) > best) return
      if (Math.abs(d) < best) {
        best = Math.abs(d)
        delta[axis] = d
        lines.length = 0
      }
      if (d === delta[axis]) lines.push(...marks)
    }
    for (const i of parent ? [parent, ...peers] : peers) {
      for (const ratio of [0, 0.5, 1]) {
        const at = i[axis] + i[size] * ratio
        for (const from of ratio === 0.5 ? [0.5] : [0, 1]) {
          const d = at - (box[axis] + box[size] * from)
          if (Math.abs(d) > tolerance || Math.abs(d) > best) continue
          consider(d, [
            line(
              Math.min(i[cross], box[cross]),
              Math.max(i[cross] + i[other], box[cross] + box[other]),
              at,
            ),
          ])
        }
      }
    }
    // Match explicit padding and the optical centre of the parent.
    if (parent) {
      const edges = insets(parent.presentation)
      for (const side of [0, 1]) {
        const inset = horizontal
          ? side
            ? edges.r
            : edges.l
          : side
            ? edges.b
            : edges.t
        const at = parent[axis] + (side ? parent[size] - inset : inset)
        consider(at - box[axis] - side * box[size], [
          line(parent[cross], parent[cross] + parent[other], at),
        ])
      }
      const center = parent[axis] + parent[size] / 2
      const adjustment = center - box[axis] - box[size] / 2
      if (Math.abs(adjustment) <= tolerance && best > 0) {
        best = Math.abs(adjustment)
        delta[axis] = adjustment
        lines.splice(
          0,
          lines.length,
          line(parent[cross], parent[cross] + parent[other], center),
        )
      }
    }
    // Equal gaps between aligned neighbours.
    const row = peers
      .filter(
        (i) =>
          i[cross] < box[cross] + box[other] &&
          i[cross] + i[other] > box[cross],
      )
      .sort((a, b) => a[axis] - b[axis])
    const left = row
      .filter((i) => i[axis] + i[size] <= box[axis] + tolerance)
      .at(-1)
    const right = row.find((i) => i[axis] >= box[axis] + box[size] - tolerance)
    const gapLine = (start: number, gap: number): Guide => {
      const mid = box[cross] + box[other] / 2
      return horizontal
        ? { x: start, y: mid, w: gap, h: 0, distance: gap }
        : { x: mid, y: start, w: 0, h: gap, distance: gap }
    }
    if (left && right && left !== right) {
      const start = left[axis] + left[size],
        gap = (right[axis] - start - box[size]) / 2
      if (gap > 0)
        consider(start + gap - box[axis], [
          gapLine(start, gap),
          gapLine(right[axis] - gap, gap),
        ])
    }
    for (let k = 1; k < row.length; k++) {
      const a = row[k - 1],
        b = row[k],
        gap = b[axis] - a[axis] - a[size]
      if (gap <= 0) continue
      if (b === left)
        consider(b[axis] + b[size] + gap - box[axis], [
          gapLine(a[axis] + a[size], gap),
          gapLine(b[axis] + b[size], gap),
        ])
      if (a === right)
        consider(a[axis] - gap - box[size] - box[axis], [
          gapLine(a[axis] - gap, gap),
          gapLine(a[axis] + a[size], gap),
        ])
    }
    guides.push(...lines.slice(0, 8))
  }
  const snapped = items.map((i) =>
    dragged.has(i.id) && !i.locked
      ? { ...i, x: i.x + delta.x, y: i.y + delta.y }
      : i,
  )
  return { snapped, guides }
}
export type DropHint = {
  frame?: Placement
  guides?: Guide[]
  line?: Point & { w: number; h: number }
}
const managed = (f?: Placement) =>
  !!f?.presentation?.flow && f.presentation.flow !== 'Freeform'

export type LayerZone = 'above' | 'inside' | 'below'
export function placeInTree(
  items: Placement[],
  ids: string[],
  target: Placement,
  zone: LayerZone,
) {
  const moving = new Set(ids)
  const parent = zone === 'inside' ? target : parentOf(target, items)
  if (
    moving.has(target.id) ||
    parent?.locked ||
    parent?.hidden ||
    (parent && (parent.graphic?.type !== 'Frame' || moving.has(parent.id)))
  )
    return items
  const group = items.filter((i) => moving.has(i.id))
  const previous = new Map(group.map((i) => [i.id, parentOf(i, items)]))
  const roots = group.filter((i) => !moving.has(previous.get(i.id)?.id ?? ''))
  if (!roots.length || roots.some((i) => i.locked)) return items
  const area = bounds(roots)
  const center =
    parent &&
    !managed(parent) &&
    roots.some((i) => previous.get(i.id)?.id !== parent.id)
  const dx = center ? parent.x + (parent.w - area.w) / 2 - area.x : 0
  const dy = center ? parent.y + (parent.h - area.h) / 2 - area.y : 0
  const block = group.map((i) => {
    const old = previous.get(i.id)
    const translated = { ...i, x: i.x + dx, y: i.y + dy, explicitParent: true }
    if (old && moving.has(old.id)) return { ...translated, parentFrame: old.id }
    const presentation = { ...i.presentation }
    if (managed(old) && !managed(parent)) {
      for (const key of ['width', 'height'] as const)
        if (presentation[key]?.mode === 'Fill')
          presentation[key] = { mode: 'Fixed' }
    }
    return { ...translated, presentation, parentFrame: parent?.id }
  })
  // The Layers panel lists siblings in reverse paint order.
  const next = items.filter((i) => !moving.has(i.id))
  const index =
    zone === 'inside'
      ? next.length
      : next.findIndex((i) => i.id === target.id) + Number(zone === 'above')
  next.splice(index, 0, ...block)
  return reflow(next, next)
}
export function prepareDrop(before: Placement[], moved: string[]) {
  const dragged = new Set(moved)
  const frames = before.filter((i) => i.graphic?.type === 'Frame')
  const lookup = frameLookup(frames)
  const parents = new Map(before.map((i) => [i.id, lookup(i)]))
  const groups = new Map<Placement | undefined, Placement[]>()
  const group: Placement[] = []
  for (const i of before) {
    if (dragged.has(i.id)) group.push(i)
    else if (!i.hidden) {
      const parent = parents.get(i.id)
      if (!groups.has(parent)) groups.set(parent, [])
      groups.get(parent)!.push(i)
    }
  }
  const roots = before.filter(
    (i) =>
      dragged.has(i.id) &&
      !i.locked &&
      !dragged.has(parents.get(i.id)?.id || ''),
  )
  return { before, moved, dragged, frames, parents, roots, groups, group }
}
// Lays out only the trees a drop touches, for the picture of it while dragging.
export function reflowNear({ parents, roots, dragged }: ReturnType<typeof prepareDrop>, frame?: Placement) {
  const top = (i: Placement) => {
    const seen = new Set<string>()
    for (let f = parents.get(i.id); f && !seen.has(f.id); f = parents.get(f.id)) {
      seen.add(f.id)
      i = f
    }
    return i.id
  }
  const trees = new Set([...roots, ...(frame ? [frame] : [])].map(top))
  return (_: Placement[], next: Placement[]) => {
    // A frame also takes the loose layers it lands on.
    const over = next.filter((f) => dragged.has(f.id) && f.graphic?.type === 'Frame')
    for (const i of over.length ? next : [])
      if (!i.parentFrame && !i.explicitParent && over.some((f) => contains(f, i))) trees.add(top(i))
    const part = next.filter((i) => trees.has(top(i)))
    const placed = new Map(reflow(part, part).map((i) => [i.id, i]))
    return next.map((i) => placed.get(i.id) ?? i)
  }
}

export function planDrop(
  before: Placement[],
  items: Placement[],
  moved: string[],
  pointer?: Point,
  targetFrame?: string,
  options: SnapOptions = {},
  indexData = prepareDrop(before, moved),
  preview = false,
  settle = reflow,
): { items: Placement[]; hint?: DropHint } {
  const { dragged, frames, parents, roots, groups } = indexData
  if (!roots.length) return { items }
  const lead = items.find((i) => i.id === roots[0].id)!
  const { x, y } = pointer ?? { x: lead.x + lead.w / 2, y: lead.y + lead.h / 2 }
  const original = parents.get(lead.id)
  const hits = frames.filter(
    (f) =>
      x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h &&
      (!targetFrame || f.id === targetFrame) &&
      !options.ignoreTargets?.includes(f.id) &&
      // Composite controls are alignment peers, not accidental drop zones.
      (!f.selectAsUnit ||
        f.id === targetFrame ||
        f === original ||
        (original && ancestors(original, frames).includes(f))) &&
      !ancestors(f, frames).some(
        (a) =>
          a.selectAsUnit &&
          a !== original &&
          !(original && ancestors(original, frames).includes(a)) &&
          !targetFrame,
      ) &&
      !dragged.has(f.id) &&
      !f.hidden &&
      !f.locked &&
      !ancestors(f, frames).some(
        (v) => v.locked || v.hidden || dragged.has(v.id),
      ),
  )
  const parent = hits.sort(
    (a, b) =>
      ancestors(b, frames).length - ancestors(a, frames).length ||
      Number(b === original) - Number(a === original) ||
      a.w * a.h - b.w * b.h,
  )[0]
  const flow = managed(parent)

  const siblings = groups.get(parent) || []
  const p = parent?.presentation
  const vertical = p?.column || p?.flow === 'Block'
  let index = siblings.findIndex((i) =>
    vertical ? y < i.y + i.h / 2 : x < i.x + i.w / 2,
  )
  const wrapped = p?.flow === 'Flex' && !!p.wrap
  if ((p?.flow === 'Grid' || wrapped) && siblings.length) {
    const closest = siblings.reduce((best, i) =>
      Math.hypot(i.x + i.w / 2 - x, i.y + i.h / 2 - y) <
      Math.hypot(best.x + best.w / 2 - x, best.y + best.h / 2 - y)
        ? i
        : best,
    )
    index =
      siblings.indexOf(closest) +
      Number(
        wrapped && vertical
          ? y >= closest.y + closest.h / 2
          : x >= closest.x + closest.w / 2,
      )
  }
  if (index < 0) index = siblings.length
  const prev = siblings[index - 1],
    after = siblings[index]
  const rootIds = new Set(roots.map((i) => i.id))
  let next = items.map((i) => {
    if (!rootIds.has(i.id)) {
      const old = parents.get(i.id)
      return old && dragged.has(old.id) ? { ...i, parentFrame: old.id } : i
    }
    const presentation = { ...i.presentation }
    if (!flow && managed(parents.get(i.id))) {
      for (const key of ['width', 'height'] as const)
        if (presentation[key]?.mode === 'Fill')
          presentation[key] = { mode: 'Fixed' }
    }
    return {
      ...i,
      presentation,
      parentFrame: parent?.id,
      explicitParent: true,
    }
  })
  if (!parent || !flow) {
    const { snapped, guides } = snapFree(
      next,
      roots,
      dragged,
      siblings,
      parent,
      options,
    )
    const leavingFlow = roots.some((i) => managed(parents.get(i.id)))
    const result = !preview && leavingFlow ? settle(snapped, snapped) : snapped
    return {
      items: result,
      hint: parent || guides.length ? { frame: parent, guides } : undefined,
    }
  }
  const block = next.filter((i) => rootIds.has(i.id))
  next = next.filter((i) => !rootIds.has(i.id))
  const slot = after
    ? next.findIndex((i) => i.id === after.id)
    : prev
      ? next.findIndex((i) => i.id === prev.id) + 1
      : next.findIndex((i) => i.id === parent.id) + 1
  next.splice(slot, 0, ...block)
  const edge = insets(p)
  const mid = (
    a: number | undefined,
    b: number | undefined,
    fallback: number,
  ) => (a !== undefined && b !== undefined ? (a + b) / 2 : (a ?? b ?? fallback))
  const line = vertical
    ? {
        x: parent.x + edge.l,
        y: mid(prev && prev.y + prev.h, after?.y, parent.y + edge.t),
        w: Math.max(2, parent.w - edge.l - edge.r),
        h: 0,
      }
    : {
        x: mid(prev && prev.x + prev.w, after?.x, parent.x + edge.l),
        y: parent.y + edge.t,
        w: 0,
        h: Math.max(2, parent.h - edge.t - edge.b),
      }
  if ((p?.flow === 'Grid' || wrapped) && (after || prev)) {
    const cell = after || prev
    Object.assign(
      line,
      wrapped && vertical
        ? { x: cell.x, w: cell.w, y: after ? cell.y : cell.y + cell.h }
        : { x: after ? cell.x : cell.x + cell.w, y: cell.y, h: cell.h },
    )
  }
  if (preview) return { items, hint: { frame: parent, line } }
  const placed = settle(next, next)
  const first = placed.find((i) => i.id === block[0].id)!
  if (!siblings.length) {
    if (vertical) line.y = first.y
    else line.x = first.x
  }
  return { items: placed, hint: { frame: parent, line } }
}
export function dropLayers(items: Placement[], moved: string[]) {
  return planDrop(items, items, moved).items
}

// Infer the dominant axis and preserve the visible spacing when enabling Flex.
export function autoLayout(items: Placement[], frame: Placement) {
  const list = items.filter(
    (i) => parentOf(i, items)?.id === frame.id && !i.hidden,
  )
  if (!list.length || frame.presentation?.flow === 'Flex')
    return items.map((i) =>
      i === frame
        ? { ...i, presentation: { ...i.presentation, flow: 'Flex' as const } }
        : i,
    )
  const extent = (key: 'x' | 'y') =>
    Math.max(...list.map((i) => i[key])) - Math.min(...list.map((i) => i[key]))
  const column = extent('y') > extent('x')
  const axis = column ? 'y' : 'x',
    dim = column ? 'h' : 'w'
  const sorted = [...list].sort((a, b) => a[axis] - b[axis])
  const gaps = sorted
    .slice(1)
    .map((i, k) => i[axis] - sorted[k][axis] - sorted[k][dim])
    .sort((a, b) => a - b)
  const gap = Math.min(
    3000,
    Math.max(0, gaps[Math.floor(gaps.length / 2)] ?? 8),
  )
  const pad = (key: 'x' | 'y') =>
    Math.min(
      3000,
      Math.max(0, Math.min(...list.map((i) => i[key])) - frame[key]),
    )
  // A symmetric inset describes alignment. Fixed padding would push the
  // content off centre when the container shrinks.
  const box = bounds(list)
  const centered = (axis: 'x' | 'y', size: 'w' | 'h') =>
    Math.abs(box[axis] + box[size] / 2 - frame[axis] - frame[size] / 2) <= 0.5
  const cx = centered('x', 'w')
  const cy = centered('y', 'h')
  const presentation = {
    ...frame.presentation,
    align: (cx ? 1 : 0) + (cy ? 3 : 0),
    flow: 'Flex' as const,
    column,
    px: cx ? 0 : pad('x'),
    py: cy ? 0 : pad('y'),
    pt: undefined,
    pr: undefined,
    pb: undefined,
    pl: undefined,
    [column ? 'rowGap' : 'gap']: gap,
  }
  let k = 0
  return items.map((i) =>
    i === frame
      ? { ...frame, presentation }
      : list.includes(i)
        ? { ...sorted[k++], parentFrame: frame.id }
        : i,
  )
}
