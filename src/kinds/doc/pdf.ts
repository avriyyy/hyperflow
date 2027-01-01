import { zlibSync } from 'fflate'
import { getDocumentProxy, getResolvedPDFJS, registerImageDecoders } from 'unpdf'
import type { PDFPageProxy, TextItem, TextStyle } from 'unpdf/pdfjs'
import type { Reading } from '../../work/files'
import { between, newId, type Item } from '../../work/model'
import { blank, number, papers, type Block, type DocRun, type Page, type Stop, type Style, type Table } from './data'
import { single } from './metrics'

const mm = (pt: number) => round(pt * 25.4 / 72)
const round = (n: number) => Math.round(n * 100) / 100
const limit = (n: number, min = 0, max = 1200) => Math.max(min, Math.min(max, n))
const close = (a: number, b: number, error = 1.25) => Math.abs(a - b) <= error
const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b)
  return v[Math.floor(v.length / 2)]
}
function popular<T>(values: T[], key: (v: T) => string | number, weight = (_: T) => 1) {
  const counts = new Map<string | number, { value: T; count: number }>()
  for (const value of values) {
    const k = key(value), found = counts.get(k)
    if (found) found.count += weight(value)
    else counts.set(k, { value, count: weight(value) })
  }
  let best: { value: T; count: number } | undefined
  for (const found of counts.values()) if (!best || found.count > best.count) best = found
  return best?.value
}

type Matrix = ArrayLike<number>
type Rect = { x: number; y: number; right: number; bottom: number }
type Look = Required<Pick<Style, 'font' | 'size' | 'weight' | 'italic' | 'color'>>
type Span = Rect & { text: string; baseline: number; ascent: number; descent: number; look: Look; rtl: boolean }
type Line = Rect & { spans: Span[]; baseline: number; look: Look; text: string; pageIndex: number; tabs: number[] }
type Rule = { horizontal: boolean; pos: number; from: number; to: number; color: string; width: number }
type Picture = Rect & { key: string; page: number; crop?: NonNullable<Extract<Block, { type: 'image' }>['crop']> }
type Sheet = { width: number; height: number; lines: Line[]; pictures: Picture[]; rules: Rule[] }
type Margins = { left: number; right: number; top: number; bottom: number }
type Graphic = { width: number; height: number; kind?: number; data?: Uint8Array | Uint8ClampedArray; inverseDecode?: boolean }
type Ops = Awaited<ReturnType<typeof getResolvedPDFJS>>['OPS']
const black = '#000000'

function point(t: Matrix, x: number, y: number) {
  return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]]
}
function transform(a: Matrix, b: Matrix) {
  const [x, y] = point(a, b[4], b[5])
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], x, y,
  ]
}
function bounds(t: Matrix, x: number, y: number, right: number, bottom: number): Rect {
  const [a, b, c, d] = [point(t, x, y), point(t, right, y), point(t, x, bottom), point(t, right, bottom)]
  return { x: Math.min(a[0], b[0], c[0], d[0]), y: Math.min(a[1], b[1], c[1], d[1]),
    right: Math.max(a[0], b[0], c[0], d[0]), bottom: Math.max(a[1], b[1], c[1], d[1]) }
}
const intersect = (a: Rect, b: Rect): Rect =>
  ({ x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) })
const extent = (a: Rect, b: Rect): Rect =>
  ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })
const rgb = (v?: unknown) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v.toLowerCase() : black

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let b = 0; b < 8; b++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})
function crc(bytes: ArrayLike<number>) {
  let c = -1
  for (let i = 0; i < bytes.length; i++) c = (c >>> 8) ^ crcTable[(c ^ bytes[i]) & 255]
  return ~c >>> 0
}
function pngChunk(type: string, bytes: Uint8Array) {
  const chunk = new Uint8Array(bytes.length + 12), view = new DataView(chunk.buffer)
  view.setUint32(0, bytes.length)
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i)
  chunk.set(bytes, 8)
  view.setUint32(bytes.length + 8, crc(chunk.subarray(4, bytes.length + 8)))
  return chunk
}
function png(image: Graphic) {
  const { width, height, data, kind } = image
  if (!data || !width || !height) return
  const colors = kind === 3 ? 4 : kind === 2 ? 3 : 1
  const stride = kind === 1 ? Math.ceil(width / 8) : width * colors
  if (![1, 2, 3].includes(kind ?? 0) || data.length < stride * height) return
  const rows = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  const head = new Uint8Array(13), view = new DataView(head.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  head.set([kind === 1 ? 1 : 8, kind === 3 ? 6 : kind === 2 ? 2 : 0], 8)
  const chunks = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    pngChunk('IHDR', head), pngChunk('IDAT', zlibSync(rows)), pngChunk('IEND', new Uint8Array())]
  const bytes = new Uint8Array(chunks.reduce((n, chunk) => n + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}
type ImageRegion = { x: number; y: number; w: number; h: number; transform: Matrix }
function extractRegion(image: Graphic, region: ImageRegion): Graphic | null {
  const { x, y, w: width, h: height } = region
  const { kind, data } = image
  if (!data || kind !== 2 && kind !== 3 || x < 0 || y < 0 || width <= 0 || height <= 0 ||
    x + width > image.width || y + height > image.height) return null
  const channels = kind === 3 ? 4 : 3, stride = width * channels
  const pixels = new Uint8Array(stride * height)
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * image.width + x) * channels
    pixels.set(data.subarray(start, start + stride), row * stride)
  }
  return { width, height, kind, data: pixels }
}

function mask(image: Graphic, color: string): Graphic {
  const { width, height, data } = image
  if (!data || data.length < Math.ceil(width / 8) * height) return image
  const stride = Math.ceil(width / 8), pixels = new Uint8Array(width * height * 4)
  const red = parseInt(color.slice(1, 3), 16), green = parseInt(color.slice(3, 5), 16), blue = parseInt(color.slice(5, 7), 16)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, set = (data[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1
      pixels[i] = red
      pixels[i + 1] = green
      pixels[i + 2] = blue
      pixels[i + 3] = set === Number(!!image.inverseDecode) ? 255 : 0
    }
  }
  return { width, height, kind: 3, data: pixels }
}
function object<T>(page: PDFPageProxy, id: string): Promise<T | null> {
  const store = id.startsWith('g_') ? page.commonObjs : page.objs
  return new Promise((resolve) => store.get(id, resolve, () => resolve(null)))
}
type Font = { name?: string; bold?: boolean; italic?: boolean; black?: boolean }
function font(name: string, f?: Font): Omit<Look, 'size' | 'color'> {
  const real = (f?.name || name || 'Arial').split(',')[0].replace(/^[A-Z]{6}\+/, '').trim()
  const weight = f?.black || /black|heavy/i.test(real) ? 900 : /semi-?bold|demi/i.test(real) ? 600
    : f?.bold || /bold/i.test(real) ? 700 : /light/i.test(real) ? 300 : 400
  const italic = !!f?.italic || /italic|oblique/i.test(real)
  let family = real.replace(/(?:PS(?:MT)?|MT)(?=-|$)/, '')
    .replace(/[-_, ]*(?:(?:Extra|Semi|Demi|Ultra|Medium)?(?:Bold|Light)|Demi|Italic|Oblique|Regular|Roman$|Book|Black|Heavy|Medium|MT)+$/i, '')
    .replace(/(?<=[a-z\d])(?=[A-Z])/g, ' ').replace(/[-_]+/g, ' ').trim()
  if (/^Times New$/i.test(family)) family = 'Times New Roman'
  if (/^sans.s?erif$/i.test(family)) family = 'Arial'
  if (family === 'serif') family = 'Times New Roman'
  if (family === 'monospace') family = 'Courier New'
  // Other programs write the free font of the same width into the PDF.
  const squeezed = family.toLowerCase().replace(/[^a-z]/g, '')
  if (/^(liberationserif|tinos|times|nimbusromno?|nimbusroman|texgyretermes)/.test(squeezed)) family = 'Times New Roman'
  else if (/^(liberationsans|arimo|helvetica|nimbussans)$/.test(squeezed)) family = 'Arial'
  else if (/^(liberationmono|cousine|courier|nimbusmono)/.test(squeezed)) family = 'Courier New'
  else if (squeezed === 'carlito') family = 'Calibri'
  else if (squeezed === 'caladea') family = 'Cambria'
  else if (squeezed === 'gelasio') family = 'Georgia'
  return { font: (family || real || 'Arial').slice(0, 80), weight, italic }
}

