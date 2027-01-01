import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as later } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'
import { z } from 'zod'
import { instrument, type Loop, type Slots } from '../kinds/circuit/control'
import { partOf } from '../kinds/circuit/parts/index'
import type { Code } from '../kinds/circuit/schema'
import type { Ask, Frame, Tell } from '../kinds/circuit/sim/thread'
import type { Link } from '../kinds/circuit/sim/world'
import type { Step, Tried } from '../kinds/circuit/sim/tried'
import type { Program, Shown } from '../kinds/circuit/sim/types'
import type { Items } from '../work/model'
import type { Project } from '../studio/model'
import { build, emulatorFolder, getNeed, needs, renodeExecutable, type Need, type Trouble } from './firmware'
import { symbols } from './elf'
import { alone, local } from './here'
import { Issue } from './store'
import { itemsOf } from './work'

// Circuits run on the computer of the person, never on the site: a sketch is a program of its own.
export const canRun = alone || local || process.env.HYPERFLOW_RUN_CIRCUITS === '1'

export type BoardNow = { troubles: Trouble[]; flash?: { used: number; max: number }; ram?: { used: number; max: number }; log?: string; loops?: (Loop & { file: string; slots: Slots; live: boolean })[] }
export type Now = {
  state: 'off' | 'building' | 'running' | 'paused' | 'failed'
  // What is being done, for the bar.
  step?: string
  share?: number
  why?: string
  needs?: Need[]
  boards: Record<string, BoardNow>
}
export type Heard = { now: Now } | { frame: Frame } | { serial: Record<string, string>; shown: [string, Shown][] }
type Run = {
  now: Now
  ears: Set<(h: Heard) => void>
  visible: number
  idle?: ReturnType<typeof setTimeout>
  worker?: Worker
  stop?: AbortController
  // The last of each serial line, for whoever comes later.
  serial: Map<string, string>
  shown: Map<string, Shown>
}
const runs = new Map<string, Run>()
const kept = 60_000
const runOf = (id: string) => {
  let r = runs.get(id)
  if (!r) runs.set(id, (r = { now: { state: 'off', boards: {} }, ears: new Set(), visible: 0, serial: new Map(), shown: new Map() }))
  return r
}
const tell = (r: Run, now: Partial<Now>) => {
  r.now = { ...r.now, step: undefined, share: undefined, why: undefined, needs: undefined, ...now }
  for (const ear of r.ears) ear({ now: r.now })
}
function script() {
  if (process.env.HYPERFLOW_SIM) return process.env.HYPERFLOW_SIM
  for (let at = dirname(fileURLToPath(import.meta.url)); at !== dirname(at); at = dirname(at)) for (const f of ['sim/sim.mjs', 'dist/sim/sim.mjs']) if (existsSync(join(at, f))) return join(at, f)
  throw new Issue('The simulation is missing in this version of Hyperflow.')
}

export function boardsOf(items: Items) {
  const all = [...items.values()]
  return all.flatMap((i) => {
    const part = i.type === 'part' ? partOf.get(String(i.part)) : undefined
    if (!part?.chip) return []
    return [{ id: i.id, name: String(i.name ?? part.name), part, chip: part.chip, files: all.filter((c) => c.type === 'code' && c.for === i.id).map((c) => ({ name: (c as unknown as Code).name, text: (c as unknown as Code).text })) }]
  })
}
export function sketchWifi(files: { text: string }[]): Program['wifi'] {
  const literal = /"(?:\\[^\r\n]|[^"\\\r\n])*"/.source
  const value = '(' + literal + '|[A-Za-z_]\\w*)'
  const clean = files.map(({ text }) => text.replace(/\\\r?\n/g, '').replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,
    (token) => token.startsWith('/') ? token.replace(/[^\r\n]/g, ' ') : token,
  )).join('\n')
  const names = new Map<string, string>()
  const define = new RegExp('^\\s*#\\s*define[ \\t]+(\\w+)[ \\t]+' + value + '[ \\t]*$', 'gm')
  const constant = new RegExp('\\b(?:const\\s+char|char\\s+const)\\s*\\*\\s*(?:const\\s+)?(\\w+)\\s*=\\s*' + value + '\\s*;', 'g')
  for (const pattern of [define, constant]) for (const [, name, text] of clean.matchAll(pattern)) names.set(name, text)
  const resolve = (token: string | undefined) => {
    const seen = new Set<string>()
    while (token && !token.startsWith('"') && !seen.has(token)) {
      seen.add(token)
      token = names.get(token)
    }
    if (!token?.startsWith('"')) return
    const escapes: Record<string, string> = { a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' }
    return token.slice(1, -1).replace(/\\(x[\da-f]+|[0-7]{1,3}|u[\da-f]{4}|U[\da-f]{8}|.)/gi, (_, escaped: string) => {
      const kind = escaped[0]
      const code = kind === 'x' ? parseInt(escaped.slice(1), 16) & 255
        : kind === 'u' || kind === 'U' ? parseInt(escaped.slice(1), 16)
        : /^[0-7]/.test(kind) ? parseInt(escaped, 8) & 255 : undefined
      return code !== undefined && code <= 0x10ffff ? String.fromCodePoint(code) : escapes[escaped] ?? escaped
    })
  }
  const begin = '\\bWiFi\\s*\\.\\s*begin\\s*\\(\\s*' + value + '\\s*(?:,\\s*' + value + '\\s*(?=[,)])|(?=\\)))'
  // Skip strings while looking for calls so serial messages cannot select the network.
  for (const [, ssidArg, passwordArg] of clean.matchAll(new RegExp(begin + '|' + literal + "|'(?:\\\\.|[^'\\\\])*'", 'g'))) {
    const ssid = resolve(ssidArg), password = passwordArg === undefined ? '' : resolve(passwordArg)
    if (ssid !== undefined && password !== undefined) return { ssid, password }
  }
}

