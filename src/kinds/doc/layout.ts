import type { Drawing, DrawTools, Run } from '../../work/kind'
import { escapeXml as e, link } from '../../work/xml'
import { bibliographyFace, bookReferences, contentsFace, face, grid, indents, level, lineOf, marker, mm, number, pt, role, sectionPage, settings, words, type Block, type Book, type CrossReference, type DocRun, type Face } from './data'

import { equation, formulaSvg, type Formula } from './equations'
import { fieldsOf, saying } from './fields'
import { structure, targetText } from './structure'
import { descent, single } from './metrics'

export const estimate: DrawTools = { measure: (text, f) => text.length * f.size * 0.49, font: (f) => f, picture: () => undefined }
export function font(f: Face, r: Run) {
  return {
    family: r.font ?? (r.code ? 'Courier New' : f.font),
    size: (r.size ?? f.size) * pt * (r.up ? 0.7 : 1),
    weight: r.bold === undefined ? f.weight : r.bold ? 700 : 400,
    italic: r.italic ?? f.italic,
  }
}
type SourceTarget = { id: string; url?: string; title?: string }
type Fragment = { run: Run; w: number; tab?: { from: number; dots?: number }; target?: string; citeTargets?: (SourceTarget & { x: number; w: number })[]; math?: { formula: Formula; scale: number; from: number } }
export type Line = { parts: Fragment[]; from: number; to: number; w: number; h: number; extra: number; baseline: number; depth: number; pageBreak?: boolean }
export type Box = {
  p: number
  x: number
  y: number
  w: number
  h: number
  line?: Line
  f?: Face
  editable?: boolean
  fill?: string
  border?: string
  stroke?: number
  image?: string
  crop?: Extract<Block, { type: 'image' }>['crop']
  math?: { formula: Formula; scale: number; color: string }
  alt?: string
  check?: boolean
  prefix?: string
  target?: string
  anchor?: string
  source?: SourceTarget
  cell?: [number, number]
}
type Cursor = {
  reserved: number
  p: number
  col: number
  y: number
  section: number
  first: number
  start: number
  counts: number[]
  lists: number[]
  float?: { until: number; width: number; left: boolean }
  after: number
}
type PageState = Pick<Cursor, 'section' | 'first' | 'start'>
type Frame = { before: Cursor; after: Cursor; boxes: Box[]; page: number; last: number }
const total = (a: number[]) => a.reduce((s, n) => s + n, 0)
const offset = (f: Face, free: number) => (f.align === 'center' ? free / 2 : f.align === 'right' ? free : 0)

