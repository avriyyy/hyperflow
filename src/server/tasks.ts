import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { z } from 'zod'
import type { Project } from '../studio/model'
import { patience } from '../work/crew/mood'
import type { Along, Desk, RunChoice, Said, Task, TaskState, TaskView, Trouble } from '../work/task'
import { detachAll, most, send } from './attached'
import { anyInk, everyone, feels, give, inkOf, onMove, touched } from './live'
import { name, uid } from './schema'
import { db, id as newId, Issue, read, root, transaction } from './store'
import { putBack } from './trail'
import { undo as undoWork } from './work'
import { templates } from './templates'
import { checkFolder, onLeave } from './workspace'

// What people ask agents to do, and what came of it. An agent on the computer of the
// user waits here for the next task. In the desktop app this can also start the agent itself, see runners.ts.

type Row = Record<string, string | number | null>
type Grant = Record<string, unknown>
const get = db.prepare('SELECT * FROM tasks WHERE id=?')
const any = db.prepare('SELECT 1 FROM tasks WHERE owner=? LIMIT 1')
export const tasksOf = (owner: string) => !!any.get(owner)
const add = db.prepare('INSERT INTO said(task,at,who,text,data) VALUES(?,?,?,?,?)')
const nameOf = db.prepare("SELECT json_extract(data,'$.name') name,json_extract(data,'$.kind') kind,json_extract(data,'$.org') org,json_extract(data,'$.folder') folder FROM open_projects WHERE id=? AND owner=?")
const heardPrompt = db.prepare("SELECT at FROM said WHERE task=? AND who='user' AND n<=? ORDER BY n DESC LIMIT 1")
function promptAt(r: Row) {
  const prompt = heardPrompt.get(r.id, r.heard)
  return prompt ? Number(prompt.at) : undefined
}
function addResponse(r: Row, text: string, options?: string[]) {
  const at = Date.now(), start = promptAt(r) ?? (r.since ? Number(r.since) : undefined)
  const run: RunChoice | undefined = r.run ? JSON.parse(String(r.run)) : undefined
  const response: NonNullable<Said['response']> = {
    color: String(r.color ?? (r.grantId ? inkOf(String(r.grantId)) : colorNext(String(r.owner)))),
    name: r.agent ? String(r.agent) : undefined,
    app: run?.app,
    model: run?.model,
    effort: run?.effort,
    elapsed: start === undefined ? undefined : Math.max(0, at - start),
  }
  return Number(add.run(r.id, at, 'agent', text, JSON.stringify({ response, ...(options ? { options } : {}) })).lastInsertRowid)
}
const kept = db.prepare('SELECT 1 FROM changes WHERE file=? AND rev=?')
const lastStep = db.prepare("SELECT n,text,data FROM said WHERE task=? AND who='step' ORDER BY n DESC LIMIT 1")
const lastPrompt = db.prepare("SELECT n,data FROM said WHERE task=? AND who='user' ORDER BY n DESC LIMIT 1")
function promptFile(row: ReturnType<typeof lastPrompt.get>) {
  return row && (JSON.parse(String(row.data ?? '{}')) as Partial<Said>).file
}

const desks = new Map<string, Set<() => void>>()
const waiters = new Map<string, Set<() => void>>()
// Who listens. A moment passes between two calls of the same agent.
const here = new Map<string, { owner: string; name: string; app?: string; until: number; first: number }>()
const open = new Set<() => void>()
process.on('hyperflow:left' as 'exit', () => [...open].forEach((close) => close()))
const grace = 90_000
const tell = (owner: string) => desks.get(owner)?.forEach((send) => send())
const ownerOf = db.prepare('SELECT owner FROM open_projects WHERE id=?')
onMove.tell = (project) => {
  if (!desks.size) return
  const owner = ownerOf.get(project)?.owner
  if (owner) tell(String(owner))
}
const wake = (owner: string) => waiters.get(owner)?.forEach((look) => look())

