import { sum } from '../work/sum'
import { ink } from './css'
import type { Theme, Token, TokenKind } from './model'
import { groupsOf, resolveTokens, setMode } from './tokens'

// Variables in the two formats other tools read and write: Design Tokens (W3C)
// and Tokens Studio. What Hyperflow knows on top of them stands in $extensions.
const own = 'ink.hyperflow'
export type Found = { tokens: Token[]; themes: Theme[]; left: string[] }

type Leaf = { type: string; value: unknown; set: string; kind?: TokenKind; modes?: Record<string, unknown> }
type Json = Record<string, unknown>
const isJson = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

const kindOf = (type: string): TokenKind | undefined =>
  type === 'color'
    ? 'Colors'
    : /^(dimension|spacing|sizing|size|borderRadius|borderWidth|strokeWidth|fontSizes?|letterSpacing|paragraphSpacing)$/i.test(type)
      ? 'Dimensions'
      : /^(number|opacity|lineHeights?)$/i.test(type)
        ? 'Numbers'
        : /^fontFamil(y|ies)$/i.test(type)
          ? 'Font family'
          : /^fontWeights?$/i.test(type)
            ? 'Font weight'
            : undefined
const weights: Record<string, number> = { thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300, regular: 400, normal: 400, book: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900 }

// One plain value as text, or nothing when it says something we cannot keep.
function plain(kind: TokenKind, value: unknown): string | undefined {
  if (kind === 'Colors') {
    if (isJson(value)) {
      if (typeof value.hex === 'string') return ink(value.hex)?.color
      const c = value.components
      if (Array.isArray(c) && c.length > 2 && c.every((v) => typeof v === 'number') && /^(srgb|hsl|oklch|oklab|display-p3)$/.test(String(value.colorSpace)))
        return ink(value.colorSpace === 'srgb' ? 'rgb(' + c.map((v) => Math.round((v as number) * 255)).join(' ') + ')' : value.colorSpace === 'hsl' ? `hsl(${c[0]} ${c[1]}% ${c[2]}%)` : `${value.colorSpace}(${c.join(' ')})`)?.color
      return
    }
    return ink(String(value))?.color
  }
  if (kind === 'Font family') return (Array.isArray(value) ? value.map(String).join(', ') : String(value)).slice(0, 100)
  if (kind === 'Font weight') {
    const n = Number(value)
    return Number.isFinite(n) ? String(n) : weights[String(value).toLowerCase().replace(/[^a-z]/g, '').replace(/italic$/, '')]?.toString()
  }
  if (isJson(value)) {
    const n = Number(value.value)
    return Number.isFinite(n) ? String(value.unit === 'rem' ? n * 16 : n) : undefined
  }
  const text = String(value).trim(),
    unit = /([a-z%]+)$/i.exec(text)?.[1]?.toLowerCase()
  const n = sum(text.replace(/(px|rem|em|%|pt)\b|%/gi, ''))
  if (n === undefined) return
  return String(+(unit === 'rem' || (unit === 'em' && kind === 'Dimensions') ? n * 16 : unit === '%' && kind === 'Numbers' ? n / 100 : n).toFixed(4))
}
// {a.b.c} means the token with that path.
const nameOf = (reference: string) => reference.trim().replace(/\.value$/, '').split('.').join('/')

