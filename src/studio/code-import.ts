import {
  cascade,
  cut,
  expand,
  fill,
  ink,
  length,
  pairs,
  pathOf,
  pieces,
  readSheet,
  screenSize,
  type Ink,
  type Length,
  type Path,
} from './css'
import { unfenced } from './code-text'
import { stableId, type Art } from './figma'
import { knownFamily } from './fonts'
import { attributeName, readJSX, Unreadable, type Markup } from './jsx'
import { reflow, withRuler } from './layout'
import {
  maxSize,
  minSize,
  type Asset,
  type Graphic,
  type Paint,
  type Placement,
  type Shade,
  type Sizing,
  type Span,
  type Token,
  type TokenKind,
} from './model'
import { blends, cornerKeys, insets } from './paint'
import { tidySpans } from './rich-text'
import { cssVars, fields, tokenValue, validToken, type TokenField } from './tokens'

// Rebuilds copied code as layers: React with Tailwind classes, or HTML with CSS.
export type Photo = { layer: string; url: string; title: string; fit: 'fill' | 'fit' }
type Known = {
  tokens?: Token[]
  assets?: Asset[]
  room?: number
  // The theme that ships with Tailwind.
  theme: string
  ruler?: Parameters<typeof withRuler>[0]
  inlineOnly?: boolean
  readHTML: (html: string) => (Markup | string)[]
  // The drawings of icons that the code only names.
  library?: (names: string[]) => Promise<Map<string, string>>
  // Loads pictures and tells their size. Those that fail are left out.
  photos?: (urls: string[]) => Promise<Map<string, { w: number; h: number }>>
  // Another drawing in the file that looks exactly the same.
  icon?: (title: string, svg: string) => Promise<string | undefined>
  // Runs before anything is measured.
  fonts?: (items: Placement[]) => Promise<unknown>
}
export type Rebuilt = {
  items: Placement[]
  arts: Art[]
  photos: Photo[]
  tokens: Token[]
  missing: number
  fonts: string[]
}
type Styles = {
  // The declared values, also the inherited ones.
  raw: Map<string, string>
  css: (prop: string) => string | undefined
  vars: (name: string) => string | undefined
  // Worked out against the text around it.
  size: number
  track: number
  tight: boolean
  lead: { ratio?: number; px?: number }
  // The line of the closest element that draws one under or through its text.
  line?: 'underline' | 'strike'
  // The element these inherited values came from.
  of?: Styles
}
type Side = 't' | 'r' | 'b' | 'l'
type Dim = 'w' | 'h'
type Box = {
  i: Placement
  kids: Box[]
  s: Styles
  inline: boolean
  // Taken out of the flow and placed by its edges.
  free: boolean
  z: number
  margin: Record<Side, number | 'auto'>
  // Follows its content only because nothing else was said.
  loose: boolean
  ratio?: number
  // The code does not tell its size.
  guessed?: boolean
  // Rows of one table share their columns.
  table?: Markup
  // A gradient towards a corner, by its place among the fills.
  corners?: ([x: number, y: number] | undefined)[]
  // Distances between children that slide over each other.
  overlap?: number[]
  late: Box[]
}
type Around = {
  path?: Path
  s: Styles
  box?: Box
  holder?: Box
  back: string
  see: number
  width: number
}
const wordless = /^(head|link|meta|title|script|noscript|style|template|base|source|track|param|datalist)$/
const inlineTags =
  /^(a|abbr|b|bdi|bdo|br|cite|code|data|del|dfn|em|font|i|ins|kbd|label|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr)$/
const blockish = /^(button|input|select|textarea|progress|meter)$/
const replaced = /^(img|svg|video|canvas|iframe|picture|object|embed|audio)$/
const inherited =
  /^(color|font-family|font-size|font-weight|font-style|line-height|letter-spacing|text-align|text-transform|text-shadow|white-space|list-style-type|visibility|cursor)$/
