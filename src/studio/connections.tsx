import { desktop } from '../work/desktop'
import { mcpAt } from './connect-prompt'
import { useEffect, useRef, useState } from 'react'
import { ago, Form, Modal, api, date, message, loadAccount } from './client'
import { AgentLogo, agentName, CopyPrompt, HyperflowLogo, useAgents } from './connect-agent'
import { KeyActivity } from './key-activity'
import type { Account, Project } from './model'

type Grant = Account['grants'][number]
export const accessLabel = (bits: number) =>
  [
    bits & 8
      ? 'All files and projects'
      : bits & 4
        ? 'File editor'
        : bits & 2
          ? 'Live canvas'
          : bits & 1
            ? ''
            : 'Read only',
    bits & 1 && 'Drafts',
    bits & 16 && !(bits & 8) && 'Images',
  ]
    .filter(Boolean)
    .join(' + ')

export function ConnectionValue({ value, label }: { value: string; label: string }) {
  const [state, update] = useState('Copy')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (state === 'Copy') return
    const timer = setTimeout(() => update('Copy'), 1900)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <div className="copy-line">
      <input
        ref={ref}
        aria-label={label}
        value={value}
        readOnly
        onFocus={(e) => e.target.select()}
      />
      <button
        type="button"
        aria-label={'Copy ' + label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            update('Copied')
          } catch {
            ref.current?.select()
            update('Selected')
          }
        }}
      >
        {state}
      </button>
    </div>
  )
}

// A new key is shown once, with everything a client asks for.
export function NewKey({ token, back, close }: { token: string; back?: string; close: () => void }) {
  const url = mcpAt(location.origin)
  return (
    <Modal title="Connect your agent" close={close}>
      <div className="u-stack new-key">
        <p>Copy the key now. It is shown only once.</p>
        <b>Bearer key</b>
        <ConnectionValue label="Bearer key" value={token} />
        <b>Server URL</b>
        <ConnectionValue label="MCP server URL" value={url} />
        <b>Claude Code</b>
        <ConnectionValue
          label="Claude Code command"
          value={`claude mcp add --transport http hyperflow ${url} --header "Authorization: Bearer ${token}"`}
        />
        <p>
          Other clients take the server URL as Streamable HTTP and the key as
          a bearer token. For Design, start with get_design_context. For other files, start with get_file_guide and read_file.
        </p>
        {back ? (
          <a className="primary" href={back}>
            Return to canvas
          </a>
        ) : (
          <button className="primary" onClick={close}>
            Done
          </button>
        )}
      </div>
    </Modal>
  )
}

const ended = (g: Grant) => !!g.revoked || g.expires < Date.now()
// The keys that still work come first. The others wait behind a line.
export function Keys({
  grants,
  names,
  revoke,
}: {
  grants: Grant[]
  names?: (g: Grant) => string | undefined
  revoke: (g: Grant) => Promise<unknown>
}) {
  const [doomed, ask] = useState<Grant>()
  const [shown, show] = useState<Grant>()
  const row = (g: Grant) => (
    <div className="set-row key-row" key={g.id}>
      <AgentLogo name={agentName(g)} app={g.app} />
      <span>
        {agentName(g)}
        <small>
          {[names?.(g), accessLabel(g.writeAccess)].filter(Boolean).join(' · ')}
        </small>
      </span>
      <small>
        {g.revoked
          ? g.signedIn
            ? 'Disconnected'
            : 'Revoked'
          : ended(g)
            ? 'Expired ' + date(g.expires)
            : g.signedIn
              ? 'Active ' + ago(g.used || Date.now())
              : 'Expires ' + date(g.expires)}
      </small>
      <button className="f-button" aria-label={'What ' + agentName(g) + ' did'} onClick={() => show(g)}>
        Activity
      </button>
      {!ended(g) && (
        <button className="f-button" aria-label={(g.signedIn ? 'Disconnect ' : 'Revoke ') + agentName(g)} onClick={() => ask(g)}>
          {g.signedIn ? 'Disconnect' : 'Revoke'}
        </button>
      )}
    </div>
  )
  const live = grants.filter((g) => !ended(g)).reverse(),
    old = grants.filter(ended).reverse()
  return (
    <>
      {live.map(row)}
      {!live.length && (
        <p className="set-empty">No agent is connected yet.</p>
      )}
      {!!old.length && (
        <details className="set-more">
          <summary>{old.length === 1 ? '1 ended connection' : old.length + ' ended connections'}</summary>
          {old.slice(0, 30).map(row)}
        </details>
      )}
      {shown && <KeyActivity id={shown.id} name={agentName(shown)} live={!ended(shown)} close={() => show(undefined)} />}
      {doomed && (
        <Modal title={doomed.signedIn ? 'Disconnect agent' : 'Revoke key'} close={() => ask(undefined)}>
          <Form
            action={doomed.signedIn ? 'Disconnect' : 'Revoke'}
            cancel={() => ask(undefined)}
            submit={async () => {
              await revoke(doomed)
              ask(undefined)
            }}
          >
            <p>{doomed.name} loses access at once.{' '}
              {doomed.signedIn ? 'It can ask to connect again.' : 'This cannot be undone.'}
            </p>
          </Form>
        </Modal>
      )}
    </>
  )
}