function leaves(node: Json, set: string, path: string[] = [], type = '', out = new Map<string, Leaf>(), left: string[] = []) {
  type = typeof node.$type === 'string' ? node.$type : type
  for (const [key, v] of Object.entries(node)) {
    if (key.startsWith('$') && key !== '$root') continue
    if (!isJson(v)) continue
    const at = key === '$root' ? path : [...path, key.trim()],
      name = at.join('/').slice(0, 80)
    const value = v.$value ?? (typeof v.type === 'string' ? v.value : undefined)
    if (value === undefined) {
      leaves(v, set, at, type, out, left)
      continue
    }
    const t = String(v.$type ?? v.type ?? type),
      more = isJson(v.$extensions) && isJson(v.$extensions[own]) ? v.$extensions[own] : {}
    if (/^typography$/i.test(t) && isJson(value)) {
      const parts: [string, string][] = [['fontSize', 'size'], ['fontWeight', 'weight'], ['fontFamily', 'family'], ['lineHeight', 'line'], ['letterSpacing', 'spacing']]
      for (const [part, short] of parts) if (value[part] !== undefined) out.set(name + '/' + short, { type: part, value: value[part], set })
    } else if (kindOf(t)) out.set(name, { type: t, value, set: typeof more.set === 'string' ? more.set : set, kind: more.kind as TokenKind, modes: isJson(more.modes) ? more.modes : undefined })
    else left.push(name)
  }
  return { out, left }
}
// Works out all values of one theme. References that lead nowhere are left out.
function solve(all: Map<string, Leaf>) {
  const done = new Map<string, { kind: TokenKind; value: string; alias?: string } | undefined>()
  const get = (name: string, seen: string[] = []): { kind: TokenKind; value: string; alias?: string } | undefined => {
    if (done.has(name)) return done.get(name)
    const leaf = all.get(name)
    if (!leaf || seen.includes(name)) return
    let kind = leaf.kind ?? kindOf(leaf.type)!
    const text = typeof leaf.value === 'string' ? leaf.value.trim() : undefined
    const whole = text && /^\{([^{}]+)\}$/.exec(text)?.[1]
    let found: ReturnType<typeof get>
    if (whole) {
      const target = get(nameOf(whole), [...seen, name])
      // A size that points at a number still is a size, only without the link.
      if (target) found = target.kind === kind ? { kind, value: target.value, alias: nameOf(whole) } : { kind, value: target.value }
    } else {
      let gap = false
      const filled = text?.replace(/\{([^{}]+)\}/g, (_, r) => {
        const target = get(nameOf(r), [...seen, name])
        if (!target) gap = true
        return target?.value ?? '0'
      })
      const value = gap ? undefined : plain(kind, filled ?? leaf.value)
      if (value) found = { kind, value }
    }
    done.set(name, found)
    return found
  }
  for (const name of all.keys()) get(name)
  return done
}
export function readTokens(json: unknown): Found {
  if (!isJson(json)) throw Error('This is not a file with tokens.')
  const left: string[] = []
  const mine = isJson(json.$extensions) && isJson(json.$extensions[own]) ? json.$extensions[own] : undefined
  const studio = Array.isArray(json.$themes) || isJson(json.$metadata)
  const sets = new Map<string, Map<string, Leaf>>()
  if (studio) {
    const order = isJson(json.$metadata) && Array.isArray(json.$metadata.tokenSetOrder) ? json.$metadata.tokenSetOrder.map(String) : []
    for (const name of new Set([...order, ...Object.keys(json)]))
      if (!name.startsWith('$') && isJson(json[name])) {
        const found = leaves(json[name], name.slice(0, 40))
        sets.set(name, found.out)
        left.push(...found.left)
      }
  } else {
    const found = leaves(json, '')
    sets.set('', found.out)
    left.push(...found.left)
  }
  const together = (names: Iterable<string>) => new Map([...names].flatMap((n) => [...(sets.get(n) ?? [])]))
  const tokens: Token[] = [],
    ids = new Map<string, string>()
  const idOf = (name: string) => ids.get(name) ?? (ids.set(name, crypto.randomUUID()), ids.get(name)!)
  let themes: Theme[] = []
  const add = (all: Map<string, Leaf>) => {
    const solved = solve(all)
    for (const [name, leaf] of all) {
      const v = solved.get(name)
      if (!v) {
        left.push(name)
        continue
      }
      tokens.push({ id: idOf(name), name, kind: v.kind, value: v.value, ...(v.alias && solved.get(v.alias) ? { alias: idOf(v.alias) } : {}), ...(leaf.set ? { set: leaf.set } : {}) })
    }
    return solved
  }
  const wanted = studio && Array.isArray(json.$themes) ? json.$themes.filter(isJson) : []
  if (wanted.length) {
    const plans = wanted.slice(0, 24).map((t) => {
      const uses = isJson(t.selectedTokenSets) ? t.selectedTokenSets : {}
      const theme: Theme = { id: crypto.randomUUID(), name: String(t.name ?? 'Theme').slice(0, 40), ...(t.group ? { group: String(t.group).slice(0, 40) } : {}) }
      return { theme, sets: [...sets.keys()].filter((k) => uses[k] && uses[k] !== 'disabled') }
    })
    themes = plans.map((p) => p.theme)
    const first = groupsOf(themes).map((g) => plans.find((p) => p.theme === g.themes[0])!)
    // Everything in the file, with the sets that are in use on top.
    const base = first.flatMap((p) => p.sets)
    add(together([...[...sets.keys()].filter((k) => !base.includes(k)), ...base]))
    for (const p of plans) {
      if (first.includes(p)) continue
      const others = first.filter((f) => (f.theme.group ?? '') !== (p.theme.group ?? '')).flatMap((f) => f.sets)
      const inUse = [...others, ...p.sets]
      const solved = solve(together([...[...sets.keys()].filter((k) => !inUse.includes(k)), ...inUse]))
      for (const [i, t] of tokens.entries()) {
        const v = solved.get(t.name)
        const alias = v?.alias && ids.get(v.alias)
        if (!v || v.kind !== t.kind || (v.value === t.value && alias === t.alias)) continue
        // Only what is written differently differs. What points at it follows anyway.
        if (alias && alias === t.alias) continue
        if (t.modes && !Object.keys(t.modes).some((id) => themes.find((o) => o.id === id)?.group === p.theme.group)) continue
        tokens[i] = setMode(t, themes, p.theme.id, { value: v.value, ...(alias ? { alias } : {}) })
      }
    }
  } else {
    const all = together(sets.keys())
    add(all)
    if (mine && Array.isArray(mine.themes)) {
      themes = mine.themes.filter(isJson).map((t) => ({ id: crypto.randomUUID(), name: String(t.name).slice(0, 40), ...(t.group ? { group: String(t.group).slice(0, 40) } : {}), ...(t.on ? { on: true } : {}) }))
      for (const theme of themes) {
        const inTheme = new Map([...all].map(([name, leaf]) => [name, leaf.modes && theme.name in leaf.modes ? { ...leaf, value: leaf.modes[theme.name] } : leaf]))
        const solved = solve(inTheme)
        for (const [i, t] of tokens.entries()) {
          if (!(theme.name in (all.get(t.name)?.modes ?? {}))) continue
          const v = solved.get(t.name)
          if (v) tokens[i] = setMode(tokens[i], themes, theme.id, { value: v.value, ...(v.alias ? { alias: ids.get(v.alias) } : {}) })
        }
      }
    }
  }
  if (!tokens.length) throw Error('No tokens were found in this file. It reads Design Tokens (W3C) and Tokens Studio.')
  if (tokens.length > 500) left.push(...tokens.splice(500).map((t) => t.name))
  const here = new Set(tokens.map((t) => t.id))
  const free = <T extends { alias?: string }>(v: T): T => (v.alias && !here.has(v.alias) ? { ...v, alias: undefined } : v)
  return {
    tokens: resolveTokens(tokens.map((t) => ({ ...free(t), ...(t.modes ? { modes: Object.fromEntries(Object.entries(t.modes).map(([id, v]) => [id, free(v)])) } : {}) }))),
    themes,
    left: [...new Set(left)],
  }
}

