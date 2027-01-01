import { Check, MessageSquare, Undo2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ago, api, message } from '../studio/client'
import { useAgents, useWhen, type WorkFile } from './file'
import { slot, newId, type Change, type Edit, type Item } from './model'
import { Button, Section, toast } from './parts'

type Suggestion = Item & { title: string; why?: string; on?: string; edits: Edit[]; group?: string; by: { name: string; agent?: boolean } }
type Said = { by: { name: string; agent?: boolean }; at: number; text: string }
export type Comment = Item & { on?: string; quote?: string; thread: Said[]; done?: boolean }

const ofType = <T extends Item>(file: WorkFile, type: string) => file.in().filter((i) => i.type === type) as T[]
export function useTop<T extends Item>(file: WorkFile, type: string) {
  const ids = useWhen(file, '*', () =>
    ofType(file, type)
      .map((i) => i.id + JSON.stringify(i).length)
      .join(),
  )
  return useMemo(() => ofType<T>(file, type), [ids])
}
export function accept(file: WorkFile, list: Suggestion[]) {
  file.edit(
    list.flatMap((s) => [...s.edits.filter((e) => !('set' in e) || file.get(e.id)), { id: s.id, drop: true as const }]),
    list.length > 1 ? 'Accepted ' + list.length + ' suggestions' : 'Accepted: ' + list[0].title,
  )
}
export function comment(file: WorkFile, name: string, text: string, on?: string, quote?: string) {
  const id = newId()
  file.edit([{ id, data: { type: 'comment', at: slot(file.in()), on, quote, thread: [{ by: { name }, at: Date.now(), text }] } }], 'Commented')
  return id
}
// Everything around the content: who is here, what waits for a yes, what people
// said, and what happened before.
export function Activity({ file, name, show, selected }: { file: WorkFile; name: string; show(id: string): void; selected?: string }) {
  const agents = useAgents(file)
  const waiting = useTop<Suggestion>(file, 'suggestion'),
    comments = useTop<Comment>(file, 'comment')
  const [past, load] = useState<Change[]>(),
    [draft, write] = useState(''),
    [answer, reply] = useState<Record<string, string>>({}),
    [all, showAll] = useState(false)
  const rev = useWhen(file, 'state', () => file.rev)
  useEffect(() => {
    let off = false
    const timer = setTimeout(
      () =>
        api<Change[]>('work/' + file.id + '/history')
          .then((v) => !off && load(v))
          .catch(() => {}),
      400,
    )
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [file, rev])
  async function takeBack(c: Change) {
    try {
      await file.flush()
      await api('work/' + file.id + '/undo', { rev: c.rev })
      toast.show('Took back “' + c.label + '”')
    } catch (e) {
      toast.show(message(e))
    }
  }
  const open = comments.filter((c) => !c.done || all)
  return (
    <>
      {agents.length > 0 && (
        <Section title="Here now">
          {agents.map((v) => (
            <div className="w-agent" key={v.id}>
              <i style={{ background: v.color }} />
              <span>
                <b>{v.name}</b>
                <small>{v.action}</small>
              </span>
            </div>
          ))}
        </Section>
      )}
      {waiting.length > 0 && (
        <Section
          title={'Suggestions · ' + waiting.length}
          action={
            waiting.length > 1 && (
              <Button className="w-text" onClick={() => accept(file, waiting)}>
                Accept all
              </Button>
            )
          }
        >
          {waiting.map((s) => (
            <article className="w-note" key={s.id}>
              <button type="button" onClick={() => s.on && show(s.on)} disabled={!s.on}>
                <b>{s.title}</b>
                {s.why && <span>{s.why}</span>}
                <small>{s.by.name}</small>
              </button>
              <div>
                <Button className="w-main" onClick={() => accept(file, [s])}>
                  <Check /> Accept
                </Button>
                <Button onClick={() => file.edit([{ id: s.id, drop: true }], 'Dismissed a suggestion')}>
                  <X /> Dismiss
                </Button>
              </div>
            </article>
          ))}
        </Section>
      )}
      <Section
        title="Comments"
        action={
          comments.some((c) => c.done) && (
            <Button className="w-text" onClick={() => showAll(!all)}>
              {all ? 'Hide done' : 'Show done'}
            </Button>
          )
        }
      >
        {open.map((c) => (
          <article className="w-note" key={c.id} data-done={c.done}>
            <button type="button" onClick={() => c.on && show(c.on)} disabled={!c.on}>
              {c.quote && <q>{c.quote}</q>}
              {c.thread.map((s, i) => (
                <span key={i}>
                  <b>{s.by.name}</b> <small>{ago(s.at)}</small>
                  <br />
                  {s.text}
                </span>
              ))}
            </button>
            {!file.readOnly && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const text = answer[c.id]?.trim()
                  if (!text) return
                  file.edit([{ id: c.id, set: { thread: [...c.thread, { by: { name }, at: Date.now(), text }], done: null } }], 'Replied')
                  reply({ ...answer, [c.id]: '' })
                }}
              >
                <input
                  aria-label="Reply"
                  placeholder="Reply"
                  value={answer[c.id] ?? ''}
                  onChange={(e) => reply({ ...answer, [c.id]: e.target.value })}
                  onKeyDown={(e) => e.stopPropagation()}
                />
                <Button
                  tip={c.done ? 'Open again' : 'Done'}
                  on={!!c.done}
                  onClick={() => file.edit([{ id: c.id, set: { done: c.done ? null : true } }], c.done ? 'Opened a comment again' : 'Finished a comment')}
                >
                  <Check />
                </Button>
              </form>
            )}
          </article>
        ))}
        {!file.readOnly && (
          <form
            className="w-say"
            onSubmit={(e) => {
              e.preventDefault()
              if (!draft.trim()) return
              comment(file, name, draft.trim(), selected)
              write('')
            }}
          >
            <textarea
              aria-label="New comment"
              placeholder={selected ? 'Comment on the selection' : 'Comment on this file. Agents read it too.'}
              value={draft}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  e.currentTarget.form!.requestSubmit()
                }
              }}
            />
            <Button tip="Send" className="w-main" type="submit" disabled={!draft.trim()}>
              <MessageSquare />
            </Button>
          </form>
        )}
      </Section>
      {past && past.length > 0 && (
        <Section title="History">
          <ol className="w-past">
            {past.slice(0, 60).map((c) => (
              <li key={c.rev}>
                <span>
                  {c.label}
                  <small>
                    {c.by} · {ago(c.at)}
                  </small>
                </span>
                <Button tip={'Take back “' + c.label + '”'} onClick={() => void takeBack(c)}>
                  <Undo2 />
                </Button>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </>
  )
}