// Everything that has a program and can run here, built. Undefined when something is wrong with one of them.
export async function programs(key: string, items: Items, say: (text: string, share?: number) => void, told: (board: string, now: BoardNow) => void, signal: AbortSignal) {
  const out = new Map<string, Program>()
  let ok = true
  for (const b of boardsOf(items)) {
    if (!b.files.length || !b.chip.runs) continue
    const libraries = [...new Set([...items.values()].flatMap((i) => (i.type === 'part' ? (partOf.get(String(i.part))?.library ?? []) : [])))]
    say('Building ' + b.name)
    const make = (files: typeof b.files) => build({ key: key + '-' + b.id, fqbn: b.chip.fqbn, simulate: true, files, libraries, signal, say: (s) => say(s.text, s.share) }),
      seen = instrument(b.files)
    let made = await make(seen.files)
    // A mistake is told about the program as it was written, and one of ours must not stop it.
    if (!made.ok && seen.loops.length && !signal.aborted && made.troubles.some(t => t.level === 'error' && t.file)) {
      seen.loops = []
      made = await make(b.files)
    }
    const loops = made.ok && seen.loops.length ? await placesOf(made.program.folder, seen.loops) : undefined
    told(b.id, { troubles: made.troubles, log: made.log, ...(made.ok && { flash: made.flash, ram: made.ram }), ...(loops && { loops: seen.loops.map((l) => ({ ...l, live: b.chip.runs === 'avr' || b.chip.runs === 'pico' })) }) })
    if (made.ok) {
      const wifi = b.chip.runs === 'esp' ? sketchWifi(b.files) : undefined
      out.set(b.id, { ...made.program, ...(wifi && { wifi }), ...(loops && { loops }) })
    } else ok = false
  }
  return ok ? out : undefined
}
async function placesOf(folder: string, loops: { slots: Slots }[]): Promise<Program['loops']> {
  const elf = (await readdir(folder)).find((f) => f.endsWith('.elf') && !/bootloader/.test(f))
  if (!elf) return
  const at = symbols(await readFile(join(folder, elf)), ['hf_v', 'hf_o', 'hf_b']),
    seen = at.get('hf_v'),
    count = 1 + Math.max(...loops.flatMap(({ slots: { value, limits, gains, output } }) => [value, ...limits, ...Object.values(gains), output ?? 0]))
  return seen === undefined ? undefined : { seen, set: at.get('hf_o') ?? 0, bits: at.get('hf_b') ?? 0, count }
}
async function missing(items: Items) {
  const all = new Map<string, Need>()
  for (const b of boardsOf(items)) if (b.files.length && b.chip.runs) for (const n of await needs(b.chip.fqbn, b.chip.runs, true)) all.set(n.id, n)
  return [...all.values()]
}
export async function worker(items: Items, made: Map<string, Program>, hear: (t: Tell) => void, once?: Extract<Ask, { do: 'start' }>['try']) {
  const [emulator, renode] = await Promise.all([emulatorFolder(), renodeExecutable()])
  const file = script(),
    w = new Worker(file, { env: { ...process.env, ...(emulator && { HYPERFLOW_ESP_EMU: emulator }), ...(renode && { HYPERFLOW_RENODE: renode }) }, execArgv: file.endsWith('.ts') ? ['--import', process.env.HYPERFLOW_SIM_TS!] : [], resourceLimits: { maxOldGenerationSizeMb: 700 } })
  w.on('message', hear)
  w.on('error', (e: Error) => hear({ failed: e.message }))
  w.postMessage({ do: 'start', items: [...items.values()], programs: [...made], ...(once && { try: once }) } satisfies Ask)
  return w
}