function task(owner: string, id: string) {
  const row = get.get(id) as Row | undefined
  if (!row || row.owner !== owner) throw new Issue('This task is gone.', 404)
  return row
}
// The face that waits for a task has the colour of the task already.
const nextInk = new Map<string, string>()
function colorNext(owner: string) {
  const ink = nextInk.get(owner) ?? anyInk()
  nextInk.set(owner, ink)
  return ink
}
// An agent takes the colour of its task, unless it does another one at the moment.
function wear(r: Row, agent: string) {
  const other = working(agent).some((t) => t.id !== r.id),
    color = other ? inkOf(agent) : String(r.color ?? inkOf(agent))
  give(agent, color)
  return color
}
function view(r: Row): Task {
  const file = r.file ? nameOf.get(r.file, r.owner) : undefined
  const recent = r.state === 'working' ? lastStep.get(r.id) : undefined,
    step = recent && Number(recent.n) > Number(lastPrompt.get(r.id)?.n ?? 0) ? recent : undefined,
    at = step && (JSON.parse(String(step.data)) as Partial<Said>).file
  return {
    id: String(r.id),
    // Where its file is now, wherever it was when the task began.
    org: String((file ? file.org : r.org) ?? ''),
    folder: String((file ? file.folder : r.folder) ?? ''),
    ...(file ? { file: { id: String(r.file), name: String(file.name), kind: (file.kind as Task['file'] & string) ?? 'design' } } : {}),
    title: String(r.title),
    color: String(r.color ?? (r.grantId ? inkOf(String(r.grantId)) : colorNext(String(r.owner)))),
    state: r.state as TaskState,
    made: Number(r.made),
    changed: Number(r.changed),
    agent: r.agent ? { id: String(r.grantId), name: String(r.agent), app: r.app ? String(r.app) : undefined } : undefined,
    worked: Number(r.worked),
    since: r.since ? Number(r.since) : undefined,
    now: step ? String(step.text) : undefined,
    at: at && nameOf.get(at, r.owner) ? at : undefined,
    undone: !!r.undone,
    ...(['waiting', 'working', 'asking'].includes(String(r.state)) && { marks: marksOf(String(r.id)) }),
    run: r.run ? (({ app, model, effort, look }) => ({ app, model, effort, look }))(JSON.parse(String(r.run))) : undefined,
  } as Task
}
const quoted = db.prepare("SELECT data FROM said WHERE task=? AND who='user' ORDER BY n DESC LIMIT 6")
function marksOf(id: string) {
  for (const { data } of quoted.all(id)) {
    const spots = (JSON.parse(String(data ?? '{}')) as Said).spots?.filter((s) => s.quote || s.cell || s.ids?.length)
    if (spots?.length) return spots
  }
}
const listening = (owner: string) => {
  const now = Date.now()
  for (const [k, v] of here) if (v.until < now) here.delete(k)
  return [...here].filter(([, v]) => v.owner === owner).map(([id, { name, app }]) => ({ id, name, app }))
}
const deskOf = (owner: string): Desk => ({
  listening: listening(owner),
  next: colorNext(owner),
  tasks: (db.prepare('SELECT * FROM tasks WHERE owner=? ORDER BY changed DESC LIMIT 60').all(owner) as Row[]).map(view),
  there: everyone()
    .filter((a) => Date.now() - a.at < patience && nameOf.get(a.project, owner))
    .map(({ id, name, color, project, action, at, mood }) => ({ id, name, color, project, action, at, mood })),
})
export function viewTask(owner: string, id: string): TaskView {
  const r = task(owner, id)
  const said = db
    .prepare('SELECT * FROM said WHERE task=? ORDER BY n DESC LIMIT 600')
    .all(id)
    .reverse()
    .map((s) => ({ n: Number(s.n), at: Number(s.at), who: s.who, text: String(s.text), ...JSON.parse(String(s.data ?? '{}')) })) as Said[]
  // Changes that were made shortly after each other are one step in the history.
  for (const v of said) if (v.rev && !kept.get(v.file!, v.rev)) delete v.rev
  const files = [...new Set(said.flatMap((s) => (s.who === 'step' && s.file ? [s.file] : [])))].flatMap((f) => {
    const v = nameOf.get(f, owner)
    return v ? [{ id: f, name: String(v.name), kind: (v.kind ?? 'design') as NonNullable<Task['file']>['kind'] }] : []
  })
  return { ...view(r), promptAt: promptAt(r), said, files, undoable: r.state !== 'working' && files.some((f) => f.kind === 'design' ? existsSync(place(id, f.id)) : said.some((s) => s.file === f.id && s.rev)) }
}
function set(r: Row, state: TaskState, more: Record<string, string | number | null> = {}) {
  const now = Date.now()
  // Only the time an agent works on it counts.
  const worked = Number(r.worked) + (r.since ? now - Number(r.since) : 0)
  const next: Row = { ...more, state, changed: now, worked, since: state === 'working' ? now : null }
  const keys = Object.keys(next)
  db.prepare(`UPDATE tasks SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`).run(...keys.map((k) => next[k]), r.id)
  Object.assign(r, next)
  if (state === 'stopped' || state === 'done') cancelTools(String(r.id))
  const mood = ({ done: 'done', asking: 'ask', stopped: 'oops' } as const)[state as 'done']
  if (mood && r.grantId) feels(String(r.grantId), mood)
}

