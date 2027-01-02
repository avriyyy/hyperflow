import { useEffect, useState } from 'react'
import { FileText } from 'lucide-react'
import type { CoverPlan, DocumentChoice } from '../kinds/doc/template'
import { api, message } from '../studio/client'
import { Button, Dialog, toast } from '../work/parts'
import type { TemplateCard } from './model'
import { added } from './shelf'

type Preview = CoverPlan & { image?: string }
type Props = { file: { id: string; name: string }; flush?(id: string): Promise<void>; close(): void }
export function SaveFormat({ file, flush, close }: Props) {
  const [title, rename] = useState(file.name.slice(0, 100))
  const [error, fail] = useState(''), [busy, saving] = useState(false)
  const [plan, show] = useState<Preview>(), [choice, change] = useState<DocumentChoice>()
  const [updated, refresh] = useState(0)
  useEffect(() => {
    let active = true
    const timer = setTimeout(async () => {
      try {
        if (!choice) await flush?.(file.id)
        const preview = await api<Preview>('templates/document', { project: file.id, format: choice })
        if (active) { show(preview); fail('') }
      } catch (err) { if (active) fail(message(err)) }
    }, choice ? 240 : 0)
    return () => { clearTimeout(timer); active = false }
  }, [file.id, choice, updated, flush])
  const format = choice ?? (plan && { through: plan.through, fields: {}, version: plan.version } as DocumentChoice)
  const rows = plan?.rows.filter(row => row.block < (format?.through ?? 0)) ?? []
  const value = (row: CoverPlan['rows'][number]) => format?.fields[row.key] ?? row.name
  const empty = rows.some(row => value(row) && !value(row).trim())
  async function save() {
    if (!format || !title.trim() || busy || empty) return
    try {
      saving(true)
      await flush?.(file.id)
      const card = await api<TemplateCard>('templates', { project: file.id, title: title.trim(), format })
      added(card)
      toast.show('Saved to Library. Type # in an agent chat to use it.')
      close()
    } catch (err) { fail(message(err)); saving(false) }
  }
  return <Dialog title="Save as template" wide close={close}>
    <form className="w-form w-save-format" onSubmit={e => { e.preventDefault(); void save() }}>
      <label>Template name<input required maxLength={100} value={title} onChange={e => rename(e.target.value)} /></label>
      {plan && format ? <div className="w-format-review">
        <div className="w-format-sample">
          {format.through && plan.image ? <img alt="Template cover preview" src={plan.image} /> : <FileText />}
          <strong>{plan.paper} · {plan.body}</strong>
          <small>{plan.line} spacing · {plan.first} mm indent · {plan.citation}</small>
        </div>
        <div className="w-format-options">
          <label>Cover through
            <select value={format.through} onChange={ev => change({ ...format, through: Number(ev.target.value) })}>
              <option value="0">No cover, styles only</option>
              {plan.blocks.map((text, i) => <option key={i} value={i + 1}>{i + 1}. {text}</option>)}
            </select>
          </label>
          <p>Page setup, headings, numbering, lists, captions, tables and citation style carry over. Body text and references stay in the original.</p>
          {!!rows.length && <>
            <div className="w-format-pair"><b>Cover text</b><b>Placeholder</b></div>
            <div className="w-format-fields">
              {rows.map(row => {
                const name = value(row)
                const set = (name: string) => change({ ...format, fields: { ...format.fields, [row.key]: name } })
                return <div key={row.key} className="w-format-pair">
                  <label title={row.text}>
                    <input type="checkbox" checked={!!name} disabled={row.fixed} onChange={e => set(e.target.checked ? row.name || 'Field' : '')} />
                    <span>{row.text}</span>
                  </label>
                  {name || format.fields[row.key] === ' ' ? <input aria-label={'Placeholder for ' + row.text} value={name === ' ' ? '' : name}
                    readOnly={row.fixed} maxLength={80} onChange={ev => set(ev.target.value.replace(/[{}]/g, '') || ' ')} />
                    : <small>Keep original</small>}
                </div>
              })}
            </div>
            <p>Checked values become empty fields. Review unchecked text and cover images before saving.</p>
          </>}
        </div>
      </div> : !error && <p role="status">Reading the cover and document styles…</p>}
      {error && <p role="alert">{error} <Button onClick={() => { change(undefined); show(undefined); refresh(n => n + 1); fail('') }}>Reload</Button></p>}
      <div className="w-end">
        <Button onClick={close}>Cancel</Button>
        <Button className="w-main" type="submit" disabled={!plan || busy || !title.trim() || !!error || empty}>{busy ? 'Saving…' : 'Save template'}</Button>
      </div>
    </form>
  </Dialog>
}
