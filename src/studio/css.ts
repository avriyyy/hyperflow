import type { Markup } from './jsx'

// Works out which styles each element ends up with, without a page to draw it.
type Pair = [prop: string, value: string]
type Rule = { parts: Part[]; css: Pair[]; weight: number }
type Part = { near?: boolean; tag?: string; id?: string; classes: string[]; root?: boolean }
export type Sheet = { rules: Rule[]; initial: Map<string, string> }
// The window that responsive styles are written for.
export const screenSize = { w: 1280, h: 800 }

// Cuts at a sign that is not inside brackets or quotes.
export function cut(text: string, sign: string | RegExp) {
  const out: string[] = []
  let depth = 0,
    quote = '',
    from = 0
  for (let k = 0; k < text.length; k++) {
    const c = text[k]
    if (c === '\\') k++
    else if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (!depth && (typeof sign === 'string' ? c === sign : sign.test(c))) {
      out.push(text.slice(from, k))
      from = k + 1
    }
  }
  out.push(text.slice(from))
  return out.map((v) => v.trim()).filter(Boolean)
}
export const pieces = (text: string) => cut(text, /\s/)

export const pairs = (text: string): Pair[] =>
  cut(text, ';').flatMap((v) => {
    const at = v.indexOf(':')
    if (at < 1) return []
    const key = v.slice(0, at).trim()
    return [
      [
        key.startsWith('--') ? key : key.toLowerCase(),
        v.slice(at + 1).replace(/!\s*important\s*$/i, '').trim(),
      ] as Pair,
    ]
  })

const matchesScreen = (query: string) =>
  query.split(',').some((q) => {
    if (/print|dark|hover|pointer|reduce|contrast|portrait/.test(q)) return false
    const size = (v: string, unit: string) => Number(v) * (unit === 'px' ? 1 : 16)
    for (const [, sign, n, unit] of q.matchAll(/width\s*(>=|<=|<|>)\s*([\d.]+)(px|rem|em)/g)) {
      const at = size(n, unit)
      if (sign.startsWith('>') ? screenSize.w < at : screenSize.w >= at) return false
    }
    for (const [, side, n, unit] of q.matchAll(/(min|max)-width\s*:\s*([\d.]+)(px|rem|em)/g)) {
      const at = size(n, unit)
      if (side === 'min' ? screenSize.w < at : screenSize.w > at) return false
    }
    return true
  })
const unescape = (v: string) =>
  v.replace(/\\(?:([\da-f]{1,6})\s?|(.))/gi, (_, hex, c) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : c,
  )