type Choice = [value: string, title: string, text: string]
export function Choices({ name, value, choose, list }: { name: string; value: string; choose: (v: string) => void; list: Choice[] }) {
  return (
    <div className="set-choices" role="radiogroup" aria-label="Access">
      {list.map(([key, title, text]) => (
        <label key={key}>
          <input type="radio" name={name} value={key} checked={value === key} onChange={() => choose(key)} />
          <span>
            <b>{title}</b>
            <small>{text}</small>
          </span>
        </label>
      ))}
    </div>
  )
}
export const allFiles: Choice = [
  'all',
  'All files and projects',
  'Opens and edits every file you own, and creates and organizes new ones. Cannot delete files or change who has access.',
]

// The keys of one file, for agents that should not see more than that.
export function FileConnections({
  p,
  grants,
  boards,
  mutate,
}: {
  p: Project
  grants: Grant[]
  boards: Project['boards']
  mutate: (action: string, data?: Record<string, unknown>) => Promise<unknown>
}) {
  const [access, choose] = useState('file')
  const approved = p.assets.filter((a) => a.approved && !a.deleted)
  const some = access === 'some'
  return (
    <>
      <h2>New key</h2>
      <div className="setting-card">
        <Form
          action="Create agent key"
          submit={(d) =>
            mutate('grant', {
              name: d.get('name'),
              workspace: access === 'all',
              inheritCanvas: access === 'file',
              canvasWrite: d.has('canvasWrite'),
              write: d.has('write'),
              media: !some || d.has('media'),
              context: d.has('context'),
              pages: d.getAll('pages'),
              assets: d.getAll('assets'),
            })
          }
        >
          <label className="set-row">
            Connection name
            <input required maxLength={100} name="name" placeholder="Claude Code" />
          </label>
          <Choices
            name="access"
            value={access}
            choose={choose}
            list={[
              ['file', 'This file', 'Reads and edits every page of this file, with its icons and images.'],
              ['some', 'Only some pages', 'You choose the pages and what may happen there.'],
              allFiles,
            ]}
          />
          {some && (
            <fieldset className="set-checks">
              <legend>Pages this agent can read</legend>
              {boards.map((b) => (
                <label key={b.id}>
                  <input type="checkbox" name="pages" value={b.id} />
                  {b.name}
                </label>
              ))}
              <legend>Allowed there</legend>
              <label>
                <input type="checkbox" name="canvasWrite" />
                Allow live canvas edits on selected pages
              </label>
              <label>
                <input type="checkbox" name="media" defaultChecked />
                Show icons and images on these pages
              </label>
              {approved.map((a) => (
                <label key={a.id}>
                  <input type="checkbox" name="assets" value={a.approved} />
                  Read {a.title} · v
                  {a.versions.findIndex((v) => v.id === a.approved) + 1}
                </label>
              ))}
            </fieldset>
          )}
          <fieldset className="set-checks">
            <label>
              <input type="checkbox" name="write" />
              Allow drafts you review in Assets
            </label>
            {p.context && (
              <label>
                <input type="checkbox" name="context" />
                Share project brief
              </label>
            )}
          </fieldset>
        </Form>
      </div>
      <h2>Keys of this file</h2>
      <div className="setting-card">
        <Keys grants={grants} revoke={(g) => mutate('revoke', { id: g.id })} />
      </div>
      <ServerCard />
    </>
  )
}
function ServerCard() {
  return (
    <>
      <h2>Server</h2>
      <div className="setting-card">
        <div className="set-row">
          <span>
            MCP endpoint
            <small>Streamable HTTP</small>
          </span>
          <ConnectionValue label="MCP endpoint" value={mcpAt(location.origin)} />
        </div>
        <div className="set-row">
          <span>
            How to connect
            <small>Commands and what agents can do.</small>
          </span>
          <CopyPrompt />
        </div>
      </div>
    </>
  )
}