const typeOf: Record<TokenKind, string> = { Colors: 'color', Dimensions: 'dimension', Numbers: 'number', 'Font family': 'fontFamily', 'Font weight': 'fontWeight' }
export function writeTokens(tokens: Token[], themes: Theme[] = []): Json {
  const names = new Map(tokens.map((t) => [t.id, t.name]))
  const clean = (name: string) => name.split('/').map((part) => part.trim().replace(/[{}.$]/g, '-')).filter(Boolean)
  const say = (t: Token, v: { value: string; alias?: string }) =>
    v.alias && names.has(v.alias)
      ? '{' + clean(names.get(v.alias)!).join('.') + '}'
      : t.kind === 'Dimensions'
        ? { value: Number(v.value), unit: 'px' }
        : t.kind === 'Numbers' || t.kind === 'Font weight'
          ? Number(v.value)
          : v.value
  const out: Json = {}
  for (const t of tokens) {
    let at = out
    for (const part of clean(t.name)) at = (at[part] ??= {}) as Json
    const modes = t.modes && Object.fromEntries(themes.filter((v) => t.modes![v.id]).map((v) => [v.name, say(t, t.modes![v.id])]))
    const leaf = { $type: typeOf[t.kind], $value: say(t, t), ...(modes || t.set ? { $extensions: { [own]: { ...(t.set ? { set: t.set } : {}), ...(modes ? { modes } : {}) } } } : {}) }
    // A group can have a token of its own name too.
    if (Object.keys(at).length) at.$root = leaf
    else Object.assign(at, leaf)
  }
  for (const node of [out]) rooted(node)
  if (themes.length) out.$extensions = { [own]: { themes: themes.map(({ name, group, on }) => ({ name, group, on })) } }
  return out
}
// A token that later got others below it moves to $root.
function rooted(node: Json) {
  for (const [key, v] of Object.entries(node)) {
    if (!isJson(v) || key === '$extensions' || key === '$value') continue
    const below = Object.keys(v).filter((k) => !k.startsWith('$'))
    if ('$value' in v && below.length) {
      const { $type, $value, $extensions } = v
      delete v.$type
      delete v.$value
      delete v.$extensions
      v.$root = { $type, $value, ...($extensions ? { $extensions } : {}) }
    }
    if (key !== '$root') rooted(v)
  }
}