// ---- The person ----
export const taskShape = z.object({
  org: name.or(z.literal('')).optional(),
  folder: name.or(z.literal('')).optional(),
  file: uid.optional(),
  text: z.string().trim().min(1, 'Write what the agent should do.').max(8000),
  about: z
    .object({ part: z.string().max(100).optional(), ids: z.array(z.string().max(100)).max(100).optional(), names: z.array(z.string().max(120)).max(100).optional(), cell: z.string().max(40).optional(), quote: z.string().max(2000).optional() })
    .optional(),
  with: z.array(z.union([z.strictObject({ id: uid }), z.strictObject({ file: uid })])).max(most, 'Attach up to ' + most + ' files.').optional(),
  spots: z
    .array(z.union([
      z.strictObject({ file: z.string().max(100), name: z.string().min(1).max(80), template: z.literal(true) }),
      z.strictObject({ file: uid, name: z.string().min(1).max(80), part: z.string().max(100).optional(), ids: z.array(z.string().max(100)).max(100).optional(), cell: z.string().max(40).optional(), quote: z.string().max(2000).optional() }),
    ]))
    .max(20)
    .optional(),
  to: uid.optional(),
  run: z.object({ app: z.string().regex(/^[a-z]+(-\d{1,3})?$/), look: z.boolean().optional(), model: z.string().regex(/^[\w.:/@[\]-]{1,120}$/).optional(), effort: z.string().regex(/^[a-z]{1,12}$/).optional() }).optional(),
})
type Ask = z.infer<typeof taskShape> & { org: string; folder: string }
// A conversation belongs to one project, and so does everything that goes along with it.
const beside = (at: { org?: unknown; folder?: unknown }, p: Project) => String(at.org ?? '') === (p.org ?? '') && String(at.folder ?? '') === (p.folder ?? '')
const along = (owner: string, task: string, list: Ask['with'], at: { org?: unknown; folder?: unknown }): Along[] | undefined =>
  list?.length
    ? list.map((v) => {
        if ('id' in v) return send(owner, task, [v.id])[0]
        const p = read(owner, v.file)
        if (!beside(at, p)) throw new Issue(p.name + ' is in another project. Duplicate or move it into this one first.')
        return { file: p.id, name: p.name, kind: p.kind ?? 'design' }
      })
    : undefined
