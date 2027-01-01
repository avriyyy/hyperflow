import { useState } from 'react'
import { ArrowDown, ArrowUp, Play, Plus, Trash2 } from 'lucide-react'
import type { WorkFile } from '../../work/file'
import { Button, Num, Row, Section, Select } from '../../work/parts'
import { directions, duration, direction, effects, starts, steps, type Step } from './animation'
import { label, options } from './inspector'
import { paragraphs } from './draw'
import type { Box } from './layout'
import type { Animation } from './schema'

export function AnimatePanel({ f, boxes, chosen, choose, play }: {
  f: WorkFile; boxes: Box[]; chosen: Box[]; choose: (ids: string[]) => void; play: () => void
}) {
  const [focus, select] = useState<{ id: string; index: number }>()
  const list = steps(boxes)
  const b = chosen[0]
  const step = list.find((s) => s.top.id === b?.id && s.box.id === focus?.id && s.index === focus.index) ?? list.find((s) => s.box.id === b?.id)
  function update(s: Step, fields: Partial<Animation>, join?: string) {
    if (s.box.locked) return
    const stored = s.box.animations!
    const animations = stored.map((a, i) => i === s.index ? { ...a, ...fields } : a)
    f.edit([{ id: s.box.id, set: { animations } }], 'Changed animation', join)
  }
  function ordered(sorted: Step[]) {
    const changed = new Map<string, Animation[]>()
    sorted.forEach((s, order) => {
      if (s.animation.order === order) return
      const a = changed.get(s.box.id) ?? [...s.box.animations!]
      a[s.index] = { ...s.animation, order }
      changed.set(s.box.id, a)
    })
    return changed
  }
  function reorder(i: number, at: number) {
    const sorted = list.slice()
    sorted.splice(at, 0, ...sorted.splice(i, 1))
    f.edit([...ordered(sorted)].map(([id, animations]) => ({ id, set: { animations } })), 'Moved animation')
  }
  function add() {
    if (!b) return
    const animations = b.animations ?? []
    const last = list.at(-1)?.animation.order
    const change = list.length && (last === undefined || last >= 1e6) ? ordered(list) : new Map<string, Animation[]>()
    const order = change.size ? list.length : (last ?? 0) + 1
    change.set(b.id, [...(change.get(b.id) ?? animations), { effect: 'appear', order }])
    f.edit([...change].map(([id, animations]) => ({ id, set: { animations } })), 'Added animation')
    select({ id: b.id, index: animations.length })
  }
  return (
    <>
      <Section title="Slide steps">
        <Row>
          <Button disabled={chosen.length !== 1 || b.locked || (b.animations?.length ?? 0) >= 100 || list.length >= 1000} onClick={add}><Plus />Add step</Button>
          <Button disabled={!list.length} onClick={play}><Play />Play steps</Button>
        </Row>
        {!!list.length && <ol className="slides-steps">
          {list.map((s, i) => (
            <li key={s.box.id + ':' + s.index}>
              <button className="slides-step" type="button" aria-pressed={s === step} onClick={() => {
                choose([s.top.id])
                select({ id: s.box.id, index: s.index })
              }}>
                <b>{i + 1}</b>
                <span>{s.box.name || s.box.runs?.[0]?.text.split('\n')[0] || label(s.box.type)}<small>{label(s.animation.effect)}</small></span>
              </button>
              <Button tip={'Move step ' + (i + 1) + ' up'} disabled={!i} onClick={() => reorder(i, i - 1)}><ArrowUp /></Button>
              <Button tip={'Move step ' + (i + 1) + ' down'} disabled={i === list.length - 1} onClick={() => reorder(i, i + 1)}><ArrowDown /></Button>
            </li>
          ))}
        </ol>}
      </Section>
      {step && !step.box.locked && <Section title="Step settings">
        <Select label="Effect" value={step.animation.effect} options={options(effects)} set={(v) => update(step, { effect: v as Animation['effect'] })} />
        <Select label="Start" value={step.animation.start ?? 'on click'} options={options(starts)} set={(v) => update(step, { start: v as Animation['start'] })} />
        {['fly in', 'fly out', 'wipe'].includes(step.animation.effect) &&
          <Select label="Direction" value={direction(step.animation)} options={options(directions)} set={(v) => update(step, { direction: v as Animation['direction'] })} />}
        <Row>
          <Num label="Duration" unit="ms" value={duration(step.animation)} min={0} max={600000} step={50} set={(v, j) => update(step, { duration: Math.round(v) }, j)} />
          <Num label="Delay" unit="ms" value={step.animation.delay ?? 0} min={0} max={600000} step={50} set={(v, j) => update(step, { delay: Math.round(v) }, j)} />
        </Row>
        {!!step.box.runs?.length && <Select label="Text" value={String(step.animation.paragraph ?? 'all')} options={[
          { value: 'all', label: 'Whole object' },
          { value: 'each', label: 'By paragraph' },
          ...paragraphs(step.box).map((_, i) => ({ value: String(i), label: 'Paragraph ' + (i + 1) })),
        ]} set={(v) => update(step, { paragraph: v === 'all' ? undefined : v === 'each' ? 'each' : Number(v) })} />}
        <Button onClick={() => {
          f.edit([{ id: step.box.id, set: { animations: step.box.animations!.filter((_, i) => i !== step.index) } }], 'Removed animation')
          select(undefined)
        }}><Trash2 />Remove step</Button>
      </Section>}
    </>
  )
}
