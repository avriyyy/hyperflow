import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, Dialog, Menu, Switch } from '../../work/parts'
import { face, lineOf, role, type Face, type Style } from './data'
import type { Prose } from './prose'

export function SpacingMenu({ engine: e, f, open }: { engine: Prose; f: Face; open(): void }) {
  const current = f.lineHeight
  const label = current ? current.points + ' pt' : String(f.line)
  return (
    <Menu
      label="Line spacing"
      value={current ? 'fixed' : String(f.line)}
      options={[
        ...Array.from(new Set([1, 1.15, 1.3, 1.5, 2, ...(!current ? [f.line] : [])]))
          .sort((a, b) => a - b).map(n => ({ value: String(n), label: String(n), group: 'Line spacing' })),
        ...(current ? [{ value: 'fixed', label: (current.rule === 'exact' ? 'Exactly ' : 'At least ') + label }] : []),
        '-',
        { value: 'custom', label: 'Line spacing options…', about: 'Multiple, At least, Exactly' },
        { value: 'before', label: (f.before ? 'Remove' : 'Add') + ' space before paragraph', hint: (f.before || 6) + ' pt' },
        { value: 'after', label: (f.after ? 'Remove' : 'Add') + ' space after paragraph', hint: (f.after || 6) + ' pt' },
      ]}
      pick={v => {
        if (v === 'custom' || v === 'fixed') return open()
        if (v === 'before' || v === 'after') e.spacing({ [v]: f[v] ? 0 : 6 })
        else e.spacing({ line: Number(v), lineHeight: null })
        e.view.focus()
      }}
      button={show => (
        <Button tip="Line spacing" onClick={show}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 5h12M10 12h12M10 19h12M5 3v18M2 6l3-3 3 3M2 18l3 3 3-3" />
          </svg>
          {label}
          <ChevronDown />
        </Button>
      )}
    />
  )
}

export function SpacingDialog({ engine: e, close }: { engine: Prose; close(): void }) {
  const b = e.item
  const f = b?.type === 'text' ? face(e.book.styles, role(b), b.format) : face(e.book.styles)
  const [rule, setRule] = useState<'multiple' | 'exact' | 'atLeast'>(f.lineHeight?.rule ?? 'multiple')
  const [multiple, setMultiple] = useState(String(f.line))
  const [points, setPoints] = useState(String(f.lineHeight?.points ?? lineOf(f)))
  const [contextual, setContextual] = useState(f.contextual)
  const fixed = rule !== 'multiple'
  return (
    <Dialog title="Line and paragraph spacing" close={close}>
      <form className="doc-spacing" onSubmit={ev => {
        ev.preventDefault()
        const form = new FormData(ev.currentTarget)
        // Only change the requested settings, so a selection can span several styles.
        const patch: Style = {}
        if (fixed) {
          if (rule !== f.lineHeight?.rule || +points !== f.lineHeight.points)
            patch.lineHeight = { rule, points: +points }
        } else if (f.lineHeight || +multiple !== f.line) {
          patch.lineHeight = null
          patch.line = +multiple
        }
        for (const k of ['before', 'after'] as const) {
          const value = Number(form.get(k))
          if (value !== f[k]) patch[k] = value
        }
        if (contextual !== f.contextual) patch.contextual = contextual
        if (Object.keys(patch).length) e.spacing(patch)
        close()
        e.view.focus()
      }}>
        <label>Line spacing
          <select value={rule} onChange={ev => setRule(ev.target.value as typeof rule)}>
            <option value="multiple">Multiple</option>
            <option value="atLeast">At least</option>
            <option value="exact">Exactly</option>
          </select>
        </label>
        <label>{fixed ? 'Height (pt)' : 'Lines (×)'}
          <input type="number" required min={fixed ? 1 : 0.5} max={fixed ? 1200 : 12} step="any"
            value={fixed ? points : multiple} onChange={ev => (fixed ? setPoints : setMultiple)(ev.target.value)} />
        </label>
        <label>Before paragraph (pt)
          <input type="number" name="before" min="0" max="1200" step="any" defaultValue={f.before} required />
        </label>
        <label>After paragraph (pt)
          <input type="number" name="after" min="0" max="1200" step="any" defaultValue={f.after} required />
        </label>
        <Switch label="Skip spacing between paragraphs of the same style" on={contextual} set={setContextual} />
        <footer>
          <Button className="w-text" onClick={close}>Cancel</Button>
          <Button type="submit" className="w-main">Apply</Button>
        </footer>
      </form>
    </Dialog>
  )
}
