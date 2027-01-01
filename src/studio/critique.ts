import { contrast } from './color'
import { ancestors, paintOrder, related } from './gestures'
import type { Placement } from './model'
import { insets } from './paint'
import { looksOf, segments } from './rich-text'
import { slop, type Scene } from './slop'

// Looks for the mistakes that make a design feel unfinished. Every finding says
// what is wrong and which value repairs it, so any model can act on it.
type Known = Pick<Scene, 'called' | 'asked'>
export type Finding = { id?: string; name?: string; problem: string; fix: string }
const round = (n: number) => Math.round(n * 10) / 10
const flat = (hex?: string) => !!hex && /^#[\da-f]{6}$/i.test(hex)
const blocks = (a: Placement, b: Placement, slack = 2) =>
  a.x < b.x + b.w - slack && b.x < a.x + a.w - slack && a.y < b.y + b.h - slack && b.y < a.y + a.h - slack
const holds = (outer: Placement, x: number, y: number) =>
  outer.graphic?.type === 'Ellipse'
    ? ((x - outer.x) / outer.w - 0.5) ** 2 + ((y - outer.y) / outer.h - 0.5) ** 2 <= 0.25
    : x >= outer.x && x <= outer.x + outer.w && y >= outer.y && y <= outer.y + outer.h
// The flat colour below a point, or nothing when a picture or gradient is there.
function groundOf(i: Placement, below: Placement[], page?: string) {
  const x = i.x + i.w / 2,
    y = i.y + i.h / 2
  for (let k = below.length - 1; k >= 0; k--) {
    const v = below[k],
      g = v.graphic
    if (!holds(v, x, y) || g?.type === 'Text') continue
    // Whatever a frame cuts off is not behind the text either.
    if (ancestors(v, below).some((a) => a.graphic?.clip && !holds(a, x, y))) continue
    if (!g) return
    if (g.fills?.length || g.type === 'Shader') return
    const seen = g.type === 'Frame' && !g.opacity ? 0 : g.noFill ? 0 : (g.fillOpacity ?? 1) * g.opacity
    if (seen >= 0.98) return g.fill
    if (seen > 0.05) return
  }
  return page
}
const filler = /lorem ipsum|dolor sit|^(button|heading|title|subtitle|text|label|description|your text( here)?|placeholder|headline|card title|item \d+|feature \d+)$/i
const generic = /^(get started( now| free| for free| today)?|learn more|submit|click here|read more|try( it)? now|explore( now| more)?|discover( now| more)?|mulai sekarang|coba sekarang|selengkapnya|(pelajari|baca|lihat) (lebih lanjut|selengkapnya)|klik di sini)\W*$/i
const emoji = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f/u
// Text boxes are larger than the letters in them.
function ink(i: Placement): Placement {
  const g = i.graphic!
  const tall = g.size * (g.leading ?? 1.12)
  const w = i.h < tall * 1.6 ? Math.min(i.w, g.content.length * g.size * 0.52) : i.w
  const free = i.w - w
  const slim = Math.min(i.h * 0.3, tall * 0.22)
  return {
    ...i, w, h: i.h - slim * 2, y: i.y + slim,
    x: i.x + (g.textAlign === 'center' ? free / 2 : g.textAlign === 'right' ? free : 0),
  }
}