// Adds what is new and gives known names their new values, so layers keep their connection.
export function mergeFound(tokens: Token[], themes: Theme[], found: Found): { tokens: Token[]; themes: Theme[] } {
  const known = new Map(tokens.map((t) => [t.kind + t.name, t.id])),
    ids = new Map(found.tokens.map((t) => [t.id, known.get(t.kind + t.name) ?? t.id]))
  const same = (t: Theme) => themes.find((v) => v.name === t.name && (v.group ?? '') === (t.group ?? ''))
  const modes = new Map(found.themes.map((t) => [t.id, same(t)?.id ?? t.id]))
  const point = <T extends { alias?: string }>(v: T) => (v.alias ? { ...v, alias: ids.get(v.alias) } : v)
  const taken = new Set(tokens.map((t) => t.name))
  const moved = found.tokens.map((t) => {
    const id = ids.get(t.id)!
    let name = t.name
    if (id === t.id) for (let n = 2; taken.has(name); n++) name = t.name + ' ' + n
    taken.add(name)
    return { ...point(t), id, name, ...(t.modes ? { modes: Object.fromEntries(Object.entries(t.modes).map(([k, v]) => [modes.get(k), point(v)])) } : {}) } as Token
  })
  const fresh = new Map(moved.map((t) => [t.id, t]))
  return {
    tokens: resolveTokens([...tokens.map((t) => fresh.get(t.id) ?? t), ...moved.filter((t) => !tokens.some((o) => o.id === t.id))]),
    themes: [...themes, ...found.themes.filter((t) => !same(t)).map((t) => (themes.some((v) => (v.group ?? '') === (t.group ?? '')) ? { ...t, on: undefined } : t))],
  }
}

