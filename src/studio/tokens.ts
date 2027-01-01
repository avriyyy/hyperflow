import { ancestors, frameLookup } from './gestures'
import { cornerKeys } from './paint'
import type {
  Board,
  Graphic,
  Placement,
  Span,
  Theme,
  Token,
  TokenKind,
  VariantAxis,
  VariantStyle,
} from './model'

// A bound layer stores the resolved value next to the variable id. Rendering,
// export and previews only read the value; changing a variable rewrites it.
type Styled = Pick<VariantStyle, 'graphic' | 'presentation' | 'w' | 'h'>
type Bound = Styled & { tokens?: Record<string, string> }
type Field = {
  kind: TokenKind
  min?: number
  max?: number
  in: 'graphic' | 'presentation' | 'box'
}
const graphic = (kind: TokenKind, min?: number, max?: number): Field => ({
  kind,
  min,
  max,
  in: 'graphic',
})
const space: Field = {
  kind: 'Dimensions',
  min: 0,
  max: 3000,
  in: 'presentation',
}
const box: Field = { kind: 'Dimensions', min: 2, max: 3000, in: 'box' }
export const fields = {
  fill: graphic('Colors'),
  background: graphic('Colors'),
  'Border.color': graphic('Colors'),
  'Outline.color': graphic('Colors'),
  'Shadow.color': graphic('Colors'),
  tint: { kind: 'Colors', in: 'presentation' },
  radius: graphic('Dimensions', 0, 1500),
  radiusTL: graphic('Dimensions', 0, 1500),
  radiusTR: graphic('Dimensions', 0, 1500),
  radiusBR: graphic('Dimensions', 0, 1500),
  radiusBL: graphic('Dimensions', 0, 1500),
  size: graphic('Dimensions', 6, 240),
  tracking: graphic('Dimensions', -100, 500),
  backdropBlur: graphic('Dimensions', 0, 100),
  'Border.amount': graphic('Dimensions', 0, 80),
  'Outline.amount': graphic('Dimensions', 0, 80),
  'Shadow.amount': graphic('Dimensions', 0, 80),
  'Filters.amount': graphic('Dimensions', 0, 80),
  leading: graphic('Numbers', 0.5, 8),
  opacity: graphic('Numbers', 0, 1),
  family: graphic('Font family'),
  weight: graphic('Font weight', 100, 900),
  gap: space,
  rowGap: space,
  px: space,
  py: space,
  mx: space,
  my: space,
  pt: space,
  pr: space,
  pb: space,
  pl: space,
  alpha: { kind: 'Numbers', min: 0, max: 1, in: 'presentation' },
  stroke: { kind: 'Dimensions', min: 0, max: 12, in: 'presentation' },
  w: box,
  h: box,
} satisfies Record<string, Field>
export type TokenField = keyof typeof fields
export const tokenFields = Object.keys(fields) as [TokenField, ...TokenField[]]
// What part of a text can take from a variable.
export const spanFields = ['fill', 'size', 'tracking', 'leading', 'family', 'weight'] as const
export const tokenKinds = [
  'Colors',
  'Dimensions',
  'Numbers',
  'Font family',
  'Font weight',
] as const
// The property a variable is applied to when it is picked from the panel.
export function mainField(kind: TokenKind, i: Placement) {
  if (kind === 'Dimensions') return 'w'
  if (!i.graphic)
    return kind === 'Colors' ? 'tint' : kind === 'Numbers' ? 'alpha' : undefined
  if (kind === 'Colors') return 'fill'
  if (kind === 'Numbers') return 'opacity'
  return kind === 'Font family' ? 'family' : 'weight'
}
const isField = (key: string): key is TokenField => Object.hasOwn(fields, key)