// The desktop app: agents are on the same computer, so one press is enough.
type Program = { id: string; name: string; here: boolean; on: boolean }
export const Connections = ({ a }: { a: Account }) => <Programs a={a} />
function Programs({ a }: { a: Account }) {
  const [list, set] = useState<Program[]>(),
    [busy, wait] = useState(''),
    [note, say] = useState(''),
    [command, tell] = useState(''),
    [shown, show] = useState<Grant>()
  const them = a.grants.filter((g) => g.name === 'Programs on this computer' && g.used).sort((x, y) => (y.used ?? 0) - (x.used ?? 0))
  useEffect(() => {
    api<{ command: string }>('programs/command').then((v) => tell(v.command), () => undefined)
    api<Program[]>('programs').then(set, (e) => say(message(e)))
  }, [])
  const here = list?.filter((p) => p.here) ?? [],
    rest = list?.filter((p) => !p.here) ?? []
  return (
    <>
      <p className="set-note">
        Flowy detects installed agents automatically. To use Hyperflow from another app, connect that app over MCP. External agents can read and edit all projects while Hyperflow is open.
      </p>
      <div className="setting-card">
        {!list && !note && <p className="set-empty" role="status">Looking for agents on this computer</p>}
        {here.map((p) => (
          <div className="set-row key-row" key={p.id}>
            <AgentLogo name={p.name} app={p.id} />
            <span>
              {p.name}
              <small role="status">{busy === p.id ? (p.on ? 'Disconnecting…' : 'Connecting…') : p.on ? 'MCP configured. Restart the agent to load it.' : 'Not connected over MCP'}</small>
            </span>
            <button
              type="button"
              className="f-button"
              aria-label={(p.on ? 'Disconnect MCP from ' : 'Connect MCP to ') + p.name}
              disabled={!!busy}
              onClick={() => {
                wait(p.id)
                say('')
                api<Program[]>('programs/' + p.id, { on: !p.on })
                  .then(set, (e) => say(p.name + ': ' + message(e)))
                  .finally(() => wait(''))
              }}
            >
              {p.on ? 'Disconnect' : 'Connect'}
            </button>
          </div>
        ))}
        {list && !here.length && <p className="set-empty">None of the agents Hyperflow knows is on this computer.</p>}
      </div>
      {note && <p role="alert">{note}</p>}
      {!!rest.length && <p className="set-note">Also works with {rest.map((p) => p.name).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</p>}
      <div className="setting-card">
        {them.map((g) => (
          <div className="set-row key-row" key={g.id}>
            <AgentLogo name={g.name} app={g.app} />
            <span>
              External agent activity
              <small>Active {ago(g.used!)}. Every file, with a way to take it back.</small>
            </span>
            <button type="button" className="f-button" aria-label={'What ' + g.name + ' did'} onClick={() => show(g)}>
              Activity
            </button>
          </div>
        ))}
        <div className="set-row">
          <span>Instructions for your agent</span>
          <CopyPrompt />
        </div>
        {command && (
          <div className="set-row">
            <span>
              Manual MCP setup
              <small>Add this command as a stdio MCP server in your agent.</small>
            </span>
            <ConnectionValue label="Command for another agent" value={command} />
          </div>
        )}
      </div>
      {shown && <KeyActivity id={shown.id} name={shown.name} live close={() => show(undefined)} />}
    </>
  )
}
