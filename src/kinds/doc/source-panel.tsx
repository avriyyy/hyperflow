import { useState } from 'react'
import { Button, Dialog, Row, Select, Switch, Text } from '../../work/parts'
import { many, newId } from '../../work/model'
import type { Prose } from './prose'
import { lookupDoi, parseSources } from './source-import'
import { citationStyles, sourceFields, sourceLink, sourceTypes, validDoi, type Citation, type SourceFields } from './sources'

const choices = (values: readonly string[]) => values.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))
const empty: SourceFields = { kind: 'article', title: '', authors: [] }
const names = (authors: SourceFields['authors'] = []) => authors.map((a) => a.literal ? '{' + a.family + '}' :
  [a.family, a.given].filter(Boolean).join(', ')).join('\n')
const parseNames = (text: string) => text.split('\n').flatMap<SourceFields['authors'][number]>((s) => {
  const [family, given] = s.trim().split(/,\s*/, 2)
  if (!family) return []
  return /^\{.+\}$/.test(family) ? [{ family: family.slice(1, -1), literal: true }] : [{ family, given }]
})
const fields = [
  ['container', 'Journal, book, or website'], ['publisher', 'Publisher or institution'], ['place', 'Place'],
  ['date', 'Publication date'], ['edition', 'Edition'], ['volume', 'Volume'], ['issue', 'Issue'],
  ['pages', 'Page range'], ['number', 'Report or thesis number'], ['doi', 'DOI'], ['url', 'URL'], ['accessed', 'Date accessed'],
] as const
export function Sources({ engine: e, close }: { engine: Prose; close(): void }) {
  const [editing, edit] = useState<string>(),
    [draft, change] = useState<SourceFields>(empty),
    [paste, setPaste] = useState(''),
    [doi, setDoi] = useState(''),
    [busy, setBusy] = useState(false),
    [error, fail] = useState('')
  const add = (sources: SourceFields[]) => {
    const keys = many(sources.length, e.file.in().at(-1)?.at)
    e.file.edit(sources.map((data, i) => ({ id: newId(), data: { ...data, type: 'source', at: keys[i] } })), 'Added sources')
  }
  function open(id: string) {
    const source = e.book.sources.find((s) => s.id === id)
    if (source) {
      const { id: _, at: __, type: ___, in: ____, ...fields } = source
      change(fields)
    } else change(empty)
    fail('')
    edit(id)
  }
  async function lookup() {
    setBusy(true)
    fail('')
    try {
      change(await lookupDoi(doi))
      edit('')
    } catch (err) {
      fail((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function save() {
    const valid = sourceFields.safeParse(draft)
    if (!valid.success) {
      fail('Check the source field “' + String(valid.error.issues[0].path[0]) + '”.')
      return
    }
    if (!valid.data.title) { fail('Enter a title for the source.'); return }
    if (draft.doi && !validDoi(draft.doi)) { fail('Enter a DOI or a doi.org link.'); return }
    if (draft.url && !sourceLink({ url: draft.url })) { fail('Enter a public http or https source URL.'); return }
    const before = editing && e.file.get(editing)
    if (before) e.file.edit([{ id: before.id, data: { ...valid.data, type: 'source', at: before.at } }], 'Edited source')
    else add([valid.data])
    edit(undefined)
    fail('')
  }
  return (
    <Dialog title="Sources" close={close}>
      <div className="doc-source-form">
        {editing !== undefined ? (
          <>
            <Select label="Type" options={choices(sourceTypes)} value={draft.kind} set={(kind) => change({ ...draft, kind: kind as SourceFields['kind'] })} />
            <Text label="Title" value={draft.title} set={(title) => change({ ...draft, title })} />
            <Text area label="Authors, one per line" placeholder="Family name, given name" value={names(draft.authors)} set={(v) => change({ ...draft, authors: parseNames(v) })} />
            <Text label="Year" value={String(draft.year ?? '')} set={(v) => change({ ...draft, year: v.trim() ? Number(v) : undefined })} />
            <details className="doc-details">
              <summary>Publication details</summary>
              <Text area label="Editors, one per line" value={names(draft.editors)} set={(v) => change({ ...draft, editors: parseNames(v) })} />
              {fields.map(([key, label]) => <Text key={key} label={label} value={draft[key] ?? ''} set={(v) => change({ ...draft, [key]: v.trim() || undefined })} />)}
            </details>
            <Row>
              <Button className="w-text" onClick={() => { edit(undefined); fail('') }}>Back</Button>
              {editing && <Button className="w-text" onClick={() => {
                e.file.edit([{ id: editing, drop: true }], 'Removed source')
                edit(undefined)
                fail('')
              }}>Remove source</Button>}
              <Button className="w-main" onClick={save}>Save source</Button>
            </Row>
          </>
        ) : (
          <>
            <Select label="Citation style" options={choices(citationStyles)} value={e.book.page.citationStyle ?? 'APA 7'}
              set={(v) => e.file.edit([{ id: e.book.page.id, set: { citationStyle: v } }], 'Changed citation style')} />
            <Button className="w-text" onClick={() => open('')}>Add source by hand</Button>
            <details className="doc-details">
              <summary>Import sources</summary>
              <Text label="DOI" value={doi} set={setDoi} />
              <Button className="w-text" disabled={busy} onClick={() => void lookup()}>{busy ? 'Looking up DOI…' : 'Look up DOI'}</Button>
              <Text area label="BibTeX or RIS" value={paste} set={setPaste} />
              <Button className="w-text" onClick={() => {
                try { add(parseSources(paste)); setPaste(''); fail('') }
                catch (err) { fail((err as Error).message) }
              }}>Import records</Button>
            </details>
            {e.book.sources.length === 0 && <p>No sources yet.</p>}
            <ul className="doc-source-list">
              {e.book.sources.map((source) => (
                <li key={source.id}>
                  <Button className="w-text" onClick={() => open(source.id)}>{source.title || 'Untitled source'}</Button>
                  {sourceLink(source) ? <a href={sourceLink(source)} title={sourceLink(source)} target="_blank" rel="noopener noreferrer">Source</a>
                    : <small>No link</small>}
                  {!e.layout.references.cited.has(source.id) && <small>Not cited</small>}
                </li>
              ))}
            </ul>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
export function Cite({ engine: e, close, sources }: { engine: Prose; close(): void; sources(): void }) {
  const [selected, select] = useState<Citation['sources']>([]), [narrative, setNarrative] = useState(false)
  return (
    <Dialog title="Insert citation" close={close}>
      <div className="doc-source-form">
        <Select label="Add a source to this citation" options={e.book.sources.filter((s) => !selected.some((x) => x.id === s.id))
          .map((s) => ({ value: s.id, label: s.title || 'Untitled source' }))} set={(id) => select([...selected, { id }])} />
        {selected.map(({ id, page }) => (
          <div key={id}>
            <p>{e.book.sources.find((s) => s.id === id)?.title}</p>
            <Text label="Cited page or range" value={page ?? ''} set={(v) => select(selected.map((s) => s.id === id ? { id, page: v.slice(0, 500) } : s))} />
            <Button className="w-text" onClick={() => select(selected.filter((s) => s.id !== id))}>Remove from citation</Button>
          </div>
        ))}
        <Switch label="Narrative citation" on={narrative} set={setNarrative} />
        <Row>
          <Button className="w-text" onClick={sources}>Manage sources</Button>
          <Button className="w-main" disabled={!selected.length} onClick={() => { close(); e.cite({ sources: selected, narrative }) }}>Insert citation</Button>
        </Row>
      </div>
    </Dialog>
  )
}
