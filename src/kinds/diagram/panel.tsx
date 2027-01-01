import { useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Italic,
  Lock,
  Unlock,
  Group,
  Ungroup,
  Trash2,
  Copy,
  Plus,
  Minus,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignStartVertical,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  AlignStartHorizontal,
  AlignEndHorizontal,
  AlignHorizontalJustifyCenter,
} from 'lucide-react'
import { useItem, type WorkFile } from '../../work/file'
import { Linked } from '../../work/part-picker'
import { Section, Row, Text, Num, Select, Button, Color, Switch, Segments, toast } from '../../work/parts'
import { Font } from '../../work/font'
import type { Edit } from '../../work/model'
import { heads, shapes, dimensions, paint, type Page, type Block, type Link } from './schema'
import { align, group, erase, order } from './commands'
import type { Canvas } from './canvas'
import type { Layout } from './layout'

export const title = (s: string) => s[0].toUpperCase() + s.slice(1).replace(/[A-Z]/g, (c) => ' ' + c.toLowerCase())
const options = (names: readonly string[]) => names.map((value) => ({ value, label: title(value) }))
const alignments = [
  ['left', AlignStartVertical],
  ['center', AlignHorizontalJustifyCenter],
  ['right', AlignEndVertical],
  ['top', AlignStartHorizontal],
  ['middle', AlignVerticalJustifyCenter],
  ['bottom', AlignEndHorizontal],
  ['horizontal', AlignHorizontalDistributeCenter],
  ['vertical', AlignVerticalDistributeCenter],
] as const
export function Panel({
  file,
  page,
  ids,
  canvas,
  importText,
}: {
  file: WorkFile
  page: Page
  ids: string[]
  canvas: () => Canvas | undefined
  importText: () => void
}) {
  const n = useItem<Block | Link>(file, ids[0] ?? '')
  const [keep, preserve] = useState(false),
    [mode, direction] = useState<Layout>(page.direction ?? 'LR')
  const one = ids.length === 1
  function change(set: Record<string, unknown>, join?: string) {
    if (!n) return
    const edits: Edit[] = []
    for (const id of ids) {
      const item = file.get(id)
      if (!item || (item.locked && !('locked' in set))) continue
      if (n.type !== item.type && !Object.keys(set).every((k) => ['locked', 'stroke', 'weight', 'dash'].includes(k))) continue
      edits.push({ id, set })
    }
    file.edit(edits, 'Changed ' + n.type, join)
  }
  const update = (set: Record<string, unknown>, join?: string) => file.edit([{ id: page.id, set }], 'Changed page', join)
  const layout = (
    <Section title="Layout">
      <Select
        label="Direction"
        value={mode}
        options={[
          { value: 'LR', label: 'Left to right' },
          { value: 'TB', label: 'Top down' },
          { value: 'tree', label: 'Tree' },
          { value: 'mindmap', label: 'Mind map' },
        ]}
        set={(v) => direction(v as Layout)}
      />
      <Num label="Gap" unit="px" min={16} max={500} value={page.gap ?? 96} set={(gap, j) => update({ gap }, j)} />
      <Switch label="Keep placed shapes" on={keep} set={preserve} />
      <Button className="w-main" onClick={() => void canvas()?.tidy(mode, keep)}>
        {n ? 'Tidy selection' : 'Tidy up'}
      </Button>
    </Section>
  )
  if (!n || !['shape', 'table', 'group', 'link', 'ink'].includes(n.type))
    return (
      <>
        <Section title="Page">
          <Text label="Name" value={page.name} set={(v) => update({ name: v.trim().slice(0, 200) || page.name })} />
          <Select
            label="Look"
            value={page.look ?? 'clean'}
            options={[
              { value: 'clean', label: 'Clean' },
              { value: 'sketch', label: 'Hand drawn' },
            ]}
            set={(look) =>
              file.edit(
                file
                  .in()
                  .filter((i) => i.type === 'page')
                  .map((i) => ({ id: i.id, set: { look } })),
                'Changed diagram look',
              )
            }
          />
        </Section>
        {layout}
        <Section title="Create">
          <Button onClick={importText}>From Mermaid</Button>
        </Section>
      </>
    )
  const b = n.type === 'link' ? undefined : dimensions(n),
    style = paint(n, page)
  return (
    <>
      <Section
        title={one ? title(n.type === 'shape' ? (n.symbol?.split('.').at(-1)!.replace(/[_-]/g, ' ') ?? n.shape ?? 'rounded') : n.type) : ids.length + ' selected'}
        action={
          <Button tip={n.locked ? 'Unlock' : 'Lock'} onClick={() => change({ locked: !n.locked })}>
            {n.locked ? <Lock /> : <Unlock />}
          </Button>
        }
      >
        {!n.locked && (
          <>
            {b && one && (
              <>
                <Row>
                  {(['x', 'y', 'w', 'h'] as const).slice(0, 2).map((k) => (
                    <Num key={k} label={k.toUpperCase()} min={-1e7} max={1e7} value={b[k]} set={(v, j) => change({ [k]: v }, j)} />
                  ))}
                </Row>
                <Row>
                  {(['w', 'h'] as const).map((k) => (
                    <Num key={k} label={k.toUpperCase()} min={8} max={1e6} value={b[k]} set={(v, j) => change({ [k]: v }, j)} />
                  ))}
                </Row>
                {n.type !== 'group' && n.type !== 'link' && (
                  <Row>
                    <Num label="Angle" unit="°" min={-360} max={360} value={n.rotation ?? 0} set={(rotation, j) => change({ rotation }, j)} />
                    {n.type === 'shape' && (
                      <Num
                        label="Radius"
                        min={0}
                        max={10000}
                        value={n.radius ?? (n.shape === 'rectangle' ? 0 : 10)}
                        set={(radius, j) => change({ radius }, j)}
                      />
                    )}
                  </Row>
                )}
                <Switch label="Pin for layout" on={!!n.pinned} set={(pinned) => change({ pinned })} />
              </>
            )}
            {n.type === 'shape' && (
              <>
                <Select
                  label="Shape"
                  value={n.shape ?? 'rounded'}
                  options={options(shapes.filter((s) => s !== 'picture' || !!n.picture))}
                  set={(shape) => change({ shape, stencil: null, symbol: null })}
                />
                {n.shape === 'icon' && (
                  <Select
                    label="Icon"
                    value={n.icon ?? 'server'}
                    options={options(['server', 'user', 'mail', 'globe', 'check'])}
                    set={(icon) => change({ icon })}
                  />
                )}
              </>
            )}
            {one && n.source && <Linked file={file} item={n} />}
            {n.type === 'group' && (
              <Select
                label="Group type"
                value={n.kind ?? 'group'}
                options={options(['group', 'container', 'swimlane'])}
                set={(kind) => change({ kind })}
              />
            )}
            {!one && (
              <div className="diagram-align">
                {alignments.map(([v, Icon]) => (
                  <Button key={v} tip={(v.endsWith('al') ? 'Distribute ' : 'Align ') + v} onClick={() => align(file, ids, v)}>
                    <Icon />
                  </Button>
                ))}
              </div>
            )}
            <Row>
              <Button tip="Send to back" onClick={() => order(file, ids, false)}>
                <ArrowDownToLine />
              </Button>
              <Button tip="Bring to front" onClick={() => order(file, ids, true)}>
                <ArrowUpToLine />
              </Button>
              {(!one || n.type === 'group') && (
                <Button
                  tip={one ? 'Ungroup' : 'Group'}
                  onClick={() => {
                    const c = canvas()
                    if (c) c.select(group(file, c.s, ids))
                  }}
                >
                  {one ? <Ungroup /> : <Group />}
                </Button>
              )}
              <Button tip="Duplicate" onClick={() => canvas()?.duplicate()}>
                <Copy />
              </Button>
              <Button
                tip="Delete"
                onClick={() => {
                  const c = canvas()
                  if (c) {
                    erase(file, c.s, ids)
                    c.select([])
                  }
                }}
              >
                <Trash2 />
              </Button>
            </Row>
          </>
        )}
      </Section>
      {!n.locked && (
        <>
          {n.type === 'link' ? (
            <Section title="Connection">
              <Select
                label="Route"
                options={options(['elbow', 'straight', 'curved'])}
                value={n.line ?? 'elbow'}
                set={(line) => change({ line, via: null })}
              />
              <Row>
                {(['start', 'end'] as const).map((k) => (
                  <Select
                    key={k}
                    label={title(k)}
                    options={options(heads)}
                    value={n[k] ?? (k === 'end' ? 'arrow' : 'none')}
                    set={(v) => change({ [k]: v })}
                  />
                ))}
              </Row>
              {(['startLabel', 'label', 'endLabel'] as const).map((k) => (
                <Text key={k} label={title(k)} value={n[k] ?? ''} set={(v) => change({ [k]: v.slice(0, 200) })} />
              ))}
            </Section>
          ) : (
            n.type !== 'ink' && (
              <>
                <Section title="Text">
                  {one && (
                    <Text
                      label="Label"
                      value={n.text?.map((r) => r.text).join('') ?? ''}
                      set={(v) => change({ text: [{ ...n.text?.[0], text: v.slice(0, 100000) }] })}
                    />
                  )}
                  <Row>
                    <Num label="Size" min={1} max={500} value={n.size ?? 15} set={(size, j) => change({ size }, j)} />
                    <div className="diagram-align">
                      {(
                        [
                          ['bold', Bold],
                          ['italic', Italic],
                        ] as const
                      ).map(([k, Icon]) => (
                        <Button
                          key={k}
                          tip={title(k)}
                          on={!!n.text?.[0]?.[k]}
                          onClick={() => {
                            const edits: Edit[] = []
                            for (const id of ids) {
                              const target = file.get(id) as Block
                              if (target && !target.locked && target.type === n.type)
                                edits.push({ id, set: { text: (target.text ?? [{ text: '' }]).map((r) => ({ ...r, [k]: !n.text?.[0]?.[k] })) } })
                            }
                            file.edit(edits, 'Formatted labels')
                          }}
                        >
                          <Icon />
                        </Button>
                      ))}
                    </div>
                  </Row>
                  <Font label="Font" value={n.font ?? page.font ?? 'Inter'} set={(font) => change({ font: font ?? null })} />
                  <Segments
                    label="Align text"
                    value={n.align ?? 'center'}
                    options={[
                      { value: 'left', label: 'Left', icon: <AlignLeft /> },
                      { value: 'center', label: 'Center', icon: <AlignCenter /> },
                      { value: 'right', label: 'Right', icon: <AlignRight /> },
                    ]}
                    set={(align) => change({ align })}
                  />
                  <Color label="Text color" value={n.color ?? '#202b41'} set={(color, j) => change({ color }, j)} />
                </Section>
                {one && n.type === 'table' && (
                  <Section
                    title="Rows"
                    action={
                      <Button tip="Add row" onClick={() => change({ rows: [...n.rows, { name: 'field' }], h: null })}>
                        <Plus />
                      </Button>
                    }
                  >
                    {n.rows.map((row, i) => (
                      <div key={i} className="diagram-row">
                        {(['key', 'name', 'type'] as const).map((k) => (
                          <Text
                            key={k}
                            label={title(k)}
                            value={row[k] ?? ''}
                            set={(v) => change({ rows: n.rows.map((r, j) => (i === j ? { ...r, [k]: v.slice(0, 200) } : r)) })}
                          />
                        ))}
                        <Button
                          tip="Delete row"
                          onClick={() => {
                            const edits: Edit[] = [{ id: n.id, set: { rows: n.rows.filter((_, j) => i !== j), h: null } }]
                            for (const link of canvas()?.s.attached.get(n.id) ?? []) {
                              for (const key of ['from', 'to'] as const) {
                                const at = link[key]
                                if ('id' in at && at.id === n.id && at.row !== undefined && at.row >= i)
                                  edits.push({ id: link.id, set: { [key + '/row']: at.row === i ? null : at.row - 1 } })
                              }
                            }
                            file.edit(edits, 'Removed a row')
                          }}
                        >
                          <Minus />
                        </Button>
                      </div>
                    ))}
                  </Section>
                )}
                <Section title="Fill">
                  <Color label="Fill" value={style.fill} set={(fill, j) => change({ fill }, j)} clear={() => change({ fill: '#ffffff00' })} />
                </Section>
              </>
            )
          )}
          <Section title="Stroke">
            {page.palette?.length ? (
              <Select
                label="Brand role"
                value={n.role ?? ''}
                options={[{ value: '', label: 'Custom' }, ...page.palette.map((c) => ({ value: c.name, label: c.name }))]}
                set={(v) => change({ role: v || null, stroke: null, ...(n.type === 'link' || n.type === 'ink' ? {} : { fill: null }) })}
              />
            ) : null}
            <Color label="Stroke" value={style.stroke} set={(stroke, j) => change({ stroke }, j)} />
            <Row>
              <Num label="Width" min={0} max={100} step={0.5} value={n.weight ?? 1.6} set={(weight, j) => change({ weight }, j)} />
              <Select
                label="Dash"
                bare
                value={n.dash ?? 'solid'}
                options={options(['solid', 'dashed', 'dotted'])}
                set={(dash) => change({ dash })}
              />
            </Row>
          </Section>
          {!one && layout}
        </>
      )}
    </>
  )
}
