import { db } from './store'
import { finished, type AgentSignal, type Deed } from '../studio/model'

// Presence is ephemeral. Reconnects receive a fresh version and recent activity.
const rooms = new Map<string, Set<() => void>>()
const recent = new Map<string, AgentSignal & { seen: number }>()
// After a release another server has the rooms. Pages come back there by themselves.
const open = new Set<() => void>()
process.on('hyperflow:left' as 'exit', () => [...open].forEach((close) => close()))
// Avatar, cursor and outlines share one colour. Neighbours in this list are
// far apart, and white text stays readable on each. Pink is Hyperflow itself.
const palette = [
  '#1769e0',
  '#c25400',
  '#3d8000',
  '#8a3ffc',
  '#8f6200',
  '#0a7ea4',
  '#b0172a',
  '#00796b',
]
// Every task gets a colour by chance. Whoever does it has the same one in the panel, on its tab
// and on its cursor.
const inks = new Map<string, string>()
let latest = ''
export function anyInk() {
  const seen = [...recent.values()].map((a) => a.color)
  const free = palette.filter((c) => c !== latest && !seen.includes(c)),
    from = free.length ? free : palette.filter((c) => c !== latest)
  return (latest = from[Math.floor(Math.random() * from.length)])
}
export function inkOf(id: string) {
  let ink = inks.get(id)
  if (!ink) give(id, (ink = anyInk()))
  return ink
}
export function give(id: string, ink: string) {
  inks.delete(id)
  inks.set(id, ink)
  const now = recent.get(id)
  if (now) now.color = ink
  if (inks.size > 2000) inks.delete(inks.keys().next().value!)
}
// Reading does not make a finished agent busy again. Many look once more or
// fetch the link of the file before they answer.
const reading = new Set([
  'Reading file',
  'Inspecting canvas',
  'Taking screenshot',
  'Exporting',
  'Reading code',
  'Searching canvas',
  'Reading comments',
])
export function signal(
  project: string,
  id: string,
  name: string,
  permissions: number,
  expires: number,
  action: string,
  page?: string,
  targets: AgentSignal['targets'] = [],
  client?: string,
) {
  const now = Date.now()
  for (const [k, v] of recent) if (now - v.seen > 300000) recent.delete(k)
  const previous = recent.get(id)
  // A status probe or MCP handshake alone is not a running task.
  if (!previous && action === 'Connected') return
  const access =
    permissions & 8
      ? 'All files'
      : permissions & 4
        ? 'File editor'
        : permissions & 2
          ? 'Page editor'
          : permissions & 1
            ? 'Drafts'
            : 'Viewer'
  const quiet =
    action === 'Connected' ||
    (!!previous && finished(previous.action) && previous.project === project && reading.has(action))
  if (previous && quiet) {
    previous.seen = now
    if (client) previous.client = client
  } else {
    recent.set(id, {
      project,
      color: inkOf(id),
      client: client ?? previous?.client,
      id,
      name,
      action,
      access,
      expires,
      page: page ?? previous?.page,
      targets,
      at: now,
      seen: now,
    })
  }
  touched(project)
  // An agent with access to every file leaves one when it opens another.
  if (previous && previous.project !== recent.get(id)!.project)
    touched(previous.project)
}
// How it goes with an agent, which its steps do not tell.
export function feels(id: string, mood: NonNullable<AgentSignal['mood']>) {
  const now = Date.now(),
    a = recent.get(id)
  if (!a || a.mood === mood || (mood !== 'oops' && now - a.seen > 120_000)) return
  Object.assign(a, { mood, at: now, seen: now, targets: [] })
  touched(a.project)
}
export const everyone = () => [...recent.values()].filter((a) => a.expires > Date.now())
// Pages that show more than one file want to know as well.
export const onMove: { tell(project: string): void } = { tell: () => {} }
// What agents just changed, for pages that show it happening. Older news is only read.
const deeds = new Map<string, Deed[]>()
const fresh = 8000
export function did(project: string, agent: string, name: string, label: string, rev: number, ids: Iterable<string>) {
  const now = Date.now()
  for (const [k, list] of deeds) if (list.at(-1)!.at < now - fresh) deeds.delete(k)
  const color = inkOf(agent),
    list = (deeds.get(project) ?? []).filter((d) => d.at > now - fresh)
  deeds.set(project, [...list, { agent, name, color, label, rev, at: now, ids: [...ids].slice(0, 400) }].slice(-20))
}
// Something in the file changed and everyone who has it open should ask what.
export function touched(project: string) {
  rooms.get(project)?.forEach((send) => send())
  onMove.tell(project)
}
export function leave(project: string, id: string) {
  const at = recent.get(id)?.project ?? project
  recent.delete(id)
  for (const key of new Set([project, at]))
    touched(key)
}
export function live(request: Request, project: string, owner: string) {
  const listeners = rooms.get(project) || new Set()
  rooms.set(project, listeners)
  const encoder = new TextEncoder()
  let stop = () => {}
  const body = new ReadableStream({
    start(controller) {
      const send = () => {
        const row = db
          .prepare('SELECT version FROM open_projects WHERE id=? AND owner=?')
          .get(project, owner)
        if (!row) return stop()
        const agents = [...recent.values()].filter(
          (v) =>
            v.project === project &&
            v.expires > Date.now() &&
            Date.now() - v.seen < 300000,
        )
        const now = Date.now()
        controller.enqueue(
          encoder.encode(
            'data: ' +
              JSON.stringify({
                version: row.version,
                agents: agents.map((a) =>
                  now - a.at > 6500 ? { ...a, targets: [] } : a,
                ),
                deeds: deeds.get(project)?.filter((d) => d.at > now - fresh),
              }) +
              '\n\n',
          ),
        )
      }
      const timer = setInterval(send, 12000)
      let closed = false
      stop = () => {
        if (closed) return
        closed = true
        clearInterval(timer)
        listeners.delete(send)
        open.delete(stop)
        if (!listeners.size) rooms.delete(project)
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
      send()
    },
    cancel() {
      stop()
    },
  })
  return new Response(body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      // A server in front that compresses would hold the messages back.
      'Content-Encoding': 'identity',
      'X-Accel-Buffering': 'no',
    },
  })
}