type ColorSample = { text: string; color: string }
type Graphics = { pictures: Picture[]; rules: Rule[]; colors: ColorSample[] }
type Store = { images: Map<string, string>; notes: Set<string>; r: Reading }
async function readGraphics(page: PDFPageProxy, viewport: Matrix, ops: Ops, store: Store): Promise<Graphics> {
  const { fnArray, argsArray } = await page.getOperatorList({ annotationMode: 0 })
  const pictures: Picture[] = [], rules: Rule[] = [], colors: ColorSample[] = []
  let state = { ctm: viewport, fill: black, stroke: black, width: 1, clip: undefined as Rect | undefined }
  const stack: typeof state[] = [], groups: boolean[] = []
  let softMasks = 0, clipping = false
  const decoded = new Map<object, string>()
  const unknownImage = () => store.notes.add('Some pictures could not be recovered from the PDF.')
  async function picture(image: Graphic | null, matrix: Matrix) {
    if (!image?.data) {
      unknownImage()
      return
    }
    const rect = bounds(matrix, 0, 0, 1, 1)
    const visible = state.clip ? intersect(rect, state.clip) : rect
    if (visible.right - visible.x < 2.8 || visible.bottom - visible.y < 2.8) return
    let key = decoded.get(image)
    if (!key) {
      key = [image.width, image.height, image.kind, crc(image.data)].join(':')
      if (!store.images.has(key)) {
        const bytes = png(image)
        if (!bytes) {
          unknownImage()
          return
        }
        const id = await store.r.keep(bytes)
        if (!/^[\w.-]{1,150}$/.test(id)) throw Error('A picture could not be stored with a valid ID.')
        store.images.set(key, id)
      }
      decoded.set(image, key)
    }
    const w = rect.right - rect.x, h = rect.bottom - rect.y
    const cut = (amount: number, size: number) => limit(round(amount / size), 0, 0.99)
    const crop = {
      left: cut(visible.x - rect.x, w), right: cut(rect.right - visible.right, w),
      top: cut(visible.y - rect.y, h), bottom: cut(rect.bottom - visible.bottom, h),
    }
    if (Math.abs(matrix[1]) > 0.05 || Math.abs(matrix[2]) > 0.05 || matrix[0] < 0 || matrix[3] > 0)
      store.notes.add('Rotated or reflected pictures use their measured bounding boxes.')
    pictures.push({ ...visible, key, page: page.pageNumber, ...(Object.values(crop).some(Boolean) ? { crop } : {}) })
  }
  async function readMask(source: Omit<Graphic, 'data'> & { data?: Graphic['data'] | string }) {
    const image = typeof source.data === 'string' ? await object<Graphic>(page, source.data) : source as Graphic
    return image ? mask(image, state.fill) : null
  }
  function rule(from: number[], to: number[], color: string, width: number) {
    const horizontal = close(from[1], to[1], 0.65), vertical = close(from[0], to[0], 0.65)
    if (horizontal === vertical) return
    const a = horizontal ? 0 : 1, start = Math.min(from[a], to[a]), end = Math.max(from[a], to[a])
    if (end - start >= 6) rules.push({ horizontal, pos: (from[1 - a] + to[1 - a]) / 2, from: start, to: end, color, width })
  }
  function path(args: unknown[]) {
    const [paint, payload, box] = args as [number, [Float32Array | null], Matrix | null]
    if (!box) return
    const rect = bounds(state.ctm, box[0], box[1], box[2], box[3])
    if (clipping) state = { ...state, clip: state.clip ? intersect(state.clip, rect) : rect }
    clipping = false
    if (softMasks || paint === ops.endPath) return
    const stroked = [ops.stroke, ops.closeStroke, ops.fillStroke, ops.eoFillStroke, ops.closeFillStroke, ops.closeEOFillStroke].includes(paint)
    if (!stroked) {
      const w = rect.right - rect.x, h = rect.bottom - rect.y
      if (w <= 2 && h >= 6) rule([rect.x + w / 2, rect.y], [rect.x + w / 2, rect.bottom], state.fill, w)
      if (h <= 2 && w >= 6) rule([rect.x, rect.y + h / 2], [rect.right, rect.y + h / 2], state.fill, h)
      return
    }
    // PDF.js compacts straight and curved segments into DrawOPS within constructPath.
    const data = payload?.[0], width = state.width * Math.hypot(state.ctm[0], state.ctm[1])
    if (!data || width > 3) return
    let first: number[] | undefined, last: number[] | undefined
    for (let j = 0; j < data.length;) {
      const op = data[j++]
      if (op === 4) {
        if (last && first) rule(last, first, state.stroke, width)
        last = first
      } else if (op === 0 || op === 1) {
        const next = point(state.ctm, data[j++], data[j++])
        if (op === 0) first = next
        else if (last) rule(last, next, state.stroke, width)
        last = next
      } else if (op === 2 || op === 3) {
        j += op === 2 ? 4 : 2
        last = point(state.ctm, data[j++], data[j++])
      } else break
    }
  }
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i], a = argsArray[i]
    switch (op) {
      case ops.save:
      case ops.paintFormXObjectBegin:
      case ops.beginGroup:
        stack.push(state)
        if (op === ops.paintFormXObjectBegin) {
          if (a?.[0]) state = { ...state, ctm: transform(state.ctm, a[0]) }
          if (a?.[1]) {
            const [x, y, right, bottom] = a[1]
            const clip = bounds(state.ctm, x, y, right, bottom)
            state = { ...state, clip: state.clip ? intersect(state.clip, clip) : clip }
          }
        }
        if (op === ops.beginGroup) {
          const soft = !!a?.[0]?.smask
          groups.push(soft)
          softMasks += Number(soft)
        }
        break
      case ops.restore:
      case ops.paintFormXObjectEnd:
      case ops.endGroup:
        state = stack.pop() ?? state
        if (op === ops.endGroup) softMasks -= Number(groups.pop() ?? false)
        break
      case ops.transform:
        state = { ...state, ctm: transform(state.ctm, a) }
        break
      case ops.setFillRGBColor:
        state = { ...state, fill: rgb(a[0]) }
        break
      case ops.setStrokeRGBColor:
        state = { ...state, stroke: rgb(a[0]) }
        break
      case ops.setLineWidth:
        state = { ...state, width: a[0] }
        break
      case ops.clip:
      case ops.eoClip:
        clipping = true
        break
      case ops.constructPath:
        path(a)
        break
      case ops.showText:
        if (!softMasks) {
          const text = (a[0] as (number | { unicode?: string })[]).map((g) => typeof g === 'number' ? '' : g?.unicode ?? '').join('')
          if (text.trim()) colors.push({ text, color: state.fill })
        }
        break
      case ops.paintImageXObject:
        if (!softMasks) await picture(await object(page, a[0]), state.ctm)
        break
      case ops.paintImageXObjectRepeat:
        if (!softMasks) {
          const [id, x, y, positions] = a, image = await object<Graphic>(page, id)
          for (let j = 0; j < positions.length; j += 2)
            await picture(image, transform(state.ctm, [x, 0, 0, y, positions[j], positions[j + 1]]))
        }
        break
      case ops.paintInlineImageXObject:
        if (!softMasks) await picture(a[0], state.ctm)
        break
      case ops.paintImageMaskXObject:
        if (!softMasks) await picture(await readMask(a[0]), state.ctm)
        break
      case ops.paintInlineImageXObjectGroup:
        if (!softMasks) for (const part of a[1] as ImageRegion[])
          await picture(extractRegion(a[0], part), transform(state.ctm, part.transform))
        break
      case ops.paintImageMaskXObjectGroup:
        if (!softMasks) for (const part of a[0])
          await picture(await readMask(part), transform(state.ctm, part.transform))
        break
      case ops.paintImageMaskXObjectRepeat:
        if (!softMasks) {
          const [source, a1, b1, c1, d1, positions] = a, image = await readMask(source)
          for (let j = 0; j < positions.length; j += 2)
            await picture(image, transform(state.ctm, [a1, b1, c1, d1, positions[j], positions[j + 1]]))
        }
        break
    }
  }
  return { pictures, rules, colors }
}

