import { contrast, toLCH } from './color'
import type { Placement } from './model'
import type { Wish } from './taste'

// Finds the habits that make a design look generated: the choices a model makes
// when nobody decided. One of them can be right, so each is counted first, and
// what the brief asks for wins. Builds on antislop by Miqdad Badjuber (MIT),
// see NOTICE.
type Say = (rank: number, i: Placement | undefined, problem: string, fix: string) => void
export type Scene = {
  board: Placement
  // Everything on the artboard, in paint order.
  inside: Placement[]
  kids: Map<string, Placement[]>
  parent: (i: Placement) => Placement | undefined
  button: (i: Placement) => boolean
  // The name of an icon or picture, when it is known.
  called?: (asset: string) => string | undefined
  // What the briefs of the file asked for. That is a theme, not a habit.
  asked?: Wish[]
  say: Say
}
export const buzz =
  /\b(ai[- ]powered|seamless(ly)?|effortless(ly)?|revolutionary|revolutioni[sz]e\w*|cutting[- ]edge|next[- ]gen(eration)?|next[- ]level|game[- ]chang\w+|unlock (the|your)|unleash|supercharge\w*|elevate your|empower\w*|world[- ]class|industry[- ]leading|state[- ]of[- ]the[- ]art|best[- ]in[- ]class|everything you need|all in one place|revolusioner|solusi terbaik|solusi terdepan|tanpa batas|ke level berikutnya|level selanjutnya|terbaik di kelasnya|bertenaga ai|didukung ai|mulus dan mudah)\b/i
const claim =
  /\b((trusted|loved) by\b[^.]{0,36}|used by( over| more than)? \d[^.]{0,24}|dipercaya( oleh)? (ribuan|ratusan|jutaan|lebih dari|\d)|join (over |more than )?\d|soc ?2|iso ?27001|99[.,]9+ ?%|(\d[\d.,]*\s?(k|m|rb|jt|ribu|juta)?\s?\+)\s*(happy |active |satisfied )?(users|customers|clients|teams|companies|downloads|countries|pelanggan|pengguna|klien|tim|perusahaan|unduhan|negara))/i
const somebody = /\b((john|jane) (doe|smith)|sarah (chen|johnson)|alex (chen|johnson|morgan)|emily (chen|carter)|michael (chen|brown)|acme( inc| corp)?|johndoe)\b/i
const popular = /^(most popular|best value|recommended|paling (populer|laris|laku)|terpopuler|rekomendasi)\W*$/i
const template = /^(features|our features|key features|our services|why choose us|how it works|testimonials|what our (customers|clients) say|frequently asked questions|fitur|fitur (kami|unggulan)|layanan kami|(kenapa|mengapa) (memilih|pilih) kami|cara kerja(nya)?|testimoni|apa kata (mereka|pelanggan)( kami)?|pertanyaan umum)\W*$/i
const stock = /^(sparkles?|wand|magic|robot|bot|rocket|zap|bolt|lightning|gem|diamond|brain)\b|\b(sparkles?|magic-?wand|robot|rocket)\b/i
const footer = /^(products?|company|resources|legal|support|solutions|produk|perusahaan|sumber daya|bantuan)$/i
const period = /\b(vs|from|than|since|last|over|per|a|day|week|month|year|quarter|today|yesterday|dari|dibanding\w*|sejak|minggu|bulan|tahun|hari|kemarin|lalu|triwulan)\b/i
const arrow = /[→↗➜➔»›]\s*$/

// What the hue of a colour is called, as far as this file needs to know.
const vivid = (hex: string | undefined, least = 0.08, dark = 0.25) => {
  if (!hex || !/^#[\da-f]{6}$/i.test(hex)) return
  const v = toLCH(hex)
  return v.c >= least && v.l > dark ? v.h : undefined
}
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))
const purple = (h: number) => h >= 285 && h <= 330
const near = (h: number) => h >= 190 && h <= 360

