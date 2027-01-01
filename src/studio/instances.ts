import { normalize, resolveLayer } from './variants'
import type { Graphic, Placement, Board } from './model'
import { inheritText } from './rich-text'
import { parentOf, related } from './gestures'
import { cleanBindings } from './tokens'

export function instantiate(
  page: Board,
  main: Placement,
  at: { x: number; y: number },
  rootId = crypto.randomUUID() as string,
) {
  const tree = related(page.items, [main.id])
  const ids = new Map(
    tree.map((i) => [i.id, i.id === main.id ? rootId : crypto.randomUUID()]),
  )
  const groups = new Map(
    tree.filter((i) => i.group).map((i) => [i.group, crypto.randomUUID()]),
  )
  return tree.map((i): Placement => ({
    ...i,
    id: ids.get(i.id)!,
    x: i.x + at.x - main.x,
    y: i.y + at.y - main.y,
    group: groups.get(i.group),
    parentFrame: ids.get(parentOf(i, page.items)?.id || ''),
    explicitParent: true,
    component: false,
    variants: undefined,
    variantBase: undefined,
    choices: i === main ? normalize(main.variants, main.choices) : undefined,
    instanceOf: i.id === main.id ? main.id : undefined,
    sourceLayer: i.id,
    ...(i.id === main.id ? { locked: false, hidden: false } : {}),
  }))
}

export function detach(items: Placement[], roots: string[]) {
  const tree = new Set(related(items, roots))
  return items.map((i) =>
    tree.has(i)
      ? {
          ...i,
          instanceOf: undefined,
          sourceLayer: undefined,
          choices: undefined,
        }
      : i,
  )
}

// Apply only fields that still match the previous main. Local edits stay local.
function inherit<T extends object>(old: T, next: T, copy: T) {
  const result = { ...copy }
  for (const key of new Set([...Object.keys(old), ...Object.keys(next)]) as Set<
    keyof T
  >) {
    if (JSON.stringify(copy[key]) === JSON.stringify(old[key]))
      result[key] = next[key]
  }
  return result
}
// A text and its styles are taken over together.
const inheritGraphic = (old: Graphic, next: Graphic, copy: Graphic) =>
  old.spans || next.spans || copy.spans
    ? inheritText(old, next, copy, inherit(old, next, copy))
    : inherit(old, next, copy)
export function syncInstances(
  before: Placement[],
  next: Placement[],
  items: Placement[],
) {
  const old = new Map(before.map((i) => [i.id, i])),
    now = new Map(next.map((i) => [i.id, i]))
  const removed = items.filter(
    (i) =>
      i.instanceOf &&
      old.get(i.instanceOf)?.component &&
      !now.get(i.instanceOf)?.component,
  )
  const list = removed.length
    ? detach(
        items,
        removed.map((i) => i.id),
      )
    : items
  const families = new Map<string, Placement>()
  for (const root of list) {
    if (!root.instanceOf) continue
    if (
      old.get(root.instanceOf)?.variants?.length ||
      now.get(root.instanceOf)?.variants?.length
    )
      for (const layer of related(list, [root.id])) families.set(layer.id, root)
  }
  return list.map((i) => {
    if (!i.sourceLayer) return i
    let prev = old.get(i.sourceLayer),
      main = now.get(i.sourceLayer)
    if (!prev || !main) return i
    const root = families.get(i.id)
    const first = old.get(root?.instanceOf || ''),
      last = now.get(root?.instanceOf || '')
    if (root && first && last) {
      prev = resolveLayer(prev, first, root.choices)
      main = resolveLayer(main, last, root.choices)
    }
    if (prev === main && first === last) return i
    const patch = { ...i }
    if (root === i && last) patch.choices = normalize(last.variants, i.choices)
    if (root !== i && !!i.hidden === !!prev.hidden) patch.hidden = main.hidden
    if (i.graphic && prev.graphic && main.graphic)
      patch.graphic = inheritGraphic(prev.graphic, main.graphic, i.graphic)
    if (prev.presentation || main.presentation)
      patch.presentation = inherit(
        prev.presentation || {},
        main.presentation || {},
        i.presentation || {},
      )
    if (prev.tokens || main.tokens)
      patch.tokens = cleanBindings(
        inherit(prev.tokens || {}, main.tokens || {}, i.tokens || {}),
      )
    if (i.w === prev.w) patch.w = main.w
    if (i.h === prev.h) patch.h = main.h
    return patch
  })
}

export function swapTree(
  items: Placement[],
  instance: Placement,
  src: Board,
  main: Placement,
  previous: Board | undefined,
  reset: boolean,
) {
  const oldTree = related(items, [instance.id])
  const fresh = instantiate(src, main, instance, instance.id)
  const used = new Set<string>()
  const replacement = fresh.map((copy) => {
    const root = copy.id === instance.id
    const old = root
      ? instance
      : oldTree.find(
          (i) =>
            i !== instance &&
            !used.has(i.id) &&
            i.graphic &&
            i.graphic.type === copy.graphic?.type &&
            i.graphic.name === copy.graphic.name,
        )
    if (old) used.add(old.id)
    const origin = previous?.items.find((i) => i.id === old?.sourceLayer)
    const priorMain = previous?.items.find((i) => i.id === instance.instanceOf)
    const prior =
      origin && priorMain
        ? resolveLayer(origin, priorMain, instance.choices)
        : origin
    if (
      !reset &&
      old?.graphic &&
      prior?.graphic &&
      copy.graphic?.type === old.graphic.type
    ) {
      copy.graphic = inheritGraphic(prior.graphic, copy.graphic, old.graphic)
      copy.tokens = cleanBindings(
        inherit(prior.tokens || {}, copy.tokens || {}, old.tokens || {}),
      )
    }
    if (root) {
      copy.parentFrame = parentOf(instance, items)?.id
      copy.group = instance.group
      copy.locked = instance.locked
      copy.hidden = instance.hidden
      if (!reset) {
        if (instance.w !== prior?.w) copy.w = instance.w
        if (instance.h !== prior?.h) copy.h = instance.h
        copy.presentation = inherit(
          prior?.presentation || {},
          copy.presentation || {},
          instance.presentation || {},
        )
      }
    }
    return copy
  })
  return items.flatMap((i) =>
    i === instance ? replacement : oldTree.includes(i) ? [] : [i],
  )
}

export function chooseVariant(
  items: Placement[],
  root: Placement,
  source: Board,
  main: Placement,
  choices: Record<string, string>,
) {
  const tree = related(items, [root.id])
  return items.map((i) => {
    if (!tree.includes(i)) return i
    const original = source.items.find((s) => s.id === i.sourceLayer)
    if (!original) return i
    const a = resolveLayer(original, main, root.choices),
      b = resolveLayer(original, main, choices)
    return {
      ...i,
      choices: i === root ? normalize(main.variants, choices) : i.choices,
      tokens: cleanBindings(
        inherit(a.tokens || {}, b.tokens || {}, i.tokens || {}),
      ),
      w: i.w === a.w ? b.w : i.w,
      h: i.h === a.h ? b.h : i.h,
      hidden: i !== root && !!i.hidden === !!a.hidden ? b.hidden : i.hidden,
      graphic:
        i.graphic && a.graphic && b.graphic
          ? inheritGraphic(a.graphic, b.graphic, i.graphic)
          : i.graphic,
      presentation: inherit(
        a.presentation || {},
        b.presentation || {},
        i.presentation || {},
      ),
    }
  })
}