const lookKey = (f: Look) => [f.font, f.size, f.weight, f.italic, f.color].join('|')
const sameFace = (a: Look, b: Look) => a.font === b.font && close(a.size, b.size, 0.3) && a.weight === b.weight && a.italic === b.italic && a.color === b.color
const natural = (l: { look: Look }) => l.look.size * single(l.look.font)
const compact = (s: string) => s.normalize('NFKC').replace(/\s+/g, '')
function readSpans(items: TextItem[], styles: Record<string, TextStyle>, page: PDFPageProxy, matrix: Matrix, colors: ColorSample[], notes: Set<string>) {
  const fonts = new Map<string, ReturnType<typeof font>>()
  const byText = new Map<string, Set<string>>()
  const nonblack = colors.some((s) => s.color !== black)
  if (nonblack) for (const s of colors) {
    const key = compact(s.text)
    if (!byText.has(key)) byText.set(key, new Set())
    byText.get(key)!.add(s.color)
  }
  let cursor = 0, consumed = 0
  const spans: Span[] = []
  for (const item of items) {
    const text = item.str.trim()
    if (!text) continue
    let color = black
    if (nonblack) {
      const key = compact(text)
      for (let i = cursor; i < Math.min(colors.length, cursor + 8); i++) {
        const sample = compact(colors[i].text), found = sample.indexOf(key, i === cursor ? consumed : 0)
        if (found < 0) continue
        color = colors[i].color
        consumed = found + key.length
        cursor = i
        if (consumed >= sample.length) {
          cursor++
          consumed = 0
        }
        break
      }
      const exact = byText.get(key)
      if (exact?.size === 1) color = exact.values().next().value ?? color
    }
    const t = transform(matrix, item.transform), size = round(limit(Math.hypot(t[2], t[3]), 1))
    const s = styles[item.fontName], width = Math.abs(item.width * Math.hypot(matrix[0], matrix[1]))
    if (!Number.isFinite(t[4] + t[5] + width + size)) continue
    if (s?.vertical || Math.abs(t[1]) > Math.abs(t[0]) * 0.25)
      notes.add('Rotated or vertical text could not keep its original direction.')
    const family = s?.fontFamily ?? 'Arial'
    if (!fonts.has(item.fontName)) {
      const f = page.commonObjs.has(item.fontName) ? page.commonObjs.get(item.fontName)
        : page.objs.has(item.fontName) ? page.objs.get(item.fontName) : undefined
      fonts.set(item.fontName, font(family, f))
    }
    const look = { ...fonts.get(item.fontName)!, size, color }
    const ascent = limit(s?.ascent || 0.85, 0.55, 1.4) * size
    const descent = limit(-(s?.descent || -0.2), 0.05, 0.6) * size
    const leading = item.str.length - item.str.trimStart().length, trailing = item.str.length - item.str.trimEnd().length
    const x = t[4] + leading * size * 0.24, y = t[5]
    spans.push({ text, x, right: Math.max(x, t[4] + width - trailing * size * 0.24), y: y - ascent,
      bottom: y + descent, baseline: y, ascent, descent, look, rtl: item.dir === 'rtl' })
  }
  return spans
}

function makeLine(spans: Span[], page: number): Line {
  const anchor = popular(spans, (s) => Math.round(s.baseline * 2), (s) => s.text.length * s.look.size)!
  const usual = spans.filter((s) => close(s.baseline, anchor.baseline, 1.2))
  const look = popular(usual, (s) => lookKey(s.look), (s) => s.text.length)!.look
  const tabs: number[] = []
  let previous: Span | undefined, text = '', edges: Rect = spans[0]
  const rtl = spans.every((s) => s.rtl)
  spans.sort((a, b) => rtl ? b.x - a.x : a.x - b.x)
  for (const span of spans) {
    const join = gap(previous, span, look, rtl)
    if (join === '\t') tabs.push(span.x)
    text += join + span.text
    edges = extent(edges, span)
    previous = span
  }
  return { x: edges.x, y: edges.y, right: edges.right, bottom: edges.bottom, baseline: anchor.baseline, spans, look, text, pageIndex: page, tabs }
}
function gap(previous: Span | undefined, span: Span, look: Look, rtl = false) {
  if (!previous) return ''
  const d = rtl ? previous.x - span.right : span.x - previous.right
  if (d >= Math.max(13, look.size * 1.25)) return '\t'
  return d >= Math.min(previous.look.size, span.look.size) * 0.14 ? ' ' : ''
}
function readLines(spans: Span[], page: number) {
  const groups: { baseline: number; spans: Span[] }[] = []
  for (const s of spans.sort((a, b) => a.baseline - b.baseline || a.x - b.x)) {
    const last = groups.at(-1)
    if (last && close(last.baseline, s.baseline, Math.max(1, s.look.size * 0.09))) last.spans.push(s)
    else groups.push({ baseline: s.baseline, spans: [s] })
  }
  for (let i = 0; i < groups.length; i++) {
    const s = groups[i]
    const size = Math.max(...s.spans.map((p) => p.look.size))
    for (const target of [groups[i - 1], groups[i + 1]]) {
      if (!target?.spans.length || !s.spans.length) continue
      const main = target.spans[0]
      if (size > main.look.size * 0.85 || !close(s.baseline, target.baseline, main.look.size * 0.65)) continue
      if (!s.spans.every((p) => target.spans.some((t) => close(t.right, p.x, 1.8) || close(p.right, t.x, 1.8)))) continue
      target.spans.push(...s.spans)
      s.spans = []
    }
  }
  return groups.filter((g) => g.spans.length).map((g) => makeLine(g.spans, page))
}

type Band = NonNullable<Page['header']>
type Slot = 'left' | 'center' | 'right'
type Numbering = NonNullable<Page['numbers']>
const formats: Numbering[] = ['decimal', 'upperRoman', 'lowerRoman', 'upperLetter', 'lowerLetter']
function countOf(text: string, format: Numbering) {
  if (format === 'decimal') return /^\d{1,4}$/.test(text) ? Number(text) : undefined
  const upper = text.toUpperCase()
  if (format.startsWith('upper') ? text !== upper : text !== text.toLowerCase()) return
  if (format.endsWith('Letter'))
    return /^[A-Z]{1,2}$/.test(upper) ? [...upper].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) : undefined
  if (!/^[IVXLCDM]{1,12}$/.test(upper)) return
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
  const n = [...upper].reduce((sum, c, i) => sum + values[c] * (values[c] < values[upper[i + 1]] ? -1 : 1), 0)
  if (n <= 9999 && number(n, format) === text) return n
}
function pageField(text: string) {
  const m = /^(?:(Page|Halaman)\s+)?(\d{1,4}|[A-Za-z]{1,7})(?:(\s*(?:\/|of|dari)\s*)\d{1,4})?$/i.exec(text)
  if (!m) return
  const values = new Map<Numbering, number>()
  for (const format of formats) {
    const n = countOf(m[2], format)
    if (n !== undefined) values.set(format, n)
  }
  if (!values.size) return
  return { text: (m[1] ? m[1] + ' ' : '') + '{page}' + (m[3] ? m[3] + '{pages}' : ''), values }
}
const side = (l: Rect, left: number, right: number): Slot => {
  const center = (l.x + l.right) / 2
  if (close(center, (left + right) / 2, Math.max(3, (right - left) * 0.035))) return 'center'
  return center < (left + right) / 2 ? 'left' : 'right'
}
type BandLine = { line: Line; source: Line; index: number; foot: boolean; slot: Slot; height: number; field?: ReturnType<typeof pageField> }

