import type { Box } from './layout'
import type { Animation } from './schema'

export const effects = ['appear', 'fade', 'fly in', 'zoom', 'wipe', 'pulse', 'fade out', 'fly out'] as const
export const starts = ['on click', 'with previous', 'after previous'] as const
export const directions = ['left', 'right', 'up', 'down'] as const
export const maxCueTime = 2146883647
export const exit = (effect: Animation['effect']) => effect === 'fade out' || effect === 'fly out'
export const entrance = (effect: Animation['effect']) => effect !== 'pulse' && !exit(effect)
export const duration = (a: Animation) => a.duration ?? (a.effect === 'appear' ? 0 : 500)
export const direction = (a: Animation) => a.direction ?? (a.effect === 'wipe' ? 'right' : 'down')
export type Step = { box: Box; top: Box; animation: Animation; index: number; paragraph?: number }
export function steps(boxes: Box[]) {
  const list: Step[] = []
  function add(box: Box, top: Box) {
    box.animations?.forEach((animation, index) => {
      if (list.length >= 1000) return
      list.push({ box, top, animation, index, paragraph: typeof animation.paragraph === 'number' ? animation.paragraph : undefined })
    })
    box.children.forEach((child) => add(child, top))
  }
  boxes.forEach((box) => add(box, box))
  return list.sort((a, b) => (a.animation.order ?? 1e6) - (b.animation.order ?? 1e6))
}
export function timeline(list: Step[]) {
  const groups: (Step & { at: number })[][] = [[]]
  let countSteps = 0
  for (const step of list) {
    if (countSteps >= 8000) break
    const a = step.animation,
      start = a.start ?? 'on click'
    const count = a.paragraph === undefined ? 0 : step.box.runs?.reduce((n, r) => n + (r.text.match(/\n/g)?.length ?? 0), 1) ?? 0
    if (a.paragraph === 'each' && count) {
      for (let p = 0; p < Math.min(count, 8000); p++) {
        if (countSteps >= 8000) break
        push({ ...step, paragraph: p }, start)
      }
    } else push(step.paragraph !== undefined && step.paragraph >= count ? { ...step, paragraph: undefined } : step, start)
  }
  function push(step: Step, start: (typeof starts)[number]) {
    countSteps++
    if (start === 'on click') groups.push([])
    const group = groups.at(-1)!,
      last = group.at(-1)
    const prior = last && start !== 'on click' ? last.at + (start === 'after previous' ? duration(last.animation) : 0) : 0
    const at = Math.min(maxCueTime, prior + (step.animation.delay ?? 0))
    group.push({ ...step, at })
  }
  return groups
}