// Only files the person has can be named.
function known(owner: string, spots: Ask['spots'], at: { org?: unknown; folder?: unknown }) {
  if (!spots?.length) return
  const cards = spots.some(s => 'template' in s) ? templates(owner) : []
  return spots.filter(s => {
    if (!('template' in s)) return beside(at, read(owner, s.file))
    if (!cards.some(t => t.id === s.file)) throw new Issue('This template is no longer available. Choose another with #.')
    return true
  })
}
export function ask(owner: string, v: Ask) {
  const open = v.file ? read(owner, v.file) : undefined
  // Where the file is, whatever the page believes.
  if (open) v = { ...v, org: open.org ?? '', folder: open.folder ?? '' }
  else checkFolder(owner, v.org, v.folder)
  const id = newId(),
    now = Date.now()
  transaction(() => {
    db.prepare('INSERT INTO tasks(id,owner,org,folder,file,title,state,made,changed,grantId,run,color) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
      id, owner, v.org, v.folder, v.file ?? null, titleOf(v.text), 'waiting', now, now, v.to ?? null, v.run ? JSON.stringify(v.run) : null, colorNext(owner),
    )
    nextInk.delete(owner)
    add.run(id, now, 'user', v.text, JSON.stringify({ file: v.file, about: v.about, spots: known(owner, v.spots, v), with: along(owner, id, v.with, v) }))
    const old = db.prepare('SELECT id FROM tasks WHERE owner=? ORDER BY changed DESC LIMIT -1 OFFSET 300').all(owner)
    for (const r of old) drop(String(r.id))
  })
  sweep()
  runner.look()
  tell(owner)
  wake(owner)
  return viewTask(owner, id)
}
// The desktop app puts its own in here.
export const runner = { look() {}, stop(_: string) {} }
const titleOf = (text: string) => {
  const line = text.trim().split('\n')[0].replace(/\s+/g, ' ')
  return line.length > 80 ? line.slice(0, 77).replace(/\s\S*$/, '') + '…' : line
}
export function answer(owner: string, id: string, text: string, about?: Ask['about'], file?: string, run?: RunChoice, more?: Ask['with'], spots?: Ask['spots']) {
  const r = task(owner, id),
    at = file ? read(owner, file) : roomOfTask(id),
    list = transaction(() => along(owner, id, more, at))
  // Another agent does not know what the first one did.
  if (run && r.run && r.state !== 'working') db.prepare('UPDATE tasks SET run=? WHERE id=?').run(JSON.stringify(JSON.parse(String(r.run)).app === run.app ? { ...JSON.parse(String(r.run)), ...run } : run), id)
  add.run(id, Date.now(), 'user', text, JSON.stringify({ file, about, spots: known(owner, spots, at), with: list }))
  halted.delete(String(r.grantId) + id)
  // The one who works on it hears it with the next answer. Else it waits for whoever is free.
  if (r.state !== 'working') set(r, 'waiting', { undone: null })
  runner.look()
  tell(owner)
  wake(owner)
  return viewTask(owner, id)
}
const halted = new Set<string>()
export function stop(owner: string, id: string) {
  const r = task(owner, id)
  cancelTools(id)
  if (r.run) runner.stop(id)
  else if (r.state === 'working') halted.add(String(r.grantId) + id)
  if (r.state === 'working' || r.state === 'waiting' || r.state === 'asking') set(r, 'stopped')
  tell(owner)
  return viewTask(owner, id)
}
// The agent went away in the middle of it.
export function release(owner: string, id: string) {
  const r = task(owner, id)
  if (r.state === 'working') set(r, 'waiting', { grantId: null, heard: 0 })
  tell(owner)
  wake(owner)
  return viewTask(owner, id)
}
function drop(id: string) {
  db.prepare('DELETE FROM said WHERE task=?').run(id)
  db.prepare('DELETE FROM tasks WHERE id=?').run(id)
  detachAll(id)
}
export function rename(owner: string, id: string, title: string) {
  task(owner, id)
  db.prepare('UPDATE tasks SET title=? WHERE id=?').run(title, id)
  tell(owner)
  return viewTask(owner, id)
}
export function remove(owner: string, id: string) {
  const r = task(owner, id)
  cancelTools(id)
  if (r.run) runner.stop(id)
  else if (r.state === 'working') halted.add(String(r.grantId) + id)
  drop(id)
  tell(owner)
  return {}
}

onLeave.project = (owner, org, folder) => {
  for (const r of db.prepare('SELECT * FROM tasks WHERE owner=?').all(owner) as Row[]) {
    const at = view(r)
    if (at.org === org && (at.folder === folder || (!at.folder && r.folder === folder && r.org === org))) remove(owner, at.id)
  }
}
// A file went somewhere else, and what was said about it went along.
export const moved = (owner: string, file: string, org: string, folder: string) => void db.prepare('UPDATE tasks SET org=?,folder=? WHERE owner=? AND file=?').run(org, folder, owner, file)

