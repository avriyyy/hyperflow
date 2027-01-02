import { useState } from 'react'
import { ChevronLeft, ChevronRight, LocateFixed, Search } from 'lucide-react'
import { Linked } from '../../work/part-picker'
import { Button, Color, Num, PropertyTabs, Row, Section, Select, Switch, Text, toast } from '../../work/parts'
import { captionNumbering, cellText, face, plain, role, words, type Block, type Table, type TextBlock } from './data'
import { applyGuesses, sameName, spots } from './fields'
import type { Prose } from './prose'
import { ProgramDialog } from '../../work/program-dialog'
import { formatListing, listings, type Listing } from './listing'

export const title = (s: string) => s.replace(/([A-Z\d])/g, ' $1').replace(/^./, (v) => v.toUpperCase())
export const options = (list: string[]) => list.map((value) => ({ value, label: title(value) }))
// What this document asks for, as a form. Whoever fills it in never touches the format.
const batch = 7
function Fields({ engine: e, guesses }: { engine: Prose; guesses: Prose['guesses'] }) {
  const [query, search] = useState('')
  const [page, turn] = useState(0)
  const list = e.fields
  if (!list.length)
    return (
      <Section title="Fill in">
        <p className="doc-hint">
          {guesses.length === 1 ? 'One part' : guesses.length + ' parts'} of this document may differ each time: {guesses.slice(0, 4).map((g) => g.name).join(', ')}
          {guesses.length > 4 ? ' and more' : ''}.
        </p>
        <Button className="w-text" onClick={() => e.file.edit(applyGuesses(e.book, guesses), 'Made fields')}>
          Make them fields
        </Button>
      </Section>
    )
  const filter = list.length > batch ? sameName(query) : ''
  const results = filter ? list.filter((f) => sameName(f.name).includes(filter)) : list
  const last = Math.max(0, Math.ceil(results.length / batch) - 1)
  const start = Math.min(page, last) * batch
  return (
    <Section title={list.some((f) => !f.value) ? 'Fill in' : 'Filled in'} action={last > 0 && (
      <div className="doc-field-pages">
        <small aria-live="polite">{start + 1}–{Math.min(results.length, start + batch)} of {results.length}</small>
        <Button tip="Previous fields" disabled={!start} onClick={() => turn(start / batch - 1)}><ChevronLeft /></Button>
        <Button tip="Next fields" disabled={page >= last} onClick={() => turn(page + 1)}><ChevronRight /></Button>
      </div>
    )}>
      {list.length > batch && (
        <div className="w-field doc-field-search">
          <Search />
          <input type="search" placeholder="Search fields" aria-label="Search fields" value={query}
            onKeyDown={(ev) => ev.stopPropagation()}
            onChange={(ev) => { search(ev.target.value); turn(0) }} />
        </div>
      )}
      {!results.length && <p className="doc-hint">No matching fields</p>}
      {results.slice(start, start + batch).map((f) => (
        <div className="doc-fill" key={sameName(f.name)} title={f.name}>
          <Text label={f.name} value={f.value} placeholder="Empty"
            live={f.ids.some((id) => ['text', 'footnote', 'table'].includes(e.file.get(id)?.type ?? ''))}
            set={(v) => e.fill(f.name, v)} />
          <Button
            tip={'Show ' + f.name + ' on the page'}
            onClick={() => {
              const b = e.book.blocks.find((b) => b.id === f.ids[0])
              const s = b?.type === 'text' ? spots(b.runs).find((s) => sameName(s.name) === sameName(f.name)) : undefined
              if (s) e.go(b!.id, s.from, s.to)
              else if (b) e.select(b.id)
            }}
          >
            <LocateFixed />
          </Button>
        </div>
      ))}
    </Section>
  )
}
function CodeSection({ engine: e, b }: { engine: Prose; b: TextBlock }) {
  const [original, set] = useState<Listing>()
  const group = (b.style === 'code' || b.runs.some(r => r.code || r.text.trimStart().startsWith('```')))
    ? listings(e.file.items).find(g => g.ids.includes(b.id)) : undefined
  if (!group && !original) return null
  return (
    <Section title="Code">
      {group && <Button className="w-text" onClick={() => set(group)}>Format as code</Button>}
      {original && <ProgramDialog initial={original} close={() => set(undefined)} add={input => {
        const current = listings(e.file.items).find(g => g.id === original.id)
        if (!current || current.text !== original.text || current.start !== original.start ||
            current.ids.length !== original.ids.length || original.ids.some((id, i) => current.ids[i] !== id)) {
          toast.show('The code changed. Open it again to see the latest version.')
          return
        }
        e.file.edit(formatListing(e.file.items, current, input), 'Formatted code')
        e.select(current.id)
      }} />}
    </Section>
  )
}