// Cache short words per layout. A font-load event creates a new layout.
const widths = new WeakMap<DrawTools, Map<string, Map<string, number>>>()
function measureWord(t: DrawTools, look: ReturnType<typeof font>) {
  let fonts = widths.get(t)
  if (!fonts) widths.set(t, (fonts = new Map()))
  const key = [look.family, look.weight, look.size, look.italic].join('|')
  let cache = fonts.get(key)
  if (!cache) fonts.set(key, (cache = new Map()))
  return (word: string) => {
    let w = cache.get(word)
    if (w === undefined) {
      w = t.measure(word, look)
      if (cache.size < 5000 && word.length < 90) cache.set(word, w)
    }
    return w
  }
}
// Tab characters jump to the stops of the paragraph, and after those to one each `step`. All in px, from the
// left edge of the column. `at` says where a line begins.
type Tabs = { stops: Face['tabs']; step: number; at: (line: number) => number }
export function wrap(
  runs: DocRun[], f: Face, width: (line: number, y: number) => number, tools: DrawTools,
  cite?: ReturnType<typeof bookReferences>,
  ref?: (v: CrossReference) => string,
  tabs: Tabs = { stops: f.tabs, step: 12.7 * mm, at: () => 0 },
  literal = false,
) {
  const lines: Line[] = []
  const metrics = new Map<string, [number, number]>()
  const lineMetrics = (family: string, size: number) => {
    const key = family + '|' + size
    let found = metrics.get(key)
    if (!found) {
      const depth = size * descent(family)
      metrics.set(key, (found = [Math.round(size * single(family) / pt * 20) * pt / 20 - depth, depth]))
    }
    return found
  }
  const [defaultUp, defaultDown] = lineMetrics(f.font, f.size * pt), defaultHeight = lineOf(f) * pt
  let up = defaultUp, down = defaultDown
  const baseline = (h: number) => {
    if (!f.lineHeight) return up
    return f.lineHeight.rule === 'atLeast' ? h - down : up + (h - up - down) * 0.75
  }
  let y = 0,
    pos = 0,
    limit = 0,
    spaces = 0,
    gaps = 0,
    trailing = 0,
    trailingCount = 0,
    // The words after a right or centered stop pull its tab back.
    pull: { tab: Fragment; share: number } | undefined
  const grow = (w: number) => w - (pull ? Math.min(pull.tab.w, w * pull.share) : 0)
  function next(): Line {
    limit = Math.max(4, width(lines.length, y))
    up = defaultUp
    down = defaultDown
    const line = { parts: [], w: 0, h: defaultHeight, from: pos, to: pos, extra: 0, baseline: baseline(defaultHeight), depth: down }
    lines.push(line)
    spaces = gaps = trailing = trailingCount = 0
    pull = undefined
    return line
  }
  let line = next()
  const justified = f.align === 'justify'
  function justify(full: boolean) {
    if (!justified || gaps <= trailingCount || line.parts.some((part) => part.tab)) return
    const free = limit - line.w + trailing
    line.extra = (full ? free : Math.min(0, free)) / (gaps - trailingCount)
  }
  function measureAligned() {
    if (f.align !== 'center' && f.align !== 'right' && line.parts.length < 2) return
    for (const part of line.parts) {
      if (part.tab || part.math || part.citeTargets) continue
      const measured = measureWord(tools, font(f, part.run))(part.run.text)
      line.w += measured - part.w
      part.w = measured
    }
  }
  function end() {
    measureAligned()
    y += line.h
    line = next()
  }
  function raise(above: number, below: number, height: number) {
    if (height <= line.h && above <= up && below <= down) return
    line.h = Math.max(line.h, height)
    up = Math.max(up, above)
    down = Math.max(down, below)
    line.baseline = baseline(line.h)
    line.depth = down
  }
  for (const r of runs) {
    const look = font(f, r),
      measure = measureWord(tools, look),
      [above, below] = lineMetrics(look.family, look.size),
      height = lineOf(f, look.size / pt, look.family) * pt
    let last: Fragment | undefined,
      shade: Partial<DocRun> | undefined
    function add(text: string, w: number, length = text.length) {
      if (last && line.parts[line.parts.length - 1] === last) {
        last.run.text += text
        last.w += w
      } else {
        last = { run: { ...r, text, ...shade }, w }
        line.parts.push(last)
      }
      if (pull) {
        const back = Math.min(pull.tab.w, w * pull.share)
        pull.tab.w -= back
        line.w -= back
      }
      line.w += w
      raise(above, below, height)
      line.to = pos += length
    }
    function tab() {
      let from = tabs.at(lines.length - 1) + line.w
      const stop = tabs.stops.find((v) => v.at * mm > from + 0.5)
      const after = () => (Math.floor((from + 0.5) / tabs.step) + 1) * tabs.step
      let to = stop ? stop.at * mm : after()
      const right = () => tabs.at(lines.length - 1) + limit
      if (to > right() + 1) {
        if (!stop && line.w > 0) {
          end()
          from = tabs.at(lines.length - 1)
          to = after()
        }
        to = Math.max(from, Math.min(to, right()))
      }
      const part: Fragment = { run: { ...r, text: '\t' }, w: to - from, tab: { from: pos } }
      if (stop?.dots) part.tab!.dots = measure('.')
      line.parts.push(part)
      line.w += part.w
      raise(above, below, height)
      line.to = ++pos
      last = undefined
      pull = stop?.align === 'right' || stop?.align === 'center' ? { tab: part, share: stop.align === 'right' ? 1 : 0.5 } : undefined
    }
    if (r.equation) {
      const result = equation(r.equation, false)
      if (result && 'formula' in result) {
        const formula = result.formula, scale = Math.min(look.size / 1000, limit / formula.w), w = scale * formula.w
        if (line.w && line.w + grow(w) > limit + 0.01) end()
        last = { run: r, w, math: { formula, scale, from: pos } }
        line.parts.push(last)
        line.w += w
        line.h = Math.max(line.h, formula.h * scale + 3)
        line.to = ++pos
      } else {
        const fallback = result ? '[Invalid equation]' : '[Equation]'
        const w = measure(fallback)
        if (line.w && line.w + grow(w) > limit) end()
        add(fallback, w, 1)
      }
      continue
    }
    if ((r.citation && cite) || (r.reference && ref)) {
      const parts = r.citation && cite ? cite.inlineParts(r.citation) : undefined
      const text = parts ? parts.map((part) => part.text).join('') : ref!(r.reference!)
      const w = measure(text)
      if (line.w && line.w + grow(w) > limit + 0.01) end()
      add(text, w, 1)
      if (r.reference) last!.target = r.reference.id
      if (parts) {
        let prefix = '', x = 0
        last!.citeTargets = parts.map((part) => {
          prefix += part.text
          const next = measure(prefix), link = { id: 'source-' + part.id, title: part.title, url: part.url, x, w: next - x }
          x = next
          return link
        })
      }
      continue
    }
    // An empty field shows its name. The brackets around it take no room.
    const blank = !literal && r.text.includes('{{')
    let name: DocRun | undefined
    // Keep a measurement and its unit together without modifying the source.
    const tokens = r.text.match(blank
      ? /\f|\n|\t|\{\{(?=[^\{\}\n]+\}\})|(?<=\{\{[^\{\}\n]+)\}\}|[^\S\n\t]+|(?:(?!\{\{|\}\})[^\s-])+-?|-+|./gu
      : /https?:\/\/\S+|\d+(?:[.,]\d+)?[ \u00a0](?:[mkMµ]?(?:Ω|V|A|W|Hz)|°[CF]|mm|cm|km|m|kg|mg|g|ms|s|mL|L|%)[.,;:)]*(?=\s|$)|\f|\n|\t|[^\S\n\t]+|[^\s-]+-?|-+/gu) ?? []
    // Wrap visible publication URLs at path or query boundaries. Keep the
    // complete address and character offsets intact for links and copying.
    const words = !blank && /https?:\/\//.test(r.text)
      ? tokens.flatMap(token =>
          /^https?:/.test(token) ? token.split(/(?<=[^/][/+?&_=-])(?=[^/])/u) : token)
      : tokens
    for (const word of words) {
      if (blank && (word === '{{' || word === '}}') && (word === '}}') === !!name) {
        name = word === '{{' ? { color: '#245481', mark: '#e2eefb' } as DocRun : undefined
        line.parts.push({ run: { ...r, text: '' }, w: 0 })
        line.to = pos += 2
        last = undefined
        continue
      }
      shade = name
      if (word === '\n' || word === '\f') {
        line.to = ++pos
        end()
        if (word === '\f') line.pageBreak = true
        continue
      }
      if (word === '\t') {
        tab()
        continue
      }
      const w = measure(word)
      if (/^\s/.test(word)) {
        add(word, w)
        trailing += w
        spaces += w
        const count = word.split(' ').length - 1
        trailingCount += count
        gaps += count
        continue
      }
      // Word can fit another word into a justified line by narrowing the spaces between words.
      const shrink = justified && !line.parts.some((part) => part.tab) ? spaces * 0.25 : 0
      if (line.w && line.w + grow(w) - shrink > limit + 0.25) {
        justify(true)
        end()
      }
      trailing = trailingCount = 0
      if (w > limit + 0.01)
        for (const char of word) {
          const cw = measure(char)
          if (line.w && line.w + grow(cw) > limit) end()
          add(char, cw)
        }
      else {
        add(word, w)
        if (word.includes(' ')) {
          gaps++
          spaces += measure(' ')
        }
      }
    }
  }
  justify(false)
  measureAligned()
  return lines
}