// ---- How a design was before the agent began ----
// Other kinds of file keep every step themselves.
const attic = join(root, 'before')
const place = (task: string, file: string) => join(attic, task + '.' + file + '.gz')
let swept = 0
function sweep() {
  if (Date.now() - swept < 3600_000 || !existsSync(attic)) return
  swept = Date.now()
  for (const f of readdirSync(attic)) if (swept - statSync(join(attic, f)).mtimeMs > 14 * 86400_000) rmSync(join(attic, f))
}
const pack = (p: Project) => gzipSync(JSON.stringify(p), { level: 3 })
function remember(task: string, p: Project) {
  const to = place(task, p.id)
  if (existsSync(to)) return
  mkdirSync(attic, { recursive: true, mode: 0o700 })
  writeFileSync(to, pack(p), { mode: 0o600 })
}
// Takes back what the agent did in this task, or puts it back when that was done already.
export function undoTask(owner: string, id: string, sure: boolean) {
  const r = task(owner, id)
  if (r.state === 'working') throw new Issue('Stop the agent first.', 409)
  const v = viewTask(owner, id),
    who = { by: String(r.agent ?? 'Agent') }
  const before = r.undone ? (JSON.parse(String(r.undone)) as Record<string, number[]>) : undefined
  const mixed = v.files.filter((f) => {
    if (f.kind !== 'design' || !existsSync(place(id, f.id))) return false
    const p = read(owner, f.id),
      old = JSON.parse(gunzipSync(readFileSync(place(id, f.id))).toString()) as Project
    return p.events.slice(0, p.version - old.version).some((e) => !e.text.startsWith('Agent · ' + r.agent) && !e.text.startsWith('Task · '))
  })
  if (mixed.length && !sure) throw new Issue('You changed ' + mixed.map((f) => f.name).join(' and ') + ' after the agent started. Your changes since then go too.', 409)
  const done: Record<string, number[]> = {}
  for (const f of v.files) {
      const p = read(owner, f.id)
      if (f.kind === 'design') {
        if (!existsSync(place(id, f.id))) continue
        const old = JSON.parse(gunzipSync(readFileSync(place(id, f.id))).toString()) as Project
        const now = pack(p)
        putBack(owner, p, old, before ? 'Task · Put back' : 'Task · Undone')
        writeFileSync(place(id, f.id), now, { mode: 0o600 })
        done[f.id] = []
        touched(f.id)
        continue
      }
      const revs = before ? (before[f.id] ?? []) : v.said.flatMap((s) => (s.file === f.id && s.rev ? [s.rev] : []))
      done[f.id] = []
      for (const rev of [...new Set(revs)].sort((a, b) => b - a)) {
        try {
          done[f.id].push(undoWork(owner, read(owner, f.id), rev, false, who).rev)
        } catch (e) {
          // Taken back by hand already, or too long ago.
          if (!(e instanceof Issue) || e.status !== 404) throw e
        }
      }
    }
  db.prepare('UPDATE tasks SET undone=?,changed=? WHERE id=?').run(before ? null : JSON.stringify(done), Date.now(), id)
  tell(owner)
  return viewTask(owner, id)
}

