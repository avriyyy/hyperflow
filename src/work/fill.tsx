import { useEffect, useState } from 'react'
import type { Filled } from './fill-sheet'
import { api, loadAccount, message } from '../studio/client'
import type { Account } from '../studio/model'
import type { WorkFile } from './file'
import { about, urlOf } from './kinds'
import { Button, Dialog } from './parts'
import { folderOf, tabsOf } from './places'
import './send.css'

export function Fill({ a, file, close }: { a: Account; file: WorkFile; close(): void }) {
  const self = a.projects.find((p) => p.id === file.id)
  const sheets = tabsOf(a, folderOf(a, self), self?.org ?? '').filter((f) => f.kind === 'sheet')
  const [sheet, choose] = useState(sheets[0]?.id ?? ''),
    [tab, turn] = useState<string>(),
    [nameBy, call] = useState<string>(),
    [combined, join] = useState(false),
    // Without a choice: every row.
    [rows, pick] = useState<number[]>()
  const [found, show] = useState<Filled>(),
    most = found?.most ?? 200,
    [made, finish] = useState<Filled['files']>(),
    [busy, wait] = useState<'' | 'look' | 'make'>('look'),
    [err, fail] = useState('')
  const kind = file.about.kind as 'doc' | 'slides',
    what = kind === 'doc' ? 'document' : 'deck',
    Icon = about(kind).icon
  const ask = async (more: object) => {
    // What was typed a moment ago counts too.
    await file.flush()
    return api<Filled>('work/' + file.id + '/fill', { sheetId: sheet, tab, nameBy, combined, rows, ...more })
  }
  useEffect(() => {
    if (!sheet || made || rows?.length === 0) return
    let off = false
    wait('look')
    const timer = setTimeout(
      () =>
        ask({ dryRun: true, look: true }).then(
          (v) => {
            if (off) return
            show(v)
            fail('')
            wait('')
            if (!rows && v.list.length > v.most) pick(v.list.slice(0, v.most).map((r) => r.row))
          },
          (e) => !off && (fail(message(e)), show(undefined), wait('')),
        ),
      found ? 250 : 0,
    )
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [sheet, tab, nameBy, combined, rows])
  async function make() {
    wait('make')
    fail('')
    try {
      const { files } = await ask({})
      finish(files)
      await loadAccount()
    } catch (e) {
      fail(message(e))
    }
    wait('')
  }
  const title = 'Fill ' + file.about.name + ' from a sheet'
  if (made)
    return (
      <Dialog title={made.length === 1 ? '1 file is ready' : made.length + ' files are ready'} close={close}>
        <p>They are in the same project. This {what} and the sheet are as they were.</p>
        <ul className="w-new-files">
          {made.map((f) => (
            <li key={f.fileId}>
              <a href={urlOf({ id: f.fileId, kind })} onClick={close}>
                <Icon />
                {f.name}
              </a>
            </li>
          ))}
        </ul>
        <div className="w-end">
          <Button className="w-main" onClick={close}>
            Done
          </Button>
        </div>
      </Dialog>
    )
  if (!sheets.length)
    return (
      <Dialog title={title} close={close}>
        <p>There is no sheet in this project yet. Add one with the names of the columns in its first row, or move one here.</p>
      </Dialog>
    )
  const list = found?.list ?? [],
    chosen = new Set(rows ?? list.map((r) => r.row)),
    count = chosen.size
  const problems = found?.problems ?? []
  const set = (next: Set<number>) => pick(next.size === list.length && list.length <= most ? undefined : list.map((r) => r.row).filter((r) => next.has(r)))
  return (
    <Dialog title={title} close={close} wide>
      <div className="w-fill" aria-busy={!!busy}>
        <div className="w-pick">
          <label>
            Sheet
            <select
              value={sheet}
              onChange={(e) => {
                choose(e.target.value)
                turn(undefined)
                call(undefined)
                pick(undefined)
                show(undefined)
              }}
            >
              {sheets.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          {found && found.tabs.length > 1 && (
            <label>
              Page
              <select
                value={found.tab}
                onChange={(e) => {
                  turn(e.target.value)
                  call(undefined)
                  pick(undefined)
                }}
              >
                {found.tabs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Make
            <select value={combined ? 'one' : 'each'} onChange={(e) => join(e.target.value === 'one')}>
              <option value="each">One file per row</option>
              <option value="one">One file with all rows</option>
            </select>
          </label>
          {found && !combined && (
            <label>
              Name the files by
              <select value={found.nameBy} onChange={(e) => call(e.target.value)}>
                {found.columns.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {!found && !err && <p role="status">Reading the sheet…</p>}
        {found && found.matches.length + found.missing.length > 0 && (
          <div className="w-match">
            <section>
              <h3>{found.preview ? 'Row ' + found.preview.row + ' as an example' : 'Names in this ' + what}</h3>
              <dl>
                {found.matches.map((name) => [
                  <dt key={name}>{name}</dt>,
                  <dd key={name + ' value'}>{found.preview?.values.find((v) => v.name === name)?.value || <small>Empty</small>}</dd>,
                ])}
                {found.missing.map((name) => [
                  <dt key={name}>{name}</dt>,
                  <dd key={name + ' value'} data-missing="">
                    No column with this name
                  </dd>,
                ])}
              </dl>
            </section>
            {found.picture && (
              <figure data-old={busy === 'look'}>
                <img src={found.picture} alt={'The ' + what + ' with row ' + found.preview!.row} />
              </figure>
            )}
          </div>
        )}
        {list.length > 0 && (
          <section>
            <div className="w-count-line">
              <h3>
                {count} of {found!.more ? 'more than ' : ''}
                {list.length} {list.length === 1 ? 'row' : 'rows'}
              </h3>
              <Button className="w-text" onClick={() => set(count ? new Set() : new Set(list.slice(0, most).map((r) => r.row)))}>
                {count ? 'Choose none' : list.length > most ? 'Choose the first ' + most : 'Choose all'}
              </Button>
            </div>
            <ul className="w-ticks" aria-label="Rows">
              {list.map((r) => (
                <li key={r.row}>
                  <label className="w-tick">
                    <input
                      type="checkbox"
                      checked={chosen.has(r.row)}
                      onChange={(e) => {
                        const next = new Set(chosen)
                        if (e.target.checked) next.add(r.row)
                        else next.delete(r.row)
                        set(next)
                      }}
                    />
                    <span>{r.name}</span>
                    <small>{r.row}</small>
                  </label>
                </li>
              ))}
            </ul>
            {list.length > most && <p>{most} rows at once is the most. Do the others after these.</p>}
          </section>
        )}
        {found?.notes.map((n) => <p key={n}>{n}</p>)}
        {(err || problems.length > 0) && <p role="alert">{err || problems.slice(0, 6).join(' ')}</p>}
        <div className="w-end">
          <Button onClick={close}>Cancel</Button>
          <Button className="w-main" disabled={!!busy || !count || !found || found.problems.length > 0} onClick={() => void make()}>
            {busy === 'make' ? 'Making…' : combined || count === 1 ? 'Make 1 file' : count ? 'Make ' + count + ' files' : 'Make files'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
