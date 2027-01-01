import type { Graphic, Span, SpanLook } from './model'

// A text layer has one style. Spans say where a range of its letters differs:
// they are sorted, never overlap and only hold what is not the same.
export const spanKeys = [
  'family',
  'weight',
  'italic',
  'decoration',
  'size',
  'leading',
  'tracking',
  'fill',
  'fillOpacity',
] as const
export type SpanKey = (typeof spanKeys)[number]
export type Look = {
  family?: string
  weight: number
  italic?: boolean
  decoration?: 'underline' | 'strike'
  size: number
  leading: number
  tracking: number
  // Only when the letters do not take the fill of the layer.
  color?: string
}
export type Segment = {
  text: string
  start: number
  end: number
  look: Look
  // Undefined for letters that look like the layer.
  span?: Span
}
export const fade = (color: string, opacity = 1) =>
  opacity >= 1
    ? color
    : color.slice(0, 7) +
      Math.round(255 * Math.max(0, opacity))
        .toString(16)
        .padStart(2, '0')
export const lookOf = (g: Graphic, span?: SpanLook): Look => {
  const decoration = span?.decoration ?? g.decoration
  return {
    family: span?.family ?? g.family,
    weight: span?.weight ?? g.weight,
    italic: span?.italic ?? g.italic,
    decoration: decoration === 'none' ? undefined : decoration,
    size: span?.size ?? g.size,
    leading: span?.leading ?? g.leading ?? 1.12,
    // Letter spacing is a length, which larger letters inherit as it is.
    tracking: span?.tracking ?? g.tracking ?? -0.04 * g.size,
    color:
      span?.fill !== undefined || span?.fillOpacity !== undefined
        ? fade(span.fill ?? g.fill, span.fillOpacity)
        : undefined,
  }
}
// Spans as they can be drawn: inside the text and one after the other.
export function spansOf(g: Pick<Graphic, 'content' | 'spans'>): Span[] {
  if (!g.spans?.length) return []
  const out: Span[] = []
  let at = 0
  for (const s of [...g.spans].sort((a, b) => a.start - b.start)) {
    const start = Math.max(at, Math.min(s.start, g.content.length)),
      end = Math.min(s.end, g.content.length)
    if (end <= start) continue
    out.push(start === s.start && end === s.end ? s : { ...s, start, end })
    at = end
  }
  return out
}
const cached = new WeakMap<Graphic, Segment[]>()
export function segments(g: Graphic): Segment[] {
  const known = cached.get(g)
  if (known) return known
  const out: Segment[] = []
  const add = (start: number, end: number, span?: Span) => {
    if (end > start || (!g.content && !span))
      out.push({
        text: g.content.slice(start, end),
        start,
        end,
        look: lookOf(g, span),
        span,
      })
  }
  let at = 0
  for (const s of spansOf(g)) {
    add(at, s.start)
    add(s.start, s.end, s)
    at = s.end
  }
  add(at, g.content.length)
  cached.set(g, out)
  return out
}
export const isRich = (g: Graphic) => !!g.spans?.length
// Every font a layer needs.
export const looksOf = (g: Graphic): Look[] =>
  isRich(g) ? segments(g).map((s) => s.look) : [lookOf(g)]

const same = (a: Span, b: Span) =>
  spanKeys.every((k) => a[k] === b[k]) &&
  JSON.stringify(Object.entries(a.tokens || {}).sort()) ===
    JSON.stringify(Object.entries(b.tokens || {}).sort())