export class Layout {
  book: Book
  tools: DrawTools
  page: ReturnType<typeof settings>
  references: ReturnType<typeof bookReferences>
  sections = new Map<number, ReturnType<typeof settings>>()
  pageStates: PageState[] = []
  offsets: number[] = []
  frames: Frame[] = []
  pages = new Map<number, Set<number>>()
  ids = new Map<string, number>()
  heads: number[] = []
  chapters: number[] = []
  toc = false
  structure: ReturnType<typeof structure>
  pageReferences = false
  footnotes = new Map<string, { idx: number; n: number; lines: Line[]; h: number }[]>()
  repeated: number[] = []
  // What the filled fields say, for the header and the lines that are only text.
  say: (text: string) => string
  count = 1
  visited = 0
  constructor(book: Book, tools: DrawTools, view: Partial<Book['page']> = {}) {
    this.book = book
    this.tools = tools
    this.references = bookReferences(book)
    this.structure = structure(book)
    this.say = saying(fieldsOf(book))
    this.page = settings({ ...book.page, ...view })
    this.sections.set(-1, this.page)
    let note = 0, section = this.page
    const anchorPages = new Map<string, typeof section>()

    book.blocks.forEach((b, i) => {
      this.ids.set(b.id, i)
      if (b.type === 'break' && b.kind === 'section') {
        section = settings({ ...sectionPage(book.page, b), ...view })
        this.sections.set(i, section)
      }
      anchorPages.set(b.id, section)
      const depth = b.type === 'text' ? level(b.style) : 0
      if (depth) this.heads.push(i)
      if (depth === 1) this.chapters.push(i)
      if (b.type === 'toc') this.toc = true
      if (b.type === 'text' && b.runs.some((r) => r.reference?.format === 'page')) this.pageReferences = true
    })
    book.blocks.forEach((b, i) => {
      if (b.type === 'footnote' && b.on) {
        const f = { ...face(book.styles), size: 9 },
          n = ++note
        const lines = wrap([{ text: n + ' ' }, ...b.runs], f, () => (anchorPages.get(b.on!) ?? this.page).inner, tools, this.references, this.referenceText)
        this.footnotes.set(b.on, [...(this.footnotes.get(b.on) ?? []), { idx: i, n, lines, h: total(lines.map((l) => l.h)) + 6 }])
      }
      if (b.type === 'image' && b.fixed?.repeat) this.repeated.push(i)
    })
    this.flow(0)
    if (this.toc || this.pageReferences) {
      for (let pass = 0; pass < 3; pass++) {
        const before = this.numberedTargets()
        this.flow(0, true)
        if (before === this.numberedTargets()) break
      }
    }
  }
  flow(start: number, all = false, through = start) {
    const { blocks, styles } = this.book,
      t = this.tools
    this.visited = 0
    this.offsets = []
    const init: Cursor = { reserved: 0, p: 0, col: 0, y: this.page.top * mm, section: -1, first: 0, start: this.page.start, counts: [], lists: [], after: 0 }
    this.pageStates[0] = init
    let prev = this.frames[start - 1]?.after ?? init
    for (let i = start; i < blocks.length; i++) {
      const old = this.frames[i],
        b = blocks[i]
      if (!all && i > through && old && JSON.stringify(prev) === JSON.stringify(old.before)) break
      this.visited++
      const c = { ...prev, counts: prev.counts.slice(), lists: prev.lists.slice() },
        boxes: Box[] = [],
        pg = this.sections.get(c.section)!,
        top = pg.top * mm,
        limit = Math.max(top + 10, pg.h - pg.bottom * mm)
      let bottom = limit - c.reserved
      const width = Math.max(10, (pg.inner - (pg.columns - 1) * pg.gap * mm) / pg.columns)
      const left = () => pg.left * mm + c.col * (width + pg.gap * mm)
      const advance = (page = false) => {
        if (page || ++c.col >= pg.columns) {
          c.col = 0
          c.p++
          this.pageStates[c.p] = { section: c.section, first: c.first, start: c.start }
          c.reserved = 0
          bottom = limit
        }
        c.y = top
        c.float = undefined
        c.after = 0
      }
      const fit = (h: number) => {
        if (c.y > top && c.y + h > bottom + 0.01) advance()
      }
      function line(l: Line, f: Face, x: number, y: number, w: number, editable = false, p = c.p) {
        boxes.push({ p, x: x + offset(f, w - l.w), y, w: l.w, h: l.h, line: l, f, editable })
      }
      function label(text: string, f: Face, x: number, y: number, w: number, p = c.p) {
        const l = wrap([{ text }], f, () => 1e8, t)[0]
        line(l, f, x, y, w, false, p)
      }
      const body = face(styles), target = this.structure.targets.get(b.id)
      const caption = ('caption' in b && b.caption) || (b.type !== 'equation' && target?.number) ? targetText(target!) : ''
      const captionFace = face(styles, 'caption')
      const captionLines = (w: number) => caption ? wrap([{ text: caption }], captionFace, () => w, t) : []
      function putCaption(lines: Line[], x: number, y: number, w: number, p = c.p) {
        for (const l of lines) {
          line(l, captionFace, x, y, w, false, p)
          y += l.h
        }
        return y
      }
      if (b.type === 'text') {
        const footnotes = this.footnotes.get(b.id) ?? [],
          reserve = total(footnotes.map((v) => v.h))
        if (reserve && c.y > top && c.y + reserve + lineOf(body) * pt * 2 > bottom) advance(true)
        const f = face(styles, role(b), b.format),
          listMarker = marker(b, f, c.counts, c.lists),
          prefix = b.list ? listMarker : target?.label ?? listMarker
        const own = indents(b, f),
          step = pg.tab * mm,
          indent = own.left * mm,
          start = indent + own.first * mm
        // Words follow a hanging number at the indent, or at the next stop if the number is long. Otherwise after a space.
        let m = 0
        if (prefix && (f.suffix === 'tab' || (f.suffix === 'auto' && own.first < 0))) {
          const end = start + t.measure(prefix, font(f, { text: '' }))
          m = (end <= indent + 0.5 ? Math.min(indent, (f.tabs.find((v) => v.at * mm > end)?.at ?? own.left) * mm) : (f.tabs.find((v) => v.at * mm > end)?.at ?? 0) * mm || (Math.floor(end / step) + 1) * step) - start
        } else if (prefix) m = t.measure(prefix + (f.suffix === 'nothing' ? '' : ' '), font(f, { text: '' }))
        if (f.pageBreak && (c.y > top || c.col)) advance(true)
        c.reserved += reserve
        bottom -= reserve
        const previous = blocks[i - 1]
        const same = previous?.type === 'text' && role(previous) === role(b)
        if (same && face(styles, role(previous), previous.format).contextual) {
          c.y -= c.after
          c.after = 0
        }
        const spacing = () => (c.y === top || (same && f.contextual) ? 0 : Math.max(0, f.before * pt - c.after))
        const float = (y: number) => (c.float && c.y + spacing() + y < c.float.until ? c.float : undefined)
        const inset = (n: number) => (n ? indent : start + m)
        const available = (n: number, y: number) => width - inset(n) - f.right * mm - (float(y)?.width ?? 0)
        const stops = own.first < 0 ? [...f.tabs, { at: own.left }].sort((a, b) => a.at - b.at) : f.tabs
        const flowed = () => wrap(b.runs, f, available, t, this.references, this.referenceText, { stops, step, at: inset })
        let lines = flowed()
        // Additional leading separates baselines on the same page. It is not needed below the last line.
        const fits = (l: Line) => Math.min(l.h, l.baseline + l.depth)
        const first = f.widow && lines[1] && !lines[1].pageBreak ? lines[0].h + fits(lines[1]) : fits(lines[0]),
          height = total(lines.map((l) => l.h))
        const next = blocks[i + 1]
        const need = f.keep && next && next.type !== 'break' ? height + f.after * pt + lineOf(body) * pt * 2 : first
        if (c.y > top && c.y + spacing() + Math.min(need, bottom - top) > bottom) {
          advance()
          lines = flowed()
        }
        c.y += spacing()
        c.after = f.before * pt
        for (const [n, l] of lines.entries()) {
          if (l.pageBreak) advance(true)
          if (f.widow && n === lines.length - 2 && n > 0 && !lines[n + 1].pageBreak && l.h + lines[n + 1].h <= bottom - top && c.y + l.h + fits(lines[n + 1]) > bottom) advance()
          fit(fits(l))
          const fl = c.float && c.y < c.float.until ? c.float : undefined
          const x = left() + inset(n) + (fl?.left ? fl.width : 0),
            w = width - inset(n) - f.right * mm - (fl?.width ?? 0)
          if (!n && prefix) {
            label(prefix, { ...f, align: 'left' }, x - m + offset(f, w - l.w), c.y, m)
            boxes.at(-1)!.prefix = prefix
            boxes.at(-1)!.check = b.list === 'check'
          }
          line(l, f, x, c.y, w, true)
          c.y += l.h
        }
        if (footnotes.length) {
          const end = boxes.at(-1)!
          for (const [i, note] of footnotes.entries())
            label(String(note.n), { ...body, align: 'left', size: 8 }, end.x + end.w + i * 9, end.y, 10, end.p)
        }
        c.after = f.after * pt
        c.y += c.after
      } else if (b.type === 'break') {
        advance(true)
        if (b.kind === 'section') {
          const next = this.sections.get(i)!
          c.start = b.setup?.start ?? c.start + c.p - c.first
          c.first = c.p
          c.section = i
          c.y = next.top * mm
          this.pageStates[c.p] = { section: i, first: c.first, start: c.start }
        }
      } else if (b.type === 'line') {
        fit(14)
        boxes.push({ p: c.p, x: left(), y: c.y + 5, w: width, h: (b.stroke ?? 1) * pt, fill: b.color ?? body.color })
        c.y += 14
      } else if (b.type === 'image') {
        const w = b.width * mm,
          h = (b.height ?? b.width) * mm
        const caps = captionLines(w)
        if (!b.fixed) fit(h + total(caps.map((l) => l.h)))
        const x = b.fixed ? b.fixed.x * mm : left() + offset({ ...body, align: b.wrap ?? b.align ?? 'left' }, width - w),
          along = b.fixed?.from === 'paragraph',
          y = b.fixed ? b.fixed.y * mm + (along ? c.y : 0) : c.y,
          p = b.fixed && !along && !b.fixed.follow ? (b.fixed.page ?? 1) - 1 : c.p
        boxes.push({ x, y, p, w, h, image: b.picture, alt: b.alt, ...(b.crop ? { crop: b.crop } : {}) })
        const captionEnd = putCaption(caps, x, y + h + 3, w, p)
        if (b.fixed?.flow && p === c.p) c.y = Math.max(c.y, y + h)
        if (!b.fixed) {
          const until = caps.length ? Math.max(y + h + 26, captionEnd + 3) : y + h + 8
          if (b.wrap && w + 32 < width) c.float = { until, width: w + 12, left: b.wrap === 'left' }
          else c.y = until
        }
      } else if (b.type === 'table') {
        const cols = grid(b),
          ws = b.widths.map((v) => v * mm),
          margin = b.cellMargins ?? { top: 5 / mm, left: 5 / mm, bottom: 5 / mm, right: 5 / mm },
          pad = { top: margin.top * mm, bottom: margin.bottom * mm, left: margin.left * mm, right: margin.right * mm }
        const programFace = b.program && { ...face(styles, 'code'), font: 'Courier New', size: 8, line: 1.15,
          lineHeight: null, italic: false, color: '#202124', weight: 400 }
        const rows = b.rows.map((row, r) =>
          row.map((cell, k) => {
            const col = cols[r][k],
              w = total(ws.slice(col, col + (cell.span ?? 1))),
              x = total(ws.slice(0, col))
            const base = programFace || body
            const f = { ...base, align: cell.align ?? 'left', weight: !r && b.header ? 700 : base.weight }
            const lines = wrap(cell.runs, f, () => w - pad.left - pad.right, t, this.references, this.referenceText, undefined, b.program)
            return { x, w, cell, lines, f, h: total(lines.map((l) => l.h)) + pad.top + pad.bottom }
          }),
        )
        const heights = rows.map((row, i) => Math.max(b.program ? (i ? 15 : 26) : 16, ...row.map((v) => (v.cell.rows ? v.h / v.cell.rows : v.h))))
        const rowAt = (r: number) => {
          for (const [column, v] of rows[r].entries()) {
            const h = total(heights.slice(r, r + (v.cell.rows ?? 1))),
              x = left() + v.x
            boxes.push({
              p: c.p,
              x,
              y: c.y,
              w: v.w,
              h,
              cell: [r, column],
              fill: v.cell.fill ?? (!r && b.header ? (b.headFill ?? '#eef0f3') : (b.fill ?? '#ffffff')),
              border: b.border ?? '#a0a5ae',
              stroke: b.program && r ? 0 : (b.stroke ?? 0.5) * pt,
            })
            let y = c.y + pad.top + (b.program && !r ? (h - v.h) / 2 : 0)
            for (const l of v.lines) {
              line(l, v.f, x + pad.left, y, v.w - pad.left - pad.right)
              y += l.h
            }
          }
          if (b.program && r) {
            const w = total(ws), stroke = (b.stroke ?? 0.5) * pt, fill = b.border ?? '#d5d5dc'
            for (const edge of [0, ws[0], w])
              boxes.push({ p: c.p, x: left() + edge - stroke / 2, y: c.y, w: stroke, h: heights[r], fill })
          }
          c.y += heights[r]
        }
        const closeListing = () => {
          if (!b.program) return
          const h = (b.stroke ?? 0.5) * pt
          boxes.push({ p: c.p, x: left(), y: c.y - h / 2, w: total(ws), h, fill: b.border ?? '#d5d5dc' })
        }
        const caps = captionLines(total(ws))
        if (caps.length) {
          fit(total(caps.map((l) => l.h)) + total(heights.slice(0, b.header ? 2 : 1)))
          c.y = putCaption(caps, left(), c.y, total(ws)) + 4
        }
        for (let r = 0; r < rows.length; r++) {
          // Keep a short tail (often just the closing brace) with the preceding lines.
          const together = !b.program ? 1 : r === 0 && rows.length <= 7 ? rows.length : (!r || r === rows.length - 4) ? 4 : 1
          const group = Math.max(together, !r && b.header ? 2 : 1, ...rows[r].map((v) => v.cell.rows ?? 1))
          if (c.y > top && c.y + total(heights.slice(r, r + group)) > bottom) {
            if (r) closeListing()
            advance()
            if (r && b.header) rowAt(0)
          }
          rowAt(r)
        }
        closeListing()
        if (!b.cellMargins || b.program) c.y += 8
      } else if (b.type === 'signature') {
        const h = (b.space ?? 17) * mm + 76,
          w = width / b.signers.length,
          f = { ...body, align: 'center' as const }
        fit(h)
        b.signers.forEach((s, k) => {
          const x = left() + w * k
          label(this.say([s.place, s.date].filter(Boolean).join(', ')), f, x, c.y, w)
          label(this.say(s.role ?? ''), f, x, c.y + 22, w)
          boxes.push({ p: c.p, x: x + w * 0.1, y: c.y + h - 30, w: w * 0.8, h: 0.8, fill: f.color })
          label(this.say(s.name ?? ''), f, x, c.y + h - 27, w)
        })
        c.y += h
      } else if (b.type === 'equation') {
        const result = equation(b.latex, true)
        const n = target?.number, caps = captionLines(width)
        if (result && 'formula' in result) {
          const formula = result.formula
          const scale = Math.min(body.size * pt / 1000, Math.max(4, width - (n ? 60 : 0)) / formula.w)
          const w = formula.w * scale, h = formula.h * scale
          fit(h + 16 + total(caps.map((l) => l.h)))
          boxes.push({ p: c.p, x: left() + (width - w) / 2, y: c.y + 8, w, h, math: { formula, scale, color: body.color }, alt: b.latex })
          if (n) label('(' + n + ')', { ...body, align: 'right' }, left(), c.y + (h - lineOf(body) * pt) / 2 + 8, width)
          c.y = putCaption(caps, left(), c.y + h + 16, width)
        } else {
          fit(24)
          label(result ? '[Invalid equation]' : '[Equation]', { ...body, align: 'center' }, left(), c.y, width)
          c.y += 24
        }
      } else if (b.type === 'bibliography') {
        const entryFace = bibliographyFace(this.book, this.references.entries.length)
        const indent = entryFace.left * mm
        for (const entry of this.references.entries) {
          const source = { id: 'source-' + entry.source.id, title: entry.source.title, url: entry.url }
          const inset = (n: number) => n || entry.marker ? indent : 0
          const lines = wrap(entry.runs, entryFace, n => width - inset(n), t)
          c.y += entryFace.before * pt
          fit(lines[0].h + (lines[1]?.h ?? 0))
          for (const [n, l] of lines.entries()) {
            fit(l.h)
            if (!n && entry.marker) {
              label(entry.marker, entryFace, left(), c.y, indent)
              boxes.at(-1)!.source = source
            }
            line(l, entryFace, left() + inset(n), c.y, width - inset(n))
            boxes.at(-1)!.source = source
            if (!n) boxes.at(-1)!.anchor = source.id
            c.y += l.h
          }
          c.y += entryFace.after * pt
        }
      } else if (b.type === 'toc') {
        const kind = b.list === 'figures' ? 'image' : b.list === 'tables' ? 'table' : 'heading'
        const entryFace = contentsFace(styles)
        for (const [id, entry] of this.structure.targets) {
          if (entry.kind !== kind || entry.depth > (b.depth ?? 4) || (kind !== 'heading' && !entry.title && !entry.label)) continue
          const x = (entry.depth - 1) * 16
          c.y += entryFace.before * pt
          const ls = wrap([{ text: targetText(entry) }], entryFace, () => width - (b.list || b.dots ? 48 : 40) - x, t)
          fit(total(ls.map((l) => l.h)))
          const number = this.pageNumber(this.frames[entry.index]?.page ?? 0)
          const last = ls.at(-1)!
          const baseline = c.y + total(ls.slice(0, -1).map(l => l.h))
          if (number) {
            label(number, { ...entryFace, align: 'right' }, left(), baseline, width)
            boxes.at(-1)!.target = id
          }
          if (number && b.dots) {
            const dotWidth = t.measure('.', font(entryFace, { text: '.' }))
            const dots = dotWidth ? Math.max(0, Math.min(400, Math.floor((width - x - last.w - boxes.at(-1)!.w - 10) / dotWidth))) : 0
            if (dots) label('.'.repeat(dots), entryFace, left() + x + last.w + 5, baseline, width)
          }
          for (const l of ls) {
            line(l, entryFace, left() + x, c.y, width - (b.list || b.dots ? 48 : 40) - x)
            boxes.at(-1)!.target = id
            c.y += l.h
          }
          c.y += entryFace.after * pt
        }
      } else if (b.type === 'footnote' && (!b.on || !this.ids.has(b.on))) {
        const f = { ...body, size: 9 },
          ls = wrap(b.runs, f, () => width, t, this.references, this.referenceText)
        fit(total(ls.map((l) => l.h)) + 7)
        c.y += 7
        for (const l of ls) {
          line(l, f, left(), c.y, width)
          c.y += l.h
        }
      }
      if (b.type !== 'text') c.after = 0
      if (old) for (let j = old.page; j <= old.last; j++) this.pages.get(j)?.delete(i)
      const page = boxes[0]?.p ?? c.p,
        last = boxes.at(-1)?.p ?? page
      for (let j = page; j <= last; j++) {
        let set = this.pages.get(j)
        if (!set) this.pages.set(j, (set = new Set()))
        set.add(i)
      }
      this.frames[i] = { before: prev, after: c, boxes, page, last }
      prev = c
    }
    this.count = (this.frames.at(-1)?.after.p ?? 0) + 1
    // Notes live on the reference page even if their items are at the end of the file.
    if (this.footnotes.size) {
      const ends = new Map<number, number>()
      for (const [id, notes] of this.footnotes) {
        const idx = this.ids.get(id)
        if (idx === undefined) continue
        const p = this.frames[idx].last
        for (const note of notes) {
          const frame = this.frames[note.idx],
            pg = this.pageAt(p),
            x = pg.left * mm,
            limit = Math.max(pg.top * mm + 10, pg.h - pg.bottom * mm)
          this.pages.get(frame.page)?.delete(note.idx)
          this.pages.get(p)?.add(note.idx)
          frame.page = frame.last = p
          let y = (ends.get(p) ?? limit) - note.h
          ends.set(p, y)
          frame.boxes = [{ p, x, y, w: 80, h: 0.6, fill: '#626262' }]
          y += 4
          for (const line of note.lines) {
            frame.boxes.push({ p, x, y, w: line.w, h: line.h, line, f: { ...face(styles), size: 9 } })
            y += line.h
          }
        }
      }
    }
  }
  numberedTargets() {
    return [...this.structure.targets.values()].map((target) => this.pageNumber(this.frames[target.index]?.page ?? 0)).join('/')
  }
  referenceText = (reference: CrossReference) => {
    const target = this.structure.targets.get(reference.id)
    if (!target) return '[Missing reference]'
    if (reference.format === 'page') return this.pageNumber(this.frames[target.index]?.page ?? 0) || '[Unnumbered page]'
    if (reference.format === 'title') return target.title || target.label || '[Untitled]'
    return target.label || target.title || '[Untitled]'
  }
  pageOffset(p: number) {
    if (!this.offsets.length) {
      this.offsets.push(0)
      for (let i = 0; i < this.count; i++) this.offsets.push(this.offsets[i] + this.pageAt(i).h)
    }
    return this.offsets[p]
  }
  pageAt(p: number) {
    return this.sections.get(this.pageStates[p]?.section ?? -1)!
  }
  pageNumber(p: number) {
    const pg = this.pageAt(p), state = this.pageStates[p]
    return pg.showNumbers ? number((state?.start ?? pg.start) + p - (state?.first ?? 0), pg.numbers) : ''
  }
  chapter(p: number) {
    let low = 0, high = this.chapters.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.frames[this.chapters[middle]].page <= p) low = middle + 1
      else high = middle
    }
    return low ? words(this.book.blocks[this.chapters[low - 1]]) : ''
  }
  band(p: number) {
    const pg = this.pageAt(p),
      first = p === this.pageStates[p]?.first && pg.differentFirst,
      out: Box[] = []
    for (const [band, foot] of [
      [first ? pg.firstHeader : pg.header, false],
      [first ? pg.firstFooter : pg.footer, true],
    ] as const) {
      if (!band) continue
      for (const align of ['left', 'center', 'right'] as const) {
        const text = band[align] && this.say(band[align]).replace(/\{(page|pages|chapter)\}/g, (_, field) =>
          field === 'chapter' ? this.chapter(p) : !pg.showNumbers ? '' : field === 'page' ? this.pageNumber(p) : String(this.count),
        )
        if (!text) continue
        const f = face(this.book.styles, 'body', {
          size: band.size ?? 9,
          align,
          ...(band.font ? { font: band.font } : {}),
          color: band.color ?? '#535964',
        })
        const lines = wrap([{ text }], f, () => pg.inner, this.tools)
        let y = foot ? pg.h - (band.distance ?? 12.7) * mm - total(lines.map((l) => l.h)) : (band.distance ?? 12.7) * mm
        for (const l of lines) {
          out.push({ p, x: pg.left * mm + offset(f, pg.inner - l.w), y, w: l.w, h: l.h, line: l, f })
          y += l.h
        }
      }
    }
    return out
  }
  boxes(p: number, skipText = false) {
    const out = this.band(p)
    for (const i of new Set([...(this.pages.get(p) ?? []), ...this.repeated]))
      for (const box of this.frames[i].boxes)
        if ((box.p === p || this.repeated.includes(i)) && (!skipText || (!box.editable && !box.prefix))) out.push(box)
    return out
  }
}