export function critique(all: Placement[], rootId?: string, page?: string, known: Known = {}): Finding[] {
  const shown = all.filter(
    (i) => !i.hidden && !ancestors(i, all).some((a) => a.hidden),
  )
  const ids = rootId
    ? new Set(related(shown, [rootId]).map((i) => i.id))
    : new Set(shown.map((i) => i.id))
  const items = paintOrder(shown).filter((i) => ids.has(i.id))
  const byId = new Map(items.map((i) => [i.id, i]))
  const parent = (i: Placement) => (i.parentFrame ? byId.get(i.parentFrame) : undefined)
  const kids = new Map<string, Placement[]>()
  for (const i of items) if (i.parentFrame) kids.set(i.parentFrame, [...(kids.get(i.parentFrame) || []), i])
  const boards = items.filter((i) => !parent(i) && i.graphic?.type === 'Frame')
  const texts = items.filter((i) => i.graphic?.type === 'Text' && i.graphic.content.trim())
  const found: (Finding & { rank: number })[] = []
  const say = (rank: number, i: Placement | undefined, problem: string, fix: string) =>
    found.push({ rank, ...(i ? { id: i.id, name: i.graphic?.name } : {}), problem, fix })
  const boardOf = (i: Placement) => {
    let at = i
    for (let up = parent(at); up; up = parent(at)) at = up
    return at
  }

  // Words that cannot be read.
  items.forEach((i, k) => {
    const g = i.graphic
    if (g?.type !== 'Text' || !g.content.trim() || g.fills?.length || g.noFill) return
    const on = g.background ?? groundOf(i, items.slice(0, k), page)
    if (!flat(on) || !flat(g.fill)) return
    const seen = contrast(g.fill, on!)
    const least = g.size >= 24 || (g.size >= 19 && g.weight >= 700) ? 3 : 4.5
    if (seen < least)
      say(0, i, '"' + g.content.slice(0, 40) + '" has a contrast of ' + round(seen) + ':1 on ' + on + '.', 'Use a text colour with at least ' + least + ':1, such as color/text, or color/on-accent on a button.')
    else if ((g.fillOpacity ?? 1) * g.opacity < 0.6)
      say(1, i, '"' + g.content.slice(0, 40) + '" is faded to ' + Math.round((g.fillOpacity ?? 1) * g.opacity * 100) + '%.', 'Set opacity to 1 and use color/muted.')
    // Words with a colour or size of their own.
    for (const { text, look, span } of segments(g)) {
      if (!span || !text.trim() || (span.fill === undefined && span.fillOpacity === undefined)) continue
      const colour = span.fill ?? g.fill
      if (!flat(colour)) continue
      const needs = look.size >= 24 || (look.size >= 19 && look.weight >= 700) ? 3 : 4.5
      const clear = contrast(colour, on!)
      if (clear < needs)
        say(0, i, 'The words "' + text.trim().slice(0, 40) + '" have a contrast of ' + round(clear) + ':1 on ' + on + '.', 'Give them a colour with at least ' + needs + ':1 in graphic.spans.')
      else if ((span.fillOpacity ?? 1) * g.opacity < 0.6)
        say(1, i, 'The words "' + text.trim().slice(0, 40) + '" are faded to ' + Math.round((span.fillOpacity ?? 1) * g.opacity * 100) + '%.', 'Set their fillOpacity to 1 and use color/muted.')
    }
  })
  // Things that do not fit where they are.
  const under = new Map<Placement, number>()
  for (const i of items) {
    const up = parent(i)
    if (!up || i.presentation?.absolute) continue
    const arranged = up.presentation?.flow && up.presentation.flow !== 'Freeform'
    const over = Math.max(up.x - i.x, i.x + i.w - up.x - up.w)
    const low = i.y + i.h - up.y - up.h
    // A row that runs off the edge of the screen shows there is more to see.
    const board = boardOf(i)
    const peeks = arranged && up.presentation?.flow === 'Flex' && !up.presentation.column &&
      (!!up.graphic?.clip || up.x + up.w >= board.x + board.w - 2 || i.x + i.w > board.x + board.w + 2)
    if (!arranged && i.w > 0 && (i.x >= up.x + up.w || i.x + i.w <= up.x || i.y >= up.y + up.h || i.y + i.h <= up.y)) {
      if (i.graphic?.type === 'Text' || kids.has(i.id)) say(1, i, 'It lies completely outside of ' + (up.graphic?.name ?? 'its frame') + '.', 'x and y are absolute canvas pixels. That frame starts at ' + Math.round(up.x) + ', ' + Math.round(up.y) + '. Read get_element_tree and set them again.')
    } else if (i.graphic?.type === 'Text' || arranged) {
      if (peeks && i.graphic?.type !== 'Text') continue
      if (over > 2 && over < i.w * 2)
        say(1, i, 'It sticks out of ' + (up.graphic?.name ?? 'its frame') + ' by ' + Math.round(over) + ' px sideways.', i.graphic?.type === 'Text' ? 'Set presentation.width to {"mode":"Fill"} so it wraps, or use a smaller step.' : 'Give it width {"mode":"Fill"} or let the parent wrap.')
      else if (low > 2 && up.graphic?.type === 'Frame') under.set(up, Math.max(low, under.get(up) ?? 0))
    }
  }
  // What stands at the lower edge of a screen has to end on it.
  for (const board of boards)
    for (const i of kids.get(board.id) ?? []) {
      const low = i.y + i.h - board.y - board.h
      const says = i.graphic?.type === 'Text' || (i.graphic?.type === 'Frame' && related(items, [i.id]).some((v) => v.graphic?.type === 'Text'))
      if (says && low > 2 && low < i.h && !under.has(board))
        say(1, i, 'The lower edge of ' + (board.graphic?.name ?? 'the artboard') + ' cuts off ' + Math.round(low) + ' px of it.', 'Set its y to ' + Math.floor(i.y - low) + ', or the h of the artboard to ' + Math.ceil(board.h + low) + '.')
    }
  // Parts that slip out of the card they belong to.
  for (const i of items) {
    const up = parent(i)
    if (!up || boards.includes(up) || i.graphic?.type !== 'Frame' || up.graphic?.clip || (up.presentation?.flow && up.presentation.flow !== 'Freeform')) continue
    if (up.graphic?.type !== 'Frame' || up.graphic.noFill || !up.graphic.opacity || !(kids.get(up.id) ?? []).some((v) => v.graphic?.type === 'Text')) continue
    const low = i.y + i.h - up.y - up.h,
      over = Math.max(up.x - i.x, i.x + i.w - up.x - up.w)
    const most = Math.max(low, over)
    if (most > 2 && most < (low >= over ? i.h : i.w) / 2)
      say(3, i, 'It sticks out of ' + (up.graphic.name || 'its card') + ' by ' + Math.round(most) + ' px.', 'Move it inside, or set graphic.clip of the card when it should be cut off.')
  }
  for (const [up, low] of under)
    say(1, up, 'Its content runs ' + Math.round(low) + ' px below it.', 'Set its presentation.height to {"mode":"Hug"}, or its h to ' + Math.ceil(up.h + low) + '.')
  for (const [id, list] of kids) {
    const up = byId.get(id)
    if (!up || (up.presentation?.flow && up.presentation.flow !== 'Freeform')) continue
    const words = list.filter((i) => i.graphic?.type === 'Text')
    for (const [k, a] of words.entries())
      for (const b of words.slice(k + 1))
        if (blocks(ink(a), ink(b), 4)) say(1, b, 'It overlaps the text "' + a.graphic!.content.slice(0, 30) + '".', 'Put both in one Flex frame with column=true and rowGap 12.')
    if (list.length > 2 && words.length > 1 && !up.selectAsUnit) {
      const lefts = new Set(words.map((i) => Math.round(i.x)))
      if (lefts.size === 1 && words.length === list.length)
        say(4, up, 'Its text layers are placed by hand.', 'Set presentation to {"flow":"Flex","column":true,"rowGap":12} so they stay apart when the text changes.')
    }
  }
  // Sizes for reading and touching.
  const small = new Map<string, Placement>()
  for (const i of texts) {
    const g = i.graphic!
    const phone = boardOf(i).w <= 480
    for (const { size } of looksOf(g)) if (size < 12) small.set(size + '', i)
    const lines = Math.round(i.h / (g.size * (g.leading ?? 1.12)))
    const long = g.content.length > 90
    if (long && g.size < 14 && phone) say(2, i, 'A paragraph at ' + g.size + ' px is hard to read on a phone.', 'Set size to 16.')
    if (long && lines > 1 && (g.leading ?? 1.12) < 1.35 && g.size < 28)
      say(3, i, 'The lines of this paragraph are ' + round(g.leading ?? 1.12) + ' apart, which is too tight.', 'Set leading to 1.5.')
    if (lines > 1 && g.size >= 40 && (g.leading ?? 1.12) > 1.3) say(3, i, 'A large heading with leading ' + round(g.leading!) + ' falls apart.', 'Set leading to 1.05 to 1.15.')
    if (g.content.length > 110 && i.w > g.size * 48) say(3, i, 'Lines of ' + Math.min(g.content.length, Math.round(i.w / (g.size * 0.5))) + ' letters are too long to follow.', 'Set presentation.width.max to ' + Math.round(g.size * 36) + '.')
  }
  if (small.size) {
    const i = [...small.values()][0]
    say(2, i, 'Text below 12 px is hard to read (' + [...small.keys()].join(', ') + ').', 'Use 12 or more, also for labels.')
  }
  const button = (i: Placement) => {
    const g = i.graphic
    const inside = kids.get(i.id) || []
    return (
      g?.type === 'Frame' && !g.noFill && i.h >= 18 && i.h <= 80 && i.w <= 420 &&
      inside.length > 0 && inside.length <= 3 && inside.some((v) => v.graphic?.type === 'Text' && v.graphic.content.length <= 32) &&
      /button|btn|cta|tombol/i.test(g.name)
    )
  }
  for (const i of items.filter(button)) {
    if (boardOf(i).w <= 480 && i.h < 44) say(2, i, 'This button is ' + Math.round(i.h) + ' px high, too small for a finger.', 'Set h to 48.')
    const label = (kids.get(i.id) || []).find((v) => v.graphic?.type === 'Text')!
    const left = label.x - i.x,
      right = i.x + i.w - label.x - label.w
    if ((kids.get(i.id) || []).length === 1 && (Math.abs(left - right) > 3 || Math.abs(label.y - i.y - (i.y + i.h - label.y - label.h)) > 3))
      say(2, i, 'The label is not in the middle of the button.', 'Set presentation to {"flow":"Flex","align":4,"px":20} and give the label width and height {"mode":"Hug"}.')
  }
  // Words that were never written.
  for (const i of texts) {
    const words = i.graphic!.content.trim()
    if (filler.test(words)) say(1, i, '"' + words.slice(0, 40) + '" is filler text.', 'Write what this product would really say here.')
    else if (generic.test(words)) say(4, i, '"' + words + '" could be on any page.', 'Name the action, such as "Choose a plan".')
    else if (emoji.test(words) && words.length < 60) say(3, i, 'An emoji stands in for an icon.', 'Remove it, or place an icon from the library with place_icons.')
  }
  for (const board of boards) {
    const inside = items.filter((i) => boardOf(i) === board && i !== board)
    if (inside.length < 6) continue
    slop({ board, inside, kids, parent, button, say, ...known })
    const mine = inside.filter((i) => i.graphic?.type === 'Text' && i.graphic.content.trim())
    const count = <T,>(list: T[]) => {
      const n = new Map<T, number>()
      for (const v of list) n.set(v, (n.get(v) || 0) + 1)
      return [...n].sort((a, b) => b[1] - a[1])
    }
    const sizes = count(mine.map((i) => i.graphic!.size))
    if (sizes.length > 9)
      say(3, board, sizes.length + ' different text sizes: ' + sizes.map(([v]) => v).sort((a, b) => b - a).join(', ') + '.', 'Keep the six steps of the plan and move the others to the nearest one.')
    const families = count(mine.flatMap((i) => [...new Set(looksOf(i.graphic!).map((v) => v.family || 'Inter'))]))
    if (families.length > 3) say(3, board, families.length + ' font families.', 'Keep one for headings and one for text.')
    const largest = Math.max(...mine.flatMap((i) => looksOf(i.graphic!).map((v) => v.size)), 0)
    // Judged by how much is read in a size, not by how many layers use it.
    const read = new Map<number, number>()
    for (const { graphic: g } of mine) read.set(g!.size, (read.get(g!.size) || 0) + g!.content.length / g!.size)
    const usual = [...read].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 16
    if (mine.length > 5 && largest < usual * 1.8 && board.h > 500)
      say(2, board, 'Nothing leads. The largest text is ' + largest + ' px next to ' + usual + ' px.', 'Give the one most important line the display or title step.')
    const gaps = count(
      [...inside, board].flatMap((i) => {
        const p = i.presentation
        if (!p?.flow || p.flow === 'Freeform' || (kids.get(i.id)?.length ?? 0) < 2) return []
        const { t, r, b, l } = insets(p)
        return [p.column ? (p.rowGap ?? 8) : (p.gap ?? 8), t, r, b, l].filter((v) => v > 0)
      }),
    )
    const odd = gaps.filter(([v]) => v % 4 && v !== 2 && v !== 6 && v !== 10)
    if (odd.length > 2 && odd.length > gaps.length / 4)
      say(3, board, 'The spacing has no rhythm: ' + odd.map(([v]) => v).sort((a, b) => a - b).join(', ') + '.', 'Use 4, 8, 12, 16, 24, 32 and the section distance of the plan.')
    const hollow = inside.filter((i) => {
      const g = i.graphic
      return g?.type === 'Frame' && !kids.get(i.id)?.length && !g.fills?.length && i.w * i.h > 24000
    })
    for (const i of hollow.slice(0, 3)) say(1, i, 'This frame is empty.', 'Fill it with its content, or delete it.')
    const gray = inside.filter((i) => {
      const g = i.graphic
      if (g?.type !== 'Rectangle' || g.noFill || g.fills?.length || i.w * i.h < 40000) return false
      const [r, gr, b] = [1, 3, 5].map((k) => parseInt(g.fill.slice(k, k + 2), 16))
      return Math.max(r, gr, b) - Math.min(r, gr, b) < 14 && r > 150 && r < 245 && !inside.some((v) => v !== i && v.parentFrame === i.parentFrame && blocks(v, i))
    })
    for (const i of gray.slice(0, 3)) say(1, i, 'A grey box stands in for a picture.', 'Draw the subject from shapes and gradients in the colours of the plan, or place an image.')
    const visual = inside.some((i) => !i.graphic || i.graphic.fills?.length || i.graphic.type === 'Shader' || i.graphic.type === 'Ellipse' || (i.graphic.type === 'Rectangle' && i.w > 80 && i.h > 80))
    if (!visual && board.w >= 1000 && board.h > 1200)
      say(2, board, 'The whole page is text and boxes.', 'Give the first section one large picture, product view or drawing, at least 40% of its width.')
    // Buttons that all shout.
    const loud = inside.filter(button)
    const accents = count(loud.map((i) => i.graphic!.fill))
    const first = board.y + Math.min(board.h, 900)
    const top = loud.filter((i) => i.y < first && i.graphic!.fill === accents[0]?.[0] && i.y > board.y + 100)
    if (top.length > 2) say(3, board, top.length + ' equal buttons compete in the first view.', 'Keep one filled button and draw the others with a line only.')
  }
  // Neighbours that should match.
  for (const [id, list] of kids) {
    const cards = list.filter((i) => i.graphic?.type === 'Frame' && !i.graphic.noFill && i.w > 120 && i.h > 90)
    if (cards.length < 3 || byId.get(id)?.presentation?.column) continue
    if (cards.length !== list.length) continue
    const [a] = cards
    if (cards.every((i) => Math.abs(i.w - a.w) < 3) && new Set(cards.map((i) => i.graphic!.radius)).size > 1) say(3, byId.get(id), 'Cards in one row have different corners.', 'Give all of them radius/card.')
    if (new Set(cards.map((i) => Math.round(i.h))).size > 1 && Math.max(...cards.map((i) => i.h)) - Math.min(...cards.map((i) => i.h)) < 160)
      say(3, byId.get(id), 'Cards in one row have different heights.', 'Set presentation.height of every card to {"mode":"Fill"}.')
  }
  // Texts beside each other start at one height.
  for (const [id, list] of kids) {
    const row = byId.get(id)
    if (row?.presentation?.flow !== 'Flex' || row.presentation.column || row.presentation.wrap || list.length < 3) continue
    const starts = list.map((i) => (kids.get(i.id) || []).find((v) => v.graphic?.type === 'Text')?.y)
    if (starts.some((y) => y === undefined) || list.some((i) => !i.presentation?.column || (i.graphic?.fill && !i.graphic.noFill && i.graphic.opacity))) continue
    const off = Math.max(...(starts as number[])) - Math.min(...(starts as number[]))
    if (off > 3 && off < 80) say(2, row, 'Its columns start at different heights, up to ' + Math.round(off) + ' px apart.', 'Set presentation.align of the row to 0, so all of them start at the top.')
  }
  // Rows below each other share their columns, as in a table.
  for (const [id, list] of kids) {
    const up = byId.get(id)
    if (!up?.presentation?.column) continue
    const rows = list
      .filter((i) => i.presentation?.flow === 'Flex' && !i.presentation.column)
      .map((i) => (kids.get(i.id) || []).slice().sort((a, b) => a.x - b.x))
      .filter((cells) => cells.length > 2)
    if (rows.length < 3) continue
    const count = Math.min(...rows.map((r) => r.length))
    if (rows.some((r) => r.length > count + 1)) continue
    const spread = (n: number[]) => Math.max(...n) - Math.min(...n)
    for (let k = 0; k < count; k++) {
      const cells = rows.map((r) => r[k])
      // A column lines up on its left, its right or its middle.
      const off = Math.min(spread(cells.map((i) => i.x)), spread(cells.map((i) => i.x + i.w)), spread(cells.map((i) => i.x + i.w / 2)))
      if (off <= 1.5 || off > 60) continue
      say(2, up, 'Column ' + (k + 1) + ' of its rows does not line up, it is up to ' + Math.round(off) + ' px off.', 'Give every row, the head included, align 3 and the same px and gap, and each column the same {"mode":"Fixed"} width in all rows.')
      break
    }
  }
  for (const i of items) {
    const up = parent(i)
    const [g, o] = [i.graphic, up?.graphic]
    if (!g || !o || g.type === 'Text' || !up || g.noFill || !o.radius || o.noFill) continue
    const pad = Math.min(i.x - up.x, i.y - up.y)
    if (pad >= 4 && pad < o.radius && g.radius >= o.radius && g.radius < Math.min(i.w, i.h) / 2 && i.w > 60)
      say(5, i, 'Its corner (' + g.radius + ') is as round as the card around it.', 'Set radius to ' + Math.max(0, Math.round(o.radius - pad)) + '.')
  }
  return found
    .sort((a, b) => a.rank - b.rank)
    .map(({ rank: _, ...v }) => v)
}
// The most important ones first, and never so many that nothing gets done.
export function review(all: Placement[], rootId?: string, page?: string, known: Known = {}, most = 12) {
  const found = critique(all, rootId, page, known)
  const seen = new Map<string, number>()
  const kept = found.filter((f) => {
    const n = seen.get(f.fix) || 0
    seen.set(f.fix, n + 1)
    return n < 3
  })
  return { count: found.length, repair: kept.slice(0, most) }
}
