import { Folder } from 'lucide-react'
import { useEffect, useState } from 'react'
import { about, urlOf } from '../work/kinds'
import type { Activity, TakenBack } from '../work/trail'
import { ago, api, Form, message, Modal } from './client'

const times = (n: number) => (n > 1 ? ', ' + n + ' times' : '')
const steps = (n = 0) => (n === 1 ? '1 step' : n + ' steps')
const moment = (n: number) => new Date(n).toLocaleString('en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
const local = (n: number) => new Date(n - new Date(n).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const spans = [
  ['hour', 'The last hour'],
  ['today', 'Today'],
  ['week', 'The last 7 days'],
  ['all', 'Everything'],
  ['time', 'Since a time'],
] as const
type Span = (typeof spans)[number][0]
const begin = (span: Span, time: string) =>
  span === 'hour' ? Date.now() - 3_600_000 : span === 'today' ? new Date().setHours(0, 0, 0, 0) : span === 'week' ? Date.now() - 7 * 86_400_000 : span === 'all' ? 0 : new Date(time).getTime()

const outcome = (f: TakenBack['files'][number]) =>
  f.how === 'trash'
    ? 'Goes to the trash. The agent made it and nobody else changed it.'
    : f.how === 'steps'
      ? steps(f.steps) + ' taken back.' + (f.kept ? ' ' + f.kept + (f.kept === 1 ? ' part stays, because it' : ' parts stay, because they') + ' changed afterwards.' : '')
      : f.how === 'earlier'
        ? 'Goes back to ' + moment(f.at!) + '.' + (f.mixed ? ' What others changed since then goes too.' : '')
        : f.kind === 'design'
          ? 'Stays. No earlier version is kept from that time.'
          : 'Stays. You accepted or changed it afterwards.'

// What one agent did, and the way back.
export function KeyActivity({ id, name, live, close }: { id: string; name: string; live: boolean; close: () => void }) {
  const [now, set] = useState<Activity>(),
    [wrong, say] = useState(''),
    [span, choose] = useState<Span>('hour'),
    [time, at] = useState(() => local(Date.now() - 3_600_000)),
    [plan, look] = useState<TakenBack & { since: number }>(),
    [done, tell] = useState('')
  const load = () => api<Activity>('agents/' + id).then(set, (e) => say(message(e)))
  useEffect(() => void load(), [id])
  const pick = (run: () => void) => {
    look(undefined)
    tell('')
    run()
  }
  const back = plan?.files.filter((f) => f.how !== 'stays').length ?? 0,
    mixed = plan?.files.some((f) => f.mixed)
  return (
    <Modal title={'What ' + name + ' did'} close={close}>
      <div className="key-did">
        {wrong && <p role="alert">{wrong}</p>}
        {!now && !wrong && <p className="set-empty">Loading</p>}
        {now && live && (
          <div className="key-manner">
            <label>
              <input
                type="checkbox"
                checked={now.suggest}
                onChange={(e) => {
                  const suggest = e.target.checked
                  set({ ...now, suggest })
                  api<Activity>('agents/' + id, { suggest }).then(set, (e) => (set(now), say(message(e))))
                }}
              />
              <span>
                Only suggest
                <small>Its edits wait for you in the file. In designs it can only comment.</small>
              </span>
            </label>
          </div>
        )}
        {now && !now.files.length && <p className="set-empty">Nothing yet. What this agent reads and changes appears here.</p>}
        {!!now?.files.length && (
          <>
            <ul className="key-files">
              {now.files.map((f) => {
                const Icon = f.id ? about(f.kind).icon : Folder
                const changed = f.did.filter((d) => d.changed).length
                return (
                  <li key={f.id}>
                    <details>
                      <summary>
                        <Icon aria-hidden="true" />
                        <b>{f.name}</b>
                        <small>
                          {f.archived ? 'In the trash' : changed ? 'Changed' : 'Only read'}, {ago(f.last)}
                        </small>
                      </summary>
                      <ol>
                        {f.did.map((d, i) => (
                          <li key={i}>
                            <time dateTime={new Date(d.at).toISOString()}>{moment(d.at)}</time>
                            <span>
                              {d.text}
                              {times(d.times)}
                            </span>
                          </li>
                        ))}
                      </ol>
                      {!f.gone && !f.archived && f.id && (
                        <a className="f-button" href={urlOf(f)}>
                          Open file
                        </a>
                      )}
                    </details>
                  </li>
                )
              })}
            </ul>
            <section className="key-back" aria-label="Take back">
              <h3>Take back</h3>
              <div className="key-since">
                <select aria-label="From when" value={span} onChange={(e) => pick(() => choose(e.target.value as Span))}>
                  {spans.map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
                {span === 'time' && <input type="datetime-local" aria-label="Since" value={time} max={local(Date.now())} onChange={(e) => pick(() => at(e.target.value))} />}
                {!plan && (
                  <button
                    type="button"
                    className="f-button"
                    disabled={span === 'time' && !time}
                    onClick={() => {
                      const since = begin(span, time)
                      say('')
                      tell('')
                      api<TakenBack>('agents/' + id, { since, look: true }).then((v) => look({ ...v, since }), (e) => say(message(e)))
                    }}
                  >
                    See what goes
                  </button>
                )}
              </div>
              {done && <p role="status">{done}</p>}
              {plan && !plan.files.length && <p role="status">It changed nothing in this time.</p>}
              {!!plan?.files.length && (
                <Form
                  action={back ? 'Take back in ' + (back === 1 ? '1 file' : back + ' files') : 'Close'}
                  cancel={() => look(undefined)}
                  submit={async () => {
                    if (back) {
                      await api('agents/' + id, { since: plan.since, sure: mixed })
                      tell('Taken back.')
                      await load()
                    }
                    look(undefined)
                  }}
                >
                  <ul className="key-plan">
                    {plan.files.map((f) => (
                      <li key={f.id}>
                        <b>{f.name}</b>
                        <small>{outcome(f)}</small>
                      </li>
                    ))}
                  </ul>
                  <small>File names, projects, rules and recipes stay as they are.</small>
                </Form>
              )}
            </section>
          </>
        )}
      </div>
    </Modal>
  )
}