// Reads .card > p.note, and leaves out what depends on a pointer or a position.
function readSelector(text: string): Part[] | undefined {
  const parts: Part[] = []
  let near = false
  for (const word of cut(text.replace(/\s*>\s*/g, ' > '), /\s/)) {
    if (word === '>') {
      near = true
      continue
    }
    const part: Part = { classes: [], near }
    near = false
    const rest = word.replace(/(^\*|^[a-z][\w-]*)|([.#])((?:\\.|[\w-]|[^\x00-\x7f])+)|:(root|host)\b/gi, (_, tag, sign, name, root) => {
      if (tag && tag !== '*') part.tag = tag.toLowerCase()
      if (sign === '.') part.classes.push(unescape(name))
      if (sign === '#') part.id = unescape(name)
      if (root) part.root = true
      return ''
    })
    if (rest) return
    parts.push(part)
  }
  return parts.length ? parts : undefined
}
export function readSheet(text: string, layer = 0): Sheet {
  const sheet: Sheet = { rules: [], initial: new Map() }
  const css = text.replace(/\/\*[\s\S]*?\*\//g, '')
  let at = 0
  // One body: its own declarations, and the blocks in between.
  function body(selectors: string[], level: number) {
    let start = at,
      depth = 0,
      quote = '',
      own = ''
    const flush = () => {
      const css = pairs(own)
      own = ''
      if (!css.length) return
      for (const s of selectors) {
        const parts = readSelector(s)
        if (!parts) continue
        const count = (f: (p: Part) => number) => parts.reduce((n, p) => n + f(p), 0)
        sheet.rules.push({
          parts,
          css,
          weight:
            layer * 1e9 +
            count((p) => (p.id ? 1 : 0)) * 1e6 +
            count((p) => p.classes.length + (p.root ? 1 : 0)) * 1e3 +
            count((p) => (p.tag ? 1 : 0)),
        })
      }
    }
    for (; at < css.length; at++) {
      const c = css[at]
      if (c === '\\') at++
      else if (quote) quote = c === quote ? '' : quote
      else if (c === '"' || c === "'") quote = c
      else if (c === '(') depth++
      else if (c === ')') depth--
      else if (depth) continue
      else if (c === ';') {
        own += css.slice(start, at + 1)
        start = at + 1
      } else if (c === '}') {
        own += css.slice(start, at)
        at++
        flush()
        return
      } else if (c === '{') {
        const head = css.slice(start, at).trim()
        at++
        flush()
        if (level > 12) return
        inside(head, selectors, level + 1)
        start = at--
      }
    }
    flush()
  }
  function skip() {
    for (let depth = 1; at < css.length && depth; at++)
      depth += css[at] === '{' ? 1 : css[at] === '}' ? -1 : 0
  }
  function inside(head: string, selectors: string[], level: number) {
    const property = /^@property\s+(--[\w-]+)/.exec(head)
    if (property) {
      const from = at
      skip()
      const value = pairs(css.slice(from, at - 1)).find(([k]) => k === 'initial-value')
      if (value) sheet.initial.set(property[1], value[1])
    } else if (head.startsWith('@')) {
      const plain =
        /^@layer\b(?!\s*properties)/.test(head) ||
        (/^@supports\b/.test(head) && !/\bnot\b/.test(head)) ||
        (/^@media\b/.test(head) && matchesScreen(head.slice(6)))
      if (plain) body(selectors, level)
      else skip()
    } else
      body(
        cut(head, ',').flatMap((s) =>
          !selectors.length ? [s] : selectors.map((up) => (s.includes('&') ? s.replaceAll('&', up) : up + ' ' + s)),
        ),
        level,
      )
  }
  body([], 0)
  return sheet
}
export type Path = { node: Markup; classes: Set<string>; up?: Path }
export const pathOf = (node: Markup, up?: Path): Path => ({
  node,
  up,
  classes: new Set((node.attrs.class || '').split(/\s+/).filter(Boolean)),
})
const fits = (p: Part, at: Path) =>
  !p.root &&
  (!p.tag || p.tag === at.node.tag) &&
  (!p.id || p.id === at.node.attrs.id) &&
  p.classes.every((c) => at.classes.has(c))
function matches(parts: Part[], at: Path, k = parts.length - 1): boolean {
  if (!fits(parts[k], at)) return false
  if (!k) return true
  for (let up = at.up; up; up = up.up) {
    if (matches(parts, up, k - 1)) return true
    if (parts[k].near) return false
  }
  return false
}
// Rules sorted by the class they need, so a long sheet stays quick.
export function cascade(sheets: Sheet[]) {
  const byClass = new Map<string, [Rule, number][]>()
  const others: [Rule, number][] = []
  const root: Pair[] = []
  let order = 0
  for (const sheet of sheets)
    for (const r of sheet.rules) {
      const last = r.parts.at(-1)!
      if (last.root) {
        if (r.parts.length === 1) root.push(...r.css)
        continue
      }
      const entry: [Rule, number] = [r, order++]
      const key = last.classes[0]
      if (!key) others.push(entry)
      else byClass.set(key, [...(byClass.get(key) || []), entry])
    }
  return {
    root,
    of: (at: Path): Pair[] =>
      [...others, ...[...at.classes].flatMap((c) => byClass.get(c) || [])]
        .filter(([r]) => matches(r.parts, at))
        .sort(([a, x], [b, y]) => a.weight - b.weight || x - y)
        .flatMap(([r]) => r.css),
  }
}

// One property that sets several others, as the separate ones.
const four = (v: string[]) => [v[0], v[1] ?? v[0], v[2] ?? v[0], v[3] ?? v[1] ?? v[0]]
const sides = ['top', 'right', 'bottom', 'left']
const cornersOf = ['top-left', 'top-right', 'bottom-right', 'bottom-left']
const lineStyles = /^(none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/
export function expand(prop: string, value: string): Pair[] {
  const v = pieces(value)
  const both = (a: string, b: string): Pair[] => [
    [a, v[0]],
    [b, v[1] ?? v[0]],
  ]
  if (prop === 'padding' || prop === 'margin')
    return four(v).map((x, k) => [prop + '-' + sides[k], x])
  if (prop === 'inset') return four(v).map((x, k) => [sides[k], x])
  const logical = /^(padding|margin|inset)-(inline|block)(-start|-end)?$/.exec(prop)
  if (logical) {
    const name = logical[1] === 'inset' ? '' : logical[1] + '-'
    const [a, b] = logical[2] === 'inline' ? ['left', 'right'] : ['top', 'bottom']
    return logical[3]
      ? [[name + (logical[3] === '-start' ? a : b), value]]
      : both(name + a, name + b)
  }
  if (prop === 'inline-size') return [['width', value]]
  if (prop === 'block-size') return [['height', value]]
  if (prop === 'gap' || prop === 'grid-gap') return both('row-gap', 'column-gap')
  if (prop === 'overflow') return both('overflow-x', 'overflow-y')
  if (prop === 'place-items') return both('align-items', 'justify-items')
  if (prop === 'place-content') return both('align-content', 'justify-content')
  if (prop === 'place-self') return both('align-self', 'justify-self')
  if (prop === 'border-radius')
    return four(pieces(value.split('/')[0])).map((x, k) => ['border-' + cornersOf[k] + '-radius', x])
  const edge = /^border-(width|color|style)$/.exec(prop)
  if (edge) return four(v).map((x, k) => ['border-' + sides[k] + '-' + edge[1], x])
  const pair = /^border-(inline|block)(-start|-end)?(-width|-color|-style)?$/.exec(prop)
  if (pair) {
    const [a, b] = pair[1] === 'inline' ? ['left', 'right'] : ['top', 'bottom']
    return (pair[2] ? [pair[2] === '-start' ? a : b] : [a, b]).flatMap((side) =>
      expand('border-' + side + (pair[3] || ''), value),
    )
  }
  const line = /^(border(?:-(?:top|right|bottom|left))?|outline)$/.exec(prop)
  if (line) {
    const style = v.find((x) => lineStyles.test(x)) ?? 'none'
    const width = v.find((x) => /^[\d.]|^(thin|medium|thick)$|^calc/.test(x)) ?? 'medium'
    const color = v.find((x) => x !== style && x !== width) ?? 'currentcolor'
    const name = line[1]
    return (name === 'border' ? sides.map((s) => 'border-' + s) : [name]).flatMap(
      (s): Pair[] => [
        [s + '-width', width],
        [s + '-style', style],
        [s + '-color', color],
      ],
    )
  }
  if (prop === 'flex') {
    if (value === 'none') return [['flex-grow', '0'], ['flex-shrink', '0'], ['flex-basis', 'auto']]
    if (value === 'auto') return [['flex-grow', '1'], ['flex-basis', 'auto']]
    if (value === 'initial') return [['flex-grow', '0'], ['flex-basis', 'auto']]
    const numbers = v.filter((x) => /^[\d.]+$/.test(x))
    return [
      ['flex-grow', numbers[0] ?? '1'],
      ['flex-shrink', numbers[1] ?? '1'],
      ['flex-basis', v.find((x) => !/^[\d.]+$/.test(x)) ?? '0%'],
    ]
  }
  if (prop === 'flex-flow')
    return v.map((x) => [/wrap/.test(x) ? 'flex-wrap' : 'flex-direction', x])
  if (prop === 'font') {
    const size = v.findIndex((x) => /^[\d.]+(px|rem|em|%|pt)/.test(x))
    if (size < 0) return []
    const [a, b] = v[size].split('/')
    const weight = v.slice(0, size).find((x) => /^(\d+|bold)$/.test(x))
    return [
      ['font-size', a],
      ['line-height', b ?? 'normal'],
      ['font-weight', weight ?? '400'],
      ['font-family', v.slice(size + 1).join(' ')],
    ]
  }
  if (prop === 'list-style') {
    const kind = v.find((x) => !/^(inside|outside|url\(.*)$/.test(x))
    return kind ? [['list-style-type', kind]] : []
  }
  if (prop === '-webkit-background-clip') return [['background-clip', value]]
  if (prop === '-webkit-backdrop-filter') return [['backdrop-filter', value]]
  if (prop === '-webkit-text-fill-color') return [['color', value]]
  if (prop === '-webkit-line-clamp') return []
  return [[prop, value]]
}

// Replaces var(--name, fallback). Undefined when a name has no value.
export function fill(
  value: string,
  vars: (name: string) => string | undefined,
  level = 0,
  left = { steps: 2000 },
): string | undefined {
  // Variables that point at each other many times would never end.
  if (level > 24 || left.steps-- < 0 || value.length > 20000) return
  const at = value.search(/\bvar\(/)
  if (at < 0) return value
  let end = at + 4
  for (let depth = 1; end < value.length && depth; end++)
    depth += value[end] === '(' ? 1 : value[end] === ')' ? -1 : 0
  const inner = value.slice(at + 4, end - 1)
  const comma = inner.indexOf(',')
  const name = (comma < 0 ? inner : inner.slice(0, comma)).trim()
  let found = vars(name)
  if (found !== undefined) found = fill(found, vars, level + 1, left)
  if (found === undefined && comma >= 0) found = fill(inner.slice(comma + 1).trim(), vars, level + 1, left)
  if (found === undefined) return
  const rest = fill(value.slice(end), vars, level, left)
  return rest === undefined ? undefined : value.slice(0, at) + found + rest
}

// A length as pixels plus a share of the space around it.
export type Length = { px: number; pct: number }
type Sum = Length & { plain?: boolean }
export function length(text: string | undefined, em = 16): Length | undefined {
  if (!text) return
  const tokens = text.toLowerCase().match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?(?:[a-z]+|%)?|[a-z-]+|[()*/,+-]/g) || []
  if (tokens.join('') !== text.toLowerCase().replace(/\s+/g, '')) return
  let at = 0,
    bad = false
  const fail = (): Sum => ((bad = true), { px: 0, pct: 0 })
  const atom = (): Sum => {
    const t = tokens[at++]
    if (t === undefined) return fail()
    if (t === '(' || t === 'calc') {
      if (t === 'calc' && tokens[at++] !== '(') return fail()
      const v = sum()
      return tokens[at++] === ')' ? v : fail()
    }
    if (t === '-') {
      const v = atom()
      return { ...v, px: -v.px, pct: -v.pct }
    }
    if (t === 'infinity') return { px: 1e9, pct: 0, plain: true }
    if (/^(min|max|clamp)$/.test(t) && tokens[at++] === '(') {
      const all = [sum()]
      while (tokens[at] === ',') all.push((at++, sum()))
      if (tokens[at++] !== ')') return fail()
      // Shares are compared for a common width.
      const size = (v: Sum) => v.px + (v.pct / 100) * screenSize.w
      if (t === 'clamp') {
        const [low, mid, high] = all
        if (!high) return fail()
        return size(mid) < size(low) ? low : size(mid) > size(high) ? high : mid
      }
      return all.reduce((a, b) => (t === 'min' ? size(b) < size(a) : size(b) > size(a)) ? b : a)
    }
    const n = /^([-+]?[\d.]+(?:e[-+]?\d+)?)([a-z%]*)$/.exec(t)
    if (!n) return fail()
    const v = Number(n[1])
    const unit: Record<string, number> = {
      px: 1, rem: 16, em, ch: em * 0.62, ex: em / 2, pt: 4 / 3,
      vw: screenSize.w / 100, vh: screenSize.h / 100, dvh: screenSize.h / 100,
      svh: screenSize.h / 100, lvh: screenSize.h / 100, dvw: screenSize.w / 100,
      vmin: screenSize.h / 100, vmax: screenSize.w / 100,
    }
    if (n[2] === '%') return { px: 0, pct: v }
    if (!n[2]) return { px: v, pct: 0, plain: true }
    return n[2] in unit ? { px: v * unit[n[2]], pct: 0 } : fail()
  }
  const product = (): Sum => {
    let v = atom()
    while (tokens[at] === '*' || tokens[at] === '/') {
      const times = tokens[at++] === '*'
      const w = atom()
      const [a, b] = v.plain && times ? [w, v] : [v, w]
      const k = times ? b.px : 1 / b.px
      v = { px: a.px * k, pct: a.pct * k, plain: a.plain && b.plain }
    }
    return v
  }
  function sum(): Sum {
    let v = product()
    for (;;) {
      const t = tokens[at]
      if (t === '+' || t === '-') {
        at++
        const w = product()
        const k = t === '+' ? 1 : -1
        v = { px: v.px + k * w.px, pct: v.pct + k * w.pct, plain: v.plain && w.plain }
      } else if (t && /^[-+]\d/.test(t)) {
        const w = product()
        v = { px: v.px + w.px, pct: v.pct + w.pct, plain: v.plain && w.plain }
      } else return v
    }
  }
  const v = sum()
  return bad || at < tokens.length || !Number.isFinite(v.px + v.pct) ? undefined : { px: v.px, pct: v.pct }
}

const named = Object.fromEntries(
  'black000000 whiteffffff redff0000 green008000 blue0000ff yellowffff00 orangeffa500 purple800080 pinkffc0cb gray808080 grey808080 silverc0c0c0 navy000080 teal008080 maroon800000 olive808000 lime00ff00 aqua00ffff cyan00ffff magentaff00ff fuchsiaff00ff browna52a2a goldffd700 indigo4b0082 violetee82ee coralff7f50 salmonfa8072 tomatoff6347 crimsondc143c orangeredff4500 khakif0e68c beigef5f5dc ivoryfffff0 linenfaf0e6 lavendere6e6fa plumdda0dd orchidda70d6 tand2b48c chocolated2691e siennaa0522d perucd853f wheatf5deb3 snowfffafa azuref0ffff mintcreamf5fffa honeydewf0fff0 alicebluef0f8ff ghostwhitef8f8ff whitesmokef5f5f5 gainsborodcdcdc lightgrayd3d3d3 lightgreyd3d3d3 darkgraya9a9a9 darkgreya9a9a9 dimgray696969 dimgrey696969 slategray708090 slategrey708090 darkslategray2f4f4f lightslategray778899 skyblue87ceeb lightblueadd8e6 lightskyblue87cefa deepskyblue00bfff dodgerblue1e90ff cornflowerblue6495ed royalblue4169e1 steelblue4682b4 mediumblue0000cd darkblue00008b midnightblue191970 turquoise40e0d0 lightgreen90ee90 palegreen98fb98 springgreen00ff7f seagreen2e8b57 forestgreen228b22 darkgreen006400 limegreen32cd32 yellowgreen9acd32 olivedrab6b8e23 darkorangeff8c00 goldenroddaa520 hotpinkff69b4 deeppinkff1493 lightpinkffb6c1 darkred8b0000 firebrickb22222 indianredcd5c5c rosybrownbc8f8f mistyroseffe4e1 bisqueffe4c4 moccasinffe4b5 peachpuffffdab9 cornsilkfff8dc oldlacefdf5e6 floralwhitefffaf0 antiquewhitefaebd7 seashellfff5ee thistled8bfd8 mediumpurple9370db rebeccapurple663399 blueviolet8a2be2 darkviolet9400d3 slateblue6a5acd'
    .split(' ')
    .map((v) => [v.slice(0, -6), '#' + v.slice(-6)]),
)
export type Ink = { color: string; opacity: number }
const hex = (rgb: number[]) =>
  '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')
const gamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
function fromLab(l: number, a: number, b: number) {
  const [x, y, z] = [
    l + 0.3963377774 * a + 0.2158037573 * b,
    l - 0.1055613458 * a - 0.0638541728 * b,
    l - 0.0894841775 * a - 1.291485548 * b,
  ].map((v) => v ** 3)
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ].map((v) => gamma(Math.max(0, v)))
}
export function ink(text: string | undefined): Ink | undefined {
  const v = (text || '').trim().toLowerCase()
  if (v === 'transparent') return { color: '#000000', opacity: 0 }
  if (Object.hasOwn(named, v)) return { color: named[v], opacity: 1 }
  const short = /^#([\da-f]{3,4})$/.exec(v)
  const full = short ? '#' + [...short[1]].map((c) => c + c).join('') : v
  if (/^#([\da-f]{6}|[\da-f]{8})$/.test(full))
    return {
      color: full.slice(0, 7),
      opacity: full.length > 7 ? Math.round((parseInt(full.slice(7), 16) / 255) * 100) / 100 : 1,
    }
  const call = /^([a-z-]+)\((.*)\)$/s.exec(v)
  if (!call) return
  if (call[1] === 'color-mix') {
    // Mostly a colour made see-through, or two solid ones.
    const [, a, b] = cut(call[2], ',')
    if (!b) return
    const part = (t: string) => {
      const share = / ([\d.]+)%$|^([\d.]+)% /.exec(t)
      return {
        ink: ink(t.replace(/ [\d.]+%$|^[\d.]+% /, '')),
        share: share && Number(share[1] ?? share[2]) / 100,
      }
    }
    const [p, q] = [part(a), part(b)]
    const k = p.share ?? (q.share === null ? 0.5 : 1 - q.share)
    if (!p.ink || !q.ink) return
    if (!q.ink.opacity) return { ...p.ink, opacity: p.ink.opacity * k }
    if (!p.ink.opacity) return { ...q.ink, opacity: q.ink.opacity * (1 - k) }
    const rgb = (c: string) => [1, 3, 5].map((n) => parseInt(c.slice(n, n + 2), 16) / 255)
    const [x, y] = [rgb(p.ink.color), rgb(q.ink.color)]
    return {
      color: hex(x.map((n, i) => n * k + y[i] * (1 - k))),
      opacity: p.ink.opacity * k + q.ink.opacity * (1 - k),
    }
  }
  const parts = call[2].split(/[\s,/]+/).filter(Boolean)
  const number = (t: string | undefined, whole: number) =>
    !t || t === 'none' ? 0 : t.endsWith('%') ? (parseFloat(t) / 100) * whole : parseFloat(t)
  const opacity = parts[3] === undefined ? 1 : Math.min(1, number(parts[3], 1))
  const turn = (t: string) => (parseFloat(t) || 0) * (t.endsWith('turn') ? 360 : t.endsWith('rad') ? 180 / Math.PI : 1)
  let rgb: number[] | undefined
  if (/^rgba?$/.test(call[1])) rgb = parts.slice(0, 3).map((t) => number(t, 255) / 255)
  if (/^hsla?$/.test(call[1])) {
    const h = ((turn(parts[0]) % 360) + 360) % 360,
      s = number(parts[1], 1),
      l = number(parts[2], 1)
    const f = (n: number) => {
      const k = (n + h / 30) % 12
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    }
    rgb = [f(0), f(8), f(4)]
  }
  if (call[1] === 'oklch') {
    const c = number(parts[1], 0.4),
      h = (turn(parts[2] || '0') * Math.PI) / 180
    rgb = fromLab(number(parts[0], 1), c * Math.cos(h), c * Math.sin(h))
  }
  if (call[1] === 'oklab') rgb = fromLab(number(parts[0], 1), number(parts[1], 0.4), number(parts[2], 0.4))
  return rgb && rgb.length === 3 && rgb.every(Number.isFinite) ? { color: hex(rgb), opacity } : undefined
}
