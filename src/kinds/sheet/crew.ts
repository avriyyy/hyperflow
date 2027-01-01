import type { News } from '../../work/file'
import { boxOf, clamp, cover, meets, ring, settle, sweep, tint, typed, type Act, type Box, type Hand } from '../../work/crew/hand'
import { cellsOf, point, rect, unpack, type Block, type Grid, type Point } from './grid'
import { font, left, top, type View } from './canvas'

const cellAt = (k: string) => point(k)

// A ring hops from cell to cell and leaves the values behind. Large tables fill in a wave.
export function sheetHand(g: Grid, view: View, host: () => HTMLElement | null, sheet: string): Hand {
  const put = (b: Box): Box | undefined => {
    const r = host()?.getBoundingClientRect()
    return r && { x: r.left + b.x, y: r.top + b.y, w: b.w, h: b.h }
  }
  const cell = (p: Point) => put(view.bounds({ r: p.r, c: p.c, b: p.r, d: p.c }))
  const room = (): Box | undefined => {
    const el = host()
    return el ? put({ x: left, y: top, w: el.clientWidth - left, h: el.clientHeight - top }) : undefined
  }
  const chart = (id: string) => host()?.querySelector<HTMLElement>('.sheet-chart[data-id="' + CSS.escape(id) + '"]')
  function cells(list: Point[], fresh: Set<Point>, sums: boolean): Act {
    const n = list.length
    // Rows and columns of the wave, so that a whole table does not take a minute.
    const cols = [...new Set(list.map((p) => p.c))].sort((a, b) => a - b),
      rows = [...new Set(list.map((p) => p.r))].sort((a, b) => a - b),
      many = n > 60
    const turn = list.map((p, i) => (many ? (rows.indexOf(p.r) + cols.indexOf(p.c) * 0.8) / (rows.length + cols.length * 0.8) : i / n)),
      length = many ? 0.18 : Math.max(1 / n, 0.06)
    const at = (p: number) => {
      if (!many) return list[Math.min(n - 1, Math.floor(p * (1 + length) * n))]
      const r = rows[Math.min(rows.length - 1, Math.floor(p * rows.length))]
      return { r, c: cols[Math.min(cols.length - 1, Math.floor(((p * 7) % 1) * cols.length))] }
    }
    return {
      id: 'cells',
      mood: !fresh.size ? 'paint' : many || sums ? 'calculate' : 'type',
      word: many && fresh.size ? 'Filling cells' : undefined,
      part: sheet,
      ms: Math.min(2400, 260 + n * 70),
      gap: 0.95,
      hold: 48,
      even: true,
      box: () => cell(at(0)),
      pen(p) {
        const b = cell(at(p))!
        return { x: b.x + b.w * 0.72, y: b.y + b.h * 0.7 }
      },
      show(p, q, ink) {
        const area = room()
        if (!area) return
        list.forEach((c, i) => {
          const b = cell(c)
          if (!b || !meets(b, area)) return
          const own = clamp((p * (1 + length) - turn[i]) / length)
          if (own <= 0) {
            if (fresh.has(c)) cover(ink.ctx, { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 }, g.style(c.r, c.c).fill ?? '#ffffff')
            return
          }
          if (own < 1 && fresh.has(c)) {
            ink.ctx.globalAlpha = 1 - settle(own)
            cover(ink.ctx, { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 }, g.style(c.r, c.c).fill ?? '#ffffff')
            ink.ctx.globalAlpha = 1
          }
          const past = clamp((p * (1 + length) - turn[i] - length) / 0.35)
          tint(ink, { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 }, 0.2 * own * (1 - past) * (1 - q), 0)
        })
        const here = p > 0 && p < 1 && cell(at(p))
        if (here) ring(ink, here, 1, 1, 0)
      },
    }
  }
  // A few cells are typed like at a keyboard: at the left, letter by letter, and with Enter the
  // value takes the look of its cell.
  function typing(list: Point[]): Act {
    const said = list.map((c) => {
      const v = g.get(c.r, c.c)
      return (v.f ?? String(v.v ?? '')).slice(0, 60)
    })
    const keys = said.map((s) => typed(s, 700)),
      sum = keys.reduce((s, k) => s + k.ms + 60, 0),
      ends: number[] = []
    keys.reduce((s, k) => (ends.push(s + k.ms + 60), ends.at(-1)!), 0)
    const at = (p: number) => {
      const i = Math.max(0, ends.findIndex((e) => p * sum <= e)),
        k = keys[i],
        begun = ends[i] - k.ms - 60
      return { i, words: said[i].slice(0, k.at((p * sum - begun) / k.ms)) }
    }
    const pen = document.createElement('canvas').getContext('2d')!
    const look = (c: Point) => {
      const s = g.style(c.r, c.c)
      pen.font = font(s)
      return s
    }
    return {
      id: 'cells',
      mood: 'type',
      part: sheet,
      ms: sum,
      gap: 1,
      even: true,
      box: () => cell(list[0]),
      pen(p) {
        const { i, words } = at(p),
          b = cell(list[i])!
        look(list[i])
        return { x: Math.min(b.x + b.w - 4, b.x + 7 + pen.measureText(words).width), y: b.y + b.h / 2, h: Math.min(b.h - 4, 20) }
      },
      show(p, q, ink) {
        const area = room(),
          now = at(p)
        if (!area) return
        list.forEach((c, i) => {
          const b = cell(c)
          if (!b || !meets(b, area)) return
          const inside = { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 }
          if (p >= 1 || i < now.i) return tint(ink, inside, 0.16 * (1 - (p >= 1 ? q : 0)) * clamp(1 - (p * sum - ends[i]) / 900), 0)
          const s = look(c)
          cover(ink.ctx, inside, s.fill ?? '#ffffff')
          if (i > now.i || p <= 0) return
          ink.ctx.save()
          ink.ctx.beginPath()
          ink.ctx.rect(inside.x, inside.y, inside.w, inside.h)
          ink.ctx.clip()
          ink.ctx.font = pen.font
          ink.ctx.fillStyle = s.color ?? '#202931'
          ink.ctx.textBaseline = 'middle'
          ink.ctx.fillText(now.words, b.x + 6, b.y + b.h / 2 + 1)
          ink.ctx.restore()
          ring(ink, b, 1, 1, 0)
        })
      },
    }
  }
  const grown = (id: string): Act => ({
    id,
    mood: 'draw',
    word: 'Drawing a chart',
    part: sheet,
    ms: 800,
    box: () => boxOf(chart(id)),
    show(p, q, ink) {
      const el = chart(id)
      if (!el) return
      el.style.clipPath = p >= 1 ? '' : `inset(0 ${(1 - p) * 100}% 0 0)`
      const b = boxOf(el)
      if (b && p > 0) ring(ink, b, 1 - q, clamp(p * 1.05), 1)
    },
  })
  const light = (id: string, range: () => Box | undefined): Act => ({
    id,
    mood: 'paint',
    part: sheet,
    ms: 700,
    box: range,
    show(p, q, ink) {
      const b = range()
      if (!b) return
      sweep(ink, b, p, true)
      ring(ink, b, Math.min(1, p * 4) * (1 - q), 1, 0)
    },
  })
  return {
    room,
    part: sheet,
    cells: (ref) => put(view.bounds(rect(ref))),
    acts({ changes }: News) {
      const list: Point[] = [],
        fresh = new Set<Point>(),
        acts: Act[] = []
      let sums = false
      for (const { id, was, is } of changes) {
        const block = (is ?? was)?.type === 'block'
        if (block && (is ?? was)!.in === sheet) {
          const a = was ? cellsOf(was as Block) : {},
            b = is ? cellsOf(is as Block) : {}
          for (const k in b)
            if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) {
              const p = cellAt(k)
              list.push(p)
              if (JSON.stringify(value(a[k])) !== JSON.stringify(value(b[k]))) {
                fresh.add(p)
                sums ||= !!unpack(b[k]).f
              }
            }
        } else if (!is || block || (is.in !== sheet && is.id !== sheet)) continue
        else if (is.type === 'chart') acts.push(grown(id))
        else if (is.type === 'table' && typeof is.range === 'string') {
          const range = is.range
          acts.push(light(id, () => put(view.bounds(rect(range)))))
        } else if (is.type === 'sheet' && was) acts.push(light(id, room))
      }
      if (!list.length) return acts
      list.sort((a, b) => a.r - b.r || a.c - b.c)
      // What is further down is there already when someone scrolls to it.
      const area = room(),
        first = cell(list[0])
      const off = first && area ? Math.max(0, first.y - area.y - area.h / 2) : 0
      const near = list.filter((c) => {
        const b = cell(c)
        return b && area && meets({ ...b, y: b.y - off }, area)
      })
      const shown = near.length ? near.slice(0, 1200) : list.slice(0, 40)
      return [shown.length <= 14 && shown.every((c) => fresh.has(c)) ? typing(shown) : cells(shown, fresh, sums), ...acts]
    },
    spot(id) {
      return id === sheet ? { part: sheet, box: room } : chart(id) ? { part: sheet, box: () => boxOf(chart(id)) } : undefined
    },
    follow(act) {
      const el = host(),
        area = room(),
        b = act.box()
      if (!el || !area || !b || (act.id !== 'cells' && !chart(act.id))) return
      const x = b.x < area.x ? b.x - area.x - 20 : b.x + Math.min(b.w, area.w) > area.x + area.w ? b.x + Math.min(b.w, area.w) - area.x - area.w + 20 : 0,
        y = b.y < area.y ? b.y - area.y - 40 : b.y + Math.min(b.h, area.h * 0.5) > area.y + area.h ? b.y - area.y - area.h / 2 : 0
      if (x || y) el.scrollBy({ left: x, top: y, behavior: 'smooth' })
    },
  }
}
const value = (v: unknown) => (v && typeof v === 'object' ? [(v as { v?: unknown }).v, (v as { f?: unknown }).f] : v)
