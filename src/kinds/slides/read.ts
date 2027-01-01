import { strFromU8 } from 'fflate'
import type { Reading } from '../../work/files'
import { attr, every, kid, kids, nameOf, parseXml, type Element } from '../../work/xml'
import { unzipOffice } from '../../work/zip'
import { between, newId, type Item } from '../../work/model'
import { config, layouts, roles, type Box, type Layer, type Page, type Theme } from './layout'
import { readTiming } from './timing'
import { cellKey, sides } from './table'
import type { CellStyle, Merge } from './schema'
import type { Run } from '../../work/kind'

type E = Element | undefined
const val = (e: E) => attr(e, 'val')
const n = (e: E, key: string, fallback = 0) => {
  const value = Number(attr(e, key) ?? fallback)
  return Number.isFinite(value) ? value : fallback
}
const ratio = (e: E, fallback: number) => {
  const raw = val(e)
  if (raw?.endsWith('%')) {
    const value = Number(raw.slice(0, -1))
    return Number.isFinite(value) ? value / 100 : fallback
  }
  return n(e, 'val', fallback * 1e5) / 1e5
}
const u = (e: E, key: string) => n(e, key) / 6350
const first = (nodes: E[], ...path: string[]) => nodes.map((e) => kid(e, ...path)).find(Boolean)
const get = (nodes: E[], key: string) => nodes.map((e) => attr(e, key)).find((v) => v !== undefined)
const truth = (v?: string) => v === '1' || v === 'true'
const clamp = (v: number, max = 1) => Math.min(max, Math.max(0, v))
const byte = (v: number) =>
  Math.round(clamp(v) * 255)
    .toString(16)
    .padStart(2, '0')