export function svgBox(b: Box, t: DrawTools) {
  const { x, y, w, h } = b,
    rect = 'x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"'
  if (b.math) return '<g aria-label="' + e(b.alt) + '">' + formulaSvg(b.math.formula, x, y, b.math.scale, b.math.color) + '</g>'
  if (b.image) {
    const src = t.picture(b.image)
    if (!src) return ''
    const { left = 0, right = 0, top = 0, bottom = 0 } = b.crop ?? {}
    const cut = Math.max(left, right, top, bottom) > 0,
      iw = w / (1 - left - right),
      ih = h / (1 - top - bottom)
    const at = (dx: number, dy: number) =>
      '<image x="' + (dx - left * iw) + '" y="' + (dy - top * ih) + '" width="' + iw + '" height="' + ih + '" href="' + e(src) +
      '" preserveAspectRatio="none"><title>' + e(b.alt) + '</title></image>'
    return cut ? '<svg ' + rect + ' viewBox="0 0 ' + w + ' ' + h + '" overflow="hidden" preserveAspectRatio="none">' + at(0, 0) + '</svg>' : at(x, y)
  }
  if (!b.line || !b.f)
    return (
      '<rect ' + rect + ' fill="' + e(b.fill) + '" stroke="' + e(b.border ?? 'none') + '" stroke-width="' + (b.stroke ?? 0) + '"/>'
    )
  const f = b.f,
    extra = b.line.extra
  let at = x
  return b.line.parts
    .map(({ run: r, w, math, tab }) => {
      if (math) {
        const svg = formulaSvg(math.formula, at, y + (h - math.formula.h * math.scale) / 2, math.scale, r.color ?? f.color)
        at += w
        return svg
      }
      const l = font(f, r),
        fontFace = t.font(l),
        size = l.size
      if (tab) {
        const base = y + b.line!.baseline,
          color = e(r.color ?? f.color),
          from = at
        at += w
        const dots = tab.dots ? Math.floor((w - size * 0.3) / tab.dots) : 0
        return (
          (r.mark ? '<rect x="' + from + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + e(r.mark) + '"/>' : '') +
          (r.underline ? '<rect x="' + from + '" y="' + (base + size * 0.09) + '" width="' + w + '" height="' + size * 0.055 + '" fill="' + color + '"/>' : '') +
          (dots > 0
            ? '<text x="' + (from + w - size * 0.15 - dots * tab.dots!) + '" y="' + base + '" font-family="' + e(fontFace.family) + '" font-size="' + size +
              '" fill="' + color + '">' + '.'.repeat(Math.min(400, dots)) + '</text>'
            : '')
        )
      }
      const advance = w + extra * (r.text.split(' ').length - 1)
      const mark = r.mark ? '<rect x="' + at + '" y="' + y + '" width="' + advance + '" height="' + h + '" fill="' + e(r.mark) + '"/>' : ''
      const style = (r.underline || r.link ? 'underline ' : '') + (r.strike ? 'line-through' : '')
      // The PNG renderer ignores SVG word-spacing. Preserve the layout's
      // actual word positions, including compressed spaces and mixed styles.
      let content = e(r.text)
      if (extra && r.text.includes(' ')) {
        const measure = measureWord(t, l)
        let x = at
        content = Array.from(r.text.matchAll(/ +|[^ ]+/gu), ([part]) => {
          const start = x
          x += measure(part) + (part[0] === ' ' ? part.length * extra : 0)
          return '<tspan x="' + start + '">' + e(part) + '</tspan>'
        }).join('')
      }
      const text =
        '<text xml:space="preserve" x="' +
        at +
        '" y="' +
        (y + b.line!.baseline + size * (r.up === 'super' ? -0.65 : r.up === 'sub' ? 0.47 : 0)) +
        '" font-family="' +
        e(fontFace.family) +
        '" font-weight="' +
        fontFace.weight +
        '" font-size="' +
        size +
        '" font-style="' +
        (l.italic ? 'italic' : 'normal') +
        '" fill="' +
        e(r.color ?? (r.link ? '#155ab2' : f.color)) +
        '" text-decoration="' +
        (style.trim() || 'none') +
        '">' +
        content +
        '</text>'
      at += advance
      return mark + (t.links ? link(r.link, text) : text)
    })
    .join('')
}
// Keep the click area for each separate source identical on screen and in PDF.
export function sourceLinks(b: Box) {
  const links: (SourceTarget & { x: number; y: number; w: number; h: number })[] = []
  if (b.source?.url) links.push({ ...b.source, x: b.x, y: b.y, w: b.w, h: b.h })
  let x = b.x
  for (const part of b.line?.parts ?? []) {
    for (const entry of part.citeTargets ?? []) links.push({ ...entry, x: x + entry.x, y: b.y, h: b.h })
    x += part.w + (b.line?.extra ?? 0) * (part.run.text.split(' ').length - 1)
  }
  return links
}
function navigation(layout: Layout, p: number, boxes: Box[]): NonNullable<Drawing['navigation']> {
  const anchors: NonNullable<Drawing['navigation']>['anchors'] = []
  const links: NonNullable<Drawing['navigation']>['links'] = []
  for (const i of layout.pages.get(p) ?? []) {
    const frame = layout.frames[i], block = layout.book.blocks[i], target = layout.structure.targets.get(block.id)
    if (!target || frame.page !== p || !frame.boxes.length) continue
    const box = frame.boxes[0]
    anchors.push({ id: block.id, x: box.x, y: box.y,
      ...(target.kind === 'heading' ? { title: targetText(target), depth: target.depth } : {}) })
  }
  for (const b of boxes) {
    if (b.anchor) anchors.push({ id: b.anchor, x: b.x, y: b.y })
    if (b.target) links.push({ id: b.target, x: b.x, y: b.y, w: b.w, h: b.h })
    links.push(...sourceLinks(b))
    let x = b.x
    for (const part of b.line?.parts ?? []) {
      const id = part.target ?? (part.run.link?.startsWith('#') ? part.run.link.slice(1) : undefined)
      const w = part.w + (b.line?.extra ?? 0) * (part.run.text.split(' ').length - 1)
      if (id) links.push({ id, x, y: b.y, w, h: b.h })
      x += w
    }
  }
  return { anchors, links }
}

export function drawPage(layout: Layout, p: number): Drawing {
  const { w, h } = layout.pageAt(p), boxes = layout.boxes(p)
  return {
    w,
    h,
    navigation: layout.tools.links ? navigation(layout, p, boxes) : undefined,
    svg:
      '<svg viewBox="0 0 ' + w + ' ' + h +
      '" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/>' +
      boxes.map((b) => svgBox(b, layout.tools)).join('') + '</svg>',
  }
}
