import { createContext, useContext, type ReactNode } from 'react'
import { Diamond, Plus, X } from 'lucide-react'
import type { Brand } from '../../work/kind'
import { Button, Color, Num, Row, Select, type Choice } from '../../work/parts'
import { amounts, effects, properties, type Property, type Range } from './catalog'
import { amount, clamp, number, type Box } from './timeline'
import { hex, type EffectItem, type Gradient, type Layer, type Point } from './schema'
import { ink } from './shapes'

export const words = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replaceAll('-', ' ')
export const choices = (items: readonly string[]) => items.map((value) => ({ value, label: words(value) }))
export const named = (list: Record<string, string | { title: string }>): Choice[] =>
  Object.entries(list).map(([value, v]) => ({ value, label: typeof v === 'string' ? v : v.title }))

// What the fields of the panel need to know about the selected layer.
export type Panel = {
  l: Layer
  // The frame of the layer the playhead is at.
  local: number
  rect: Box
  brand?: Brand
  set(patch: Record<string, unknown>, join?: string): void
  // The number whose keys are listed: "x" or "effects/0/amount".
  track: string
  pick(track: string): void
}
export const At = createContext<Panel>(null as never)
export type Track = {
  id: string
  label: string
  range: Range
  points: Point[]
  value: number
  repeat?: string
  write(points: Point[], join?: string): void
  set(value: number, join?: string): void
  loop(how: string): void
}
const sorted = (points: Point[]) => [...points].sort((a, b) => a.frame - b.frame)
// One number that can have keys, on the layer or in one of its effects.
export function trackOf({ l, local, rect, set }: Panel, id: string): Track | undefined {
  const [first, index, name] = id.split('/')
  let base: Pick<Track, 'label' | 'range' | 'points' | 'value' | 'repeat' | 'write' | 'loop'>, plain: (n: number, join?: string) => void
  if (first === 'effects') {
    const i = Number(index),
      e = l.effects?.[i],
      known = e && effects[e.kind],
      range = known?.amounts[name]
    if (!e || !range) return
    const patch = (next: Partial<EffectItem>, join?: string) =>
      set({ effects: l.effects!.map((o, k) => (k === i ? clean({ ...e, ...next }) : o)) }, join)
    base = {
      label: known.title + ', ' + name,
      range,
      points: e.keys?.[name] ?? [],
      value: amount(e as never, name, local, range),
      repeat: e.repeat?.[name],
      write: (points, join) =>
        patch({ keys: { ...e.keys, [name]: points }, ...(points.length ? {} : { repeat: { ...e.repeat, [name]: undefined as never } }) }, join),
      loop: (how) => patch({ repeat: { ...e.repeat, [name]: (how === 'once' ? undefined : how) as never } }),
    }
    plain = (n, join) => patch({ [name]: n }, join)
  } else {
    if (!properties.includes(id as Property)) return
    const k = id as Property
    base = {
      label: amounts[k].title,
      range: amounts[k].range,
      points: l.keys?.[k] ?? [],
      value: k === 'w' || k === 'h' ? rect[k] : number(l, k, local),
      repeat: l.repeat?.[k],
      write: (points, join) => set({ ['keys/' + k]: points.length ? points : null, ...(points.length ? {} : { ['repeat/' + k]: null }) }, join),
      loop: (how) => set({ ['repeat/' + k]: how === 'once' ? null : how }),
    }
    plain = (n, join) => set({ [k]: n }, join)
  }
  const { points, range, write } = base
  return {
    ...base,
    id,
    set(value, join) {
      const n = clamp(value, range[2], range[1])
      if (!points.length) return plain(n, join)
      const old = points.find((pt) => pt.frame === local)
      write(sorted([...points.filter((pt) => pt !== old), { ease: 'out', ...old, frame: local, value: n }]), join)
    },
  }
}
// Empty lists of keys and unset fields do not stay in the file.
export function clean(e: EffectItem): EffectItem {
  const some = <T,>(o?: Record<string, T | undefined>) => {
    const list = Object.entries(o ?? {}).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))
    return list.length ? (Object.fromEntries(list) as Record<string, T>) : undefined
  }
  const { keys, repeat, ...rest } = e
  return Object.fromEntries(Object.entries({ ...rest, keys: some(keys), repeat: some(repeat) }).filter(([, v]) => v !== undefined)) as EffectItem
}
export function toggleKey(t: Track, local: number) {
  const here = t.points.find((pt) => pt.frame === local)
  t.write(here ? t.points.filter((pt) => pt !== here) : sorted([...t.points, { frame: local, value: t.value, ease: 'out' }]))
}
export function Amount({ id, label, fallback }: { id: string; label?: string; fallback?: number }) {
  const at = useContext(At),
    t = trackOf(at, id)
  if (!t) return null
  const here = t.points.some((pt) => pt.frame === at.local),
    [, low, high, step] = t.range,
    title = label ?? t.label,
    value = fallback !== undefined && !t.points.length && (at.l as Record<string, unknown>)[id] === undefined ? fallback : t.value
  return (
    <Num
      label={title}
      value={value}
      min={low}
      max={high}
      step={step}
      set={t.set}
      end={
        <Button
          className="motion-key"
          data-key={here ? 'here' : t.points.length ? 'some' : undefined}
          tip={(here ? 'Remove key of ' : 'Add key to ') + t.label.toLowerCase()}
          on={at.track === id && t.points.length > 0}
          onClick={() => {
            at.pick(id)
            toggleKey({ ...t, value }, at.local)
          }}
        >
          <Diamond />
        </Button>
      }
    />
  )
}
export function Swatches({ set }: { set: (c: string) => void }) {
  const { brand } = useContext(At),
    list = brand?.colors.filter((c) => hex.safeParse(c.value).success) ?? []
  if (!list.length) return null
  return (
    <div className="motion-colors">
      {list.map((c, i) => (
        <Button key={i} tip={c.name} style={{ backgroundColor: c.value }} onClick={() => set(c.value)} />
      ))}
    </div>
  )
}
export function Paint({ label, value, set, clear }: { label: string; value?: string; set: (c: string, join?: string) => void; clear?: () => void }) {
  return (
    <div className="motion-paint">
      <small>{label}</small>
      <Color label={label} value={value} set={set} clear={value && clear ? clear : undefined} />
    </div>
  )
}
// A plain color or a gradient, with none where a shape can do without.
export function Fill({ children }: { children?: ReactNode }) {
  const { l, set } = useContext(At),
    { gradient } = l,
    kind = l.fill === false ? 'none' : (gradient?.kind ?? 'solid')
  const write = (colors: Gradient['colors'], join?: string) => set({ gradient: { ...gradient!, colors } }, join)
  return (
    <>
      <Select
        label="Fill"
        value={kind}
        options={[
          { value: 'solid', label: 'One color' },
          { value: 'linear', label: 'Linear gradient' },
          { value: 'radial', label: 'Radial gradient' },
          { value: 'mesh', label: 'Mesh gradient' },
          ...(l.type === 'shape' ? [{ value: 'none', label: 'None' }] : []),
        ]}
        set={(v) => {
          if (v === 'none') set({ fill: false })
          else if (v === 'solid') set({ fill: null, gradient: null })
          else {
            const colors = gradient?.colors ?? [
              { color: l.color ?? ink },
              { color: l.color === '#f0a35e' ? '#ee542e' : '#f0a35e' },
              ...(v === 'mesh' ? [{ color: '#d7e3dc' }, { color: '#174c40' }] : []),
            ]
            set({ fill: null, gradient: { kind: v, colors } })
          }
        }}
      />
      {l.fill === false ? null : gradient ? (
        <>
          {gradient.colors.map((c, i) => (
            <Color
              key={i}
              label={'Color ' + (i + 1)}
              value={c.color}
              set={(color, join) =>
                write(
                  gradient.colors.map((o, k) => (k === i ? { ...o, color } : o)),
                  join,
                )
              }
              clear={gradient.colors.length > 2 ? () => write(gradient.colors.filter((_, k) => k !== i)) : undefined}
            />
          ))}
          <Row>
            {gradient.kind !== 'radial' && <Amount id="gradientAngle" label="Angle" />}
            {gradient.colors.length < 12 && (
              <Button className="motion-wide-button" onClick={() => write([...gradient.colors, { color: gradient.colors.at(-1)!.color }])}>
                <Plus />
                Color
              </Button>
            )}
          </Row>
        </>
      ) : (
        <>
          <Color label={l.runs ? 'Text color' : 'Fill color'} value={l.color ?? ink} set={(color, join) => set({ color }, join)} />
          <Swatches set={(color) => set({ color })} />
        </>
      )}
      {children}
    </>
  )
}
export function Clear({ tip, onClick }: { tip: string; onClick: () => void }) {
  return (
    <Button tip={tip} onClick={onClick}>
      <X />
    </Button>
  )
}
