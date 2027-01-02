import { BookmarkPlus, FilePlus2, Shapes, SquareDashedMousePointer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, message } from '../studio/client'
import type { Summary } from '../studio/model'
import { focusNow, inside } from '../work/desk'
import type { WorkFile } from '../work/file'
import type { Where } from '../work/kind'
import { about } from '../work/kinds'
import type { Edit, FileKind } from '../work/model'
import { Button, Dialog, toast, type Choice } from '../work/parts'
import { SaveFormat } from './save-format'
import type { TemplateCard } from './model'
import { Find } from './shelves'
import { added, useShelf } from './shelf'
import './templates.css'

// Two ways between a file and the own library. `keep` puts a part of the open file, or all of
// it, into the library. `pieces` takes a kept part from there and puts it into the open file.
type Ask = { kind: FileKind; take(card: TemplateCard): Promise<void> }
type Which = Pick<Summary, 'id' | 'name' | 'kind'>
export const keep: { open(file: Which & { format?: boolean }): void; flush?(file: string): Promise<void> } = { open: () => {} }
export const pieces: { open(ask: Ask): void } = { open: () => {} }
type One = Exclude<Choice, '-'>
export const keepChoice: One = { value: 'keep', label: 'Save to Library…', icon: <BookmarkPlus /> }
export const pieceChoice: One = { value: 'pieces', label: 'From your library…', icon: <Shapes />, about: 'Parts you saved' }
// The same for every editor with items: the server finds the edits, and they can be undone here.
export const intoFile = (file: WorkFile, where: Where, done: (ids: string[]) => void): Ask => ({
  kind: file.about.kind ?? 'design',
  async take(card) {
    await file.flush()
    const made = await api<{ ids: string[]; edits: Edit[] }>('work/' + file.id + '/place', { piece: card.id, where })
    file.edit(made.edits, 'Added ' + card.title)
    done(made.ids)
  },
})
export const pieceInto = (file: WorkFile, where: Where, done: (ids: string[]) => void) => pieces.open(intoFile(file, where, done))

export function LibraryDialogs() {
  const [file, save] = useState<Which & { format?: boolean }>(),
    [ask, choose] = useState<Ask>()
  useEffect(() => {
    keep.open = save
    pieces.open = choose
    return () => void ((keep.open = () => {}), (pieces.open = () => {}))
  }, [])
  return (
    <>
      {file?.format ? <SaveFormat file={file} flush={keep.flush} close={() => save(undefined)} />
        : file && <Keep key={file.id} file={file} close={() => save(undefined)} />}
      {ask && <Pieces ask={ask} close={() => choose(undefined)} />}
    </>
  )
}