// ---- The agent ----
const working = (grant: string) => db.prepare("SELECT * FROM tasks WHERE grantId=? AND state='working' ORDER BY changed DESC").all(grant) as Row[]
// Which of the tasks of an agent a call belongs to. One key can serve two windows.
export const onTask = new AsyncLocalStorage<string>()
const belongs = (grant: string, file: string) => {
  const own = onTask.getStore()
  if (own) {
    const r = get.get(own) as Row | undefined
    return r?.state === 'working' ? r : undefined
  }
  const list = working(grant)
  return list.find((r) => r.file === file) ?? list[0]
}
// Long-running tools can outlive an MCP response while the agent polls.
const tools = new Map<string, AbortController>()
function cancelTools(id: string) {
  tools.get(id)?.abort()
  tools.delete(id)
}
export function toolSignal(grant: string, file: string) {
  const row = belongs(grant, file)
  if (!row) return onTask.getStore() ? AbortSignal.abort() : undefined
  const id = String(row.id)
  let controller = tools.get(id)
  if (!controller) tools.set(id, controller = new AbortController())
  return controller.signal
}
// Runs before every tool that touches a file.
export function atWork(grant: string, p: Project) {
  const r = belongs(grant, p.id)
  if (r) return void ((p.kind ?? 'design') === 'design' && remember(String(r.id), p))
  if ([...halted].some((k) => k.startsWith(grant)))
    throw new Issue('The user stopped this task. Do nothing more for it. Call wait_for_task when you should go on listening.', 409)
}
export function step(owner: string, grant: string, file: string, text: string, part?: string, rev?: number) {
  const r = belongs(grant, file)
  if (!r) return
  const now = Date.now(),
    prior = lastStep.get(r.id),
    was = prior && (JSON.parse(String(prior.data)) as Partial<Said>)
  // Done once already: the same words now mean the next change.
  if (prior && Number(prior.n) > Number(lastPrompt.get(r.id)?.n ?? 0) && prior.text === text && was!.file === file && (rev || !was!.rev))
    db.prepare('UPDATE said SET at=?,data=? WHERE n=?').run(now, JSON.stringify({ ...was, part: part ?? was!.part, times: (was!.times ?? 1) + (rev ? 0 : 1), rev: rev ?? was!.rev }), prior.n)
  else {
    add.run(r.id, now, 'step', text, JSON.stringify({ file, part, rev }))
    if (!r.file) db.prepare('UPDATE tasks SET file=? WHERE id=?').run(file, r.id)
  }
  db.prepare('UPDATE tasks SET changed=? WHERE id=?').run(now, r.id)
  tell(owner)
}
const mayTake = (grant: Grant, r: Row) => !!(Number(grant.writeAccess) & 8) || (!!r.file && r.file === grant.project)
function brief(r: Row, link: (file: string, kind?: string) => string) {
  const news = db.prepare("SELECT * FROM said WHERE task=? AND who='user' AND n>? ORDER BY n").all(r.id, r.heard)
  if (news.length) db.prepare('UPDATE tasks SET heard=? WHERE id=?').run(news.at(-1)!.n, r.id)
  return news.map((s) => {
    const { file, about, spots, with: list } = JSON.parse(String(s.data ?? '{}')) as Partial<Said>
    const f = file && nameOf.get(file, r.owner)
    const files = list?.filter((v) => v.file && nameOf.get(v.file, r.owner)),
      attached = list?.filter((v) => !v.file)
    return {
      says: String(s.text),
      ...(f ? { openFile: { fileId: file!, name: String(f.name), kind: f.kind ?? 'design', url: link(file, String(f.kind ?? 'design')) } } : {}),
      ...(files?.length ? { mentionedFiles: files.map((v) => ({ fileId: v.file!, name: v.name, kind: v.kind as string })) } : {}),
      ...(attached?.length ? { attachments: attached.map((v) => ({ attachmentId: (v as { id: string }).id, name: v.name, kind: v.kind as string })) } : {}),
      ...(about?.part ? { openPart: about.part } : {}),
      ...(about?.ids?.length ? { selected: about.ids, selectedNames: about.names } : {}),
      ...(about?.cell ? { selectedCells: about.cell } : {}),
      ...(about?.quote ? { selectedWords: about.quote } : {}),
      // What each @name in the message stands for.
      ...(spots?.length
        ? {
            templates: spots.filter(s => s.template).map(s => ({ written: '#' + s.name, template: s.file })),
            named: spots.filter(s => !s.template).flatMap((s) => {
              const v = nameOf.get(s.file, r.owner)
              return v ? [{ written: '@' + s.name, fileId: s.file, file: String(v.name), kind: String(v.kind ?? 'design'), ...(s.part && { part: s.part }), ...(s.ids?.length && { ids: s.ids }), ...(s.cell && { cells: s.cell }), ...(s.quote && { words: s.quote }) }] : []
            }),
          }
        : {}),
    }
  })
}
type Link = Parameters<typeof brief>[1]
function take(grant: Grant, app: string | undefined, link: Link, wanted?: string) {
  const owner = String(grant.owner),
    me = String(grant.id)
  const list = wanted
    ? [task(owner, wanted)]
    : (db.prepare("SELECT * FROM tasks WHERE owner=? AND state='waiting' AND run IS NULL ORDER BY (grantId IS ?) DESC, changed").all(owner, me) as Row[])
  for (const r of list) {
    if (!mayTake(grant, r)) {
      if (wanted) throw new Issue('This key does not open the file of that task.', 403)
      continue
    }
    if (wanted && r.state === 'working' && r.grantId !== me) throw new Issue('Another agent works on this task.', 409)
    // It was meant for someone who is there.
    if (!wanted && r.grantId && r.grantId !== me && here.has(String(r.grantId)) && here.get(String(r.grantId))!.until > Date.now()) continue
    const known = r.grantId === me && Number(r.heard) > 0
    if (!known) r.heard = 0
    // Busy from here on.
    here.delete(me)
    set(r, 'working', { color: wear(r, me), grantId: me, agent: String(grant.name), app: app ?? null, heard: Number(r.heard), undone: null })
    tell(owner)
    const at = view(r)
    return {
      taskId: String(r.id),
      project: at.folder ? { name: at.folder, organization: at.org || undefined } : 'Drafts, outside of a project',
      messages: brief(r, link),
      ...(known ? { note: 'This goes on with what you did before in this task.' } : {}),
      next: 'Do it with the other tools, in the open file unless the user means another. Send reply_task with state "working" for a short word in between only when it takes long, "asking" when you cannot go on without an answer, and "done" with one or two sentences about what you made.',
    }
  }
}
const quiet = 20 * 60_000
export async function waitForTask(grant: Grant, signal: AbortSignal, link: Link, wanted?: string) {
  const owner = String(grant.owner),
    me = String(grant.id),
    app = grant.app ? String(grant.app) : undefined
  for (const k of halted) if (k.startsWith(me)) halted.delete(k)
  const now = Date.now()
  const was = here.get(me)
  const first = was && was.until > now ? was.first : now
  const found = take(grant, app, link, wanted)
  if (found) return found
  if (now - first > quiet) {
    here.delete(me)
    tell(owner)
    return { task: null, next: 'Nothing for 20 minutes. Stop waiting to save tokens, and tell the user to say when you should listen again.' }
  }
  here.set(me, { owner, name: String(grant.name), app, until: now + 50_000 + grace, first })
  tell(owner)
  const list = waiters.get(owner) ?? new Set()
  waiters.set(owner, list)
  const got = await new Promise<ReturnType<typeof take>>((done) => {
    const end = (v?: ReturnType<typeof take>) => {
      clearTimeout(timer)
      list.delete(look)
      open.delete(end as () => void)
      signal.removeEventListener('abort', gone)
      done(v)
    }
    // One waits for the other, or two agents would take the same task.
    const look = () => {
      const v = take(grant, app, link)
      if (v) end(v)
    }
    const gone = () => {
      here.delete(me)
      tell(owner)
      end()
    }
    const timer = setTimeout(end, 48_000)
    list.add(look)
    open.add(end as () => void)
    signal.addEventListener('abort', gone)
  })
  if (got) return got
  return { task: null, next: 'No task yet. Call wait_for_task again.' }
}
export function replyTask(grant: Grant, id: string, message: string, state: 'working' | 'asking' | 'done', link: Link, options?: string[]) {
  const owner = String(grant.owner),
    r = task(owner, id)
  if (halted.has(String(grant.id) + id) || r.state === 'stopped') {
    halted.delete(String(grant.id) + id)
    return { state: 'stopped', next: 'The user stopped this task. Leave it as it is.' }
  }
  if (r.grantId !== String(grant.id)) throw new Issue('Another agent works on this task.', 409)
  addResponse(r, message, state === 'asking' ? options ?? [] : undefined)
  const news = brief(r, link)
  // Something the user wrote in the meantime comes before the end.
  set(r, news.length ? 'working' : state)
  // It comes back for the next one in a moment.
  if (r.state !== 'working') here.set(String(grant.id), { owner, name: String(grant.name), app: grant.app ? String(grant.app) : undefined, until: Date.now() + grace, first: Date.now() })
  tell(owner)
  return news.length
    ? { state: 'working', messages: news, next: 'The user wrote this in the meantime. Do it, then reply again.' }
    : { state, next: state === 'working' ? 'Go on.' : 'Call wait_for_task for the answer or the next task.' }
}