export function Inspector({ engine: e }: { engine: Prose }) {
  const b = e.item,
    { styles } = e.book,
    { block: section, page: p } = e.section
  function set(id: string, k: string, v: unknown, join?: string) {
    const [key, sub] = k.split('/')
    const onSection = section && id === section.id
    const fields = onSection && sub
      ? { ['setup/' + key]: { ...(p[key as keyof typeof p] as object), [sub]: v } }
      : { [onSection ? 'setup/' + k : k]: v }
    e.file.edit([{ id, set: fields }], 'Changed ' + k.split('/').at(-1), join)
  }
  function field(id: string, k: string, value: number, unit: string, min = 0, max = 500, step = 1) {
    return (
      <Num
        key={k}
        label={title(k.split('/').at(-1)!)}
        value={value}
        set={(v, j) => set(id, k, v, j)}
        unit={unit}
        min={min}
        max={max}
        step={step}
      />
    )
  }
  const f = b?.type === 'text' ? face(styles, role(b), b.format) : undefined
  const guesses = e.fields.length ? [] : e.guesses
  const format = (
    <>
      {b && <ObjectPanel key={b.id} engine={e} b={b} />}
      {b?.type === 'text' && <CodeSection key={b.id} engine={e} b={b} />}
      {f && b?.type === 'text' && (
        <Section title="Paragraph" action={<small>{title(role(b))}</small>}>
          <Num label="Line spacing" value={f.lineHeight?.points ?? f.line} unit={f.lineHeight ? 'pt' : '×'}
            min={f.lineHeight ? 1 : 0.5} max={f.lineHeight ? 1200 : 12} step={f.lineHeight ? 1 : 0.1}
            set={(v, j) => e.spacing(f.lineHeight ? { lineHeight: { ...f.lineHeight, points: v } } : { line: v, lineHeight: null }, j)}
            end={<Button tip="Line spacing options" onClick={() => e.actions.menu('spacing')}>{f.lineHeight ? (f.lineHeight.rule === 'exact' ? 'Exactly' : 'At least') : 'Multiple'} ▾</Button>} />
          <Row>
            <Num label="Before" value={f.before} set={(v, j) => e.spacing({ before: v }, j)} unit="pt" min={0} max={1200} />
            <Num label="After" value={f.after} set={(v, j) => e.spacing({ after: v }, j)} unit="pt" min={0} max={1200} />
          </Row>
          <Row>
            {field(b.id, 'format/left', f.left, 'mm', 0, 500, 0.1)}
            {field(b.id, 'format/right', f.right, 'mm', 0, 500, 0.1)}
          </Row>
          {field(b.id, 'format/first', f.first, 'mm', -100, 500, 0.1)}
          <Switch label="Keep with next" on={f.keep} set={(v) => set(b.id, 'format/keep', v)} />
          <Switch label="Page break before" on={f.pageBreak} set={(v) => set(b.id, 'format/pageBreak', v)} />
          <Select
            label="Numbering"
            options={options(['none', 'decimal', 'chapter', 'alpha', 'roman', 'number'])}
            value={f.numbering}
            set={(v) => set(b.id, 'format/numbering', v)}
          />
          <Button
            className="w-text"
            onClick={() => {
              const r = b.runs[0]
              const saved = {
                ...f,
                font: r?.font ?? f.font,
                size: r?.size ?? f.size,
                weight: r?.bold ? 700 : f.weight,
                color: r?.color ?? f.color,
              }
              set(styles.id, 'names/' + role(b), saved)
            }}
          >
            Update {title(role(b))} to match
          </Button>
        </Section>
      )}
    </>
  )
  const page = (
    <>
      <Section title={section ? "Section page setup" : "Page setup"}>
        <Row>
          <Select
            label="Paper"
            options={options(['A4', 'Letter', 'Legal', 'F4', 'custom']).map((o) => ({
              ...o,
              label: o.value === 'custom' ? 'Custom' : o.value,
            }))}
            value={p.paper}
            set={(v) => set(p.id, 'paper', v)}
          />
          <Select
            label="Orientation"
            bare
            options={options(['portrait', 'landscape'])}
            value={p.landscape ? 'landscape' : 'portrait'}
            set={(v) => set(p.id, 'landscape', v === 'landscape')}
          />
        </Row>
        {p.paper === 'custom' && (
          <Row>
            {field(p.id, 'width', p.width, 'mm', 40, 1200)}
            {field(p.id, 'height', p.height, 'mm', 40, 1200)}
          </Row>
        )}
        <Row>
          {field(p.id, 'top', p.top, 'mm', 0, 250, 0.1)}
          {field(p.id, 'bottom', p.bottom, 'mm', 0, 250, 0.1)}
        </Row>
        <Row>
          {field(p.id, 'left', p.left, 'mm', 0, 250, 0.1)}
          {field(p.id, 'right', p.right, 'mm', 0, 250, 0.1)}
        </Row>
        <Row>
          {field(p.id, 'columns', p.columns, '', 1, 8)}
          {field(p.id, 'gap', p.gap, 'mm')}
        </Row>
        {!section && <Text label="Language" value={p.language} set={(v) => set(p.id, 'language', v)} />}
      </Section>
      <Section title="Headers and footers" fold="shut">
        <Switch label="Different first page" on={p.differentFirst} set={(v) => set(p.id, 'differentFirst', v)} />
        {(['header', 'footer', 'firstHeader', 'firstFooter'] as const).map((key) =>
          !key.startsWith('first') || p.differentFirst ? (
            <details key={key} className="doc-details">
              <summary>{title(key)}</summary>
              {(['left', 'center', 'right'] as const).map((s) => (
                <Text
                  key={s}
                  label={title(s)}
                  placeholder="{page}, {pages}, {chapter}"
                  value={p[key]?.[s] ?? ''}
                  set={(v) => set(p.id, key + '/' + s, v)}
                />
              ))}
              {field(p.id, key + '/distance', p[key]?.distance ?? 12.7, 'mm', 0, 200, 0.1)}
            </details>
          ) : null,
        )}
        <Select
          label="Numbers"
          options={options(['decimal', 'upperRoman', 'lowerRoman', 'upperLetter', 'lowerLetter'])}
          value={p.numbers}
          set={(v) => set(p.id, 'numbers', v)}
        />
        <Switch label="Show page numbers" on={p.showNumbers} set={(v) => set(p.id, 'showNumbers', v)} />
        {section && (
          <Switch label="Restart numbering" on={section.setup?.start !== undefined} set={(v) => set(p.id, 'start', v ? 1 : null)} />
        )}
        <Row>
          {(!section || section.setup?.start !== undefined) && field(p.id, 'start', p.start, '', 0, 9999)}
          <Button className="w-text" onClick={() => set(p.id, 'footer/right', '{page}')}>
            Add page number
          </Button>
        </Row>
      </Section>
    </>
  )
  const tabs = [{ name: 'Page', content: page }]
  if (b) tabs.unshift({ name: 'Format', content: format })
  if (e.fields.length || guesses.length) {
    const count = e.fields.filter((f) => !f.value).length
    return <PropertyTabs tabs={[...tabs, { name: 'Fields', count, content: <Fields engine={e} guesses={guesses} /> }]} />
  }
  return b ? <PropertyTabs tabs={tabs} /> : page
}

