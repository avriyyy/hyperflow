import { faceOf, familyOf, fontFiles, fontLink, ownFontCSS } from './fonts'
import { ancestors, bounds as boundsOf, parentOf, related } from './gestures'
import { reflow } from './layout'
import { resolveLayer } from './variants'
import type { Asset, Graphic, Placement, Token } from './model'
import {
  alpha,
  backgroundCSS,
  baseColor,
  corners,
  glassy,
  insets,
  cutsText,
  oneLine,
  paintCSS,
  paints,
  shadeCSS,
  shadowsOf,
} from './paint'
import { isRich, looksOf, lookOf, segments, type Segment } from './rich-text'
import { tidy } from './tidy'
import { boundTokens, cssVars, tokenCSS, tokenValue, type TokenField } from './tokens'

// Writes layers as React with Tailwind classes. Pure text, so it also runs on
// the server.
const px = (v: number) => Math.round(v * 100) / 100 + 'px'
const num = (v: number) => String(Math.round(v * 1000) / 1000)
// Arbitrary values cannot hold spaces, and a real underscore needs an escape.
const value = (v: string) => v.replace(/_/g, '\\_').replace(/\s+/g, '_')
const names = (v: string) =>
  v
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('')
export const componentName = (v: string) => {
  const name = names(v)
  return /^[A-Z]/.test(name) ? name : 'Component' + name
}
export const attribute = (v: string) =>
  /["\\{}<>&\n]/.test(v) ? '{' + JSON.stringify(v) + '}' : '"' + v + '"'
const copy = (v: string) =>
  /[{}<>&"'\\\n]|^\s|\s$|\s\s/.test(v) ? '{' + JSON.stringify(v) + '}' : v
type Context = {
  items: Placement[]
  assets: Asset[]
  tokens?: Token[]
  // The markup of an icon, when the reader may see it.
  icon?: (i: Placement, asset: Asset) => string | undefined
  // The address of a picture, when the reader may see it.
  image?: (i: Placement, asset: Asset) => string | undefined
  // Levels below the root. Everything when omitted.
  depth?: number
  // Instances become their own layers instead of one component tag.
  expand?: boolean
  // Layers of the other pages, where the main of an instance can live.
  library?: Placement[][]
  // Names of the Tailwind scale instead of exact values.
  tidy?: boolean
  // Icons as a tag with their name instead of their drawing.
  named?: boolean
  // The font that the outermost element sets for everything inside.
  family?: string
  // The folder with the font files. Google Fonts serves them when omitted.
  font?: string
}
// Text clips its fills. The background shorthand would undo that clip, so the
// solid colour below the gradients becomes a gradient as well.
const glyphFill = (g: Graphic) => {
  const base = baseColor(g)
  return [
    ...paints(g),
    ...(base ? [{ type: 'Solid' as const, color: base }] : []),
  ]
    .map(paintCSS)
    .join(',')
}
const alignment = ['start', 'center', 'end']
const bind = (
  i: { tokens?: Record<string, string> },
  c: Context,
  key: TokenField,
) => {
  const token = c.tokens?.find((t) => t.id === i.tokens?.[key])
  // A limit can change the value, and then the variable no longer says it.
  return token && String(tokenValue(key, token)) === token.value
    ? 'var(' + cssVars(c.tokens).get(token.id) + ')'
    : undefined
}
const familyName = (family?: string) => {
  const own = (family || 'Inter').replace(/['"]/g, '')
  return /^(monospace|serif|sans-serif|cursive|system-ui|ui-[a-z-]+)$/.test(own)
    ? own
    : "'" + own + "', sans-serif"
}
const familyCSS = (i: Placement, c: Context) =>
  bind(i, c, 'family') ?? familyName(i.graphic!.family)
const lines = { underline: 'underline', strike: 'line-through' }
// Classes for the letters of a text that differ from the rest of it.
function partClasses(i: Placement, { look, span }: Segment, c: Context) {
  const own = lookOf(i.graphic!)
  const bound = (key: TokenField) => span && bind(span, c, key)
  const has = (key: keyof typeof own) => look[key] !== own[key]
  const weight = (l: typeof own) => faceOf(l)?.weight ?? l.weight
  return [
    has('family') && '[font-family:' + value(bound('family') ?? familyName(look.family)) + ']',
    has('size') && 'text-[length:' + (bound('size') ?? px(look.size)) + ']',
    weight(look) !== weight(own) && 'font-[' + (bound('weight') ?? num(weight(look))) + ']',
    !!look.italic !== !!own.italic && (look.italic ? 'italic' : 'not-italic'),
    // A named size would bring a line height of its own.
    (has('size') || has('leading')) &&
      'leading-[' + (bound('leading') ?? num(look.leading)) + ']',
    has('tracking') && 'tracking-[' + (bound('tracking') ?? px(look.tracking)) + ']',
    look.color && 'text-[color:' + (bound('fill') ?? look.color) + ']',
    look.decoration && lines[look.decoration],
  ]
    .filter(Boolean)
    .join(' ')
}
// Where a layer sits, apart from how it looks. A component keeps its look and
// every use of it brings its own place.
function classes(i: Placement, parent: Placement | undefined, c: Tree) {
  const g = i.graphic,
    p = i.presentation || {}
  const bound = (key: TokenField) => bind(i, c, key)
  const out: string[] = []
  const arranged = (f?: Placement) =>
    !!f?.presentation?.flow && f.presentation.flow !== 'Freeform'
  const flow = p.absolute ? undefined : parent?.presentation?.flow,
    managed = arranged(p.absolute ? undefined : parent)
  if (!parent) out.push('relative')
  else if (!managed)
    out.push(
      'absolute',
      'left-[' + px(i.x - parent.x) + ']',
      'top-[' + px(i.y - parent.y) + ']',
    )
  // Only children that are placed freely need a frame to hold on to.
  else if (
    g?.type === 'Frame' &&
    (!arranged(i) || c.children(i).some((v) => v.presentation?.absolute))
  )
    out.push('relative')
  const column = flow === 'Block' || !!parent?.presentation?.column
  for (const d of ['w', 'h'] as const) {
    const s = d === 'w' ? p.width : p.height,
      main = managed && flow !== 'Grid' && (d === 'h') === column
    const variable = bound(d)
    if (variable) out.push(d + '-[' + variable + ']')
    else if (parent && s?.mode === 'Fill')
      out.push(
        flow === 'Grid' || !managed
          ? d + '-full'
          : main
            ? 'flex-1 min-' + d + '-0'
            : 'self-stretch',
      )
    else if (s?.mode === 'Relative')
      out.push(d + '-[' + num(s.percent ?? 100) + '%]')
    else if (s?.mode === 'Calculate')
      out.push(
        d +
          '-[calc(' +
          num(s.percent ?? 100) +
          '%' +
          ((s.offset ?? 0) < 0 ? '_-_' : '_+_') +
          px(Math.abs(s.offset ?? 0)) +
          ')]',
      )
    else if (s?.mode === 'Hug' || (s?.mode === 'Auto' && g?.type === 'Text'))
      out.push(d + '-fit')
    else out.push(d + '-[' + px(i[d]) + ']' + (main ? ' shrink-0' : ''))
    if (s?.min !== undefined) out.push('min-' + d + '-[' + px(s.min) + ']')
    if (s?.max !== undefined) out.push('max-' + d + '-[' + px(s.max) + ']')
  }
  if (managed && p.mx) out.push('mx-[' + px(p.mx) + ']')
  if (managed && p.my) out.push('my-[' + px(p.my) + ']')
  const place = out.splice(0).join(' ')
  const done = () => ({ place, look: out.join(' ') })
  const turn = g?.rotation ?? p.angle ?? 0
  if (turn) out.push('rotate-[' + num(turn) + 'deg]')
  if (p.flipX) out.push('-scale-x-100')
  if (p.flipY) out.push('-scale-y-100')
  if (p.blend && p.blend !== 'normal') out.push('mix-blend-' + p.blend)
  if (!g) {
    if (p.alpha !== undefined && p.alpha < 1)
      out.push('opacity-[' + (bound('alpha') ?? num(p.alpha)) + ']')
    return done()
  }
  const text = g.type === 'Text',
    frame = g.type === 'Frame'
  if (frame && p.flow && p.flow !== 'Freeform') {
    const x = alignment[(p.align || 0) % 3],
      y = alignment[Math.floor((p.align || 0) / 3)]
    const down = p.flow === 'Block' || p.column
    if (p.flow === 'Grid') {
      const cells = c
        .children(i)
        .filter((v) => !v.hidden && !v.presentation?.absolute)
      const count = Math.max(1, Math.ceil(Math.sqrt(cells.length)))
      // Tracks follow their content until a child fills the frame.
      const fills = (d: 'width' | 'height') =>
        cells.some((v) => v.presentation?.[d]?.mode === 'Fill')
      out.push(
        'grid',
        fills('width')
          ? 'grid-cols-' + count
          : 'grid-cols-[repeat(' + count + ',max-content)] justify-' + x,
        fills('height') ? 'auto-rows-fr' : 'content-' + y,
        'justify-items-' + x,
        'items-' + y,
      )
    } else
      out.push(
        down ? 'flex flex-col' : 'flex',
        ...(p.wrap ? ['flex-wrap', 'content-' + (down ? x : y)] : []),
        'items-' + (down ? x : y),
        ...(p.flow === 'Flex' && p.distribute
          ? ['justify-between']
          : (down ? y : x) === 'start'
            ? []
            : ['justify-' + (down ? y : x)]),
      )
    const gap = 'gap-x-[' + (bound('gap') ?? px(p.gap ?? 8)) + ']',
      rows = 'gap-y-[' + (bound('rowGap') ?? px(p.rowGap ?? 8)) + ']'
    if (c.children(i).filter((v) => !v.presentation?.absolute).length < 2) {
      // Nothing to keep apart.
    } else if (p.flow === 'Grid' || p.wrap) out.push(gap, rows)
    else out.push(down ? rows : gap)
  }
  const { t, r, b, l } = insets(p)
  const sides = (
    [
      ['px', l, r, 'pl', 'pr'],
      ['py', t, b, 'pt', 'pb'],
    ] as const
  ).flatMap(([both, a, z, first, second]) =>
    a === z
      ? a
        ? [both + '-[' + (bound(both) ?? px(a)) + ']']
        : []
      : [
          ...(a ? [first + '-[' + px(a) + ']'] : []),
          ...(z ? [second + '-[' + px(z) + ']'] : []),
        ],
  )
  out.push(...sides)
  const faded = frame && g.opacity < 1
  if (!text && !(frame && !g.opacity)) {
    const base = baseColor(g)
    if (!paints(g).length && g.type !== 'Shader') {
      if (base)
        out.push(
          'bg-[' +
            (!faded && base === g.fill && bound('fill')
              ? bound('fill')
              : alpha(
                  g.fill,
                  (g.fillOpacity ?? (glassy(g) ? 0.18 : 1)) *
                    (faded ? g.opacity : 1),
                )) +
            ']',
        )
    } else out.push('[background:' + value(backgroundCSS(g)) + ']')
  }
  if (text && g.background)
    out.push('bg-[' + (bound('background') ?? g.background) + ']')
  if (!frame && g.opacity < 1)
    out.push('opacity-[' + (bound('opacity') ?? num(g.opacity)) + ']')
  if (g.type === 'Ellipse') out.push('rounded-[50%]')
  else {
    const all = corners(g)
    if (all.every((v) => v === all[0])) {
      if (all[0]) out.push('rounded-[' + (bound('radius') ?? px(all[0])) + ']')
    } else out.push('rounded-[' + all.map(px).join('_') + ']')
  }
  const { Border, Outline, Filters } = g.effects || {}
  const glyphs = text && !g.background
  const shades = shadowsOf(g)
  const boxes = [
    Border && 'inset 0 0 0 ' + px(Border.amount) + ' ' + Border.color,
    Outline && '0 0 0 ' + px(Outline.amount) + ' ' + Outline.color,
    ...(glyphs ? [] : shades.map((s) => shadeCSS(s))),
  ].filter(Boolean)
  if (boxes.length) out.push('shadow-[' + value(boxes.join(',')) + ']')
  if (glyphs && shades.length && !paints(g).length)
    out.push(
      '[text-shadow:' +
        value(shades.map((s) => shadeCSS(s, true)).join(',')) +
        ']',
    )
  // One property holds every filter, so they cannot replace each other.
  const drops =
    glyphs && paints(g).length
      ? shades.map((s) => 'drop-shadow(' + shadeCSS(s, true) + ')')
      : []
  const blurred = Filters?.amount
  if (drops.length)
    out.push(
      '[filter:' +
        value(
          [...(blurred ? ['blur(' + px(blurred) + ')'] : []), ...drops].join(
            ' ',
          ),
        ) +
        ']',
    )
  else if (blurred) out.push('blur-[' + px(blurred) + ']')
  if (glassy(g) && g.backdropBlur)
    out.push('backdrop-blur-[' + px(g.backdropBlur) + ']')
  if (text && cutsText(i)) out.push('overflow-y-clip')
  if (!text && g.clip) out.push('overflow-hidden')
  if (g.mask === 'circle') out.push('[clip-path:ellipse(50%_50%)]')
  if (g.mask === 'diamond')
    out.push('[clip-path:polygon(50%_0,100%_50%,50%_100%,0_50%)]')
  if (text) {
    const family = familyCSS(i, c)
    if (family !== c.family) out.push('[font-family:' + value(family) + ']')
    out.push(
      'text-[length:' + (bound('size') ?? px(g.size)) + ']',
      'font-[' + (bound('weight') ?? num(faceOf(g)?.weight ?? g.weight)) + ']',
      'leading-[' + (bound('leading') ?? num(g.leading ?? 1.12)) + ']',
      ...(g.tracking === 0 && !bound('tracking')
        ? []
        : [
            'tracking-[' +
              (bound('tracking') ??
                (g.tracking === undefined ? '-0.04em' : px(g.tracking))) +
              ']',
          ]),
    )
    if (g.italic) out.push('italic')
    // Styled parts bring their own line, which another could not undo.
    if (g.decoration && !isRich(g) && !paints(g).length) out.push(lines[g.decoration])
    const spaces = /\n|\t|^ | $| {2}/.test(g.content)
    if (oneLine(i)) out.push(spaces ? 'whitespace-pre' : 'whitespace-nowrap')
    else if (spaces) out.push('whitespace-pre-wrap')
    if (g.textAlign && g.textAlign !== 'left') out.push('text-' + g.textAlign)
    if (g.vertical && g.vertical !== 'start')
      // Flex would put the styled parts of a text below each other.
      out.push('content-' + g.vertical)
    if (!paints(g).length) {
      const base = baseColor(g)
      out.push(
        base
          ? 'text-[color:' +
              (base === g.fill ? (bound('fill') ?? base) : base) +
              ']'
          : 'text-transparent',
      )
    }
  }
  return done()
}
type Tree = Context & { children: (i: Placement) => Placement[] }
function treeFor(c: Context): Tree {
  const groups = new Map<string, Placement[]>()
  for (const i of c.items) {
    const key = parentOf(i, c.items)?.id ?? ''
    groups.set(key, [...(groups.get(key) || []), i])
  }
  return { ...c, children: (i) => groups.get(i.id) || [] }
}
// A layer ready to be written in any language.
type Element = {
  i: Placement
  // The same layer in every copy of a component.
  key: string
  label: string
  place: string
  look: string
  hidden: boolean
  text?: string
  // The same text in pieces, when some of it has a style of its own.
  parts?: { text: string; look: string }[]
  // Classes that cut a gradient out of the text.
  fill?: string
  svg?: string
  src?: string
  note?: string
  children: Element[]
}
function elementOf(
  i: Placement,
  parent: Placement | undefined,
  c: Tree,
  level = 0,
): Element {
  const g = i.graphic
  const asset = g ? undefined : c.assets.find((a) => a.id === i.asset)
  const children = c.children(i)
  const cut = c.depth !== undefined && level >= c.depth
  const below = cut
    ? related(
        c.items,
        children.filter((v) => !v.hidden).map((v) => v.id),
      ).length
    : 0
  // A recoloured icon follows the text colour, so one drawing fits every use.
  const tint = i.presentation?.tint
  const svg =
    asset &&
    c.icon?.(
      tint
        ? { ...i, presentation: { ...i.presentation, tint: 'currentColor' } }
        : i,
      asset,
    )
  const { place, look } = classes(i, parent, c)
  const name = c.tidy ? tidy : (v: string) => v
  return {
    i,
    key: i.sourceLayer ?? i.id,
    label: g?.name ?? asset?.title ?? 'Layer',
    place: name(place),
    look: name(
      svg && tint
        ? [look, 'text-[color:' + (bind(i, c, 'tint') ?? tint) + ']']
            .filter(Boolean)
            .join(' ')
        : look,
    ),
    hidden: !!i.hidden,
    text: g?.type === 'Text' && g.content ? g.content : undefined,
    fill:
      g?.type === 'Text' && g.content && paints(g).length
        ? 'block [background-image:' +
          value(glyphFill(g)) +
          '] bg-clip-text text-transparent' +
          (g.decoration && !isRich(g) ? ' ' + lines[g.decoration] : '')
        : undefined,
    parts:
      g?.type === 'Text' && isRich(g)
        ? segments(g).map((s) => ({
            text: s.text,
            look: name(partClasses(i, s, c)),
          }))
        : undefined,
    svg,
    src: asset && !svg ? c.image?.(i, asset) : undefined,
    note: below ? below + ' layers below, not included' : undefined,
    children: cut ? [] : children.map((v) => elementOf(v, i, c, level + 1)),
  }
}
// The words of a layer as they stand between its tags.
const inline = (e: Element) =>
  e.parts
    ? e.parts
        .map(({ text, look }) =>
          look
            ? '<span className=' + attribute(look) + '>' + copy(text) + '</span>'
            : copy(text),
        )
        .join('')
    : copy(e.text!)
// The same words as a value.
const written = (e: Element) => (e.parts ? '<>' + inline(e) + '</>' : single(e.text!))
const camel = (v: string) => v.replace(/-([a-z])/g, (_, x) => x.toUpperCase())
// Stored icons are clean XML with quoted attributes, which JSX mostly accepts.
const svgJSX = (svg: string, level: number) => {
  const text = svg
    .replace(' xmlns="http://www.w3.org/2000/svg"', '')
    .replace(' color="currentColor"', '')
    .replace(/\s*\/>/g, ' />')
    .replace(
      /(<[^>]*>)|([^<]+)/g,
      (_, tag?: string, words?: string) =>
        tag?.replace(
          / ([a-z]+(?:-[a-z]+)+)="/g,
          (_, k) => ' ' + camel(k) + '="',
        ) ?? words!.replace(/[{}]/g, (v) => "{'" + v + "'}"),
    )
  // Spaces matter inside text, everywhere else a tag gets its own line.
  if (/<text[ >]/.test(text)) return text
  let depth = level
  return text
    .split(/(?<=>)\s*(?=<)/)
    .map((tag) => {
      if (tag.startsWith('</')) depth--
      const line = '  '.repeat(depth) + tag
      if (!/^<\/|\/>$|<\/[^>]+>$/.test(tag)) depth++
      return line
    })
    .join('\n')
    .trim()
}
// The same drawing, whichever layer it was prepared for.
const drawing = (svg?: string) => svg?.replace(/(["#])i[\da-f]+-/g, '$1')
type Printer = {
  ids?: boolean
  // How a layer gets its classes, its text and whether it shows.
  className?: (e: Element, root: boolean) => string
  text?: (e: Element) => string
  when?: (e: Element) => string | undefined
  // A replacement for the whole layer, such as a component tag.
  tag?: (e: Element, root: boolean) => string | undefined
  // The component that draws an icon.
  icon?: (e: Element) => string
}
function printJSX(e: Element, level: number, p: Printer, root = true): string {
  const pad = '  '.repeat(level)
  const test = p.when?.(e)
  if (e.hidden && !test) return ''
  if (test) {
    const { when: _, ...rest } = p
    const inner = printJSX(
      { ...e, hidden: false },
      level + 1,
      { ...rest, when: (v) => (v.i === e.i ? undefined : p.when!(v)) },
      root,
    )
    return pad + '{' + test + ' && (\n' + inner + '\n' + pad + ')}'
  }
  const own = p.tag?.(e, root)
  const ids = p.ids
    ? ' data-node-id="' + e.i.id + '" data-node-label=' + attribute(e.label)
    : ''
  if (own) return pad + own.replace(/^<\w+/, (v) => v + ids)
  const full = [e.place, e.look].filter(Boolean).join(' ')
  const extra = e.src ? ' object-contain' : ''
  const className =
    ' className=' +
    (p.className?.({ ...e, look: e.look + extra }, root) ??
      attribute(full + extra))
  if (e.svg)
    return p.icon
      ? pad + '<' + p.icon(e) + ids + className + ' />'
      : pad + svgJSX(e.svg, level).replace(/^<svg/, '<svg' + ids + className)
  if (e.src)
    return (
      pad +
      '<img' +
      ids +
      className +
      ' src=' +
      attribute(e.src) +
      ' alt=' +
      attribute(e.label) +
      ' />'
    )
  const children = [
    ...(e.text === undefined
      ? []
      : [
          e.fill
            ? '  ' +
              pad +
              '<span className=' +
              attribute(e.fill) +
              '>' +
              (p.text?.(e) ?? inline(e)) +
              '</span>'
            : '  ' + pad + (p.text?.(e) ?? inline(e)),
        ]),
    ...(e.note ? ['  ' + pad + '{/* ' + e.note + ' */}'] : []),
    ...e.children.map((v) => printJSX(v, level + 1, p, false)).filter(Boolean),
  ]
  const tag = e.i.graphic?.type === 'Text' ? 'p' : 'div'
  return children.length
    ? pad +
        '<' +
        tag +
        ids +
        className +
        '>\n' +
        children.join('\n') +
        '\n' +
        pad +
        '</' +
        tag +
        '>'
    : pad + '<div' + ids + className + ' />'
}
const lower = (v: string) => {
  const name = names(v)
  const word = name.charAt(0).toLowerCase() + name.slice(1)
  return /^[a-z]/.test(word) ? word : 'layer' + name
}
const single = (v: string) =>
  "'" + v.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n') + "'"
const mainOf = (c: Context, id?: string) => {
  for (const items of [c.items, ...(c.library || [])]) {
    const main = items.find((v) => v.id === id && v.component)
    if (main) return { main, items }
  }
}
// Two icons of one name are told apart by their id.
const iconTag = (e: Element, assets: Asset[]) =>
  componentName(e.label) +
  ' data-icon=' +
  attribute(e.label) +
  (assets.filter((a) => a.kind === 'Logo' && !a.deleted && a.title === e.label).length > 1 ? ' data-icon-id="' + e.i.asset + '"' : '')
// One element as JSX. An instance stays a single tag unless expand is set.
export function layerToJSX(root: Placement, context: Context) {
  const c = treeFor({ ...context, tidy: true })
  let omitted = 0
  const count = (e: Element) => {
    omitted += Number(/^(\d+) layers/.exec(e.note || '')?.[1] || 0)
    e.children.forEach(count)
  }
  const element = elementOf(root, undefined, c)
  const code = printJSX(element, 0, {
    ids: true,
    icon: c.named ? (e) => iconTag(e, c.assets) : undefined,
    tag: (e) => {
      if (!e.i.instanceOf || c.expand) return
      const main = mainOf(c, e.i.instanceOf)?.main
      const props = (main?.variants || []).flatMap((axis) => {
        const option = axis.values.find((v) => v.id === e.i.choices?.[axis.id])
        return option
          ? [' ' + lower(axis.name) + '=' + attribute(option.name)]
          : []
      })
      return (
        '<' +
        componentName(main?.graphic?.name || e.label) +
        ' data-component-id="' +
        e.i.instanceOf +
        '"' +
        props.join('') +
        ' className=' +
        attribute(e.place + ' ' + e.look) +
        ' />'
      )
    },
  })
  count(element)
  return { code, omitted }
}
type Component = {
  name: string
  main: Placement
  axes: { id: string; prop: string; options: { id: string; name: string }[] }[]
  // The untouched component for every combination of its options.
  looks: { choices: string[]; root: Element }[]
  // Prop names of the layers, and which of them a copy changes.
  props: Map<string, string>
  texts: Set<string>
  // Of those, the ones that need more than plain words.
  rich: Set<string>
  styles: Set<string>
  hides: Set<string>
  code?: string
}
type Change = { texts: Element[]; styles: Element[]; hides: Element[] }
const flat = (e: Element): Element[] => [e, ...e.children.flatMap(flat)]
// What a copy changed, or undefined when its layers no longer line up.
function changes(
  copy: Element,
  base: Element,
  root = true,
): Change | undefined {
  const result: Change = { texts: [], styles: [], hides: [] }
  if (
    copy.key !== base.key ||
    drawing(copy.svg) !== drawing(base.svg) ||
    copy.src !== base.src ||
    copy.fill !== base.fill ||
    (copy.text === undefined) !== (base.text === undefined) ||
    copy.note !== base.note ||
    copy.children.length !== base.children.length ||
    (!copy.hidden && base.hidden && !root)
  )
    return
  if (copy.hidden && !base.hidden) {
    result.hides.push(copy)
    return result
  }
  if (copy.hidden) return result
  if (
    copy.text !== base.text ||
    JSON.stringify(copy.parts) !== JSON.stringify(base.parts)
  )
    result.texts.push(copy)
  if (copy.look !== base.look || (!root && copy.place !== base.place))
    result.styles.push(copy)
  for (let k = 0; k < copy.children.length; k++) {
    const inner = changes(copy.children[k], base.children[k], false)
    if (!inner) return
    for (const key of ['texts', 'styles', 'hides'] as const)
      result[key].push(...inner[key])
  }
  return result
}
// A React file that stands on its own: each component is declared once.
export function layersToModule(
  roots: Placement[],
  context: Context,
  title: string,
) {
  const c = treeFor({
    ...context,
    tidy: true,
    family: commonFamily(roots, context),
  })
  const trees = new Map<Placement[], Tree>([[c.items, c]])
  const used = new Set<string>()
  const unique = (name: string) => {
    let next = name
    for (let n = 2; used.has(next); n++) next = name + n
    used.add(next)
    return next
  }
  // The page must not take the name of a component on it.
  const own = componentName(title)
  const page = unique(
    related(
      c.items,
      roots.map((i) => i.id),
    ).some((i) => {
      const id = i.component ? i.id : i.instanceOf
      const main = id && mainOf(c, id)?.main
      return main && componentName(main.graphic!.name) === own
    })
      ? own + 'Page'
      : own,
  )
  const components = new Map<string, Component | undefined>()
  // Each drawing is declared once, by the name of its icon.
  const icons = new Map<string, { name: string; code: string }>()
  const icon = (e: Element) => {
    const key = drawing(e.svg)!
    let found = icons.get(key)
    if (!found) {
      const name = unique(componentName(e.label))
      found = {
        name,
        code:
          'const ' +
          name +
          ' = ({ className }: { className?: string }) => (\n  ' +
          svgJSX(key, 1).replace(/^<svg/, '<svg className={className}') +
          '\n)\n',
      }
      icons.set(key, found)
    }
    return found.name
  }
  // Layers that a copy changed inside a nested component. That one is written
  // out in full, because the change has no prop to go through.
  function component(id: string) {
    if (components.has(id)) return components.get(id)
    // A component inside itself would never end.
    components.set(id, undefined)
    const found = mainOf(c, id)
    if (!found?.main.graphic) return
    const { main, items } = found
    const taken = new Set(['className', 'overrides', 'hide'])
    const free = (name: string) => {
      let next = name
      for (let n = 2; taken.has(next); n++) next = name + n
      taken.add(next)
      return next
    }
    const axes = (main.variants || []).map((a) => ({
      id: a.id,
      prop: free(lower(a.name)),
      options: a.values,
    }))
    let combos: string[][] = [[]]
    for (const a of axes)
      combos = combos.flatMap((v) => a.options.map((o) => [...v, o.id]))
    if (combos.length > 24) return
    const tree = related(items, [main.id])
    const looks = combos.map((choices) => {
      const picked = Object.fromEntries(axes.map((a, k) => [a.id, choices[k]]))
      const resolved = axes.length
        ? reflow(
            items,
            items.map((i) =>
              tree.includes(i) ? resolveLayer(i, main, picked) : i,
            ),
          )
        : items
      if (!trees.has(resolved))
        trees.set(resolved, treeFor({ ...c, items: resolved }))
      const start = resolved.find((i) => i.id === main.id)!
      return {
        choices,
        // Inside the main every layer is its own source.
        root: asMain(elementOf(start, undefined, trees.get(resolved)!)),
      }
    })
    const props = new Map<string, string>()
    for (const e of flat(looks[0].root))
      props.set(e.key, free(e === looks[0].root ? 'root' : lower(e.label)))
    // The options have to share one structure to be one component.
    const shape = (e: Element): string =>
      e.key +
      '(' +
      e.children.map(shape).join() +
      ')' +
      (drawing(e.svg) ?? '') +
      (e.src ?? '') +
      (e.fill ?? '')
    if (looks.some((l) => shape(l.root) !== shape(looks[0].root))) return
    const made: Component = {
      name: unique(componentName(main.graphic!.name)),
      main,
      axes,
      looks,
      props,
      texts: new Set(),
      rich: new Set(),
      styles: new Set(),
      hides: new Set(),
    }
    components.set(id, made)
    return made
  }
  const asMain = (e: Element): Element => ({
    ...e,
    key: e.i.id,
    children: e.children.map(asMain),
  })
  // Back to the keys of its own component, which its copies point to.
  const elementCopy = (e: Element): Partial<Element> => ({
    key: e.i.sourceLayer ?? e.i.id,
    children: e.children.map((x) => ({ ...x, ...elementCopy(x) })),
  })
  const choiceOf = (v: Component, i: Placement) =>
    v.axes.map(
      (a) =>
        a.options.find((o) => o.id === i.choices?.[a.id])?.id ??
        a.options[0].id,
    )
  // Changes of a copy, once its component exists and still matches.
  function use(e: Element) {
    const id = e.i.component ? e.i.id : e.i.instanceOf
    if (!id) return
    const v = component(id)
    if (!v) return
    const choices = choiceOf(v, e.i)
    const base = v.looks.find((l) => l.choices.join() === choices.join())!.root
    const change = changes(e.i.component ? asMain(e) : e, base)
    return change && !change.hides.some((x) => x === e)
      ? { v, choices, change }
      : undefined
  }
  const { start, frame } = arrange(roots, c)
  // First learn what every copy changes, then write.
  const order: Component[] = []
  function visit(e: Element) {
    if (e.hidden) return
    const found = use(e)
    if (!found) return e.children.forEach(visit)
    const { v, change } = found
    for (const x of change.texts) {
      v.texts.add(x.key)
      if (x.parts || v.looks.some((l) => flat(l.root).find((y) => y.key === x.key)?.parts))
        v.rich.add(x.key)
    }
    for (const x of change.styles) v.styles.add(x.key)
    for (const x of change.hides) v.hides.add(x.key)
    if (!order.includes(v)) {
      order.push(v)
      v.looks[0].root.children.forEach(nested)
    }
  }
  function nested(e: Element) {
    if (e.i.instanceOf) return visit({ ...e, ...elementCopy(e) })
    e.children.forEach(nested)
  }
  start.forEach(visit)
  const touched = (v: Component, e: Element) =>
    flat(e).some((x, k) => {
      const key = x.i.id
      return (
        (k && v.hides.has(key)) ||
        v.texts.has(key) ||
        v.styles.has(key) ||
        v.looks.some((l) => {
          const other = flat(l.root).find((y) => y.key === key)!
          return (
            other.look !== x.look ||
            other.place !== x.place ||
            other.text !== x.text ||
            JSON.stringify(other.parts) !== JSON.stringify(x.parts) ||
            other.hidden !== x.hidden
          )
        })
      )
    })
  const tagOf = (e: Element): string | undefined => {
    const found = use(e)
    if (!found) return
    const { v, choices, change } = found
    const props = v.axes.flatMap((a, k) =>
      choices[k] === a.options[0].id
        ? []
        : [
            ' ' +
              a.prop +
              '=' +
              attribute(a.options.find((o) => o.id === choices[k])!.name),
          ],
    )
    for (const x of change.texts)
      props.push(
        ' ' +
          v.props.get(x.key) +
          '=' +
          (x.parts ? '{' + written(x) + '}' : attribute(x.text!)),
      )
    if (change.styles.length)
      props.push(
        ' overrides={{ ' +
          change.styles
            .map(
              (x) =>
                v.props.get(x.key) +
                ': ' +
                single(
                  x.key === v.main.id
                    ? x.look
                    : [x.place, x.look, x.src && 'object-contain']
                        .filter(Boolean)
                        .join(' '),
                ),
            )
            .join(', ') +
          ' }}',
      )
    if (change.hides.length)
      props.push(
        ' hide={[' +
          change.hides.map((x) => single(v.props.get(x.key)!)).join(', ') +
          ']}',
      )
    return (
      '<' + v.name + ' className=' + attribute(e.place) + props.join('') + ' />'
    )
  }
  function declare(v: Component) {
    const first = v.looks[0].root
    const several = v.axes.length > 1
    const keyOf = (choices: string[]) =>
      choices
        .map((o, k) => v.axes[k].options.find((x) => x.id === o)!.name)
        .join('/')
    const pick = several
      ? '[' + '`' + v.axes.map((a) => '${' + a.prop + '}').join('/') + '`' + ']'
      : '[' + v.axes[0]?.prop + ']'
    const all = (e: Element) =>
      v.looks.map((l) => ({
        name: keyOf(l.choices),
        e: flat(l.root).find((x) => x.key === e.key)!,
      }))
    const tables: string[] = []
    const quoted = (v: string) => (/^[a-z_$][\w$]*$/i.test(v) ? v : single(v))
    // A named table by option, when the options differ.
    const table = (
      e: Element,
      kind: string,
      values: string[],
      type = 'string',
    ) => {
      if (values.every((x) => x === values[0])) return
      const name = unique(
        lower(v.name + ' ' + (e === first ? 'root' : e.label) + ' ' + kind),
      )
      tables.push(
        'const ' +
          name +
          ': Record<string, ' +
          type +
          '> = {\n' +
          v.looks
            .map(
              (l, k) =>
                '  ' +
                quoted(keyOf(l.choices)) +
                ': ' +
                (type === 'string' ? single(values[k]) : values[k]),
            )
            .join(',\n') +
          ',\n}\n',
      )
      return name + pick
    }
    const layers = flat(first).map((e) => {
      const each = all(e)
      const classNames = each.map(({ e: x }) =>
        (e === first ? x.look : [x.place, x.look].join(' '))
          .split(' ')
          .filter(Boolean),
      )
      const shared = classNames[0].filter((name) =>
        classNames.every((list) => list.includes(name)),
      )
      return [
        e.key,
        {
          shared: [...shared, ...(e.src ? ['object-contain'] : [])].join(' '),
          classes: table(
            e,
            'classes',
            classNames.map((list) =>
              list.filter((name) => !shared.includes(name)).join(' '),
            ),
          ),
          text: each.some((x) => x.e.parts)
            ? table(
                e,
                'text',
                each.map((x) => (x.e.text ? written(x.e) : "''")),
                'ReactNode',
              )
            : table(
                e,
                'text',
                each.map((x) => x.e.text ?? ''),
              ),
        },
      ] as const
    })
    const layer = new Map(layers)
    const lines = printJSX(first, 2, {
      icon,
      className: (e, root) => {
        const { shared, classes } = layer.get(e.key)!
        const plain = (value: string) => value.replace(/[\\`$]/g, '\\$&')
        const look = [plain(shared), classes && '${' + classes + '}']
          .filter(Boolean)
          .join(' ')
        const name = v.props.get(e.key)!
        if (v.styles.has(e.key)) {
          const own = classes ? '`' + look + '`' : single(shared)
          return root
            ? '{`${className} ${overrides?.' + name + ' ?? ' + own + '}`}'
            : '{overrides?.' + name + ' ?? ' + own + '}'
        }
        if (root) return '{`${className} ' + look + '`}'
        return classes ? '{`' + look + '`}' : attribute(shared)
      },
      text: (e) => {
        const base = layer.get(e.key)!.text
        if (!v.texts.has(e.key)) return base ? '{' + base + '}' : inline(e)
        return base
          ? '{' + v.props.get(e.key) + ' ?? ' + base + '}'
          : '{' + v.props.get(e.key) + '}'
      },
      when: (e) => {
        if (e.key === v.main.id) return
        const shown = all(e).filter((x) => !x.e.hidden)
        const tests = []
        if (!shown.length) return
        if (shown.length < v.looks.length)
          tests.push(
            '[' +
              shown.map((x) => single(x.name)).join(', ') +
              '].includes(' +
              pick.slice(1, -1) +
              ')',
          )
        if (v.hides.has(e.key))
          tests.push('!hide.includes(' + single(v.props.get(e.key)!) + ')')
        return tests.join(' && ') || undefined
      },
      tag: (e, root) =>
        root || !e.i.instanceOf || touched(v, e)
          ? undefined
          : tagOf({ ...e, ...elementCopy(e) }),
    })
    const list = [...v.props]
    const params = [
      'className = ' + single(first.place),
      ...v.axes.map((a) => a.prop + ' = ' + single(a.options[0].name)),
      ...list
        .filter(([key]) => v.texts.has(key))
        .map(([key, name]) => {
          const e = flat(first).find((x) => x.key === key)!
          return layer.get(key)!.text ? name : name + ' = ' + written(e)
        }),
      ...(v.styles.size ? ['overrides'] : []),
      ...(v.hides.size ? ['hide = []'] : []),
    ]
    const types = [
      'className?: string',
      ...v.axes.map(
        (a) =>
          a.prop + '?: ' + a.options.map((o) => single(o.name)).join(' | '),
      ),
      ...list
        .filter(([key]) => v.texts.has(key))
        .map(
          ([key, name]) => name + '?: ' + (v.rich.has(key) ? 'ReactNode' : 'string'),
        ),
      ...(v.styles.size
        ? [
            'overrides?: { ' +
              list
                .filter(([key]) => v.styles.has(key))
                .map(([, name]) => name + '?: string')
                .join('; ') +
              ' }',
          ]
        : []),
      ...(v.hides.size ? ['hide?: string[]'] : []),
    ]
    return (
      tables.join('') +
      'function ' +
      v.name +
      '({\n  ' +
      params.join(',\n  ') +
      ',\n}: {\n  ' +
      types.join('\n  ') +
      '\n}) {\n  return (\n' +
      lines +
      '\n  )\n}\n'
    )
  }
  const printer: Printer = { tag: tagOf, icon }
  const { link, css } = headOf(roots, c)
  const wrapped = link || css
  const level = wrapped ? 3 : 2
  const pad = '  '.repeat(level)
  const outer = c.family
    ? tidy('[font-family:' + value(c.family) + ']')
    : undefined
  const body = frame
    ? pad +
      '<div className=' +
      attribute([frame, outer].filter(Boolean).join(' ')) +
      '>\n' +
      start
        .map((e) => printJSX(e, level + 1, printer))
        .filter(Boolean)
        .join('\n') +
      '\n' +
      pad +
      '</div>'
    : printJSX(
        {
          ...start[0],
          place: [start[0].place, outer].filter(Boolean).join(' '),
        },
        level,
        printer,
      )
  // Written first, so every icon they use is known.
  const parts = order.map(declare)
  return (
    (parts.some((v) => /\bReactNode\b/.test(v))
      ? "import type { ReactNode } from 'react'\n\n"
      : '') +
    [...icons.values()].map((v) => v.code + '\n').join('') +
    (css
      ? 'const styles = `\n' + css.replace(/[\\`$]/g, '\\$&') + '\n`\n\n'
      : '') +
    parts.map((v) => v + '\n').join('') +
    'export default function ' +
    page +
    '() {\n  return (\n' +
    (wrapped
      ? '    <>\n' +
        (link
          ? '      <link\n        rel="stylesheet"\n        href="' +
            link +
            '"\n      />\n'
          : '') +
        (css ? '      <style>{styles}</style>\n' : '') +
        body +
        '\n    </>'
      : body) +
    '\n  )\n}\n'
  )
}
// The family most text uses. The outermost element sets it once.
function commonFamily(roots: Placement[], c: Context) {
  const count = new Map<string, number>()
  for (const i of related(
    c.items,
    roots.map((i) => i.id),
  ))
    if (i.graphic?.type === 'Text') {
      const family = familyCSS(i, c)
      count.set(family, (count.get(family) || 0) + 1)
    }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
}
// What the code needs around it: the font it uses and its variables.
function headOf(roots: Placement[], c: Context) {
  const layers = related(
    c.items,
    roots.map((i) => i.id),
  )
  const inter = layers.some(
    (i) =>
      i.graphic?.type === 'Text' &&
      looksOf(i.graphic).some((l) => familyOf(l) === 'Inter' && !faceOf(l)),
  )
  const vars = usedTokens(roots, c)
  return {
    link: c.font ? '' : fontLink(layers),
    css: [
      ...(inter && c.font
        ? [
            "@font-face {\n  font-family: Inter;\n  font-weight: 100 900;\n  src: url('" +
              c.font +
              "inter.woff2') format('woff2');\n}",
          ]
        : []),
      ...(c.font
        ? fontFiles(layers).map(
            (f) =>
              "@font-face {\n  font-family: '" +
              f.family +
              "';\n  font-weight: " +
              f.weight +
              (f.italic ? ';\n  font-style: italic' : '') +
              ";\n  src: url('" +
              c.font +
              f.file +
              "') format('truetype');\n}",
          )
        : ownFontCSS(layers)),
      ...(vars.length
        ? [
            ':root {\n' +
              vars.map((v) => '  ' + v.name + ': ' + v.value + ';').join('\n') +
              '\n}',
          ]
        : []),
    ].join('\n\n'),
  }
}
// Declares the variables a design uses, so the code works on its own.
function usedTokens(roots: Placement[], c: Context) {
  const ids = new Set(
    related(
      c.items,
      roots.map((i) => i.id),
    ).flatMap(boundTokens),
  )
  const vars = cssVars(c.tokens)
  return (c.tokens || [])
    .filter((t) => ids.has(t.id))
    .map((t) => ({
      name: vars.get(t.id)!,
      value: tokenCSS(t),
    }))
}
// Name of every frame around a layer, outermost first.
export const breadcrumb = (i: Placement, items: Placement[]) =>
  ancestors(i, items).map((f) => f.graphic!.name)

// The CSS behind the classes written above. It only knows that vocabulary.
const words: Record<string, string> = {
  relative: 'position: relative',
  absolute: 'position: absolute',
  block: 'display: block',
  flex: 'display: flex',
  grid: 'display: grid',
  'flex-col': 'flex-direction: column',
  'flex-wrap': 'flex-wrap: wrap',
  'flex-1': 'flex: 1',
  'shrink-0': 'flex-shrink: 0',
  'self-stretch': 'align-self: stretch',
  'min-w-0': 'min-width: 0',
  'min-h-0': 'min-height: 0',
  'w-full': 'width: 100%',
  'h-full': 'height: 100%',
  'w-fit': 'width: fit-content',
  'h-fit': 'height: fit-content',
  'auto-rows-fr': 'grid-auto-rows: minmax(0, 1fr)',
  'overflow-hidden': 'overflow: hidden',
  'overflow-y-clip': 'overflow-y: clip',
  'whitespace-pre-wrap': 'white-space: pre-wrap',
  'whitespace-pre': 'white-space: pre',
  'whitespace-nowrap': 'white-space: nowrap',
  'object-contain': 'object-fit: contain',
  italic: 'font-style: italic',
  'not-italic': 'font-style: normal',
  underline: 'text-decoration-line: underline',
  'line-through': 'text-decoration-line: line-through',
  'bg-clip-text': '-webkit-background-clip: text; background-clip: text',
  'text-transparent': 'color: transparent',
}
const prefixes: Record<string, string> = {
  left: 'left',
  top: 'top',
  w: 'width',
  h: 'height',
  'min-w': 'min-width',
  'min-h': 'min-height',
  'max-w': 'max-width',
  'max-h': 'max-height',
  mx: 'margin-inline',
  my: 'margin-block',
  px: 'padding-inline',
  py: 'padding-block',
  pt: 'padding-top',
  pr: 'padding-right',
  pb: 'padding-bottom',
  pl: 'padding-left',
  'gap-x': 'column-gap',
  'gap-y': 'row-gap',
  bg: 'background-color',
  opacity: 'opacity',
  rounded: 'border-radius',
  shadow: 'box-shadow',
  rotate: 'rotate',
  font: 'font-weight',
  leading: 'line-height',
  tracking: 'letter-spacing',
  'grid-cols': 'grid-template-columns',
}
const sidesOf: Record<string, string> = {
  items: 'align-items',
  justify: 'justify-content',
  content: 'align-content',
  'justify-items': 'justify-items',
  text: 'text-align',
  'mix-blend': 'mix-blend-mode',
}
export function declarations(className: string) {
  const list = className.split(' ').filter(Boolean)
  const flips = ['-scale-x-100', '-scale-y-100'].map((v) =>
    list.includes(v) ? -1 : 1,
  )
  const css = list.flatMap((name) => {
    if (words[name]) return words[name].split('; ')
    if (name.startsWith('-scale-')) return []
    const arbitrary = /^(?:([a-z-]+)-)?\[(.*)\]$/s.exec(name)
    if (arbitrary) {
      const text = arbitrary[2].replace(/\\_|_/g, (v) =>
        v === '_' ? ' ' : '_',
      )
      const prefix = arbitrary[1]
      if (!prefix) {
        const at = text.indexOf(':')
        return [text.slice(0, at) + ': ' + text.slice(at + 1)]
      }
      if (prefix === 'text')
        return [
          text.startsWith('length:')
            ? 'font-size: ' + text.slice(7)
            : 'color: ' + text.slice(6),
        ]
      if (prefix === 'blur') return ['filter: blur(' + text + ')']
      if (prefix === 'backdrop-blur')
        return [
          '-webkit-backdrop-filter: blur(' + text + ')',
          'backdrop-filter: blur(' + text + ')',
        ]
      if (prefixes[prefix]) return [prefixes[prefix] + ': ' + text]
    }
    const columns = /^grid-cols-(\d+)$/.exec(name)
    if (columns)
      return [
        'grid-template-columns: repeat(' + columns[1] + ', minmax(0, 1fr))',
      ]
    const [, side, word] =
      /^(justify-items|mix-blend|items|justify|content|text)-(.+)$/.exec(
        name,
      ) || []
    if (side)
      return [
        sidesOf[side] + ': ' + (word === 'between' ? 'space-between' : word),
      ]
    throw Error('Unknown class ' + name)
  })
  if (flips.includes(-1)) css.push('scale: ' + flips.join(' '))
  return css
}
const escapeHTML = (v: string) =>
  v.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  )
// Plain HTML with one class per layer.
export function layersToCSS(
  roots: Placement[],
  context: Context,
  title: string,
) {
  const c = treeFor({ ...context, family: commonFamily(roots, context) })
  const rules = new Map<string, string>()
  const name = (label: string, classes: string) => {
    const css = declarations(classes).join(';\n  ')
    const stem =
      label
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/^(?=\d)/, 'layer-') || 'layer'
    let key = stem
    for (let n = 2; rules.has(key) && rules.get(key) !== css; n++)
      key = stem + '-' + n
    rules.set(key, css)
    return key
  }
  function write(e: Element, level: number): string {
    if (e.hidden) return ''
    const pad = '  '.repeat(level)
    const cls =
      ' class="' +
      name(
        e.label,
        [e.place, e.look, e.src && 'object-contain'].filter(Boolean).join(' '),
      ) +
      '"'
    if (e.svg) return pad + e.svg.replace(/^<[a-z-]+/, '$&' + cls.replace(/\$/g, '$$$$'))
    if (e.src)
      return (
        pad +
        '<img' +
        cls +
        ' src="' +
        escapeHTML(e.src) +
        '" alt="' +
        escapeHTML(e.label) +
        '">'
      )
    // Text keeps its spaces, so its tags stay on the same line.
    if (e.text !== undefined) {
      const words = (e.parts || [{ text: e.text, look: '' }])
        .map(({ text, look }) =>
          look
            ? '<span class="' +
              name(e.label + ' part', look) +
              '">' +
              escapeHTML(text) +
              '</span>'
            : escapeHTML(text),
        )
        .join('')
      return (
        pad +
        '<p' +
        cls +
        '>' +
        (e.fill
          ? '<span class="' + name(e.label + ' fill', e.fill) + '">' + words + '</span>'
          : words) +
        '</p>'
      )
    }
    const children = e.children.map((v) => write(v, level + 1)).filter(Boolean)
    return children.length
      ? pad + '<div' + cls + '>\n' + children.join('\n') + '\n' + pad + '</div>'
      : pad + '<div' + cls + '></div>'
  }
  const { start, frame } = arrange(roots, c)
  const font = c.family ? ' [font-family:' + value(c.family) + ']' : ''
  const inner = start
    .map((e) =>
      write(frame ? e : { ...e, place: e.place + font }, frame ? 1 : 0),
    )
    .filter(Boolean)
    .join('\n')
  const body = frame
    ? '<div class="' + name(title, frame + font) + '">\n' + inner + '\n</div>'
    : inner
  const head = headOf(roots, c)
  const css = [
    ...(head.css ? [head.css] : []),
    '*, *::before, *::after {\n  box-sizing: border-box;\n}',
    'p {\n  margin: 0;\n}',
    ...[...rules].map(([key, v]) => '.' + key + ' {\n  ' + v + ';\n}'),
  ].join('\n\n')
  return { body, css, link: head.link }
}
// Several layers share a frame that keeps the distance between them.
function arrange(roots: Placement[], c: Tree) {
  const start = roots.map((i) => ({
    ...elementOf(i, undefined, c),
    hidden: false,
  }))
  if (roots.length === 1) return { start, frame: '' }
  const area = boundsOf(roots)
  const name = c.tidy ? tidy : (v: string) => v
  return {
    start: start.map((e) => ({
      ...e,
      place: e.place.replace(
        /^relative/,
        name(
          'absolute left-[' +
            px(e.i.x - area.x) +
            '] top-[' +
            px(e.i.y - area.y) +
            ']',
        ),
      ),
    })),
    frame: name('relative w-[' + px(area.w) + '] h-[' + px(area.h) + ']'),
  }
}
