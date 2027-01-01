import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import type { Crew, Runner } from '../../work/task'
import { Issue, root } from '../store'
import { claude } from './claude'
import { codex } from './codex'
import { tail, type Driver, type Found, type Place } from './driver'
import { gemini, guests, opencode, other } from './others'
import { ask, end, find, forgetPlaces, start } from './program'

// The agents of this computer: what is there, for which account, which version, and what a person
// set about them. It is in one file next to the data, since it belongs to the computer.
export const drivers: Record<string, Driver> = { claude, codex, opencode, gemini, ...guests, other }
const setup = z.object({
  id: z.string().regex(/^[a-z]+(-\d{1,3})?$/),
  app: z.string().refine((v) => Object.hasOwn(drivers, v)),
  name: z.string().trim().max(40).optional(),
  // Where it is, when it is not found by itself.
  program: z.string().trim().max(500).optional(),
  args: z.array(z.string().max(200)).max(20).optional(),
  // The folder with another account.
  home: z.string().trim().max(500).optional(),
  off: z.boolean().optional(),
  // More settings for its environment.
  env: z.record(z.string().regex(/^[A-Za-z_]\w{0,80}$/), z.string().max(4000)).optional(),
  // Models that are not offered, and ones the person added by their id.
  hidden: z.array(z.string().max(120)).max(400).optional(),
  extra: z.array(z.string().regex(/^[\w.:/@[\]-]{1,120}$/)).max(40).optional(),
})
type Setup = z.infer<typeof setup>
const kept = join(root, 'agents.json')
let list: Setup[] | undefined,
  auto = false
function setups(): Setup[] {
  if (!list) {
    let own: Setup[] = []
    try {
      const v = z.object({ auto: z.boolean(), agents: z.array(setup) }).parse(JSON.parse(readFileSync(kept, 'utf8')))
      own = v.agents
      auto = v.auto
    } catch {
      /* Nothing set yet. */
    }
    // One of each app is always there, first with the account the program has by itself.
    const first = Object.keys(drivers).filter((app) => app !== 'other')
    list = [...first.map((app) => own.find((s) => s.id === app) ?? ({ id: app, app } as Setup)), ...own.filter((s) => !first.includes(s.id))]
  }
  return list
}
function keep(next: Setup[]) {
  list = next
  writeFileSync(kept + '.new', JSON.stringify({ auto, agents: next }, null, 1), { mode: 0o600 })
  renameSync(kept + '.new', kept)
}
export const nameOf = (s: Setup) => s.name || drivers[s.app].name
export function setupOf(id: string) {
  const s = setups().find((s) => s.id === id)
  return s && { ...s, driver: drivers[s.app], called: nameOf(s) }
}
const whole = (path: string) => (path.startsWith('~') ? join(homedir(), path.slice(1)) : path)
// Some distributions ship more than one executable for the same account.
const aliases: Record<string, string[]> = {
  kilo: ['kilocode'], qoder: ['qoder'], codebuddy: ['codebuddy-code', 'cbc'], gitlabduo: ['duo-linux-x64', 'duo-linux-arm64'],
  cursor: ['agent'], antigravity: ['antigravity'],
}
export async function placeOf(id: string): Promise<Place | undefined> {
  const s = setupOf(id)
  if (!s) return
  const command = s.program ? whole(s.program) : s.driver.command
  let program = command && (await find(command))
  if (!s.program && !program) {
    for (const alias of aliases[s.app] ?? []) {
      const path = await find(alias)
      if (!path) continue
      // Avoid launching an IDE or an unrelated executable as a coding agent.
      if (alias === 'antigravity' || alias === 'agent') {
        const help = await ask({ program: path }, ['--help'], 2500)
        if (!/\bacp\b/i.test(help) || (alias === 'agent' && !/cursor/i.test(help))) continue
      }
      program = path
      break
    }
  }
  return program ? { program, args: s.args, env: { ...s.env, ...(s.home && s.driver.home ? { [s.driver.home]: whole(s.home) } : {}) } } : undefined
}

// ---- What is there ----
type Busy = { what: 'update' | 'login'; stop(): void }
type Scan = { at: number; runner: Partial<Runner>; pending: boolean; done: Promise<void> }
const busy = new Map<string, Busy>(),
  failed = new Map<string, string>(),
  seen = new Map<string, Scan>(),
  newest = new Map<string, { at: number; version: Promise<string | undefined> }>()