export function tokenValue(key: TokenField, token: Token) {
  const field: Field = fields[key]
  if (field.min === undefined) return token.value
  return Math.min(field.max!, Math.max(field.min, Number(token.value)))
}
export function readField(i: Styled, key: TokenField) {
  const [name, part] = key.split('.')
  if (part)
    return i.graphic?.effects?.[
      name as keyof NonNullable<Graphic['effects']>
    ]?.[part as 'color' | 'amount']
  const source =
    fields[key].in === 'box' ? i : (i[fields[key].in as 'graphic'] ?? {})
  return (source as Record<string, unknown>)[key]
}
export function writeField<T extends Styled>(
  i: T,
  key: TokenField,
  value: string | number,
): T {
  const [name, part] = key.split('.')
  if (part) {
    const effects = i.graphic?.effects
    const effect = effects?.[name as keyof typeof effects]
    // An effect that was removed cannot come back through its variable.
    if (!effect) return i
    return {
      ...i,
      graphic: {
        ...i.graphic,
        effects: {
          ...effects,
          [name]: { ...(effect as object), [part]: value },
        },
      },
    }
  }
  if (fields[key].in === 'box') return { ...i, [key]: value }
  if (fields[key].in === 'graphic')
    return i.graphic ? { ...i, graphic: { ...i.graphic, [key]: value } } : i
  return { ...i, presentation: { ...i.presentation, [key]: value } }
}
const equal = (a: unknown, b: unknown) =>
  typeof a === 'string' && typeof b === 'string'
    ? a.toLowerCase() === b.toLowerCase()
    : a === b

export function cleanBindings(tokens?: Record<string, string | undefined>) {
  const kept = Object.entries(tokens || {}).filter(
    (entry): entry is [string, string] => !!entry[1],
  )
  return kept.length ? Object.fromEntries(kept) : undefined
}
// Values that would hide the property being connected.
const overrides: Partial<Record<TokenField, readonly string[]>> = {
  radius: cornerKeys,
  px: ['pl', 'pr'],
  py: ['pt', 'pb'],
  fill: ['noFill'],
}
export function clearOverrides(i: Placement, key: TokenField): Placement {
  const keys = overrides[key]
  const part = fields[key].in as 'graphic' | 'presentation'
  if (!keys?.some((k) => i[part] && k in i[part])) return i
  const drop = (value: object = {}) =>
    Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k)))
  return {
    ...i,
    [part]: drop(i[part]),
    tokens: cleanBindings(drop(i.tokens)),
  }
}
export function bind(
  item: Placement,
  key: TokenField,
  token?: Token,
): Placement {
  const i = token ? clearOverrides(item, key) : item
  const next = token ? writeField(i, key, tokenValue(key, token)) : i
  const sized =
    token && (key === 'w' || key === 'h')
      ? {
          ...next,
          presentation: {
            ...next.presentation,
            [key === 'w' ? 'width' : 'height']: {
              ...next.presentation?.[key === 'w' ? 'width' : 'height'],
              mode: 'Fixed' as const,
            },
          },
        }
      : next
  return {
    ...sized,
    tokens: cleanBindings({ ...i.tokens, [key]: token?.id }),
  }
}

// Parts of a text can follow variables too. Untouched layers stay the same.
function mapSpans<T extends Styled>(i: T, change: (s: Span) => Span): T {
  const spans = i.graphic?.spans
  if (!spans?.some((s) => s.tokens)) return i
  const next = spans.map((s) => (s.tokens ? change(s) : s))
  return next.every((s, k) => s === spans[k])
    ? i
    : { ...i, graphic: { ...i.graphic, spans: next } }
}
const spanTokens = (i: Styled) =>
  (i.graphic?.spans || []).flatMap((s) => Object.values(s.tokens || {}))

const known = (key: string, token?: Token): key is TokenField =>
  !!token && isField(key) && fields[key].kind === token.kind