const parts: Partial<Record<FileKind, string>> = { slides: 'This slide', sheet: 'This sheet', diagram: 'This page', motion: 'This scene', doc: 'This page' }
type What = { value: string; label: string; about: string; name?: string; send: object }
function whatOf(file: Which): What[] {
  const f = focusNow(),
    kind = file.kind ?? 'design',
    whole: What = { value: 'file', label: 'Whole file', about: 'Start new files from it', send: { project: file.id } }
  if (f?.file !== file.id) return [whole]
  const page = kind === 'doc' ? inside.page?.() : f.part && kind !== 'design' ? { ids: [f.part], first: false } : undefined
  const ids = f.ids.filter((id) => id !== f.part),
    some = ids.length && !(kind === 'sheet' && f.cell)
  const part: What[] = page ? [{ value: 'part', label: parts[kind]!, about: 'Put it into other files', send: { project: file.id, ids: page.ids, page: kind === 'doc' || undefined, first: page.first || undefined } }] : []
  const chosen: What[] = some
    ? [{ value: 'chosen', label: 'What is selected', about: f.names.filter(Boolean).slice(0, 2).join(', ') + (f.names.length > 2 ? ' and ' + (f.names.length - 2) + ' more' : ''), name: f.names[0], send: { project: file.id, ids, board: kind === 'design' ? f.part : undefined } }]
    : []
  // A cursor in a sentence is no selection.
  return kind === 'doc' ? [...part, ...chosen, whole] : [...chosen, ...part, whole]
}
function Keep({ file, close }: { file: Which; close(): void }) {
  const [list] = useState(() => whatOf(file)),
    [what, choose] = useState(list[0].value),
    [title, name] = useState<string>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const now = list.find((v) => v.value === what)!
  const said = title ?? (now.name ?? file.name).slice(0, 100)
  return (
    <Dialog title="Save to Library" close={close}>
      <form
        className="w-form w-keep"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || !said.trim()) return
          wait(true)
          fail('')
          try {
            await keep.flush?.(file.id)
            added(await api<TemplateCard>(what === 'file' ? 'templates' : 'shelf', { ...now.send, title: said.trim() }))
            toast.show(what === 'file' ? 'Saved. New files can start from it in Library.' : 'Saved in Library under Yours.')
            close()
          } catch (e) {
            fail(message(e))
          }
          wait(false)
        }}
      >
        <label>
          Name
          <input value={said} maxLength={100} required onFocus={(e) => e.currentTarget.select()} onChange={(e) => name(e.target.value)} />
        </label>
        {list.length > 1 && (
          <div className="w-keep-what" role="radiogroup" aria-label="What to save">
            {file.kind === 'doc' && <button type="button" role="radio" aria-checked={false} onClick={() => keep.open({ ...file, format: true })}>
              <BookmarkPlus /><span><b>Document format</b><small>Cover, empty fields and writing styles</small></span>
            </button>}
            {list.map((v) => {
              const Icon = v.value === 'chosen' ? SquareDashedMousePointer : v.value === 'file' ? FilePlus2 : about(file.kind).icon
              return (
                <button key={v.value} type="button" role="radio" aria-checked={v.value === what} onClick={() => choose(v.value)}>
                  <Icon />
                  <span>
                    <b>{v.label}</b>
                    <small>{v.about}</small>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="w-end">
          <Button onClick={close}>Cancel</Button>
          <Button className="w-main" type="submit" disabled={busy || !said.trim()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

export const pictureOf = (c: TemplateCard) => (c.look ? '/library/templates/' + c.id + '.webp?v=' + c.look : '/api/templates/' + c.id + '/picture?v=3')
function Pieces({ ask, close }: { ask: Ask; close(): void }) {
  return (
    <Dialog title="From your library" close={close} wide>
      <Kept ask={ask} done={close} />
    </Dialog>
  )
}
// The parts that fit into this kind of file. Also stands in a panel.
export function Kept({ ask, done }: { ask: Ask; done?(): void }) {
  const cards = useShelf()?.filter((c) => c.piece && c.kind === ask.kind)
  const [words, find] = useState(''),
    [busy, wait] = useState(''),
    [error, fail] = useState('')
  const wanted = words.trim().toLowerCase(),
    shown = cards?.filter((c) => (c.title + ' ' + c.piece!.word).toLowerCase().includes(wanted))
  if (!cards) return <p role="status">Loading…</p>
  if (!cards.length)
    return (
      <div className="w-nothing">
        <p>Nothing from {about(ask.kind).title.toLowerCase()} is saved yet. Select something you want to use again, such as a cover, open the menu of its tab and choose Save to Library.</p>
      </div>
    )
  return (
    <div className="w-kept">
      {cards.length > 8 && <Find label="Search your library" value={words} type={find} />}
      {error && <p role="alert">{error}</p>}
      <div className="w-template-grid" aria-busy={!!busy}>
        {shown!.map((c) => (
          <button
            key={c.id}
            type="button"
            title={'Add ' + c.title}
            disabled={!!busy}
            onClick={async () => {
              wait(c.id)
              fail('')
              try {
                await ask.take(c)
                done?.()
              } catch (e) {
                fail(message(e))
              }
              wait('')
            }}
          >
            <img loading="lazy" src={pictureOf(c)} alt="" />
            <b>{c.title}</b>
            <small>{busy === c.id ? 'Adding…' : c.piece!.word}</small>
          </button>
        ))}
      </div>
      {!shown!.length && <p>Nothing with this name.</p>}
    </div>
  )
}