const hour = 3600_000
// A program that was not found is looked for again soon: it may just have been installed.
function look(s: Setup, fresh: boolean): Scan {
  const before = seen.get(s.id)
  if (before && (before.pending || Date.now() - before.at < (fresh ? 4000 : before.runner.version ? hour / 6 : 20_000))) return before

  const scan: Scan = { at: Date.now(), runner: before?.runner ?? {}, pending: true, done: Promise.resolve() }
  seen.set(s.id, scan)
  scan.done = (async () => {
    const place = await placeOf(s.id)
    if (!place) {
      scan.runner = {}
      return
    }
    const version = s.app === 'other' ? Promise.resolve('') : ask(place, ['--version'])
    if (!s.program && ['nova', 'bob', 'cortex', 'duo', 'kimchi', 'dirac', 'droid'].includes(drivers[s.app].command)) {
      // These short names are also used by unrelated command-line programs.
      const [about, help] = await Promise.all([version, ask(place, ['--help'], 3000)])
      if (!/\bacp\b/i.test(help) && !/factory|snowflake|gitlab|compass|ibm|kimchi|dirac.run/i.test(about + help)) {
        scan.runner = {}
        return
      }
    }
    const defaults = [{ id: '', name: nameOf(s) + ' · Default', about: 'With the model it is set to', efforts: [] }]
    if (scan.runner.program !== place.program)
      scan.runner = { program: place.program, version: 'installed', models: defaults, checking: true }
    await Promise.all([
      version.then(about => {
        scan.runner = { ...scan.runner, version: about.match(/\d+\.\d+[\w.-]*/)?.[0] ?? 'installed' }
      }),
      drivers[s.app].models(place).catch((): Found => ({ models: [] })).then(more => {
        scan.runner = { ...scan.runner, ...more, models: more.models.length ? more.models : defaults, checking: undefined }
      }),
    ])
  })().catch(() => {
    // One agent's probe can fail without hiding every agent in the panel.
    scan.runner = { ...scan.runner, checking: undefined }
  }).finally(() => { scan.pending = false })
  return scan
}
// Keep model discovery separate from the PATH scan. Only the requested account starts.
type Catalog = Pick<Runner, 'catalog' | 'models' | 'signedIn'>
const catalogs = new WeakMap<Setup, { program: string; at: number; result?: Catalog; request: Promise<void> }>()
async function discover(s: Setup) {
  const driver = drivers[s.app]
  if (s.off || !driver.discover) return
  const place = await placeOf(s.id)
  if (!place) return
  const old = catalogs.get(s)
  if (old && !old.result && old.program === place.program) return old.request
  const entry: NonNullable<ReturnType<typeof catalogs.get>> = {
    program: place.program, at: Date.now(),
    request: driver.discover(place).then((v) => {
      entry.result = { ...v, catalog: v.models.length ? undefined : 'default' }
    }, () => { entry.result = { models: old?.program === place.program ? old.result?.models ?? [] : [], catalog: 'failed' } }),
  }
  catalogs.set(s, entry)
  return entry.request
}
const check = (app: string) => {
  const before = newest.get(app)
  if (before && Date.now() - before.at < 6 * hour) return before.version
  const version = process.env.HYPERFLOW_AGENT_NEWEST ? Promise.resolve((JSON.parse(process.env.HYPERFLOW_AGENT_NEWEST) as Record<string, string>)[app]) : (drivers[app].newest?.().catch(() => undefined) ?? Promise.resolve(undefined))
  newest.set(app, { at: Date.now(), version })
  // Without a connection it asks again after a while.
  void version.then((v) => !v && newest.set(app, { at: Date.now() - 5.5 * hour, version }))
  return version
}
const later = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).map(Number))
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0)
  return false
}
const quote = (s: string) => (/^[\w@%+=:,./~-]+$/.test(s) ? s : `'${s}'`)
export async function found(fresh = false, updates = false): Promise<Crew> {
  if (fresh) forgetPlaces()
  const scans = setups().map(s => ({ s, scan: s.off ? undefined : look(s, fresh) }))
  const allScans = Promise.all(scans.map(({ scan }) => scan?.done))
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([allScans, new Promise<void>(resolve => { timer = setTimeout(resolve, 700) })])
  clearTimeout(timer)
  const scanning = scans.some(({ scan }) => scan?.pending)
  const all = await Promise.all(
    scans.map(async ({ s, scan }): Promise<Runner> => {
      const d = drivers[s.app]
      const version = (!updates && !auto) || s.off ? undefined : await Promise.race([check(s.app), new Promise<undefined>((r) => setTimeout(r, 1500))])
      const here = scan?.runner ?? {}
      const cached = catalogs.get(s)
      if (cached?.result && (updates || cached.program !== here.program || Date.now() - cached.at > (cached.result.catalog === 'failed' ? 15_000 : hour / 6))) catalogs.delete(s)
      const available = here.version ? catalogs.get(s)?.result : undefined
      const models = available?.models.length ? available.models : here.models ?? []
      const env = s.home && d.home && platform() !== 'win32' ? d.home + '=' + quote(s.home) + ' ' : ''
      return {
        id: s.id,
        kind: s.app,
        app: d.app,
        name: nameOf(s),
        own: s.id !== s.app,
        get: d.get,
        off: s.off,
        path: s.program,
        args: s.args?.join(' '),
        home: s.home,
        hasHome: !!d.home,
        env: Object.keys(s.env ?? {}),
        ...here,
        catalog: available ? available.catalog : here.version && !here.checking && d.discover && !here.models?.some(m => m.id) ? 'pending' : undefined,
        signedIn: available?.signedIn ?? here.signedIn,
        models: [...models, ...(here.version ? (s.extra ?? []).filter(id => !models.some(m => m.id === id)).map((id) => ({ id, name: id, efforts: [], own: true })) : [])].map((m) => (s.hidden?.includes(m.id) ? { ...m, hidden: true } : m)),
        ...(version && here.version && !here.checking && later(version, here.version) ? { newest: version } : {}),
        updates: !!d.update,
        logsIn: !!d.login,
        signIn: env + d.signIn,
        busy: busy.get(s.id)?.what,
        failed: failed.get(s.id),
      }
    }),
  )
  return { auto, scanning: scanning || undefined, agents: all.filter((r) => r.own || r.version || r.off || r.path || !drivers[r.kind].guest) }
}