function bands(sheets: Sheet[]) {
  const candidates: BandLine[] = []
  const indexes = new Map<Line, BandLine>()
  const lineGroups = new Map<string, BandLine[]>()
  for (const [index, sheet] of sheets.entries()) {
    const { lines, width, height } = sheet
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i], foot = line.baseline > height / 2
      if (foot ? i < lines.length - 4 || line.baseline < height * 0.84 : i > 3 || line.baseline > height * 0.16) continue
      const neighbor = lines[i + (foot ? -1 : 1)]
      const distance = foot ? height - line.baseline : line.baseline
      for (const part of bandParts(line)) {
        const field = pageField(part.text)
        if (neighbor && distance > 28 && Math.abs(line.baseline - neighbor.baseline) < natural(line) * (field ? 1.4 : 1.8)) continue
        const slot = side(part, 0, width), key = [foot, slot, field?.text ?? part.text].join('|')
        const entry = { line: part, source: line, index, foot, slot, height: distance, field }
        if (!lineGroups.has(key)) lineGroups.set(key, [])
        lineGroups.get(key)!.push(entry)
        candidates.push(entry)
      }
    }
  }
  const numbers = new Map<number, { numbers: Numbering; value: number }>()
  for (const group of lineGroups.values()) {
    const clusters: BandLine[][] = []
    for (const entry of group.sort((a, b) => a.height - b.height)) {
      const cluster = clusters.at(-1)
      if (cluster && close(cluster[0].height, entry.height, 2.5)) cluster.push(entry)
      else clusters.push([entry])
    }
    for (const cluster of clusters) {
      const ordered = cluster.sort((a, b) => a.index - b.index)
      if (!ordered[0].field) {
        if (new Set(ordered.map((e) => e.index)).size < Math.max(2, Math.ceil(sheets.length * 0.35))) continue
        for (const e of ordered) indexes.set(e.line, e)
        continue
      }
      const byIndex = new Map(ordered.map((e) => [e.index, e]))
      const matched = new Map<number, { numbers: Numbering; value: number }>()
      for (const e of ordered) {
        for (const format of formats) {
          const value = e.field?.values.get(format)
          if (value === undefined) continue
          const next = byIndex.get(e.index + 1)?.field?.values.get(format)
          const after = byIndex.get(e.index + 2)?.field?.values.get(format)
          if (next !== value + 1 && after !== value + 2) continue
          matched.set(e.index, { numbers: format, value })
          if (next !== undefined && next === value + 1) matched.set(e.index + 1, { numbers: format, value: next })
          if (after !== undefined && after === value + 2) matched.set(e.index + 2, { numbers: format, value: after })
          break
        }
      }
      for (const e of ordered) {
        const first = e.index === ordered[0].index && matched.has(e.index + 1)
        if (!matched.has(e.index) && (first || sheets.length === 1 && e.foot && e.height < 55 && (e.field?.values.get('decimal') ?? Infinity) <= 100)) {
          const f = formats.find((format) => e.field?.values.has(format))
          const value = f && e.field?.values.get(f)
          if (f && value !== undefined) matched.set(e.index, { numbers: f, value })
        }
        const found = matched.get(e.index)
        if (!found) continue
        indexes.set(e.line, e)
        if (!numbers.has(e.index)) numbers.set(e.index, found)
      }
    }
  }
  const perPage: BandLine[][] = sheets.map(() => [])
  const removed = new Map<Line, Set<Span>>()
  for (const e of candidates) if (indexes.has(e.line)) {
    perPage[e.index].push(e)
    if (!removed.has(e.source)) removed.set(e.source, new Set())
    const spans = removed.get(e.source)!
    for (const span of e.line.spans) spans.add(span)
  }
  for (const sheet of sheets) sheet.lines = sheet.lines.flatMap((l) => {
    const omit = removed.get(l)
    if (!omit) return [l]
    const spans = l.spans.filter((s) => !omit.has(s))
    return spans.length ? [makeLine(spans, l.pageIndex)] : []
  })
  return { perPage, numbers }
}
function bandParts(line: Line) {
  if (!line.tabs.length) return [line]
  const parts: Line[] = []
  let group: Span[] = []
  for (const s of line.spans) {
    const previous = group.at(-1)
    if (previous && s.x - previous.right > Math.max(24, line.look.size * 2.2)) {
      parts.push(makeLine(group, line.pageIndex))
      group = []
    }
    group.push(s)
  }
  if (!parts.length) return [line]
  if (group.length) parts.push(makeLine(group, line.pageIndex))
  return parts
}
function band(entries: BandLine[], foot: boolean, sheet: Sheet, m: Margins): Band | undefined {
  const first = entries.find((e) => e.foot === foot)
  if (!first) return
  const { line } = first
  const height = foot ? sheet.height - line.baseline - (line.bottom - line.baseline)
    : line.baseline - natural(line) + (line.bottom - line.baseline)
  const data: Band = { distance: limit(mm(height)), font: line.look.font, size: line.look.size, color: line.look.color }
  for (const e of entries) {
    if (e.foot !== foot) continue
    const slot = side(e.line, m.left, sheet.width - m.right)
    const text = e.field?.text ?? e.line.text
    data[slot] = [data[slot], text].filter(Boolean).join('\n').slice(0, 500)
  }
  return data
}

function measureMargins(sheets: Sheet[], lines: Line[], body: Look, notes: Set<string>): Margins {
  const anchors = lines.filter((l) => sameFace(l.look, body) && !l.tabs.length)
  const eligible = anchors.length >= 3 ? lines.filter((l) => !l.tabs.length) : lines
  const widths = sheets[0].width
  const column = eligible.filter((l) => l.right - l.x > widths * 0.36 || !close(l.x + l.right, widths, 7))
  let left = Infinity, right = Infinity
  for (const l of column) {
    left = Math.min(left, l.x)
    right = Math.min(right, sheets[l.pageIndex].width - l.right)
  }
  // Centered or inset-only pages do not identify either side of the text column.
  if (!Number.isFinite(left + right) || left > widths * 0.21 || right > widths * 0.21 ||
    !eligible.some((l) => !l.tabs.length && (close(l.x, left, 2) || close(sheets[l.pageIndex].width - l.right, right, 2)))) {
    left = Math.min(Number.isFinite(left) ? left : 72, 72)
    right = Math.min(Number.isFinite(right) ? right : 72, 72)
    notes.add('Some page margins could only be estimated from the text.')
  }
  const tops: number[] = [], bottoms: { line: Line; distance: number }[] = []
  for (const sheet of sheets) {
    const first = sheet.lines[0], last = sheet.lines.at(-1)
    if (first) tops.push(first.baseline - natural(first) + lastDescent(first))
    if (last && last.baseline > sheet.height * 0.72) bottoms.push({ line: last, distance: sheet.height - last.bottom })
  }
  const top = tops.length ? Math.min(...tops) : 72
  const fullest = bottoms.sort((a, b) => a.distance - b.distance)[0]
  const bottom = fullest ? fullest.distance - natural(fullest.line) : 72
  if (!fullest) notes.add('The bottom margin could only be estimated because no page was full.')
  return { left: limit(left), right: limit(right), top: limit(top), bottom: limit(bottom) }
}
const lastDescent = (l: Line) => l.spans.find((s) => close(s.baseline, l.baseline, 1))?.descent ?? l.look.size * 0.2
function setup(sheet: Sheet, m: Margins): Partial<Page> {
  const landscape = sheet.width > sheet.height
  const width = mm(Math.min(sheet.width, sheet.height)), height = mm(Math.max(sheet.width, sheet.height))
  const named = (Object.keys(papers) as (keyof typeof papers)[]).find((p) =>
    close(papers[p][0], width, 0.6) && close(papers[p][1], height, 0.6))
  return { paper: named ?? 'custom', width: limit(width, 1), height: limit(height, 1), landscape,
    left: limit(mm(m.left)), right: limit(mm(m.right)), top: limit(mm(m.top)), bottom: limit(mm(m.bottom)) }
}

