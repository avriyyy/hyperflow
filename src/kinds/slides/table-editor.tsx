import { useRef, useState, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Combine, Minus, Plus, Split } from 'lucide-react'
import type { WorkFile } from '../../work/file'
import { Button, Dialog, Num, Row, Section, Select, Switch } from '../../work/parts'
import { Undo } from '../../work/undo'
import { label, options, Paint } from './inspector'
import { color, type Box, type Deck } from './layout'
import { heights, tableCells, widths } from './draw'
import { cellKey, cellRange, columnCount, rangeKeys, reshape, sides, spans } from './table'

export function TableEditor({ b, d, f, close }: { b: Box; d: Deck; f: WorkFile; close: () => void }) {
  const [selection, select] = useState({ from: '0,0', to: '0,0' }),
    [draft, write] = useState<{ key: string; text: string }>(),
    [side, border] = useState<(typeof sides)[number]>('top')
  const drag = useRef<{ key: string; x: number; y: number }>(undefined),
    grid = useRef<HTMLDivElement>(null)
  const range = cellRange(b, selection.from, selection.to)
  const cells = tableCells(d, b)
  const selected = new Set(rangeKeys(range))
  const first = cells[range.row].find((c) => c.column === range.column) ?? cells.flat()[0]
  const edge = first.borders?.[side]
  const present = [...new Set(spans(b).flat().filter(Boolean))]
  const inside = present.filter((m) => selected.has(cellKey(m!.row, m!.column)))
  const singleMerge = inside.length === 1 && range.rowspan === inside[0]!.rowspan && range.colspan === inside[0]!.colspan
  const edit = (set: Record<string, unknown>, title: string, join?: string) => !b.locked && f.edit([{ id: b.id, set }], title, join && b.id + ' ' + join)
  const format = (key: string, value: unknown, join?: string) => {
    const set: Record<string, unknown> = {}
    for (const cell of selected) {
      set['styles/' + cell + '/' + key] = value
      if (key === 'padding') set['styles/' + cell + '/insets'] = null
    }
    edit(set, 'Styled table cells', join)
  }
  function save(c: typeof first, key: string, text: string) {
    if (text !== c.runs[0].text) edit({ ['cellText/' + key]: text }, 'Edited table cell')
    write(undefined)
  }
  function paste(value: string, row: number, column: number) {
    const patch = value.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').slice(0, 200 - row)
      .map((line) => line.split('\t').slice(0, 40 - column))
    const h = Math.max(b.cells!.length, row + patch.length),
      w = Math.max(columnCount(b), column + Math.max(...patch.map((line) => line.length)))
    const changed: Record<string, unknown> = {}
    patch.forEach((line, r) => line.forEach((cell, c) => {
      changed['cellText/' + cellKey(row + r, column + c)] = cell.slice(0, 4000)
    }))
    if (h !== b.cells!.length || w !== columnCount(b))
      changed.cells = Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => b.cells![r]?.[c] ?? ''))
    edit(changed, 'Pasted table cells')
    write(undefined)
  }
  function shape(axis: 'row' | 'column', op: Parameters<typeof reshape>[3], index = range[axis]) {
    const field = axis === 'row' ? 'heights' : 'widths'
    const fresh = { ...b, ...f.get(b.id) } as Box
    const next = reshape({ ...fresh, [field]: axis === 'row' ? heights(fresh) : widths(fresh) }, axis, index, op)
    if (!next) return false
    edit(next.fields, { add: 'Added', remove: 'Removed', before: 'Moved', after: 'Moved' }[op] + ' table ' + axis)
    const key = axis === 'row' ? cellKey(next.index, range.column) : cellKey(range.row, next.index)
    select({ from: key, to: key })
    return true
  }
  function tab(e: KeyboardEvent<HTMLInputElement>, key: string) {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return
    const inputs = [...grid.current!.querySelectorAll<HTMLInputElement>('input[data-key]')]
    const next = inputs[inputs.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)]
    if (!next && e.shiftKey) return
    if (next) {
      e.preventDefault()
      next.focus()
    } else if (b.cells!.length < 200 && !b.locked) {
      e.preventDefault()
      e.currentTarget.blur()
      if (shape('row', 'add', b.cells!.length - 1)) {
        requestAnimationFrame(() => grid.current?.querySelector<HTMLInputElement>('input[data-key="' + cellKey(b.cells!.length, 0) + '"]')?.focus())
      }
    }
  }
  return (
    <Dialog title="Table cells" close={close} wide>
      <div className="slides-table-editor" onPointerUp={() => { drag.current = undefined }}>
        <div>
          <div className="slides-grid slides-table-grid" ref={grid}>
            <table style={{ minWidth: columnCount(b) * 98 }}>
              <colgroup>{widths(b).map((w, i) => <col key={i} style={{ width: w / b.w * 100 + '%' }} />)}</colgroup>
              <tbody>
                {cells.map((row, i) => <tr key={i}>
                  {row.map((c) => {
                    const key = cellKey(i, c.column)
                    return (
                      <td key={key} rowSpan={c.merge?.rowspan} colSpan={c.merge?.colspan} data-selected={selected.has(key) || undefined}
                        style={{ background: color(d, c.fill), color: color(d, c.color) }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return
                          const start = e.shiftKey ? selection.from : key
                          drag.current = { key: start, x: e.clientX, y: e.clientY }
                          select({ from: start, to: key })
                          if (e.shiftKey) e.preventDefault()
                        }}
                        onPointerEnter={(e) => {
                          if (drag.current && e.buttons === 1) select({ from: drag.current.key, to: key })
                        }}
                        onPointerMove={(e) => {
                          const origin = drag.current
                          if (origin && e.buttons === 1 && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 5 && origin.key !== key)
                            window.getSelection()?.removeAllRanges()
                        }}>
                        <input data-key={key} aria-label={'Row ' + (i + 1) + ' column ' + (c.column + 1)}
                          style={{ fontWeight: c.bold ? 700 : 400, fontStyle: c.italic ? 'italic' : 'normal', textAlign: c.align }}
                          value={draft?.key === key ? draft.text : c.runs[0].text} maxLength={4000} readOnly={!!b.locked}
                          onFocus={() => { if (!drag.current) select({ from: key, to: key }) }}
                          onChange={(e) => write({ key, text: e.target.value })}
                          onBlur={() => { if (draft?.key === key) save(c, key, draft.text) }}
                          onPaste={(e) => {
                            const value = e.clipboardData.getData('text/plain')
                            if (!/[\t\r\n]/.test(value) || b.locked) return
                            e.preventDefault()
                            paste(value, i, c.column)
                          }}
                          onKeyDown={(e) => {
                            tab(e, key)
                            if (e.key === 'Enter') e.currentTarget.blur()
                          }} />
                      </td>
                    )
                  })}
                </tr>)}
              </tbody>
            </table>
          </div>
          <Row>
            <Button tip="Add row" disabled={b.cells!.length >= 200} onClick={() => shape('row', 'add')}><Plus />Row</Button>
            <Button tip="Remove row" disabled={b.cells!.length <= 1} onClick={() => shape('row', 'remove')}><Minus /></Button>
            <Button tip="Move row up" disabled={range.row === 0} onClick={() => shape('row', 'before')}><ArrowUp /></Button>
            <Button tip="Move row down" disabled={range.row === b.cells!.length - 1} onClick={() => shape('row', 'after')}><ArrowDown /></Button>
          </Row>
          <Row>
            <Button tip="Add column" disabled={columnCount(b) >= 40} onClick={() => shape('column', 'add')}><Plus />Column</Button>
            <Button tip="Remove column" disabled={columnCount(b) <= 1} onClick={() => shape('column', 'remove')}><Minus /></Button>
            <Button tip="Move column left" disabled={range.column === 0} onClick={() => shape('column', 'before')}><ArrowLeft /></Button>
            <Button tip="Move column right" disabled={range.column === columnCount(b) - 1} onClick={() => shape('column', 'after')}><ArrowRight /></Button>
          </Row>
          <Row>
            <Button tip="Merge cells" disabled={selected.size < 2 || singleMerge} onClick={() => edit({ merges: [...present.filter((m) => !inside.includes(m)), range] }, 'Merged cells')}><Combine />Merge</Button>
            <Button tip="Split cells" disabled={!inside.length} onClick={() => edit({ merges: present.filter((m) => !inside.includes(m)) }, 'Split cells')}><Split />Split</Button>
            <Undo file={f} />
            <Button className="w-main" onClick={close}>Done</Button>
          </Row>
        </div>
        <div className="slides-cell-format">
          <Section title="Cell format">
            <Paint label="Fill" value={first.fill} d={d} set={(v, j) => format('fill', v, j)} />
            <Paint label="Text color" value={first.color} d={d} set={(v, j) => format('color', v, j)} />
            <Row>
              <Switch label="Bold" on={!!first.bold} set={(v) => format('bold', v)} />
              <Switch label="Italic" on={!!first.italic} set={(v) => format('italic', v)} />
            </Row>
            <Row>
              <Num label="Text size" value={first.size} min={1} max={2000} set={(v, j) => format('size', v, j)} />
              <Num label="Padding" value={first.padding} min={0} max={1000} set={(v, j) => format('padding', v, j)} />
            </Row>
            <Select label="Alignment" value={first.align ?? 'left'} options={options(['left', 'center', 'right', 'justify'])} set={(v) => format('align', v)} />
            <Select label="Position" value={first.vertical} options={options(['top', 'middle', 'bottom'])} set={(v) => format('vertical', v)} />
            <Num label="Row height" value={heights(b)[range.row]} min={1} max={b.cells!.length === 1 ? 1e6 : Math.max(1, b.h)} set={(v, j) => {
              const values = heights(b)
              if (values.length === 1) return edit({ h: v, heights: [v] }, 'Changed row height', j)
              const height = Math.min(v, b.h - 0.01 * (values.length - 1))
              const scale = (b.h - height) / (b.h - values[range.row])
              edit({ heights: values.map((h, i) => i === range.row ? height : h * scale) }, 'Changed row height', j)
            }} />
          </Section>
          <Section title="Border">
            <Select label="Side" value={side} options={sides.map((value) => ({ value, label: label(value) }))} set={(v) => border(v as typeof side)} />
            <Switch label="Show border" on={!!edge && !edge.none} set={(v) => format('borders/' + side + '/none', !v)} />
            <Paint label="Border color" value={edge?.color ?? 'text'} d={d} set={(v, j) => format('borders/' + side + '/color', v, j)} />
            <Num label="Border weight" value={edge?.weight ?? 1} min={0} max={100} set={(v, j) => format('borders/' + side + '/weight', v, j)} />
          </Section>
        </div>
      </div>
    </Dialog>
  )
}
