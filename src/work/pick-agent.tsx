import { Check, Download, ExternalLink, Eye, Loader, LogIn, Pencil, Plug, Plus, Search, Settings2, Star } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { message } from '../studio/client'
import { AgentLogo } from '../studio/connect-agent'
import { setRunner, useDesk, useRunners } from './desk'
import { manageAgents } from './manage-agents'
import { Button, toast, twoLetters } from './parts'
import type { RunChoice, Runner, RunnerModel, Task } from './task'

// Who does it: an agent of this computer with a model and how much it thinks, or one that listens over MCP.
export const read = <T,>(key: string, or: T): T => {
  try {
    return JSON.parse(localStorage.getItem('work:' + key) ?? 'null') ?? or
  } catch {
    return or
  }
}
const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform)
export const starsOf = () => read<string[]>('stars', [])
export function setStar(key: string) {
  const now = starsOf(),
    next = now.includes(key) ? now.filter((k) => k !== key) : [...now, key]
  localStorage.setItem('work:stars', JSON.stringify(next))
  return next
}
export const effortName = (v: string) => (v === 'xhigh' ? 'Extra high' : v[0].toUpperCase() + v.slice(1))
// The logo already says whose it is: “Claude Opus 5.6” is “Opus 5.6”, “GPT-6.2-Sol” is “6.2 Sol”.
export const modelName = (name: string) => {
  if (/^muse-[a-z0-9.-]+$/i.test(name)) return name.split('-').filter(Boolean).map(effortName).join(' ')
  return (/^(?:claude|gpt)[\s-]+(?!code\b)\S/i.test(name) ? name.replace(/^(?:claude|gpt)[\s-]+/i, '').replace(/(?<=[\d.])-(?=[a-z])/gi, ' ') : name)
}
const usable = (r: Runner) => !!r.version && !r.off
function chosen(list: Runner[], choice?: RunChoice | 'mcp') {
  if (choice === 'mcp') return
  const there = list.filter(usable)
  return there.find((r) => r.id === choice?.app) ?? there.find((r) => r.signedIn !== false) ?? there[0]
}
export function useChoice(task?: Task) {
  const runners = useRunners()
  const [choice, set] = useState<RunChoice | 'mcp' | undefined>(() => read<RunChoice | 'mcp' | undefined>('runner', undefined))
  const mine = task?.run && choice !== 'mcp' && !(choice && task.state !== 'working' && choice.app !== task.run.app) ? { ...task.run, ...(choice?.app === task.run.app ? choice : {}) } : choice
  const runner = task && !task.run ? undefined : chosen(runners, mine)
  const from = mine !== 'mcp' && mine?.app === runner?.id ? mine : undefined
  const pending = (runner?.checking || runner?.catalog === 'pending' || runner?.catalog === 'failed') && from?.model
  useEffect(() => {
    if (runner?.catalog === 'pending' && pending) void setRunner(runner.id, { do: 'models' }).catch(() => {})
  }, [runner?.id, runner?.catalog, pending])
  const model = runner?.models.find((m) => m.id === from?.model) ?? (pending ? { id: pending, name: pending, efforts: from?.effort ? [from.effort] : [] } : undefined) ?? runner?.models.find((m) => !m.hidden) ?? runner?.models[0]
  // What stands there is what it gets, also when nobody chose it.
  const effort = from?.effort && model?.efforts.includes(from.effort) ? from.effort : model?.effort
  const look = mine !== 'mcp' && !!mine?.look
  const run: RunChoice | undefined = runner && { app: runner.id, look, ...(model?.id ? { model: model.id } : {}), ...(effort ? { effort } : {}) }
  return {
    runners,
    runner,
    model,
    effort,
    look,
    run,
    choose(v: RunChoice | 'mcp') {
      localStorage.setItem('work:runner', JSON.stringify(v))
      set(v)
    },
  }
}
// With the first letters of its name when it is a second account of the same program.
export function RunnerLogo({ r }: { r: Runner }) {
  return (
    <span className="w-runner-logo" data-kind={r.kind}>
      <AgentLogo name={r.kind === 'other' ? r.name : r.app} app={r.app} />
      {r.own && r.kind !== 'other' && <b aria-hidden>{twoLetters(r.name)}</b>}
    </span>
  )
}

