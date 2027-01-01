import type { DrawTools, Kind, Look } from '../../work/kind'
import { childrenOf, newId, slot, type Items, type Problem } from '../../work/model'
import { schema } from './schema'
import { config, place, color, rect, type Box, type Page, type Layer } from './layout'
import { flow, render, tableCells } from './draw'
import { guide } from './guide'
import { contents } from './contents'
import { cellText } from './table'
import { adopt, host } from './host'
import { piece } from './piece'
import { readable, wear } from '../../work/brand'

export { contents } from './contents'
export function words(i: Layer) {
  const columns = i.cells ? Math.max(...i.cells.map((row) => row.length)) : 0
  const table = i.cells?.flatMap((_, r) => Array.from({ length: columns }, (_, c) => cellText(i, r, c))).join(' ')
  return [i.name, i.runs?.map((r) => r.text).join(''), i.alt, table, i.data?.flat().join(' '), i.notes, i.footer]
    .filter(Boolean)
    .join(' ')
}
// The synchronous check has no font service. Use approximate glyph widths, then
// the very same line breaking as the drawing.
const estimate: DrawTools = {
  measure: (s, f) =>
    [...s].reduce(
      (n, c) => n + (/[ilI.,' !|:]/.test(c) ? 0.27 : /[MW@]/.test(c) ? 0.86 : /[A-Z]/.test(c) ? 0.66 : c.charCodeAt(0) > 0x2fff ? 1 : 0.52),
      0,
    ) *
    f.size *
    (f.weight >= 700 ? 1.04 : 1),
  font: (f) => f,
  picture: () => undefined,
}
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
function contrast(fg: string, bg: string, opacity = 1) {
  const alpha = (fg.length === 9 ? parseInt(fg.slice(7), 16) / 255 : 1) * opacity
  const base = rgb(bg)
  const lum = (a: number[]) =>
    a.reduce((v, n, i) => v + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4), 0.05)
  const r = lum(rgb(fg).map((v, i) => v * alpha + base[i] * (1 - alpha))) / lum(base)
  return Math.max(r, 1 / r)
}
function check(items: Items, changed?: Set<string>, ready = false) {
  const { d, pages, boxes } = contents(items),
    problems: Problem[] = []
  const warn = (id: string, text: string, repair?: Problem['repair']) => problems.push({ id, level: 'warning', text, repair })
  if (!items.has(d.id)) warn(d.id, 'Add deck settings.', [{ id: d.id, data: { type: 'deck', at: 'Zz' } }])
  if (!pages.length) warn(d.id, 'Add a slide.')
  const affected = new Set<string>()
  for (const id of changed ?? []) {
    let item = items.get(id)
    while (item?.in && !affected.has(item.id)) {
      affected.add(item.id)
      item = items.get(item.in)
    }
    if (item) affected.add(item.id)
  }
  pages.forEach((s, index) => {
    if (!ready && index >= 3 && pages.slice(index - 3, index).every((p) => (p.layout ?? 'blank') === (s.layout ?? 'blank')))
      warn(s.id, 'The same layout appears four times in a row.')
    if (changed && affected.size && !affected.has(s.id) && !affected.has(d.id)) return
    let count = 0
    // The colour behind something, when it is one colour.
    function behind(list: Box[], b: Box, ground?: string) {
      const x = b.x + b.w / 2,
        y = b.y + b.h / 2
      const under = list.slice(0, list.indexOf(b)).reverse().find((a) => a.type !== 'text' && a.shape !== 'line' && a.shape !== 'arrow' && x > a.x && x < a.x + a.w && y > a.y && y < a.y + a.h)
      if (!under) return ground
      const fill = color(d, under.fill ?? 'accent')
      return under.type === 'shape' && under.shape !== 'path' && fill.length === 7 && (under.opacity ?? 1) === 1 ? fill : undefined
    }
    function visit(list: Box[], w: number, h: number, ground?: string) {
      const previous: Box[] = []
      for (const b of list) {
        const { id, x, y } = b,
          angle = ((b.rotate ?? 0) * Math.PI) / 180
        const dx = (Math.abs(b.w * Math.cos(angle)) + Math.abs(b.h * Math.sin(angle)) - b.w) / 2,
          dy = (Math.abs(b.h * Math.cos(angle)) + Math.abs(b.w * Math.sin(angle)) - b.h) / 2
        // A shape or a picture may run off the page on purpose. Words may not.
        if ((!ready || b.runs?.length || b.cells) && (x - dx < -0.1 || y - dy < -0.1 || x + b.w + dx > w + 0.1 || y + b.h + dy > h + 0.1))
          warn(id, 'This object extends outside the page or its group.')
        if (b.type === 'image' && !b.alt?.trim()) warn(id, 'Add alt text to the picture.')
        if (!ready && b.runs?.some((r) => r.link?.startsWith('#') && !items.has(r.link.slice(1)))) warn(id, 'A link points to a missing item.')
        if (b.type === 'shape' && b.shape === 'path' && !b.path) warn(id, 'The custom shape needs path data.')
        if (b.type === 'group') visit(b.children, b.baseW ?? b.w, b.baseH ?? b.h, behind(list, b, ground))
        if (
          b.type === 'chart' &&
          b.data!.slice(1).some((r) => r.length !== b.data![0].length || r.slice(1).some((v) => v === '' || !Number.isFinite(+v)))
        )
          warn(id, 'Fill each chart series with numbers.')
        const cells = b.type === 'table' ? tableCells(d, b).flat() : []
        if (!ready && cells.some((c) => c.size < 18)) warn(id, 'Table text below 18 units is hard to read.')
        if (cells.some((c) => {
          const text = flow(c, estimate, c.insets)
          return text.height > c.h + 1 || text.width > c.w + 1
        })) warn(id, 'Text overflows a table cell.')
        count += (b.runs?.map((r) => r.text).join('') ?? (b.cells && cells.map((c) => c.runs[0].text).join(' ')) ?? b.data?.flat().join(' ') ?? '').match(/\S+/g)?.length ?? 0
        if (b.runs) {
          const blank = !b.runs.some((r) => r.text.trim())
          if (blank && (!ready || b.type === 'text')) warn(id, 'Fill or remove the empty text box.', ready ? [{ id, drop: true }] : undefined)
          if (blank && ready) continue
          const layout = flow(b, estimate)
          if (layout.height > b.h + 1 || layout.width > b.w + 1)
            warn(id, 'Text overflows its box. Shorten it or enlarge the box.', ready && !b.shrink ? [{ id, set: { shrink: true } }] : undefined)
          if (!ready && layout.parts.some((p) => p.look.size < 18)) warn(id, 'Text below 18 units is hard to read.')
          const bg = b.type === 'shape' ? color(d, b.fill ?? 'accent') : behind(list, b, ground)
          if (
            bg &&
            layout.parts.some(
              (p) =>
                contrast(color(d, p.r.color ?? b.color), p.r.mark ? color(d, p.r.mark) : bg, b.opacity) <
                (!ready && (p.look.size >= 24 || (p.look.size >= 18 && p.look.weight >= 700)) ? 3 : 4.5),
            )
          ) {
            const better = ready && ['text', 'background'].find((c) => contrast(color(d, c), bg, b.opacity) >= 4.5)
            const runs = (items.get(b.id)?.runs as typeof b.runs)?.map(({ color: _, mark: __, ...r }) => r)
            warn(id, 'Text contrast is too low.', better ? [{ id, set: { color: better, runs } }] : undefined)
          }
          if (!ready && previous.some((a) => Math.min(a.x + a.w, x + b.w) - Math.max(a.x, x) > 1 && Math.min(a.y + a.h, y + b.h) - Math.max(a.y, y) > 1))
            warn(id, 'Text boxes overlap.')
          previous.push(b)
        }
      }
    }
    const list = boxes(s)
    if (ready && !s.picture && !list.length)
      warn(s.id, 'Slide ' + (index + 1) + ' is empty.', pages.length > 1 && !s.notes ? [{ id: s.id, drop: true }] : undefined)
    visit(list, d.w, d.h, s.picture ? undefined : color(d, s.gradient?.from ?? s.background ?? 'background'))
    if (!ready && count > 60) warn(s.id, 'This slide has ' + count + ' words. Move detail to notes.')
  })
  return problems
}
function look(items: Items): Look {
  const { d, pages, boxes } = contents(items),
    all = pages.flatMap(boxes)
  const findings: Look['findings'] = []
  const add = (key: string, title: string, detail: string, value: unknown) => findings.push({ key, title, detail, value })
  const left = all.filter((b) => b.type === 'text' && b.x > 0).map((b) => b.x / d.w)
  const margin = d.margin !== 0.067 || !left.length ? d.margin : Math.min(0.4, ...left)
  add('margin', 'Side margins', +(margin * 100).toFixed(1) + '% of page width', margin)
  add('theme', 'Colours and fonts', d.theme.heading + ' / ' + d.theme.body + ' · ' + d.theme.accent, d.theme)
  const scale = { ...d.scale }
  for (const role of ['title', 'body', 'caption'] as const) {
    const matches = all.filter((b) => b.role === role)
    const explicit = matches.find((b) => b.runs?.[0]?.size || items.get(b.id)?.size)
    if (explicit) scale[role] = explicit.runs?.[0]?.size ?? explicit.size
    scale[role] ??= role === 'title' ? 76 : role === 'body' ? 38 : 26
  }
  add('scale', 'Type scale', scale.title + ' / ' + scale.body + ' / ' + scale.caption, scale)
  if (d.footer || d.numbers)
    add('footer', 'Footer and numbering', d.footer || 'Slide numbers', {
      footer: d.footer ?? '',
      numbers: !!d.numbers,
      footerY: d.footerY ?? 0.938,
    })
  const logo = all.find((b) => b.type === 'image' && (b.role === 'logo' || /logo/i.test(b.alt ?? b.name ?? '')))
  if (logo)
    add('logo', 'Logo on the opening slide', logo.alt || 'Logo', {
      ...rect(logo),
      x: logo.x / d.w,
      y: logo.y / d.h,
      w: logo.w / d.w,
      h: logo.h / d.h,
      picture: logo.picture,
      alt: logo.alt ?? 'Logo',
    })
  return { kind: 'slides', findings }
}
const objects = ['text', 'shape', 'image', 'chart', 'table', 'icon', 'group']
export const slides: Kind = {
  kind: 'slides',
  title: 'Slides',
  part: 'slide',
  guide,
  schema,
  holds: { '': ['deck', 'slide'], slide: objects, group: objects },
  blank: () => [
    { id: 'deck', type: 'deck', at: 'Zz' },
    { id: newId(), type: 'slide', at: 'a0', layout: 'title' },
  ],
  settle(items, changed) {
    if (!changed.has('deck') && ![...changed].some((id) => items.get(id)?.type === 'deck')) return []
    const decks = [...items.values()].filter((i) => i.type === 'deck')
    if (decks.length > 1) throw Error('Use the existing deck settings.')
    if (!decks.length && !items.has('deck')) return [{ id: 'deck', data: { type: 'deck', at: 'Zz' } }]
    return []
  },
  words,
  check,
  look,
  outline(items, part) {
    const { d, pages, inside } = contents(items)
    const tree = (id: string): string[] =>
      inside(id).flatMap((b) => ['  ' + b.id + ' ' + b.type + ' ' + (b.role ?? '') + ' ' + words(b).slice(0, 120), ...tree(b.id)])
    return [
      d.id + ' · ' + d.w + ' × ' + d.h,
      ...pages
        .filter((p) => !part || p.id === part)
        .flatMap((p) => [
          p.id +
            ' · ' +
            (p.layout ?? 'blank') +
            (p.hidden ? ' (hidden)' : '') +
            ' · ' +
            (p.name || words(inside(p.id).find((b) => b.role === 'title') ?? p).slice(0, 90)),
          ...(part ? tree(p.id) : []),
        ]),
    ].join('\n')
  },
  host,
  adopt,
  piece,
  dress(items, brand) {
    const { d } = contents(items)
    const { accents, heading, body, ...rest } = wear(brand, d.theme)
    const theme = {
      ...d.theme,
      ...rest,
      ...(heading ? { heading } : {}),
      ...(body ? { body } : {}),
      ...Object.fromEntries(accents.slice(0, 7).map((c, i) => ['accent' + (i ? i + 1 : ''), c])),
    }
    // What the theme has left over can be read on the new page as well.
    if (theme.background !== d.theme.background)
      for (let i = accents.length; i < 7; i++) {
        const key = ('accent' + (i ? i + 1 : '')) as 'accent'
        theme[key] = readable(theme[key], theme.background)
      }
    return JSON.stringify(theme) === JSON.stringify(d.theme) || !items.has(d.id) ? [] : [{ id: d.id, set: { theme } }]
  },
  parts(items) {
    const { pages, inside } = contents(items)
    return pages.map((p, i) => ({ id: p.id, name: p.name || words(inside(p.id).find((b) => b.role === 'title') ?? p).trim().slice(0, 90) || 'Slide ' + (i + 1), hint: 'Slide ' + (i + 1) }))
  },
  draw(items, part, t) {
    const { d, pages, boxes } = contents(items)
    const s = pages.find((i) => i.id === part) ?? pages[0] ?? { id: 'empty', type: 'slide', at: 'a0' }
    return render(d, s, boxes(s), pages.indexOf(s), t)
  },
  borrow(items, look, picture) {
    const { d, pages, inside } = contents(items),
      s = pages[0]
    if (look.kind !== 'slides') return []
    return look.findings.flatMap<ReturnType<NonNullable<Kind['borrow']>>[number]>(({ key, title, detail: why, value }) => {
      if (key === 'logo' && s) {
        const a = value as { x: number; y: number; w: number; h: number; picture: string; alt: string }
        const data = {
          type: 'image',
          in: s.id,
          at: slot(inside(s.id)),
          role: 'logo',
          picture: picture(a.picture),
          alt: a.alt,
          x: a.x * d.w,
          y: a.y * d.h,
          w: a.w * d.w,
          h: a.h * d.h,
        }
        return [{ title, why, on: s.id, edits: [{ id: newId(), data }] }]
      }
      if (!['footer', 'theme', 'scale', 'margin'].includes(key)) return []
      const set = key === 'footer' ? (value as Record<string, unknown>) : { [key]: value }
      if (!schema.deck.safeParse(set).success) return []
      return [{ title, why, on: d.id, edits: [{ id: d.id, set }] }]
    })
  },
}