// Drops what says the same as the layer and joins equal neighbours.
export function tidySpans(g: Graphic, spans: Span[]): Span[] | undefined {
  const plain = !g.fills?.length && !g.noFill && (g.fillOpacity ?? 1) === 1
  const list: Span[] = []
  for (const s of spansOf({ content: g.content, spans })) {
    const next: Span = { start: s.start, end: s.end }
    const tokens = Object.fromEntries(
      Object.entries(s.tokens || {}).filter(
        ([k]) => s[k as SpanKey] !== undefined,
      ),
    )
    const own = lookOf(g),
      look = lookOf(g, s)
    for (const k of spanKeys) {
      if (s[k] === undefined) continue
      const equal =
        k === 'fill'
          ? plain &&
            (s.fillOpacity ?? 1) === 1 &&
            s.fill!.toLowerCase() === g.fill.toLowerCase()
          : k === 'fillOpacity'
            ? s.fillOpacity === 1 && (s.fill !== undefined || plain)
            : k === 'family'
              ? (s.family || 'Inter') === (g.family || 'Inter')
              : typeof look[k] === 'number' && typeof own[k] === 'number'
                ? Math.abs(look[k] - own[k]) < 1e-4
                : (look[k] || undefined) === (own[k] || undefined)
      if (!equal || tokens[k]) (next as Record<string, unknown>)[k] = s[k]
    }
    if (Object.keys(tokens).length) next.tokens = tokens
    if (Object.keys(next).length === 2) continue
    const last = list.at(-1)
    if (last && last.end === next.start && same(last, next)) last.end = next.end
    else list.push(next)
  }
  return list.length ? list : undefined
}
// The spans are part of the text, so they never stay behind as undefined.
export function withSpans(g: Graphic, spans?: Span[]): Graphic {
  const { spans: _, ...rest } = g
  const next = spans && tidySpans(rest, spans)
  return next ? { ...rest, spans: next } : rest
}
// Gives the whole layer a style. Ranges that had their own follow it.
export function styleAll(g: Graphic, look: Partial<Graphic>): Graphic {
  const next = { ...g, ...look }
  if (!g.spans) return next
  const drop = new Set<string>(Object.keys(look))
  if (drop.has('fill') || drop.has('fills') || drop.has('noFill'))
    drop.add('fill').add('fillOpacity')
  return withSpans(next, g.spans.map((s) => without(s, drop)))
}
function without(s: Span, keys: Set<string>): Span {
  const keep = <T extends object>(v: T) =>
    Object.fromEntries(Object.entries(v).filter(([k]) => !keys.has(k))) as T
  return { ...keep(s), ...(s.tokens ? { tokens: keep(s.tokens) } : {}) }
}
// Drops every style that only parts of the text have.
export const resetSpans = (g: Graphic) => withSpans(g)
// Styles a range. An undefined value goes back to the style of the layer.
export function styleRange(
  g: Graphic,
  start: number,
  end: number,
  look: { [K in SpanKey]?: SpanLook[K] },
  tokens?: Record<string, string>,
): Graphic {
  if (end <= start) return g
  if (start <= 0 && end >= g.content.length && !tokens) {
    const { decoration, ...rest } = look
    return styleAll(g, {
      ...rest,
      ...('decoration' in look
        ? { decoration: decoration === 'none' ? undefined : decoration }
        : {}),
      // A gradient would cover the colour of the letters.
      ...('fill' in look
        ? { fillOpacity: look.fillOpacity, fills: undefined, noFill: undefined }
        : {}),
    } as Partial<Graphic>)
  }
  const keys = new Set<string>(Object.keys(look))
  // A new colour starts opaque, and it is not the variable of the old one.
  if (keys.has('fill')) keys.add('fillOpacity')
  const spans: Span[] = []
  const add = (from: number, to: number, own?: Span) => {
    if (to <= from) return
    const kept = without({ ...own, start: from, end: to }, keys)
    const merged = { ...kept.tokens, ...tokens }
    spans.push({
      ...kept,
      ...look,
      ...(Object.keys(merged).length ? { tokens: merged } : {}),
    })
  }
  let at = start
  for (const s of spansOf(g)) {
    if (s.end <= start || s.start >= end) {
      spans.push(s)
      continue
    }
    if (s.start < start) spans.push({ ...s, end: start })
    add(at, Math.max(at, s.start))
    add(Math.max(start, s.start), Math.min(end, s.end), s)
    at = Math.min(end, s.end)
    if (s.end > end) spans.push({ ...s, start: end })
  }
  add(at, end)
  return withSpans(g, spans)
}
// What the letters of a range have in common. A missing key is mixed.
export function rangeLook(g: Graphic, start: number, end: number) {
  const parts = segments(g).filter((s) =>
    end > start ? s.start < end && s.end > start : s.start <= start && s.end >= start,
  )
  const list = (parts.length ? parts : segments(g)).map((s) => ({
    ...s.look,
    family: s.look.family || 'Inter',
    italic: !!s.look.italic,
    decoration: s.look.decoration ?? ('none' as const),
    fill: (s.span?.fill ?? g.fill).toLowerCase(),
    fillOpacity:
      s.look.color === undefined ? (g.fillOpacity ?? 1) : (s.span?.fillOpacity ?? 1),
    tokens: s.span?.tokens,
  }))
  const out: { [K in SpanKey]?: (typeof list)[number][K] } = {}
  for (const k of spanKeys)
    if (list.every((v) => v[k] === list[0][k]))
      (out as Record<string, unknown>)[k] = list[0][k]
  const tokens = Object.fromEntries(
    Object.entries(list[0]?.tokens || {}).filter(([k, id]) =>
      list.every((v) => v.tokens?.[k] === id),
    ),
  )
  return { ...out, tokens }
}
// Puts other words in the place of a range. They look like the span given, or
// like the layer.
export function replaceRange(
  g: Graphic,
  start: number,
  end: number,
  text: string,
  like?: Span,
): Graphic {
  const content = g.content.slice(0, start) + text + g.content.slice(end)
  const move = text.length - (end - start)
  const spans = spansOf(g).flatMap((s) =>
    [
      { ...s, end: Math.min(s.end, start) },
      { ...s, start: Math.max(s.start, end) + move, end: s.end + move },
    ].filter((v) => v.end > v.start),
  )
  if (like && text) spans.push({ ...like, start, end: start + text.length })
  return withSpans({ ...g, content }, spans)
}
// The part of a text that changed: what it had in common at both ends stays.
export function changed(old: string, next: string) {
  const most = Math.min(old.length, next.length)
  let head = 0
  while (head < most && old[head] === next[head]) head++
  let tail = 0
  while (
    tail < most - head &&
    old[old.length - 1 - tail] === next[next.length - 1 - tail]
  )
    tail++
  return { start: head, end: old.length - tail, text: next.slice(head, next.length - tail) }
}
// New words keep the styles of the ones they share a beginning and end with.
export function withContent(g: Graphic, content: string): Graphic {
  if (content === g.content) return g
  if (!g.spans?.length) return { ...g, content }
  const { start, end, text } = changed(g.content, content)
  // What replaces a part of a styled range stays in that style.
  const inside = spansOf(g).find((s) =>
    end > start ? s.start <= start && s.end >= end : s.start < start && s.end > start,
  )
  return replaceRange(g, start, end, text, inside)
}
// The one change several copies of a text make together. A text and its styles
// only mean something as a pair, so neither is taken over alone.
export function inheritText(
  old: Graphic,
  next: Graphic,
  copy: Graphic,
  result: Graphic,
): Graphic {
  if (copy.content !== old.content)
    return withSpans({ ...result, content: copy.content }, copy.spans)
  if (JSON.stringify(copy.spans) === JSON.stringify(old.spans))
    return withSpans({ ...result, content: next.content }, next.spans)
  return withContent({ ...result, content: copy.content, spans: copy.spans }, next.content)
}
// Where the given words stand. With a position it is the place nearest to it,
// because a position is counted by hand or from before an edit.
export function findWords(content: string, words: string, near = 0) {
  let best = -1
  for (let at = content.indexOf(words); at >= 0; at = content.indexOf(words, at + 1))
    if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at
  return best
}
// Carries what changed in an edited copy over to the text as it is now.
export function takeOver(now: Graphic, before: Graphic, after: Graphic): Graphic {
  const next = { ...now } as Record<string, unknown>
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<
    keyof Graphic
  >) {
    if (before[key] === after[key]) continue
    if (after[key] === undefined) delete next[key]
    else next[key] = after[key]
  }
  return next as Graphic
}