function mergedRules(rules: Rule[], horizontal: boolean) {
  const groups: Rule[][] = []
  for (const r of rules.filter((r) => r.horizontal === horizontal).sort((a, b) => a.pos - b.pos)) {
    const group = groups.at(-1)
    if (group && close(group[0].pos, r.pos, 0.8)) group.push(r)
    else groups.push([r])
  }
  return groups.flatMap((group) => {
    const merged: Rule[] = []
    for (const r of group.sort((a, b) => a.from - b.from)) {
      const last = merged.at(-1)
      if (last && r.from <= last.to + 1) last.to = Math.max(last.to, r.to)
      else merged.push({ ...r, pos: group[0].pos })
    }
    return merged
  })
}

type TableBlock = Pick<Table, 'widths' | 'rows' | 'border' | 'stroke'>
type Grid = Rect & { table: TableBlock }
function findGrids(sheet: Sheet, body: Look) {
  const horizontal = mergedRules(sheet.rules, true), vertical = mergedRules(sheet.rules, false)
  const byWidth = new Map<string, Rule[]>()
  for (const r of horizontal) {
    if (r.to - r.from < 18) continue
    const k = [Math.round(r.from / 3), Math.round(r.to / 3)].join(':')
    if (!byWidth.has(k)) byWidth.set(k, [])
    byWidth.get(k)!.push(r)
  }
  const grids: Grid[] = []
  for (const group of byWidth.values()) {
    if (group.length < 3) continue
    let ys: Rule[] = [], xs: number[] = []
    function end() {
      if (ys.length < 3 || ys.length > 1001 || xs.length < 2 || xs.length > 81) return
      const y = ys[0].pos, bottom = ys.at(-1)!.pos, x = xs[0], right = xs.at(-1)!
      const rows: Table['rows'] = ys.slice(1).map(() => xs.slice(1).map(() => ({ runs: [] })))
      const lines = sheet.lines.filter((l) => l.baseline > y && l.baseline < bottom && l.x < right && l.right > x)
      let row = 0
      for (const l of lines) {
        while (row < rows.length - 1 && l.baseline > ys[row + 1].pos) row++
        let col = 0
        const cells: Span[][] = []
        for (const s of l.spans) {
          if (s.x < x - 0.8 || s.x >= right) continue
          while (col < xs.length - 2 && s.x >= xs[col + 1]) col++
          const cell = cells[col] ??= []
          cell.push(s)
        }
        for (const [col, spans] of cells.entries()) {
          if (!spans?.length) continue
          const cell = rows[row][col]
          if (cell.runs.length) cell.runs.push({ text: '\n' })
          const line = makeLine(spans, l.pageIndex)
          addRuns(cell.runs, lineRuns(line, body))
          const a = side(line, xs[col], xs[col + 1])
          if (a === 'center' && close(line.x + line.right, xs[col] + xs[col + 1], 3)) cell.align = 'center'
        }
      }
      if (rows.flat().filter((c) => c.runs.length).length < 2) return
      grids.push({ x, y, right, bottom,
        table: { widths: xs.slice(1).map((v, i) => limit(mm(v - xs[i]), 1)), rows,
          border: ys[0].color, stroke: limit(ys[0].width) } })
    }
    for (let i = 1; i < group.length; i++) {
      const top = group[i - 1], bottom = group[i]
      const cols = vertical.filter((r) => r.from <= top.pos + 1.4 && r.to >= bottom.pos - 1.4 &&
        r.pos >= top.from - 1.4 && r.pos <= top.to + 1.4).map((r) => r.pos)
      const distinct = cols.filter((x, j) => j === 0 || !close(x, cols[j - 1]))
      const valid = distinct.length >= 2 && close(distinct[0], top.from, 1.4) && close(distinct.at(-1)!, top.to, 1.4)
      const same = valid && xs.length === distinct.length && xs.every((v, j) => close(v, distinct[j]))
      if (!same) {
        end()
        ys = []
        xs = []
      }
      if (!valid) continue
      if (!ys.length) {
        ys.push(top)
        xs = distinct
      }
      ys.push(bottom)
    }
    end()
  }
  return grids
}

function addRuns(to: DocRun[], runs: DocRun[]) {
  for (const { text, ...format } of runs) {
    const previous = to.at(-1)
    if (previous && previous.text.length + text.length <= 100_000 && JSON.stringify({ ...previous, text: '' }) === JSON.stringify({ text: '', ...format }))
      previous.text += text
    else if (text) for (let i = 0; i < text.length; i += 100_000) to.push({ text: text.slice(i, i + 100_000), ...format })
  }
}
function lineRuns(line: Line, look: Look) {
  const runs: DocRun[] = []
  let prev: Span | undefined
  for (const span of line.spans) {
    const raised = line.baseline - span.baseline, up = Math.abs(raised) > line.look.size * 0.14 && span.look.size < line.look.size * 0.9
      ? raised > 0 ? 'super' : 'sub' : undefined
    const separator = gap(prev, span, line.look, span.rtl)
    const f = span.look
    if (separator && up) addRuns(runs, [{ text: separator }])
    addRuns(runs, [{
      text: (up ? '' : separator) + span.text,
      ...(f.font !== look.font ? { font: f.font } : {}),
      ...(!up && !close(f.size, look.size, 0.15) ? { size: f.size } : {}),
      ...((f.weight >= 600) !== (look.weight >= 600) ? { bold: f.weight >= 600 } : {}),
      ...(f.italic !== look.italic ? { italic: f.italic } : {}),
      ...(f.color !== look.color ? { color: f.color } : {}),
      ...(up ? { up } : {}),
    }])
    prev = span
  }
  return runs
}
type Label = { length: number; pattern: string; count?: number; depth?: number; numbering?: Style['numbering']; list?: 'number' | 'bullet'; standalone?: boolean }
function label(l: Line, body: Look): Label | undefined {
  const text = l.text
  const chapter = /^BAB +([IVXLCDM]+)(\s+|$)/i.exec(text)
  if (chapter && countOf(chapter[1].toUpperCase(), 'upperRoman') !== undefined)
    return { length: chapter[0].length, pattern: 'BAB {I}', count: countOf(chapter[1].toUpperCase(), 'upperRoman'), depth: 1,
      numbering: 'chapter', standalone: chapter[0].length === text.length }
  const decimal = /^(\d{1,4}(?:\.\d{1,4}){1,3})(\.?)(\s+)(?=\S)/.exec(text)
  if (decimal) {
    const components = decimal[1].split('.')
    return { length: decimal[0].length, pattern: components.map(() => '{1}').join('.') + decimal[2],
      count: Number(components.at(-1)), depth: components.length, numbering: 'decimal' }
  }
  const bullet = /^([•◦▪○●–—-])\s+(?=\S)/.exec(text)
  if (bullet) return { length: bullet[0].length, pattern: bullet[1], list: 'bullet' }
  const found = /^(\(?)(\d{1,4}|[A-Za-z]{1,7})([.)])\s+(?=\S)/.exec(text)
  if (!found || found[1] && found[3] !== ')') return
  const [, open, token, end] = found
  const format = /^\d/.test(token) ? 'decimal' : token.length > 1 || /^[ivx]$/i.test(token) && (open || end === ')')
    ? token === token.toUpperCase() ? 'upperRoman' : 'lowerRoman'
    : token === token.toUpperCase() ? 'upperLetter' : 'lowerLetter'
  const count = countOf(token, format)
  if (count === undefined) return
  const placeholder = { decimal: /^0\d$/.test(token) ? '01' : '1', upperLetter: 'A', lowerLetter: 'a', upperRoman: 'I', lowerRoman: 'i' }[format]
  const pattern = open + '{' + placeholder + '}' + end
  const heading = end === '.' && (l.look.weight >= 600 && body.weight < 600 || l.look.size > body.size + 0.5) &&
    (format === 'decimal' || format === 'upperLetter')
  return heading ? { length: found[0].length, pattern, count, depth: format === 'decimal' ? 3 : 2,
    numbering: format === 'decimal' ? 'number' : 'alpha' } : { length: found[0].length, pattern, count, list: 'number' }
}