// ---- An agent this app started ----
export type Running = { id: string; owner: string; run: RunChoice & { session?: string } }
const running = (r: Row): Running => ({ id: String(r.id), owner: String(r.owner), run: JSON.parse(String(r.run)) })
export const nextRuns = () => (db.prepare("SELECT * FROM tasks WHERE state='waiting' AND run IS NOT NULL ORDER BY changed").all() as Row[]).map(running)
// Nobody works on these any more: the app was closed.
export const leftRuns = () => (db.prepare("SELECT * FROM tasks WHERE state='working' AND run IS NOT NULL").all() as Row[]).map(running)
const mine = (id: string) => get.get(id) as Row | undefined
// Gives what the person wrote since the last time.
export function beginRun(id: string, agent: { id: string; name: string; app: string }, link: Link) {
  const r = mine(id)!
  // A new session has not heard anything yet.
  if (!JSON.parse(String(r.run)).session) r.heard = 0
  set(r, 'working', { color: wear(r, agent.id), grantId: agent.id, agent: agent.name, app: agent.app, undone: null })
  const messages = brief(r, link)
  tell(String(r.owner))
  const { org, folder } = roomOfTask(id)
  return { messages, file: messages.at(-1)?.openFile?.fileId, project: folder, organization: org }
}
// Whether an agent has a task, now or earlier.
export const has = (grant: Grant) => (id: string) => (grant.task ? id === grant.task : mine(id)?.grantId === String(grant.id))
export const homeOfTask = (id: string) => {
  const { org, folder } = roomOfTask(id)
  return { org, folder }
}
// The project an agent of this app is in for a task, and the file it works on. It never leaves it.
const firstIn = db.prepare("SELECT id FROM projects WHERE owner=? AND coalesce(json_extract(data,'$.org'),'')=? AND coalesce(json_extract(data,'$.folder'),'')=? AND json_extract(data,'$.archived')=0 LIMIT 1")
export function roomOfTask(id: string) {
  const r = mine(id)!
  // The latest prompt establishes the default for every call. The activity
  // cursor can visit other files without changing what an omitted fileId means.
  const file = promptFile(lastPrompt.get(r.id))
  const target = file ? nameOf.get(file, r.owner) : undefined
  const place = target ?? nameOf.get(r.file, r.owner) ?? r
  const org = String(place.org ?? ''), folder = String(place.folder ?? '')
  return { org, folder, file: target ? file : firstIn.get(r.owner, org, folder)?.id as string | undefined, activeFile: target ? file : undefined }
}
export const heardIn = (id: string, link: Link) => {
  const r = mine(id)
  const news = r?.state === 'working' ? brief(r, link) : []
  if (news.length) tell(String(r!.owner))
  return news
}
export function keepSession(id: string, session: string) {
  const r = mine(id)
  if (r?.run) db.prepare('UPDATE tasks SET run=? WHERE id=?').run(JSON.stringify({ ...JSON.parse(String(r.run)), session }), id)
}
export function sayIn(id: string, text: string, options?: string[]) {
  const r = mine(id)
  if (!r) return
  const n = addResponse(r, text, options)
  if (options) set(r, 'asking')
  else db.prepare('UPDATE tasks SET changed=? WHERE id=?').run(Date.now(), id)
  tell(String(r.owner))
  return n
}
export function endRun(id: string, trouble?: Trouble) {
  const r = mine(id)
  if (!r) return
  if (trouble) add.run(id, Date.now(), 'trouble', trouble.say, JSON.stringify({ why: trouble.why, until: trouble.until }))
  const more = !trouble && db.prepare("SELECT 1 FROM said WHERE task=? AND who='user' AND n>?").get(id, r.heard)
  if (r.state === 'working' || (more && r.state === 'asking')) set(r, more ? 'waiting' : trouble ? 'stopped' : 'done')
  tell(String(r.owner))
}
// The same again after something went wrong.
export function again(owner: string, id: string, run?: RunChoice) {
  const r = task(owner, id)
  if (!r.run || r.state === 'working' || r.state === 'waiting') return viewTask(owner, id)
  const last = lastPrompt.get(id)
  const said = db.prepare("SELECT 1 FROM said WHERE task=? AND who IN('agent','step') AND n>?").get(id, last?.n ?? 0)
  // It had begun already, so it goes on. Else it hears the same words once more.
  if (said && (!run || run.app === JSON.parse(String(r.run)).app)) return answer(owner, id, 'Go on where you stopped.', undefined, roomOfTask(id).activeFile, run)
  const now = JSON.parse(String(r.run))
  set(r, 'waiting', { undone: null, heard: Number(last?.n ?? 1) - 1, run: JSON.stringify(run && run.app !== now.app ? run : { ...now, ...run }) })
  runner.look()
  tell(owner)
  return viewTask(owner, id)
}

