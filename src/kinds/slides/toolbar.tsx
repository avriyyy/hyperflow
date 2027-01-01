import { type ReactNode } from 'react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Blend,
  Clapperboard,
  Bold,
  Copy,
  Ellipsis,
  Italic,
  Layers,
  List,
  ListOrdered,
  Lock,
  LockOpen,
  Minus,
  Plus,
  SlidersHorizontal,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react'
import { Font } from '../../work/font'
import { Button, Menu, Num, Select, type Choice } from '../../work/parts'
import type { WorkFile } from '../../work/file'
import type { Run } from '../../work/kind'
import { bounds, chartTypes, color, type Box, type Deck, type Page } from './layout'
import { options, transitions, typeOf, wordy } from './inspector'
import type { Panel, Target } from './panels'

type Bar = {
  f: WorkFile
  d: Deck
  s: Page
  chosen: Box[]
  panel: Panel
  target: Target
  open: (panel: Panel, target?: Target) => void
  action: (cmd: string) => void
  picture: () => void
  set: (key: string, v: unknown, join?: string) => void
}
// Which of the settings are for what is chosen, over the slide.
export function Toolbar({ f, d, s, chosen, panel, target, open, action, picture, set }: Bar) {
  const b = chosen[0]
  const at = (p: Panel, t?: Target) => panel === p && (!t || target === t)
  const swatch = (t: Target, name: string, value: string | undefined, show?: ReactNode) => (
    <Button tip={name} on={at('color', t)} className="slides-dab" onClick={() => open('color', t)} style={{ '--c': value ?? 'transparent' } as React.CSSProperties}>
      {show ?? <i data-none={!value || /^#.{6}00$/.test(value) || undefined} />}
    </Button>
  )
  if (!b)
    return (
      <>
        <Button tip="Background color" on={at('color', 'background')} className="slides-dab" onClick={() => open('color', 'background')} style={{ '--c': s.gradient && !s.picture ? `linear-gradient(135deg, ${color(d, s.gradient.from)}, ${color(d, s.gradient.to)})` : color(d, s.background ?? 'background') } as React.CSSProperties}>
          <i />
          <span>Background</span>
        </Button>
        <hr />
        <Select
          label="Transition"
          value={s.transition ?? 'none'}
          options={options(transitions)}
          set={(v) => f.edit([{ id: s.id, set: { transition: v } }], 'Changed transition')}
        />
        <Button on={at('animate')} onClick={() => open('animate')}><Clapperboard />Animate</Button>
      </>
    )
  if (chosen.some((c) => c.locked))
    return (
      <Button onClick={() => action('lock')}>
        <Lock />
        Unlock
      </Button>
    )
  const run = b.runs?.[0] ?? ({} as Run),
    type = typeOf(f, chosen),
    words = wordy(chosen),
    writing = words && (b.type === 'text' || !!b.runs?.length)
  const size = run.size ?? b.size,
    align = b.paragraphs?.[0]?.align ?? b.align ?? 'left',
    list = b.paragraphs?.[0]?.list ?? b.list ?? 'none'
  const aligns = ['left', 'center', 'right', 'justify'] as const,
    lists = ['none', 'bullet', 'number'] as const
  const Align = { left: AlignLeft, center: AlignCenter, right: AlignRight, justify: AlignJustify }[align]
  const same = chosen.every((c) => c.type === b.type)
  return (
    <>
      {same && b.type === 'image' && chosen.length === 1 && <Button onClick={picture}>Replace</Button>}
      {(b.type === 'chart' || b.type === 'table') && chosen.length === 1 && (
        <Button onClick={() => action('data')}>{b.type === 'chart' ? 'Edit data' : 'Edit cells'}</Button>
      )}
      {b.type === 'chart' && chosen.length === 1 && <Select bare label="Chart type" value={b.chart} options={options(chartTypes)} set={(v) => set('chart', v)} />}
      {same && (b.type === 'shape' || b.type === 'icon') && b.shape !== 'line' && swatch('fill', 'Fill', color(d, b.fill ?? 'accent'))}
      {same &&
        (b.type === 'shape' || b.type === 'icon') &&
        swatch('stroke', b.shape === 'line' ? 'Line color' : 'Border', b.stroke || b.shape === 'line' ? color(d, b.stroke ?? 'accent') : undefined, <i data-ring data-none={(!b.stroke && b.shape !== 'line') || undefined} />)}
      {writing && (
        <>
          {b.type === 'shape' && <hr />}
          <Font bare label="Font" value={run.font ?? b.font} set={(v) => v && type('font', v)} />
          <div className="slides-size">
            <Button tip="Smaller text" onClick={() => type('size', Math.max(1, Math.round(size * 0.9)))}>
              <Minus />
            </Button>
            <Num label="Size" value={Math.round(size)} min={1} max={2000} set={(v, j) => type('size', v, j)} />
            <Button tip="Larger text" onClick={() => type('size', Math.round(size * 1.1) + 1)}>
              <Plus />
            </Button>
          </div>
          {swatch('color', 'Text color', color(d, run.color ?? b.color), <Baseline />)}
          {(
            [
              ['bold', Bold, 'Ctrl B'],
              ['italic', Italic, 'Ctrl I'],
              ['underline', Underline, 'Ctrl U'],
              ['strike', Strikethrough, ''],
            ] as const
          ).map(([key, Icon, keys]) => {
            const on = key === 'strike' ? !!run.strike : !!(run[key] ?? b[key])
            return (
              <Button
                key={key}
                tip={key[0].toUpperCase() + key.slice(1)}
                keys={keys || undefined}
                on={on}
                // While someone writes, it is for the letters they marked.
                onPointerDown={(e) => {
                  if ((document.activeElement as HTMLElement)?.closest('.slides-edit')) e.preventDefault()
                }}
                onClick={() =>
                  (document.activeElement as HTMLElement)?.closest('.slides-edit')
                    ? document.execCommand(key === 'strike' ? 'strikeThrough' : key)
                    : type(key, !on)
                }
              >
                <Icon />
              </Button>
            )
          })}
          <Button tip={'Alignment: ' + align} onClick={() => type('align', aligns[(aligns.indexOf(align) + 1) % 4])}>
            <Align />
          </Button>
          <Button tip={'List: ' + list} on={list !== 'none'} onClick={() => type('list', lists[(lists.indexOf(list) + 1) % 3])}>
            {list === 'number' ? <ListOrdered /> : <List />}
          </Button>
        </>
      )}
      <hr />
      <span className="slides-alpha">
        <Blend />
        <Num label="Opacity" value={Math.round((b.opacity ?? 1) * 100)} min={0} max={100} unit="%" set={(v, j) => set('opacity', v / 100, j)} />
      </span>
      <Button on={at('position')} onClick={() => open('position')}>
        <Layers />
        Position
      </Button>
      <Button on={at('animate')} onClick={() => open('animate')}><Clapperboard />Animate</Button>
      {b.type !== 'group' && same && (
        <Button on={at('edit')} onClick={() => open('edit')}>
          <SlidersHorizontal />
          Edit
        </Button>
      )}
    </>
  )
}
// The few things done all the time, right at the object.
export function Near({ d, chosen, factor, action, more }: { d: Deck; chosen: Box[]; factor: number; action: (cmd: string) => void; more: Choice[] }) {
  const r = bounds(chosen),
    locked = chosen.some((b) => b.locked)
  const above = r.y * factor > 24
  const top = above ? r.y * factor - 46 : Math.min((r.y + r.h) * factor + (locked ? 10 : 40), d.h * factor + 4)
  return (
    <div
      className="slides-near"
      role="toolbar"
      aria-label="Selection"
      style={{ left: Math.max(70, Math.min(d.w * factor - 70, (r.x + r.w / 2) * factor)), top }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {!locked && chosen.length > 1 && <Button onClick={() => action('group')}>Group</Button>}
      {!locked && chosen.length === 1 && chosen[0].type === 'group' && <Button onClick={() => action('ungroup')}>Ungroup</Button>}
      <Button tip={locked ? 'Unlock' : 'Lock'} onClick={() => action('lock')}>
        {locked ? <Lock /> : <LockOpen />}
      </Button>
      {!locked && (
        <>
          <Button tip="Duplicate" keys="Ctrl D" onClick={() => action('duplicate')}>
            <Copy />
          </Button>
          <Button tip="Delete" keys="Del" onClick={() => action('delete')}>
            <Trash2 />
          </Button>
        </>
      )}
      <Menu
        label="More"
        options={more}
        pick={action}
        button={(open) => (
          <Button tip="More" onClick={open}>
            <Ellipsis />
          </Button>
        )}
      />
    </div>
  )
}