type Paragraph = { lines: Line[]; label?: Label; style: string; format: Style; runs: DocRun[]; level?: number; start?: number }
type Flow = { y: number; paragraph: Paragraph } | { y: number; table: TableBlock } |
  { y: number; picture: Picture; align?: Slot; repeat?: boolean; hangs?: number } | { y: number; page: Partial<Page> | null }

const lineFactor = (gap: number, l: Line) => {
  const ratio = gap / natural(l)
  return [1, 1.15, 1.5, 2].find((v) => Math.abs(v - ratio) <= v * 0.04) ?? round(limit(ratio, 0.5, 12))
}
function sectionRole(l: Line, body: Look, align: Slot, tag?: Label) {
  if (tag?.depth) return 'heading' + tag.depth
  if (tag?.list) return 'list'
  if (align === 'center' && /^(?:Gambar|Figure|Fig\.|Tabel|Table)\s+\d/i.test(l.text)) return 'caption'
  if (l.look.size >= body.size + 1) return align === 'center' && l.pageIndex === 0 ? 'title' : 'heading1'
  if (l.look.weight >= 600 && align === 'center' && l.text.length < 100) return l.pageIndex === 0 ? 'title' : 'heading2'
  if (l.look.weight >= 600 && body.weight < 600 && align === 'left' && l.text.length < 85) return 'heading3'
  return 'body'
}
function alignment(l: Line, m: Margins, width: number): Slot {
  const left = m.left, right = width - m.right
  if (close(l.right, right, 2.7) && l.x > left + (right - left) * 0.48) return 'right'
  if (close(l.x + l.right, left + right, 5) && l.x > left + 7 && l.right < right - 7 && !l.tabs.length) return 'center'
  return 'left'
}
const lower = /^\p{Ll}/u
function canJoin(a: Line, b: Line, margin: Margins, width: number, first: Line, heading: string, tag?: Label, baseline?: number, across = false) {
  if (!sameFace(a.look, b.look) || a.tabs.length && !tag?.list || b.tabs.length || !b.text) return false
  const distance = b.baseline - a.baseline
  const n = natural(a)
  if (!across && (distance < n * 0.7 || distance > n * 2.12 || baseline && !close(distance, baseline, Math.max(1.4, baseline * 0.08)))) return false
  const aa = alignment(a, margin, width), ba = alignment(b, margin, width)
  if (aa !== ba) return false
  if (aa !== 'left') return !across && !tag?.depth && close(distance, baseline ?? n, n * 0.18)
  if (heading !== 'body' && heading !== 'list') return false
  if (a !== first && !close(a.x, b.x, 2.9) || a === first && b.x > a.x + 3 && !tag?.list && !across) return false
  const available = width - margin.right - a.right
  const firstWord = b.text.match(/^\S+/)?.[0].length ?? 0
  return available < Math.max(13, firstWord * b.look.size * 0.62 + b.look.size * 0.4) || !across && a === first && !!tag?.list && b.x > a.x + 3
}
function removePrefix(runs: DocRun[], count: number) {
  const result = []
  for (const run of runs) {
    const n = Math.min(count, run.text.length)
    count -= n
    if (n !== run.text.length) result.push({ ...run, text: run.text.slice(n) })
  }
  return result
}
function paragraphRuns(p: Paragraph, hard: boolean) {
  const look = p.format as Look, runs: DocRun[] = []
  for (const [i, l] of p.lines.entries()) {
    let next = lineRuns(l, look)
    if (!i && p.label) next = removePrefix(next, p.label.length)
    if (i && runs.length) {
      const last = runs.at(-1)!, start = next[0]?.text ?? ''
      const hyphen = !hard && /\p{L}{2}[-\u00ad\u2010]$/u.test(last.text) && lower.test(start)
      if (hyphen) last.text = last.text.slice(0, -1)
      else addRuns(runs, [{ text: hard ? '\n' : ' ' }])
    }
    addRuns(runs, next)
  }
  return runs.filter((r) => r.text)
}

function labelEnd(l: Line, length: number) {
  let previous: Span | undefined
  for (const s of l.spans) {
    length -= gap(previous, s, l.look, s.rtl).length
    if (length <= 0) return s.x
    if (length < s.text.length) return s.x + (s.right - s.x) * length / s.text.length
    length -= s.text.length
    previous = s
  }
}
function measureParagraph(p: Paragraph, m: Margins, width: number, lineDefault: number) {
  const first = p.lines[0], rest = p.lines.slice(1), tag = p.label
  const align = alignment(first, m, width)
  const normal = median(rest.map((l) => l.x)) ?? first.x
  const listText = tag?.list ? labelEnd(first, tag.length) : undefined
  const left = align === 'left' ? rest.length && tag?.list ? normal : listText ?? normal : m.left
  const step = median(p.lines.slice(1).flatMap((l, i) => l.pageIndex === p.lines[i].pageIndex ? [l.baseline - p.lines[i].baseline] : []))
  const full = p.lines.slice(0, -1).filter((l) => close(l.right, width - m.right, 3))
  const justify = align === 'left' && p.style === 'body' && full.length && full.length >= p.lines.length - 2
    && p.lines.at(-1)!.right < width - m.right - 2
  const tabs: Stop[] = []
  for (const line of p.lines) {
    for (const x of line.tabs) {
      const at = mm(x - m.left)
      if (x === listText || at < 0 || at > 1200 || tabs.some((t) => close(t.at, at, 0.5))) continue
      tabs.push({ at })
      if (tabs.length === 20) break
    }
    if (tabs.length === 20) break
  }
  const firstIndent = align === 'left' && (rest.length || listText) ? mm(first.x - left) : 0
  p.format = {
    ...first.look, before: 0, after: 0, line: step && !tag?.standalone ? lineFactor(step, first) : p.style === 'body' ? lineDefault : 1,
    align: justify ? 'justify' : align,
    left: limit(mm(left - m.left)), first: limit(firstIndent, -1200), right: 0,
    numbering: tag?.numbering ?? 'none', marker: tag?.pattern ?? '',
    tabs: tabs.sort((a, b) => a.at - b.at), keep: false, pageBreak: false,
  }
  // Short lines cannot establish a right indent. A repeated edge on wrap lines can.
  const edges = p.lines.slice(0, -1).map((l) => l.right)
  const edge = median(edges)
  if (align === 'left' && edge && edges.length >= 2 && edges.every((v) => close(v, edge, 2.4)) && edge < width - m.right - 6)
    p.format.right = limit(mm(width - m.right - edge))

  p.runs = paragraphRuns(p, align !== 'left' || first.tabs.length > 0 && !tag?.list || !!tag?.standalone)
}