export function slop({ board, inside, kids, parent, button, called, asked = [], say }: Scene) {
  const chosen = (w: Wish) => asked.includes(w)
  const words = (i: Placement) => i.graphic?.content.trim() ?? ''
  const texts = inside.filter((i) => i.graphic?.type === 'Text' && words(i))
  const under = (i: Placement, out: Placement[] = []): Placement[] => {
    for (const v of kids.get(i.id) || []) under(v, (out.push(v), out))
    return out
  }
  // Drawings have their own colours and shapes, only the interface is judged.
  const drawn = new Set<Placement>()
  for (const i of inside)
    if (i.selectAsUnit && !button(i)) {
      const all = under(i)
      if (all.length > 3 && !all.some((v) => v.graphic?.type === 'Text')) for (const v of [i, ...all]) drawn.add(v)
    }
  const ui = inside.filter((i) => !drawn.has(i))
  const boxes = ui.filter((i) => /Frame|Rectangle/.test(i.graphic?.type ?? '') && i.w > 24 && i.h > 20 && i.graphic!.opacity > 0.05 && (!i.graphic!.noFill || i.graphic!.fills?.length || i.graphic!.effects?.Border))
  const icon = (i: Placement) =>
    i.w <= 72 && i.h <= 72 && i.w >= 12 && Math.abs(i.w - i.h) < 8 && (!i.graphic || (i.graphic.type !== 'Text' && !under(i).some((v) => v.graphic?.type === 'Text' && words(v).length > 2)))
  const round = (i: Placement) => i.graphic!.radius >= Math.min(i.w, i.h) / 2 - 1

  // Colour.
  const blends = ui.filter((i) => {
    if (i.w * i.h < 9000 && i.graphic?.type !== 'Text') return false
    return i.graphic?.fills?.some((f) => {
      const hues = (f.stops ?? []).filter((s) => (s.opacity ?? 1) > 0.15).map((s) => vivid(s.color, chosen('glass') ? 0.125 : 0.08)).filter((h) => h !== undefined)
      return hues.some((a) => hues.some((b) => apart(a, b) > (purple(a) || purple(b) ? 18 : 40) && near(a) && near(b) && (purple(a) || purple(b) || (a >= 235 && b < 230))) || hues.some((b) => apart(a, b) > 110))
    })
  })
  if (blends.length && !chosen('gradient'))
    say(2, blends[0], 'A ' + (blends.length > 1 ? 'blue, purple or rainbow gradient, ' + blends.length + ' times,' : 'blue, purple or rainbow gradient') + ' is the first thing every generator reaches for.', 'Use one flat colour of the plan: color/accent on the main button, color/ground or color/surface behind text.')
  const orb = ui.filter((i) => {
    if (i.graphic?.type !== 'Ellipse' || i.w < 160) return false
    const fade = i.graphic.fills?.some((f) => f.type === 'Radial' && f.stops?.some((s) => (s.opacity ?? 1) < 0.1))
    return fade || (i.graphic.effects?.Filters?.amount ?? 0) >= 20
  })
  if (orb.length && !chosen('glass') && !chosen('gradient') && !chosen('glow')) say(2, orb[0], 'A blurred ball of colour sits behind the content and shows nothing.', 'Delete it. Give the place to a picture of the product, or leave the ground flat.')
  const hues: number[] = []
  for (const i of [...boxes, ...texts]) {
    if (i.graphic!.noFill || drawn.has(i)) continue
    const h = vivid(i.graphic!.fill, 0.07, 0.35)
    if (h !== undefined && !hues.some((v) => apart(v, h) < 28)) hues.push(h)
  }
  if (hues.length > 4) say(3, board, hues.length + ' different hues compete on this screen.', 'Keep neutrals, color/accent and color/second. Recolour the others.')
  const accents = new Map<string, Placement[]>()
  for (const i of [...boxes, ...texts])
    if (!i.graphic!.noFill && vivid(i.graphic!.fill) !== undefined && i.w * i.h < board.w * 200) accents.set(i.graphic!.fill, [...(accents.get(i.graphic!.fill) || []), i])
  const [most] = [...accents.values()].sort((a, b) => b.length - a.length)
  if (most) {
    const said = most.filter((i) => i.graphic!.type === 'Text')
    if (said.length > 9 && said.length > texts.length * 0.3)
      say(3, board, 'The accent colour is on ' + said.length + ' of ' + texts.length + ' texts, so it stands for nothing.', 'Keep it for the main button and the current item. Set the other texts to color/text or color/muted.')
  }

  // Loose circles and blocks where a picture should be.
  const vague = inside.filter((i) => {
    const list = under(i)
    return (
      i.graphic?.type === 'Frame' && i !== board && i.w * i.h > 60000 && i.w < board.w && list.length > 1 && list.length < 6 &&
      list.every((v) => /Ellipse|Rectangle/.test(v.graphic?.type ?? '') && !v.graphic!.fills?.some((f) => f.type !== 'Solid') && v.w * v.h > 1500) &&
      list.some((v) => v.graphic!.type === 'Ellipse' || v.graphic!.rotation)
    )
  })
  for (const i of vague) say(3, i, 'This picture is made of a few loose shapes that show nothing.', 'Draw something people recognise from this product, its object or its place, from eight or more shapes, or place an image.')

  // Surface.
  const glass = ui.filter((i) => (i.graphic?.backdropBlur ?? 0) > 0)
  if (glass.length > 2 && !chosen('glass'))
    say(3, glass[2], glass.length + ' layers are frosted glass, and the brief did not ask for it.', 'If glass is the theme, call start_design with that in the brief. Otherwise keep it on one bar that floats over a picture and give the others a solid color/surface.')
  // Also a glass theme only works with something behind it.
  const overlaps = (a: Placement, b: Placement) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const rich = (v: Placement) => !v.graphic || !!v.graphic.fills?.length || /Shader|Ellipse/.test(v.graphic.type)
  const bare = glass.filter((i) => !rich(board) && !inside.slice(0, inside.indexOf(i)).some((v) => rich(v) && overlaps(v, i)))
  if (bare.length) say(3, bare[0], (bare.length > 1 ? bare.length + ' glass layers lie' : 'This glass lies') + ' on a flat colour, so the blur cannot be seen.', 'Put a picture or a soft gradient behind it, or set backdropBlur to 0.')
  // Text on glass has to be readable over every colour that shines through.
  const mix = (top: string, low: string, much: number) =>
    '#' + [1, 3, 5].map((k) => Math.round(parseInt(top.slice(k, k + 2), 16) * much + parseInt(low.slice(k, k + 2), 16) * (1 - much)).toString(16).padStart(2, '0')).join('')
  for (const i of glass) {
    const behind = [board, ...inside.slice(0, inside.indexOf(i))].filter((v) => v.graphic?.fills?.length && overlaps(v, i)).at(-1)
    const seen = behind?.graphic?.fills?.[0].stops?.filter((s) => (s.opacity ?? 1) > 0.9).map((s) => mix(i.graphic!.fill, s.color, i.graphic!.noFill ? 0 : (i.graphic!.fillOpacity ?? 1)))
    if (!seen?.length) continue
    const pale = (kids.get(i.id) || []).flatMap((v) => (v.graphic?.type === 'Text' ? [v] : (v.graphic?.noFill ? under(v) : []).filter((t) => t.graphic?.type === 'Text' && parent(t)?.graphic?.noFill)))
      .find((v) => !v.graphic!.noFill && !v.graphic!.fills?.length && Math.min(...seen.map((c) => contrast(v.graphic!.fill, c))) < (v.graphic!.size >= 24 ? 3 : 4.5))
    if (pale) say(1, pale, '"' + words(pale).slice(0, 40) + '" is hard to read where the backdrop shines through the glass.', 'Set it to color/text, and the fillOpacity of ' + (i.graphic!.name || 'the glass') + ' to 0.75.')
  }
  const thin = glass.find((i) => {
    const g = i.graphic!
    return (g.noFill ? 0 : (g.fillOpacity ?? 1)) < 0.35 && under(i).some((v) => words(v).length > 24)
  })
  if (thin) say(3, thin, 'This glass is too clear to read text on.', 'Set fillOpacity to 0.6.')
  const shades = (i: Placement) => [...(i.graphic!.shadows || []), ...(i.graphic!.effects?.Shadow ? [i.graphic!.effects.Shadow] : [])].filter((s) => !s.inset && (s.opacity ?? 1) > 0.02)
  const glow = boxes.filter((i) => shades(i).some((s) => s.amount >= 12 && Math.abs(s.y ?? 0) <= s.amount / 3 && vivid(s.color) !== undefined))
  if (glow.length > 1 && !chosen('glow')) say(3, glow[1], glow.length + ' layers glow in colour.', 'Remove these shadows. Show importance with size, weight or color/accent.')
  const lifted = boxes.filter((i) => !glow.includes(i) && shades(i).some((s) => s.amount >= 16))
  const cards = boxes.filter((i) => i.w > 100 && i.h > 60 && i.w < board.w * 0.95)
  if (!chosen('shadow') && lifted.length > 4 && lifted.length > cards.length * 0.5)
    say(3, lifted[0], lifted.length + ' surfaces float on a large shadow, so nothing stands out.', 'Keep the shadow on the one thing that lies above the page. Part the others with color/line, color/surface or space.')
  const pills = cards.filter((i) => i.h >= 72 && round(i) && i.w > i.h * 1.4 && under(i).length > 1)
  if (pills.length > 1 && !chosen('pill')) say(3, pills[0], pills.length + ' panels are shaped like pills.', 'Set their radius to radius/card.')
  const stripe = ui.filter((i) => {
    const up = parent(i)
    const list = up ? kids.get(up.id) || [] : []
    return (
      !!up && up !== board && /Frame|Rectangle/.test(i.graphic?.type ?? '') && i.w <= 8 && i.h >= 32 && i.h > i.w * 6 &&
      i.x - up.x < 3 && i.h > up.h * 0.6 && up.w > 120 && list.length > 1 && vivid(i.graphic!.fill, 0.05) !== undefined
    )
  })
  if (stripe.length > 1) say(3, stripe[0], stripe.length + ' boxes have a coloured stripe on their left edge.', 'Delete the stripes. Keep one only where it marks a state, such as the current or the overdue item.')

  // Ornaments.
  const heads = texts.filter((i) => i.graphic!.size >= 26 && words(i).length > 5)
  const lead = heads.reduce<Placement | undefined>((a, i) => (!a || i.graphic!.size > a.graphic!.size ? i : a), undefined)
  const above = (i: Placement, head: Placement, room: number) =>
    i.y + i.h <= head.y + 6 && head.y - i.y - i.h < room && i.x < head.x + head.w && head.x < i.x + i.w
  if (lead) {
    const badge = ui.find((i) => {
      if (i.graphic?.type !== 'Frame' || i.h > 48 || i.h < 18 || i.w > 460 || !round(i) || button(i) || (i.graphic.noFill && !i.graphic.effects?.Border)) return false
      return under(i).some((v) => words(v)) && above(i, lead, 72)
    })
    if (badge && !chosen('pill')) say(2, badge, 'A small pill sits above the headline.', 'Delete it. If it says something the headline does not, put that in the sentence below the headline.')
    if (!chosen('terminal') && /mono|code/i.test(lead.graphic!.family ?? '')) say(3, lead, 'The headline is set in a monospaced font to look technical.', 'Use a proportional font for headings, also in the variable font/display. Keep monospace for code.')
  }
  // The label of a card in a row is data, so each group of cards counts once.
  const groups = new Set<string | undefined>()
  const small = heads.flatMap((head) => {
    const top = texts.find((i) => i.graphic!.size <= 18 && i.graphic!.size < head.graphic!.size * 0.6 && words(i).length <= 42 && Math.abs(i.x - head.x) < 4 && above(i, head, 36) && !/^[\d.,:/ -]+$/.test(words(i)))
    const group = top && parent(parent(top) ?? board)?.id
    if (!top || (group && group !== board.id && groups.has(group))) return []
    groups.add(group)
    return [top]
  })
  if (small.length > 2) say(3, small[0], small.length + ' headings have a small label above them, the same way every time.', 'Delete the labels. What they add belongs in the heading or the sentence below it.')
  const wide = texts.filter((i) => {
    const said = words(i)
    return said.length > 3 && said === said.toUpperCase() && /\p{L}{3}/u.test(said) && (i.graphic!.tracking ?? 0) >= i.graphic!.size * 0.06
  })
  if (wide.length > 2) say(4, wide[0], wide.length + ' labels are set in widely spaced capitals.', 'Write them like a sentence and set tracking to 0.')
  const dot = ui.filter((i) => {
    if (i.graphic?.type !== 'Ellipse' || i.w > 14 || i.w < 4 || vivid(i.graphic.fill) === undefined) return false
    return (kids.get(i.parentFrame ?? '') || []).some((v) => v.graphic?.type === 'Text' && v.graphic.size >= 22 && Math.abs(v.y + v.h / 2 - i.y - i.h / 2) < v.h / 2)
  })
  if (dot.length) say(4, dot[0], 'A coloured dot beside a heading looks like a status and marks none.', 'Delete it.')
  const lights = ui.filter((i) => i.graphic?.type === 'Ellipse' && i.w >= 6 && i.w <= 18 && vivid(i.graphic.fill) !== undefined)
  const window = lights.find((a) => {
    const row = lights.filter((b) => b.parentFrame === a.parentFrame && Math.abs(b.y - a.y) < 3 && Math.abs(b.x - a.x) < 80)
    const seen = row.map((b) => vivid(b.graphic!.fill)!)
    return row.length === 3 && [30, 85, 148].every((h) => seen.some((v) => apart(v, h) < 28))
  })
  if (window && !chosen('terminal')) say(3, window, 'Three window dots dress a box up as a terminal or browser.', 'Delete them and show the real screen of the product.')
  const pointing = ui.filter((i) => button(i) || (i.graphic?.type === 'Text' && arrow.test(words(i)) && parent(i) && !button(parent(i)!)))
  const arrows = pointing.filter((i) => arrow.test(words(i)) || (kids.get(i.id) || []).some((v) => arrow.test(words(v)) || (!v.graphic && /^arrow[- ]?(up[- ]?)?right|^chevron[- ]?right/i.test(called?.(v.asset) ?? ''))))
  if (arrows.length > 2 && arrows.length > pointing.length / 2) say(4, arrows[0], arrows.length + ' buttons and links end in an arrow.', 'Remove the arrows. Keep one where the step really leads somewhere else.')
  const glyphs = ui.filter((i) => !i.graphic && stock.test(called?.(i.asset) ?? ''))
  if (glyphs.length) say(4, glyphs[0], 'The icon "' + called!(glyphs[0].asset) + '" stands for anything and so for nothing.', 'Choose an icon of the thing itself with get_icons, or delete it. The words are enough.')
  const lines = (tall: boolean) => ui.filter((i) => /Frame|Rectangle/.test(i.graphic?.type ?? '') && (tall ? i.w <= 2 && i.h > 300 : i.h <= 2 && i.w > 600))
  const mesh = [...kids].find(([, list]) => [true, false].every((tall) => lines(tall).filter((i) => list.includes(i)).length > 4))
  const specks = [...kids].find(([, list]) => list.filter((i) => i.graphic?.type === 'Ellipse' && i.w <= 6).length > 24)
  if ((mesh || specks) && !chosen('grid')) say(4, inside.find((i) => i.id === (mesh ?? specks)![0]) ?? board, 'A ' + (mesh ? 'grid of lines' : 'field of dots') + ' fills the background and means nothing.', 'Delete it and leave the ground flat.')

  // Composition.
  const shape = (i: Placement) => (kids.get(i.id) || []).filter((v) => v.w > 8).map((v) => (icon(v) ? 'i' : v.graphic?.type === 'Text' ? 't' : 'x')).join('')
  const alike = [...kids].filter(([id, list]) => {
    const row = inside.find((i) => i.id === id)
    if (list.length < 3 || row?.presentation?.column || !list.every((i) => cards.includes(i))) return false
    const [a] = list
    return list.every((i) => Math.abs(i.w - a.w) < 4 && shape(i) === shape(a) && under(i).length < 7) && /^i?t{2,}/.test(shape(a))
  })
  const withIcon = alike.find(([, list]) => shape(list[0]).startsWith('i'))
  if (!chosen('cards') && (withIcon || alike.length > 1)) {
    const [id, list] = withIcon ?? alike[1]
    say(3, inside.find((i) => i.id === id), withIcon ? list.length + ' equal cards each hold an icon, a title and a sentence.' : alike.length + ' rows are made of equal cards.', 'Give the most important one a wide place with a picture, and set the others as a plain list with lines between them.')
  }
  const middle = board.x + board.w / 2
  const centred = heads.filter((i) => i.graphic!.textAlign === 'center' && Math.abs(i.x + i.w / 2 - middle) < 12)
  if (board.w > 700 && centred.length > 3 && centred.length > heads.length * 0.6)
    say(3, board, 'All ' + centred.length + ' section headings are centred, so every section looks the same.', 'Align most of them left and let sections differ: text beside a picture, a list, one full width part.')
  const columns = texts.filter((i) => footer.test(words(i)) && i.y > board.y + board.h * 0.7)
  if (columns.length > 2) say(4, columns[0], 'The footer has the usual columns ' + columns.map(words).join(', ') + '.', 'List only the links this product has, in one row or two groups named after what they hold.')

  // Words.
  const once = (rank: number, test: RegExp, problem: (said: string, all: number) => string, fix: string, among = texts) => {
    const hits = among.filter((i) => test.test(words(i)))
    if (hits.length) say(rank, hits[0], problem(test.exec(words(hits[0]))![0].trim(), hits.length), fix)
  }
  once(2, claim, (v) => '"' + v + '" claims something nobody can check.', 'Keep it only when the brief gives this fact. Otherwise say something the product does.')
  once(2, somebody, (v) => '"' + v + '" is a made up name every template uses.', 'Leave the person out, or write a clear placeholder such as [Customer name].')
  once(3, buzz, (v, n) => '"' + v + '"' + (n > 1 ? ' and ' + (n - 1) + ' more like it' : '') + ' says nothing about this product.', 'Say what it does in plain words, with a thing, a time or a place.')
  once(4, template, (v) => '"' + v + '" is a heading of every template.', 'Name what this section shows, such as "Three roasts, picked this week".', texts.filter((i) => i.graphic!.size >= 20))
  once(4, popular, (v) => '"' + v + '" marks a choice by habit.', 'Delete the badge, or write why this one is right for whom.')
  const dashes = texts.filter((i) => /\p{L}\s?—\s?\p{L}/u.test(words(i)))
  if (dashes.length > 1) say(5, dashes[0], dashes.length + ' texts use a long dash.', 'Use a full stop or a comma.')
  const change = texts.filter((i) => /^[+\-−↑↓▲▼]\s?\d+([.,]\d+)?\s?%/.test(words(i)))
  const loose = change.filter((i) => !(kids.get(i.parentFrame ?? '') || []).some((v) => period.test(words(v))))
  if (loose.length > 1) say(4, loose[0], loose.length + ' changes in percent do not say compared with what.', 'Add the period, such as "+4% from last week", or leave them out.')
}
