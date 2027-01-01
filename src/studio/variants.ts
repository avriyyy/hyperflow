import type { Placement, VariantStyle, VariantAxis } from './model'
import { related } from './gestures'
import { cleanBindings, readField, writeField, type TokenField } from './tokens'

type Choices = Record<string, string>
export function normalize(axes: VariantAxis[] = [], choices: Choices = {}) {
  return Object.fromEntries(
    axes.map((a) => [
      a.id,
      a.values.find((v) => v.id === choices[a.id])?.id ?? a.values[0].id,
    ]),
  )
}
function style(i: Placement): VariantStyle {
  const graphic = { ...i.graphic }
  delete graphic.type
  delete graphic.name
  return {
    graphic,
    tokens: i.tokens ?? {},
    presentation: i.presentation,
    w: i.w,
    h: i.h,
    hidden: !!i.hidden,
  }
}
function delta<T extends object>(a: T, b: T) {
  return Object.fromEntries(
    Object.entries(b).filter(
      ([k, v]) => JSON.stringify(v) !== JSON.stringify(a[k as keyof T]),
    ),
  )
}
const present = (s: VariantStyle, path: string) => {
  const [part, key] = path.split('.') as ['graphic' | 'presentation', string]
  return (s[part] as Record<string, unknown> | undefined)?.[key] !== undefined
}
// Keys the base has and the edited style lacks.
function removed(a: VariantStyle, b: VariantStyle) {
  return (['graphic', 'presentation'] as const).flatMap((part) =>
    Object.keys(a[part] || {})
      .map((key) => part + '.' + key)
      .filter((path) => present(a, path) && !present(b, path)),
  )
}
function without<T extends object>(value: T, part: string, unset?: string[]) {
  if (!unset?.length) return value
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !unset.includes(part + '.' + key)),
  ) as T
}
function merge(a: VariantStyle, b: VariantStyle): VariantStyle {
  const unset = [
    ...new Set([
      ...(a.unset || []).filter((path) => !present(b, path)),
      ...(b.unset || []),
    ]),
  ]
  const base = { ...without(a.graphic || {}, 'graphic', b.unset) }
  // Styles of parts belong to the text they were made for.
  if (b.graphic?.content !== undefined) delete base.spans
  return {
    ...a,
    ...b,
    unset: unset.length ? unset : undefined,
    graphic: { ...base, ...b.graphic },
    ...(a.tokens || b.tokens ? { tokens: { ...a.tokens, ...b.tokens } } : {}),
    presentation: {
      ...without(a.presentation || {}, 'presentation', b.unset),
      ...b.presentation,
    },
  }
}
export function resolveLayer(
  i: Placement,
  main: Placement,
  choices: Choices = {},
) {
  const base = main.variantBase?.[i.id]
  if (!base) return i
  let { unset: _, ...s } = base
  for (const axis of main.variants || []) {
    const option =
      axis.values.find((v) => v.id === choices[axis.id]) ?? axis.values[0]
    if (option.edits[i.id]) ({ unset: _, ...s } = merge(s, option.edits[i.id]))
  }
  return {
    ...i,
    ...s,
    tokens: s.tokens ? cleanBindings(s.tokens) : i.tokens,
    presentation: s.presentation,
    graphic: i.graphic
      ? ({
          type: i.graphic.type,
          name: i.graphic.name,
          ...s.graphic,
        } as NonNullable<Placement['graphic']>)
      : undefined,
  }
}
// A main displays one combination. Store changes against the last selected
// non-default axis so unrelated axes can be combined independently.
export function recordVariants(before: Placement[], items: Placement[]) {
  for (const root of before) {
    if (!root.component || !root.variants?.length) continue
    const current = items.find((i) => i.id === root.id)
    if (
      !current?.component ||
      current.variants !== root.variants ||
      current.choices !== root.choices
    )
      continue
    const axis = Object.keys(root.choices || {})
      .reverse()
      .map((id) => root.variants!.find((a) => a.id === id))
      .find((a) => a && a.values[0].id !== root.choices![a.id])
    const base = { ...root.variantBase }
    const target = axis?.values.find((v) => v.id === root.choices![axis.id])
    const edits = { ...target?.edits }
    let changed = false
    for (const i of related(before, [root.id])) {
      const next = items.find((n) => n.id === i.id)
      if (!next || next === i) continue
      const a = style(i),
        b = style(next)
      if (JSON.stringify(a) === JSON.stringify(b)) continue
      changed = true
      if (!target) {
        base[i.id] = b
        continue
      }
      base[i.id] ??= a
      let diff: VariantStyle = {
        ...delta(a, b),
        unset: removed(a, b),
        graphic: delta(a.graphic || {}, b.graphic || {}),
        presentation: delta(a.presentation || {}, b.presentation || {}),
        // An empty id records that this variant dropped the binding.
        tokens: delta(a.tokens || {}, {
          ...Object.fromEntries(
            Object.keys(a.tokens || {}).map((key) => [key, '']),
          ),
          ...b.tokens,
        }),
      }
      if (diff.graphic!.content !== undefined && b.graphic!.spans)
        diff.graphic!.spans = b.graphic!.spans
      // Keep the last value here when the base later follows its variable.
      for (const [key, id] of Object.entries(diff.tokens!)) {
        const value = readField(b, key as TokenField)
        if (!id && value !== undefined)
          diff = writeField(diff, key as TokenField, value as string | number)
      }
      edits[i.id] = merge(edits[i.id] || {}, diff)
    }
    if (changed)
      items = items.map((i) =>
        i !== current
          ? i
          : {
              ...i,
              variantBase: base,
              variants: root.variants!.map((a) =>
                a !== axis
                  ? a
                  : {
                      ...a,
                      values: a.values.map((v) =>
                        v === target ? { ...v, edits } : v,
                      ),
                    },
              ),
            },
      )
  }
  return items
}
export function previewVariant(
  items: Placement[],
  main: Placement,
  variants: VariantAxis[],
  choices: Choices,
) {
  const tree = related(items, [main.id])
  const updated = { ...main, variants, choices }
  return items.map((i) =>
    tree.includes(i)
      ? resolveLayer(i === main ? updated : i, updated, choices)
      : i,
  )
}