function repeatPictures(sheets: Sheet[]) {
  const positions = new Map<string, Set<number>>(), keys = new Map<Picture, string>()
  for (const [i, sheet] of sheets.entries()) for (const p of sheet.pictures) {
    if (p.y > sheet.height * 0.16) continue
    const key = [p.key, p.x, p.y, p.right, p.bottom].map((v) => typeof v === 'number' ? Math.round(v / 2) : v).join(':')
    if (!positions.has(key)) positions.set(key, new Set())
    positions.get(key)!.add(i)
    keys.set(p, key)
  }
  const repeats = new Set<string>()
  if (sheets.length > 1) for (const [key, pages] of positions) if (pages.size === sheets.length) repeats.add(key)
  return { keys, repeats }
}

function pictureFlow(picture: Picture, sheet: Sheet, m: Margins, repeat: boolean): Flow {
  const { x, right, y, bottom } = picture
  const mid = (m.left + sheet.width - m.right) / 2
  const centered = close((x + right) / 2, mid, 4.5)
  const overlaps = sheet.lines.some((l) => l.y < bottom - 1 && l.bottom > y + 1)
  const follows = sheet.lines.some((l) => l.y >= bottom - 1 && l.y - bottom < natural(l) * 2.3)
  const followsText = sheet.lines.some((l) => l.bottom <= y + 1 && y - l.bottom < natural(l) * 2.3)
  return { y, picture, ...(repeat ? { repeat: true } : {}),
    ...(centered && !overlaps && !repeat && follows && (followsText || close(y, m.top, 5)) ? { align: 'center' } : {}) }
}

type Bands = ReturnType<typeof bands>
function sectionSetup(index: number, sheets: Sheet[], m: Margins, b: Bands) {
  const sheet = sheets[index], n = b.numbers.get(index), next = b.numbers.get(index + 1)
  const useNext = !n && next && index === 0
  const firstHeader = band(b.perPage[index], false, sheet, m), firstFooter = band(b.perPage[index], true, sheet, m)
  const nextHeader = index === 0 && sheets.length > 1 ? band(b.perPage[index + 1], false, sheets[index + 1], m) : undefined
  const nextFooter = index === 0 && sheets.length > 1 ? band(b.perPage[index + 1], true, sheets[index + 1], m) : undefined
  const slots: Slot[] = ['left', 'center', 'right']
  const headerDiffers = nextHeader && slots.some((s) => nextHeader[s] !== firstHeader?.[s])
  const footerDiffers = nextFooter && slots.some((s) => nextFooter[s] !== firstFooter?.[s])
  const differentFirst = !!(headerDiffers || footerDiffers)
  return {
    ...setup(sheet, m), showNumbers: !!(n || useNext), differentFirst,
    ...(n ? { numbers: n.numbers, start: n.value } : useNext ? { numbers: next.numbers, start: Math.max(0, next.value - 1) } : {}),
    ...(firstHeader || nextHeader ? { header: headerDiffers ? nextHeader : firstHeader ?? nextHeader } : {}),
    ...(firstFooter || nextFooter ? { footer: footerDiffers ? nextFooter : firstFooter ?? nextFooter } : {}),
    ...(differentFirst && firstHeader ? { firstHeader } : {}),
    ...(differentFirst && firstFooter ? { firstFooter } : {}),
  }
}

async function readFlow(sheets: Sheet[], m: Margins, body: Look, b: Bands, yieldThread: () => Promise<void>) {
  const flow: Flow[] = []
  const repeated = repeatPictures(sheets), drawn = new Set<string>()
  let current: Paragraph | undefined, step: number | undefined
  let numbering = b.numbers.get(0) ?? (b.numbers.get(1) ? { ...b.numbers.get(1)!, value: b.numbers.get(1)!.value - 1 } : undefined)
  let sectionIndex = 0
  for (const [i, sheet] of sheets.entries()) {
    if (i && i % 8 === 0) await yieldThread()
    const grids = findGrids(sheet, body)
    const events: (Flow | Line)[] = grids.map((g) => ({ y: g.y, table: g.table }))
    for (const l of sheet.lines) {
      const grid = grids.find((g) => g.y < l.baseline && g.bottom > l.baseline && g.right > l.x && g.x < l.right)
      const remaining = grid ? l.spans.filter((s) => s.x < grid.x - 0.8 || s.x >= grid.right) : l.spans
      if (remaining.length) events.push(remaining.length === l.spans.length ? l : makeLine(remaining, i))
    }
    for (const picture of sheet.pictures) {
      const key = repeated.keys.get(picture), repeat = !!key && repeated.repeats.has(key)
      if (repeat && drawn.has(key!)) continue
      if (repeat) drawn.add(key!)
      events.push(pictureFlow(picture, sheet, m, repeat))
    }
    events.sort((a, b) => a.y - b.y)
    if (i) {
      const prev = sheets[i - 1], last = prev.lines.at(-1), first = sheet.lines[0], n = b.numbers.get(i)
      const full = last && last.bottom >= prev.height - m.bottom - natural(last) * 1.85
      const geometry = !close(sheet.width, prev.width, 2) || !close(sheet.height, prev.height, 2)
      const renumber = n && (!numbering || n.numbers !== numbering.numbers || n.value !== numbering.value + i - sectionIndex)
      if (geometry || renumber) {
        flow.push({ y: 0, page: sectionSetup(i, sheets, m, b) })
        numbering = n
        sectionIndex = i
        current = undefined
      } else if (!full || !first || first.text.match(/^BAB\s+[IVXLCDM]+(?:\s|$)/i)) {
        flow.push({ y: 0, page: null })
        current = undefined
      }
    }
    for (const e of events) {
      if (!('spans' in e)) {
        flow.push(e)
        if (!('picture' in e) || e.align) current = undefined
        continue
      }
      const tag = label(e, body), align = alignment(e, m, sheet.width)
      const style = sectionRole(e, body, align, tag)
      const first = current?.lines[0], prev = current?.lines.at(-1)
      const across = prev && prev.pageIndex !== e.pageIndex
      const chapterTitle = current?.label?.standalone && current.lines.length === 1 && prev && !across && !tag &&
        close(e.baseline - prev.baseline, natural(prev), natural(prev) * 0.35) && align === 'center'
      const continuation = !tag && (!across || e.y < m.top + natural(e) * 2.5)
      if (current && first && prev && (chapterTitle || continuation &&
        canJoin(prev, e, m, sheet.width, first, current.style, current.label, step, across))) {
        current.lines.push(e)
        if (!across) step ??= e.baseline - prev.baseline
      } else {
        current = { lines: [e], label: tag, style, format: {}, runs: [] }
        flow.push({ y: e.y, paragraph: current })
        step = undefined
      }
    }
  }

  const bodySteps: number[] = []
  for (const e of flow) if ('paragraph' in e && e.paragraph.style === 'body') {
    for (let i = 1; i < e.paragraph.lines.length; i++) {
      const a = e.paragraph.lines[i - 1], l = e.paragraph.lines[i]
      if (a.pageIndex === l.pageIndex) bodySteps.push(lineFactor(l.baseline - a.baseline, a))
    }
  }
  const lineDefault = popular(bodySteps, (x) => x) ?? 1

  let previous: Paragraph | undefined, hanging: Extract<Flow, { picture: Picture }>[] = []
  const lists: number[] = [], headings: number[] = [], indents: number[] = []
  for (const e of flow) {
    if (!('paragraph' in e)) {
      if ('picture' in e && !e.align && !e.repeat) hanging.push(e)
      if (!('picture' in e) || e.align) previous = undefined
      if ('page' in e || 'table' in e) lists.length = indents.length = 0
      continue
    }
    const p = e.paragraph, first = p.lines[0], tag = p.label
    measureParagraph(p, m, sheets[first.pageIndex].width, lineDefault)
    const last = previous?.lines.at(-1)
    if (previous && last?.pageIndex === first.pageIndex) {
      const before = first.baseline - natural(first) + lastDescent(first)
      const after = last.baseline + lastDescent(last)
      const leading = natural(last) * ((previous.format.line ?? 1) - 1)
      const spacing = limit(round(before - after - leading))
      const own = p.style.startsWith('heading') || p.style === 'title'
      if (own) p.format.before = spacing
      else previous.format.after = spacing
      // A picture between two paragraphs goes down with the second when the first gets longer.
      for (const v of hanging) if (v.picture.page === first.pageIndex + 1) v.hangs = own ? after + leading : before
    }
    hanging = []
    if (tag?.list) {
      const x = first.x
      while (indents.length && x < indents.at(-1)! - 2.2) indents.pop()
      if (!indents.length || x > indents.at(-1)! + 2.2) {
        if (indents.length < 9) indents.push(x)
      }
      p.level = indents.length - 1
      const expected = (lists[p.level] ?? 0) + 1
      lists.length = p.level + 1
      lists[p.level] = tag.count ?? expected
      if (tag.count !== undefined && tag.count !== expected) p.start = tag.count
    } else {
      lists.length = indents.length = 0
      if (tag?.depth) {
        const i = tag.depth - 1, expected = (headings[i] ?? 0) + 1
        headings.length = tag.depth
        for (let j = 0; j < i; j++) headings[j] ??= 1
        headings[i] = tag.count ?? expected
        if (tag.count !== undefined && tag.count !== expected) p.start = tag.count
      }
    }
    previous = p
  }
  return flow
}