// ---- What a person does with them ----
async function run(id: string, what: Busy['what'], wait: number) {
  const s = setupOf(id)!,
    args = s.driver[what]
  const place = await placeOf(id)
  if (!args || !place) throw new Issue(s.called + ' cannot do this from here.')
  if (busy.has(id)) return
  failed.delete(id)
  let said = ''
  const child = await start(place.program, args, homedir(), place.env)
  child.stdin?.end()
  for (const from of [child.stdout, child.stderr]) from?.setEncoding('utf8').on('data', (v: string) => (said = (said + v).slice(-4000)))
  const late = setTimeout(() => end(child), wait)
  let stopped = false
  busy.set(id, { what, stop: () => ((stopped = true), end(child)) })
  child.once('error', (e) => (said += '\n' + e.message))
  child.once('close', (code) => {
    clearTimeout(late)
    busy.delete(id)
    // The same program serves its other accounts.
    for (const t of setups()) if (t.app === s.app) seen.delete(t.id)
    if (code !== 0 && !stopped) failed.set(id, tail(said) || (what === 'update' ? 'The update did not work.' : 'The sign-in did not work.'))
  })
}
export const isBusy = (id: string) => busy.get(id)?.what
const change = setup
  .omit({ id: true, app: true })
  .partial()
  // An empty value leaves the one that is kept, since the page never gets to see it.
  .extend({ env: z.record(z.string(), z.string().nullable()).optional() })
  .strict()
export async function manage(id: string | undefined, input: Record<string, unknown>, working: (id: string) => boolean) {
  if (typeof input.auto === 'boolean') {
    const now = setups()
    auto = input.auto
    return void keep(now)
  }
  if (!id) {
    const v = setup.omit({ id: true }).parse(input)
    if (v.app === 'other' && !v.program) throw new Issue('Say which program starts this agent.')
    const last = Math.max(1, ...setups().map((s) => (s.app === v.app ? Number(s.id.split('-')[1] ?? 1) : 1)))
    return void keep([...setups(), await checked({ ...v, id: v.app + '-' + (last + 1) })])
  }
  const s = setups().find((s) => s.id === id)
  if (!s) throw new Issue('This agent is not here any more.', 404)
  if (input.do === 'models') return discover(s)
  if (input.do === 'update' || input.do === 'login') {
    if (input.do === 'update' && setups().some((t) => t.app === s.app && working(t.id))) throw new Issue(nameOf(s) + ' is working. Update it when it is done.')
    return run(id, input.do, input.do === 'update' ? 10 * 60_000 : 5 * 60_000)
  }
  if (input.do === 'stop') return void busy.get(id)?.stop()
  if (input.do === 'remove') {
    if (id === s.app) throw new Issue('This one is part of Hyperflow. Turn it off instead.')
    return void keep(setups().filter((t) => t !== s))
  }
  const { env, ...v } = change.parse(input)
  const all = env && setup.shape.env.parse(Object.fromEntries(Object.entries(env).flatMap(([k, w]) => (w ?? s.env?.[k]) === undefined ? [] : [[k, w ?? s.env![k]]])))
  seen.delete(id)
  failed.delete(id)
  const next = await checked({ ...s, ...v, ...(all ? { env: all } : {}) })
  keep(setups().map((t) => (t === s ? next : t)))
}
async function checked(s: Setup): Promise<Setup> {
  const v = Object.fromEntries(Object.entries(s).filter(([, v]) => v !== '' && v !== undefined && v !== false && !(typeof v === 'object' && !Object.keys(v).length))) as Setup
  if (v.program && (v.app !== 'other' || isAbsolute(whole(v.program))) && !(await find(whole(v.program)))) throw new Issue('There is no program at ' + v.program + '.')
  if (v.home && !isAbsolute(whole(v.home))) throw new Issue('Write the whole path of the folder, such as ~/.claude-work.')
  return v
}
