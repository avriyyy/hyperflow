import type { News } from '../../work/file'
import type { Item } from '../../work/model'
import { around, boxOf, clamp, cover, ring, sweep, tint, touch, typed, type Act, type Box, type Hand } from '../../work/crew/hand'
import { words, type Block } from './data'
import { font, type Box as Line } from './layout'
import type { Prose } from './prose'

const paper = '#ffffff'
const wordsOf = (i?: Item) => (i?.type === 'text' ? words(i as Block) : '')

// An agent writes the way people do: letter by letter, line by line.
export function docHand(e: Prose): Hand {
  const stack = () => e.scroll.querySelector('.doc-stack')?.getBoundingClientRect()
  const size = (r: DOMRect) => r.width / e.width
  const lines = (id: string) => {
    const i = e.layout.ids.get(id)
    return i === undefined ? [] : e.layout.frames[i].boxes
  }
  const put = (r: DOMRect, b: { p: number; x: number; y: number; w: number; h: number }): Box => {
    const s = size(r),
      page = e.place(b.p)
    return { x: r.left + (page.x + b.x) * s, y: r.top + (page.y + b.y) * s, w: b.w * s, h: b.h * s }
  }
  const boxOfBlock = (id: string) => () => {
    const r = stack(),
      list = lines(id)
    return r && list.length ? around(list.map((b) => put(r, b))) : undefined
  }
  // Where the letter number k of a line begins.
  function letter(b: Line, k: number) {
    const l = b.line!
    let n = k - l.from,
      x = b.x
    for (const { run, w } of l.parts) {
      const len = run.text.length
      const take = clamp(n, 0, len)
      if (!take) break
      // Letters are not equally wide, and the caret stands between two of them.
      const look = take < len && b.f && font(b.f, run),
        own = look ? e.layout.tools.measure(run.text.slice(0, take), look) / (e.layout.tools.measure(run.text, look) || 1) : take / len
      x += w * own + (l.extra ? l.extra * (run.text.slice(0, take).split(' ').length - 1) : 0)
      n -= take
    }
    return x
  }
  const text = (id: string, from: number, to: number, fresh: boolean, said: string): Act => {
    const type = typed(said.slice(from, to))
    return {
      id,
      ms: type.ms,
      gap: 1,
      even: true,
      mood: 'type',
      box: boxOfBlock(id),
      pen(p, all) {
        const r = stack(),
          k = from + type.at(p),
          list = lines(id).filter((b) => b.line)
        const b = list.find((b) => k <= b.line!.to) ?? list.at(-1)
        if (!r || !b) return all
        const s = put(r, { ...b, x: letter(b, k) })
        return { x: s.x + 1, y: s.y + s.h / 2, h: s.h }
      },
      show(p, q, ink) {
        const r = stack()
        if (!r) return
        const s = size(r),
          k = from + type.at(p)
        for (const b of lines(id)) {
          const l = b.line
          if (!l) {
            // Marks beside the text: the box of a task, a line of a quote.
            if (p <= 0 && fresh) cover(ink.ctx, put(r, b), paper)
            continue
          }
          if (l.to < from || l.from > to) continue
          if (!fresh) {
            const a = letter(b, Math.max(from, l.from)),
              z = letter(b, Math.min(k, to, l.to))
            tint(ink, put(r, { ...b, x: a - 1, w: z - a + 2 }), 0.2 * (1 - q))
          }
          if (k >= Math.min(to, l.to)) continue
          const begun = k > l.from,
            x = begun ? letter(b, k) : fresh && !l.from ? b.x - 30 : letter(b, Math.max(from, l.from)),
            end = to < l.to ? letter(b, to) : b.x + Math.max(b.w, l.w + l.extra * 40) + 4
          cover(ink.ctx, put(r, { p: b.p, x, y: b.y - 1, w: end - x, h: b.h + 2 }), paper)
        }
      },
    }
  }
  // Tables, pictures and everything else come down like a blind.
  const block = (id: string, is: Item): Act => ({
    id,
    mood: is.type === 'table' ? 'calculate' : 'draw',
    word: is.type === 'table' ? (is.program ? 'Inserting code' : 'Making a table') : is.type === 'image' ? 'Placing a picture' : undefined,
    ms: 760,
    box: boxOfBlock(id),
    pen: (p, b) => ({ x: b.x + b.w * (0.5 + 0.42 * Math.sin(p * 5)), y: b.y + b.h * p }),
    show(p, q, ink) {
      const b = boxOfBlock(id)()
      if (!b) return
      const at = b.h * p
      cover(ink.ctx, { x: b.x - 2, y: b.y + at - (p ? 0 : 2), w: b.w + 4, h: b.h - at + 6 }, paper, p > 0 && p < 1 ? Math.min(30, b.h * 0.3) : 0, true)
      if (p > 0) ring(ink, { ...b, h: at }, 0.8 * (1 - q))
    },
  })
  return {
    room: () => boxOf(e.scroll),
    acts({ changes }: News) {
      const acts: Act[] = []
      let look = false
      for (const { id, was, is } of changes) {
        if (!is || is.type === 'comment' || is.type === 'suggestion') continue
        if (is.type === 'page' || is.type === 'styles') {
          look = true
          continue
        }
        if (!e.layout.ids.has(id)) continue
        if (!was) {
          const said = wordsOf(is)
          acts.push(is.type === 'text' ? text(id, 0, said.length, true, said) : block(id, is))
        } else if (is.type === 'text' && wordsOf(was) !== wordsOf(is)) {
          const a = wordsOf(was),
            b = wordsOf(is)
          let from = 0,
            end = 0
          while (from < a.length && from < b.length && a[from] === b[from]) from++
          while (end < a.length - from && end < b.length - from && a.at(-1 - end) === b.at(-1 - end)) end++
          acts.push(b.length - end > from ? text(id, from, b.length - end, false, b) : touch(id, boxOfBlock(id)))
        } else acts.push(touch(id, boxOfBlock(id)))
      }
      // In the order they are read.
      const at = (a: Act) => e.layout.ids.get(a.id) ?? 0
      acts.sort((a, b) => at(a) - at(b))
      if (look) {
        const sheet = () => {
          const r = stack(),
            room = boxOf(e.scroll)
          return r && room ? { x: r.left, w: r.width, y: Math.max(r.top, room.y), h: Math.min(r.bottom, room.y + room.h) - Math.max(r.top, room.y) } : undefined
        }
        acts.unshift({
          id: 'look',
          mood: 'paint',
          ms: 900,
          box: sheet,
          pen: (p, b) => ({ x: b.x + b.w * 0.8, y: b.y + b.h * p }),
          show(p, _, ink) {
            const b = sheet()
            if (b) sweep(ink, b, p)
          },
        })
      }
      return acts
    },
    spot: (id) => (e.layout.ids.has(id) ? { box: boxOfBlock(id) } : undefined),
    follow(act) {
      const room = boxOf(e.scroll),
        b = act.box()
      if (!room || !b || act.id === 'look') return
      const y = b.h > room.h * 0.6 ? (act.pen?.(0.5, b).y ?? b.y) : b.y + b.h / 2
      if (y < room.y + room.h * 0.16 || y > room.y + room.h * 0.72) e.scroll.scrollTo({ top: e.scroll.scrollTop + y - room.y - room.h * 0.42, behavior: 'smooth' })
    },
  }
}