function ObjectPanel({ engine: e, b }: { engine: Prose; b: Block }) {
  const [r, setR] = useState(0),
    [c, setC] = useState(0)
  if (b.type === 'text') return null
  function edit(set: Record<string, unknown>, join?: string) {
    e.file.edit([{ id: b.id, set }], 'Edited ' + b.type, join)
  }
  function caption(block: Extract<Block, { type: 'table' | 'image' | 'equation' }>) {
    return <>
      <Text label="Caption" value={block.caption ?? ''} set={(v) => edit({ caption: v || null })} />
      <Select label="Caption numbering" options={options([...captionNumbering])}
        value={block.captionNumber ?? (block.type === 'equation' && block.numbered ? 'document' : 'none')}
        set={(v) => edit({ captionNumber: v })} />
    </>
  }
  function table(t: Table) {
    const row = t.rows[r] ?? t.rows[0],
      cell = row[c] ?? row[0],
      widths = t.widths.slice(),
      rows = t.rows.map((a) => a.slice())
    if (!cell) return null
    function change(fields: object) {
      rows[r][c] = { ...cell, ...fields }
      edit({ rows })
    }
    const merged = rows.some((row) => row.some((v) => v.rows || v.span))
    return (
      <>
        <div className="doc-grid">
          {t.rows.map((a, i) => (
            <div key={i}>
              {a.map((v, j) => (
                <button
                  key={j}
                  aria-label={'Row ' + (i + 1) + ' column ' + (j + 1)}
                  aria-pressed={i === r && j === c}
                  style={{ flex: v.span ?? 1 }}
                  onClick={() => {
                    setR(i)
                    setC(j)
                  }}
                >
                  {plain(v.runs) || ' '}
                </button>
              ))}
            </div>
          ))}
        </div>
        <Text key={r + '-' + c} label="Cell" value={plain(cell.runs)} set={(value) => change({ runs: cellText(cell, value) })} />
        <Num
          label="Column width"
          value={widths[c] ?? 30}
          unit="mm"
          min={1}
          max={500}
          set={(v, j) => {
            widths[c] = v
            edit({ widths }, j)
          }}
        />
        <Switch label="Repeat header row" on={!!t.header} set={(v) => edit({ header: v })} />
        <Row>
          <Button
            className="w-text"
            onClick={() => {
              rows.splice(
                r + 1,
                0,
                widths.map(() => ({ runs: [] })),
              )
              edit({ rows })
            }}
          >
            Add row
          </Button>
          <Button
            className="w-text"
            disabled={rows.length === 1}
            onClick={() => {
              rows.splice(r, 1)
              setR(0)
              setC(0)
              edit({ rows })
            }}
          >
            Remove row
          </Button>
        </Row>
        <Row>
          <Button
            className="w-text"
            disabled={merged}
            onClick={() => {
              const w = widths[c] / 2
              widths.splice(c, 1, w, w)
              rows.forEach((a) => a.splice(c + 1, 0, { runs: [] }))
              edit({ widths, rows })
            }}
          >
            Add column
          </Button>
          <Button
            className="w-text"
            disabled={merged || widths.length === 1}
            onClick={() => {
              widths.splice(c, 1)
              rows.forEach((a) => a.splice(c, 1))
              setC(0)
              edit({ widths, rows })
            }}
          >
            Remove column
          </Button>
        </Row>
        <Row>
          <Button
            className="w-text"
            disabled={!row[c + 1] || !!cell.rows || !!row[c + 1]?.rows}
            onClick={() => {
              const next = rows[r].splice(c + 1, 1)[0]
              change({
                runs: [...cell.runs, ...(cell.runs.length && next.runs.length ? [{ text: ' ' }] : []), ...next.runs],
                span: (cell.span ?? 1) + (next.span ?? 1),
              })
            }}
          >
            Merge right
          </Button>
          <Button
            className="w-text"
            disabled={!cell.span}
            onClick={() => {
              rows[r].splice(c + 1, 0, ...Array.from({ length: (cell.span ?? 1) - 1 }, () => ({ runs: [] })))
              change({ span: undefined })
            }}
          >
            Split cell
          </Button>
        </Row>
        <Color label="Cell fill" value={cell.fill ?? '#ffffff'} set={(fill) => change({ fill })} />
        <Color label="Borders" value={t.border ?? '#a0a5ae'} set={(border, j) => edit({ border }, j)} />
      </>
    )
  }
  return (
    <>
    {b.type === 'image' && b.source && <Linked file={e.file} item={b} />}
    <Section title={title(b.type)}>
      {b.type === 'table' && table(b)}
      {['table', 'image', 'equation'].some((type) => type === b.type) && caption(b as Extract<Block, { type: 'table' | 'image' | 'equation' }>)}
      {b.type === 'equation' && <Button className="w-text" onClick={() => e.actions.menu('edit-equation')}>Edit equation</Button>}
      {b.type === 'toc' && (
        <>
          {(!b.list || b.list === 'contents') && <Num label="Heading depth" value={b.depth ?? 4} min={1} max={4} set={(depth) => edit({ depth })} />}
          <Switch label="Dot leaders" on={b.dots ?? false} set={(dots) => edit({ dots })} />
        </>
      )}
      {b.type === 'image' && (
        <>
          <Text label="Alt text" value={b.alt ?? ''} set={(alt) => edit({ alt })} />
          <Num
            label="Width"
            unit="mm"
            value={b.width}
            min={1}
            max={500}
            set={(width, j) => edit({ width, height: (width * (b.height ?? b.width)) / b.width }, j)}
          />
          <Select
            label="Position"
            value={b.fixed ? 'fixed' : b.wrap ? 'wrap ' + b.wrap : (b.align ?? 'left')}
            options={options(['left', 'center', 'right', 'wrap left', 'wrap right', 'fixed'])}
            set={(v) =>
              edit({
                align: v === 'fixed' || v.includes(' ') ? null : v,
                wrap: v.split(' ')[1] ?? null,
                fixed: v === 'fixed' ? { x: 15, y: 12, page: e.page + 1 } : null,
              })
            }
          />
          {b.fixed && (
            <Row>
              {(['x', 'y'] as const).map((k) => (
                <Num key={k} label={k.toUpperCase()} value={b.fixed![k]} unit="mm" set={(v, j) => edit({ ['fixed/' + k]: v }, j)} />
              ))}
            </Row>
          )}
        </>
      )}
      {b.type === 'signature' &&
        b.signers.map((s, i) => (
          <div className="doc-fields" key={i}>
            {(['name', 'role', 'place', 'date'] as const).map((k) => (
              <Text
                key={k}
                label={title(k)}
                value={s[k] ?? ''}
                set={(v) => edit({ signers: b.signers.map((x, j) => (i === j ? { ...x, [k]: v } : x)) })}
              />
            ))}
          </div>
        ))}
      {b.type === 'footnote' && <Text label="Note" area value={words(b)} set={(text) => edit({ runs: [{ text }] })} />}
      <Button className="w-text" onClick={() => e.file.edit([{ id: b.id, drop: true }], 'Removed ' + b.type)}>
        Remove {b.type}
      </Button>
    </Section>
    </>
  )
}

