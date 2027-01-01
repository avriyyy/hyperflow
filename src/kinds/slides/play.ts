import { direction, duration, entrance, exit, type timeline } from './animation'

type Schedule = ReturnType<typeof timeline>
type Target = SVGElement
function frames(step: Schedule[number][number], targets: Target[]): Keyframe[] {
  const { animation: a } = step,
    effect = a.effect,
    towards = direction(a),
    opacity = Number(targets[0]?.getAttribute('opacity') ?? 1)
  const here = { opacity, translate: '0 0', scale: 1, clipPath: 'inset(0)' }
  const move = { left: '-100% 0', right: '100% 0', up: '0 -100%', down: '0 100%' }[towards]
  const clip = { left: 'inset(0 0 0 100%)', right: 'inset(0 100% 0 0)', up: 'inset(100% 0 0 0)', down: 'inset(0 0 100% 0)' }[towards]
  if (effect === 'pulse') return [here, { ...here, scale: 1.12 }, here]
  if (effect === 'zoom') return [{ ...here, opacity: 0, scale: 0.1 }, here]
  if (effect === 'wipe') return [{ ...here, clipPath: clip }, here]
  if (effect === 'fly in') return [{ ...here, translate: move, opacity: 0 }, here]
  if (effect === 'fly out') return [here, { ...here, translate: move, opacity: 0 }]
  if (effect === 'fade out') return [here, { ...here, opacity: 0 }]
  if (effect === 'fade') return [{ ...here, opacity: 0 }, here]
  return [here, here]
}
export function play(root: HTMLElement, schedule: Schedule, position: number, animate: boolean) {
  const timers: number[] = [],
    animations: globalThis.Animation[] = [],
    elements = new Map<string, SVGElement[]>()
  function target(step: Schedule[number][number]) {
    const key = step.box.id + ':' + (step.paragraph ?? '')
    if (elements.has(key)) return elements.get(key)!
    const layer = root.querySelector<SVGElement>('[data-layer="' + CSS.escape(step.box.id) + '"]:not([data-cell])')
    const targets = !layer ? [] : step.paragraph === undefined ? [layer] :
      [...layer.querySelectorAll<SVGElement>('[data-paragraph="' + step.paragraph + '"]')]
    elements.set(key, targets)
    return targets
  }
  const hide = (targets: Target[], hidden: boolean) => {
    for (const node of targets) node.style.visibility = hidden ? 'hidden' : ''
  }
  const finish = (step: Schedule[number][number]) => {
    const effect = step.animation.effect
    if (effect !== 'pulse') hide(target(step), exit(effect))
  }
  const initial = new Set<Target>()
  for (const group of schedule) for (const step of group) {
    if (step.animation.effect === 'pulse') continue
    for (const node of target(step)) if (!initial.has(node)) {
      initial.add(node)
      hide([node], entrance(step.animation.effect))
    }
  }
  for (const group of schedule.slice(0, position + (animate ? 0 : 1))) {
    for (const step of [...group].sort((a, b) => a.at + duration(a.animation) - b.at - duration(b.animation))) finish(step)
  }
  if (animate) for (const step of schedule[position] ?? []) {
    const run = () => {
      const nodes = target(step),
        ms = duration(step.animation)
      if (!ms || step.animation.effect === 'appear') return finish(step)
      if (entrance(step.animation.effect)) hide(nodes, false)
      const keyframes = frames(step, nodes)
      for (const node of nodes) {
        const playback = node.animate(keyframes, { duration: ms, easing: 'ease-in-out' })
        playback.onfinish = () => finish(step)
        animations.push(playback)
      }
    }
    if (step.at) timers.push(window.setTimeout(run, step.at))
    else run()
  }
  return () => {
    timers.forEach(clearTimeout)
    animations.forEach((a) => a.cancel())
    for (const nodes of elements.values()) hide(nodes, false)
  }
}
