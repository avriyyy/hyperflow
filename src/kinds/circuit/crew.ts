import type { News, WorkFile } from '../../work/file'
import type { Item } from '../../work/model'
import { boxOf, clamp, glide, part, ring, settle, touch, type Act, type Box, type Hand } from '../../work/crew/hand'
import { clean, fade, outline, shift } from '../../work/crew/svg'
import type { Canvas } from './canvas'
import { split } from './net'

// Parts are laid on the table one by one, and a wire is pulled from its first pin to the second.
export function circuitHand(f: WorkFile, canvas: () => Canvas | undefined): Hand {
  const g = (id: string) => canvas()?.shown.get(id)?.g
  const where = (id: string) => (): Box | undefined => {
    const c = canvas(),
      v = c?.box(id)
    if (!c || !v) return
    const r = c.host.getBoundingClientRect(),
      [x, y] = c.screen([v[0], v[1]])
    return { x: r.left + x, y: r.top + y, w: Math.max(2, (v[2] - v[0]) * c.z), h: Math.max(2, (v[3] - v[1]) * c.z) }
  }
  const put = (i: Item): Act => ({
    id: i.id,
    mood: 'draw',
    ms: 420,
    gap: 0.8,
    box: where(i.id),
    pen: (p, b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 - 26 * (1 - settle(clamp(p * 1.6))) }),
    show(p, q, ink) {
      const el = g(i.id),
        name = g('~' + i.id)
      if (!el) return
      // It comes down from a little above and lands.
      const box = el.firstElementChild ? [...el.children] : []
      if (q > 0) (box.forEach((v) => clean(v)), clean(el), name && clean(name))
      else {
        const t = settle(clamp(p * 1.6))
        fade(el, clamp(p * 3))
        box.forEach((v) => shift(v as SVGGElement, 0, -46 * (1 - t)))
        if (name) fade(name, part(p, 0.6, 1))
      }
      const b = q > 0 && where(i.id)()
      if (b) ring(ink, b, 0.7 * (1 - q))
    },
  })
  const pull = (id: string): Act => ({
    id,
    mood: 'connect',
    ms: 460,
    gap: 0.6,
    box: where(id),
    pen(p, b) {
      const c = canvas(),
        el = g(id)?.querySelector<SVGPathElement>('.circuit-core')
      if (!c || !el) return b
      const at = el.getPointAtLength(el.getTotalLength() * glide(p)),
        r = c.host.getBoundingClientRect(),
        [x, y] = c.screen([at.x, at.y])
      return { x: r.left + x, y: r.top + y }
    },
    show(p, q) {
      const el = g(id)
      if (!el) return
      const all = [...el.children]
      if (q > 0) return all.forEach((v) => clean(v))
      const lines = all.filter((v) => v.tagName === 'path'),
        ends = all.filter((v) => v.tagName === 'circle')
      lines.forEach((v) => outline(v, glide(p)))
      ends.forEach((v, k) => fade(v, k < 2 ? 1 : part(p, 0.9, 1)))
    },
  })
  return {
    room() {
      const c = canvas()
      if (!c) return
      const r = c.host.getBoundingClientRect(),
        room = c.room()
      return { x: r.left + room.x, y: r.top, w: room.w, h: r.height - 66 }
    },
    acts({ changes }: News) {
      const c = canvas()
      if (!c) return []
      const fresh: Item[] = [],
        wires: string[] = [],
        rest: Act[] = []
      for (const { id, was, is } of changes) {
        if (!is || !['part', 'wire', 'note'].includes(is.type)) continue
        if (was) rest.push(touch(id, where(id)))
        else if (is.type === 'wire') wires.push(id)
        else fresh.push(is)
      }
      const side = (i: Item) => c.box(i.id)?.[0] ?? 0
      fresh.sort((a, b) => Number(!!a.on) - Number(!!b.on) || side(a) - side(b))
      // A wire comes as soon as both of its parts lie there.
      const all: Act[] = [],
        left = new Set(wires),
        waits = new Set(fresh.map((i) => i.id))
      for (const i of fresh) {
        all.push(put(i))
        waits.delete(i.id)
        for (const id of left) {
          const w = f.get(id)
          if ([w?.a, w?.b].some((e) => waits.has(split(String(e))[0]))) continue
          all.push(pull(id))
          left.delete(id)
        }
      }
      return [...rest, ...all, ...[...left].map(pull)]
    },
    spot: (id) => (canvas()?.box(id) ? { box: where(id) } : undefined),
    follow(act) {
      const c = canvas()
      if (!c || c.gesture || c.open || c.touches.size) return
      const b = act.box?.() ?? boxOf(g(act.id)),
        r = c.host.getBoundingClientRect(),
        room = c.room()
      if (!b || (b.x > r.left + room.x + 20 && b.x + b.w < r.left + room.x + room.w - 20 && b.y > r.top + 56 && b.y + b.h < r.top + room.h - 40)) return
      c.fit()
    },
  }
}
