import type { News, WorkFile } from '../../work/file'
import type { Merge } from './schema'
import { cellKey } from './table'
import type { Item } from '../../work/model'
import { boxOf, clamp, part, ring, spring, sweep, tint, typed, type Act, type Box, type Hand } from '../../work/crew/hand'
import { build, clean, fade, nib, open, plot, pop, shift, write } from '../../work/crew/svg'

// The slide an item is on, and the item that is drawn there itself.
function placeOf(f: WorkFile, id: string) {
  let i = f.get(id)
  while (i?.in) {
    const up = f.get(i.in)
    if (!up || up.type === 'slide') return { slide: i.in, top: i.id }
    i = up
  }
  return i?.type === 'slide' ? { slide: i.id, top: '' } : undefined
}
const text = (i?: Item) => JSON.stringify([i?.runs, i?.cells, i?.cellText, i?.data])
function changedCell(was: Item, is: Item) {
  for (const field of ['styles', 'cellText'] as const) {
    const old = was[field] as Record<string, unknown> | undefined,
      next = is[field] as Record<string, unknown> | undefined
    for (const key of new Set([...Object.keys(next ?? {}), ...Object.keys(old ?? {})]))
      if (JSON.stringify(old?.[key]) !== JSON.stringify(next?.[key])) {
        const [row, column] = key.split(',').map(Number)
        const merge = (is.merges as Merge[] | undefined)?.find((m) =>
          row >= m.row && row < m.row + m.rowspan && column >= m.column && column < m.column + m.colspan,
        )
        return merge ? cellKey(merge.row, merge.column) : key
      }
  }
}
const spots = ['x', 'y', 'w', 'h', 'rotate', 'slot', 'role'] as const