// Ids without a variable are left alone here and dropped by settleTokens.
function applyTo<T extends Bound>(
  i: T,
  byId: Map<string, Token>,
  inherited?: Record<string, string>,
): T {
  let next = i
  for (const [key, id] of Object.entries({ ...inherited, ...i.tokens })) {
    const token = byId.get(id)
    if (!token || !known(key, token)) continue
    const saved = readField(next, key)
    // An edit that inherits its binding only stores the fields it changes.
    if (!i.tokens?.[key] && saved === undefined) continue
    const value = tokenValue(key, token)
    if (!equal(saved, value)) next = writeField(next, key, value)
  }
  return mapSpans(next, (s) => {
    let span = s
    for (const [key, id] of Object.entries(s.tokens!)) {
      const token = byId.get(id)
      if (!token || !known(key, token)) continue
      const value = tokenValue(key, token)
      if (!equal(span[key as 'fill'], value)) span = { ...span, [key]: value }
    }
    return span
  })
}
// Visit the styles saved for each variant without changing untouched objects.
function mapVariants(
  i: Placement,
  visit: (
    style: VariantStyle,
    base?: VariantStyle,
    isEdit?: boolean,
  ) => VariantStyle,
): Placement {
  const each = (styles: Record<string, VariantStyle>, isEdit: boolean) => {
    let changed = false
    const next = Object.fromEntries(
      Object.entries(styles).map(([id, style]) => {
        const value = visit(style, i.variantBase?.[id], isEdit)
        changed ||= value !== style
        return [id, value]
      }),
    )
    return changed ? next : styles
  }
  let next = i
  if (i.variantBase) {
    const variantBase = each(i.variantBase, false)
    if (variantBase !== i.variantBase) next = { ...next, variantBase }
  }
  if (i.variants) {
    let changed = false
    const variants = i.variants.map((axis): VariantAxis => ({
      ...axis,
      values: axis.values.map((v) => {
        const edits = each(v.edits, true)
        changed ||= edits !== v.edits
        return edits === v.edits ? v : { ...v, edits }
      }),
    }))
    if (changed) next = { ...next, variants }
  }
  return next
}
const mapItems = (items: Placement[], change: (i: Placement) => Placement) => {
  let changed = false
  const list = items.map((i) => {
    const next = change(i)
    changed ||= next !== i
    return next
  })
  return changed ? list : items
}
type Raw = Pick<Token, 'value' | 'alias'>
// Follows a variable to the one that has the value, in the first of the given
// themes that says something about it.
function follow(t: Token, byId: Map<string, Token>, themes: string[]): string {
  const raw = (v: Token): Raw => {
    const id = v.modes && themes.find((id) => v.modes![id])
    return id ? v.modes![id] : v
  }
  let end = raw(t),
    kind = t.kind
  const seen = new Set([t.id])
  while (end.alias) {
    const target = byId.get(end.alias)
    if (!target || target.kind !== kind) throw Error(t.name + ' points to a token that is not there.')
    if (seen.has(target.id)) throw Error(t.name + ' points back to itself.')
    seen.add(target.id)
    end = raw(target)
  }
  return end.value
}
// The variables as they are in these themes, nearest first.
export function inThemes(tokens: Token[], themes: string[]): Token[] {
  const byId = new Map(tokens.map((t) => [t.id, t]))
  return tokens.map((t) => {
    const value = follow(t, byId, themes)
    return value === t.value ? t : { ...t, value }
  })
}
// Layers inside a frame with its own theme read the variables of that theme.
function scopes(items: Placement[], tokens: Token[]) {
  const file = new Map(tokens.map((t) => [t.id, t]))
  if (!items.some((i) => i.theme)) return () => file
  const parent = frameLookup(items)
  const known = new Map<string, Map<string, Token>>()
  return (i: Placement) => {
    const themes = [i, ...ancestors(i, items, parent).reverse()].flatMap((v) => v.theme ?? [])
    if (!themes.length) return file
    const key = themes.join()
    if (!known.has(key)) known.set(key, new Map(inThemes(tokens, themes).map((t) => [t.id, t])))
    return known.get(key)!
  }
}
export const groupsOf = (themes: Theme[] = []) =>
  [...new Set(themes.map((t) => t.group ?? ''))].map((name) => ({ name, themes: themes.filter((t) => (t.group ?? '') === name) }))