async function start(p: Project, r: Run, stop: AbortController) {
  const items = itemsOf(p)
  const off = () => stop.signal.aborted
  r.serial.clear()
  r.shown.clear()
  tell(r, { state: 'building', step: 'Looking at the boards', boards: {} })
  const lacks = await missing(items)
  if (off()) return
  if (lacks.length) return tell(r, { state: 'off', needs: lacks })
  const made = await programs(
    p.id,
    items,
    (step, share) => !off() && tell(r, { state: 'building', step, share }),
    (board, now) => {
      if (!off()) r.now.boards = { ...r.now.boards, [board]: now }
    },
    stop.signal,
  )
  if (off()) return
  if (!made) return tell(r, { state: 'failed', why: 'Firmware build failed.' })
  tell(r, { state: 'building', step: 'Starting' })
  const w = await worker(items, made, (t) => {
    if (off()) return
    if ('tried' in t) return
    if ('ready' in t) tell(r, { state: 'running' })
    else if ('failed' in t) {
      tell(r, { state: 'failed', why: t.failed })
      void halt(r)
    } else {
      for (const [id, s] of t.shown) r.shown.set(id, s)
      for (const [id, text] of t.serial) r.serial.set(id, ((r.serial.get(id) ?? '') + text).slice(-kept))
      for (const ear of r.ears) ear({ frame: t })
    }
  })
  if (off()) return void w.terminate()
  r.worker = w
  syncViewers(r)
}
// One run for an agent, beside the one the person may be watching. A first build can take minutes, longer than an agent
// waits for an answer, so it goes on and the next call finds it.
const building = new Map<string, Promise<unknown>>()
export async function tryCircuit(p: Project, seconds: number, steps: Step[], signal = new AbortController().signal): Promise<Partial<Tried> & Record<string, unknown>> {
  if (!canRun) throw new Issue('Circuits run in the desktop app.')
  const items = itemsOf(p)
  const programmed = boardsOf(items).filter((board) => board.files.length)
  if (!programmed.length) return { ran: false, why: 'No board has a program yet. Add an item of the type code for it.' }
  const unsupported = programmed.filter((board) => !board.chip.runs).map(({ id, name, chip }) => ({ id, name, chip: chip.name }))
  if (!programmed.some((board) => board.chip.runs))
    return { ran: false, why: 'This board supports wiring and firmware editing. There is no simulator for it in Hyperflow.', unsupported }
  const lacks = await missing(items)
  if (lacks.length) return {
    ran: false,
    needs: lacks,
    why: 'Simulation setup is required. Use ask_user to ask the user to open this circuit, press Run, and accept the listed downloads. Retry run_circuit after setup.',
  }
  signal.throwIfAborted()
  const programsOf: Record<string, unknown> = {}
  await Promise.race([building.get(p.id)?.catch(() => {}), later(45_000, undefined, { ref: false })])
  signal.throwIfAborted()
  if (building.has(p.id)) return { ran: false, why: 'Still compiling. Call this again.' }
  const work = programs(p.id, items, () => {}, (board, now) => (programsOf[board] = now.troubles.length ? { troubles: now.troubles.slice(0, 12), loops: now.loops } : { flash: now.flash, ram: now.ram, loops: now.loops }), signal)
  building.set(p.id, work)
  void work.catch(() => {}).finally(() => building.delete(p.id))
  const made = await Promise.race([work, later(45_000, undefined, { ref: false }).then(() => 'late' as const)])
  if (made === 'late') return { ran: false, why: 'The first build for a board takes a few minutes and goes on. Call this again.' }
  if (!made) return { ran: false, why: 'Firmware build failed.', programs: programsOf }
  signal.throwIfAborted()
  return new Promise((done, fail) => {
    let thread: Worker | undefined
    const abort = () => {
      void thread?.terminate()
      fail(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
    void worker(items, made, (t) => {
      if ('tried' in t || 'failed' in t) signal.removeEventListener('abort', abort)
      if ('tried' in t) done({ ran: true, ...(unsupported.length && { unsupported }), ...(t.tried.seconds < seconds && { note: 'It is slower than a real board and the time was up. Ask for fewer seconds.' }), ...t.tried, programs: programsOf })
      else if ('failed' in t) fail(new Issue(t.failed))
    }, { seconds, steps, limit: 40_000 }).then(w => {
      thread = w
      if (signal.aborted) abort()
    }, error => {
      signal.removeEventListener('abort', abort)
      fail(error)
    })
  })
}
// Only affects the interactive worker. Agent test runs have their own lifetime.
// Recheck after a slow build too: the last viewer may have left before it finished.
function syncViewers(r: Run) {
  clearTimeout(r.idle)
  const worker = r.worker
  if (!worker) return
  worker.postMessage({ do: 'pause', on: !r.visible || r.now.state === 'paused' } satisfies Ask)
  if (r.ears.size) return
  r.idle = setTimeout(() => {
    if (r.ears.size || r.worker !== worker) return
    void halt(r)
    tell(r, { state: 'off' })
  }, 20_000)
  r.idle.unref()
}
async function halt(r: Run) {
  clearTimeout(r.idle)
  r.stop?.abort()
  r.stop = undefined
  const w = r.worker
  r.worker = undefined
  if (!w) return
  w.postMessage({ do: 'end' } satisfies Ask)
  await Promise.race([new Promise((done) => w.once('exit', done)), new Promise((done) => setTimeout(done, 1500))])
  await w.terminate()
}

const id = z.string().max(64),
  asks = z.discriminatedUnion('do', [
    z.object({ do: z.literal('start') }),
    z.object({ do: z.literal('stop') }),
    z.object({ do: z.literal('get') }),
    z.object({ do: z.literal('pause'), on: z.boolean() }),
    z.object({ do: z.literal('reset'), board: id.optional() }),
    z.object({ do: z.literal('feel'), part: id, name: z.string().max(30), value: z.union([z.number(), z.string().max(60)]) }),
    z.object({ do: z.literal('turn'), board: id, slot: z.number().int().min(0).max(31), value: z.number() }),
    // The links are items of the file.
    z.object({ do: z.literal('world') }),
    z.object({ do: z.literal('press'), part: id, name: z.string().max(30), down: z.boolean() }),
    z.object({ do: z.literal('send'), board: id, text: z.string().max(4000) }),
  ])
const linksOf = (items: Items) => [...items.values()].filter((i) => i.type === 'world') as unknown as Link[]
export async function runPost(p: Project, input: unknown) {
  if (!canRun) throw new Issue('Circuits run in the desktop app.')
  const a = asks.parse(input),
    r = runOf(p.id)
  if (a.do === 'start' || a.do === 'get') void begin(p, r, a.do === 'get')
  else if (a.do === 'stop') {
    const done = halt(r)
    tell(r, { state: 'off' })
    await done
  } else if (r.worker) {
    if (a.do === 'pause') {
      tell(r, { state: a.on ? 'paused' : 'running' })
      syncViewers(r)
    } else r.worker.postMessage((a.do === 'world' ? { do: 'world', links: linksOf(itemsOf(p)) } : a) satisfies Ask)
  }
  return { ok: true }
}
async function begin(p: Project, r: Run, prepare: boolean) {
  // Reserve this run before waiting for an old worker to exit. Stop or a new
  // Run during that wait must also cancel this pending start.
  const done = halt(r)
  const stop = (r.stop = new AbortController())
  try {
    await done
    stop.signal.throwIfAborted()
    if (prepare) {
      for (const n of await missing(itemsOf(p))) {
        stop.signal.throwIfAborted()
        await getNeed(n.id, (s) => !stop.signal.aborted && tell(r, { state: 'building', step: s.text, share: s.share }), stop.signal)
      }
    }
    if (!stop.signal.aborted) await start(p, r, stop)
  } catch (e) {
    if (!stop.signal.aborted) tell(r, { state: 'failed', why: e instanceof Error ? e.message : String(e) })
  }
}
// Pictures of displays are bytes.
const plain = (_: string, v: unknown) => (v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v)
export function runStream(p: Project, signal: AbortSignal, hidden = false) {
  const r = runOf(p.id),
    encoder = new TextEncoder()
  let stop = () => {}
  const body = new ReadableStream({
    start(controller) {
      const send = (h: Heard) => {
        // A window that does not keep up loses pictures, not words.
        if ('frame' in h && (controller.desiredSize ?? 1) < -40) h = { frame: { ...h.frame, shown: [] } }
        controller.enqueue(encoder.encode('data: ' + JSON.stringify(h, plain) + '\n\n'))
      }
      const beat = setInterval(() => controller.enqueue(encoder.encode(':\n\n')), 15_000)
      stop = () => {
        clearInterval(beat)
        r.ears.delete(send)
        if (!hidden) r.visible--
        syncViewers(r)
        signal.removeEventListener('abort', stop)
        stop = () => {}
        try {
          controller.close()
        } catch {
          /* disconnected */
        }
      }
      signal.addEventListener('abort', stop)
      r.ears.add(send)
      if (!hidden) r.visible++
      if (signal.aborted) return stop()
      syncViewers(r)
      send({ now: r.now })
      if (r.worker) send({ serial: Object.fromEntries(r.serial), shown: [...r.shown] })
    },
    cancel: () => stop(),
  })
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'Content-Encoding': 'identity', 'X-Accel-Buffering': 'no' } })
}
process.on('exit', () => runs.forEach((r) => r.stop?.abort()))