// Shapes are drawn, words written, pictures opened, and charts grow.
export function slidesHand(f: WorkFile, root: () => HTMLElement | null, slide: string): Hand {
  const paper = () => root()?.querySelector('.slides-paper')
  const layer = (id: string) => paper()?.querySelector<SVGGElement>('svg g[data-layer="' + CSS.escape(id) + '"]')
  const boxAt = (id: string) => () => boxOf(paper()?.querySelector('[data-hit="' + CSS.escape(id) + '"]') ?? layer(id))
  const thumb = (id: string) => root()?.querySelector<HTMLElement>('.slides-page[data-page="' + CSS.escape(id) + '"]')
  function made(i: Item, on: string): Act {
    const type = i.type,
      words = String((i.runs as { text: string }[] | undefined)?.map((r) => r.text).join('') ?? '')
    return {
      id: i.id,
      mood: type === 'text' ? 'type' : type === 'table' ? 'calculate' : type === 'image' ? 'move' : 'draw',
      word: { table: 'Making a table', image: 'Placing a picture', chart: 'Drawing a chart' }[type],
      part: on,
      ms: type === 'text' ? typed(words, 2200).ms : type === 'chart' ? 1100 : type === 'table' ? 800 : 460,
      gap: type === 'chart' ? 0.8 : type === 'text' ? 1 : 0.62,
      box: boxAt(i.id),
      ...(type === 'text' ? { even: true, pen: (p: number, b: Box) => nib([...(layer(i.id)?.querySelectorAll('text') ?? [])], p) ?? { x: b.x + b.w * p, y: b.y + b.h / 2 } } : {}),
      show(p, q, ink) {
        const g = layer(i.id),
          b = boxAt(i.id)()
        if (!g || !b) return
        if (q > 0) clean(g)
        else if (type === 'text') {
          const list = [...g.querySelectorAll('text')]
          write(list, p)
          for (const el of g.children) if (el.tagName !== 'text' && !el.querySelector('text')) fade(el, part(p, 0, 0.4))
        } else if (type === 'chart') plot(g, p)
        else if (type === 'table')
          [...g.children].forEach((c, k, all) => {
            fade(c, part(p, (0.75 * k) / all.length, 0.25 + (0.75 * k) / all.length))
          })
        else if (type === 'image') for (const c of g.children) c.tagName === 'defs' || open(c, p)
        else if (type === 'icon' || i.shape === 'line') build(g, p)
        else
          for (const c of g.children)
            if (c.tagName === 'text' || c.querySelector('text')) fade(c, part(p, 0.5, 1))
            else pop(c, part(p, 0.12, 1))
        if (p > 0) ring(ink, b, 0.9 * (1 - q), clamp(p * 1.4))
      },
    }
  }
  function changed(was: Item, is: Item, on: string): Act {
    const id = is.id,
      words = text(was) !== text(is),
      from = spots.some((k) => JSON.stringify(was[k]) !== JSON.stringify(is[k])),
      free = typeof was.x === 'number' && typeof is.x === 'number'
    const cell = is.type === 'table' ? changedCell(was, is) : undefined
    const focused = () => cell ? layer(id)?.querySelector('[data-cell="' + CSS.escape(cell) + '"]') ?? layer(id) : layer(id)
    const area = () => cell ? boxOf(focused()) ?? boxAt(id)() : boxAt(id)()
    const dx = free ? Number(was.x) - Number(is.x) : 0,
      dy = free ? Number(was.y) - Number(is.y) : 0
    return {
      id,
      word: JSON.stringify(was.animations) !== JSON.stringify(is.animations) ? 'Setting an animation' : undefined,
      mood: words ? (is.type === 'chart' ? 'calculate' : 'type') : from ? 'move' : 'paint',
      part: on,
      ms: words ? 620 : 420,
      gap: 0.5,
      box: area,
      pen: (p, b) => (words ? nib([...(focused()?.querySelectorAll('text') ?? [])], p) : undefined) ?? { x: b.x + b.w * 0.6, y: b.y + b.h * 0.6 },
      show(p, q, ink) {
        const g = layer(id),
          b = area()
        if (!g || !b) return
        if (q > 0) clean(g)
        else {
          if (from && free) shift(g, dx * (1 - p), dy * (1 - p))
          if (words) {
            if (is.type === 'chart') plot(g, p)
            else write([...(focused()?.querySelectorAll('text') ?? [])], p)
          }
        }
        if (!from) tint(ink, b, 0.13 * p * (1 - q), 4)
        ring(ink, b, Math.min(1, p * 3) * (1 - q))
      },
    }
  }
  const strip = (id: string): Act => ({
    id: 'page ' + id,
    mood: 'move',
    word: 'Adding a slide',
    ms: 420,
    gap: 0.35,
    box: () => boxOf(thumb(id)),
    show(p, q, ink) {
      const el = thumb(id)
      if (!el) return
      const done = p >= 1
      el.style.opacity = done ? '' : String(clamp(p * 2))
      el.style.scale = done ? '' : String(0.72 + 0.28 * spring(p))
      const b = boxOf(el.querySelector('.slides-thumb') ?? el)
      if (b && p > 0) ring(ink, b, 1 - q, 1, 2)
    },
  })
  return {
    room: () => boxOf(root()?.querySelector('.slides-main')),
    part: slide,
    sign() {
      const b = boxOf(root()?.querySelector('.slides-viewport'))
      return b && { x: b.x + b.w / 2, y: b.y + b.h - 8 }
    },
    acts({ changes }: News) {
      const pages: Act[] = [],
        acts: { at: number; act: Act; slide: string }[] = [],
        seen = new Set<string>()
      let look = false
      const order = [...(paper()?.querySelectorAll('svg > g[data-layer]') ?? [])].map((g) => g.getAttribute('data-layer')!)
      for (const { id, was, is } of changes) {
        if (!is || is.type === 'comment' || is.type === 'suggestion') continue
        if (is.type === 'deck') {
          look = true
          continue
        }
        const at = placeOf(f, id)
        if (!at) continue
        if (is.type === 'slide') {
          if (!was) pages.push(strip(id))
          else if (id === slide && [was.background, was.picture, was.gradient].join() !== [is.background, is.picture, is.gradient].join()) look = true
          continue
        }
        if (seen.has(at.top)) continue
        seen.add(at.top)
        const top = f.get(at.top)!
        const same = was && (top.id === id || is.type === 'table' || JSON.stringify(was.animations) !== JSON.stringify(is.animations))
        acts.push({ slide: at.slide, at: order.indexOf(at.top), act: same ? changed(was, is, at.slide) : made(top, at.slide) })
      }
      const slides = f.in().map((i) => i.id)
      acts.sort((a, b) => slides.indexOf(a.slide) - slides.indexOf(b.slide) || a.at - b.at)
      const all = [...pages, ...acts.map((a) => a.act)]
      if (look)
        all.unshift({
          id: 'look',
          mood: 'paint',
          part: slide,
          ms: 1000,
          box: () => boxOf(paper()),
          pen: (p, b) => ({ x: b.x + b.w * p, y: b.y + b.h * 0.7 }),
          show(p, _, ink) {
            const b = boxOf(paper())
            if (b) sweep(ink, b, p, true)
          },
        })
      return all
    },
    spot(id) {
      const at = placeOf(f, id)
      return at && { part: at.slide, box: at.top ? boxAt(at.top) : () => boxOf(paper()) }
    },
    follow(act) {
      if (act.id.startsWith('page ')) thumb(act.id.slice(5))?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
    },
  }
}