export const activeThemes = (themes: Theme[] = []) => groupsOf(themes).map((g) => g.themes.find((t) => t.on) ?? g.themes[0])
// Turns one theme on. The others of its group go off.
export const turnOn = (themes: Theme[], id: string) => {
  const group = themes.find((t) => t.id === id)?.group ?? ''
  return themes.map((t): Theme => ((t.group ?? '') !== group ? t : { ...t, on: t.id === id || undefined }))
}
// Values as the themes in use have them. Used after another theme was turned on.
export function wear(tokens: Token[], themes: Theme[]): Token[] {
  const on = activeThemes(themes).map((t) => t.id)
  return resolveTokens(
    tokens.map((t) => {
      const id = t.modes && on.find((id) => t.modes![id])
      if (!id) return t
      const { alias: _, ...rest } = t
      return { ...rest, ...t.modes![id] }
    }),
  )
}
// Gives a variable a value of its own in one theme. The others of the group keep
// what it had until now.
export function setMode(t: Token, themes: Theme[], id: string, to: Raw): Token {
  const theme = themes.find((v) => v.id === id)
  if (!theme) return t
  const group = themes.filter((v) => (v.group ?? '') === (theme.group ?? '')),
    raw = (v: Raw): Raw => ({ value: v.value, ...(v.alias ? { alias: v.alias } : {}) })
  const modes = { ...Object.fromEntries(group.map((v) => [v.id, t.modes?.[v.id] ?? raw(t)])), [id]: raw(to) }
  const { alias: _, ...rest } = t
  const on = activeThemes(group)[0]
  return { ...rest, ...raw(on.id === id ? to : t), modes }
}
// The other way round: what was edited belongs to the theme in use. Themes that
// are gone take their values with them.
export function keepModes(tokens: Token[], themes: Theme[] = []): Token[] {
  const on = new Set(activeThemes(themes).map((t) => t.id)),
    known = new Set(themes.map((t) => t.id))
  return tokens.map((t) => {
    if (!t.modes) return t
    const modes = Object.fromEntries(
      Object.entries(t.modes)
        .filter(([id]) => known.has(id))
        .map(([id, v]) => [id, on.has(id) ? { value: t.value, ...(t.alias ? { alias: t.alias } : {}) } : v]),
    )
    const { modes: _, ...rest } = t
    return Object.keys(modes).length ? { ...rest, modes } : rest
  })
}
// Write current values into every bound property, including saved variants.
export function applyTokens(items: Placement[], tokens: Token[] = []) {
  if (!tokens.length) return items
  const valuesFor = scopes(items, tokens)
  return mapItems(items, (i) => {
    const byId = valuesFor(i)
    return mapVariants(applyTo(i, byId), (style, base, isEdit) =>
      applyTo(style, byId, isEdit ? base?.tokens : undefined),
    )
  })
}
// A property edited by hand no longer matches its variable, so it is detached.
// Pages that are not open keep ids of deleted variables, which lets an undo of
// that deletion connect them again.
export function settleTokens(
  items: Placement[],
  tokens: Token[] = [],
  keepMissing = false,
) {
  const byId = new Map(tokens.map((t) => [t.id, t]))
  const alive = (key: string, id: string) =>
    known(key, byId.get(id)) || (keepMissing && !byId.has(id))
  // The value of a variable in any theme is no edit by hand. A layer that moved
  // into a frame with another theme takes the value it has there.
  const ids = [...new Set(tokens.flatMap((t) => Object.keys(t.modes ?? {})))]
  if (ids.length) {
    const lists = ids.map((id) => new Map(inThemes(tokens, [id]).map((t) => [t.id, t]))),
      valuesFor = scopes(items, tokens)
    const wears = <T extends Styled>(i: T, bound: Record<string, string> | undefined, here: Map<string, Token>): T => {
      let next = i
      for (const [key, id] of Object.entries(bound ?? {})) {
        const token = here.get(id)
        if (!token || !known(key, token)) continue
        const value = tokenValue(key, token),
          saved = readField(i, key)
        if (!equal(saved, value) && [byId, ...lists].some((l) => equal(saved, tokenValue(key, l.get(id)!)))) next = writeField(next, key, value)
      }
      return next
    }
    items = mapItems(items, (i) => {
      const here = valuesFor(i)
      return mapSpans(wears(i, i.tokens, here), (s) => {
        const look = wears({ graphic: s } as unknown as Styled, s.tokens, here).graphic as unknown as Span
        return look
      })
    })
  }
  const valuesFor = scopes(items, tokens)
  return mapItems(items, (i) => {
    const here = valuesFor(i)
    let next = i
    if (i.tokens) {
      const kept = Object.entries(i.tokens).filter(
        ([key, id]) =>
          alive(key, id) &&
          (!byId.has(id) ||
            equal(
              readField(i, key as TokenField),
              tokenValue(key as TokenField, here.get(id)!),
            )),
      )
      if (kept.length !== Object.keys(i.tokens).length)
        next = {
          ...i,
          tokens: kept.length ? Object.fromEntries(kept) : undefined,
        }
    }
    const settled = (style: VariantStyle | Placement, strict: boolean) =>
      mapSpans(style, (s) => {
        const kept = Object.entries(s.tokens!).filter(
          ([key, id]) =>
            alive(key, id) &&
            (!strict ||
              !byId.has(id) ||
              equal(s[key as 'fill'], tokenValue(key as TokenField, here.get(id)!))),
        )
        if (kept.length === Object.keys(s.tokens!).length) return s
        const { tokens: _, ...rest } = s
        return kept.length ? { ...rest, tokens: Object.fromEntries(kept) } : rest
      })
    next = settled(next, true) as Placement
    return mapVariants(next, (old, _, isEdit) => {
      const style = settled(old, false) as VariantStyle
      const entries = Object.entries(style.tokens || {})
      if (entries.every(([key, id]) => (isEdit && !id) || alive(key, id)))
        return style
      // An empty id says that this variant is not bound.
      const tokens = Object.fromEntries(
        entries.flatMap(([key, id]) =>
          alive(key, id) ? [[key, id]] : isEdit ? [[key, '']] : [],
        ),
      )
      return { ...style, tokens }
    })
  })
}