const text = (e: E) => e?.textContent ?? ''
const map: Record<string, string> = {
  dk1: 'text',
  lt1: 'background',
  dk2: 'muted',
  lt2: 'surface',
  accent1: 'accent',
  accent2: 'accent2',
  accent3: 'accent3',
  accent4: 'accent4',
  accent5: 'accent5',
  accent6: 'accent6',
  tx1: 'text',
  tx2: 'muted',
  bg1: 'background',
  bg2: 'surface',
  hlink: 'accent',
  folHlink: 'accent2',
}
function rgb(e: E) {
  const c = attr(e, 'lastClr') ?? val(e)
  return c && /^[\da-f]{6}$/i.test(c) ? '#' + c : undefined
}
function theme(root: E) {
  const theme = config().theme
  for (const a of kids(every(root, 'clrScheme')[0])) {
    if (!Object.hasOwn(map, nameOf(a))) continue
    const key = map[nameOf(a)] as keyof Theme,
      c = rgb(kids(a)[0])
    if (key && c) theme[key] = c
  }
  const fonts = every(root, 'fontScheme')[0]
  theme.heading = attr(kid(fonts, 'majorFont', 'latin'), 'typeface') || theme.heading
  theme.body = attr(kid(fonts, 'minorFont', 'latin'), 'typeface') || theme.body
  return theme
}
// DrawingML changes luminance in HSL, while tint and shade mix RGB channels.
function lum(channels: number[], mod: number, offset: number) {
  const lo = Math.min(...channels),
    hi = Math.max(...channels),
    l = (hi + lo) / 2
  const next = clamp(l * mod + offset)
  const ratio = l === 0 || l === 1 ? 0 : Math.min(next, 1 - next) / Math.min(l, 1 - l)
  return channels.map((v) => next + (v - l) * ratio)
}
export function resolve(e: E, t: Theme, aliases: Record<string, string> = {}) {
  const base = kids(e).find((a) => nameOf(a).endsWith('Clr'))
  if (!base) return
  const key = val(base) ?? ''
  const alias = Object.hasOwn(aliases, key) ? aliases[key] : key
  const role = Object.hasOwn(map, alias) ? map[alias] as keyof Theme : undefined
  if (role && nameOf(base) === 'schemeClr' && !kids(base).length) return role
  const c = rgb(base) ?? (role && t[role])
  if (!c) return
  let channels = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255),
    alpha = 1
  for (const a of kids(base)) {
    const k = n(a, 'val') / 100000
    switch (nameOf(a)) {
      case 'lumMod':
        channels = lum(channels, k, 0)
        break
      case 'lumOff':
        channels = lum(channels, 1, k)
        break
      case 'tint':
        channels = channels.map((v) => 1 - (1 - v) * k)
        break
      case 'shade':
        channels = channels.map((v) => v * k)
        break
      case 'alpha':
        alpha = k
        break
      case 'alphaMod':
        alpha *= k
        break
    }
  }
  return '#' + channels.map(byte).join('') + (alpha < 1 ? byte(alpha) : '')
}
function chart(root: E, t: Theme, paint: (e: E) => string | undefined): Pick<Layer, 'chart' | 'data' | 'colors'> | undefined {
  const body = kids(every(root, 'plotArea')[0]).find((e) => nameOf(e).endsWith('Chart'))
  if (!body) return
  const name = nameOf(body).replace('3D', '')
  const chart =
    name === 'barChart'
      ? val(kid(body, 'barDir')) === 'bar'
        ? 'bar'
        : 'column'
      : name === 'lineChart'
        ? 'line'
        : name === 'areaChart'
          ? 'area'
          : name === 'pieChart'
            ? 'pie'
            : name === 'doughnutChart'
              ? 'donut'
              : undefined
  if (!chart) return
  const sets = kids(body, 'ser')
  const points = (e: E) =>
    every(e, 'pt')
      .sort((a, b) => n(a, 'idx') - n(b, 'idx'))
      .map((p) => text(kid(p, 'v')))
  const labels = points(kid(sets[0], 'cat')),
    values = sets.map((s) => points(kid(s, 'val')))
  if (!values[0]?.length) return
  // Of a ring or pie the pieces have a colour, else the series.
  const round = chart === 'pie' || chart === 'donut',
    inked = round ? values[0].map((_, i) => kids(sets[0], 'dPt').find((e) => val(kid(e, 'idx')) === String(i))) : sets
  const found = inked.slice(0, 12).map((e) => {
    const own = kid(e, 'spPr')
    return paint(kid(own, 'solidFill')) ?? paint(kid(own, 'ln', 'solidFill'))
  })
  const usual = (i: number) => ('accent' + (i % 7 ? (i % 7) + 1 : '')) as keyof Theme
  // The colours of the deck stay those of the deck, so another style changes them too.
  const own = found.some((c, i) => c && c !== usual(i) && c.toLowerCase() !== String(t[usual(i)]).slice(0, 7).toLowerCase())
  const colors = own ? found.map((c, i) => c ?? usual(i)) : undefined
  return {
    chart,
    colors,
    data: [
      ['', ...sets.map((s) => text(every(kid(s, 'tx'), 'v')[0]))],
      ...values[0].map((_, i) => [labels[i] ?? String(i + 1), ...values.map((v) => Number(v[i]) || 0)]),
    ],
  }
}
const ph = (e: E) => every(kids(e)[0], 'ph')[0]
const tree = (e: E) => kids(kid(e, 'cSld', 'spTree')).filter((v) => ['sp', 'cxnSp', 'grpSp', 'pic', 'graphicFrame'].includes(nameOf(v)))
function placeholder(nodes: Element[], p: E) {
  if (!p) return
  const type = attr(p, 'type'),
    idx = attr(p, 'idx')
  const same = (a?: string) => (a === 'ctrTitle' ? 'title' : a === 'obj' || a === 'subTitle' || !a ? 'body' : a)
  return (
    (idx !== undefined && nodes.find((s) => attr(ph(s), 'idx') === idx)) || nodes.find((s) => ph(s) && same(attr(ph(s), 'type')) === same(type))
  )
}
function parsePath(shape: E) {
  const p = kid(shape, 'custGeom', 'pathLst', 'path')
  if (!p) return
  const cmd: Record<string, string> = { moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q', close: 'Z' }
  const path = kids(p)
    .map(
      (e) =>
        (cmd[nameOf(e)] ?? '') +
        kids(e, 'pt')
          .map((pt) => (n(pt, 'x') * 100) / Math.max(1, n(p, 'w')) + ' ' + (n(pt, 'y') * 100) / Math.max(1, n(p, 'h')))
          .join(' '),
    )
    .join('')
  return path.startsWith('M') ? path : undefined
}
const alignment = (v?: string) => v === 'ctr' ? 'center' : v === 'r' ? 'right' : v === 'just' ? 'justify' : v === 'l' ? 'left' : undefined
const vertical = (v?: string) => v === 'ctr' ? 'middle' : v === 'b' ? 'bottom' : v === 't' ? 'top' : undefined
const finite = (v: number, fallback = 0) => Number.isFinite(v) ? v : fallback
const dimension = (e: E, key: string) => Math.max(0.01, clamp(finite(u(e, key)), 1e6))
function readTable(tbl: Element, styles: E, paint: (e: E) => string | undefined, notes: Set<string>) {
  const rows = kids(tbl, 'tr').slice(0, 200),
    grid = kids(kid(tbl, 'tblGrid'), 'gridCol').slice(0, 40)
  const pr = kid(tbl, 'tblPr'),
    id = text(kid(pr, 'tableStyleId')).toLowerCase()
  const style = kids(styles, 'tblStyle').find((e) => attr(e, 'styleId')?.toLowerCase() === id)
  if (id && !style) notes.add('A built-in or missing table style uses deck colors.')
  const header = truth(attr(pr, 'firstRow')),
    count = Math.max(1, grid.length, ...rows.map((r) => Math.min(40, kids(r, 'tc').length)))
  const widths = grid.map((c) => dimension(c, 'w'))
  const heights = rows.map((r) => dimension(r, 'h'))
  const merges: Merge[] = [],
    formats: Record<string, CellStyle> = {}
  let base: number | undefined
  const cells = rows.map((row, i) => {
    const entries = kids(row, 'tc')
    return Array.from({ length: count }, (_, j) => {
      const c = entries[j],
        props = kid(c, 'tcPr')
      const body = kid(c, 'txBody'),
        p = kid(body, 'p', 'pPr')
      const r = [every(body, 'rPr')[0], kid(p, 'defRPr'), kid(body, 'p', 'endParaRPr')]
      const sections = ['wholeTbl']
      if (truth(attr(pr, 'bandRow'))) sections.push('band' + (1 + Math.abs(i - Number(header)) % 2) + 'H')
      if (truth(attr(pr, 'bandCol'))) sections.push('band' + (1 + Math.abs(j - Number(truth(attr(pr, 'firstCol')))) % 2) + 'V')
      if (j === 0 && truth(attr(pr, 'firstCol'))) sections.push('firstCol')
      if (j === count - 1 && truth(attr(pr, 'lastCol'))) sections.push('lastCol')
      if (i === 0 && header) sections.push('firstRow')
      if (i === rows.length - 1 && truth(attr(pr, 'lastRow'))) sections.push('lastRow')
      if (i === 0 && header) {
        if (j === 0 && truth(attr(pr, 'firstCol'))) sections.push('nwCell')
        if (j === count - 1 && truth(attr(pr, 'lastCol'))) sections.push('neCell')
      }
      if (i === rows.length - 1 && truth(attr(pr, 'lastRow'))) {
        if (j === 0 && truth(attr(pr, 'firstCol'))) sections.push('swCell')
        if (j === count - 1 && truth(attr(pr, 'lastCol'))) sections.push('seCell')
      }
      const order = [...sections].reverse().map((key) => kid(style, key))
      const tc = order.map((g) => kid(g, 'tcStyle')),
        tcText = order.map((g) => kid(g, 'tcTxStyle'))
      const fills = [props, ...tc.map((g) => kid(g, 'fill') ?? g), kid(style, 'tblBg', 'fill')]
      const fill = fills.find((g) => kid(g, 'noFill') || kid(g, 'solidFill') || kid(g, 'fillRef'))
      const weight = get(r, 'sz')
      const size = weight === undefined ? undefined : Math.max(1, clamp(finite(Number(weight) / 50, 32), 2000))
      base ??= size
      const flag = (key: string) => {
        const v = get(r, key) ?? get(tcText, key)
        return v === undefined ? undefined : v === 'on' || truth(v)
      }
      const insets: NonNullable<CellStyle['insets']> = {},
        borders: NonNullable<CellStyle['borders']> = {}
      for (const [k, side] of sides.entries()) {
        const letter = ['T', 'R', 'B', 'L'][k]
        const inner = side === 'top' && i > 0 || side === 'bottom' && i < rows.length - 1 ? 'insideH'
          : side === 'left' && j > 0 || side === 'right' && j < count - 1 ? 'insideV' : side
        const specs = [kid(props, 'ln' + letter), ...tc.map((g) => kid(g, 'tcBdr', side, 'ln') ?? kid(g, 'tcBdr', inner, 'ln'))]
        const line = specs.find(Boolean)
        if (line) borders[side] = kid(line, 'noFill') ? { none: true } : {
          color: paint(kid(line, 'solidFill')),
          weight: clamp(finite(u(line, 'w'), 1), 1e6) || 1,
        }
        if (attr(props, 'mar' + letter) !== undefined) insets[side] = clamp(finite(u(props, 'mar' + letter)), 1e6)
      }
      const uniform = sides.every((side) => insets[side] !== undefined && insets[side] === insets.top)
      const s: CellStyle = {
        fill: kid(fill, 'noFill') ? '#00000000' : paint(kid(fill, 'solidFill') ?? kid(fill, 'fillRef')),
        color: paint(first(r, 'solidFill')) ?? tcText.map(paint).find(Boolean),
        bold: flag('b'),
        italic: flag('i'),
        size,
        align: alignment(attr(p, 'algn')),
        vertical: vertical(attr(props, 'anchor') ?? attr(kid(body, 'bodyPr'), 'anchor')),
        padding: uniform ? insets.top : undefined,
        insets: !uniform && Object.keys(insets).length ? insets : undefined,
        borders: Object.keys(borders).length ? borders : undefined,
      }
      if (Object.values(s).some((v) => v !== undefined)) formats[cellKey(i, j)] = s
      const rowspan = Math.max(1, Math.trunc(clamp(finite(n(c, 'rowSpan', 1)), rows.length - i))),
        colspan = Math.max(1, Math.trunc(clamp(finite(n(c, 'gridSpan', 1)), count - j)))
      if (!truth(attr(c, 'hMerge')) && !truth(attr(c, 'vMerge')) && rowspan * colspan > 1) merges.push({ row: i, column: j, rowspan, colspan })
      return kids(body, 'p').map((p) => kids(p).map((piece) => nameOf(piece) === 'br' ? '\n' : text(kid(piece, 't'))).join('')).join('\n').slice(0, 4000)
    })
  })
  return { cells: cells.length ? cells : [['']], widths, heights, header, size: base, styles: formats, merges }
}
export async function read(bytes: Uint8Array, r: Reading) {
  const zip = unzipOffice(bytes, 'PowerPoint', 150_000_000, (name) => name.startsWith('ppt/') && !name.includes('/embeddings/'))
  const notes = new Set<string>(),
    items: Item[] = [],
    cache = new Map<string, E>()
  function xml(path?: string): E {
    if (!path || !zip[path]) return
    if (!cache.has(path)) cache.set(path, kids(parseXml(strFromU8(zip[path])))[0])
    return cache.get(path)
  }
  function rels(path = '') {
    const dir = path.slice(0, path.lastIndexOf('/') + 1)
    const rel = kids(xml(dir + '_rels/' + path.slice(dir.length) + '.rels'), 'Relationship')
    return (id?: string, kind?: string) => {
      const a = rel.find((e) => (kind ? (!id || attr(e, 'Id') === id) && attr(e, 'Type')?.endsWith('/' + kind) : id && attr(e, 'Id') === id))
      const dest = attr(a, 'Target')
      if (!dest) return
      if (attr(a, 'TargetMode') === 'External') return kind === 'hyperlink' && /^(https?:|mailto:)/.test(dest) ? dest : undefined
      const parts: string[] = []
      for (const segment of (dest.startsWith('/') ? dest : dir + dest).split('/')) {
        if (segment === '..') parts.pop()
        else if (segment && segment !== '.') parts.push(segment)
      }
      return parts.join('/')
    }
  }
  const kept = new Map<string, string>()
  async function keep(path?: string) {
    if (path && zip[path]) {
      if (kept.has(path)) return kept.get(path)
      try {
        const id = await r.keep(zip[path])
        kept.set(path, id)
        return id
      } catch {
        notes.add('An unsupported picture was omitted.')
      }
    } else notes.add('A missing or external picture was omitted.')
  }
  const main = 'ppt/presentation.xml',
    pres = xml(main),
    link = rels(main),
    size = kid(pres, 'sldSz')
  if (!pres) throw Error('This is not a PowerPoint presentation.')
  const deck = config({ id: 'deck', type: 'deck', at: 'Zz', w: u(size, 'cx') || 1920, h: u(size, 'cy') || 1080 })
  items.push(deck)
  const order = new Map<string, string>()
  function add(parent: string | undefined, type: string, fields: Record<string, unknown>): Item {
    const at = between(order.get(parent ?? ''))
    order.set(parent ?? '', at)
    const item = {
      id: newId(),
      type,
      at,
      ...(parent ? { in: parent } : {}),
      ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)),
    }
    items.push(item)
    return item
  }
  const pages = kids(kid(pres, 'sldIdLst'), 'sldId')
  for (const ref of pages) {
    const path = link(attr(ref, 'r:id')),
      root = xml(path),
      rel = rels(path)
    if (!root) {
      notes.add('A missing slide was skipped.')
      continue
    }
    const lp = rel(undefined, 'slideLayout'),
      layout = xml(lp),
      mp = rels(lp)(undefined, 'slideMaster'),
      master = xml(mp)
    const t = theme(xml(rels(mp)(undefined, 'theme') ?? link(undefined, 'theme')))
    if (items.length === 1) deck.theme = t
    else if (JSON.stringify(t) !== JSON.stringify(deck.theme)) notes.add('Slides with different masters share the first theme.')
    const aliases: Record<string, string> = {}
    for (const a of [kid(master, 'clrMap'), kid(layout, 'clrMapOvr', 'overrideClrMapping'), kid(root, 'clrMapOvr', 'overrideClrMapping')])
      if (a) for (const k of Object.keys(map)) if (attr(a, k)) aliases[k] = attr(a, k)!
    const paint = (e: E) => {
      const c = resolve(e, t, aliases)
      if (!c && kids(e).some((a) => nameOf(a).endsWith('Clr'))) notes.add('Unsupported colours fell back to the theme.')
      return c
    }
    const solid = (e: E) => paint(kid(e, 'solidFill'))
    const name = attr(kid(root, 'cSld'), 'name') ?? attr(kid(layout, 'cSld'), 'name')
    const s = add(undefined, 'slide', {
      name: name?.slice(0, 200),
      layout: layouts.find((a) => a === name) ?? 'blank',
      hidden: attr(root, 'show') === '0' || attr(root, 'show') === 'false',
    }) as Page
    const transition = kid(root, 'transition')
    if (kid(transition, 'fade')) s.transition = 'fade'
    else if (kid(transition, 'push')) s.transition = 'push'
    else if (kid(transition, 'wipe')) s.transition = 'wipe'
    else if (kid(transition, 'zoom')) s.transition = 'zoom'
    else if (transition) notes.add('An unsupported transition was removed.')
    if (kid(root, 'timing')) notes.add('Animations and media playback were removed.')
    const background = [path, lp, mp].find((p) => kid(xml(p), 'cSld', 'bg'))
    const bg = kid(xml(background), 'cSld', 'bg'),
      props = kid(bg, 'bgPr')
    s.background = solid(props) ?? paint(kid(bg, 'bgRef')) ?? 'background'
    const gradient = kid(props, 'gradFill'),
      stops = every(gradient, 'gs')
    if (stops.length) {
      s.gradient = {
        from: paint(stops[0]) ?? 'background',
        to: paint(stops.at(-1)) ?? 'surface',
        angle: n(kid(gradient, 'lin'), 'ang') / 60000,
      } as Page['gradient']
      if (stops.length > 2 || !kid(gradient, 'lin')) notes.add('Complex gradients became two-stop linear gradients.')
    }
    const image = kid(props, 'blipFill', 'blip')
    if (image) s.picture = await keep(rels(background)(attr(image, 'embed')))
    const notesPage = xml(rel(undefined, 'notesSlide'))
    const body = tree(notesPage).find((a) => attr(ph(a), 'type') === 'body')
    if (body)
      s.notes = kids(kid(body, 'txBody'), 'p')
        .map((p) => every(p, 't').map(text).join(''))
        .join('\n')
        .replace(/\r\n?/g, '\n')
    const masters = tree(master),
      layoutsHere = tree(layout)
    const shapes = new Map<string, Item>()
    async function object(node: Element, parent: string, origin: string | undefined, ox = 0, oy = 0, scale = 1) {
      const before = items.length
      await readObject(node, parent, origin, ox, oy, scale)
      const spid = attr(every(kids(node)[0], 'cNvPr')[0], 'id')
      if (origin === path && spid && items[before]) shapes.set(spid, items[before])
    }
    async function readObject(node: Element, parent: string, origin: string | undefined, ox: number, oy: number, scale: number) {
      const tag = nameOf(node),
        p = ph(node),
        l = placeholder(layoutsHere, p),
        m = placeholder(masters, ph(l) ?? p)
      const type = attr(p, 'type') ?? attr(ph(l), 'type') ?? 'body'
      const title = type === 'title' || type === 'ctrTitle'
      const levels = [node, l, m],
        style = levels.map((e) => kid(e, 'spPr') ?? kid(e, 'grpSpPr') ?? e)
      const tf = first(style, 'xfrm'),
        pos = kid(tf, 'off'),
        ext = kid(tf, 'ext')
      const nv = every(kids(node)[0], 'cNvPr')[0],
        name = attr(nv, 'name')?.slice(0, 200)
      const role = roles.find((a) => a === name) ?? (p ? (title ? 'title' : 'body') : undefined)
      const b = {
        name,
        role,
        x: u(pos, 'x') - ox,
        y: u(pos, 'y') - oy,
        w: Math.max(0.01, u(ext, 'cx')),
        h: Math.max(0.01, u(ext, 'cy')),
        rotate: n(tf, 'rot') / 60000,
        flipX: truth(attr(tf, 'flipH')),
        flipY: truth(attr(tf, 'flipV')),
      }
      if (tag === 'grpSp') {
        const off = kid(tf, 'chOff'),
          child = kid(tf, 'chExt')
        const group = add(parent, 'group', { ...b, baseW: u(child, 'cx') || b.w, baseH: u(child, 'cy') || b.h })
        for (const a of kids(node).slice(2)) await object(a, group.id, origin, u(off, 'x'), u(off, 'y'), (scale * b.h) / (u(child, 'cy') || b.h))
        return
      }
      const geometry = first(style, 'prstGeom'),
        shape = attr(geometry, 'prst')
      const radius =
        shape === 'roundRect'
          ? (Math.min(b.w, b.h) *
              (Number(
                attr(kid(geometry, 'avLst', 'gd'), 'fmla')
                  ?.split(' ')
                  .at(-1),
              ) || 16667)) /
            100000
          : undefined
      const refs = rels(origin)
      if (tag === 'pic') {
        const fill = kid(node, 'blipFill'),
          blip = kid(fill, 'blip'),
          src = kid(fill, 'srcRect')
        const picture = await keep(refs(attr(every(blip, 'svgBlip')[0], 'embed') ?? attr(blip, 'embed')))
        if (picture) {
          const crop = { left: n(src, 'l') / 1e5, right: n(src, 'r') / 1e5, top: n(src, 't') / 1e5, bottom: n(src, 'b') / 1e5 }
          const valid = Object.values(crop).every((v) => v >= 0) && crop.left + crop.right < 1 && crop.top + crop.bottom < 1
          if (!valid) notes.add('Picture cropping beyond the image bounds was removed.')
          const pad = kid(fill, 'stretch', 'fillRect'),
            [pl, pr, pt, pb] = ['l', 'r', 't', 'b'].map((k) => n(pad, k) / 1e5)
          // A picture that is cropped and leaves room keeps its place, and the box becomes as large as what is seen.
          const cropped = Object.values(crop).some((v) => v > 0.00002),
            tight = (cropped && (pl || pr || pt || pb)) || Math.abs(pl - pr) > 0.0001 || Math.abs(pt - pb) > 0.0001
          if (tight) {
            const dx = ((pl - pr) * b.w) / 2,
              dy = ((pt - pb) * b.h) / 2,
              turn = (b.rotate * Math.PI) / 180
            const cx = b.x + b.w / 2 + dx * Math.cos(turn) - dy * Math.sin(turn),
              cy = b.y + b.h / 2 + dx * Math.sin(turn) + dy * Math.cos(turn)
            b.w = Math.max(0.01, b.w * (1 - pl - pr))
            b.h = Math.max(0.01, b.h * (1 - pt - pb))
            b.x = cx - b.w / 2
            b.y = cy - b.h / 2
          }
          add(parent, 'image', {
            ...b,
            picture,
            radius,
            fit: !tight && (pl || pt) ? 'contain' : 'stretch',
            alt: attr(nv, 'descr')?.slice(0, 2000),
            crop: valid ? crop : undefined,
            opacity: clamp(n(kid(blip, 'alphaModFix'), 'amt', 100000) / 1e5),
          })
        }
        return
      }
      if (tag === 'graphicFrame') {
        const tbl = every(node, 'tbl')[0]
        if (tbl) {
          add(parent, 'table', { ...b, ...readTable(tbl, xml(link(undefined, 'tableStyles') ?? 'ppt/tableStyles.xml'), paint, notes) })
        } else {
          const root = xml(refs(attr(every(node, 'chart')[0], 'id'))),
            data = chart(root, t, paint)
          if (data) {
            add(parent, 'chart', { ...b, ...data })
            notes.add('Charts use cached values and the deck’s axis and legend styles.')
          } else notes.add('An unsupported graphic or chart without cached data was omitted.')
        }
        return
      }
      if (tag !== 'sp' && tag !== 'cxnSp') {
        notes.add('An unsupported drawing was skipped.')
        return
      }
      const bodies = levels.map((v) => kid(v, 'txBody')),
        bodyPr = first(bodies, 'bodyPr')
      const runs: Run[] = [],
        paragraphs: Box['paragraphs'] = []
      let size: number | undefined, font: string | undefined
      const paragraphsXml = kids(bodies[0], 'p')
      for (const para of paragraphsXml.slice(0, 8000)) {
        const pp = kid(para, 'pPr'),
          level = Math.trunc(clamp(n(pp, 'lvl'), 8)),
          lvl = 'lvl' + (level + 1) + 'pPr'
        const styles = [
          pp,
          ...bodies.map((b) => kid(b, 'lstStyle', lvl)),
          kid(master, 'txStyles', title ? 'titleStyle' : p ? 'bodyStyle' : 'otherStyle', lvl),
          kid(pres, 'defaultTextStyle', lvl),
        ]
        const align = get(styles, 'algn')
        const bullet = styles.find((e) => kids(e).some((a) => ['buNone', 'buChar', 'buAutoNum'].includes(nameOf(a))))
        const height = first(styles, 'lnSpc')
        const start = runs.length
        if (paragraphs.length) runs.push({ text: '\n' })
        for (const piece of kids(para)) {
          if (nameOf(piece) === 'br') {
            runs.push({ text: '\n' })
            continue
          }
          if (!kid(piece, 't')) continue
          const props = [kid(piece, 'rPr'), ...styles.map((e) => kid(e, 'defRPr'))]
          const face = attr(first(props, 'latin'), 'typeface')
          const family = !face || face.startsWith('+') ? ((face?.startsWith('+mj') ?? title) ? t.heading : t.body) : face
          const points = Math.max(1, clamp(finite(Number(get(props, 'sz')), title ? 3400 : 1800) / 50 / scale, 2000))
          size ??= points
          font ??= family.slice(0, 80)
          const base = Number(get(props, 'baseline') ?? 0)
          const link = attr(first(props, 'hlinkClick'), 'id')
          const target = link ? refs(link, 'hyperlink') : undefined
          if (link && !target) notes.add('Internal or unsupported hyperlinks were removed.')
          const c = paint(first(props, 'solidFill')) ?? paint(first(levels, 'style', 'fontRef'))
          runs.push({
            text: text(kid(piece, 't')).slice(0, 100000),
            size: points,
            font: family.slice(0, 80),
            bold: truth(get(props, 'b')),
            italic: truth(get(props, 'i')),
            underline: !!get(props, 'u') && get(props, 'u') !== 'none',
            strike: get(props, 'strike') === 'sngStrike',
            color: c,
            mark: paint(first(props, 'highlight')),
            up: base > 0 ? 'super' : base < 0 ? 'sub' : undefined,
            link: target && /^(https?:|mailto:)/.test(target) ? target : undefined,
          })
        }
        const actual = Math.max(0, ...runs.slice(start).map((r) => r.size ?? 0))
        const defaultSize = finite(Number(attr(kid(para, 'endParaRPr'), 'sz') ?? get(styles.map((s) => kid(s, 'defRPr')), 'sz')))
        const paragraphSize = actual || defaultSize / 50 / scale || size || 36
        const spacing = (key: string) => {
          const e = first(styles, key)
          if (!e) return
          return clamp(kid(e, 'spcPts') ? n(kid(e, 'spcPts'), 'val') / 50 / scale : ratio(kid(e, 'spcPct'), 0) * paragraphSize, 1e6)
        }
        const margin = get(styles, 'marL'),
          indent = get(styles, 'indent')
        paragraphs.push({
          spaceBefore: spacing('spcBef'),
          spaceAfter: spacing('spcAft'),
          leftIndent: margin === undefined ? undefined : clamp(finite(Number(margin)) / 6350, 1e6),
          firstIndent: indent === undefined ? undefined : Math.max(-1e6, Math.min(1e6, finite(Number(indent)) / 6350)),
          bulletColor: paint(kid(styles.find((e) => kid(e, 'buClr') || kid(e, 'buClrTx')), 'buClr')),
          bulletChar: attr(kid(bullet, 'buChar'), 'char')?.replace(/[\r\n\t]/g, '').slice(0, 8) || undefined,
          level,
          align: align === 'ctr' ? 'center' : align === 'r' ? 'right' : align === 'just' ? 'justify' : 'left',
          list: kid(bullet, 'buChar') ? 'bullet' : kid(bullet, 'buAutoNum') ? 'number' : 'none',
          lineHeight: Math.max(
            0.5,
            clamp(
              kid(height, 'spcPts')
                ? n(kid(height, 'spcPts'), 'val') / 50 / scale / paragraphSize
                : ratio(kid(height, 'spcPct'), 1.16),
              5,
            ),
          ),
        })
      }
      const anchor = attr(bodyPr, 'anchor')
      const inks = new Set(runs.filter((r) => r.text.trim()).map((r) => r.color))
      const content = {
        runs: runs.slice(0, 8000),
        // What is typed into it later looks like the rest.
        color: inks.size === 1 ? [...inks][0] : undefined,
        paragraphs,
        size,
        font,
        vertical: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
        padding: Math.max(0, u(bodyPr, 'lIns')),
        shrink: !!kid(bodyPr, 'normAutofit'),
      }
      const fill = first(style, 'noFill') ? '#00000000' : (paint(first(style, 'solidFill')) ?? paint(first(levels, 'style', 'fillRef')))
      const line = first(style, 'ln'),
        stroke = solid(line)
      if (first(style, 'gradFill') || first(style, 'effectLst')) notes.add('Shape gradients and effects were simplified.')
      const pathData = parsePath(style[0])
      const names: Record<string, string> = {
        ellipse: 'ellipse',
        triangle: 'triangle',
        roundRect: 'rect',
        rect: 'rect',
        line: 'line',
        straightConnector1: 'line',
        rightArrow: 'arrow',
        star5: 'star',
      }
      if (
        (truth(attr(kid(node, 'nvSpPr', 'cNvSpPr'), 'txBox')) ||
          ((!shape || shape === 'rect') && (!fill || fill === '#00000000') && !stroke && !pathData)) &&
        runs.length
      ) {
        add(parent, 'text', { ...b, ...content })
      } else if (pathData && name === 'icon') add(parent, 'icon', { ...b, path: pathData, fill, stroke, weight: (u(line, 'w') * 100) / (b.w || 100) })
      else if (!p || runs.length || fill) {
        if (shape && !names[shape]) notes.add('Unsupported preset shapes became rectangles.')
        add(parent, 'shape', {
          ...b,
          shape: pathData ? 'path' : tag === 'cxnSp' ? 'line' : (names[shape ?? ''] ?? 'rect'),
          path: pathData,
          fill: fill ?? '#00000000',
          stroke,
          weight: line ? u(line, 'w') : undefined,
          radius,
          ...(runs.length ? content : {}),
        })
      }
    }
    if (kids(kid(root, 'cSld', 'spTree'), 'AlternateContent').length) notes.add('Alternate drawing representations were skipped.')
    if (attr(root, 'showMasterSp') !== '0') {
      for (const a of masters) if (!ph(a) && attr(layout, 'showMasterSp') !== '0') await object(a, s.id, mp)
      for (const a of layoutsHere) if (!ph(a)) await object(a, s.id, lp)
    }
    for (const a of tree(root)) await object(a, s.id, path)
    readTiming(kid(root, 'timing'), shapes, notes)
  }
  if (items.length === 1) throw Error('No readable slides were found.')
  return { items, notes: [...notes] }
}
