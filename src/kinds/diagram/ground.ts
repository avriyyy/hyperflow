import type { DrawTools } from '../../work/kind'
import { alpha, carry, contrast, dark, ends, legible, mix, over, readable } from '../../work/legible'
import { extent, hits, type Entry } from './geometry'
import { bounds, overlaps } from './layout'
import { colors, paint, type Box, type Page, type Placed, type Point } from './schema'

// The page a diagram is drawn for.
const own = '#ffffff',
  text = '#202b41'
const inside = (a: Box, b: Box) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h
export const at = (p: Point, w: number, h: number): Box => ({ x: p.x - w / 2, y: p.y - h / 2, w, h })

type Surface = { box: Box; fill: string }
export type Shade = { ink(label: Box): string; under: string; halo?: string }

// A native diagram is drawn on the editor's canvas and on the export's
// paper. Resolve its colours at paint time, without changing saved colours.
export function onPaper(e: Entry, page: Page, paper: string): { entry: Entry; shade?: Shade } {
  const n = e.item
  if (n.mx || n.excal || n.type === 'ink') return { entry: e }
  const look = paint(n, page)
  const stroke = alpha(look.stroke) ? legible(look.stroke, [paper], 3) ?? look.stroke : look.stroke
  if (n.type === 'link') return {
    entry: { ...e, item: { ...n, stroke } },
    shade: { under: paper, ink: () => carry(text, own, [paper], 4.5) },
  }
  let fill = look.fill
  if (dark(paper) && alpha(fill) === 1 && contrast(fill, own) < 1.45) {
    const accent = page.palette?.find(c => c.name === n.role)?.value ?? n.stroke
    fill = mix(paper, accent ?? fill, accent ? 0.21 : 0.09)
  }
  const bg = over(fill, paper)
  const read = (color: string) => {
    if (!alpha(color)) return color
    return legible(carry(color, own, [bg], 4.5), [bg], 4.5) ?? color
  }
  const item = { ...n, fill, stroke, color: read(n.color ?? text) }
  if (n.text) item.text = n.text.map(r => r.color && !r.mark && colors.test(r.color) ? { ...r, color: read(r.color) } : r)
  return { entry: { ...e, item } }
}
// What is behind a place: the page, or what is drawn there already. `crosses` says
// whether something that is not a plain box touches it.
export function behind(box: Box, on: string[], surfaces: Surface[], crosses?: (b: Box) => boolean) {
  let found = on
  for (const s of surfaces) {
    if (inside(s.box, box)) found = found.map((c) => over(s.fill, c))
    else if (crosses ? crosses(s.box) : overlaps(s.box, box)) found = [...found, ...found.map((c) => over(s.fill, c))]
  }
  return ends(found)
}
// Everything as it is drawn on the page, in colors that can be seen on `on`. Shapes that
// have a color of their own keep it, and so do the words on them.
export function carried(list: Iterable<Entry>, page: Page, on: string[]) {
  const surfaces: Surface[] = [],
    first = ends(on)
  return [...list].map((e): { entry: Entry; shade?: Shade } => {
    const n = e.item
    if (n.type === 'link') {
      const points = e.points!
      const ground = behind(bounds(points.map((p) => ({ ...p, w: 0, h: 0 }))), first, surfaces, (b) => points.some((p, i) => i && hits(points[i - 1], p, b)))
      const { stroke } = paint(n, page),
        clear = readable(ground, 3),
        below = [...surfaces]
      // A line that goes from a light box to a dark page cannot be right on both. It gets
      // an edge in the color of the first.
      return {
        entry: { ...e, points, item: { ...n, stroke: carry(stroke, own, clear ? ground : [ground[0]], 3) } },
        shade: { ink: (label) => carry('#283449', own, behind(label, first, below), 4.5), under: ground[0], ...(clear ? {} : { halo: ground[0] }) },
      }
    }
    const box = extent(n),
      ground = behind(box, first, surfaces),
      look = paint(n, page)
    const next: Placed = { ...n }
    // A box around other things is a tint of the page, so it is a tint of the new one too.
    if (n.type === 'group' && n.kind && n.kind !== 'group' && !n.fill) {
      const brand = page.palette?.find((c) => c.name === n.role)?.value
      if (dark(ground[0])) next.fill = brand ? mix(ground[0], brand, 0.22) : mix(ground[0], '#ffffff', 0.08)
      else if (contrast(own, ground[0]) > 1.05) next.fill = brand ? mix(ground[0], brand, 0.14) : mix(ground[0], own, 0.5)
    }
    const fill = next.type === 'ink' ? '#ffffff00' : (next.fill ?? look.fill),
      solid = alpha(fill) > 0.5
    const stands = solid && ground.every((g) => contrast(over(fill, g), g) >= 3)
    if (!stands || (n.type === 'shape' && n.lifeline)) next.stroke = carry(look.stroke, own, ground, 3)
    if (next.type !== 'ink' && (!solid || next.fill !== (n as { fill?: string }).fill)) {
      const paper = solid ? ground.map((g) => over(fill, g)) : ground
      const read = (c: string) => carry(c, own, paper, 4.5)
      next.color = read(next.color ?? text)
      if (next.text) next.text = next.text.map((r) => (r.color && !r.mark && colors.test(r.color) ? { ...r, color: read(r.color) } : r))
    }
    if (alpha(fill) > 0.1 && n.type !== 'ink' && !(n.type === 'group' && (!n.kind || n.kind === 'group'))) surfaces.push({ box, fill })
    return { entry: { ...e, item: next } }
  })
}
// The place an entry really takes, without the room the editor keeps around lines.
export function edge(e: Entry, page: Page, tools: DrawTools, labels: (p: Point[]) => { text: string; at: Point }[]): Box[] {
  const n = e.item,
    pad = (n.weight ?? 1.6) / 2
  if (n.type !== 'link') {
    if (n.type === 'group' && (!n.kind || n.kind === 'group')) return []
    return [bounds([extent(n)], n.type === 'shape' && n.shape === 'text' ? 0 : pad)]
  }
  const ps = e.points!,
    head = (h?: string) => (h && h !== 'none' ? 9 : 0)
  return [
    bounds(ps.map((p) => ({ ...p, w: 0, h: 0 })), pad),
    bounds([{ ...ps[0], w: 0, h: 0 }], head(n.start)),
    bounds([{ ...ps.at(-1)!, w: 0, h: 0 }], head(n.end ?? 'arrow')),
    ...labels(ps).map((l) => at(l.at, tools.measure(l.text, { family: 'Inter', size: 13, weight: 500 }) + 10, 20)),
  ]
}