const round = (n: number, digits = 2) => {
  const k = 10 ** digits
  return Math.round(n * k) / k
}
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const capital = (v: string) => v.charAt(0).toUpperCase() + v.slice(1)
const isHTML = (code: string) =>
  /^(<!--[\s\S]*?-->\s*)*<(!doctype|html|head|body|link|meta|style|title)\b/i.test(code)
    ? !/className=|<style[^>]*>\s*\{/.test(code)
    : /^</.test(code) && !/className=|=\{|\{\/\*|\{["'`(]/.test(code)
// The shared colours of shadcn/ui, which its components name but never declare.
const shared: Record<string, string> = {
  background: '#ffffff', foreground: '#0a0a0a', card: '#ffffff', 'card-foreground': '#0a0a0a',
  popover: '#ffffff', 'popover-foreground': '#0a0a0a', primary: '#171717', 'primary-foreground': '#fafafa',
  secondary: '#f5f5f5', 'secondary-foreground': '#171717', muted: '#f5f5f5', 'muted-foreground': '#737373',
  accent: '#f5f5f5', 'accent-foreground': '#171717', destructive: '#e7000b', border: '#e5e5e5',
  input: '#e5e5e5', ring: '#a1a1a1',
}
// Classes that style the children, as values the parent can answer for.
const reworded = (name: string) => {
  const [, minus, axis, size] = /^(-?)space-([xy])-(\[.+\]|[\d.]+|px)$/.exec(name) || []
  if (axis && !minus) return ['gap-' + axis + '-' + size, '[--x-space:1]']
  if (axis)
    return ['[--x-over:' + (size.startsWith('[') ? size.slice(1, -1) : size === 'px' ? '1px' : Number(size) * 4 + 'px') + ']']
  const [, line, width] = /^divide-([xy])(?:-(\d+))?$/.exec(name) || []
  if (line) return ['[--x-divide-' + line + ':' + (width || 1) + 'px]']
  if (name.startsWith('divide-')) return ['accent-' + name.slice(7)]
  return [name]
}
async function tailwind(names: string[], themes: string[], theme: string) {
  const { compile } = await import('tailwindcss')
  const all = names.join(' ')
  const used = Object.entries(shared).filter(([k]) => all.includes('-' + k))
  const extra = used.length
    ? '\n@theme {' + used.map(([k, v]) => '--color-' + k + ':' + v + ';').join('') + '}'
    : ''
  for (const own of themes.length ? [themes.join('\n'), ''] : [''])
    try {
      return (await compile(theme + extra + '\n' + own + '\n@tailwind utilities;')).build(names)
    } catch {
      // Something in the pasted theme is not Tailwind.
    }
  return ''
}
const every = (list: (Markup | string)[], see: (m: Markup) => void, level = 0) => {
  if (level > 200) throw new Unreadable('This code is nested too deep')
  for (const m of list)
    if (typeof m !== 'string') {
      see(m)
      every(m.children, see, level + 1)
    }
}
const wordsOf = (m: Markup): string =>
  m.children.map((v) => (typeof v === 'string' ? v : wordsOf(v))).join('')

// Icons are often only named. The well-known ones get their drawing back.
async function named(markup: (Markup | string)[], known: Known) {
  const wanted = new Map<string, Markup[]>()
  every(markup, (m) => {
    if (m.tag === 'icon' && m.attrs.name) {
      m.name = m.attrs.name
      m.tag = 'x-missing'
    }
    if (m.tag !== 'x-missing' || !m.name || m.children.length || m.attrs.src !== undefined) return
    if (m.from && !/lucide|icon/i.test(m.from)) return
    wanted.set(m.name, [...(wanted.get(m.name) || []), m])
  })
  const found = wanted.size ? await known.library?.([...wanted.keys()]) : undefined
  for (const [name, svg] of found || []) {
    const drawing = known.readHTML(svg).find((v): v is Markup => typeof v !== 'string' && v.tag === 'svg')
    if (!drawing) continue
    for (const m of wanted.get(name) || []) {
      const { size, class: more, ...attrs } = m.attrs
      m.tag = 'svg'
      m.name = name.replace(/Icon$/, '')
      m.attrs = { ...drawing.attrs, ...(size ? { width: size, height: size } : {}), ...attrs, class: more || '' }
      m.children = structuredClone(drawing.children)
    }
  }
}
// The looks of common shadcn/ui parts, which such code imports.
const parts: Record<string, string> = {
  Button: 'display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:8px;padding:8px 16px;font-size:14px;line-height:20px;font-weight:500;white-space:nowrap;text-align:center',
  Badge: 'display:inline-flex;align-items:center;justify-content:center;gap:4px;border-radius:999px;padding:2px 8px;font-size:12px;line-height:16px;font-weight:500;white-space:nowrap',
  Card: 'display:flex;flex-direction:column;gap:24px;border-radius:14px;border:1px solid #e5e5e5;background-color:#ffffff;color:#0a0a0a;padding-top:24px;padding-bottom:24px;box-shadow:0 1px 3px rgb(0 0 0 / .1)',
  CardHeader: 'display:grid;gap:8px;padding-left:24px;padding-right:24px',
  CardTitle: 'line-height:1;font-weight:600',
  CardDescription: 'font-size:14px;line-height:20px;color:#737373',
  CardContent: 'padding-left:24px;padding-right:24px',
  CardFooter: 'display:flex;align-items:center;padding-left:24px;padding-right:24px',
  Label: 'font-size:14px;line-height:1;font-weight:500',
  Separator: 'height:1px;width:100%;background-color:#e5e5e5',
}
const kinds: Record<string, string> = {
  default: 'background-color:#171717;color:#fafafa',
  secondary: 'background-color:#f5f5f5;color:#171717',
  destructive: 'background-color:#e7000b;color:#ffffff',
  outline: 'border:1px solid #e5e5e5;background-color:#ffffff;color:#0a0a0a',
  ghost: '',
  link: 'color:#171717',
}
const partLook = (m: Markup) => {
  if (m.tag !== 'x-missing' || !Object.hasOwn(parts, m.name || '')) return []
  const kind = /^(Button|Badge)$/.test(m.name!) ? m.attrs.variant || 'default' : ''
  return pairs(parts[m.name!] + ';' + (Object.hasOwn(kinds, kind) ? kinds[kind] : ''))
}
// A text field from elsewhere is still a text field.
const fieldTags: Record<string, string> = { Input: 'input', Textarea: 'textarea', Link: 'a', NextLink: 'a' }
const fieldLook = 'width:100%;border-radius:8px;border:1px solid #e5e5e5;padding:8px 12px;font-size:14px;line-height:20px'

export async function rebuild(source: string, known: Known): Promise<Rebuilt> {
  const code = unfenced(source).trim()
  let markup: (Markup | string)[]
  const html = known.inlineOnly || isHTML(code)
  try {
    markup = html ? known.readHTML(code) : readJSX(code)
  } catch (error) {
    if (html || !/^</.test(code) || /className=|=\{/.test(code)) throw error
    markup = known.readHTML(code)
  }
  const styles: string[] = [],
    used = new Set<string>()
  let count = 0
  every(markup, (m) => {
    if (++count > 6000) throw new Unreadable('This code has too many elements')
    const plain = m.tag === 'x-missing' && fieldTags[m.name || '']
    if (plain) {
      m.tag = plain
      delete m.name
      if (plain !== 'a') m.attrs.style = fieldLook + ';' + (m.attrs.style || '')
    }
    if (m.tag === 'style') styles.push(wordsOf(m))
    for (const c of (m.attrs.class || '').split(/\s+/)) if (c) used.add(c)
  })
  await named(markup, known)
  const own = readSheet(styles.join('\n'), 1)
  const styled = new Set(own.rules.flatMap((r) => r.parts.flatMap((p) => p.classes)))
  const loose = [...used].filter((c) => !styled.has(c))
  // A stylesheet that covers its classes does not need Tailwind.
  const tw =
    /cdn\.tailwindcss|@import\s+["']tailwindcss/.test(code) ||
    (loose.length > 0 && loose.length >= used.size / 2) ||
    (!html && !styles.length)
  if (known.inlineOnly && (tw || styles.length || used.size)) throw new Unreadable('Use inline styles without classes.')
  if (tw)
    every(markup, (m) => {
      if (m.attrs.class)
        m.attrs.class = m.attrs.class.split(/\s+/).filter(Boolean).flatMap(reworded).join(' ')
    })
  const base = tw
    ? readSheet(
        await tailwind(
          [...new Set(loose.flatMap(reworded))],
          styles.join('\n').match(/@theme[^{]*\{[^}]*\}/g) || [],
          known.theme,
        ),
      )
    : { rules: [], initial: new Map<string, string>() }
  const builder = build(markup, { base, own, tw }, known)
  await builder.settleIcons()
  const items = builder.flat()
  await Promise.all([known.fonts?.(items), builder.settlePhotos()])
  return { ...builder.result(), items: known.ruler ? withRuler(known.ruler, () => settle(builder.roots)) : settle(builder.roots) }
}

function build(
  markup: (Markup | string)[],
  { base, own, tw }: { base: ReturnType<typeof readSheet>; own: ReturnType<typeof readSheet>; tw: boolean },
  known: Known,
) {
  const rules = cascade([base, own])
  const root = new Map(rules.root.filter(([k]) => k.startsWith('--')))
  const initial = new Map([...base.initial, ...own.initial])
  // Variables this code declares, apart from those of Tailwind.
  const declared = new Set(
    own.rules.flatMap((r) => r.css.map(([k]) => k)).filter((k) => k.startsWith('--')),
  )
  const have = new Map<string, Token>()
  for (const [id, name] of cssVars(known.tokens))
    have.set(name, known.tokens!.find((t) => t.id === id)!)
  const tokens = new Map<string, Token>()
  const arts = new Map<string, Art>()
  const photos: Photo[] = []
  const fonts = new Set<string>()
  let missing = 0,
    made = 0

  const topVars = (name: string) => {
    const v = root.get(name) ?? initial.get(name)
    if (v !== undefined) return v
    const t = have.get(name)
    return t && t.value + (t.kind === 'Dimensions' ? 'px' : '')
  }
  const top: Styles = {
    raw: new Map([['color', '#000000']]),
    css: (p) => (p === 'color' ? '#000000' : undefined),
    vars: topVars,
    size: 16,
    track: 0,
    tight: false,
    lead: { ratio: tw ? 1.5 : 1.2 },
  }
  function usual(m: Markup, up?: Styles): [string, string][] {
    const t = m.tag
    const out: [string, string][] = partLook(m)
    const h = /^h([1-6])$/.exec(t)
    if (/^(b|strong|th)$/.test(t) || (h && !tw)) out.push(['font-weight', '700'])
    if (/^(code|kbd|pre|samp)$/.test(t)) out.push(['font-family', 'monospace'])
    if (/^(em|i|cite|var|dfn|address)$/.test(t)) out.push(['font-style', 'italic'])
    if (/^(u|ins)$/.test(t)) out.push(['text-decoration', 'underline'])
    if (/^(s|del|strike)$/.test(t)) out.push(['text-decoration', 'line-through'])
    if (t === 'small') out.push(['font-size', '80%'])
    if (t === 'pre') out.push(['white-space', 'pre'])
    if (t === 'button' || (t === 'th' && !up?.raw.has('text-align'))) out.push(['text-align', 'center'])
    if (/^(sub|sup)$/.test(t)) out.push(['font-size', '75%'])
    if (t === 'hr') out.push(['border-top', '1px solid ' + (tw ? 'currentcolor' : '#808080')])
    if (!tw) {
      const heads = [2, 0.67, 1.5, 0.83, 1.17, 1, 1, 1.33, 0.83, 1.67, 0.67, 2.33]
      if (h) {
        const k = Number(h[1]) * 2 - 2
        out.push(['font-size', heads[k] + 'em'], ['margin', heads[k + 1] + 'em 0'])
      }
      if (/^(p|ul|ol|dl|blockquote|figure|pre)$/.test(t)) out.push(['margin', '1em 0'])
      if (t === 'hr') out.push(['margin', '8px 0'])
      if (t === 'body') out.push(['margin', '8px'])
      if (/^(ul|ol)$/.test(t)) out.push(['padding-left', '40px'], ['list-style-type', t === 'ol' ? 'decimal' : 'disc'])
      if (t === 'a' && m.attrs.href !== undefined) out.push(['color', '#0000ee'], ['text-decoration', 'underline'])
      if (/^(button|input|select|textarea)$/.test(t))
        out.push(['font-size', '13.333px'], ['font-weight', '400'], ['color', '#000000'], ['padding', '1px 6px'], ['background-color', t === 'button' ? '#efefef' : '#ffffff'], ['border', '1px solid #767676'], ['box-sizing', 'border-box'])
    }
    if (/^(img|svg|canvas|video|iframe)$/.test(t))
      for (const d of ['width', 'height'])
        if (/^[\d.]+(%|px)?$/.test(m.attrs[d] || ''))
          out.push([d, m.attrs[d].replace(/\d$/, '$&px')])
    return out
  }
  const cache = new Map<Markup, Styles>()
  function styleOf(path: Path, up: Styles): Styles {
    const done = cache.get(path.node)
    if (done) return done
    const all = [...usual(path.node, up), ...rules.of(path), ...pairs(path.node.attrs.style || '')]
    const mine = new Map(all.filter(([k]) => k.startsWith('--')))
    for (const [k] of pairs(path.node.attrs.style || '')) if (k.startsWith('--')) declared.add(k)
    const vars = (name: string) => {
      const v = mine.get(name) ?? (name.startsWith('--tw-') || name.startsWith('--x-') ? initial.get(name) : up.vars(name))
      return v === 'initial' || v === '' ? undefined : v
    }
    const raw = new Map([...up.raw].filter(([k]) => inherited.test(k)))
    for (const [k, v] of all) {
      if (k.startsWith('--')) continue
      // A variable can hold several values, which only counts once it is known.
      const full = v.includes('var(') ? fill(v, vars) : v
      const text = full !== undefined && pieces(full).length !== pieces(v).length ? full : v
      for (const [p, x] of expand(k, text)) {
        if (full === undefined || /^(initial|unset|revert|revert-layer)$/.test(x)) {
          if (inherited.test(p) && up.raw.has(p) && !/^(initial|revert)/.test(x)) raw.set(p, up.raw.get(p)!)
          else raw.delete(p)
        } else if (x === 'inherit') {
          const from = up.raw.get(p)
          if (from === undefined) raw.delete(p)
          else raw.set(p, from)
        } else raw.set(p, x)
      }
    }
    const s = styled(raw, vars, up)
    cache.set(path.node, s)
    return s
  }
  function styled(raw: Map<string, string>, vars: Styles['vars'], up: Styles): Styles {
    const filled = new Map<string, string | undefined>()
    const css = (p: string) => {
      if (!filled.has(p)) {
        const v = raw.get(p)
        filled.set(p, v === undefined ? undefined : fill(v, vars)?.trim() || undefined)
      }
      return filled.get(p)
    }
    const own = (p: string) => raw.get(p) !== up.raw.get(p)
    const s: Styles = { raw, css, vars, size: up.size, track: up.track, tight: up.tight, lead: up.lead }
    if (own('font-size')) {
      const v = css('font-size') || ''
      const word = { small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, smaller: up.size / 1.2, larger: up.size * 1.2, 'x-small': 10 }[v]
      const l = length(v, up.size)
      if (word) s.size = word
      else if (l) s.size = l.px + (l.pct / 100) * up.size
    }
    if (own('letter-spacing') || (s.tight && s.size !== up.size)) {
      const v = css('letter-spacing') || 'normal'
      s.tight = own('letter-spacing') && v.replace(/\s/g, '') === '-0.04em'
      s.track = own('letter-spacing') ? (length(v, s.size)?.px ?? 0) : up.track
    }
    if (own('line-height')) {
      const v = css('line-height') || 'normal'
      const l = length(v, s.size)
      s.lead = !l
        ? { ratio: 1.2 }
        : l.pct
          ? { px: (l.pct / 100) * s.size }
          : /\d(px|r?em|ch|pt|v[wh])\b/.test(v)
            ? { px: l.px }
            : { ratio: l.px }
    }
    const line = css('text-decoration-line') ?? css('text-decoration') ?? ''
    s.line = /underline/.test(line)
      ? 'underline'
      : /line-through/.test(line)
        ? 'strike'
        : // Lines run through everything inside, apart from boxes of their own.
          /^inline-/.test(css('display') || '') || /absolute|fixed/.test(css('position') || '')
          ? undefined
          : up.line
    return s
  }
  const bare = (s: Styles): Styles => ({
    ...styled(new Map([...s.raw].filter(([k]) => inherited.test(k))), s.vars, s),
    of: s.of ?? s,
  })
  const sameSource = (a: Styles, b: Styles) => (a.of ?? a) === (b.of ?? b)
  const seenAt = (s: Styles) => {
    const l = length(s.css('opacity') ?? '1')
    return l ? l.px + l.pct / 100 : 1
  }
  const paintOf = (s: Styles, prop: string): Ink | undefined => colour(s, s.css(prop))
  const colour = (s: Styles, v?: string): Ink | undefined => {
    if (!v) return
    if (/currentcolor/i.test(v)) {
      const now = s.css('color') || '#000000'
      if (/currentcolor/i.test(now)) return { color: '#000000', opacity: 1 }
      v = v.replace(/currentcolor/gi, now)
    }
    return ink(v)
  }
  const over = (c: Ink, back: string) => {
    if (c.opacity >= 0.985) return c.color
    const at = (v: string, k: number) => parseInt(v.slice(k, k + 2), 16)
    return (
      '#' +
      [1, 3, 5]
        .map((k) => Math.round(at(c.color, k) * c.opacity + at(back, k) * (1 - c.opacity)).toString(16).padStart(2, '0'))
        .join('')
    )
  }
  // Ties a value to the variable it was written with.
  function link(i: Placement, key: TokenField, raw: string | undefined, s: Styles, value: unknown) {
    const name = /^var\(\s*(--[\w-]+)\s*(?:,.*)?\)$/s.exec(raw || '')?.[1]
    if (!name || value === undefined || !(declared.has(name) || have.has(name)) || /^--(tw|x)-/.test(name)) return
    const kind = fields[key].kind as TokenKind
    const text = typeof value === 'number' ? String(round(value, 4)) : String(value)
    const fits = (t?: Token) =>
      t && t.kind === kind && t.value.toLowerCase() === text.toLowerCase() && String(tokenValue(key, t)) === t.value
    let token = have.get(name)
    if (!token) {
      const next = {
        id: tokens.get(name)?.id ?? crypto.randomUUID(),
        name: name.slice(2).slice(0, 80),
        kind,
        value: text,
      }
      token = tokens.get(name) ?? next
      if (!validToken(kind, text) || !fits(token)) return
      if (!tokens.has(name) && (known.tokens?.length || 0) + tokens.size >= 500) return
      tokens.set(name, token)
    }
    if (fits(token)) i.tokens = { ...i.tokens, [key]: token.id }
  }
  // Text without anything of its own around it, together with its styles.
  type Run = { text: string; s: Styles }
  function runsOf(path: Path, s: Styles, sole = true): Run[] | undefined {
    const out: Run[] = []
    const real = path.node.children.filter((c) => typeof c !== 'string' || c.trim())
    // Every child of a row stands on its own.
    if (real.length > 1 && /flex|grid/.test(s.css('display') || '')) return
    for (const c of path.node.children) {
      if (typeof c === 'string') {
        out.push({ text: c, s })
        continue
      }
      if (c.tag === 'br') {
        out.push({ text: '\u2028', s })
        continue
      }
      if (wordless.test(c.tag)) continue
      if (!inlineTags.test(c.tag) && !(c.tag === 'x-missing' && c.children.length)) return
      const at = pathOf(c, path)
      const t = styleOf(at, s)
      const display = t.css('display')
      if (display === 'none') continue
      const only = sole && real.length === 1
      if (!plain(t) || (display && !/^(inline|inline-block|contents)$/.test(display) && !only)) return
      const inner = runsOf(at, t, only)
      if (!inner) return
      out.push(...inner)
    }
    return out
  }
  // Letters of different sizes stand on one line, not on the edge of their boxes.
  function level(boxes: Box[]) {
    const lift = (b: Box) => {
      const g = b.i.graphic
      return g?.type === 'Text' && !g.background ? g.size * ((g.leading ?? 1.12) / 2 - 0.364) + insets(b.i.presentation).b : undefined
    }
    const most = Math.max(...boxes.map((b) => lift(b) ?? 0))
    for (const b of boxes) {
      const now = lift(b)
      if (now !== undefined && most - now > 0.4) addPad(b, 'b', most - now)
    }
  }
  const cutsGlyphs = (s: Styles) => s.css('background-clip') === 'text'
  function plain(s: Styles) {
    if (/absolute|fixed/.test(s.css('position') || '')) return false
    if (/flex|grid/.test(s.css('display') || '')) return false
    if (!cutsGlyphs(s) && (paintOf(s, 'background-color')?.opacity || /\(/.test(s.css('background-image') || s.css('background') || ''))) return false
    for (const side of ['top', 'right', 'bottom', 'left'])
      if (length(s.css('padding-' + side))?.px || borderAt(s, side) || length(s.css('margin-' + side), s.size)?.px) return false
    return !/\d/.test((s.css('width') || '') + (s.css('height') || '')) && !/\d/.test(s.css('box-shadow') || '')
  }
  function borderAt(s: Styles, side: string) {
    const style = s.css('border-' + side + '-style') ?? 'none'
    if (/none|hidden/.test(style)) return 0
    const v = s.css('border-' + side + '-width') ?? 'medium'
    return { thin: 1, medium: 3, thick: 5 }[v] ?? length(v, s.size)?.px ?? 0
  }
  // The words with the white space and the capitals a browser shows.
  function wordsFrom(runs: Run[], white: string): Run[] {
    const keep = /^(pre|break-spaces)/.test(white) && white !== 'pre-line'
    const out: Run[] = []
    let last = '',
      before = ''
    const unspace = () => {
      const r = [...out].reverse().find((v) => v.text)
      if (last === ' ' && r) r.text = r.text.slice(0, -1)
    }
    for (const { text, s } of runs) {
      const upper = s.css('text-transform')
      const run = { text: '', s }
      out.push(run)
      for (let c of text.replace(/\r\n?/g, '\n')) {
        if (c === '\u2028') {
          if (!keep) unspace()
          c = '\n'
        } else if (!keep && /[ \t\n\f]/.test(c) && !(c === '\n' && white === 'pre-line')) {
          if (last === ' ' || (white !== 'pre-line' && (last === '' || last === '\n'))) continue
          c = ' '
        } else if (upper === 'uppercase' || (upper === 'capitalize' && !before.trim())) c = c.toUpperCase()
        else if (upper === 'lowercase') c = c.toLowerCase()
        run.text += c
        last = before = c
      }
    }
    if (!keep && white !== 'pre-line') unspace()
    return out.filter((r) => r.text)
  }
  const textFrom = (runs: Run[], white: string) => wordsFrom(runs, white).map((r) => r.text).join('')
  const tagNames: Record<string, string> = {
    nav: 'Nav', header: 'Header', footer: 'Footer', main: 'Main', section: 'Section', aside: 'Sidebar',
    article: 'Article', ul: 'List', ol: 'List', li: 'Item', button: 'Button', a: 'Link', form: 'Form',
    label: 'Label', input: 'Input', textarea: 'Text area', select: 'Select', img: 'Image', svg: 'Icon',
    table: 'Table', tr: 'Row', td: 'Cell', th: 'Cell', figure: 'Figure', hr: 'Divider', body: 'Page', video: 'Video',
  }
  function nameOf(m: Markup | undefined, otherwise: string) {
    if (!m) return otherwise.slice(0, 100)
    const a = m.attrs
    const readable = (v: string) => capital(v.replace(/[-_]+/g, ' ').replace(/ \d+$/, '').trim())
    const css = (a.class || '').split(/\s+/).find((c) => named.has(c))
    const name =
      a['data-node-label'] ||
      a['data-label'] ||
      a['data-name'] ||
      (m.name && m.name.replace(/([a-z\d])([A-Z])/g, '$1 $2')) ||
      a['aria-label'] ||
      a.alt ||
      (a.id && readable(a.id)) ||
      (css && readable(css)) ||
      ''
    return (name.trim() || otherwise || tagNames[m.tag] || 'Frame').replace(/\s+/g, ' ').slice(0, 100)
  }
  const named = new Set(own.rules.flatMap((r) => (r.parts.length === 1 ? r.parts[0].classes : [])))
  const graphic = (type: Graphic['type'], name: string, more: Partial<Graphic> = {}): Graphic => ({
    type, name, fill: '#ffffff', content: '', size: 16, radius: 0, weight: 400, opacity: 1, rotation: 0, ...more,
  })
  function box(i: Partial<Placement>, s: Styles, more: Partial<Box> = {}): Box {
    if (++made > (known.room ?? 2000)) throw new Unreadable('This design has more layers than fit on the page')
    const id = crypto.randomUUID()
    return {
      i: { id, asset: id, x: 0, y: 0, w: minSize, h: minSize, explicitParent: true, presentation: {}, ...i },
      kids: [], s, inline: false, free: false, z: 0, loose: true, late: [],
      margin: { t: 0, r: 0, b: 0, l: 0 },
      ...more,
    }
  }
  const frame = (name: string, s: Styles, presentation: Placement['presentation'], kids: Box[]) => {
    const b = box({ graphic: graphic('Frame', name, { noFill: true }), presentation }, bare(s))
    b.kids = kids
    return b
  }

  function gradient(text: string, s: Styles): Paint | undefined {
    const m = /^(?:-webkit-)?(?:repeating-)?(linear|radial|conic)-gradient\((.*)\)$/s.exec(text.trim())
    if (!m) return
    const parts = cut(m[2], ',').map((v) => v.replace(/\s*\bin (oklab|oklch|srgb|hsl|lab|lch|srgb-linear)\b( (longer|shorter|increasing|decreasing) hue)?/g, '').trim())
    let angle: number | undefined
    const first = parts[0] ?? ''
    if (!colour(s, pieces(first).find((v) => colour(s, v)))) {
      parts.shift()
      const turn = /([-+]?[\d.]+)(deg|turn|rad|grad)/.exec(first)
      if (turn)
        angle = Number(turn[1]) * { deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 }[turn[2]]!
      else if (first.startsWith('to ')) {
        const [x, y] = [/right/.test(first) ? 1 : /left/.test(first) ? -1 : 0, /top/.test(first) ? 1 : /bottom/.test(first) ? -1 : 0]
        angle = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360
      }
    }
    const stops: { color: string; opacity?: number; at?: number }[] = []
    for (const p of parts) {
      const bits = pieces(p)
      const c = colour(s, bits.find((v) => colour(s, v)))
      if (!c) continue
      const at = bits.flatMap((v) => {
        if (colour(s, v)) return []
        const deg = /^([\d.]+)deg$/.exec(v)
        const l = deg ? { pct: Number(deg[1]) / 3.6 } : length(v)
        return l && (l.pct || /^0/.test(v)) ? [clamp(round(l.pct / 100, 4), 0, 1)] : []
      })
      for (const a of at.length ? at : [undefined])
        stops.push({ color: c.color, ...(c.opacity < 1 ? { opacity: round(c.opacity, 3) } : {}), at: a })
    }
    if (stops.length < 2) return
    // Places that were left out sit evenly between their neighbours.
    stops[0].at ??= 0
    stops.at(-1)!.at ??= 1
    for (let k = 1; k < stops.length; k++)
      if (stops[k].at === undefined) {
        const next = stops.findIndex((v, n) => n > k && v.at !== undefined)
        const from = stops[k - 1].at!
        stops[k].at = round(from + (stops[next].at! - from) / (next - k + 1), 4)
      }
    const type = capital(m[1]) as Paint['type']
    const flat = type === 'Linear' && stops.every((v) => v.color === stops[0].color && v.opacity === stops[0].opacity)
    if (flat) return { type: 'Solid', color: stops[0].color, ...(stops[0].opacity === undefined ? {} : { opacity: stops[0].opacity }) }
    // Clear means clear of the neighbour's colour, not fading through black.
    stops.forEach((v, k) => {
      if (v.opacity === 0) v.color = (stops[k - 1] ?? stops[k + 1]).color
    })
    return {
      type,
      color: stops[0].color,
      ...(type === 'Radial' ? {} : { angle: round(clamp(angle ?? (type === 'Linear' ? 180 : 0), -360, 360)) }),
      stops: stops.slice(0, 12) as Paint['stops'],
    }
  }
  // Gradients towards a corner depend on the shape of the box.
  const toCorner = new Map<Paint, [number, number]>()
  type Fills = { base?: Ink; raw?: string; fills: Paint[]; url?: string; shader?: string }
  function backgrounds(s: Styles): Fills {
    const out: Fills = { fills: [] }
    const color = paintOf(s, 'background-color')
    if (color?.opacity) {
      out.base = color
      out.raw = s.raw.get('background-color')
    }
    for (const prop of ['background', 'background-image']) {
      const text = s.css(prop)
      if (!text || text === 'none') continue
      if (prop === 'background') delete out.base
      const shader = /^radial-gradient\(ellipse farthest-corner at 28% 22%,\s*#fff7dd,\s*(#[\da-f]{6}) 44%/i.exec(text)
      if (shader) return { fills: [], shader: shader[1] }
      for (const layer of cut(text, ',')) {
        const url = /url\(\s*(["']?)(.*?)\1\s*\)/s.exec(layer)
        if (url) out.url ??= url[2]
        const drawn = pieces(layer).find((v) => /gradient\(/.test(v))
        const g = drawn && gradient(drawn, s)
        const corner = /^[\w-]+\(\s*to (?=.*(left|right))(?=.*(top|bottom))[^,]*,/.exec(drawn || '')
        if (g && corner) toCorner.set(g, [corner[1] === 'right' ? 1 : -1, corner[2] === 'top' ? 1 : -1])
        if (g) out.fills.push(g)
        else if (!url && prop === 'background') {
          const c = colour(s, pieces(layer).find((v) => colour(s, v)))
          if (c?.opacity) {
            out.base = c
            out.raw = s.raw.get('background')
          }
        }
      }
    }
    out.fills = out.fills.slice(0, 8)
    return out
  }
  type Glow = { x: number; y: number; blur: number; spread: number; inset: boolean; ink: Ink }
  function shadows(text: string | undefined, s: Styles): Glow[] {
    return cut(text || '', ',').flatMap((v) => {
      const bits = pieces(v)
      const c = colour(s, bits.find((x) => colour(s, x))) ?? colour(s, 'currentcolor')!
      const n = bits.filter((x) => !colour(s, x) && x !== 'inset').map((x) => length(x, s.size)?.px)
      if (n.length < 2 || n.some((x) => x === undefined) || !c.opacity) return []
      const [x, y, blur = 0, spread = 0] = n as number[]
      return x || y || blur || spread ? [{ x, y, blur, spread, inset: bits.includes('inset'), ink: c }] : []
    })
  }
  const shadeOf = (g: Glow, see = 1): Shade => ({
    color: g.ink.color,
    amount: clamp(round(g.blur), 0, 80),
    x: clamp(round(g.x), -500, 500),
    y: clamp(round(g.y), -500, 500),
    spread: clamp(round(g.spread), -500, 500),
    opacity: round(g.ink.opacity * see, 3),
    ...(g.inset ? { inset: true } : {}),
  })
  // Everything that shows on the box itself.
  function look(b: Box, s: Styles, around: Around, glyphs = false) {
    const g = b.i.graphic!
    const p = b.i.presentation!
    const text = g.type === 'Text'
    const see = around.see
    const back = backgrounds(s)
    if (!cutsGlyphs(s) && !glyphs) {
      if (text) {
        if (back.base) {
          g.background = over(back.base, around.back)
          link(b.i, 'background', back.raw, s, g.background)
        }
      } else if (back.shader) Object.assign(g, { type: 'Shader', fill: back.shader })
      else {
        if (back.fills.some((f) => toCorner.has(f))) b.corners = back.fills.map((f) => toCorner.get(f))
        if (back.fills.length) g.fills = back.fills.map((f) => (see < 1 ? { ...f, opacity: round((f.opacity ?? 1) * see, 3) } : f))
        if (back.base) {
          delete g.noFill
          g.fill = back.base.color
          const o = round(back.base.opacity * see, 3)
          if (o < 1) g.fillOpacity = o
          else link(b.i, 'fill', back.raw, s, g.fill)
        } else g.noFill = true
      }
    }
    const radii = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((c) => {
      const raw = s.css('border-' + c + '-radius')
      const l = length(raw, s.size)
      return { pct: l?.pct ?? 0, px: !l ? 0 : l.pct ? 999 : clamp(round(l.px), 0, l.px > 1500 ? 999 : 1500) }
    })
    if (radii.every((r) => r.px === radii[0].px)) {
      g.radius = radii[0].px
      const raw = s.raw.get('border-top-left-radius')
      if (cornerKeys.every((_, k) => s.raw.get('border-' + ['top-left', 'top-right', 'bottom-right', 'bottom-left'][k] + '-radius') === raw))
        link(b.i, 'radius', raw, s, g.radius)
    } else cornerKeys.forEach((key, k) => (g[key] = radii[k].px))
    if (g.type === 'Rectangle' && radii.every((r) => r.pct >= 50)) Object.assign(g, { type: 'Ellipse', radius: 0 })
    const glows = shadows(s.css('box-shadow'), s)
    const effects: NonNullable<Graphic['effects']> = {}
    const others: Shade[] = []
    const edge = (['top', 'right', 'bottom', 'left'] as const).map((side) => ({
      side, w: borderAt(s, side), c: colour(s, s.css('border-' + side + '-color') ?? 'currentcolor'),
    }))
    const even = edge.every((e) => e.w === edge[0].w && e.c?.color === edge[0].c?.color && e.c?.opacity === edge[0].c?.opacity)
    const ground = back.base ? over(back.base, around.back) : around.back
    if (even && edge[0].w && edge[0].c?.opacity)
      effects.Border = { color: over({ ...edge[0].c, opacity: edge[0].c.opacity * see }, ground), amount: clamp(round(edge[0].w), 0, 80) }
    for (const w of glows) {
      const ring = !w.x && !w.y && !w.blur && w.spread > 0 && w.ink.opacity * see >= 0.985
      const amount = clamp(round(w.spread), 0, 80)
      if (ring && w.inset && !effects.Border) effects.Border = { color: w.ink.color, amount }
      else if (ring && !w.inset && !effects.Outline) effects.Outline = { color: w.ink.color, amount }
      else others.push(shadeOf(w, see))
    }
    const line = s.css('outline-style')
    const thick = length(s.css('outline-width'), s.size)?.px
    const lit = line && !/none|hidden/.test(line) && thick && paintOf(s, 'outline-color')
    if (lit && lit.opacity && !effects.Outline) effects.Outline = { color: over(lit, around.back), amount: clamp(round(thick), 0, 80) }
    // Letters cast their own shadow, unless the text has a background.
    const filter = s.css('filter') || ''
    const drops = cut(filter, /\s/).flatMap((v) => /^drop-shadow\((.*)\)$/s.exec(v)?.[1] ?? [])
    if (text && !g.background) others.push(...shadows(s.css('text-shadow'), s).map((w) => shadeOf(w, see)))
    others.push(...drops.flatMap((d) => shadows(d, s)).map((w) => shadeOf(w, see)))
    if (others.length) effects.Shadow = others.shift()
    if (others.length) g.shadows = others.slice(0, 7)
    const soft = length(/(?:^|\s)blur\(([^()]*(?:\([^()]*\))?[^()]*)\)/.exec(filter)?.[1])?.px
    if (soft) effects.Filters = { color: '#000000', amount: clamp(round(soft), 0, 80) }
    if (Object.keys(effects).length) g.effects = effects
    const frost = length(/blur\((.*?)\)/.exec(s.css('backdrop-filter') || '')?.[1])?.px
    if (frost && !text) {
      g.backdropBlur = clamp(round(frost), 0, 100)
      g.fillOpacity ??= g.noFill ? undefined : 1
    }
    const clip = s.css('clip-path') || ''
    if (/^(ellipse|circle)\(/.test(clip)) g.mask = 'circle'
    else if (/^polygon\(\s*50% 0/.test(clip)) g.mask = 'diamond'
    if (!text && /hidden|clip|auto|scroll/.test((s.css('overflow-x') || '') + (s.css('overflow-y') || ''))) g.clip = true
    pads(b, s, even ? edge.map((e) => (e.c?.opacity ? e.w : 0)) : edge.map((e) => e.w))
    turned(b, s)
    return { edge: even ? [] : edge.filter((e) => e.w && e.c?.opacity), url: back.url, p }
  }
  function pads(b: Box, s: Styles, more = [0, 0, 0, 0]) {
    const p = b.i.presentation!
    const all = ['top', 'right', 'bottom', 'left'].map((side) => s.raw.get('padding-' + side))
    const [t, r, bottom, l] = all.map((raw, k) => {
      const v = raw === undefined ? undefined : length(fill(raw, s.vars), s.size)
      return clamp(round((v ? v.px + (v.pct / 100) * around320 : 0) + more[k]), 0, 3000)
    })
    const line = more.some(Boolean)
    if (l === r) {
      if (l) p.px = l
      if (!line && all[1] === all[3]) link(b.i, 'px', all[3], s, p.px)
    } else Object.assign(p, { pl: l, pr: r })
    if (t === bottom) {
      if (t) p.py = t
      if (!line && all[0] === all[2]) link(b.i, 'py', all[0], s, p.py)
    } else Object.assign(p, { pt: t, pb: bottom })
  }
  // Padding in percent is rare. It follows the width of a phone.
  const around320 = 320
  function turned(b: Box, s: Styles) {
    const p = b.i.presentation!
    const change = s.css('transform') || ''
    const turn = /rotate\((-?[\d.]+)(deg|turn|rad)\)/.exec(change) || /^(-?[\d.]+)(deg|turn|rad)$/.exec(s.css('rotate') || '')
    if (turn) {
      const angle = round(clamp(Number(turn[1]) * { deg: 1, turn: 360, rad: 180 / Math.PI }[turn[2]]!, -360, 360))
      if (b.i.graphic) b.i.graphic.rotation = angle
      else p.angle = angle
    }
    const [x, y] = pieces(s.css('scale') || /scale\(([^)]*)\)/.exec(change)?.[1]?.replace(',', ' ') || '')
    const back = (v?: string) => {
      const l = length(v)
      return !!l && l.px + l.pct < 0
    }
    if (back(x) || /scaleX\(\s*-/.test(change)) p.flipX = true
    if (back(y ?? x) || /scaleY\(\s*-/.test(change)) p.flipY = true
    const blend = s.css('mix-blend-mode') as (typeof blends)[number]
    if (blend && blend !== 'normal' && blends.includes(blend)) p.blend = blend
  }
  const familyFrom = (s: Styles) => {
    const list = cut(s.css('font-family') || '', ',').map((v) => v.replace(/^["']|["']$/g, ''))
    if (!list.length) return 'Inter'
    if (list.length === 1 && knownFamily(list[0])) return knownFamily(list[0])!
    const generic = /^(ui-|system-ui|-apple|sans-serif|serif|monospace|blinkmacsystemfont|cursive|fantasy|emoji|math)/i
    for (const name of list) {
      if (generic.test(name)) break
      const found = knownFamily(name)
      if (found) return found
    }
    const all = list.join(' ')
    if (list[0] && !generic.test(list[0])) fonts.add(list[0])
    return /mono/i.test(all) ? 'monospace' : /(^|[ -])serif/i.test(all.replace(/sans-serif/gi, '')) ? 'Georgia' : 'Inter'
  }
  function writeText(b: Box, s: Styles, own: Styles, content: string, around: Around) {
    const g = b.i.graphic!
    g.content = content.slice(0, 6000)
    g.size = clamp(round(s.size), 6, 240)
    link(b.i, 'size', s.raw.get('font-size'), s, g.size)
    const weight = s.css('font-weight') || '400'
    g.weight = clamp({ normal: 400, bold: 700, bolder: 700, lighter: 300 }[weight] ?? (parseFloat(weight) || 400), 100, 900)
    link(b.i, 'weight', s.raw.get('font-weight'), s, g.weight)
    // Rounded down, or a line would grow by a pixel.
    const tall = Math.max(s.lead.px ?? s.lead.ratio! * s.size, sameSource(own, s) ? 0 : (own.lead.px ?? own.lead.ratio! * own.size))
    g.leading = clamp(Math.floor((tall / s.size) * 10000 + 0.001) / 10000, 0.5, 8)
    link(b.i, 'leading', s.raw.get('line-height'), s, g.leading)
    if (!s.tight) g.tracking = clamp(round(s.track, 4), -100, 500)
    link(b.i, 'tracking', s.raw.get('letter-spacing'), s, g.tracking)
    const family = familyFrom(s)
    if (family !== 'Inter') g.family = family
    link(b.i, 'family', s.raw.get('font-family'), s, family)
    if (/italic|oblique/.test(s.css('font-style') || '')) g.italic = true
    if (s.line) g.decoration = s.line
    const align = own.css('text-align')
    const side = { center: 'center', '-webkit-center': 'center', right: 'right', end: 'right', justify: 'justify' }[align || '']
    if (side) g.textAlign = side as Graphic['textAlign']
    const cutout = [s, own].find(cutsGlyphs)
    const c = paintOf(s, 'color') ?? { color: '#000000', opacity: 1 }
    const filled = cutout && backgrounds(cutout)
    if (filled && (filled.fills.length || filled.base)) {
      // The last flat colour lies under the gradients.
      const last = filled.fills.at(-1)
      const base = filled.base ?? (last?.type === 'Solid' ? { color: last.color, opacity: last.opacity ?? 1 } : undefined)
      if (!filled.base && base) filled.fills.pop()
      if (filled.fills.length) g.fills = filled.fills
      if (base) {
        g.fill = base.color
        if (base.opacity < 1) g.fillOpacity = base.opacity
      } else Object.assign(g, { noFill: true, fill: filled.fills[0].color })
    } else if (c.opacity) {
      g.fill = c.color
      if (c.opacity < 1) g.fillOpacity = round(c.opacity, 3)
      else link(b.i, 'fill', s.raw.get('color'), s, g.fill)
    } else Object.assign(g, { noFill: true, fill: '#000000' })
    const see = around.see * (sameSource(own, s) ? 1 : clamp(seenAt(s), 0, 1))
    if (see < 1) g.opacity = round(see, 3)
    if (!/hidden|clip/.test(own.css('overflow-y') || '')) g.clip = false
  }
  const basics = (s: Styles, path: Path | undefined): Partial<Box> => {
    const position = s.css('position') || 'static'
    const at = (side: string) => {
      const v = s.css('margin-' + side)
      return v === 'auto' ? ('auto' as const) : round(length(v, s.size)?.px ?? 0)
    }
    const t = path?.node.tag || 'span'
    const display = s.css('display')
    const [a, b] = (s.css('aspect-ratio') || '').split('/').map((v) => parseFloat(v))
    return {
      free: /absolute|fixed/.test(position),
      z: Number(s.css('z-index')) || 0,
      inline: display
        ? display.startsWith('inline')
        : inlineTags.test(t) || blockish.test(t) || (!tw && replaced.test(t)),
      margin: { t: at('top'), r: at('right'), b: at('bottom'), l: at('left') },
      ...(a > 0 ? { ratio: a / (b || 1) } : {}),
    }
  }
  function textBox(s: Styles, runs: Run[], around: Around, path?: Path): Box | undefined {
    const said = wordsFrom(runs, s.css('white-space') || '')
    const content = said.map((r) => r.text).join('').slice(0, 6000)
    if (!content.trim()) return
    // The layer looks like its own words, or like most of them when all are in
    // elements of their own.
    const weight = new Map<Styles, number>()
    for (const r of said) {
      const letters = r.text.trim().length
      if (letters) weight.set(r.s, (weight.get(r.s) || 0) + letters + (sameSource(r.s, s) ? 1e6 : 0))
    }
    const main = [...weight].sort((a, b) => b[1] - a[1])[0][0]
    const b = box({ graphic: graphic('Text', nameOf(path?.node, content.slice(0, 40).trim())) }, s, basics(s, path))
    if (path) look(b, s, around)
    writeText(b, main, s, content, around)
    if (weight.size > 1) {
      const own = b.i.graphic!
      const seen = clamp(seenAt(main), 0, 1)
      let at = 0
      const spans = said.flatMap((r): Span[] => {
        const start = at
        at += r.text.length
        if (!weight.has(r.s) || sameSource(r.s, main)) return []
        const part = { graphic: graphic('Text', '') } as Placement
        writeText({ i: part } as Box, r.s, r.s, r.text, { ...around, see: 1 })
        const g = part.graphic!
        // A part has one colour, so a gradient starts and ends with its first.
        const fill = g.noFill && g.fills ? (g.fills[0].stops?.[0].color ?? g.fill) : g.fill
        const dim = g.noFill && !g.fills ? 0 : (g.fillOpacity ?? 1)
        const faint = sameSource(main, s) ? seenAt(r.s) : seenAt(r.s) / (seen || 1)
        const { size, weight: bold, leading, tracking, family, fill: colored } = part.tokens || {}
        const tokens = Object.fromEntries(
          Object.entries({ size, weight: bold, leading, tracking, family, fill: g.fills ? undefined : colored }).filter(([, v]) => v),
        ) as Record<string, string>
        return [{
          start,
          end: at,
          family: g.family ?? 'Inter',
          weight: g.weight,
          italic: !!g.italic,
          decoration: g.decoration ?? 'none',
          size: g.size,
          leading: g.leading,
          tracking: clamp(round(r.s.track, 4), -100, 500),
          fill,
          fillOpacity: round(dim * clamp(faint, 0, 1), 3),
          tokens,
        }]
      })
      const styled = tidySpans(own, spans)
      if (styled) own.spans = styled
    }
    const g = b.i.graphic!
    if (!path) {
      b.inline = true
      const [first, ...rest] = shadows(s.css('text-shadow'), s).map((w) => shadeOf(w, around.see))
      if (first) g.effects = { Shadow: first }
      if (rest.length) g.shadows = rest.slice(0, 7)
    }
    const display = s.css('display') || ''
    const words = (v?: string) => (/center/.test(v || '') ? 1 : /(end|right|bottom)$/.test(v || '') ? 2 : /start|left|top/.test(v || '') ? 0 : undefined)
    if (path && /flex|grid/.test(display)) {
      const down = /column/.test(s.css('flex-direction') || '')
      const [main, cross] = [words(s.css('justify-content')), words(s.css('align-items'))]
      const [x, y] = /grid/.test(display)
        ? [words(s.css('justify-items')) ?? main, cross ?? words(s.css('align-content'))]
        : down
          ? [cross, main]
          : [main, cross]
      if (x !== undefined && x) g.textAlign = (['left', 'center', 'right'] as const)[x]
      if (y) g.vertical = (['start', 'center', 'end'] as const)[y]
    } else if (path && blockish.test(path.node.tag) && path.node.tag !== 'textarea') g.vertical = 'center'
    else if (path && words(s.css('align-content'))) g.vertical = (['start', 'center', 'end'] as const)[words(s.css('align-content'))!]
    return b
  }
  function picture(path: Path, s: Styles, around: Around, url: string | undefined, title: string): Box {
    const a = path.node.attrs
    const b = box({ graphic: graphic('Rectangle', title) }, s, basics(s, path))
    look(b, s, around)
    const g = b.i.graphic!
    if (around.see < 1) g.opacity = round(around.see, 3)
    photo(b, url, title, /contain|scale-down/.test(s.css('object-fit') || '') ? 'fit' : 'fill')
    const w = parseFloat(a.width) || 0,
      h = parseFloat(a.height) || 0
    Object.assign(b.i, { w: w || (h ? h * 1.5 : 300), h: h || (w ? w / 1.5 : 200) })
    if (!b.ratio && (!s.css('height') || s.css('height') === 'auto')) b.ratio = w && h ? w / h : 1.5
    b.guessed = !(w && h)
    b.loose = false
    return b
  }
  function photo(b: Box, url: string | undefined, title: string, fit: Photo['fit']) {
    const g = b.i.graphic!
    const file = /\/api\/file\/([\da-f-]{36})(?:[?#]|$)/i.exec(url || '')?.[1]
    const kept = file && known.assets?.find((v) => !v.deleted && v.versions.some((r) => r.file === file || r.id === file))
    if (kept) {
      const last = kept.versions.at(-1)!
      const version = kept.versions.find((r) => r.file === file || r.id === file)!
      b.i.asset = kept.id
      if (version !== last) b.i.pin = version.id
      const { rotation, opacity } = g
      if (rotation) b.i.presentation!.angle = rotation
      if (opacity < 1) b.i.presentation!.alpha = opacity
      delete b.i.graphic
      return
    }
    if (url && /^(https?:|data:image\/|blob:|\/\/)/i.test(url)) photos.push({ layer: b.i.id, url, title, fit })
    else missing++
    if (g.noFill && !g.fills) {
      delete g.noFill
      g.fill = '#d8d8de'
    }
  }
  // Turns an svg element into a drawing of its own.
  function drawing(path: Path, s: Styles, around: Around): Box | undefined {
    const m = path.node
    const b = box({}, s, basics(s, path))
    const found = drawingOf(path, s, paintOf(s, 'color') ?? { color: '#000000', opacity: 1 })
    const title = nameOf(m, /^(svg|frame)$/i.test(m.name || 'svg') ? around.box?.i.graphic?.name || 'Icon' : m.name!)
    const area = (found.view || '').split(/[\s,]+/).map(Number)
    b.i.w = area[2] || 24
    b.i.h = area[3] || 24
    if (area[2] && area[3]) b.ratio = area[2] / area[3]
    const id = stableId(found.svg)
    const p = b.i.presentation!
    if (!arts.has(id))
      arts.set(id, { id, title: capital(title), icon: !!found.tint || Math.max(length(s.css('width'))?.px ?? b.i.w, 1) <= 96, svg: found.svg })
    b.i.asset = id
    if (found.tint) {
      p.tint = found.tint.color
      if (found.tint.opacity === 1) link(b.i, 'tint', s.raw.get('color'), s, p.tint)
    }
    const see = round(around.see * (found.tint?.opacity ?? 1), 3)
    if (see < 1) {
      p.alpha = see
      if (see === round(seenAt(s), 3)) link(b.i, 'alpha', s.raw.get('opacity'), s, p.alpha)
    }
    turned(b, s)
    b.loose = false
    return b
  }
  const drawn = /^(fill|stroke|stop-color|stop-opacity|opacity|fill-opacity|stroke-[a-z]+|fill-rule|clip-rule|transform|mask|clip-path)$/
  function drawingOf(path: Path, s: Styles, now: Ink) {
    const paints = new Set<string>()
    let size = 0
    const quote = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    type Pen = { fill: string; stroke: string }
    function write(at: Path, up: Styles, pen: Pen, masked: boolean): string {
      const m = at.node
      const t = at === path ? s : styleOf(at, up)
      const attrs = new Map<string, string>()
      for (const [k, v] of Object.entries(m.attrs)) {
        const key = attributeName(k)
        if (/^(class|style|id|xmlns.*|data-.*|aria-.*|role|focusable|name|version|color|key)$/.test(key) && key !== 'id') continue
        if (at === path && /^(width|height|x|y|opacity|transform)$/.test(key)) continue
        attrs.set(key, v)
      }
      const rule = new Map(rules.of(at))
      for (const [k, v] of pairs(m.attrs.style || '')) rule.set(k, v)
      for (const k of rule.keys())
        if (drawn.test(k) && !(at === path && /^(opacity|transform|mask|clip-path)$/.test(k))) {
          const v = t.css(k)
          if (v) attrs.set(k, /^(fill|stroke|stop-color)$/.test(k) && ink(v) ? ink(v)!.color : v.replace(/^([\d.]+)px$/, '$1'))
        }
      if (at === path && !attrs.has('viewBox')) {
        const [w, h] = [parseFloat(m.attrs.width), parseFloat(m.attrs.height)]
        attrs.set('viewBox', '0 0 ' + (w || 24) + ' ' + (h || w || 24))
      }
      const mine = { fill: attrs.get('fill') ?? pen.fill, stroke: attrs.get('stroke') ?? pen.stroke }
      const hidden = masked || /^(mask|clipPath)$/.test(m.tag)
      if (!hidden && /^(path|circle|ellipse|rect|line|polyline|polygon|text|use)$/.test(m.tag))
        for (const v of [mine.fill, mine.stroke]) if (v !== 'none') paints.add(v.toLowerCase())
      if (!hidden && m.tag === 'stop') paints.add((attrs.get('stop-color') || 'black').toLowerCase())
      const inside = m.children
        .map((c) => (typeof c === 'string' ? (/^(text|tspan)$/.test(m.tag) ? quote(c) : '') : write(pathOf(c, at), t, mine, hidden)))
        .join('')
      const own = '<' + m.tag + (at === path ? ' xmlns="http://www.w3.org/2000/svg"' : '') + [...attrs].map(([k, v]) => ' ' + k + '="' + quote(v) + '"').join('')
      const out = inside ? own + '>' + inside + '</' + m.tag + '>' : own + '/>'
      if ((size += own.length) > 480000) throw new Unreadable('A drawing in this code is too large')
      return out
    }
    let svg = write(path, s, { fill: '#000000', stroke: 'none' }, false)
    // Ids get a new prefix with every export.
    while (/(["#])i[\da-f]+-/.test(svg)) svg = svg.replace(/(["#])i[\da-f]+-/g, '$1')
    const tint = paints.size === 1 && paints.has('currentcolor') ? now : undefined
    svg = svg.replace(/"currentcolor"/gi, '"' + (tint ? '#000000' : now.color) + '"')
    return { svg, tint, view: /viewBox="([^"]*)"/.exec(svg)?.[1] }
  }

  const holds = (s: Styles) => (s.css('position') || 'static') !== 'static'
  // One element, or undefined when nothing of it shows.
  function make(m: Markup, up: Path | undefined, around: Around): Box | undefined {
    if (wordless.test(m.tag)) return
    const path = pathOf(m, up)
    const s = styleOf(path, around.s)
    if (s.css('display') === 'none' || s.css('visibility') === 'hidden' || (m.attrs.hidden !== undefined && !s.css('display'))) return
    const small = (p: string) => (length(s.css(p))?.px ?? 9) <= 1
    if (/absolute|fixed/.test(s.css('position') || '') && small('width') && small('height') && /hidden/.test(s.css('overflow-x') || '')) return
    const faint = seenAt(s)
    const see = around.see * (Number.isFinite(faint) ? clamp(faint, 0, 1) : 1)
    const here = { ...around, see }
    if (m.tag === 'br' || m.tag === 'wbr') return
    if (m.tag === 'svg') return drawing(path, s, here)
    const from = m.tag === 'picture' ? m.children.find((c): c is Markup => typeof c !== 'string' && c.tag === 'img') : undefined
    if (from) return make(from, path, { ...around, s })
    if (m.tag === 'img' || (m.tag === 'x-missing' && m.attrs.src !== undefined))
      return picture(path, s, here, m.attrs.src, nameOf(m, 'Image'))
    if (replaced.test(m.tag)) return picture(path, s, here, m.attrs.poster, nameOf(m, tagNames[m.tag] || 'Media'))
    if (m.tag === 'x-missing' && !m.children.length) {
      // An icon or widget from another file. Its place stays visible.
      const b = picture(path, s, here, undefined, nameOf(m, 'Component'))
      Object.assign(b.i, { w: 24, h: 24 })
      b.ratio = 1
      return b
    }
    if (/^(input|textarea|select)$/.test(m.tag)) return control(path, s, here)

    const runs = runsOf(path, s)
    const b = box({ graphic: graphic('Frame', nameOf(m, '')) }, s, basics(s, path))
    const { edge, url } = look(b, s, here)
    const g = b.i.graphic!
    const written = runs && textFrom(runs, s.css('white-space') || '').trim()
    const marker = m.tag === 'li' && written ? bullet(path, s) : ''
    const drops = g.fills?.length || g.backdropBlur !== undefined || (g.fillOpacity ?? 1) < 1 || url || edge.length
    if (written && !drops) {
      made--
      return textBox(s, marker ? [{ text: marker, s }, ...runs] : runs, here, path)
    }
    const width = inner(b, s, around.width)
    const next: Around = {
      path, s, box: b, see, width,
      holder: holds(s) || !around.holder ? b : around.holder,
      back: g.noFill ? around.back : over({ color: g.fill, opacity: g.fillOpacity ?? 1 }, around.back),
    }
    if (written) b.kids = arrange(b, s, [textBox(bare(s), [{ text: marker, s: bare(s) }, ...runs], next)!].map((k) => ({ ...k, inline: false })), next)
    else b.kids = arrange(b, s, contents(path, s, next), next)
    if (url) {
      const photoBox = box({ graphic: graphic('Rectangle', 'Image', { noFill: true, radius: g.radius }), presentation: { absolute: true, horizontal: 'both', vertical: 'both' } }, edges(s), { free: true })
      photo(photoBox, url, g.name + ' image', /contain/.test(s.css('background-size') || '') ? 'fit' : 'fill')
      b.kids.unshift(photoBox)
    }
    for (const e of edge) b.kids.push(lineBox(e.side, e.w, over(e.c!, next.back), s))
    if (next.holder === b) b.kids.push(...b.late.splice(0))
    if (!b.kids.length && !g.clip && !/flex|grid/.test(s.css('display') || '') && !(holds(s) && !b.free && around.box)) {
      if (g.type !== 'Shader') g.type = 'Rectangle'
      if (['top-left', 'bottom-right'].every((c) => (length(s.css('border-' + c + '-radius'))?.pct ?? 0) >= 50)) Object.assign(g, { type: 'Ellipse', radius: 0 })
      if (g.name === 'Frame') g.name = g.type
      if (see < 1) {
        g.opacity = round(see, 3)
        if (g.fillOpacity !== undefined) g.fillOpacity = round(g.fillOpacity / see, 3)
        if (g.fillOpacity === 1) delete g.fillOpacity
        g.fills = g.fills?.map((f) => ({ ...f, opacity: round((f.opacity ?? 1) / see, 3) }))
        if (!g.fills) delete g.fills
        if (see === round(faint, 3)) link(b.i, 'opacity', s.raw.get('opacity'), s, g.opacity)
        if (!g.noFill && g.fillOpacity === undefined) link(b.i, 'fill', s.raw.get('background-color'), s, g.fill)
      }
      // A box that shows nothing and holds nothing only matters for its size.
      const shows = !g.noFill || g.fills || g.effects || g.type === 'Shader'
      const sizes = ['width', 'height', 'min-height', 'flex-grow'].some((p) => /[1-9]/.test(s.css(p) || '')) || b.ratio
      if (!shows && !sizes && !insets(b.i.presentation).t && !insets(b.i.presentation).l) {
        made--
        return
      }
    }
    // A box around one drawing is only there for its size.
    const only = b.kids[0]
    if (b.kids.length === 1 && !only.i.graphic && only.i.presentation && !only.free && bareLook(b) && !Object.values(insets(b.i.presentation)).some(Boolean) && fillsBox(only.s) && !b.i.tokens) {
      only.s = { ...only.s, css: (p) => (/^(width|height|min-|max-|align-self|flex|left|top|right|bottom|translate|transform|position)/.test(p) ? s.css(p) : only.s.css(p)) }
      Object.assign(only, { free: b.free, z: b.z, inline: b.inline, margin: b.margin })
      made--
      return only
    }
    return b
  }
  const fillsBox = (s: Styles) => s.css('width') === '100%' && s.css('height') === '100%'
  const bareLook = (b: Box) => {
    const g = b.i.graphic
    return !!g?.noFill && !g.fills && !g.effects && !g.clip && !g.mask && g.backdropBlur === undefined && !g.rotation
  }
  const edges = (s: Styles): Styles => ({
    ...bare(s),
    css: (p) => (/^(top|right|bottom|left)$/.test(p) ? '0px' : p === 'position' ? 'absolute' : undefined),
  })
  function lineBox(side: string, w: number, color: string, s: Styles) {
    const across = side === 'top' || side === 'bottom'
    const far = side === 'bottom' || side === 'right'
    const b = box(
      {
        graphic: graphic('Rectangle', 'Border', { fill: color }),
        presentation: { absolute: true, [across ? 'horizontal' : 'vertical']: 'both', ...(far ? { [across ? 'anchorY' : 'anchorX']: 1 } : {}) },
      },
      { ...edges(s), css: (p) => (p === (across ? 'height' : 'width') ? w + 'px' : p === { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[side] ? undefined : /^(top|right|bottom|left)$/.test(p) ? '0px' : undefined) },
      { free: true },
    )
    b.i[across ? 'h' : 'w'] = w
    Object.assign(b.i.presentation!, { width: { mode: 'Fixed' }, height: { mode: 'Fixed' } })
    return b
  }
  function bullet(path: Path, s: Styles) {
    const kind = s.css('list-style-type')
    if (!kind || kind === 'none') return ''
    if (kind !== 'decimal') return '• '
    return path.up!.node.children.filter((c) => typeof c !== 'string' && c.tag === 'li').indexOf(path.node) + 1 + '. '
  }
  function control(path: Path, s: Styles, around: Around): Box {
    const a = path.node.attrs
    const type = a.type || 'text'
    if (type === 'hidden') return undefined as unknown as Box
    const chosen = path.node.children.find((c): c is Markup => typeof c !== 'string')
    const words =
      path.node.tag === 'select'
        ? chosen && wordsOf(chosen)
        : a.value || a.defaultValue || wordsOf(path.node) || a.placeholder
    if (path.node.tag === 'input' && /^(checkbox|radio|range|color|file)$/.test(type)) {
      const b = box({ graphic: graphic('Rectangle', capital(type), { fill: '#ffffff', radius: type === 'radio' ? 999 : 3, effects: { Border: { color: '#767676', amount: 1 } } }), w: type === 'range' ? 129 : 13, h: 13 }, s, basics(s, path))
      if (backgrounds(s).base || borderAt(s, 'top')) look(b, s, around)
      b.loose = false
      return b
    }
    const faint = !a.value && !a.defaultValue && a.placeholder && path.node.tag !== 'select'
    const inside = faint
      ? styled(new Map([...bare(s).raw, ['color', '#757575']]), s.vars, s)
      : bare(s)
    const b = box({ graphic: graphic('Frame', nameOf(path.node, a.placeholder || '')), presentation: { flow: 'Flex', align: path.node.tag === 'textarea' ? 0 : 3 } }, s, basics(s, path))
    look(b, s, around)
    const text = words ? textBox(inside, [{ text: words, s: inside }], around) : undefined
    if (text) {
      text.i.presentation = { ...text.i.presentation, width: { mode: 'Fill' }, height: { mode: 'Hug' } }
      b.kids = [text]
    }
    // Without a size a field is about twenty letters wide.
    Object.assign(b.i, { w: 180, h: round(s.size * 1.5 * (Number(a.rows) || (path.node.tag === 'textarea' ? 2 : 1))) + insets(b.i.presentation).t * 2 })
    b.loose = false
    return b
  }
  // The room for children, as far as the code already tells.
  function inner(b: Box, s: Styles, width: number) {
    const l = length(s.css('width'), s.size)
    const max = length(s.css('max-width'), s.size)
    const { l: a, r } = insets(b.i.presentation)
    let w = l ? l.px + (l.pct / 100) * width : width
    if (max) w = Math.min(w, max.px + (max.pct / 100) * width)
    return Math.max(1, w - a - r)
  }
  type Kid = Box & { gapBefore?: boolean }
  // Children as boxes. Words next to each other become one text.
  function contents(path: Path, s: Styles, around: Around): Kid[] {
    const display = s.css('display') || ''
    const separate = /flex|grid/.test(display) || path.node.tag === 'tr'
    const out: Kid[] = []
    let line: { boxes: Kid[]; runs: Run[] | undefined; spaced: boolean; space?: boolean } | undefined
    const close = () => {
      if (!line) return
      const { boxes, runs, spaced } = line
      line = undefined
      if (runs) {
        const t = textBox(bare(s), runs, around)
        if (t) out.push({ ...t, inline: false })
        return
      }
      if (boxes.length < 2) return void out.push(...boxes)
      const side = { center: 1, right: 2, end: 2 }[s.css('text-align') || ''] ?? 0
      const row = frame('Row', s, { flow: 'Flex', wrap: true, gap: spaced ? 4 : 0, rowGap: 0, align: 3 + side }, [])
      row.kids = finish(row, boxes, { column: false, wrap: true, gap: spaced ? 4 : 0, rowGap: 0, main: side, cross: 1, block: false }, around)
      out.push(row)
    }
    const walk = (node: Markup, at: Path, t: Styles) => {
      for (const c of node.children) {
        const words = typeof c === 'string'
        if (words && !c.trim() && (separate || !line)) continue
        if (words && separate) {
          const b = textBox(bare(t), [{ text: c, s: t }], around)
          if (b) out.push({ ...b, inline: false })
          continue
        }
        let own: Path | undefined, cs: Styles | undefined
        if (!words) {
          if (c.tag === 'br') {
            if (line?.runs) line.runs.push({ text: '\u2028', s: t })
            else close()
            continue
          }
          own = pathOf(c, at)
          cs = styleOf(own, t)
          if (cs.css('display') === 'contents') {
            walk(c, own, cs)
            continue
          }
        }
        const kind = cs && basics(cs, own)
        if (!words && (separate || !kind!.inline || kind!.free)) {
          const b = make(c, at, { ...around, s: t })
          if (b && !b.free) close()
          if (b) out.push(b)
          continue
        }
        // Part of a line of text.
        line ??= { boxes: [], runs: [], spaced: false }
        const runs = words ? [{ text: c, s: t }] : plain(cs!) ? runsOf(own!, cs!, false) : undefined
        if (runs && line.runs) {
          line.runs.push(...runs)
          continue
        }
        if (line.runs) {
          const before = line.runs
          line.runs = undefined
          line.space = /\s$/.test(before.at(-1)?.text || '')
          const b = textBox(bare(t), before, around)
          if (b) line.boxes.push(b)
        }
        // Only space between two children counts.
        if (words && /^\s/.test(c)) line.space = true
        const b = words ? textBox(bare(t), runs!, around) : make(c, at, { ...around, s: t })
        if (b) {
          if (line.boxes.length && line.space) line.spaced = true
          line.space = words && /\s$/.test(c)
          line.boxes.push(b)
        }
      }
    }
    walk(path.node, path, s)
    close()
    return out
  }
  type Plan = { column: boolean; wrap?: boolean; gap: number; rowGap: number; main: number; cross: number | 'stretch'; distribute?: boolean; block: boolean }
  const spot = (v?: string) => (/center/.test(v || '') ? 1 : /(end|right|bottom|baseline)$/.test(v || '') ? 2 : 0)
  const rowsOf = (list: Box[]) => list.filter((k) => !k.free)
  function arrange(b: Box, s: Styles, kids: Kid[], around: Around): Box[] {
    const p = b.i.presentation!
    const display = s.css('display') || ''
    const table = around.path?.node.tag === 'tr'
    const flex = /flex/.test(display) || table,
      grid = /grid/.test(display)
    const flowing = rowsOf(kids)
    const space = (v?: string) => clamp(round(length(v, s.size)?.px ?? 0), 0, 3000)
    // Pages made of blocks only know the gap that space-y stands for.
    const gaps = flex || grid || s.vars('--x-space')
    const gap = gaps ? space(s.css('column-gap')) : 0,
      rowGap = gaps ? space(s.css('row-gap')) : 0
    for (const axis of ['x', 'y'] as const) {
      const w = length(s.vars('--x-divide-' + axis))?.px
      if (!w) continue
      const c = paintOf(s, 'accent-color') ?? paintOf(s, 'color')!
      flowing.slice(1).forEach((k) => {
        const side = axis === 'y' ? 'top' : 'left'
        if (k.i.graphic?.type === 'Frame') k.kids.push(lineBox(side, w, over(c, around.back), s))
      })
    }
    if (!flowing.length) {
      if (flex || grid) p.flow = 'Flex'
      if (/column/.test(s.css('flex-direction') || '')) p.column = true
      if (flex) alignment(p, { column: !!p.column, gap, rowGap, main: spot(s.css('justify-content')), cross: spot(s.css('align-items')), block: false })
      return hold(b, kids, around, flex || grid)
    }
    if (grid) {
      const made = cells(b, s, kids, gap, rowGap, around)
      if (made) return hold(b, made, around, true)
    }
    const direction = s.css('flex-direction') || 'row'
    const column = !flex || /column/.test(direction)
    if (/reverse/.test(direction)) kids.reverse()
    const items = s.css('align-items')
    const main = s.css('justify-content')
    const plan: Plan = {
      column,
      gap,
      rowGap,
      wrap: flex && /^wrap/.test(s.css('flex-wrap') || ''),
      main: flex ? (/reverse/.test(direction) && !main ? 2 : spot(main)) : 0,
      cross: table ? 1 : !items || /stretch|normal/.test(items) ? 'stretch' : spot(items),
      distribute: /space-(between|around|evenly)/.test(main || ''),
      block: !flex,
    }
    if (table) {
      let up = around.path
      while (up && up.node.tag !== 'table') up = up.up
      b.table = up?.node
    }
    if (table) for (const k of flowing) k.s = { ...k.s, css: ((css) => (q: string) => (q === 'flex-grow' && !css('width') ? '1' : css(q)))(k.s.css) }
    if (!column && /baseline/.test(items || '')) level(flowing)
    const out = finish(b, kids, plan, around)
    const count = rowsOf(out).length
    if (count > 1 && !b.overlap) {
      const key = column ? 'rowGap' : 'gap'
      if (p[key] === rowGap || p[key] === gap) link(b.i, key, s.raw.get(column ? 'row-gap' : 'column-gap'), s, p[key])
      if (plan.wrap) link(b.i, column ? 'gap' : 'rowGap', s.raw.get(column ? 'column-gap' : 'row-gap'), s, column ? gap : rowGap)
    }
    return hold(b, out, around, true)
  }
  function alignment(p: NonNullable<Placement['presentation']>, plan: Plan) {
    const cross = plan.cross === 'stretch' ? 0 : plan.cross
    const align = plan.column ? cross + 3 * plan.main : plan.main + 3 * cross
    if (align) p.align = align
    if (plan.distribute) p.distribute = true
    if (plan.wrap) p.wrap = true
  }
  // Free children belong to the closest box that holds them.
  function hold(b: Box, kids: Box[], around: Around, arranged: boolean) {
    const mine = kids.filter((k) => !k.free || around.holder === b)
    if (around.holder !== b) around.holder!.late.push(...kids.filter((k) => k.free))
    for (const k of mine) if (k.free) free(k, arranged)
    const under = mine.filter((k) => k.free && k.z < 0),
      above = mine.filter((k) => k.free && k.z > 0).sort((x, y) => x.z - y.z)
    return [...under, ...mine.filter((k) => !under.includes(k) && !above.includes(k)), ...above]
  }
  function free(k: Box, arranged: boolean) {
    const p = k.i.presentation!
    if (arranged) p.absolute = true
    for (const d of ['w', 'h'] as const) {
      const key = d === 'w' ? 'width' : 'height'
      p[key] ??= sized(k, d) ?? { mode: k.i.graphic?.type === 'Text' || k.i.graphic?.type === 'Frame' ? 'Hug' : 'Fixed' }
      limits(k, d)
    }
  }
  // What the code says about one size.
  function sized(k: Box, d: Dim): Sizing | undefined {
    const s = k.s
    const prop = d === 'w' ? 'width' : 'height'
    const v = s.css(prop)
    if (!v || v === 'auto') return
    if (/fit-content|max-content|min-content/.test(v)) {
      k.loose = false
      return { mode: 'Hug' }
    }
    if (/^(stretch|-webkit-fill-available|-moz-available)$/.test(v)) return { mode: 'Fill' }
    const l = length(v, s.size)
    if (!l) return
    if (l.pct && !l.px) return l.pct === 100 ? { mode: 'Fill' } : { mode: 'Relative', percent: clamp(round(l.pct, 3), 0, 1000) }
    if (l.pct) return { mode: 'Calculate', percent: clamp(round(l.pct, 3), 0, 1000), offset: round(l.px) }
    const { t, r, b, l: left } = insets(k.i.presentation)
    const more = !tw && !/border-box/.test(s.css('box-sizing') || '') && k.i.graphic ? (d === 'w' ? left + r : t + b) : 0
    k.i[d] = clamp(round(l.px + more), minSize, maxSize)
    link(k.i, d, s.raw.get(prop), s, k.i[d])
    return { mode: 'Fixed' }
  }
  function limits(k: Box, d: Dim) {
    const p = k.i.presentation!
    const key = d === 'w' ? 'width' : 'height'
    for (const end of ['min', 'max'] as const) {
      const l = length(k.s.css(end + '-' + key), k.s.size)
      if (!l || l.pct || l.px < 1 || l.px > maxSize) continue
      p[key] = { ...p[key], [end]: round(l.px) }
    }
  }
  const padSide: Record<Side, 'pt' | 'pr' | 'pb' | 'pl'> = { t: 'pt', r: 'pr', b: 'pb', l: 'pl' }
  function addPad(b: Box, side: Side, n: number) {
    const p = b.i.presentation!
    const now = insets(p)
    now[side] = clamp(round(now[side] + n), 0, 3000)
    for (const key of ['px', 'py', 'pt', 'pr', 'pb', 'pl'] as const) delete p[key]
    if (now.l === now.r) now.l && (p.px = now.l)
    else Object.assign(p, { pl: now.l, pr: now.r })
    if (now.t === now.b) now.t && (p.py = now.t)
    else Object.assign(p, { pt: now.t, pb: now.b })
    if (b.i.tokens) {
      const { px: _x, py: _y, ...rest } = b.i.tokens
      b.i.tokens = rest
      if (!Object.keys(rest).length) delete b.i.tokens
    }
  }
  // Space on one side of a child: inside it when that cannot be seen.
  function inset(k: Box, side: Side, n: number): Box {
    if (n < 0.01) return k
    const p = k.i.presentation!
    const size = side === 't' || side === 'b' ? p.height : p.width
    const g = k.i.graphic
    const open = g?.type === 'Text' ? !g.background && !g.effects && !g.rotation : g?.type === 'Frame' && bareLook(k) && p.flow === 'Flex' && !k.kids.some((v) => v.free)
    if (open && !k.overlap && (size?.mode === 'Hug' || size?.mode === 'Fill') && !size.min && !size.max) {
      addPad(k, side, n)
      return k
    }
    const w = wrap(k, { flow: 'Flex', column: true })
    addPad(w, side, n)
    return w
  }
  function wrap(k: Box, presentation: Placement['presentation']) {
    const p = k.i.presentation!
    const w = frame((k.i.graphic?.name || 'Item').slice(0, 90) + ' area', k.s, presentation, [k])
    w.margin = { t: 0, r: 0, b: 0, l: 0 }
    for (const key of ['width', 'height'] as const) {
      const now = p[key]
      const shares = now?.mode === 'Relative' || now?.mode === 'Calculate'
      w.i.presentation![key] = shares ? now : { mode: now?.mode === 'Fill' ? 'Fill' : 'Hug' }
      if (shares) p[key] = { mode: 'Fill' }
    }
    return w
  }
  // Gives children their size, place and distance inside a row or column.
  function finish(b: Box, all: Kid[], plan: Plan, around: Around): Box[] {
    const p = b.i.presentation!
    const { column } = plan
    const [before, after, lead, trail]: Side[] = column ? ['t', 'b', 'l', 'r'] : ['l', 'r', 't', 'b']
    const main: Dim = column ? 'h' : 'w',
      cross: Dim = column ? 'w' : 'h'
    const keyOf = (d: Dim) => (d === 'w' ? 'width' : 'height')
    const kids = rowsOf(all)
    p.flow = 'Flex'
    if (column) p.column = true
    const over = length(b.s.vars('--x-over'))?.px
    if (over) kids.slice(1).forEach((k) => (k.margin[before] = Number(k.margin[before]) - over || -over))
    const wish = new Map<Box, number>()
    for (const k of kids) {
      const q = k.i.presentation!
      const text = k.i.graphic?.type === 'Text'
      const self = k.s.css('align-self')
      const say = self && self !== 'auto' ? (/stretch|normal/.test(self) ? 'stretch' : spot(self)) : plan.cross
      const autoLead = k.margin[lead] === 'auto',
        autoTrail = k.margin[trail] === 'auto'
      const inlineSide = plan.block && k.inline ? ({ center: 1, right: 2, end: 2 }[b.s.css('text-align') || ''] ?? 0) : 0
      wish.set(k, autoLead && autoTrail ? 1 : autoLead ? 2 : say === 'stretch' ? inlineSide : say)
      // Across the row or column.
      if (!q[keyOf(cross)]?.mode) {
        const v = sized(k, cross)
        const wide = say === 'stretch' && !(plan.block && k.inline) && !(autoLead || autoTrail) && !k.ratio
        const auto = plan.block && !k.inline && !k.ratio ? true : wide
        const bigText = text && cross === 'h' && !k.i.graphic!.background
        const picture = !k.i.graphic || (k.i.graphic.type !== 'Frame' && !text)
        q[keyOf(cross)] =
          v ?? (auto && !bigText ? { mode: 'Fill' } : { mode: picture ? 'Fixed' : 'Hug' })
        if (cross === 'h' && v?.mode === 'Fill' && !fixedHeight(b) && k.i.graphic?.type === 'Frame' && k.kids.length && plan.block) q.height = { mode: 'Hug' }
      }
      // Along it.
      if (!q[keyOf(main)]?.mode) {
        const grow = Number(k.s.css('flex-grow')) || 0
        const basis = k.s.css('flex-basis')
        const v = sized(k, main)
        const start = !plan.block && basis && basis !== 'auto' ? length(basis, k.s.size) : undefined
        const own = k.i.graphic && /Frame|Text/.test(k.i.graphic.type)
        q[keyOf(main)] =
          !plan.block && grow
            ? { mode: 'Fill' }
            : start?.pct
              ? { mode: 'Relative', percent: round(start.pct, 3) }
              : start?.px
                ? ((k.i[main] = clamp(round(start.px), minSize, maxSize)), { mode: 'Fixed' })
                : v?.mode === 'Fill' && main === 'h' && !fixedHeight(b)
                  ? { mode: own ? 'Hug' : 'Fixed' }
                  : (v ?? { mode: own && k.loose ? 'Hug' : own && k.i.graphic!.type === 'Text' ? 'Hug' : own && k.kids.length === 0 ? 'Fixed' : own && k.i[main] === minSize ? 'Hug' : 'Fixed' })
      }
      limits(k, 'w')
      limits(k, 'h')
      if (k.i.graphic?.type === 'Frame' && !k.kids.length && q.height?.mode === 'Hug') {
        // Nothing inside gives it a height, only its padding.
        const { t, b: under } = insets(q)
        k.i.h = Math.max(k.i.h, t + under, q.height.min ?? 0)
      }
    }
    // Free space in front of one child pushes it to the far end.
    const pushed = kids.findIndex((k, n) => k.margin[before] === 'auto' || (n < kids.length - 1 && k.margin[after] === 'auto') || (kids.length === 1 && k.margin[after] === 'auto'))
    let list: Box[] = kids
    if (!plan.block && pushed >= 0 && !kids.some((k) => k.i.presentation![keyOf(main)]?.mode === 'Fill')) {
      const k = kids[pushed]
      const front = k.margin[before] === 'auto'
      if (kids.length === 1) plan.main = front ? (k.margin[after] === 'auto' ? 1 : 2) : 0
      else {
        const at = pushed + (front ? 0 : 1)
        if (kids.length === 2 && at === 1) plan.distribute = true
        else if (!at) plan.main = 2
        else {
          const gapBox = frame('Spacer', b.s, { [keyOf(main)]: { mode: 'Fill' }, [keyOf(cross)]: { mode: 'Fixed' } }, [])
          list = [...kids.slice(0, at), gapBox, ...kids.slice(at)]
        }
      }
    }
    const n = (v: number | 'auto') => (v === 'auto' ? 0 : v)
    // One alignment for all. Children that differ get a row of their own.
    const matters = kids.filter((k) => {
      const v = k.i.presentation![keyOf(cross)]
      return v?.mode !== 'Fill' || v.max
    })
    const wishes = new Set(matters.map((k) => wish.get(k)!))
    const side = wishes.size === 1 ? [...wishes][0] : plan.cross === 'stretch' ? 0 : plan.cross
    const swap = (from: Box, to: Box) => {
      if (from !== to) list = list.map((v) => (v === from ? to : v))
      return to
    }
    const step = column ? plan.rowGap : plan.gap
    const same = !plan.block && kids.every((k) => k.margin[before] === k.margin[after] && n(k.margin[before]) >= 0)
    const gaps = kids.slice(1).map((k, m) => {
      const a = n(kids[m].margin[after]),
        z = n(k.margin[before])
      return round((plan.block ? (a >= 0 && z >= 0 ? Math.max(a, z) : a + z) : a + z) + step)
    })
    let common = step
    if (same) {
      for (const k of kids) if (n(k.margin[before])) k.i.presentation![column ? 'my' : 'mx'] = clamp(n(k.margin[before]), 0, 3000)
    } else if (gaps.some((g) => g < 0) && !plan.wrap) {
      common = 0
      b.overlap = gaps
    } else {
      common = gaps.length ? Math.max(0, Math.min(...gaps)) : 0
      if (n(kids[0].margin[before]) > 0) addPad(b, before, n(kids[0].margin[before]))
      if (n(kids.at(-1)!.margin[after]) > 0) addPad(b, after, n(kids.at(-1)!.margin[after]))
    }
    kids.forEach((k, m) => {
      let now: Box = k
      const [a, z] = [n(k.margin[lead]), n(k.margin[trail])]
      if (a > 0 && a === z) now.i.presentation![column ? 'mx' : 'my'] = a
      else {
        if (a > 0) now = swap(now, inset(now, lead, a))
        if (z > 0) now = swap(now, inset(now, trail, z))
      }
      if (!same && !b.overlap && m) now = swap(now, inset(now, before, gaps[m - 1] - common))
      if (matters.includes(k) && wish.get(k) !== side) {
        const w = wrap(now, { flow: 'Flex', ...(column ? { column: true } : {}) })
        w.i.presentation![keyOf(cross)] = { mode: 'Fill' }
        const at = wish.get(k)!
        w.i.presentation!.align = column ? at : 3 * at
        swap(now, w)
      }
    })
    alignment(p, { ...plan, cross: side })
    if (list.length > 1) {
      if (plan.wrap) Object.assign(p, { gap: plan.gap, rowGap: plan.rowGap, [column ? 'rowGap' : 'gap']: common })
      else p[column ? 'rowGap' : 'gap'] = common
    }
    // Free children keep their turn in the order of the code.
    const out: Box[] = []
    let at = 0
    const starts = kids.map((k) => list.findIndex((v) => v === k || within(v, k)))
    for (const k of all) {
      if (k.free) out.push(k)
      else {
        const to = starts[kids.indexOf(k)]
        while (at <= to) out.push(list[at++])
      }
    }
    while (at < list.length) out.push(list[at++])
    return out
  }
  const within = (outer: Box, k: Box): boolean => outer.kids.some((v) => v === k || within(v, k))
  const fixedHeight = (b: Box) => {
    const l = length(b.s.css('height'), b.s.size)
    return !!(l?.px || l?.pct) || !!length(b.s.css('min-height'))?.px || b.free || /stretch|[1-9]/.test((b.s.css('align-self') || '') + (b.s.css('flex-grow') || ''))
  }
  // Tracks of a grid as pixels and shares of what is left.
  type Track = { px: number; fr: number; auto?: boolean }
  function tracksOf(text: string, room: number, gap: number): Track[] {
    const out: Track[] = []
    const one = (v: string): Track => {
      const m = /^minmax\((.*)\)$/s.exec(v)
      if (m) {
        const [low, high] = cut(m[1], ',')
        return /fr$/.test(high || '') ? one(high) : /auto|content/.test(high || '') ? { px: 0, fr: 0, auto: true } : one(high || low)
      }
      const fr = /^([\d.]+)fr$/.exec(v)
      if (fr) return { px: 0, fr: Number(fr[1]) }
      const l = length(v)
      return l ? { px: l.px + (l.pct / 100) * room, fr: 0 } : { px: 0, fr: 0, auto: true }
    }
    for (const v of pieces(text.replace(/\[[^\]]*\]/g, ' '))) {
      const m = /^repeat\((.*)\)$/s.exec(v)
      if (!m) {
        out.push(one(v))
        continue
      }
      const [count, ...rest] = cut(m[1], ',')
      const list = pieces(rest.join(',')).map(one)
      const low = length(/minmax\(\s*([^,]+),/.exec(m[1])?.[1])?.px || list[0]?.px || room
      const times = /auto/.test(count) ? Math.floor((room + gap) / (low + gap)) : Number(count)
      for (let k = 0; k < clamp(times || 1, 1, 48); k++) out.push(...list)
    }
    return out.slice(0, 48)
  }
  function cells(b: Box, s: Styles, kids: Kid[], gap: number, rowGap: number, around: Around): Box[] | undefined {
    const p = b.i.presentation!
    const list = rowsOf(kids)
    const template = s.css('grid-template-columns')
    const cols: Track[] = !template || template === 'none'
      ? /column/.test(s.css('grid-auto-flow') || '') ? list.map(() => ({ px: 0, fr: 1 })) : [{ px: 0, fr: 1 }]
      : tracksOf(template, around.width, gap)
    const count = cols.length
    const x = s.css('justify-items'),
      y = s.css('align-items')
    const spans = list.map((k) => {
      const v = k.s.css('grid-column') || k.s.css('grid-column-end') || ''
      const whole = /^1\s*\/\s*-1$/.test(v) ? count : undefined
      const lines = /^(\d+)\s*\/\s*(\d+)$/.exec(v)
      return clamp(whole ?? (lines ? Number(lines[2]) - Number(lines[1]) : Number(/span\s+(\d+)/.exec(v)?.[1] ?? 1)), 1, count)
    })
    const even = cols.every((c) => c.fr === cols[0].fr && c.px === cols[0].px && c.auto === cols[0].auto)
    const equalRows = /1fr/.test(s.css('grid-auto-rows') || '')
    const stretchY = !y || /stretch|normal/.test(y)
    if (count === 1) {
      finish(b, kids, { column: true, gap, rowGap, main: spot(s.css('align-content') ?? (list.length === 1 ? y : undefined)), cross: !x || /stretch|normal/.test(x) ? 'stretch' : spot(x), block: false }, around)
      return kids
    }
    if (even && spans.every((v) => v === 1) && count === Math.ceil(Math.sqrt(list.length)) && (!stretchY || equalRows)) {
      Object.assign(p, { flow: 'Grid', gap, rowGap })
      const align = spot(x) + 3 * spot(y)
      if (align) p.align = align
      link(b.i, 'gap', s.raw.get('column-gap'), s, gap)
      link(b.i, 'rowGap', s.raw.get('row-gap'), s, rowGap)
      for (const k of list) {
        const q = k.i.presentation!
        const own = k.i.graphic && /Frame|Text/.test(k.i.graphic.type)
        for (const d of ['w', 'h'] as const) {
          const stretch = d === 'w' ? !x || /stretch|normal/.test(x) : stretchY
          q[d === 'w' ? 'width' : 'height'] = sized(k, d) ?? { mode: stretch ? 'Fill' : own ? 'Hug' : 'Fixed' }
          limits(k, d)
        }
        const { t, r, b: under, l } = k.margin
        if (l === r && Number(l) > 0) q.mx = Number(l)
        if (t === under && Number(t) > 0) q.my = Number(t)
      }
      return kids
    }
    // Everything else reads as rows. Cells keep the width of their columns.
    const total = cols.reduce((n, c) => n + c.fr, 0)
    const solid = cols.reduce((n, c) => n + c.px, 0) + gap * (count - 1)
    const rows: Box[][] = []
    let at = count
    list.forEach((k, n) => {
      if (at + spans[n] > count) {
        rows.push([])
        at = 0
      }
      const mine = cols.slice(at, at + spans[n])
      const fr = mine.reduce((v, c) => v + c.fr, 0),
        fixed = mine.reduce((v, c) => v + c.px, 0) + gap * (spans[n] - 1)
      const self = k.s.css('justify-self')
      const stretch = self && self !== 'auto' ? /stretch|normal/.test(self) : !x || /stretch|normal/.test(x)
      const share = total ? fr / total : 0
      const width: Sizing =
        mine.some((c) => c.auto) && !fr
          ? { mode: 'Hug' }
          : !fr
            ? { mode: 'Fixed' }
            : share > 0.9999
              ? { mode: total === fr && count > spans[n] ? 'Fill' : 'Fill' }
              : { mode: 'Calculate', percent: round(share * 100, 3), offset: round(fixed - share * solid) }
      const say = sized(k, 'w')
      const cell = (!stretch || (say && say.mode !== 'Fill') || k.margin.l === 'auto') && fr ? frame((k.i.graphic?.name || 'Cell').slice(0, 95) + ' cell', k.s, {}, []) : undefined
      if (cell) {
        const wide = !!say || stretch
        cell.kids = finish(cell, [k], { column: true, gap: 0, rowGap: 0, main: 0, cross: wide ? 'stretch' : spot(self && self !== 'auto' ? self : x), block: false }, around)
        k.margin = { t: 0, r: 0, b: 0, l: 0 }
        cell.i.presentation!.width = width
        cell.i.presentation!.height = { mode: 'Hug' }
      } else {
        k.i.presentation!.width = width
        if (!fr && fixed) k.i.w = round(fixed)
      }
      rows.at(-1)!.push(cell ?? k)
      at += spans[n]
    })
    // Equal columns in a full row share it, which is easier to edit.
    if (even && cols[0].fr)
      for (const row of rows)
        if (row.length === count) for (const k of row) k.i.presentation!.width = { mode: 'Fill', ...(k.i.presentation!.width?.min ? { min: k.i.presentation!.width.min } : {}) }
    const cross = stretchY ? ('stretch' as const) : spot(y)
    if (rows.length === 1) {
      finish(b, rows[0], { column: false, gap, rowGap, main: spot(s.css('justify-content')), cross, block: false }, around)
      link(b.i, 'gap', s.raw.get('column-gap'), s, p.gap)
      return [...kids.filter((k) => k.free), ...rows[0]]
    }
    const lines = rows.map((row) => {
      const line = frame('Row', s, {}, [])
      line.kids = finish(line, row, { column: false, gap, rowGap: 0, main: 0, cross, block: false }, around)
      return line
    })
    finish(b, lines, { column: true, gap: 0, rowGap, main: spot(s.css('align-content')), cross: 'stretch', block: false }, around)
    link(b.i, 'rowGap', s.raw.get('row-gap'), s, p.rowGap)
    return [...kids.filter((k) => k.free), ...lines]
  }

  // Whole pages stand on the canvas as they would in a wide window.
  function outermost(k: Box) {
    const p = k.i.presentation!
    const g = k.i.graphic
    delete p.absolute
    const fits = k.inline || (g?.type === 'Text' && !g.background) || !g || (g.type !== 'Frame' && g.type !== 'Text')
    for (const d of ['w', 'h'] as const) {
      const key = d === 'w' ? 'width' : 'height'
      const v = sized(k, d)
      const own = g && /Frame|Text/.test(g.type)
      limits(k, d)
      const max = p[key]?.max
      if (v?.mode === 'Hug' || v?.mode === 'Fixed') p[key] = { ...p[key], ...v }
      else if (d === 'h') {
        if (v && v.mode !== 'Fill') k.i.h = screenSize.h * ((v.percent ?? 100) / 100)
        p[key] = { ...p[key], mode: v && v.mode !== 'Fill' ? 'Fixed' : own && (k.kids.length || g.type === 'Text') ? 'Hug' : 'Fixed' }
        if (own && !k.kids.length && g.type !== 'Text') k.i.h = Math.max(k.i.h, p[key]?.min ?? 0, insets(p).t + insets(p).b)
      } else if (fits && !v) p[key] = { ...p[key], mode: own ? 'Hug' : 'Fixed' }
      else {
        k.i.w = round(Math.min(max ?? maxSize, ((v?.percent ?? 100) / 100) * screenSize.w + (v?.offset ?? 0)))
        p[key] = { mode: 'Fixed' }
      }
    }
  }
  const start: Around = { s: top, back: '#ffffff', see: 1, width: screenSize.w }
  const roots: Box[] = []
  const shown = (list: (Markup | string)[], up: Path | undefined, around: Around): void => {
    for (const m of list) {
      if (typeof m === 'string') {
        const b = m.trim() && textBox(bare(around.s), [{ text: m, s: around.s }], around)
        if (b) roots.push(b)
        continue
      }
      if (/^(html|body)$/.test(m.tag)) {
        const path = pathOf(m, up)
        const s = styleOf(path, around.s)
        const back = backgrounds(s)
        const several = m.children.filter((c) => typeof c !== 'string' && !wordless.test(c.tag)).length > 1
        if (m.tag === 'html' || (!several && !back.base && !back.fills.length)) {
          shown(m.children, path, { ...around, s })
          continue
        }
      }
      const b = make(m, up, around)
      if (b) roots.push(b)
      if (b?.late.length) b.kids.push(...b.late.splice(0))
    }
  }
  shown(markup, undefined, start)
  // The exporter puts several artboards on one sheet that shows nothing.
  if (roots.length === 1) {
    const sheet = roots[0]
    if (
      sheet.kids.length > 1 && bareLook(sheet) && !sheet.i.presentation?.flow &&
      sheet.kids.every((k) => k.free && k.i.graphic?.type === 'Frame' && k.s.css('left') && k.s.css('top'))
    ) {
      const kids = sheet.kids
      roots.splice(0, 1, ...kids)
      for (const k of kids) {
        k.i.x = length(k.s.css('left'))?.px ?? 0
        k.i.y = length(k.s.css('top'))?.px ?? 0
      }
    }
  }
  const spread = roots.length > 1 && roots.every((k) => !k.i.x && !k.i.y)
  for (const k of roots) {
    k.free = false
    outermost(k)
  }
  const flat = () => {
    const out: Placement[] = []
    const add = (b: Box, up?: Box) => {
      if (up) b.i.parentFrame = up.i.id
      const name = b.i.graphic
      if (name?.type === 'Frame' && up) b.i.hideLabel = true
      out.push(b.i)
      b.kids.forEach((k) => add(k, b))
    }
    roots.forEach((r) => add(r))
    return out
  }
  if (spread) roots.forEach((r) => (r.i.x = NaN))
  return {
    roots,
    flat,
    // The same drawing may already be in the file.
    async settleIcons() {
      if (!known.icon) return
      const items = flat()
      for (const art of [...arts.values()]) {
        const id = await known.icon(art.title, art.svg)
        if (!id) continue
        arts.delete(art.id)
        for (const i of items) if (i.asset === art.id) i.asset = id
      }
    },
    // Pictures without a size on the page have the one of their file.
    async settlePhotos() {
      const urls = [...new Set(photos.map((p) => p.url))]
      const sizes = urls.length ? await known.photos?.(urls) : undefined
      if (!sizes) return
      const layers = new Map(photos.map((p) => [p.layer, p]))
      const visit = (b: Box) => {
        const size = b.guessed && sizes.get(layers.get(b.i.id)?.url || '')
        if (size) {
          const [w, h] = ['width', 'height'].map((p) => /\d/.test(b.s.css(p) || ''))
          if (b.ratio) b.ratio = size.w / size.h
          if (!w && !h) Object.assign(b.i, { w: clamp(size.w, minSize, maxSize), h: clamp(size.h, minSize, maxSize) })
        }
        b.kids.forEach(visit)
      }
      roots.forEach(visit)
    },
    result: () => ({ arts: [...arts.values()], photos, tokens: [...tokens.values()], missing, fonts: [...fonts] }),
  }
}
// The drawing of a stored icon, written the way pasted ones are.
export const sameDrawing = (node: Markup) => {
  const none = readSheet('')
  const b = build([node], { base: none, own: none, tw: true }, { theme: '', readHTML: () => [] })
  return b.result().arts[0]?.svg
}

// Works out sizes and places the way a browser would.
function settle(roots: Box[]): Placement[] {
  const boxes: { b: Box; up?: Box }[] = []
  const add = (b: Box, up?: Box) => {
    boxes.push({ b, up })
    b.kids.forEach((k) => add(k, b))
  }
  roots.forEach((r) => add(r))
  const spread = roots.some((r) => Number.isNaN(r.i.x))
  if (spread) roots.forEach((r) => (r.i.x = 0))
  const list = () => boxes.map(({ b }) => b.i)
  const take = (next: Placement[]) =>
    next.forEach((n, k) => {
      const i = boxes[k].b.i
      Object.assign(i, { x: n.x, y: n.y, w: n.w, h: n.h })
    })
  // First every layer gets the size of its own content.
  take(
    reflow([], boxes.map(({ b }) => {
      const p = b.i.presentation!
      const g = b.i.graphic
      const follows = g?.type === 'Text' || (g?.type === 'Frame' && !!p.flow && b.kids.some((k) => !k.free))
      const loosen = (s?: Sizing): Sizing | undefined =>
        s && /Fill|Relative|Calculate/.test(s.mode || '') ? { ...s, mode: follows ? 'Hug' : 'Fixed', percent: undefined, offset: undefined } : s
      return { ...b.i, presentation: { ...p, width: loosen(p.width), height: loosen(p.height) } }
    })),
  )
  const content = new Map(boxes.map(({ b }) => [b, b.i.w]))
  const run = () => take(reflow([], list()))
  // Columns are as wide as what they hold, and share what is left.
  const tables = new Map<Markup, Box[]>()
  for (const { b } of boxes) if (b.table) tables.set(b.table, [...(tables.get(b.table) || []), b])
  for (const rows of tables.values()) {
    const cells = rows.map((r) => r.kids.filter((k) => !k.free))
    const count = cells[0].length
    if (count < 2 || cells.some((c) => c.length !== count)) continue
    if (cells.flat().some((k) => k.i.presentation!.width?.mode !== 'Fill')) continue
    const wide = cells[0].map((_, n) => Math.max(...cells.map((c) => content.get(c[n]) ?? 0)))
    const total = wide.reduce((a, b) => a + b, 0)
    for (const c of cells) c.forEach((k, n) => (k.i.presentation!.width = { mode: 'Relative', percent: round((wide[n] / total) * 100, 3) }))
  }
  const sizing = (b: Box, d: Dim) => b.i.presentation![d === 'w' ? 'width' : 'height']
  const set = (b: Box, d: Dim, s: Sizing) => (b.i.presentation![d === 'w' ? 'width' : 'height'] = s)
  run()
  // Content that is wider than its place gives in, as it does on a page.
  for (let pass = 0; pass < 14; pass++) {
    let changed = false
    const wide = new Map<Box, number>()
    for (const { b, up } of boxes) {
      if (!up) wide.set(b, b.i.w)
      const p = b.i.presentation!
      const room = (wide.get(b) ?? b.i.w) - insets(p).l - insets(p).r
      const kids = b.kids.filter((k) => !k.free)
      kids.forEach((k) => wide.set(k, k.i.w))
      if (p.flow !== 'Flex') continue
      const gives = (k: Box) =>
        k.loose && sizing(k, 'w')?.mode === 'Hug' && !/nowrap|^pre$/.test(k.s.css('white-space') || '') && !k.ratio
      const outer = (k: Box) => k.i.w + 2 * (k.i.presentation!.mx || 0)
      if (p.column || p.wrap) {
        for (const k of kids)
          if (gives(k) && outer(k) > room + 0.5) {
            const { max, min } = sizing(k, 'w')!
            set(k, 'w', p.wrap && !p.column ? { mode: 'Relative', percent: 100 } : { mode: 'Fill', ...(max ? { max } : {}), ...(min ? { min } : {}) })
            wide.set(k, room)
            changed = true
          }
      } else {
        const total = kids.reduce((n, k) => n + outer(k), 0) + (p.gap ?? 8) * Math.max(0, kids.length - 1)
        if (total > room + 0.5 && !kids.some((k) => sizing(k, 'w')?.mode === 'Fill' && k.i.w > 8)) {
          const able = kids.filter(gives).sort((x, y) => y.i.w - x.i.w)
          if (able[0]) {
            set(able[0], 'w', { mode: 'Fill' })
            wide.set(able[0], Math.max(1, able[0].i.w - (total - room)))
            changed = true
          }
        }
      }
    }
    if (!changed) break
    run()
  }
  let shaped = false
  for (const { b, up } of boxes) {
    if (!b.ratio) continue
    const given = (d: Dim) => /\d/.test(b.s.css(d === 'w' ? 'width' : 'height') || '') || (sizing(b, d)?.mode === 'Fill' && (d === 'w' || up?.i.presentation?.column === undefined))
    const [w, h] = [given('w'), given('h')]
    if (w && h) continue
    if (h && !w) {
      b.i.w = Math.max(minSize, round(b.i.h * b.ratio))
      set(b, 'w', { mode: 'Fixed' })
    } else {
      // Pictures without a width never grow past their place.
      const p = up?.i.presentation
      if (!w && up && !b.free) b.i.w = Math.min(b.i.w, Math.max(1, up.i.w - insets(p).l - insets(p).r))
      b.i.h = clamp(round(b.i.w / b.ratio), minSize, maxSize)
      set(b, 'h', { mode: 'Fixed' })
    }
    shaped = true
  }
  if (shaped) run()
  const move = (b: Box, dx: number, dy: number) => {
    b.i.x += dx
    b.i.y += dy
    b.kids.forEach((k) => move(k, dx, dy))
  }
  for (const { b } of boxes)
    if (b.overlap) {
      // Children that slide over each other keep their places by hand.
      const p = b.i.presentation!
      const [axis, d]: ['x' | 'y', Dim] = p.column ? ['y', 'h'] : ['x', 'w']
      const kids = b.kids.filter((k) => !k.free)
      const pad = insets(p)
      let at = b.i[axis] + (d === 'h' ? pad.t : pad.l)
      kids.forEach((k, n) => {
        if (n) at += b.overlap![n - 1]
        move(k, axis === 'x' ? at - k.i.x : 0, axis === 'y' ? at - k.i.y : 0)
        at += k.i[d]
        for (const e of ['w', 'h'] as const) if (sizing(k, e)?.mode === 'Fill') set(k, e, { mode: 'Fixed' })
        delete k.i.presentation!.absolute
      })
      if (sizing(b, d)?.mode === 'Hug') b.i[d] = Math.max(minSize, sizing(b, d)?.min ?? 0, at + (d === 'h' ? pad.b : pad.r) - b.i[axis])
      for (const e of ['w', 'h'] as const) if (sizing(b, e)?.mode === 'Hug') set(b, e, { mode: 'Fixed' })
      for (const key of ['flow', 'column', 'gap', 'rowGap', 'align', 'distribute'] as const) delete p[key]
      b.kids.forEach((k) => delete k.i.presentation!.absolute)
      run()
    }
  // Layers placed by their edges, once the boxes around them are known.
  if (boxes.some(({ b }) => b.free))
    for (let pass = 0; pass < 4; pass++) {
      let moved = 0
      for (const { b, up } of boxes) {
        if (!b.free || !up) continue
        const p = b.i.presentation!
        const pad = insets(up.i.presentation)
        const shift = (/translate\(([^)]*(?:\([^)]*\))?[^)]*)\)/.exec(b.s.css('transform') || '')?.[1] ?? '').split(',')
        const [tx, ty] = [...pieces(b.s.css('translate') || ''), '', ''].map((v, k) => v || shift[k] || (k === 0 ? /translateX\(([^)]*)\)/ : /translateY\(([^)]*)\)/).exec(b.s.css('transform') || '')?.[1])
        for (const [axis, d, near, far, rule, anchor, slide] of [
          ['x', 'w', 'left', 'right', 'horizontal', 'anchorX', tx],
          ['y', 'h', 'top', 'bottom', 'vertical', 'anchorY', ty],
        ] as const) {
          const size = up.i[d]
          const at = (l: Length | undefined, of = size) => l && l.px + (l.pct / 100) * of
          const a = at(length(b.s.css(near), b.s.size)),
            z = at(length(b.s.css(far), b.s.size))
          const v = sizing(b, d)
          const said = b.s.css(d === 'w' ? 'width' : 'height')
          const inPad = d === 'w' ? pad.l + pad.r : pad.t + pad.b
          if (a !== undefined && z !== undefined && (!said || said === 'auto') && !b.ratio) {
            b.i[d] = clamp(round(size - a - z), minSize, maxSize)
            p[rule] = 'both'
            set(b, d, { ...v, mode: 'Fixed' })
          } else if (v?.mode === 'Fill' && !pass && (a || inPad)) {
            if (inPad) {
              b.i[d] = clamp(round(size), minSize, maxSize)
              p[rule] = 'both'
              set(b, d, { ...v, mode: 'Fixed' })
            } else set(b, d, { ...v, mode: 'Relative', percent: 100 })
          } else if (v?.mode === 'Relative' && inPad && !pass) {
            b.i[d] = clamp(round((size * (v.percent ?? 100)) / 100), minSize, maxSize)
            set(b, d, { ...v, mode: 'Fixed' })
          }
          const own = at(length(slide), b.i[d]) ?? 0
          const place = (a ?? (z === undefined ? (d === 'w' ? pad.l : pad.t) : size - z - b.i[d])) + own
          if (a === undefined && z !== undefined && p[rule] !== 'both') p[anchor] = 1
          const middle = length(b.s.css(near))?.pct === 50 && own < 0
          if (middle) p[anchor] = 0.5
          const delta = round(up.i[axis] + place) - b.i[axis]
          if (Math.abs(delta) > 0.004) {
            moved++
            move(b, axis === 'x' ? delta : 0, axis === 'y' ? delta : 0)
          }
        }
      }
      if (!moved) break
      run()
    }
  if (spread) {
    let x = 0
    for (const r of roots) {
      move(r, x - r.i.x, -r.i.y)
      x += r.i.w + 80
    }
  }
  for (const { b } of boxes)
    b.corners?.forEach((c, k) => {
      const f = c && b.i.graphic?.fills?.[k]
      if (f) f.angle = round(((Math.atan2(c[0] * b.i.h, c[1] * b.i.w) * 180) / Math.PI + 360) % 360)
    })
  return list().map((i) => {
    const next = { ...i, x: round(i.x), y: round(i.y), w: clamp(round(i.w), minSize, maxSize), h: clamp(round(i.h), minSize, maxSize) }
    const p = Object.fromEntries(Object.entries(next.presentation!).filter(([, v]) => v !== undefined))
    if (Object.keys(p).length) next.presentation = p
    else delete next.presentation
    if (next.graphic) next.graphic = Object.fromEntries(Object.entries(next.graphic).filter(([, v]) => v !== undefined)) as Graphic
    return next
  })
}
export const photoShape = (i: Placement) => ({
  radii: i.graphic?.type === 'Ellipse' ? [0, 0, 0, 0] : cornerKeys.map((k) => i.graphic?.[k] ?? i.graphic?.radius ?? 0),
  ellipse: i.graphic?.type === 'Ellipse',
})