export function Find({ engine: e, close }: { engine: Prose; close: () => void }) {
  const [q, query] = useState(''),
    [v, replace] = useState(''),
    [i, next] = useState(-1)
  const matches = q
    ? e.book.blocks.flatMap((b) => {
        if (b.type !== 'text') return []
        const s = words(b).toLowerCase(),
          out: { b: TextBlock; at: number }[] = []
        for (let at = s.indexOf(q.toLowerCase()); at >= 0; at = s.indexOf(q.toLowerCase(), at + q.length)) out.push({ b, at })
        return out
      })
    : []
  function jump(j: number) {
    if (!matches.length) return
    const n = (j + matches.length) % matches.length,
      m = matches[n]
    next(n)
    e.go(m.b.id, m.at, m.at + q.length)
  }
  function apply(all = false) {
    const selected = all ? matches : [matches[Math.max(0, i)]],
      values = new Map<string, TextBlock['runs']>()
    for (const m of selected.reverse()) {
      if (!m) continue
      const rs = values.get(m.b.id) ?? m.b.runs
      let pos = 0
      values.set(
        m.b.id,
        rs.flatMap((run) => {
          const a = pos
          pos += run.text.length
          if (pos <= m.at || a >= m.at + q.length) return [run]
          const text = (a <= m.at ? run.text.slice(0, m.at - a) + v : '') + run.text.slice(Math.max(0, m.at + q.length - a))
          return text ? [{ ...run, text }] : []
        }),
      )
    }
    e.file.edit(
      [...values].map(([id, runs]) => ({ id, set: { runs } })),
      'Replaced text',
    )
    next(-1)
  }
  return (
    <div
      className="doc-find"
      onKeyDown={(ev) => {
        ev.stopPropagation()
        if (ev.key === 'Escape') close()
        if (ev.key === 'Enter') jump(i + 1)
      }}
    >
      <Row>
        <input
          autoFocus
          aria-label="Find"
          type="search"
          placeholder="Find"
          value={q}
          onChange={(ev) => {
            query(ev.target.value)
            next(-1)
          }}
        />
        <input aria-label="Replace with" placeholder="Replace with" value={v} onChange={(ev) => replace(ev.target.value)} />
      </Row>
      <Row>
        <small>{matches.length} found</small>
        <Button onClick={() => jump(i + 1)}>Next</Button>
        <Button onClick={() => apply()}>Replace</Button>
        <Button onClick={() => apply(true)}>All</Button>
        <Button onClick={close}>Close</Button>
      </Row>
    </div>
  )
}
