import { DOMParser as Parser, Fragment, Schema, Slice, type Mark, type MarkSpec, type Node as PMNode } from 'prosemirror-model'
import { AllSelection, EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import { baseKeymap, toggleMark } from 'prosemirror-commands'
import { keymap } from 'prosemirror-keymap'
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
import type { WorkFile } from '../../work/file'
import { between, many, newId, slot, type Edit, type Item } from '../../work/model'
import { tools } from '../../work/draw'
import { shares } from '../../work/kind'
import { pastedBlock } from '../../work/clipboard-block'
import { adopt } from './host'
import { setFine } from '../../work/desk'
import { toast } from '../../work/parts'
import { cleanName, fieldsOf, fillFields, guessFields, makeField, putWords, sameName, spots, type Field } from './fields'
import { crossReference, latex, level, mm, pt, sectionPage, settings, split, words, type Block, type Book, type CrossReference, type DocRun, type Face, type Style, type TextBlock } from './data'
import { citation, copiedSource, type Citation, type SourceFields } from './sources'
import { equation, formulaSvg, prepareEquations } from './equations'
import { Layout, font, type Line } from './layout'

// Some Linux WebKit builds round glyphs to full pixels before the page transform.
// Keep the layout's line breaks and correct only the displayed text advances.
let pen: CanvasRenderingContext2D | undefined
let roundsGlyphs: boolean | undefined
const advances = new WeakMap<Line, number>()
function lineSpacing(line: Line, face: Face, layout: Layout) {
  if (roundsGlyphs === false) return 0
  if (!pen) {
    pen = document.createElement('canvas').getContext('2d')!
    pen.font = '13.25px monospace'
    roundsGlyphs = Number.isInteger(pen.measureText('i').width) && Number.isInteger(pen.measureText('W').width)
    if (!roundsGlyphs) return 0
  }
  const cached = advances.get(line)
  if (cached !== undefined) return cached
  let delta = 0, count = 0
  for (const part of line.parts) {
    if (part.tab || part.math || part.target || part.citeTargets || /[\p{Mark}\u200d]/u.test(part.run.text)) return 0
    const look = font(face, part.run)
    const { family, weight } = layout.tools.font(look)
    pen.font = `${look.italic ? 'italic ' : ''}${weight} ${look.size}px ${family}`
    delta += part.w - pen.measureText(part.run.text).width
    count += Array.from(part.run.text).length
  }
  const spacing = count && Math.abs(delta) > 0.5 ? delta / count : 0
  advances.set(line, spacing)
  return spacing
}

const marks: Record<string, MarkSpec> = {}
for (const [name, tag] of Object.entries({ bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' })) {
  marks[name] = {
    parseDOM: [
      { tag },
      ...(name === 'bold'
        ? [{ tag: 'b' }, { style: 'font-weight=bold' }, { style: 'font-weight=700' }]
        : name === 'italic'
          ? [{ tag: 'i' }, { style: 'font-style=italic' }]
          : []),
    ],
    toDOM: () => [tag, 0],
  }
}
for (const name of ['font', 'size', 'mark', 'color', 'link', 'up']) {
  marks[name] = {
    attrs: { value: {} },
    toDOM: (m) => {
      const v = m.attrs.value
      return [
        'span',
        {
          style:
            name === 'font'
              ? 'font-family:' + JSON.stringify(v)
              : name === 'size'
                ? 'font-size:' + Number(v) * pt + 'px'
                : name === 'link'
                  ? 'color:#155ab2;text-decoration:underline'
                  : name === 'up'
                    ? 'vertical-align:' + v + ';font-size:70%'
                    : (name === 'mark' ? 'background-color:' : 'color:') + v,
        },
        0,
      ]
    },
  }
}
marks.link.parseDOM = [
  {
    tag: 'a[href]',
    getAttrs: (el) => (/^(https?:|mailto:|#)/.test(el.getAttribute('href') ?? '') ? { value: el.getAttribute('href') } : false),
  },
]
marks.field = { attrs: { value: {} }, toDOM: (m) => ['span', { class: 'doc-filled', 'data-field': m.attrs.value }, 0] }
const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: {
      attrs: { id: { default: null }, style: { default: null }, list: { default: null }, object: { default: false } },
      content: 'inline*',
      toDOM: () => ['p', 0],
      parseDOM: [
        ...[1, 2, 3, 4].map((d) => ({ tag: 'h' + d, attrs: { style: 'heading' + d } })),
        { tag: 'blockquote', attrs: { style: 'quote' } },
        { tag: 'pre', attrs: { style: 'code' } },
        { tag: 'li', attrs: { list: 'bullet' } },
        { tag: 'p' },
        { tag: 'div' },
      ],
    },
    text: { inline: true, group: 'inline' },
    reference: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: false,
      attrs: { value: {} },
      leafText: () => '\uFFFC',
      toDOM: (n) => ['span', { class: 'doc-citation', 'data-doc-reference': JSON.stringify(n.attrs.value) }],
      parseDOM: [{
        tag: 'span[data-doc-reference]',
        getAttrs: (el) => {
          try {
            const value = crossReference.safeParse(JSON.parse(el.getAttribute('data-doc-reference') ?? ''))
            return value.success ? { value: value.data } : false
          } catch {
            return false
          }
        },
      }],
    },
    equation: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: false,
      attrs: { value: {} },
      leafText: () => '\uFFFC',
      toDOM: (n) => ['span', { class: 'doc-inline-equation', 'data-doc-equation': n.attrs.value }],
      parseDOM: [{
        tag: 'span[data-doc-equation]',
        getAttrs: (el) => {
          const value = latex.safeParse(el.getAttribute('data-doc-equation'))
          return value.success ? { value: value.data } : false
        },
      }],
    },
    citation: {
      inline: true,
      group: 'inline',
      atom: true,
      selectable: false,
      marks: '',
      attrs: { value: {}, sources: { default: [] } },
      leafText: () => '\uFFFC',
      toDOM: (n) => ['span', {
        class: 'doc-citation', 'data-doc-citation': JSON.stringify(n.attrs.value),
        'data-doc-sources': n.attrs.sources.length ? JSON.stringify(n.attrs.sources) : undefined,
      }],
      parseDOM: [{
        tag: 'span[data-doc-citation]',
        getAttrs: (el) => {
          try {
            const value = citation.safeParse(JSON.parse(el.getAttribute('data-doc-citation') ?? ''))
            if (!value.success) return false
            const raw = el.getAttribute('data-doc-sources') ?? ''
            const records: unknown = raw && raw.length < 400_000 ? JSON.parse(raw) : []
            const sources = Array.isArray(records) ? records.slice(0, 30).flatMap((record) => {
              const parsed = copiedSource.safeParse(record)
              return parsed.success && value.data.sources.some(({ id }) => id === parsed.data.id) ? [parsed.data] : []
            }) : []
            return { value: value.data, sources }
          } catch {
            return false
          }
        },
      }],
    },
  },
  marks,
})
function node(b: Block) {
  const content =
    b.type === 'text'
      ? b.runs.flatMap(({ text, citation, equation, reference, ...fields }) =>
          citation ? [schema.nodes.citation.create({ value: citation })] : reference ? [schema.nodes.reference.create({ value: reference })] : equation ? [schema.nodes.equation.create({ value: equation })] : text
            ? [
                schema.text(
                  text,
                  Object.entries(fields).flatMap(([k, v]) => (v ? [schema.marks[k].create({ value: v })] : [])),
                ),
              ]
            : [],
        )
      : []
  return schema.node('paragraph', { id: b.id, style: b.style ?? null, list: b.list ?? null, object: b.type !== 'text' }, content)
}
function runs(n: PMNode) {
  const out: DocRun[] = []
  n.forEach((v) => out.push(v.type === schema.nodes.citation
    ? { text: '\uFFFC', citation: v.attrs.value }
    : v.type === schema.nodes.reference ? { text: '\uFFFC', reference: v.attrs.value }
    : v.type === schema.nodes.equation ? { text: '\uFFFC', equation: v.attrs.value }
    : { text: v.text!, ...Object.fromEntries(v.marks.map((m) => [m.type.name, m.attrs.value ?? true])) }))

  return out
}
const fillEmpty = (list: DocRun[], s: { from: number; to: number; name: string }) => putWords(list, s.from, s.to, '{{' + s.name + '}}')
const wordCount = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’–-][\p{L}\p{N}]+)*/gu)?.length ?? 0
const count = (b: Block) => wordCount(b.type === 'image' || b.type === 'equation' ? b.caption ?? '' : words(b)) +
  (b.type === 'table' ? wordCount(b.caption ?? '') : 0)