function styleNames(flow: Flow[], body: Look) {
  const groups = new Map<string, Paragraph[]>()
  for (const e of flow) if ('paragraph' in e) {
    const p = e.paragraph
    if (!groups.has(p.style)) groups.set(p.style, [])
    groups.get(p.style)!.push(p)
  }
  const names: Record<string, Style> = { body: body }
  for (const [name, group] of groups) {
    const fmt = popular(group, (p) => JSON.stringify(p.format), (p) => p.lines.length)?.format
    if (fmt) names[name] = { ...fmt }
  }
  return names
}

// A scan has no words, so each page becomes the picture it is, at its own size.
const scanned = 60
function scan(sheets: Sheet[], images: Map<string, string>) {
  const [page, styles, text] = blank(), items: Item[] = [page, styles, { ...text, at: 'a1' }]
  const { width, height } = sheets[0], m = { left: 72, right: 72, top: 72, bottom: 72 }
  Object.assign(page, setup(sheets[0], m), { showNumbers: false })
  let at = 'a1'
  const append = (type: string, fields: object) => items.push({ type, id: newId(), at: (at = between(at)), ...fields })
  sheets.forEach((sheet, i) => {
    if (i) append('break', { kind: 'page' })
    const fit = Math.min(width / sheet.width, height / sheet.height)
    for (const p of sheet.pictures)
      append('image', {
        picture: images.get(p.key)!, width: limit(mm((p.right - p.x) * fit), 1), height: limit(mm((p.bottom - p.y) * fit), 1),
        fixed: { x: mm(p.x * fit), y: mm(p.y * fit), page: i + 1 }, alt: 'Page ' + (i + 1) + ' of the scan', ...(p.crop ? { crop: p.crop } : {}),
      })
  })
  return items
}

// With `only` it reads a single page.
export async function readPdf(bytes: Uint8Array, r: Reading, only?: number): Promise<{ items: Item[]; notes: string[] }> {
  registerImageDecoders()
  const pdf = await getDocumentProxy(new Uint8Array(bytes), {
    verbosity: 0, fontExtraProperties: true, disableFontFace: true,
    isOffscreenCanvasSupported: false, isImageDecoderSupported: false, maxImageSize: 16_000_000,
  })
  const notes = new Set<string>(), images = new Map<string, string>(), sheets: Sheet[] = []
  const yieldThread = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  let max = Math.min(pdf.numPages, 400)
  try {
    let hasText = false
    const { OPS } = await getResolvedPDFJS()
    for (let n = 1; n <= max && !hasText; n++) {
      const page = await pdf.getPage(n)
      const content = await page.getTextContent({ includeMarkedContent: false })
      hasText = content.items.some((item) => 'str' in item && item.str.trim())
      page.cleanup()
      if (n % 4 === 0) await yieldThread()
    }
    if (!hasText) max = Math.min(max, scanned)
    if (pdf.numPages > max && !hasText) notes.add('Only the first ' + max + ' pages of the scan were imported.')
    else if (pdf.numPages > max) notes.add('Only the first 400 pages of the PDF were imported.')
    for (let n = only ?? 1; n <= Math.min(only ?? max, max); n++) {
      const page = await pdf.getPage(n)
      try {
        const viewport = page.getViewport({ scale: 1 })
        const content = await page.getTextContent({ includeMarkedContent: false })
        const graphics = await readGraphics(page, viewport.transform, OPS, { images, notes, r })
        const spans = readSpans(content.items.filter((item): item is TextItem => 'str' in item), content.styles, page, viewport.transform, graphics.colors, notes)
        const lines = readLines(spans, n - 1)
        sheets.push({ width: viewport.width, height: viewport.height, lines, pictures: graphics.pictures, rules: graphics.rules })
      } finally {
        page.cleanup()
      }
      if (n % 4 === 0) await yieldThread()
    }
    const b = bands(sheets), lines = sheets.flatMap((s) => s.lines)
    if (!lines.length) {
      if (!sheets.some((s) => s.pictures.length)) throw Error('There is nothing in this PDF that can be read.')
      notes.add('This is a scan, so its pages are pictures. An agent can type them out for you.')
      return { items: scan(sheets, images), notes: [...notes] }
    }
    const body = popular(lines, (l) => lookKey(l.look), (l) => Math.min(l.text.length, 160))!.look
    const margins = measureMargins(sheets, lines, body, notes)
    const flow = await readFlow(sheets, margins, body, b, yieldThread)
    const names = styleNames(flow, body)
    const items = blank().slice(0, 2)
    Object.assign(items[0], sectionSetup(0, sheets, margins, b))
    Object.assign(items[1], { names })
    let at = 'a1'
    const append = (type: string, fields: object) => items.push({ type, id: newId(), at: (at = between(at)), ...fields })
    for (const e of flow) {
      if ('page' in e) {
        append('break', e.page ? { kind: 'section', setup: e.page } : { kind: 'page' })
      } else if ('table' in e) append('table', e.table)
      else if ('picture' in e) {
        const { picture, align, repeat, hangs } = e
        append('image', {
          picture: images.get(picture.key)!, width: limit(mm(picture.right - picture.x), 1), height: limit(mm(picture.bottom - picture.y), 1),
          ...(align ? { align } : { fixed: hangs !== undefined ? { x: mm(picture.x), y: mm(picture.y - hangs), from: 'paragraph' } : { x: mm(picture.x), y: mm(picture.y), page: picture.page, ...(repeat ? { repeat: true } : {}) } }),
          ...(picture.crop ? { crop: picture.crop } : {}),
        })
      } else {
        const p = e.paragraph, common = names[p.style]
        const format = Object.fromEntries(Object.entries(p.format).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(common[k as keyof Style])))
        const runs = p.runs.slice(0, 10_000)
        if (p.runs.length > runs.length) notes.add('A paragraph contained more formatting runs than the editor can store.')
        append('text', {
          style: p.style, runs,
          ...(Object.keys(format).length ? { format } : {}),
          ...(p.label?.list ? { list: p.label.list, level: p.level ?? 0 } : {}),
          ...(p.start === undefined ? {} : { start: p.start }),
        })
      }
    }
    return { items, notes: [...notes] }
  } finally {
    await pdf.loadingTask.destroy()
  }
}