// Systems to start from. Two values mean light and dark.
type Table = Record<string, [TokenKind, Record<string, string | number | [string, string]>]>
const start = (set: string, table: Table): Found => {
  const themes: Theme[] = [
    { id: crypto.randomUUID(), name: 'Light', on: true },
    { id: crypto.randomUUID(), name: 'Dark' },
  ]
  const all = Object.entries(table).flatMap(([group, [kind, list]]) =>
    Object.entries(list).map(([name, v]): Token => {
      const t: Token = { id: crypto.randomUUID(), name: group + '/' + name, kind, value: String(Array.isArray(v) ? v[0] : v), set }
      return Array.isArray(v) ? setMode(t, themes, themes[1].id, { value: v[1] }) : t
    }),
  )
  return { tokens: all, themes: all.some((t) => t.modes) ? themes : [], left: [] }
}
const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const ramp = (name: string, hex: string) => Object.fromEntries(hex.split(' ').map((v, i) => [name + '-' + steps[i], '#' + v]))
const space = { '1': 4, '2': 8, '3': 12, '4': 16, '5': 20, '6': 24, '8': 32, '10': 40, '12': 48, '16': 64, '20': 80, '24': 96 }
export const presets: { name: string; about: string; colors: string[]; make: () => Found }[] = [
  {
    name: 'Hyperflow basics',
    about: 'Colors by role in light and dark, spacing, corners and a type scale',
    colors: ['#ffffff', '#f4f4f6', '#c01a66', '#17171c'],
    make: () =>
      start('Basics', {
        color: ['Colors', { ground: ['#ffffff', '#141417'], surface: ['#f4f4f6', '#1e1e23'], line: ['#e2e2e7', '#33333b'], text: ['#17171c', '#f1f1f4'], muted: ['#62626e', '#a4a4b0'], accent: ['#c01a66', '#ff7fb4'], 'on-accent': ['#ffffff', '#2b0716'], 'accent-soft': ['#fdeaf2', '#3a1626'] }],
        space: ['Dimensions', { xs: 4, sm: 8, md: 16, lg: 24, xl: 40, '2xl': 64 }],
        radius: ['Dimensions', { control: 8, card: 14, round: 999 }],
        size: ['Dimensions', { caption: 12, body: 16, lead: 20, title: 28, heading: 40, display: 64 }],
        font: ['Font family', { heading: 'Inter', body: 'Inter' }],
      }),
  },
  {
    name: 'Tailwind CSS',
    about: 'The palettes, spacing, corners and text sizes of Tailwind',
    colors: ['#f8fafc', '#3b82f6', '#22c55e', '#0f172a'],
    make: () =>
      start('Tailwind', {
        color: [
          'Colors',
          {
            white: '#ffffff',
            black: '#000000',
            ...ramp('slate', 'f8fafc f1f5f9 e2e8f0 cbd5e1 94a3b8 64748b 475569 334155 1e293b 0f172a 020617'),
            ...ramp('neutral', 'fafafa f5f5f5 e5e5e5 d4d4d4 a3a3a3 737373 525252 404040 262626 171717 0a0a0a'),
            ...ramp('red', 'fef2f2 fee2e2 fecaca fca5a5 f87171 ef4444 dc2626 b91c1c 991b1b 7f1d1d 450a0a'),
            ...ramp('amber', 'fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03'),
            ...ramp('green', 'f0fdf4 dcfce7 bbf7d0 86efac 4ade80 22c55e 16a34a 15803d 166534 14532d 052e16'),
            ...ramp('blue', 'eff6ff dbeafe bfdbfe 93c5fd 60a5fa 3b82f6 2563eb 1d4ed8 1e40af 1e3a8a 172554'),
            ...ramp('indigo', 'eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b'),
            ...ramp('pink', 'fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724'),
          },
        ],
        spacing: ['Dimensions', space],
        rounded: ['Dimensions', { sm: 2, md: 6, lg: 8, xl: 12, '2xl': 16, '3xl': 24, full: 9999 }],
        text: ['Dimensions', { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 30, '4xl': 36, '5xl': 48, '6xl': 60, '7xl': 72 }],
        weight: ['Font weight', { normal: 400, medium: 500, semibold: 600, bold: 700 }],
      }),
  },
  {
    name: 'shadcn/ui',
    about: 'The roles its components use, neutral, in light and dark',
    colors: ['#ffffff', '#f5f5f5', '#737373', '#171717'],
    make: () =>
      start('shadcn', {
        color: [
          'Colors',
          {
            background: ['#ffffff', '#0a0a0a'],
            foreground: ['#0a0a0a', '#fafafa'],
            card: ['#ffffff', '#171717'],
            'card-foreground': ['#0a0a0a', '#fafafa'],
            popover: ['#ffffff', '#171717'],
            'popover-foreground': ['#0a0a0a', '#fafafa'],
            primary: ['#171717', '#e5e5e5'],
            'primary-foreground': ['#fafafa', '#171717'],
            secondary: ['#f5f5f5', '#262626'],
            'secondary-foreground': ['#171717', '#fafafa'],
            muted: ['#f5f5f5', '#262626'],
            'muted-foreground': ['#737373', '#a1a1a1'],
            accent: ['#f5f5f5', '#262626'],
            'accent-foreground': ['#171717', '#fafafa'],
            destructive: ['#e7000b', '#ff6467'],
            border: ['#e5e5e5', '#282828'],
            input: ['#e5e5e5', '#343434'],
            ring: ['#a1a1a1', '#737373'],
          },
        ],
        radius: ['Dimensions', { sm: 6, md: 8, lg: 10, xl: 14 }],
        spacing: ['Dimensions', space],
      }),
  },
]
