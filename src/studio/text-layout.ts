import { faceOf, familyOf, quoted } from './fonts'
import type { Graphic, Placement } from './model'
import { exactWidths, insets, oneLine } from './paint'
import { isRich, lookOf, segments, type Look, type Segment } from './rich-text'

// Lays out text the way the canvas does, for everything that draws it itself.
export type Type = {
  // Italic only matters to fonts without a file of their own.
  width: (text: string, family: string, weight: number, italic?: boolean) => number
  ascent: (family: string) => { up: number; down: number }
}
const breaks = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/
// Pieces a line may break after, as in white-space: pre-wrap.
export function pieces(line: string) {
  const out: string[] = []
  let word = ''
  const chars = [...line]
  chars.forEach((c, k) => {
    word += c
    const next = chars[k + 1]
    if (
      (/\s/.test(c) && !/\s/.test(next ?? '')) ||
      (c === '-' &&
        /[a-z]/i.test(next ?? '') &&
        /[a-z\d]/i.test(chars[k - 1] ?? '')) ||
      breaks.test(c)
    ) {
      out.push(word)
      word = ''
    }
  })
  if (word || !out.length) out.push(word)
  return out
}
// The font a text is measured with: one exact file where the app has it.
export const fontOf = (g: Look | Graphic) => faceOf(g)?.name ?? familyOf(g)
// Letters of one style next to each other, placed from the left of the box.
export type Run = { text: string; x: number; width: number; look: Look }
export type Line = {
  text: string
  width: number
  last: boolean
  x: number
  // The baseline, and the room the line takes around it.
  y: number
  top: number
  height: number
  above: number
  runs: Run[]
}
export function textLayout(i: Placement, type: Type) {
  const g = i.graphic!,
    pad = insets(i.presentation),
    own = lookOf(g),
    inner = i.w - pad.l - pad.r,
    whole = oneLine(i)
  const names = new Map<Look, string>()
  const nameOf = (l: Look) => {
    if (!names.has(l)) names.set(l, fontOf(l))
    return names.get(l)!
  }
  const fontKey = (l: Look) =>
    [nameOf(l), l.weight, l.size, l.tracking, !!l.italic].join('|')
  const advance = (text: string, l: Look) =>
    type.width(text, nameOf(l), l.weight, l.italic) * l.size +
    [...text].length * l.tracking
  // Browsers place whole-pixel font metrics and round the leading down.
  const room = (l: Look) => {
    const { up, down } = type.ascent(nameOf(l))
    const above = Math.round(up * l.size),
      below = Math.round(down * l.size),
      height = l.size * l.leading
    const top = Math.floor((height - above - below) / 2) + above
    return { above: top, below: height - top, up: above }
  }
  const rooms = new Map<Segment, ReturnType<typeof room>>()
  // Every letter of the text and the segment it is in.
  type Part = { text: string; segment: Segment }
  const paragraphs: Part[][] = [[]]
  // The break at the end of a line has a height too.
  const ends: Segment[] = []
  const spread = segments(g)
  const base = room(own)
  for (const segment of spread) {
    rooms.set(segment, segment.span ? room(segment.look) : base)
    segment.text
      .replace(/\t/g, '  ')
      .split('\n')
      .forEach((text, k) => {
        if (k) {
          ends.push(segment)
          paragraphs.push([])
        }
        if (text) paragraphs.at(-1)!.push({ text, segment })
      })
  }
  // The last line break ends a line. It does not begin another one.
  if (paragraphs.length > 1 && g.content.endsWith('\n')) paragraphs.pop()
  // Neighbours with the same font are shaped as one, whatever their colour.
  const measure = (parts: Part[]) => {
    let sum = 0
    for (let k = 0; k < parts.length; ) {
      const { look } = parts[k].segment,
        key = parts.length > 1 ? fontKey(look) : ''
      let text = parts[k++].text
      while (k < parts.length && fontKey(parts[k].segment.look) === key)
        text += parts[k++].text
      sum += advance(text, look)
    }
    return sum
  }
  const cut = (parts: Part[], from: number, to: number) => {
    const out: Part[] = []
    let at = 0
    for (const p of parts) {
      const text = p.text.slice(Math.max(0, from - at), Math.max(0, to - at))
      if (text) out.push({ ...p, text })
      at += p.text.length
    }
    return out
  }
  // Where each word of a line begins, and its width.
  const wordsOf = (parts: Part[], text: string) => {
    let at = 0
    return pieces(text).map((word) => {
      const inside = parts.length === 1 ? [{ ...parts[0], text: word }] : cut(parts, at, at + word.length)
      const found = { text: word, parts: inside, at, width: measure(inside) }
      at += word.length
      return found
    })
  }
  const lines: { text: string; width: number; last: boolean; parts: Part[]; full: Part[]; end?: Segment }[] = []
  for (const [k, parts] of paragraphs.entries()) {
    const line = parts.map((p) => p.text).join('')
    let start = 0,
      end = 0,
      width = 0,
      broken = false
    const push = (last: boolean) => {
      const text = line.slice(start, end).trimEnd()
      const own = cut(parts, start, start + text.length)
      lines.push({
        text,
        width: wordsOf(own, text).reduce((sum, w) => sum + w.width, 0),
        last,
        parts: own,
        full: cut(parts, start, end),
        end: last ? ends[k] : undefined,
      })
    }
    for (const word of wordsOf(parts, line)) {
      // Spaces at the end of a line hang outside it. The small allowance keeps
      // a text that hugs its own width on one line. Later lines are strict:
      // one line too few would let the next layer cover the text.
      const letters = word.text.trimEnd().length
      const visible =
        letters === word.text.length ? word.width : measure(cut(word.parts, 0, letters))
      const spare = broken ? 0.01 : 0.02 * g.size + 0.05
      if (!whole && end > start && width + visible > inner + spare) {
        push(false)
        broken = true
        start = end
        width = 0
      }
      end += word.text.length
      width += word.width
    }
    push(true)
  }
  // The layer's own style is part of every line, as in CSS.
  const heights = lines.map((l) => {
    const all = [base, ...[...l.full.map((p) => p.segment), ...(l.end ? [l.end] : [])].map((s) => rooms.get(s)!)]
    const above = Math.max(...all.map((r) => r.above)),
      below = Math.max(...all.map((r) => r.below))
    return { above, height: above + below }
  })
  const block = isRich(g)
    ? heights.reduce((sum, h) => sum + h.height, 0)
    : lines.length * g.size * own.leading
  const offset = g.vertical === 'center' ? 0.5 : g.vertical === 'end' ? 1 : 0
  const top = pad.t + offset * (i.h - pad.t - pad.b - block)
  let next = top
  return {
    lines: lines.map(({ parts, full: _, end: __, ...l }, k): Line => {
      const { above, height } = heights[k]
      const at = next
      next += height
      const x =
        pad.l +
        (g.textAlign === 'right' ? 1 : g.textAlign === 'center' ? 0.5 : 0) *
          (inner - l.width)
      const gap =
        g.textAlign === 'justify' && !l.last
          ? Math.max(0, inner - l.width) /
            Math.max(1, l.text.split(' ').length - 1)
          : 0
      return {
        ...l,
        x,
        y: at + above,
        top: at,
        height,
        above: base.up,
        runs: gap || parts.length > 1 ? runsOf(parts, l.text, x, gap) : [
          { text: l.text, x, width: l.width, look: parts[0]?.segment.look ?? own },
        ],
      }
    }),
    box: { x: pad.l, y: top, w: inner, h: block },
    overflows:
      block > i.h - pad.t - pad.b + 0.5 ||
      lines.some((l) => l.width > i.w - pad.l + 0.5),
  }
  // Justified words each get their own place.
  function runsOf(parts: Part[], text: string, left: number, gap: number) {
    const runs: Run[] = []
    let x = left
    for (const word of wordsOf(parts, text)) {
      let inside = 0
      word.parts.forEach((p, k) => {
        const from = x + (k ? measure(cut(word.parts, 0, inside)) : 0)
        inside += p.text.length
        const to = x + (inside === word.text.length ? word.width : measure(cut(word.parts, 0, inside)))
        const spaces = gap ? p.text.split(' ').length - 1 : 0
        const last = runs.at(-1)
        if (last && !gap && last.look === p.segment.look) {
          last.text += p.text
          last.width = to - last.x
        } else
          runs.push({ text: p.text, x: from, width: to - from + spaces * gap, look: p.segment.look })
      })
      x += word.width + (gap ? (word.text.split(' ').length - 1) * gap : 0)
    }
    return runs
  }
}
// Where a browser draws the line of decorated letters, from their baseline.
export function strokeOf(l: Look, type: Type) {
  const h = Math.max(1, Math.floor(l.size / 10))
  return {
    h,
    y:
      l.decoration === 'strike'
        ? Math.round(-(type.ascent(fontOf(l)).up * l.size) / 3 - l.size / 20)
        : Math.max(1, Math.ceil(l.size / 20)),
  }
}
// The browser measures the font it draws, so lines break where people see them.
export function browserType(): Type {
  const ctx = exactWidths()
  // Exact widths move the ascent by a pixel on some systems, so it is read apart
  // and at a size where a pixel no longer matters.
  const tall = document.createElement('canvas').getContext('2d')!
  // A face of Google Fonts is one file that holds its own weight.
  const font = (family: string, weight: number, size: number, italic?: boolean) =>
    (italic ? 'italic ' : '') +
    weight + ' ' + size + 'px ' + quoted(family) + ', sans-serif'
  return {
    width: (text, family, weight, italic) => {
      ctx.font = font(family, weight, 100, italic)
      return ctx.measureText(text).width / 100
    },
    ascent: (family) => {
      tall.font = font(family, 400, 1000)
      const m = tall.measureText('M')
      return {
        up: m.fontBoundingBoxAscent / 1000,
        down: m.fontBoundingBoxDescent / 1000,
      }
    },
  }
}
