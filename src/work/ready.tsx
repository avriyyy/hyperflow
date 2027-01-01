import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Finding } from './review'
import { api, message } from '../studio/client'
import type { WorkFile } from './file'
import type { Item, WorkKind } from './model'
import { Button, Dialog } from './parts'
import './send.css'

const text = (i?: Item) => {
  const runs = [i?.runs, i?.text].find(Array.isArray) as { text: string }[] | undefined
  return String(runs?.map((r) => r.text).join('') || i?.alt || i?.name || '').trim()
}
// Where a person finds it: "Slide 3 · Our prices".
function place(file: WorkFile, kind: WorkKind, id?: string) {
  let item = id ? file.get(id) : undefined
  if (item && (item.type === 'comment' || item.type === 'suggestion')) item = file.get(String(item.on ?? ''))
  if (!item || kind === 'sheet') return ''
  let up: Item = item
  while (up.in && file.get(up.in)) up = file.get(up.in)!
  const at = kind === 'slides' && up.type === 'slide' ? 'Slide ' + (file.in().filter((i) => i.type === 'slide').indexOf(up) + 1) : up !== item ? text(up) : ''
  return [at, up === item && at ? '' : text(item).slice(0, 80)].filter(Boolean).join(' · ')
}

export function Ready({ file, show, close }: { file: WorkFile; show(id: string, cell?: string): void; close(): void }) {
  const [found, set] = useState<Finding[]>(),
    [busy, wait] = useState(false),
    [err, fail] = useState('')
  const kind = file.about.kind as WorkKind
  async function look() {
    await file.flush()
    set((await api<{ problems: Finding[] }>('work/' + file.id + '/check', {})).problems)
  }
  useEffect(() => {
    look().catch((e) => fail(message(e)))
  }, [file])
  async function fix(list: Finding[]) {
    wait(true)
    fail('')
    try {
      // Two repairs of one item could undo each other. The other one stays in the list.
      const touched = new Set<string>()
      const all = list.length > 1 ? (await import('./models')).models[kind].mend?.(file.items) : undefined
      const edits = all ?? list.flatMap((v) => {
        if (!v.repair || v.repair.some((e) => touched.has(e.id))) return []
        v.repair.forEach((e) => touched.add(e.id))
        return v.repair
      })
      if (edits.length) file.edit(edits, list.length > 1 ? 'Fixed what the check found' : 'Fixed: ' + list[0].text.slice(0, 80))
      await file.flush()
      for (const v of list) if (v.refresh && !touched.has(v.id!)) await api('work/' + file.id + '/refresh', { item: v.id })
    } catch (e) {
      fail(message(e))
    }
    await look().catch((e) => fail(message(e)))
    wait(false)
  }
  const fixable = found?.filter((v) => v.repair || v.refresh) ?? []
  return (
    <Dialog title="Ready to send?" close={close}>
      {err && <p role="alert">{err}</p>}
      {!found && !err && <p role="status">Looking through {file.about.name}…</p>}
      {found?.length === 0 && (
        <p className="w-good" role="status">
          <CircleCheck /> Nothing left to do. {file.about.name} is ready to send.
        </p>
      )}
      {!!found?.length && (
        <>
          <div className="w-count-line">
            <p role="status">{found.length === 1 ? 'One thing is left.' : found.length + ' things are left.'}</p>
            {fixable.length > 1 && (
              <Button disabled={busy} onClick={() => void fix(fixable)}>
                Fix {fixable.length} of them
              </Button>
            )}
          </div>
          <ul className="w-found" aria-label="What is left">
            {found.slice(0, 200).map((v, i) => {
              const at = place(file, kind, v.id)
              return (
                <li key={(v.id ?? '') + v.text + i} data-level={v.level}>
                  {v.level === 'error' ? <CircleAlert /> : <Info />}
                  <section>
                    <p>{v.text}</p>
                    {at && !v.text.startsWith(at) && <small>{at}</small>}
                  </section>
                  <div>
                    {(v.repair || v.refresh) && (
                      <Button disabled={busy} onClick={() => void fix([v])}>
                        {v.refresh ? 'Update' : v.repair!.some((e) => 'drop' in e) ? 'Remove' : 'Fix'}
                      </Button>
                    )}
                    {v.id && file.get(v.id) && (
                      <Button
                        onClick={() => {
                          close()
                          show(v.id!, v.cell)
                        }}
                      >
                        Show
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {found.length > 200 && <p>These are the first 200.</p>}
        </>
      )}
    </Dialog>
  )
}
