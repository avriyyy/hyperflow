import type { News, WorkFile } from '../../work/file'
import type { Item } from '../../work/model'
import { boxOf, clamp, glide, part, ring, tint, touch, typed, type Act, type Box, type Hand } from '../../work/crew/hand'
import { build, clean, fade, nib, outline, shift, tip, write } from '../../work/crew/svg'
import type { Canvas } from './canvas'

type Placed = Item & { x: number; y: number; w: number; h: number }
const placed = (i?: Item): i is Placed => typeof i?.x === 'number'
const words = (i: Item) => JSON.stringify([i.text, i.label, i.rows, i.startLabel, i.endLabel])

// Shapes are drawn with a pen, links run from one to the other, and a new layout flows into place.
export function diagramHand(f: WorkFile, canvas: () => Canvas | undefined): Hand {
  // The view glides there. Whoever takes hold of it has it at once.
  let riding = 0
  function ride(c: Canvas, z: number, to: { x: number; y: number }) {
    cancelAnimationFrame(riding)
    const from = { z: c.z, ...c.pos },
      start = performance.now()
    let last = c.pos
    const step = () => {
      if (c.closed || c.pos !== last || c.gesture) return
      const t = glide(clamp((performance.now() - start) / 460))
      c.z = from.z + (z - from.z) * t
      last = c.pos = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
      c.camera()
      if (t < 1) riding = requestAnimationFrame(step)
    }
    step()
  }
  const g = (id: string) => canvas()?.visible.get(id)
  const where = (id: string) => (): Box | undefined => {
    const c = canvas(),
      e = c?.s.entries.get(id)
    if (!c || !e) return
    const r = c.host.getBoundingClientRect(),
      p = c.screen(e.box)
    return { x: r.left + p.x, y: r.top + p.y, w: Math.max(2, e.box.w * c.z), h: Math.max(2, e.box.h * c.z) }
  }
  // Along the link, from its beginning.
  const along = (id: string, p: number, b: Box) => {
    const c = canvas(),
      ps = c?.s.entries.get(id)?.points
    if (!c || !ps?.length) return b
    const r = c.host.getBoundingClientRect(),
      len = ps.map((q, i) => (i ? Math.hypot(q.x - ps[i - 1].x, q.y - ps[i - 1].y) : 0))
    let left = len.reduce((s, n) => s + n, 0) * p,
      at = ps[0]
    for (let i = 1; i < ps.length; i++) {
      const t = clamp(left / (len[i] || 1))
      at = { x: ps[i - 1].x + (ps[i].x - ps[i - 1].x) * t, y: ps[i - 1].y + (ps[i].y - ps[i - 1].y) * t }
      if (left <= len[i]) break
      left -= len[i]
    }
    const q = c.screen(at)
    return { x: r.left + q.x, y: r.top + q.y }
  }
  // The pen runs along the outline, then writes the words into it.
  const node = (i: Item): Act => {
    const words = typeof i.text === 'string' ? i.text : Array.isArray(i.text) ? i.text.map((r: { text?: string }) => r.text ?? '').join('') : '',
      ms = 300 + (words ? typed(words, 1100).ms : 160),
      half = words ? 300 / ms : 0.5
    return {
      id: i.id,
      mood: (p) => (p > half && words ? 'type' : 'draw'),
      even: true,
      hold: 60,
      pen(p, b) {
        const el = g(i.id)
        if (p > half) {
          const at = nib([...(el?.querySelectorAll('text') ?? [])], part(p, half, 1))
          if (at) return at
        }
        return tip(el?.querySelector('[data-crew=line]'), glide(part(p, 0, half))) ?? { x: b.x + b.w * p, y: b.y + b.h * p }
      },
      part: i.in,
      ms,
      gap: 1,
      box: where(i.id),
      show(p, q, ink) {
        const el = g(i.id)
        if (el) q > 0 ? clean(el) : build(el, p, half)
        const b = q > 0 && where(i.id)()
        if (b) ring(ink, b, 0.7 * (1 - q))
      },
    }
  }
  const link = (id: string): Act => ({
    id,
    mood: 'connect',
    ms: 420,
    gap: 0.6,
    box: where(id),
    pen: (p, b) => along(id, p, b),
    show(p, q) {
      const el = g(id)
      if (!el) return
      if (q > 0) return clean(el)
      const [line, ...rest] = [...el.children].slice(1)
      if (!line) return
      outline(line, p)
      const heads = rest.filter((c) => c.tagName === 'g')
      heads.forEach((c, k) => fade(c, k === heads.length - 1 ? part(p, 0.85, 1) : part(p, 0, 0.15)))
      for (const c of rest) if (c.tagName === 'rect') fade(c, part(p, 0.4, 0.6))
      write(rest.filter((c) => c.tagName === 'text'), part(p, 0.45, 1))
    },
  })
  return {
    room() {
      const c = canvas()
      if (!c) return
      const r = c.host.getBoundingClientRect(),
        room = c.room()
      return { x: r.left, y: r.top, w: room.w, h: r.height - 66 }
    },
    get part() {
      return canvas()?.s.page.id
    },
    acts({ changes }: News) {
      const c = canvas()
      if (!c) return []
      const page = c.s.page.id,
        nodes: Act[] = [],
        links: Act[] = [],
        moved = new Map<string, { x: number; y: number }>()
      for (const { id, was, is } of changes) {
        if (!is || is.type === 'comment' || is.type === 'suggestion' || is.type === 'page') continue
        if (is.type === 'link') {
          if (!was) links.push(link(id))
          else if (words(was) !== words(is)) links.push(touch(id, where(id)))
        } else if (!was) nodes.push(node(is))
        else if (placed(was) && placed(is) && (was.x !== is.x || was.y !== is.y)) moved.set(id, { x: was.x - is.x, y: was.y - is.y })
        else nodes.push(touch(id, where(id)))
      }
      const top = (a: Act) => c.s.entries.get(a.id)?.box
      nodes.sort((a, b) => (top(a)?.y ?? 0) + (top(a)?.x ?? 0) * 0.4 - (top(b)?.y ?? 0) - (top(b)?.x ?? 0) * 0.4)
      // A link is drawn once both of its ends are there.
      const all: Act[] = [],
        left = new Set(links),
        fresh = new Set(nodes.map((n) => n.id))
      const ends = (id: string) => {
        const l = f.get(id) as { from?: { id?: string }; to?: { id?: string } } | undefined
        return [l?.from?.id, l?.to?.id]
      }
      for (const n of nodes) {
        all.push(n)
        fresh.delete(n.id)
        for (const l of left)
          if (!ends(l.id).some((e) => e && fresh.has(e))) {
            all.push(l)
            left.delete(l)
          }
      }
      all.push(...left)
      if (moved.size) {
        const lines = c.s.index.all.filter((e) => e.item.type === 'link').map((e) => e.item.id)
        const area = (): Box | undefined => {
          const r = c.host.getBoundingClientRect()
          return { x: r.left + 40, y: r.top + 40, w: r.width - 80, h: r.height - 120 }
        }
        const first = [...moved.keys()][0]
        all.unshift({
          id: 'flow',
          mood: moved.size > 1 ? 'sort' : 'move',
          word: moved.size > 1 ? 'Arranging' : undefined,
          ms: 760,
          gap: 0.9,
          box: moved.size === 1 ? where(first) : area,
          pen: moved.size === 1 ? (_, b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }) : undefined,
          show(p, q, ink) {
            for (const [id, d] of moved) {
              const el = g(id)
              if (el) q > 0 ? clean(el) : shift(el, d.x * (1 - p), d.y * (1 - p))
              const b = moved.size < 12 && p > 0 && where(id)()
              if (b) tint(ink, { ...b, x: b.x + d.x * (1 - p) * c.z, y: b.y + d.y * (1 - p) * c.z }, 0.14 * (1 - q), 4)
            }
            // Links find their new way at the end.
            for (const id of lines) {
              const el = g(id)
              if (el) q > 0 ? clean(el) : fade(el, glide(part(p, 0.55, 1)))
            }
          },
        })
      }
      return all.map((a) => ({ ...a, part: page }))
    },
    spot: (id) => (canvas()?.s.entries.has(id) ? { box: where(id) } : undefined),
    follow(act) {
      const c = canvas()
      if (!c || c.gesture || c.touches.size) return
      const room = c.room(),
        all = c.s.box,
        wide = Math.min((room.w - 96) / all.w, (room.h - 130) / all.h)
      // All of it when that can still be read, else the place where something happens.
      const b = wide > 0.45 ? all : (c.s.entries.get(act.id)?.box ?? all),
        z = wide > 0.45 ? Math.min(c.z, wide) : Math.max(0.6, Math.min(c.z, 1))
      const a = c.screen(b)
      if (c.z <= z + 0.001 && a.x > 24 && a.y > 56 && a.x + b.w * c.z < room.w - 24 && a.y + b.h * c.z < room.h - 50) return
      ride(c, z, { x: room.w / 2 - (b.x + b.w / 2) * z, y: (room.h - 10) / 2 - (b.y + b.h / 2) * z })
    },
  }
}
