import { useState } from 'react'
import {
  Plus,
  Minus,
  BringToFront,
  SendToBack,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
} from 'lucide-react'
import { Linked } from '../../work/part-picker'
import { Button, Color, Dialog, Num, Row, Section, Select, Switch, Text } from '../../work/parts'
import { Font } from '../../work/font'
import { color, shapes, presets, themes, chartTypes, type Page, type Box, type Deck } from './layout'
import { indents, paragraphs } from './draw'
import type { WorkFile } from '../../work/file'

export const label = (s: string) => s[0].toUpperCase() + s.slice(1)
export const options = (list: readonly string[]) => list.map((value) => ({ value, label: label(value) }))
type SetField = (key: string, v: unknown, join?: string) => void
export function Paint({ label: name, value, d, set }: { label: string; value?: string; d: Deck; set: (v: string, j?: string) => void }) {
  return (
    <div className="slides-paint">
      <small>{name}</small>
      <Color label={name} value={color(d, value)} set={set} />
      <div>
        {Object.entries(d.theme)
          .filter(([k]) => k !== 'heading' && k !== 'body')
          .map(([k, v]) => (
            <button
              key={k}
              title={label(k)}
              aria-label={name + ' ' + k}
              aria-pressed={k === value}
              style={{ background: v }}
              onClick={() => set(k)}
            />
          ))}
      </div>
    </div>
  )
}
export function Grid({ b, close, set }: { b: Box; close: () => void; set: SetField }) {
  const chart = b.type === 'chart',
    source = (b.data ?? b.cells!) as (string | number)[][]
  const [rows, update] = useState(() => source.map((r) => r.map(String)))
  const w = Math.max(...rows.map((r) => r.length)),
    h = rows.length
  const invalid = chart && rows.some((row, i) => i && row.slice(1).some((cell) => !Number.isFinite(+cell)))
  return (
    <Dialog title={chart ? 'Chart data' : 'Table cells'} close={close} wide>
      <div className="slides-grid">
        <table>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {Array.from({ length: w }, (_, j) => (
                  <td key={j}>
                    <input
                      aria-label={'Row ' + (i + 1) + ' column ' + (j + 1)}
                      value={row[j] ?? ''}
                      onChange={(e) => {
                        const next = rows.map((r) => r.slice())
                        next[i][j] = e.target.value
                        update(next)
                      }}
                      onPaste={(e) => {
                        const text = e.clipboardData.getData('text/plain')
                        if (!/[\t\n]/.test(text)) return
                        e.preventDefault()
                        const next = rows.map((r) => r.slice())
                        for (const [dy, line] of text.trimEnd().split(/\r?\n/).entries())
                          if (dy + i < 200)
                            for (const [dx, v] of line.split('\t').entries()) if (dx + j < (chart ? 13 : 40)) (next[i + dy] ??= [])[j + dx] = v
                        update(next)
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="slides-actions">
        <Button tip="Add row" disabled={h >= 200} onClick={() => update([...rows, Array(w).fill('')])}>
          <Plus />
          Row
        </Button>
        <Button tip="Remove row" disabled={h <= (chart ? 2 : 1)} onClick={() => update(rows.slice(0, -1))}>
          <Minus />
        </Button>
        <Button tip="Add column" disabled={w >= (chart ? 13 : 40)} onClick={() => update(rows.map((r) => [...r, '']))}>
          <Plus />
          Column
        </Button>
        <Button tip="Remove column" disabled={w <= (chart ? 2 : 1)} onClick={() => update(rows.map((r) => r.slice(0, -1)))}>
          <Minus />
        </Button>
        <Button
          className="w-main"
          disabled={invalid}
          onClick={() => {
            set(
              chart ? 'data' : 'cells',
              rows.map((r, i) =>
                Array.from({ length: w }, (_, j) => (chart && i && j ? Number(r[j] || 0) : (r[j] ?? '').slice(0, chart ? 500 : 4000))),
              ),
            )
            close()
          }}
        >
          Done
        </Button>
      </div>
      {invalid && <p role="alert">Use numbers below the series names.</p>}
    </Dialog>
  )
}
type Common = { f: WorkFile; d: Deck }
type Chosen = Common & { chosen: Box[]; action: (key: string) => void; set: SetField }
const update = (f: WorkFile, id: string, key: string, v: unknown, join?: string) => f.edit([{ id, set: { [key]: v } }], 'Changed ' + key.split('/').at(-1), join)
const fields = (set: SetField) => ({
  num: (key: string, title: string, value: number, min = -1e6, max = 1e6, step = 1) => (
    <Num label={title} value={value} min={min} max={max} step={step} set={(v, j) => set(key, v, j)} />
  ),
  opt: (key: string, title: string, value: string, values: readonly string[]) => (
    <Select label={title} value={value} options={options(values)} set={(v) => set(key, v)} />
  ),
  field: (key: string, title: string, value: string) => <Text label={title} value={value} set={(v) => set(key, v || null)} />,
})
// The look of the whole deck.
export function Styles({ f, d }: Common) {
  const deck: SetField = (key, v, j) => update(f, d.id, key, v, j)
  return (
    <>
      <Section title="Themes">
        <div className="slides-themes">
          {Object.entries(themes).map(([name, t]) => (
            <button key={name} aria-label={name} aria-pressed={t.accent === d.theme.accent} onClick={() => deck('theme', t)}>
              <span style={{ background: t.background, color: t.text, fontFamily: t.heading }}>
                Aa
                <i style={{ background: t.accent }} />
              </span>
              {name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Fonts">
        <Font label="Heading" value={d.theme.heading} set={(v) => v && deck('theme/heading', v)} />
        <Font label="Body" value={d.theme.body} set={(v) => v && deck('theme/body', v)} />
      </Section>
      <Section title="Theme colors">
        {Object.entries(d.theme)
          .filter(([key]) => !['heading', 'body'].includes(key))
          .map(([key, c]) => (
            <div key={key} className="slides-role">
              <small>{label(key)}</small>
              <Color label={'Theme ' + key} value={c} set={(v, j) => deck('theme/' + key, v, j)} />
            </div>
          ))}
      </Section>
    </>
  )
}
// This slide, and what is the same on all of them.
export function Setup({ f, d, s }: Common & { s: Page }) {
  const deck = fields((key, v, j) => update(f, d.id, key, v, j)),
    page = fields((key, v, j) => update(f, s.id, key, v, j))
  const ratio = Object.entries(presets).find(([, size]) => size[0] === d.w && size[1] === d.h)?.[0] ?? 'custom'
  return (
    <>
      <Section title="This slide">
        {page.field('name', 'Name', s.name ?? '')}
        {page.opt('transition', 'Transition', s.transition ?? 'none', transitions)}
        <Switch label="Skip when presenting" on={!!s.hidden} set={(v) => update(f, s.id, 'hidden', v)} />
      </Section>
      <Section title="All slides">
        <Select
          label="Page size"
          value={ratio}
          options={options([...Object.keys(presets), 'custom'])}
          set={(v) => {
            const [w, h] = presets[v as keyof typeof presets] ?? [d.w, d.h]
            f.edit([{ id: d.id, set: { w, h } }], 'Changed page size')
          }}
        />
        <Row>
          {deck.num('w', 'Width', d.w, 32, 10000)}
          {deck.num('h', 'Height', d.h, 32, 10000)}
        </Row>
        {deck.field('footer', 'Footer', d.footer ?? '')}
        <Switch label="Slide numbers" on={!!d.numbers} set={(v) => update(f, d.id, 'numbers', v)} />
      </Section>
    </>
  )
}
export const transitions = ['none', 'fade', 'push', 'wipe', 'zoom'] as const
export function Background({ f, d, s, picture }: Common & { s: Page; picture: () => void }) {
  const page: SetField = (key, v, j) => update(f, s.id, key, v, j)
  return (
    <Section title="Fill">
      <Select
        label="Kind"
        options={options(['solid', 'gradient', 'picture'])}
        value={s.picture ? 'picture' : s.gradient ? 'gradient' : 'solid'}
        set={(v) =>
          v === 'picture'
            ? picture()
            : f.edit([{ id: s.id, set: { gradient: v === 'gradient' ? { from: 'background', to: 'surface' } : null, picture: null } }], 'Changed background')
        }
      />
      {s.picture && <Button onClick={picture}>Replace picture</Button>}
      {s.gradient && !s.picture && (
        <>
          <Paint label="From" d={d} value={s.gradient.from} set={(v, j) => page('gradient/from', v, j)} />
          <Paint label="To" d={d} value={s.gradient.to} set={(v, j) => page('gradient/to', v, j)} />
          {fields(page).num('gradient/angle', 'Angle', s.gradient.angle ?? 0, -360, 360)}
        </>
      )}
    </Section>
  )
}
// Where the chosen objects are.
export function Arrange({ d, chosen, action, set }: Chosen) {
  const b = chosen[0],
    { num } = fields(set)
  return (
    <>
      <Section title="Order">
        <div className="slides-pair">
          <Button onClick={() => action('front')}>
            <BringToFront />
            To front
          </Button>
          <Button onClick={() => action('back')}>
            <SendToBack />
            To back
          </Button>
        </div>
      </Section>
      <Section title={chosen.length > 1 ? 'Align to each other' : 'Align to the slide'}>
        <div className="slides-pair">
          {(
            [
              ['left', AlignStartVertical, 'Left'],
              ['top', AlignStartHorizontal, 'Top'],
              ['center', AlignCenterVertical, 'Center'],
              ['middle', AlignCenterHorizontal, 'Middle'],
              ['right', AlignEndVertical, 'Right'],
              ['bottom', AlignEndHorizontal, 'Bottom'],
            ] as const
          ).map(([key, Icon, name]) => (
            <Button key={key} tip={'Align ' + key} onClick={() => action(key)}>
              <Icon />
              {name}
            </Button>
          ))}
        </div>
        {chosen.length > 2 && (
          <div className="slides-pair">
            <Button onClick={() => action('horizontal')}>
              <AlignHorizontalSpaceAround />
              Space across
            </Button>
            <Button onClick={() => action('vertical')}>
              <AlignVerticalSpaceAround />
              Space down
            </Button>
          </div>
        )}
      </Section>
      <Section title="Size and place">
        <Row>
          {num('w', 'W', b.w, 0.01)}
          {num('h', 'H', b.h, 0.01)}
        </Row>
        <Row>
          {num('x', 'X', b.x, -d.w * 4)}
          {num('y', 'Y', b.y, -d.h * 4)}
        </Row>
        {num('rotate', 'Angle', b.rotate ?? 0)}
      </Section>
    </>
  )
}
// Every text setting on a text with parts of its own look has to reach these too.
export function typeOf(f: WorkFile, chosen: Box[]): SetField {
  return (key, value, join) => {
    const edits = chosen
      .filter((c) => !c.locked)
      .map((c) => {
        const set: Record<string, unknown> = { [key]: value }
        if (['font', 'size', 'bold', 'italic', 'underline', 'strike', 'color'].includes(key) && c.runs)
          set.runs = c.runs.map((r) => ({ ...Object.fromEntries(Object.entries(r).filter(([k]) => k !== key)), ...(key === 'strike' && value ? { strike: true } : {}) }))
        if (key === 'strike') delete set.strike
        if (paragraphKeys.includes(key) && c.paragraphs)
          set.paragraphs = c.paragraphs.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== key)))
        return { id: c.id, set }
      })
    f.edit(edits, 'Changed text ' + key, join)
  }
}
const paragraphKeys = ['align', 'list', 'level', 'lineHeight', 'spaceBefore', 'spaceAfter', 'leftIndent', 'firstIndent', 'bulletColor', 'bulletChar']
function ParagraphSettings({ f, d, chosen }: Common & { chosen: Box[] }) {
  const b = chosen[0],
    [index, select] = useState(-1)
  const block = paragraphs(b),
    i = chosen.length === 1 && index < block.length ? index : -1
  const p = i < 0 ? paragraphs({ ...b, paragraphs: undefined })[0] : block[i]
  const setBox = typeOf(f, chosen)
  const change: SetField = (key, value, join) => {
    if (i < 0) return setBox(key, value, join)
    if (b.locked) return
    const saved = f.get(b.id)?.paragraphs as Box['paragraphs']
    const next = Array.from({ length: Math.max(saved?.length ?? 0, i + 1) }, (_, j) => ({ ...saved?.[j] }))
    if (value === null) delete next[i][key as keyof NonNullable<Box['paragraphs']>[number]]
    else Object.assign(next[i], { [key]: value })
    update(f, b.id, 'paragraphs', next, join)
  }
  const { num, opt } = fields(change),
    indent = indents(p, b.size)
  return (
    <>
      {chosen.length === 1 && block.length > 1 && (
        <Select label="Apply to" value={String(i)} options={[
          { value: '-1', label: 'Whole box' },
          ...block.map((_, j) => ({ value: String(j), label: 'Paragraph ' + (j + 1) })),
        ]} set={(v) => select(Number(v))} />
      )}
      {i >= 0 && opt('align', 'Alignment', p.align, ['left', 'center', 'right', 'justify'])}
      {opt('list', 'List', p.list, ['none', 'bullet', 'number'])}
      <Row>
        {num('level', 'List level', p.level, 0, 8)}
        {num('lineHeight', 'Line spacing', p.lineHeight, 0.5, 5, 0.05)}
      </Row>
      <Row>
        {num('spaceBefore', 'Space before', p.spaceBefore ?? 0, 0)}
        {num('spaceAfter', 'Space after', p.spaceAfter ?? 0, 0)}
      </Row>
      <Row>
        {num('leftIndent', 'Left indent', indent.left, 0)}
        {num('firstIndent', 'First line indent', indent.first)}
      </Row>
      {p.list !== 'none' && <Paint label="Marker color" value={p.bulletColor ?? p.runs[0]?.color ?? b.color} d={d} set={(v, j) => change('bulletColor', v, j)} />}
      {p.list === 'bullet' && <Text label="Marker character" value={p.bulletChar ?? '•'} set={(v) => change('bulletChar', v.replace(/[\r\n\t]/g, '').slice(0, 8) || null)} />}
    </>
  )
}
export const wordy = (list: Box[]) => list.length > 0 && list.every((b) => b.type === 'text' || (b.type === 'shape' && b.shape !== 'line'))
// What there is no room for in the toolbar.
export function Details({ f, d, chosen, action, picture, set }: Chosen & { picture: () => void }) {
  const b = chosen[0],
    { num, opt, field } = fields(set)
  return (
    <>
      {chosen.length === 1 && (
        <>
          {b.type === 'image' && b.source && <Linked file={f} item={b} />}
          {b.type === 'image' && (
            <Section title="Picture">
              <Button onClick={picture}>Replace picture</Button>
              {field('alt', 'Alt text', b.alt ?? '')}
              {opt('fit', 'Fit', b.fit ?? 'cover', ['cover', 'contain', 'stretch'])}
              {num('radius', 'Radius', b.radius ?? 0, 0)}
              <small>Crop</small>
              {[
                ['left', 'right'],
                ['top', 'bottom'],
              ].map(([a, z]) => (
                <Row key={a}>
                  {[a, z].map((key) => {
                    const crop: Record<string, number> = b.crop ?? { left: 0, right: 0, top: 0, bottom: 0 }
                    return (
                      <Num
                        key={key}
                        label={label(key)}
                        value={crop[key] * 100}
                        min={0}
                        max={Math.max(0, 99 - crop[key === a ? z : a] * 100)}
                        unit="%"
                        set={(v, j) => set('crop', { ...crop, [key]: v / 100 }, j)}
                      />
                    )
                  })}
                </Row>
              ))}
            </Section>
          )}
          {(b.type === 'shape' || b.type === 'icon') && (
            <Section title={label(b.type)}>
              {b.type === 'shape' && opt('shape', 'Shape', b.shape!, shapes)}
              {b.shape === 'rect' && num('radius', 'Radius', b.radius ?? 0, 0)}
              {num('weight', b.shape === 'line' ? 'Thickness' : 'Border', b.weight ?? (b.shape === 'line' ? 5 : 2), 0, 1e6, b.type === 'icon' ? 0.25 : 1)}
              {(b.shape === 'path' || b.type === 'icon') && (
                <Text
                  label="Path"
                  value={b.path ?? ''}
                  set={(v) => {
                    if (/^[Mm][MmLlHhVvCcSsQqTtAaZzEe0-9.,+\s-]*$/.test(v)) set('path', v)
                  }}
                />
              )}
            </Section>
          )}
          {(b.type === 'table' || b.type === 'chart') && (
            <Section title={label(b.type)}>
              {b.chart ? (
                opt('chart', 'Chart type', b.chart, chartTypes)
              ) : (
                <>
                  <Switch label="Header row" on={b.header !== false} set={(v) => set('header', v)} />
                  {num('size', 'Text size', b.size, 1, 2000)}
                </>
              )}
              <Button className="w-main" onClick={() => action('data')}>
                {b.chart ? 'Edit data' : 'Edit cells'}
              </Button>
            </Section>
          )}
        </>
      )}
      {wordy(chosen) && (
        <Section title="Text">
          {opt('vertical', 'Position', b.vertical ?? 'top', ['top', 'middle', 'bottom'])}
          <ParagraphSettings key={b.id} f={f} d={d} chosen={chosen} />
          {num('padding', 'Padding', b.padding ?? 0, 0, 1000)}
          <Switch label="Shrink to fit" on={!!b.shrink} set={(v) => set('shrink', v)} />
        </Section>
      )}
    </>
  )
}