export function validToken(kind: TokenKind, value: string) {
  if (kind === 'Colors') return /^#[0-9a-f]{6}$/i.test(value)
  if (kind === 'Font family') return !!value.trim() && value.length <= 100
  return value.trim() !== '' && Number.isFinite(Number(value))
}
// Resolve aliases and reject lists that cannot be displayed consistently.
export function resolveTokens(tokens: Token[]): Token[] {
  const byId = new Map(tokens.map((t) => [t.id, t]))
  if (byId.size !== tokens.length) throw Error('Two tokens are the same.')
  const names = new Set<string>()
  for (const t of tokens) {
    if (names.has(t.name)) throw Error(t.name + ' already exists.')
    names.add(t.name)
  }
  return tokens.map((t) => {
    const settled = (themes: string[], alias?: string) => {
      const value = follow(t, byId, themes)
      if (!validToken(t.kind, value)) throw Error('Invalid value for ' + t.name + '.')
      return { value, ...(alias ? { alias } : {}) }
    }
    const { alias, modes, ...rest } = t
    return {
      ...rest,
      ...settled([], alias),
      ...(modes ? { modes: Object.fromEntries(Object.entries(modes).map(([id, v]) => [id, settled([id], v.alias)])) } : {}),
    }
  })
}
// Variables that pointed at a deleted one keep its last value.
export function removeTokens(tokens: Token[], ids: string[]) {
  return resolveTokens(
    tokens
      .filter((t) => !ids.includes(t.id))
      .map((t) => {
        const free = <T extends Raw>(v: T): T => {
          if (!v.alias || !ids.includes(v.alias)) return v
          const { alias: _, ...rest } = v
          return rest as T
        }
        const own = free(t)
        return own.modes ? { ...own, modes: Object.fromEntries(Object.entries(own.modes).map(([id, v]) => [id, free(v)])) } : own
      }),
  )
}
export function affectedTokens(tokens: Token[], id: string) {
  const found = new Set([id])
  for (let size = 0; size !== found.size;) {
    size = found.size
    for (const t of tokens)
      if ([t, ...Object.values(t.modes ?? {})].some((v) => v.alias && found.has(v.alias))) found.add(t.id)
  }
  return found
}
// Every variable a layer follows, also through a part of its text.
export const boundTokens = (i: Placement) => [
  ...Object.values(i.tokens || {}),
  ...spanTokens(i),
]
export const usesToken = (i: Placement, ids: Set<string>) => {
  const has = (tokens?: Record<string, string>) =>
    Object.values(tokens || {}).some((id) => ids.has(id))
  const any = (s: Styled & { tokens?: Record<string, string> }) =>
    has(s.tokens) || spanTokens(s).some((id) => ids.has(id))
  return (
    any(i) ||
    Object.values(i.variantBase || {}).some(any) ||
    !!i.variants?.some((a) =>
      a.values.some((v) => Object.values(v.edits).some(any)),
    )
  )
}
// Combine changes made to different variables. Null means the same one changed.
export function mergeTokens(
  base: Token[] = [],
  local: Token[] = [],
  remote: Token[] = [],
) {
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b)
  const find = (list: Token[], id: string) => list.find((t) => t.id === id)
  const merged: Token[] = []
  for (const id of new Set([...remote, ...local].map((t) => t.id))) {
    const a = find(base, id),
      b = find(local, id),
      c = find(remote, id)
    const value = same(b, a) ? c : same(c, a) || same(b, c) ? b : null
    if (value === null) return null
    if (value) merged.push(value)
  }
  try {
    return resolveTokens(merged)
  } catch {
    return null
  }
}
const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'variable'
// "Brand/Primary" becomes --brand-primary. Clashing names get a number.
export function cssVars(tokens: Token[] = []) {
  const used = new Set<string>()
  return new Map(
    tokens.map((t) => {
      const stem = '--' + slug(t.name)
      let name = stem
      for (let n = 2; used.has(name); n++) name = stem + '-' + n
      used.add(name)
      return [t.id, name]
    }),
  )
}
// Variables belong to the file. The canvas edits them together with its page so
// one save and one undo step cover both. Identity stays stable per page.
const attached = new WeakMap<Board, { tokens?: Token[]; themes?: Theme[]; board: Board }>()
export function withTokens(board: Board, tokens?: Token[], themes?: Theme[]) {
  const saved = attached.get(board)
  if (saved && saved.tokens === tokens && saved.themes === themes) return saved.board
  const value: Board = { ...board, tokens: tokens || [], themes: themes || [] }
  attached.set(board, { tokens, themes, board: value })
  return value
}
// What a variable is worth in CSS. A length has its unit, a font its way out.
export const tokenCSS = (t: Pick<Token, 'kind' | 'value'>) => {
  if (t.kind === 'Dimensions') return t.value + 'px'
  if (t.kind !== 'Font family') return t.value
  const own = t.value.replace(/['"]/g, '')
  return /,|^(monospace|serif|sans-serif|cursive|system-ui|ui-[a-z-]+)$/.test(own) ? t.value : "'" + own + "', sans-serif"
}
