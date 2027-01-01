// The simulation of one circuit, in a thread of its own so nothing in the app waits for it. worker.ts starts it in the
// engine, page.ts in a browser.
import type { Item } from '../../../work/model'
import { avr } from './avr'
import { Beat, type Sample } from './beat'
import { esp } from './esp'
import { pico } from './pico'
import { Host, type Said } from './host'
import { models } from './parts/index'
import { outside, soon } from './outside'
import { ms, type Program, type Shown } from './types'
import { attempt, type Step, type Tried } from './tried'
import { volt } from './volt'
import type { Link } from './world'

export type Ask =
  | { do: 'start'; items: Item[]; programs: [string, Program][]; try?: { seconds: number; steps: Step[]; limit: number } }
  | { do: 'feel'; part: string; name: string; value: string | number }
  | { do: 'press'; part: string; name: string; down: boolean }
  | { do: 'send'; board: string; text: string }
  | { do: 'turn'; board: string; slot: number; value: number }
  | { do: 'world'; links: Link[] }
  | { do: 'pause'; on: boolean }
  | { do: 'reset'; board?: string }
  | { do: 'end' }
// One picture of the running circuit. `rate` is how fast it runs against a real one.
export type Frame = { at: number; rate: number; idle?: true; shown: [string, Shown][]; serial: [board: string, text: string][]; said: Said[]; loops?: Sample[] }
export type Tell = Frame | { ready: true } | { failed: string } | { tried: Tried }

export type Port = { post(t: Tell): void; close(): void }
let port: Port
let host: Host | undefined,
  beat: Beat | undefined,
  paused = false,
  over = false,
  said: Said[] = []
const serial = new Map<string, number[]>()
const text = new Map<string, TextDecoder>()
const tell = (t: Tell) => port.post(t)

async function go() {
  // How far the board is ahead of the clock on the wall, from this pair of times.
  let wall = performance.now(),
    from = 0,
    sent = 0,
    mark = { wall, at: 0 },
    rate = 1
  while (!over) {
    if (paused) {
      send(0, true)
      await new Promise((r) => setTimeout(r, 60))
      wall = performance.now()
      from = host!.now
      mark = { wall, at: from }
      continue
    }
    const now = performance.now(),
      due = from + (now - wall) * ms
    if (host!.now < due) {
      await host!.run(Math.min(host!.now + 4 * ms, Math.ceil(due / ms) * ms))
      beat!.step()
      // Too slow for the clock: it goes on from here instead of running after it.
      if (due - host!.now > 120 * ms) {
        wall = performance.now()
        from = host!.now
      }
    } else await new Promise((r) => setTimeout(r, 2))
    const t = performance.now()
    if (t - mark.wall > 1000) {
      rate = (host!.now - mark.at) / ms / (t - mark.wall)
      mark = { wall: t, at: host!.now }
    }
    if (t - sent > 33) {
      sent = t
      send(rate)
      // Messages from the person get their turn.
      await soon()
    }
  }
  await host?.end()
  port.close()
}
function send(rate: number, quiet = false) {
  const shown = host!.take(),
    loops = beat!.samples.splice(0),
    lines: Frame['serial'] = [...serial].map(([id, bytes]) => {
      if (!text.has(id)) text.set(id, new TextDecoder())
      return [id, text.get(id)!.decode(new Uint8Array(bytes), { stream: true })]
    })
  serial.clear()
  beat!.see(shown)
  if (quiet && !shown.length && !lines.length && !said.length) return
  tell({ at: Math.round(host!.now / ms), rate: Math.round(rate * 100) / 100, shown, serial: lines, said, ...(loops.length && { loops }) })
  said = []
}

// Gives back what takes the messages.
export function thread(to: Port) {
  port = to
  return take
}
async function take(a: Ask) {
  try {
    if (a.do === 'start') {
      host = new Host({
        items: new Map(a.items.map((i) => [i.id, i])),
        models,
        volt,
        chips: { avr, esp, pico, arm: outside.arm },
        programs: new Map(a.programs),
        serial(board, byte) {
          const list = serial.get(board)
          if (list) list.push(byte)
          else serial.set(board, [byte])
        },
        said: (s) => said.push(s),
      })
      beat = new Beat(host, new Map(a.items.map((i) => [i.id, i])))
      await host.start()
      if (a.try) {
        const tried = await attempt(host, beat, serial, said, a.try.seconds, a.try.steps, a.try.limit)
        await host.end()
        tell({ tried })
        return port.close()
      }
      tell({ ready: true })
      await go()
    } else if (a.do === 'feel') beat?.feel(a.part, a.name, a.value)
    else if (a.do === 'press') host?.press(a.part, a.name, a.down)
    else if (a.do === 'send') host?.send(a.board, a.text)
    else if (a.do === 'turn') host?.turn(a.board, a.slot, a.value)
    else if (a.do === 'world') beat?.link(a.links)
    else if (a.do === 'pause') paused = a.on
    else if (a.do === 'reset') host?.reset(a.board)
    else if (a.do === 'end') over = true
  } catch (e) {
    over = true
    tell({ failed: e instanceof Error ? e.message : String(e) })
    await host?.end()
  }
}