// ---- What a page shows ----
export function desk(request: Request, owner: string) {
  const listeners = desks.get(owner) ?? new Set()
  desks.set(owner, listeners)
  let stop = () => {}
  const body = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder()
      let late: ReturnType<typeof setTimeout> | undefined,
        before = ''
      const now = () => {
        late = undefined
        const text = JSON.stringify(deskOf(owner))
        // An empty line keeps the connection open.
        controller.enqueue(encoder.encode(text === before ? ':\n\n' : 'data: ' + text + '\n\n'))
        before = text
      }
      // An agent takes many steps in a second.
      const send = () => (late ??= setTimeout(now, 120))
      const timer = setInterval(send, 15_000)
      let closed = false
      stop = () => {
        if (closed) return
        closed = true
        clearInterval(timer)
        clearTimeout(late)
        listeners.delete(send)
        open.delete(stop)
        if (!listeners.size) desks.delete(owner)
        request.signal.removeEventListener('abort', stop)
        try {
          controller.close()
        } catch {
          /* disconnected */
        }
      }
      listeners.add(send)
      open.add(stop)
      request.signal.addEventListener('abort', stop)
      now()
    },
    cancel: () => stop(),
  })
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'Content-Encoding': 'identity', 'X-Accel-Buffering': 'no' } })
}