type Props = ReturnType<typeof useChoice> & {
  to: string
  send(id: string): void
  // While it works, only its own model can change.
  fixed?: string
}
export function PickAgent(props: Props) {
  const { runner, model, effort, look, runners } = props
  const [open, set] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const shut = (back?: boolean) => {
    set(false)
    if (back) button.current?.focus()
  }
  const news = runners.some((r) => r.newest)
  return (
    <span className="w-who">
      <button ref={button} type="button" title={'Who does it' + (model ? ': ' + model.name : '')} aria-haspopup="dialog" aria-expanded={open} data-news={news || undefined} onClick={() => set(!open)}>
        {runner ? <RunnerLogo r={runner} /> : <Plug />}
        <span>{runner ? (model ? modelName(model.name) : runner.name) : 'Over MCP'}</span>
        {effort ? <small>{effortName(effort)}</small> : !!model?.efforts.length && <small>Auto</small>}
        {runner && look && <Eye aria-label="Only looks" />}
      </button>
      {open && <Panel {...props} anchor={button.current!} shut={shut} />}
    </span>
  )
}

function Panel({ runners, runner, model, effort, look, choose, to, send, fixed, anchor, shut }: Props & { anchor: HTMLElement; shut(back?: boolean): void }) {
  const box = useRef<HTMLDivElement>(null)
  const [tab, go] = useState(runner?.id ?? 'mcp')
  const [words, find] = useState(''),
    [all, more] = useState(!!model?.old)
  const [stars, star] = useState(starsOf)
  const { listening } = useDesk()
  // It stands above the button, as wide as it needs and never outside the window.
  useLayoutEffect(() => {
    const el = box.current!
    el.showPopover()
    const place = () => {
      const from = anchor.getBoundingClientRect(),
        { width, height } = el.getBoundingClientRect()
      const above = from.top > height + 12 || from.top > innerHeight - from.bottom
      el.style.left = Math.max(8, Math.min(innerWidth - width - 8, from.left - 8)) + 'px'
      el.style.top = Math.max(8, above ? from.top - height - 8 : Math.min(from.bottom + 8, innerHeight - height - 8)) + 'px'
    }
    place()
    el.querySelector('input')?.focus({ preventScroll: true })
    const eye = new ResizeObserver(place)
    eye.observe(el)
    addEventListener('resize', place)
    const away = (e: Event) => !el.contains(e.target as Node) && !anchor.contains(e.target as Node) && shut()
    document.addEventListener('pointerdown', away, true)
    return () => {
      eye.disconnect()
      removeEventListener('resize', place)
      document.removeEventListener('pointerdown', away, true)
    }
  }, [])
  const wanted = words.trim().toLowerCase()
  const every = runners.filter(usable).flatMap((r) => r.models.filter((m) => !m.hidden).map((m) => ({ r, m, key: r.id + ':' + m.id })))
  const inTab = tab === 'stars' ? stars.flatMap((k) => every.find((v) => v.key === k) ?? []) : every.filter((v) => v.r.id === tab)
  const hits = wanted ? every.filter(({ r, m }) => wanted.split(/\s+/).every((w) => (r.name + ' ' + m.name + ' ' + (m.about ?? '')).toLowerCase().includes(w))) : inTab
  const shown = wanted || tab === 'stars' || all ? hits : hits.filter((v) => !v.m.old)
  const at = runners.find((r) => r.id === tab)
  const [failed, fail] = useState('')
  const request = (id: string) => {
    fail('')
    void setRunner(id, { do: 'models' }).catch(() => fail(id))
  }
  useEffect(() => {
    if (at?.catalog === 'pending' || at?.catalog === 'failed') request(at.id)
  }, [at?.id, at?.catalog === 'pending'])
  const loading = !wanted && !!at && (at.checking || at.catalog === 'pending') && failed !== at.id
  const active = !wanted && at && at.id !== runner?.id ? shown[0]?.m : model
  const owner = !wanted && at ? at : runner
  const level = owner?.id === runner?.id && active?.id === model?.id ? effort : active?.effort
  const pick = (r: Runner, m: RunnerModel, close?: boolean) => {
    if (fixed && fixed !== r.id) return
    choose({ app: r.id, model: m.id, look, ...(runner?.id === r.id && effort && effort !== model?.effort && m.efforts.includes(effort) ? { effort } : {}) })
    if (close) shut(true)
  }
  const keys = (e: KeyboardEvent) => {
    e.stopPropagation()
    const el = box.current!,
      now = document.activeElement as HTMLElement
    const rows = [...el.querySelectorAll<HTMLElement>('.w-pick-list [data-pick]:not(:disabled)')],
      levels = [...el.querySelectorAll<HTMLElement>('.w-pick-levels button')]
    const n = Number(e.key)
    if (!loading && n > 0 && (mac ? e.metaKey : e.ctrlKey) && shown[n - 1]) {
      e.preventDefault()
      return pick(shown[n - 1].r, shown[n - 1].m, true)
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      if (words) return find('')
      return shut(true)
    }
    if (!loading && e.key === 'Enter' && now.tagName === 'INPUT' && shown[0]) {
      e.preventDefault()
      return pick(shown[0].r, shown[0].m, true)
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const list = levels.includes(now) ? levels : now.closest('.w-pick-rail') ? [...el.querySelectorAll<HTMLElement>('.w-pick-rail button')] : rows
      const i = list.indexOf(now)
      e.preventDefault()
      if (e.key === 'ArrowUp' && list === rows && i <= 0) return el.querySelector('input')?.focus()
      list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
    } else if (e.key === 'ArrowRight' && rows.includes(now) && levels.length) {
      e.preventDefault()
      ;(levels.find((l) => l.getAttribute('aria-checked') === 'true') ?? levels[0]).focus()
    } else if (e.key === 'ArrowLeft' && levels.includes(now)) {
      e.preventDefault()
      ;(rows.find((l) => l.getAttribute('aria-checked') === 'true') ?? rows[0])?.focus()
    }
  }
  const mcp = tab === 'mcp' && !wanted
  return (
    <div ref={box} popover="manual" role="dialog" aria-label="Who does it" className="w-pick" onKeyDown={keys}>
      <nav className="w-pick-rail" aria-label="Agents of this computer">
        <Rail on={tab === 'stars' && !wanted} label="Favorites" go={() => (find(''), go('stars'))}>
          <Star />
        </Rail>
        {runners
          .filter(usable)
          .map((r) => (
            <Rail key={r.id} on={tab === r.id && !wanted} news={!!r.newest} label={r.name + (r.newest ? ', update available' : r.signedIn === false ? ', not signed in' : '')} go={() => (find(''), more(false), go(r.id))}>
              <RunnerLogo r={r} />
            </Rail>
          ))}
        {!fixed && (
          <Rail on={mcp} label="Agents that listen over MCP" go={() => (find(''), go('mcp'))}>
            <Plug />
          </Rail>
        )}
        <Rail
          label="Add an agent or account"
          go={() => {
            shut()
            manageAgents.show(true)
          }}
        >
          <Plus />
        </Rail>
      </nav>
      <div className="w-pick-list">
        <label>
          <Search />
          <input type="search" aria-label="Search models" placeholder="Search models" value={words} onChange={(e) => find(e.target.value)} />
        </label>
        <div role="radiogroup" aria-label={at?.name ?? 'Models'}>
          {mcp ? (
            <>
              <p>Any agent that is connected over MCP and waits for tasks can do it.</p>
              {[{ id: '', name: 'Whoever is free', app: undefined }, ...listening].map((v) => (
                <span key={v.id} className="w-pick-row">
                  <button type="button" role="radio" data-pick aria-checked={!runner && to === v.id} onClick={() => (choose('mcp'), send(v.id))}>
                    {v.id ? <AgentLogo name={v.name} app={v.app} /> : <Plug />}
                    <span>{v.name}</span>
                    {!runner && to === v.id && <Check />}
                  </button>
                </span>
              ))}
            </>
          ) : (
            <>
              {fixed && (wanted || (at && at.id !== fixed) || tab === 'stars') && <p>Switch agents when the current response finishes.</p>}
              {loading && <p role="status">Loading models…</p>}
              {!loading && shown.map(({ r, m, key }, i) => (
                <span key={key} className="w-pick-row">
                  <button type="button" role="radio" disabled={!!fixed && fixed !== r.id} data-pick aria-checked={runner?.id === r.id && model?.id === m.id} title={m.about} onClick={() => pick(r, m)}>
                    <RunnerLogo r={r} />
                    <span>{modelName(m.name)}</span>
                    {runner?.id === r.id && model?.id === m.id && <Check />}
                  </button>
                  <button type="button" className="w-pick-star" aria-pressed={stars.includes(key)} aria-label={(stars.includes(key) ? 'Remove from favorites: ' : 'Add to favorites: ') + m.name} onClick={() => star(setStar(key))}>
                    <Star />
                  </button>
                  {i < 9 && <kbd>{(mac ? '⌘' : 'Ctrl+') + (i + 1)}</kbd>}
                </span>
              ))}
              {!wanted && tab !== 'stars' && !all && hits.length > shown.length && (
                <button type="button" className="w-pick-more" onClick={() => more(true)}>
                  Show more
                </button>
              )}
              {!shown.length && <p>{wanted ? 'No model with this name.' : tab === 'stars' ? 'Press the star next to a model to keep it here.' : ''}</p>}
              {!wanted && at && (at.catalog === 'failed' || failed === at.id) && (
                <p role="status">Could not load models. <button type="button" onClick={() => request(at.id)}>Retry</button></p>
              )}
              {!wanted && !loading && active?.id && !active.efforts.length && shown.some(v => v.r.id === owner?.id && v.m.id === active.id) && (
                <p>This agent does not report reasoning options for this model.</p>
              )}
              {!wanted && at?.catalog === 'default' && <p>This agent uses its configured model.</p>}
              {!wanted && at && <State r={at} />}
            </>
          )}
        </div>
      </div>
      {!!active?.efforts.length && (!fixed || owner?.id === fixed) && !mcp && !loading && shown.some(v => v.r.id === owner?.id && v.m.id === active.id) && (
        <div className="w-pick-levels" role="radiogroup" aria-label="Reasoning">
          <h4>
            Reasoning <small>{modelName(active.name)}</small>
          </h4>
          {(active.effort ? active.efforts : ['', ...active.efforts]).map((v) => {
            const on = v === (level ?? '')
            return (
              <button key={v} type="button" role="radio" aria-checked={on} onClick={() => choose({ app: owner!.id, model: active.id, look, ...(v && v !== active.effort ? { effort: v } : {}) })}>
                <span>{v ? effortName(v) : 'Automatic'}</span>
                {v === (active.effort ?? '') && !on && <small>Default</small>}
                {on && <Check />}
              </button>
            )
          })}
        </div>
      )}
      <footer>
        <Button
          className="w-text"
          onClick={() => {
            shut()
            manageAgents.show()
          }}
        >
          <Settings2 /> Manage agents
        </Button>
        {runner && (
          <Button className="w-text" aria-pressed={look} title={look ? 'It answers and changes nothing' : 'It changes files, and you can take back every step'} onClick={() => choose({ app: runner.id, model: model?.id, effort, look: !look })}>
            {look ? <Eye /> : <Pencil />} {look ? 'Only looks' : 'Can edit'}
          </Button>
        )}
      </footer>
    </div>
  )
}
function Rail({ on, news, label, go, children }: { on?: boolean; news?: boolean; label: string; go(): void; children: ReactNode }) {
  return (
    <button type="button" aria-current={on || undefined} data-news={news || undefined} aria-label={label} title={label} onClick={go}>
      {children}
    </button>
  )
}
// What stands between a person and this agent, with the way on.
export function State({ r }: { r: Runner }) {
  const act = (what: 'update' | 'login' | 'stop') => void setRunner(r.id, { do: what }).catch((e) => toast.show(message(e)))
  if (r.busy)
    return (
      <div className="w-pick-state" role="status">
        <Loader className="w-turn" />
        <span>{r.busy === 'update' ? 'Updating ' + r.name : 'Finish signing in on the page that opened'}</span>
        <Button className="w-text" onClick={() => act('stop')}>
          Cancel
        </Button>
      </div>
    )
  if (!r.version)
    return (
      <div className="w-pick-state">
        <span>{r.path ? 'There is no program at ' + r.path + '.' : r.name + ' is not on this computer.'}</span>
        <a className="w-button w-text" href={r.get} target="_blank" rel="noreferrer">
          <ExternalLink /> Get it
        </a>
      </div>
    )
  return (
    <>
      {r.signedIn === false && (
        <div className="w-pick-state">
          <span>{r.name} is not signed in.</span>
          {r.logsIn ? (
            <Button className="w-text" onClick={() => act('login')}>
              <LogIn /> Sign in
            </Button>
          ) : (
            <code>{r.signIn}</code>
          )}
        </div>
      )}
      {r.newest && (
        <div className="w-pick-state">
          <span>Version {r.newest} is out.</span>
          {r.updates && (
            <Button className="w-text" onClick={() => act('update')}>
              <Download /> Update
            </Button>
          )}
        </div>
      )}
      {r.failed && <p role="alert">{r.failed}</p>}
    </>
  )
}
