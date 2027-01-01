import { faceOf, familyOf, fontLink, ownFontCSS } from './fonts'
import { related } from './gestures'
import type { Asset, Placement, Token } from './model'
import { baseColor, paints, stopsOf } from './paint'
import { looksOf } from './rich-text'
import { boundTokens, cssVars, fields, readField, tokenCSS, type TokenField } from './tokens'

// What someone who writes a design as code would otherwise guess: its variables,
// text styles, icons and pictures, and the values that have no name yet.
type Group = 'colors' | 'textSizes' | 'corners' | 'spacing'
const groupOf = (key: TokenField): Group | undefined =>
  fields[key].kind === 'Colors'
    ? 'colors'
    : key === 'size'
      ? 'textSizes'
      : key.startsWith('radius')
        ? 'corners'
        : /^(gap|rowGap|p[xytrbl])$/.test(key)
          ? 'spacing'
          : undefined
const keys = Object.keys(fields) as TokenField[]
const round = (v: number) => Math.round(v * 100) / 100

export function handoff(all: Placement[], ids: string[], tokens: Token[] = [], assets: Asset[] = []) {
  const hidden = new Set(related(all, all.filter((i) => i.hidden).map((i) => i.id)).map((i) => i.id))
  const layers = related(all, ids).filter((i) => !hidden.has(i.id))
  const names = cssVars(tokens)
  const known = new Map(tokens.map((t) => [t.id, t]))
  const uses = new Map<string, number>()
  const follow = (id: string) => {
    const t = known.get(id)
    if (!t) return
    uses.set(id, (uses.get(id) || 0) + 1)
  }
  for (const i of layers) boundTokens(i).forEach(follow)
  // Variables behind other variables are needed too.
  for (const id of [...uses.keys()])
    for (let t = known.get(id); t?.alias && known.has(t.alias); t = known.get(t.alias))
      if (!uses.has(t.alias)) uses.set(t.alias, 0)

  // A value that a variable of the same sort already has belongs to it.
  const sorts = new Map<string, Set<Group>>()
  for (const i of all)
    for (const [key, id] of Object.entries(i.tokens || {})) {
      const group = groupOf(key as TokenField)
      if (group) sorts.set(id, (sorts.get(id) ?? new Set()).add(group))
    }
  const loose: Record<Group, Map<string, number>> = { colors: new Map(), textSizes: new Map(), corners: new Map(), spacing: new Map() }
  const add = (group: Group, value: unknown) => {
    if (typeof value === 'number' ? value > 0 : typeof value === 'string' && value) {
      const text = typeof value === 'number' ? round(value) + 'px' : String(value).toLowerCase()
      loose[group].set(text, (loose[group].get(text) || 0) + 1)
    }
  }
  for (const i of layers) {
    const g = i.graphic
    for (const key of keys) {
      const group = groupOf(key)
      if (!group || i.tokens?.[key]) continue
      if (key === 'fill' && (!g || g.noFill || paints(g).length || !baseColor(g))) continue
      if (key === 'size' && g?.type !== 'Text') continue
      // The gap says nothing without a row or column.
      if (group === 'spacing' && (!i.presentation?.flow || i.presentation.flow === 'Freeform') && key.toLowerCase().includes('gap')) continue
      add(group, readField(i, key))
    }
    for (const p of g ? paints(g) : []) stopsOf(p).forEach((s) => add('colors', s.color))
  }
  const same = (group: Group, value: string) => {
    const found = tokens.filter((t) => tokenCSS(t).toLowerCase() === value && (sorts.get(t.id)?.has(group) || (group === 'colors' && t.kind === 'Colors')))
    // Two names for one value, such as text and accent. The place decides.
    return found.length ? found.map((t) => names.get(t.id)) : undefined
  }
  const values = (group: Group) =>
    [...loose[group]]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([value, count]) => ({ value, uses: count, sameAs: same(group, value) }))

  const styles = new Map<string, { font: string; size: string; weight: number; italic?: true; lineHeight: number; letterSpacing: string; uses: number; example: string; variables?: Record<string, string> }>()
  for (const i of layers) {
    if (i.graphic?.type !== 'Text' || !i.graphic.content.trim()) continue
    const own = Object.fromEntries(
      (['family', 'size', 'weight', 'leading', 'tracking'] as const).flatMap((k) => {
        const name = names.get(i.tokens?.[k] ?? '')
        return name ? [[k, name]] : []
      }),
    )
    looksOf(i.graphic).forEach((look, n) => {
      const style = {
        font: familyOf(look),
        size: round(look.size) + 'px',
        weight: faceOf(look)?.weight ?? look.weight,
        ...(look.italic ? { italic: true as const } : {}),
        lineHeight: round(look.leading),
        letterSpacing: round(look.tracking) + 'px',
        // A part with a look of its own does not follow all of these.
        ...(!n && Object.keys(own).length ? { variables: own } : {}),
      }
      const key = JSON.stringify(style)
      const found = styles.get(key)
      if (found) found.uses++
      else styles.set(key, { ...style, uses: 1, example: i.graphic!.content.trim().slice(0, 40) })
    })
  }

  // Icons and pictures by what they show, not by how often.
  const media = new Map<string, { asset: Asset; layers: Placement[] }>()
  for (const i of layers) {
    const asset = i.graphic ? undefined : assets.find((a) => a.id === i.asset && !a.deleted)
    if (!asset) continue
    const key = asset.id + (i.pin ?? '')
    media.set(key, { asset, layers: [...(media.get(key)?.layers ?? []), i] })
  }
  const line = (t: Token) => '  ' + names.get(t.id) + ': ' + (t.alias && known.has(t.alias) ? 'var(' + names.get(t.alias) + ')' : tokenCSS(t)) + ';'
  const used = tokens.filter((t) => uses.has(t.id)),
    rest = tokens.filter((t) => !uses.has(t.id))
  return {
    layers,
    stylesheet: tokens.length
      ? ':root {\n' + [...used.map(line), ...(rest.length ? ['  /* In the file, not on these screens */', ...rest.map(line)] : [])].join('\n') + '\n}'
      : '',
    variables: used.map((t) => ({ name: t.name, cssVar: 'var(' + names.get(t.id) + ')', uses: uses.get(t.id) || undefined })),
    loose: { colors: values('colors'), textSizes: values('textSizes'), corners: values('corners'), spacing: values('spacing') },
    fonts: { stylesheet: fontLink(layers) || undefined, own: ownFontCSS(layers).join('\n') || undefined, families: [...new Set([...styles.values()].map((s) => s.font))] },
    textStyles: [...styles.values()].sort((a, b) => parseFloat(b.size) - parseFloat(a.size)).slice(0, 40),
    media: [...media.values()],
  }
}