const loc = (doc: PMNode, id: string, offset = 0) => {
  let at = 0
  for (let i = 0; i < doc.childCount; i++) {
    const n = doc.child(i)
    if (n.attrs.id === id) return at + 1 + Math.min(n.content.size, Math.max(0, offset))
    at += n.nodeSize
  }
  return 1
}
// Where the caret stands, and for marked words also where they begin. It holds when the pages around it are made again.
type Spot = { id: string; offset: number; from?: { id: string; offset: number }; all?: boolean }
const position = ({ doc, selection: { $head, $anchor, empty }, selection }: EditorState): Spot =>
  selection instanceof AllSelection
    ? { id: doc.firstChild!.attrs.id, offset: 0, all: true }
    : {
        id: $head.parent.attrs.id,
        offset: $head.parentOffset,
        ...(!empty && { from: { id: $anchor.parent.attrs.id, offset: $anchor.parentOffset } }),
      }
// The look of what is typed or marked. With everything marked it is that of the first words.
export function marksOf({ doc, storedMarks, selection }: EditorState) {
  if (storedMarks) return storedMarks
  if (!(selection instanceof AllSelection)) return selection.$from.marks()
  let at = -1
  doc.forEach((n, pos) => at < 0 && n.content.size && !n.attrs.object && (at = pos + 1))
  return at < 0 ? [] : doc.resolve(at).marks()
}
export type Actions = { redraw: () => void; select: (ids: string[]) => void; menu: (type: string) => void }
// What is pasted may say with its style that it is bold. A paragraph on the page may not: a heading is
// drawn bold, and a browser extension that touches it must not turn that into typed text.
const pastedParser = Parser.fromSchema(schema)
const typedParser = new Parser(
  schema,
  pastedParser.rules.filter((r) => !('style' in r && r.style)),
)
export class Prose {
  file: WorkFile
  actions: Actions
  layout!: Layout
  view: EditorView
  scroll: HTMLElement
  book!: Book
  // Keep one ProseMirror document. The DOM view projects only its visible child range.
  full!: PMNode
  start = 0
  end = 0
  page = 0
  zoom = 1
  mobile = false
  total = 0
  current = ''
  annotations = new Map<string, Item[]>()
  // The parts to fill in, in the order of the text.
  fields: Field[] = []
  private off: (() => void)[] = []
  private modified = new Set<string>()
  private local = false
  private queued = false
  private raf = 0
  private cache = new WeakMap<Block, PMNode>()
  get selectedWords() {
    const { doc, selection } = this.view.state
    return selection.empty || this.current !== position(this.view.state).id ? 0 : wordCount(doc.textBetween(selection.from, selection.to, ' ', (n) =>
      n.type === schema.nodes.citation ? this.layout.references.inline(n.attrs.value) :
        n.type === schema.nodes.reference ? this.layout.referenceText(n.attrs.value) : '',
    ))
  }
  get readingMinutes() {
    return Math.ceil(this.total / 220)
  }
  // How many pages stand next to each other. Zoomed out, as many as the window holds.
  across = 1
  get gap() {
    return this.mobile ? 0 : this.across === 1 ? 20 : this.zoom < 0.3 ? 90 : 48
  }
  private fitting() {
    if (this.mobile || this.zoom > 0.75) return 1
    const gap = this.zoom < 0.3 ? 90 : 48
    return Math.max(1, Math.min(this.layout.count, Math.floor(((this.scroll.clientWidth - 24) / this.zoom + gap) / (this.paperWidth + gap))))
  }
  get stride() {
    return this.layout.page.h + this.gap
  }
  get section() {
    const index = this.layout.ids.get(this.current)
    const start = index === undefined ? -1 : this.layout.frames[index].after.section
    const item = this.book.blocks[start]
    const block = item?.type === 'break' ? item : undefined
    return { block, page: settings(sectionPage(this.book.page, block)) }
  }
  get paperWidth() {
    return Math.max(...[...this.layout.sections.values()].map((page) => page.w))
  }
  // Where each row of pages begins, for a document with more than one size of paper.
  private rows: { of?: number[]; across: number; gap: number; tops: number[] } = { across: 1, gap: 0, tops: [0] }
  private rowTop(row: number) {
    const { layout: l, across, gap } = this
    if (l.sections.size === 1) return row * this.stride
    if (across === 1) return l.pageOffset(row) + row * gap
    l.pageOffset(0)
    if (this.rows.of !== l.offsets || this.rows.across !== across || this.rows.gap !== gap) {
      const tops = [0]
      for (let p = 0; p < l.count; p += across) {
        let h = 0
        for (let i = p; i < Math.min(l.count, p + across); i++) h = Math.max(h, l.pageAt(i).h)
        tops.push(tops[tops.length - 1] + h + gap)
      }
      this.rows = { of: l.offsets, across, gap, tops }
    }
    return this.rows.tops[Math.min(row, this.rows.tops.length - 1)]
  }
  place(p: number) {
    const { across } = this
    if (across === 1) return { x: 0, y: this.rowTop(p) }
    return {
      x: (p % across) * (this.paperWidth + this.gap) + (this.paperWidth - this.layout.pageAt(p).w) / 2,
      y: this.rowTop(Math.floor(p / across)),
    }
  }
  get width() {
    return this.across * (this.paperWidth + this.gap) - this.gap
  }
  get height() {
    return this.rowTop(Math.ceil(this.layout.count / this.across)) - this.gap
  }
  // The page at a height, or the first one of its row.
  pageAt(y: number) {
    let low = 0, high = Math.ceil(this.layout.count / this.across)
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (this.rowTop(mid) <= y) low = mid
      else high = mid
    }
    return low * this.across
  }
  get visibleStart() {
    return Math.max(0, this.across === 1 ? this.page - 1 : this.pageAt(this.scroll.scrollTop / this.zoom))
  }
  get visibleEnd() {
    return Math.min(this.layout.count, this.pageAt((this.scroll.scrollTop + this.scroll.clientHeight) / this.zoom) + 2 * this.across)
  }
  // The pages that can be seen, for the line below the paper.
  get seen() {
    if (this.across === 1) return [this.page, this.page]
    const { scrollTop, clientHeight } = this.scroll
    return [this.pageAt((scrollTop + 40) / this.zoom), Math.min(this.layout.count, this.pageAt((scrollTop + clientHeight - 60) / this.zoom) + this.across) - 1]
  }
  get item() {
    return this.file.get(this.current) as Block | undefined
  }
  constructor(file: WorkFile, host: HTMLElement, scroll: HTMLElement, actions: Actions) {
    this.file = file
    this.scroll = scroll
    this.actions = actions
    this.mobile = scroll.clientWidth < 550
    this.refresh()
    this.range()
    this.view = new EditorView(host, {
      state: this.state(),
      attributes: {
        'aria-label': 'Document text',
        role: 'textbox',
        'aria-multiline': 'true',
        spellcheck: 'true',
        lang: this.layout.page.language,
      },
      editable: () => !file.readOnly,
      decorations: (s) => this.decorate(s.doc),
      dispatchTransaction: (tr) => this.dispatch(tr),
      handleKeyDown: (_, e) => this.key(e),
      handlePaste: (_, e, slice) => this.paste(e, slice),
      handleClick: (view, pos, e) => {
        if (!(e.target as Element).closest?.('.doc-field')) return false
        const spot = this.spotAt(view.state.doc, pos, true)
        if (!spot || spot.value) return false
        view.dispatch(view.state.tr.setSelection(this.pick(view.state.doc, spot.start, spot.end)))
        return true
      },
      domParser: typedParser,
      clipboardParser: pastedParser,
      transformCopied: (slice) => this.copy(slice),
      clipboardTextSerializer: (slice) => slice.content.textBetween(0, slice.content.size, '\n', (n) =>
        n.type === schema.nodes.citation ? this.layout.references.inline(n.attrs.value) : n.type === schema.nodes.equation ? '$' + n.attrs.value + '$' :
          n.type === schema.nodes.reference ? this.layout.referenceText(n.attrs.value) : '',
      ),
      handleDrop: (_, e) => {
        const f = e.dataTransfer?.files[0]
        if (f?.type.startsWith('image/')) {
          void this.image(f)
          return true
        }
        return false
      },
      handleScrollToSelection: () => true,
    })
    this.current = position(this.view.state).id
    this.scroll.addEventListener('scroll', this.onScroll)
  }
  destroy() {
    cancelAnimationFrame(this.raf)
    this.scroll.removeEventListener('scroll', this.onScroll)
    this.off.forEach((f) => f())
    this.view.destroy()
  }
  private build() {
    const page = this.mobile
      ? {
          paper: 'custom' as const,
          landscape: false,
          width: Math.max(250, this.scroll.clientWidth) / mm,
          height: 280,
          columns: 1,
          left: 5,
          right: 5,
          top: 0,
          bottom: 0,
          header: undefined,
          footer: undefined,
          firstHeader: undefined,
          firstFooter: undefined,
        }
      : {}
    this.layout = new Layout(
      this.book,
      tools((id) => this.file.picture(id)),
      page,
    )
    const layout = this.layout
    void prepareEquations(this.book.blocks)?.then(() => {
      if (this.layout === layout && !this.view.isDestroyed) {
        this.build()
        this.update()
      }
    })
  }
  // The zoom the person picked. Without one the page fits the window.
  chosen = 0
  resize() {
    const width = this.scroll.clientWidth
    const mobile = width < 550
    const rebuild = mobile !== this.mobile || (mobile && Math.abs(this.layout.page.w - width) > 1)
    this.mobile = mobile
    if (rebuild) this.build()
    this.look(mobile ? 1 : this.chosen || this.fit)
  }
  get fit() {
    return Math.min(1, (this.scroll.clientWidth - 44) / this.paperWidth)
  }
  // Another size of the paper, while the given point of the window stays on the same words.
  look(zoom: number, at?: { x: number; y: number }) {
    const { scroll } = this,
      stack = scroll.querySelector<HTMLElement>('.doc-stack'),
      top = !at && scroll.scrollTop < 30
    const spot = at ?? { x: scroll.clientWidth / 2, y: 0 }
    const away = () => {
      const a = scroll.getBoundingClientRect(),
        b = stack!.getBoundingClientRect()
      return { x: a.left + spot.x - b.left, y: a.top + spot.y - b.top }
    }
    let hold: { p: number; x: number; y: number } | undefined
    if (stack && !top) {
      const from = away(),
        x = from.x / this.zoom,
        y = from.y / this.zoom
      const column = Math.max(0, Math.min(this.across - 1, Math.floor(x / (this.paperWidth + this.gap))))
      const p = Math.min(this.layout.count - 1, this.pageAt(y) + column),
        page = this.place(p)
      hold = { p, x: x - page.x, y: y - page.y }
    }
    this.zoom = zoom
    this.across = this.fitting()
    if (stack) {
      stack.style.width = this.width + 'px'
      stack.style.height = this.height + 'px'
      const paper = stack.parentElement!
      paper.style.width = this.width * zoom + 'px'
      paper.style.height = this.height * zoom + 'px'
      stack.style.transform = 'scale(' + zoom + ')'
      if (hold) {
        const page = this.place(hold.p),
          now = away()
        scroll.scrollTop += (page.y + hold.y) * zoom - now.y
        scroll.scrollLeft += (page.x + hold.x) * zoom - now.x
      }
    }
    this.update()
  }
  // The place of the caret in the window, if it can be seen.
  get caret() {
    const i = this.layout.ids.get(this.current),
      box = i === undefined ? undefined : this.layout.frames[i].boxes[0],
      stack = this.scroll.querySelector('.doc-stack')?.getBoundingClientRect()
    if (!box || !stack) return
    const room = this.scroll.getBoundingClientRect(),
      page = this.place(box.p)
    const at = { x: stack.left - room.left + (page.x + box.x) * this.zoom, y: stack.top - room.top + (page.y + box.y) * this.zoom }
    return at.y >= 0 && at.y <= room.height ? at : undefined
  }
  refresh() {
    const list = this.file.in()
    this.book = split(list)
    if (!this.book.blocks.length) this.book.blocks.push({ type: 'text', at: slot(list), id: newId(), runs: [] })
    this.full = schema.node(
      'doc',
      null,
      this.book.blocks.map((b) => {
        let n = this.cache.get(b)
        if (!n) {
          n = node(b)
          this.cache.set(b, n)
        }
        return n
      }),
    )
    this.total = this.book.blocks.reduce((s, b) => s + count(b), 0)
    this.fields = fieldsOf(this.book)
    this.annotations.clear()
    this.off.forEach((f) => f())
    this.off = [this.file.on('in:', () => this.remote(''))]
    for (const i of list) {
      this.off.push(this.file.on(i.id, () => this.remote(i.id)))
      if (((i.type === 'comment' && !i.done) || i.type === 'suggestion') && typeof i.on === 'string') {
        const key = this.book.blocks.some((b) => b.id === i.on) ? i.on : this.book.blocks[0].id
        this.annotations.set(key, [...(this.annotations.get(key) ?? []), i])
      }
    }
    this.build()
  }
  private remote(id: string) {
    if (this.local) return
    this.modified.add(id)
    if (this.queued) return
    this.queued = true
    queueMicrotask(() => {
      this.queued = false
      if (this.view.isDestroyed) return
      const pos = position(this.view.state),
        now = this.file.get(pos.id)
      if (now && this.modified.has(pos.id)) {
        const idx = this.layout.ids.get(pos.id),
          before = idx === undefined ? '' : words(this.book.blocks[idx]),
          after = words(now)
        let n = 0
        while (n < Math.min(before.length, after.length) && before[n] === after[n]) n++
        if (n < pos.offset) pos.offset = Math.max(n, pos.offset + after.length - before.length)
      }
      if (
        this.modified.size === 1 &&
        this.layout.ids.has(id) &&
        this.file.get(id) &&
        this.file.get(id)?.type === 'text' &&
        this.book.blocks[this.layout.ids.get(id)!].type === 'text'
      )
        this.change(this.layout.ids.get(id)!)
      else this.refresh()
      this.modified.clear()
      this.update(pos)
    })
  }
  private change(idx: number, updated?: PMNode) {
    const old = this.book.blocks[idx],
      b = this.file.get(old.id) as Block,
      n = updated ?? node(b)
    this.total += count(b) - count(old)
    this.book.blocks[idx] = b
    this.cache.set(b, n)
    this.full = this.full.copy(this.full.content.replaceChild(idx, n))
    if ([old, b].some((v) => v.type === 'table' || (v.type === 'text' && v.runs.some((r) => r.field || r.text.includes('{{'))))) this.fields = fieldsOf(this.book)
    if (b.style !== old.style || level(String(b.style)) || (b.type === 'text' && old.type === 'text' &&
      JSON.stringify(b.runs.flatMap((r) => r.citation || r.equation || r.reference ? [r.citation ?? r.equation ?? r.reference] : [])) !==
      JSON.stringify(old.runs.flatMap((r) => r.citation || r.equation || r.reference ? [r.citation ?? r.equation ?? r.reference] : [])))) return this.build()
    const layout = this.layout
    const before = layout.toc || layout.pageReferences ? layout.numberedTargets() : undefined
    let start = idx
    while (start > 0 && layout.frames[start - 1].boxes[0]?.f?.keep) start--
    layout.flow(start, false, idx)
    if (before !== undefined && before !== layout.numberedTargets()) this.build()
  }
  private range(pos: Spot | undefined = this.view && position(this.view.state)) {
    const l = this.layout
    this.across = this.fitting()
    this.page = this.pageAt((this.scroll.scrollTop + this.scroll.clientHeight * 0.32) / this.zoom)
    const indices: number[] = []
    for (let p = this.visibleStart; p < this.visibleEnd; p++)
      for (const i of l.pages.get(p) ?? []) {
        const b = this.book.blocks[i]
        if (b.type !== 'footnote' && !(b.type === 'image' && b.fixed)) indices.push(i)
      }
    this.start = indices.length ? Math.min(...indices) : 0
    this.end = indices.length ? Math.max(...indices) + 1 : 1
    // What is marked is here with all of it, also when it reaches over many pages.
    if (pos?.all) [this.start, this.end] = [0, this.book.blocks.length]
    const ends = pos?.from ? [l.ids.get(pos.id), l.ids.get(pos.from.id)].filter((i) => i !== undefined) : []
    if (ends.length === 2) {
      this.start = Math.min(this.start, ...ends)
      this.end = Math.max(this.end, ...ends.map((i) => i + 1))
    }
  }
  private state(pos?: Spot) {
    const doc = this.full.copy(Fragment.fromArray(this.full.content.content.slice(this.start, this.end)))
    return EditorState.create({
      doc,
      selection: !pos ? undefined : pos.all ? new AllSelection(doc)
        : TextSelection.create(doc, loc(doc, pos.from?.id ?? pos.id, pos.from?.offset ?? pos.offset), loc(doc, pos.id, pos.offset)),
      plugins: [keymap(baseKeymap)],
    })
  }
  update(pos = position(this.view.state)) {
    this.range(pos)
    this.view.updateState(this.state(pos))
    this.view.dom.lang = this.layout.page.language
    this.actions.redraw()
  }
  private onScroll = () => {
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      const { start, end, page } = this
      this.range()
      if (start !== this.start || end !== this.end) this.update()
      else if (page !== this.page) this.actions.redraw()
    })
  }
  private decorate(doc: PMNode) {
    const list: Decoration[] = []
    doc.forEach((n, at) => {
      const idx = this.layout.ids.get(n.attrs.id)
      if (idx === undefined) return
      const b = this.book.blocks[idx],
        frame = this.layout.frames[idx],
        lines = frame.boxes.filter((v) => v.editable)
      if (b.type !== 'text' || !lines.length) {
        list.push(Decoration.node(at, at + n.nodeSize, { class: 'doc-object', contenteditable: 'false', 'data-id': b.id }))
        return
      }
      const first = lines[0],
        f = first.f!,
        fontFace = this.layout.tools.font(font(f, { text: '' }))
      const at0 = this.place(first.p),
        top = at0.y + first.y,
        page = this.layout.pageAt(first.p)
      const style =
        'left:' +
        (at0.x + first.x) +
        'px;top:' +
        top +
        'px;font-family:' +
        fontFace.family +
        ';font-size:' +
        f.size * pt +
        'px;font-weight:' +
        fontFace.weight +
        ';font-style:' +
        (f.italic ? 'italic' : 'normal') +
        ';line-height:' +
        first.h +
        'px;color:' +
        f.color +
        ';min-width:' +
        Math.max(
          10,
          Math.min(
            page.inner / page.columns - f.left * mm - f.right * mm,
            page.w - first.x - page.right * mm,
          ),
        ) +
        'px;'
      // Keep the marker on the browser's text baseline, including the half
      // leading of 1.5 or double line spacing. SVG exports draw both together.
      const marker = frame.boxes[0]
      list.push(Decoration.node(at, at + n.nodeSize, {
        class: 'doc-paragraph', 'data-id': b.id,
        ...(marker.prefix ? { 'data-prefix': marker.prefix } : {}),
        style: style + (marker.prefix ? '--doc-prefix-x:' + (marker.x - first.x) + 'px;' : ''),
      }))
      const from = at + 1
      n.forEach((child, offset) => {
        if (child.type === schema.nodes.citation || child.type === schema.nodes.reference) {
          const text = child.type === schema.nodes.citation ? this.layout.references.inline(child.attrs.value) : this.layout.referenceText(child.attrs.value)
          list.push(Decoration.node(from + offset, from + offset + 1, { 'data-label': text, 'aria-label': text }))
        } else if (child.type === schema.nodes.equation) {
          const latex = child.attrs.value, result = equation(latex, false)
          const fragment = lines.find((b) => b.line!.from <= offset && offset < b.line!.to)?.line?.parts.find((p) => p.math?.from === offset)
          const math = fragment?.math
          const formula = result && 'formula' in result ? result.formula : undefined
          if (!formula) {
            list.push(Decoration.node(from + offset, from + offset + 1, { 'data-label': result ? '[Invalid equation]' : '[Equation]' }))
            return
          }
          const scale = math?.formula === formula ? math.scale : f.size * pt / 1000
          const width = formula.w * scale, height = formula.h * scale
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
            formulaSvg(formula, 0, 0, scale, f.color) + '</svg>'
          list.push(Decoration.node(from + offset, from + offset + 1, {
            'aria-label': latex, style: 'width:' + width + 'px;height:' + height +
              'px;background-image:url("data:image/svg+xml,' + encodeURIComponent(svg) + '")',
          }))
        }
      })
      lines.forEach((box, j) => {
        const l = box.line!,
          here = box.p === first.p ? at0 : this.place(box.p),
          aside = here.x + box.x - at0.x - first.x
        if (j) {
          const prev = lines[j - 1],
            gap = box.y - prev.y + here.y - this.place(prev.p).y - prev.h
          list.push(
            Decoration.widget(
              from + l.from,
              () => {
                const span = document.createElement('span')
                span.className = 'doc-wrap'
                span.style.height = Math.max(0, gap) + 'px'
                span.style.marginTop = Math.min(0, gap) + 'px'
                return span
              },
              { key: 'wrap' + gap, side: -1 },
            ),
          )
        }
        for (const part of l.parts)
          if (part.tab) {
            const r = part.run as DocRun, w = Math.max(0, part.w)
            list.push(Decoration.inline(from + part.tab.from, from + part.tab.from + 1, {
              class: part.tab.dots ? 'doc-tab doc-dots' : 'doc-tab',
              style: 'width:' + w + 'px;tab-size:' + w + 'px' + (r.underline ? ';text-decoration:underline' : ''),
            }))
          }
        const spacing = lineSpacing(l, f, this.layout)
        if (l.to > l.from && (aside || box.h !== first.h || l.extra || spacing))
          list.push(
            Decoration.inline(from + l.from, from + l.to, {
              style: 'position:relative;left:' + aside + 'px;line-height:' + box.h + 'px;word-spacing:' + l.extra + 'px' + (spacing ? ';letter-spacing:' + spacing + 'px' : ''),
            }),
          )
      })
      const s = n.textContent
      for (const m of s.matchAll(/{{[^{}\n]+}}|[\n\f]/g))
        {
          const at = from + m.index!, end = at + m[0].length
          list.push(Decoration.inline(at, end, { class: m[0].length === 1 ? 'doc-newline' : 'doc-field' }))
          if (m[0].length > 1) for (const i of [at, end - 2]) list.push(Decoration.inline(i, i + 2, { class: 'doc-brace' }))
        }
      for (const a of this.annotations.get(b.id) ?? []) {
        const q = String(a.quote ?? s),
          i = s.indexOf(q)
        if (i >= 0 && q) list.push(Decoration.inline(from + i, from + i + q.length, { class: 'doc-' + a.type }))
      }
    })
    return DecorationSet.create(doc, list)
  }
  // The field that holds this place of the text on the page. `edge`: also right before or after it.
  private spotAt(doc: PMNode, pos: number, edge = false) {
    const $pos = doc.resolve(pos), para = $pos.parent
    if (!para.isTextblock || para.attrs.object) return
    const at = $pos.parentOffset
    const spot = spots(runs(para)).find((s) => (edge ? s.from <= at && at <= s.to : s.from < at && at < s.to))
    return spot && { ...spot, start: $pos.start() + spot.from, end: $pos.start() + spot.to }
  }
  // What is typed over an empty field belongs to it, and a field that loses all its words asks for them again.
  private keepFields(tr: Transaction) {
    const { doc, selection: sel } = this.view.state
    if (tr.getMeta('documentAction') || tr.doc.childCount !== doc.childCount || !sel.$from.sameParent(sel.$to) || !sel.$from.parent.isTextblock) return
    const picked = this.spotAt(doc, sel.from, true)
    if (picked && !picked.value && picked.start === sel.from && picked.end === sel.to) {
      const end = tr.mapping.map(sel.to), text = end > sel.from ? tr.doc.textBetween(sel.from, end, '\n', '\uFFFC') : ''
      if (text && !text.includes('{{')) {
        tr.addMark(sel.from, end, schema.marks.field.create({ value: picked.name }))
        tr.setSelection(TextSelection.create(tr.doc, end))
      }
      return
    }
    const para = sel.$from.parent, now = tr.doc.maybeChild(sel.$from.index(0))
    if (!now || now.textContent.includes('{{')) return
    for (const s of spots(runs(para))) {
      if (!s.value || now.content.size !== para.content.size - (s.to - s.from)) continue
      const at = sel.$from.start() + s.from
      if (tr.mapping.map(at, 1) !== tr.mapping.map(at + s.to - s.from, -1) || tr.mapping.map(at, -1) !== at) continue
      const look = doc.resolve(at + 1).marks().filter((m) => m.type !== schema.marks.field)
      tr.insert(at, schema.text('{{' + s.name + '}}', look))
      tr.setSelection(TextSelection.create(tr.doc, at, at + s.name.length + 4))
      return
    }
  }
  private pick(doc: PMNode, from: number, to: number) {
    return TextSelection.create(doc, from, to)
  }
  // The next field, or the one before. True when there was one to go to.
  nextField(back = false) {
    const all = this.book.blocks.flatMap((b, i) => (b.type === 'text' ? spots(b.runs).map((s) => ({ ...s, i, id: b.id })) : []))
    const { $from } = this.view.state.selection,
      i = this.layout.ids.get($from.parent.attrs.id) ?? 0,
      at = $from.parentOffset
    const next = back
      ? all.slice().reverse().find((s) => s.i < i || (s.i === i && s.to < at)) ?? all.at(-1)
      : all.find((s) => s.i > i || (s.i === i && s.from > at)) ?? all.find((s) => !s.value)
    if (!next || (next.i === i && next.from <= at && at <= next.to)) return false
    this.go(next.id, next.from, next.to)
    return true
  }
  fill(name: string, value: string) {
    this.file.edit(fillFields(this.book, { [name]: value }), 'Filled in ' + name, 'field ' + name)
  }
  // Puts a field at the caret, or makes one of the selected words.
  field() {
    const { $from, $to, from, to } = this.view.state.selection, b = this.item
    if (!b || b.type !== 'text' || !$from.sameParent($to) || this.spotAt(this.view.state.doc, from) || this.spotAt(this.view.state.doc, to)) return
    const text = words(b), said = text.slice($from.parentOffset, $to.parentOffset),
      label = text.slice(0, $from.parentOffset).split(/[\t|\n]/).map((v) => v.trim()).filter((v) => /\p{L}/u.test(v)).at(-1)?.replace(/\s*[:=]\s*$/, '')
    const base = cleanName(label && label.length < 40 ? label : said.length < 30 && /\p{L}/u.test(said) ? said : '') || 'Field'
    let name = base
    for (let n = 2; this.fields.some((f) => sameName(f.name) === sameName(name)); n++) name = base + ' ' + n
    const at = $from.parentOffset
    this.file.edit(
      [{ id: b.id, set: { runs: from === to ? this.insertedField(b.runs, at, name) : makeField(b.runs, at, $to.parentOffset, name) } }],
      'Made a field',
    )
    const id = b.id
    queueMicrotask(() => {
      const made = this.file.get(id) as Block, spot = made?.type === 'text' ? spots(made.runs).find((s) => s.name === name) : undefined
      if (spot) this.go(id, spot.from, spot.to)
    })
  }
  private insertedField(list: DocRun[], at: number, name: string) {
    const out: DocRun[] = []
    let start = 0, done = false
    for (const r of list) {
      const cut = at - start
      start += r.text.length
      if (done || cut > r.text.length) { out.push(r); continue }
      done = true
      const { field: _, citation: __, equation: ___, reference: ____, ...look } = r
      if (cut > 0) out.push({ ...r, text: r.text.slice(0, cut) })
      out.push({ ...look, text: '{{' + name + '}}' })
      if (cut < r.text.length) out.push({ ...r, text: r.text.slice(cut) })
    }
    return done ? out : [...out, { text: '{{' + name + '}}' }]
  }
  get guesses() {
    return guessFields(this.book)
  }
  private dispatch(tr: Transaction) {
    if (tr.docChanged) this.keepFields(tr)
    else if (tr.selectionSet && tr.selection.empty) {
      // A caret inside of an empty field takes all of it, so the first letter replaces it.
      const spot = this.spotAt(tr.doc, tr.selection.from)
      if (spot && !spot.value) tr.setSelection(this.pick(tr.doc, spot.start, spot.end))
    }
    const state = this.view.state.apply(tr),
      pos = position(state),
      label = tr.getMeta('documentAction') as string | undefined
    // An agent hears which words are selected.
    const { from, to, empty } = state.selection
    setFine(this.file.id, { quote: empty ? undefined : state.doc.textBetween(from, to, '\n').slice(0, 2000) || undefined })
    if (!tr.docChanged) {
      this.view.updateState(state)
      this.select(pos.id)
      return
    }
    // Plain typing changes one paragraph. Reuse that PM node, and leave React
    // alone while the status, selection style and surrounding layout are stable.
    const index = state.selection.$head.index(0)
    const para = state.doc.maybeChild(index)
    const old = this.view.state.doc.maybeChild(index)
    const b = this.book.blocks[this.start + index]
    if (
      !label && tr.steps.length === 1 &&
      !(this.fields.length && b?.type === 'text' && b.runs.some((r) => r.field || r.text.includes('{{'))) &&
      state.doc.childCount === this.view.state.doc.childCount &&
      b?.type === 'text' &&
      this.file.get(b.id) === b &&
      old &&
      para &&
      para.attrs.id === b.id &&
      old.attrs.id === b.id &&
      old.textContent !== para.textContent &&
      this.view.state.selection.$from.index(0) === index &&
      this.view.state.selection.$to.index(0) === index
    ) {
      const total = this.total,
        hadSelection = !this.view.state.selection.empty,
        frame = this.layout.frames[this.start + index],
        pageCount = this.layout.count
      this.local = true
      try {
        this.file.edit([{ id: b.id, set: { runs: runs(para) } }], 'Typed text', 'typing ' + b.id)
      } finally {
        this.local = false
      }
      this.change(this.start + index, para)
      this.view.updateState(state)
      if (
        this.current !== b.id ||
        total !== this.total ||
        hadSelection ||
        pageCount !== this.layout.count ||
        this.layout.visited > 1 ||
        this.layout.frames[this.start + index].after.y !== frame.after.y ||
        this.layout.toc ||
        this.layout.footnotes.size ||
        this.annotations.size ||
        para.childCount !== old.childCount
      )
        this.select(b.id)
      this.reveal(b.id, pos.offset)
      return
    }
    const previous = this.book.blocks.slice(this.start, this.end)
    const imported = (tr.getMeta('documentSources') ?? []) as (SourceFields & { id: string })[]
    const places = many(imported.length, this.file.in().at(-1)?.at)

    const known = new Set(previous.map((b) => b.id)),
      seen = new Set<string>(),
      changes: Edit[] = imported.map(({ id, ...data }, i) => ({ id, data: { ...data, type: 'source', at: places[i] } }))
    let after = this.book.blocks[this.start - 1]?.at
    state.doc.forEach((n, _, idx) => {
      let id = n.attrs.id as string
      const existing = known.has(id) && !seen.has(id) ? (this.file.get(id) as Block) : undefined
      if (!existing || (n.attrs.object && n.textContent)) {
        id = newId()
        let next = this.book.blocks[this.end]?.at
        for (let j = idx + 1; j < state.doc.childCount; j++) {
          const v = this.file.get(state.doc.child(j).attrs.id)
          if (v && (!after || v.at > after)) {
            next = v.at
            break
          }
        }
        after = between(after, next)
        changes.push({
          id,
          data: {
            type: 'text',
            at: after,
            runs: runs(n),
            ...(n.attrs.style ? { style: n.attrs.style } : {}),
            ...(n.attrs.list ? { list: n.attrs.list } : {}),
            ...tr.getMeta('documentLike'),
          },
        })
      } else {
        after = existing.at
        if (existing.type === 'text' && this.cache.get(existing) !== n) {
          const value = runs(n)
          if (JSON.stringify(existing.runs) !== JSON.stringify(value)) changes.push({ id, set: { runs: value } })
        }
      }
      if (idx === state.selection.$head.index(0)) pos.id = id
      seen.add(id)
    })
    for (const b of previous) if (!seen.has(b.id) && this.file.get(b.id)) changes.push({ id: b.id, drop: true })
    // The same name says the same everywhere.
    for (const c of changes.slice())
      if ('set' in c && c.set.runs) {
        const said = Object.fromEntries(spots(c.set.runs as DocRun[]).filter((s) => (this.fields.find((f) => sameName(f.name) === sameName(s.name))?.ids.length ?? 0) > 1).map((s) => [s.name, s.value]))
        if (Object.keys(said).length) changes.push(...fillFields(this.book, said, new Set(changes.map((v) => v.id))))
      }
    // The first letter over marked words and the rest of the word are one step.
    const over = !this.view.state.selection.empty && !!seen.size
    this.local = true
    try {
      this.file.edit(changes, label ?? 'Typed text', !label && changes.length && (over || changes.every((c) => 'set' in c)) ? 'typing ' + pos.id : undefined)
    } finally {
      this.local = false
    }
    if (changes.length === 1 && 'set' in changes[0]) {
      this.change(this.layout.ids.get(changes[0].id)!)
      this.view.updateState(state)
    } else {
      this.refresh()
      this.update(pos)
      // The next line goes on in the same letters.
      const typing = tr.getMeta('documentMarks') as Mark[] | undefined
      if (typing?.length) this.view.updateState(this.view.state.apply(this.view.state.tr.setStoredMarks(typing)))
    }
    this.select(pos.id)
    if (!pos.from && !pos.all) this.reveal(pos.id, pos.offset)
  }
  select(id: string) {
    if (id && id !== this.current) {
      this.current = id
      // A table or a picture took the place of the words that were marked.
      if (id !== position(this.view.state).id) setFine(this.file.id, {})
      this.actions.select([id])
    }
    this.actions.redraw()
  }
  reveal(id: string, offset = 0, force = false) {
    const idx = this.layout.ids.get(id)
    if (idx === undefined) return
    const frame = this.layout.frames[idx],
      box = frame.boxes.find((b) => b.editable && b.line!.to >= offset) ?? frame.boxes[0]
    const y = (this.place(box?.p ?? frame.page).y + (box?.y ?? 0)) * this.zoom
    const el = this.scroll
    if (force || y < el.scrollTop || y + 65 > el.scrollTop + el.clientHeight)
      el.scrollTop = Math.max(0, y - (force ? 60 : el.clientHeight * 0.5))
  }
  go(id: string, offset = 0, end = offset) {
    this.reveal(id, offset, true)
    this.range({ id, offset })
    const s = this.state({ id, offset })
    this.view.updateState(s.apply(s.tr.setSelection(TextSelection.create(s.doc, loc(s.doc, id, offset), loc(s.doc, id, end)))))
    this.select(id)
    this.view.focus()
  }
  inlineEquation(value: string) {
    const { state, dispatch } = this.view
    if (state.selection.$from.parent.attrs.object) return
    dispatch(state.tr.replaceSelectionWith(schema.nodes.equation.create({ value }), false).setMeta('documentAction', 'Inserted inline equation'))
    this.view.focus()
  }
  crossReference(value: CrossReference) {
    const { state, dispatch } = this.view
    if (state.selection.$from.parent.attrs.object) return
    dispatch(state.tr.replaceSelectionWith(schema.nodes.reference.create({ value }), false).setMeta('documentAction', 'Inserted cross-reference'))
    this.view.focus()
  }
  cite(value: Citation) {
    const { state, dispatch } = this.view
    if (state.selection.$from.parent.attrs.object) return
    dispatch(state.tr.replaceSelectionWith(schema.nodes.citation.create({ value }), false).setMeta('documentAction', 'Inserted citation'))
    this.view.focus()
  }
  mark(key: string, value?: string | number) {
    const { state, dispatch } = this.view,
      type = schema.marks[key]
    if (value == null) toggleMark(type)(state, dispatch)
    else {
      const { from, to, empty } = state.selection,
        m = type.create({ value })
      dispatch(empty ? state.tr.addStoredMark(m) : state.tr.addMark(from, to, m))
    }
    this.view.focus()
  }
  private selectedParagraphs() {
    const blocks: TextBlock[] = []
    const s = this.view.state
    s.doc.nodesBetween(s.selection.from, s.selection.to, n => {
      const block = this.file.get(n.attrs.id) as Block | undefined
      if (block?.type === 'text') blocks.push(block)
      return false
    })
    if (!blocks.length && this.item?.type === 'text') blocks.push(this.item)
    return blocks
  }
  spacing(patch: Pick<Style, 'line' | 'lineHeight' | 'before' | 'after' | 'contextual'>, join?: string) {
    // A nested null clears an override. Save an explicit null inside the format
    // to override a fixed line height inherited from a Word paragraph style.
    const edits = this.selectedParagraphs().map(b => ({ id: b.id, set: { format: { ...b.format, ...patch } } }))
    if (edits.length) this.file.edit(edits, 'Changed spacing', join)
  }
  format(fields: Record<string, unknown>) {
    const edits = this.selectedParagraphs().map(b => ({ id: b.id, set: fields }))
    this.file.edit(edits, 'Formatted paragraphs')
    this.view.focus()
  }
  insert(type: string, data: Record<string, unknown> = {}) {
    const list = this.file.in(),
      index = list.findIndex((i) => i.id === this.current),
      id = newId(),
      at = slot(list, index + 1)
    const edits: Edit[] = [{ id, data: { type, at, ...data } }]
    const next = newId()
    if (type !== 'text') edits.push({ id: next, data: { type: 'text', runs: [], at: between(at, list[index + 1]?.at) } })
    this.file.edit(edits, 'Inserted ' + type)
    queueMicrotask(() => {
      this.go(type === 'text' ? id : next)
      if (['table', 'image', 'signature', 'footnote', 'equation', 'toc', 'bibliography'].includes(type)) this.select(id)
      if (type === 'table') this.reveal(id, 0, true)
    })
  }
  async image(blob: Blob, most = 110, library = false) {
    try {
      const id = await this.file.upload(blob),
        img = new Image()
      img.src = this.file.picture(id)
      await img.decode()
      const width = Math.min(most, library ? 72 : img.naturalWidth / mm)
      this.insert('image', {
        picture: id,
        width,
        height: (width * img.naturalHeight) / img.naturalWidth,
        alt: blob instanceof File ? (library ? blob.name.replace(/\.svg$/, '') : blob.name) : '',
      })
    } catch (e) {
      if (library) throw e
      toast.show('The image could not be inserted.')
    }
  }
  private copy(slice: Slice) {
    const sources = new Map(this.book.sources.map((s) => [s.id, s]))
    function enrich(content: Fragment): Fragment {
      const nodes: PMNode[] = []
      content.forEach((n) => {
        if (n.type === schema.nodes.citation) {
          const value: Citation = n.attrs.value
          const records = value.sources.flatMap(({ id }) => {
            const record = sources.get(id)
            if (!record) return []
            const { at: _, type: __, in: ___, ...source } = record
            return [source]
          })
          nodes.push(n.type.create({ value, sources: records }, undefined, n.marks))
        } else nodes.push(n.childCount ? n.copy(enrich(n.content)) : n)
      })
      return Fragment.fromArray(nodes)
    }
    return sources.size ? new Slice(enrich(slice.content), slice.openStart, slice.openEnd) : slice
  }
  private paste(e: ClipboardEvent, slice: Slice) {
    const image = e.clipboardData?.files[0]
    if (image?.type.startsWith('image/')) {
      void this.image(image)
      return true
    }
    const block = e.clipboardData && pastedBlock(e.clipboardData, 'doc')
    if (block?.code) {
      const made = adopt!(this.file.items, block, { after: this.current })
      this.file.edit(made.edits, 'Pasted code')
      queueMicrotask(() => {
        this.select(made.id)
        this.reveal(made.id, 0, true)
      })
      return true
    }
    if (block) {
      const { inner, columns, gap } = this.section.page
      const width = (inner / mm - (columns - 1) * gap) / columns
      const rows = [block.head, ...block.rows].map((row, i) =>
        row.map((text, j) => ({ runs: [{ text, ...(!i && { bold: true }) }], align: block.align?.[j] })))
      this.insert('table', { rows, widths: shares(block).map(fraction => width * fraction), header: true })
      return true
    }
    const sources = new Map<string, SourceFields & { id: string }>()
    slice.content.descendants((n) => {
      if (n.type === schema.nodes.citation) for (const source of n.attrs.sources) {
        if (!this.file.get(source.id)) sources.set(source.id, source)
      }
    })
    if (!sources.size) return false
    this.view.dispatch(this.view.state.tr.replaceSelection(slice).setMeta('documentAction', 'Pasted citations and sources')
      .setMeta('documentSources', [...sources.values()]))
    return true
  }
  // After a line of a list with fields, such as a name and a number, comes the same line with empty ones.
  private nextLine(b: Extract<Block, { type: 'text' }>) {
    const list = spots(b.runs)
    if (!list.length) return false
    if (list.every((s) => !s.value)) {
      const next = this.book.blocks[this.layout.ids.get(b.id)! + 1]
      if (!next || !this.book.blocks[this.layout.ids.get(b.id)! - 1]) return false
      this.file.edit([{ id: b.id, drop: true }], 'Removed an empty line')
      if (next.type === 'text') queueMicrotask(() => this.go(next.id))
      return true
    }
    const used = new Set(this.fields.map((f) => sameName(f.name)))
    let next = b.runs
    for (const s of list.slice().reverse()) {
      const base = s.name.replace(/ \d+$/, '')
      let n = 2
      while (used.has(sameName(base + ' ' + n))) n++
      next = makeField(next, s.from, s.to, base + ' ' + n)
      const spot = spots(next).find((v) => v.from === s.from)!
      if (spot.value) next = fillEmpty(next, spot)
    }
    const i = this.layout.ids.get(b.id)!, id = newId()
    const { start: _, at, id: __, ...data } = b
    this.file.edit([{ id, data: { ...data, runs: next, at: between(at, this.book.blocks[i + 1]?.at) } }], 'Added a line')
    queueMicrotask(() => {
      const first = spots(next)[0]
      this.go(id, first.from, first.to)
    })
    return true
  }
  private key(e: KeyboardEvent) {
    const { state: s, dispatch } = this.view,
      b = this.item,
      k = e.key.toLowerCase(),
      mod = e.metaKey || e.ctrlKey
    const { $from, empty } = s.selection
    if (mod && ['z', 'y'].includes(k)) {
      if (e.shiftKey || k === 'y') this.file.redo()
      else this.file.undo()
      return true
    }
    if (mod && k === 'a' && !e.shiftKey && !e.altKey) {
      this.update({ id: this.book.blocks[0].id, offset: 0, all: true })
      this.select(this.book.blocks[0].id)
      return true
    }
    if (mod && ['b', 'i', 'u'].includes(k)) {
      this.mark(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline')
      return true
    }
    if (mod && (k === 'home' || k === 'end')) {
      const text = this.book.blocks.filter((v) => v.type === 'text')
      const target = k === 'home' ? text[0] : text.at(-1)
      if (target) this.go(target.id, k === 'home' ? 0 : words(target).length)
      return true
    }
    if (!mod && (k === 'home' || k === 'end')) {
      const i = this.layout.ids.get($from.parent.attrs.id)
      const lines = i === undefined ? [] : this.layout.frames[i].boxes.filter((b) => b.editable)
      const box = lines.find((b) => b.line!.to > $from.parentOffset) ?? lines.at(-1)
      if (box) {
        const pos = $from.start() + (k === 'home' ? box.line!.from : box.line!.to)
        dispatch(s.tr.setSelection(TextSelection.create(s.doc, e.shiftKey ? s.selection.anchor : pos, pos)))
        return true
      }
    }
    if (mod && k === 'f') {
      this.actions.menu('find')
      return true
    }
    if (mod && e.altKey && /^[0-4]$/.test(k)) {
      this.format({ style: k === '0' ? 'body' : 'heading' + k })
      return true
    }
    if (mod && k === 'enter') {
      this.insert('break', { kind: 'page' })
      return true
    }
    if (mod && !e.shiftKey && ['l', 'e', 'r', 'j'].includes(k)) {
      this.format({ 'format/align': ({ l: 'left', e: 'center', r: 'right', j: 'justify' } as Record<string, string>)[k] })
      return true
    }
    if (!b || b.type !== 'text') return false
    if (mod && e.altKey && k === 'm') {
      this.actions.menu('comment')
      return true
    }
    if (k === '/' && empty && !$from.parentOffset) {
      this.actions.menu('insert')
      return true
    }
    if (k === 'tab' && !mod && !e.altKey) {
      const spot = this.spotAt(s.doc, s.selection.from, true)
      if (spot && this.nextField(e.shiftKey)) return true
    }
    if (k === 'tab' && b.list && (e.shiftKey || !$from.parentOffset || !$from.sameParent(s.selection.$to))) {
      this.format({ level: Math.max(0, Math.min(8, (b.level ?? 0) + (e.shiftKey ? -1 : 1))) })
      return true
    }
    if (k === 'tab' && !mod && !e.altKey) {
      if (!e.shiftKey) dispatch(s.tr.insertText('\t'))
      return true
    }
    if (k === ' ' && empty) {
      const prefix = $from.parent.textContent.slice(0, $from.parentOffset)
      if (/^(#{1,4}|>|-|\*|1\.|\[\]|\[ \]|```)$/.test(prefix)) {
        dispatch(s.tr.delete($from.start(), $from.pos))
        this.format(
          prefix.startsWith('#')
            ? { style: 'heading' + prefix.length }
            : prefix === '>'
              ? { style: 'quote' }
              : prefix === '```'
                ? { style: 'code' }
                : { list: prefix === '1.' ? 'number' : prefix.startsWith('[') ? 'check' : 'bullet' },
        )
        return true
      }
    }
    if (((k === 'backspace' && empty && !$from.parentOffset) || (k === 'enter' && empty && !$from.parent.content.size)) && b.list) {
      this.format({ list: null, level: null, checked: null })
      return true
    }
    if (k === 'enter') {
      if (e.shiftKey) {
        dispatch(s.tr.insertText('\n'))
        return true
      }
      if (b.list && empty && $from.parentOffset === $from.parent.content.size && this.nextLine(b)) return true
      const tr = s.tr.deleteSelection()
      // A heading is followed by plain text. Any other line goes on as it was.
      const fresh = tr.selection.$from.parentOffset === tr.selection.$from.parent.content.size && (!!level(b.style) || ['title', 'subtitle', 'caption'].includes(b.style ?? ''))
      const { pageBreak: _, ...format } = b.format ?? {}
      const like = fresh ? {} : { ...(b.level ? { level: b.level } : {}), ...(Object.keys(format).length ? { format } : {}) }
      const marks = marksOf(s).filter((m) => !['link', 'field', 'up'].includes(m.type.name))
      dispatch(
        tr
          .split(tr.selection.from, 1, [{ type: schema.nodes.paragraph, attrs: { list: b.list, style: fresh ? null : (b.style ?? null) } }])
          .setMeta('documentLike', like)
          .setMeta('documentMarks', fresh ? [] : marks)
          .scrollIntoView(),
      )
      return true
    }
    return false
  }
}
