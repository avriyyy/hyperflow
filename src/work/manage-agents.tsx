import { ChevronRight, Copy, Download, ExternalLink, Eye, EyeOff, LogIn, Plus, RefreshCw, Star, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { message } from '../studio/client'
import { lookForRunners, setRunner, useCrew, useRunners } from './desk'
import { Button, Dialog, Select, Switch, Text, toast } from './parts'
import { RunnerLogo, setStar, starsOf } from './pick-agent'
import type { Runner } from './task'

// Everything about the agents of this computer in one place. It opens from the panel and from the choice of a model.
export const manageAgents: { show(add?: boolean): void } = { show: () => {} }
export function ManageAgents() {
  const [open, set] = useState<'' | 'list' | 'add'>('')
  useEffect(() => {
    manageAgents.show = (add) => set(add ? 'add' : 'list')
    return () => void (manageAgents.show = () => {})
  }, [])
  if (!open) return null
  return (
    <Dialog title={open === 'add' ? 'Add an agent' : 'Agents on this computer'} close={() => set('')} wide>
      {open === 'add' ? <Add done={() => set('list')} /> : <List add={() => set('add')} />}
    </Dialog>
  )
}
const fail = (e: unknown) => toast.show(message(e))

function List({ add }: { add(): void }) {
  const { agents: runners, auto } = useCrew()
  const [busy, wait] = useState(false),
    [open, show] = useState('')
  const look = async () => {
    wait(true)
    await lookForRunners().catch(fail)
    wait(false)
  }
  const missing = runners.filter((r) => !r.version && !r.off && !r.own),
    here = runners.filter((r) => !missing.includes(r))
  const behind = runners.filter((r) => r.newest && r.updates && !r.busy && r.version)
  // Accounts of one program share it, so it is updated once.
  const each = behind.filter((r, i) => behind.findIndex((v) => v.program === r.program) === i)
  return (
    <>
      <p className="w-crew-about">Flowy detects installed agents automatically. They work in the current project or Drafts with your existing plan.</p>
      {!!here.length && (
        <ul className="w-crew-list">
          {here.map((r) => (
            <One key={r.id} r={r} open={open === r.id} show={() => show(open === r.id ? '' : r.id)} />
          ))}
        </ul>
      )}
      {!!missing.length && (
        <>
          <h3 className="w-crew-rest">Not on this computer</h3>
          <ul className="w-crew-list">
            {missing.map((r) => (
              <One key={r.id} r={r} open={open === r.id} show={() => show(open === r.id ? '' : r.id)} />
            ))}
          </ul>
        </>
      )}
      <Switch label="Update them by themselves while none of them works" on={auto} set={(auto) => void setRunner('', { auto }).catch(fail)} />
      <div className="w-end" data-spread>
        <Button className="w-text" onClick={add}>
          <Plus /> Add an agent or account
        </Button>
        <span>
          {each.length > 1 && (
            <Button className="w-text" onClick={() => each.forEach((r) => void setRunner(r.id, { do: 'update' }).catch(fail))}>
              <Download /> Update all
            </Button>
          )}
          <Button className="w-text" disabled={busy} onClick={() => void look()}>
            <RefreshCw className={busy ? 'w-turn' : undefined} /> Look again
          </Button>
        </span>
      </div>
    </>
  )
}
const about = (r: Runner) =>
  r.off
    ? 'Off'
    : r.busy === 'update'
      ? 'Updating'
      : r.busy
        ? 'Finish signing in on the page that opened'
        : !r.version
          ? r.path
            ? 'No program at ' + r.path
            : 'Not on this computer'
          : [r.version === 'installed' ? 'Ready' : r.version, r.signedIn === false ? 'Not signed in' : r.account].filter(Boolean).join(' · ')

function One({ r, open, show }: { r: Runner; open: boolean; show(): void }) {
  const act = (body: object) => void setRunner(r.id, body).catch(fail)
  const missing = !r.version && !r.off && !r.own
  return (
    <li data-off={r.off || !r.version || undefined} data-missing={missing || undefined}>
      <div>
        <button type="button" className="w-crew-name" aria-expanded={open} onClick={show}>
          <RunnerLogo r={r} />
          <span>
            <b>{r.name}</b>
            {!(missing && !r.path && !r.busy) && <small role={r.busy ? 'status' : undefined}>{about(r)}</small>}
          </span>
          <ChevronRight />
        </button>
        {r.busy ? (
          <Button className="w-text" onClick={() => act({ do: 'stop' })}>
            Cancel
          </Button>
        ) : r.off ? null : !r.version ? (
          <a className="w-button w-text" href={r.get} target="_blank" rel="noreferrer">
            <ExternalLink /> Get it
          </a>
        ) : r.signedIn === false && r.logsIn ? (
          <Button className="w-text" onClick={() => act({ do: 'login' })}>
            <LogIn /> Sign in
          </Button>
        ) : r.newest && r.updates ? (
          <Button className="w-text" data-news onClick={() => act({ do: 'update' })}>
            <Download /> Update to {r.newest}
          </Button>
        ) : r.newest ? (
          <small>{r.newest} is out</small>
        ) : null}
        {!missing && (
          <button type="button" className="w-switch" role="switch" aria-checked={!r.off} aria-label={'Use ' + r.name} title={r.off ? 'Off' : 'On'} onClick={() => act({ off: !r.off })}>
            <i aria-hidden="true" />
          </button>
        )}
      </div>
      {r.failed && <p role="alert">{r.failed}</p>}
      {open && (
        <div className="w-crew-more">
          <Text label="Name" value={r.name} set={(name) => act({ name })} />
          <Text label="Program" value={r.path ?? ''} placeholder={r.program ?? 'Found by itself'} set={(program) => act({ program })} />
          {r.kind === 'other' && <Text label="Words after it" value={r.args ?? ''} placeholder="acp" set={(v) => act({ args: v.split(/\s+/).filter(Boolean) })} />}
          {r.hasHome && <Text label="Folder of the account" value={r.home ?? ''} placeholder="The usual one" set={(home) => act({ home })} />}
          {r.version && r.kind !== 'other' && (
            <p>
              Sign in from a terminal: <code>{r.signIn}</code>
              <Button tip="Copy" onClick={() => void navigator.clipboard.writeText(r.signIn).then(() => toast.show('Copied'), fail)}>
                <Copy />
              </Button>
            </p>
          )}
          <Settings r={r} act={act} />
          {!!r.version && <Models r={r} act={act} />}
          {r.own && (
            <Button className="w-text" onClick={() => act({ do: 'remove' })}>
              <Trash2 /> Remove from Hyperflow
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

// Settings a program reads from its environment. Only their names come back from the server.
function Settings({ r, act }: { r: Runner; act(body: object): void }) {
  const [name, call] = useState(''),
    [value, set] = useState(''),
    [adds, open] = useState(false)
  const keep = (without?: string) => Object.fromEntries(r.env.filter((k) => k !== without).map((k) => [k, null]))
  return (
    <div className="w-crew-part">
      <h4>
        Environment
        {!adds && (
          <Button className="w-text" onClick={() => open(true)}>
            <Plus /> Add a variable
          </Button>
        )}
      </h4>
      {r.env.map((k) => (
        <span key={k} className="w-crew-var">
          <code>{k}</code>
          <small>Set</small>
          <Button tip={'Remove ' + k} onClick={() => act({ env: keep(k) })}>
            <X />
          </Button>
        </span>
      ))}
      {adds && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!/^[A-Za-z_]\w*$/.test(name.trim())) return toast.show('A name has only letters, numbers and _.')
            act({ env: { ...keep(), [name.trim()]: value } })
            call('')
            set('')
            open(false)
          }}
        >
          <input autoFocus aria-label="Name of the variable" placeholder="NAME" value={name} onChange={(e) => call(e.target.value)} />
          <input type="password" autoComplete="off" aria-label="Value of the variable" placeholder="Value" value={value} onChange={(e) => set(e.target.value)} />
          <Button type="submit" className="w-main" disabled={!name.trim()}>
            Add
          </Button>
        </form>
      )}
    </div>
  )
}
// Which models are offered. Hidden ones keep working where they are in use.
function Models({ r, act }: { r: Runner; act(body: object): void }) {
  const [stars, star] = useState(starsOf),
    [id, write] = useState(''),
    [adds, open] = useState(false)
  useEffect(() => {
    if (r.catalog === 'pending') act({ do: 'models' })
  }, [r.id, r.catalog])
  const hidden = r.models.filter((m) => m.hidden).map((m) => m.id),
    extra = r.models.filter((m) => m.own).map((m) => m.id)
  return (
    <div className="w-crew-part">
      <h4>
        Models
        {!adds && (
          <Button className="w-text" onClick={() => open(true)}>
            <Plus /> Add a model
          </Button>
        )}
      </h4>
      {adds && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!r.models.some((m) => m.id === id.trim())) act({ extra: [...extra, id.trim()] })
            write('')
            open(false)
          }}
        >
          <input autoFocus aria-label="Id of the model" placeholder="The id the agent knows it by" value={id} onChange={(e) => write(e.target.value)} />
          <Button type="submit" className="w-main" disabled={!id.trim()}>
            Add
          </Button>
        </form>
      )}
      <ul>
        {r.models.map((m) => {
          const key = r.id + ':' + m.id,
            liked = stars.includes(key)
          return (
            <li key={m.id} data-hidden={m.hidden || undefined}>
              <span title={m.about}>{m.name}</span>
              {m.id && m.id !== m.name && <small>{m.id}</small>}
              {m.own ? (
                <Button tip={'Remove ' + m.name} onClick={() => act({ extra: extra.filter((v) => v !== m.id) })}>
                  <Trash2 />
                </Button>
              ) : (
                <Button tip={(m.hidden ? 'Show ' : 'Hide ') + m.name} onClick={() => act({ hidden: m.hidden ? hidden.filter((v) => v !== m.id) : [...hidden, m.id] })}>
                  {m.hidden ? <EyeOff /> : <Eye />}
                </Button>
              )}
              <Button tip={(liked ? 'Remove from favorites: ' : 'Add to favorites: ') + m.name} aria-pressed={liked} onClick={() => star(setStar(key))}>
                <Star />
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const homes: Record<string, string> = { claude: '~/.claude-work', codex: '~/.codex-work', opencode: '~/.local/share/opencode-work', gemini: '~/.gemini-work' }
function Add({ done }: { done(): void }) {
  const runners = useRunners()
  const [app, choose] = useState('claude'),
    [name, call] = useState(''),
    [home, live] = useState<string>(),
    [program, find] = useState(''),
    [args, say] = useState('acp'),
    [busy, wait] = useState(false)
  const other = app === 'other'
  const kinds = runners.filter((r) => !r.own && r.hasHome)
  async function add() {
    wait(true)
    try {
      await setRunner('', other ? { app, name: name || program.split(/[\\/]/).at(-1), program, args: args.split(/\s+/).filter(Boolean) } : { app, name: name || kinds.find((r) => r.id === app)?.name + ' 2', home: home ?? homes[app] })
      done()
    } catch (e) {
      fail(e)
    } finally {
      wait(false)
    }
  }
  return (
    <form
      className="w-crew-add"
      onSubmit={(e) => {
        e.preventDefault()
        void add()
      }}
    >
      <Select label="Agent" value={app} set={choose} options={[...kinds.map((r) => ({ value: r.id, label: 'Another account of ' + r.name })), { value: 'other', label: 'Another program', about: 'It has to speak ACP, the Agent Client Protocol' }]} />
      <Text label="Name" live value={name} placeholder={other ? 'My agent' : 'Work'} set={call} />
      {other ? (
        <>
          <Text label="Program" live value={program} placeholder="goose, or its whole path" set={find} />
          <Text label="Words after it" live value={args} set={say} />
          <p>An agent like this can have tools of its own. Hyperflow turns down everything it asks for, but add only what you trust.</p>
        </>
      ) : (
        <>
          <Text label="Folder of the account" live value={home ?? homes[app]} set={live} />
          <p>Each account signs in on its own and keeps its sign-in in this folder. A folder that is not there yet is made when you sign in.</p>
        </>
      )}
      <div className="w-end">
        <Button onClick={done}>Cancel</Button>
        <Button className="w-main" type="submit" disabled={busy || (other && !program.trim())}>
          Add
        </Button>
      </div>
    </form>
  )
}
