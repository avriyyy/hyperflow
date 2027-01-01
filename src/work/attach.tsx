import { FileText, Monitor, Paperclip, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { message } from '../studio/client'
import type { Account, Summary } from '../studio/model'
import { about } from './kinds'
import { Button, Menu, toast } from './parts'
import type { Offer } from './mention'
import type { Along } from './task'

// What goes along with a message to an agent: files of this computer and files of the workspace.
type Adding = { key: string; name: string; ready?: Along; look?: string; stop?: AbortController }
const most = 10
const isPicture = (f: File) => /^image\/(png|jpeg|webp|gif|avif|svg\+xml)$/.test(f.type)
export function useAttach() {
  const [list, set] = useState<Adding[]>([])
  const now = useRef(list)
  now.current = list
  const change = (f: (list: Adding[]) => Adding[]) => set((now.current = f(now.current)))
  const leave = (key: string) =>
    change((l) =>
      l.filter((v) => {
        if (v.key !== key) return true
        v.stop?.abort()
        if (v.look) URL.revokeObjectURL(v.look)
      }),
    )
  useEffect(() => () => now.current.forEach((v) => (v.stop?.abort(), v.look && URL.revokeObjectURL(v.look))), [])
  async function one(from: File) {
    const key = crypto.randomUUID(),
      stop = new AbortController()
    // A picture from the clipboard has no name of its own.
    const name = from.name || 'Picture.png'
    change((l) => [...l, { key, name, stop, look: isPicture(from) ? URL.createObjectURL(from) : undefined }])
    try {
      if (from.size > 13_000_000) throw Error(name + ' is larger than 13 MB.')
      const answer = await fetch('/api/attach?name=' + encodeURIComponent(name), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: from, signal: stop.signal })
      const v = await answer.json()
      if (!answer.ok) throw Error(v.message || name + ' could not be attached.')
      change((l) => l.map((a) => (a.key === key ? { ...a, ready: v } : a)))
    } catch (e) {
      if (stop.signal.aborted) return
      leave(key)
      toast.show(message(e))
    }
  }
  return {
    list,
    leave,
    busy: list.some((v) => !v.ready),
    files(more: Iterable<File>) {
      const all = [...more]
      if (now.current.length + all.length > most) toast.show('Up to ' + most + ' files go with one message.')
      for (const f of all.slice(0, most - now.current.length)) void one(f)
    },
    mention(f: Summary) {
      if (now.current.length < most && !now.current.some((v) => v.key === f.id)) change((l) => [...l, { key: f.id, name: f.name, ready: { file: f.id, name: f.name, kind: f.kind ?? 'design' } }])
    },
    clear: () => now.current.forEach((v) => leave(v.key)),
    send: () => list.flatMap((v): ({ id: string } | { file: string })[] => (!v.ready ? [] : 'id' in v.ready ? [{ id: v.ready.id }] : [{ file: v.ready.file }])),
  }
}
export type Attach = ReturnType<typeof useAttach>

const kindName = (v: Along) => (v.kind === 'picture' ? 'Picture' : v.kind === 'pdf' ? 'PDF' : v.kind === 'text' ? 'Text' : about(v.kind).title)
export function AlongIcon({ v }: { v?: Along }) {
  const Icon = !v || v.kind === 'picture' || v.kind === 'pdf' || v.kind === 'text' ? FileText : about(v.kind).icon
  return <Icon />
}
export function Attached({ to }: { to: Attach }) {
  if (!to.list.length) return null
  return (
    <ul className="w-along" aria-label="Goes with your message">
      {to.list.map((v) => (
        <li key={v.key} data-picture={v.look ? '' : undefined} data-busy={!v.ready || undefined}>
          {v.look ? (
            <img src={v.look} alt={v.name} />
          ) : (
            <>
              <i>
                <AlongIcon v={v.ready} />
              </i>
              <span>
                <b>{v.name}</b>
                <small>{v.ready ? kindName(v.ready) : 'Reading…'}</small>
              </span>
            </>
          )}
          <button type="button" aria-label={'Remove ' + v.name} title={'Remove ' + v.name} onClick={() => to.leave(v.key)}>
            <X />
          </button>
        </li>
      ))}
    </ul>
  )
}
export function Sent({ list, a }: { list: Along[]; a: Account }) {
  return (
    <ul className="w-along">
      {list.map((v) =>
        v.kind === 'picture' ? (
          <li key={v.id} data-picture="">
            <img src={'/api/attached/' + v.id} alt={v.name} title={v.name} loading="lazy" />
          </li>
        ) : (
          <li key={v.file ?? v.id}>
            <i>
              <AlongIcon v={v} />
            </i>
            <span>
              <b>{(v.file && a.projects.find((p) => p.id === v.file)?.name) || v.name}</b>
              <small>{kindName(v)}</small>
            </span>
          </li>
        ),
      )}
    </ul>
  )
}

// The other files of a project. An agent works in one project and sees nothing beyond it.
export function near(a: Account, folder?: string, org = '', not?: string) {
  return a.projects.filter((p) => !p.archived && (p.org || '') === org && p.id !== not && (p.folder ?? '') === (folder ?? ''))
}
export function AddFiles({ to, files, folder }: { to: Attach; files: ReturnType<typeof near>; folder?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const line = (group: string) => (f: Summary) => {
    const Icon = about(f.kind).icon
    return { value: f.id, label: f.name, group, icon: <Icon /> }
  }
  return (
    <>
      <Menu
        label="Attach"
        search={files.length > 6 ? 'Find a file' : undefined}
        options={[
          { value: '+', label: 'From this computer…', about: 'Pictures, PDF, Word, Excel, PowerPoint, text', icon: <Monitor /> },
          ...files.map(line(folder || 'Drafts')),
        ]}
        pick={(v) => {
          if (v === '+') input.current!.click()
          else to.mention(files.find((f) => f.id === v)!)
        }}
        button={(open) => (
          <Button tip="Attach files" className="w-clip" onClick={open}>
            <Paperclip />
          </Button>
        )}
      />
      <input
        ref={input}
        type="file"
        hidden
        multiple
        aria-label="Files to attach"
        onChange={(e) => {
          to.files([...e.target.files!])
          e.target.value = ''
        }}
      />
    </>
  )
}
// The word after an @ in front of the cursor.
export const naming = (text: string, at: number) => /(?:^|\s)@([^\s@]{0,40})$/.exec(text.slice(0, at))?.[1]
export function Names({ list, at, pick }: { list: Offer[]; at: number; pick(v: Offer): void }) {
  return (
    <div className="w-names" role="listbox" aria-label="Mention" id="w-names">
      {list.map(({ spot, hint, group, icon: Icon }, i) => (
        <Fragment key={i}>
          {group !== list[i - 1]?.group && <h4 role="presentation">{group}</h4>}
          <button type="button" role="option" id={'w-name-' + i} aria-selected={i === at} tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(list[i])}>
            <Icon />
            <span>{spot.name}</span>
            <small>{hint}</small>
          </button>
        </Fragment>
      ))}
    </div>
  )
}
