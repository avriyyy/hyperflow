import { useSyncExternalStore } from 'react'
import type { WorkFile } from '../../work/file'
import type { BoardNow, Heard, Now } from '../../server/circuit-run'
import type { Loop, Slots } from './control'
import type { Shown } from './sim/types'

export type { BoardNow, Now }
const kept = 60_000
// A loop of a program that runs or could run. `live` when its numbers can be turned while it does.
export type LoopNow = Loop & { board: string; file: string; slots: Slots; live?: boolean }
// The running circuit as the page sees it. The simulation itself is in the engine.
export class Play {
  file: WorkFile
  now: Now = { state: 'off', boards: {} }
  serial = new Map<string, string>()
  shown = new Map<string, Shown>()
  said: { part: string; text: string }[] = []
  // Milliseconds on the board, and how fast it runs against a real one.
  at = 0
  rate = 1
  // The wiring or a program is not what runs any more.
  stale = false
  // The numbers of the loops, twenty times a second on the board, and those a person turned.
  loops = new Map<string, { t: number; v: number[] }[]>()
  turned = new Map<string, number>()
  // What a person set while it ran, so the sliders know.
  feels = new Map<string, string | number>()
  onFrame?: (shown: [string, Shown][]) => void
  private line?: { close(): void }
  private ears = new Set<() => void>()
  private words = new Set<() => void>()
  private stop: () => void
  private beat = 0
  private was = ''
  constructor(file: WorkFile) {
    this.file = file
    this.stop = file.on('*', () => {
      if (this.on && !this.stale && this.sum() !== this.was) this.tell(() => (this.stale = true))
    })
    this.listen()
    document.addEventListener('visibilitychange', this.listen)
  }
  get on() {
    return this.now.state === 'running' || this.now.state === 'paused'
  }
  get busy() {
    return this.now.state === 'building'
  }
  // What the simulation was made of. Where a part lies does not matter to it.
  private sum() {
    return JSON.stringify([...this.file.items.values()].flatMap((i) => (i.type === 'part' ? [[i.id, i.part, i.on, i.hole, i.turn, i.flip, i.set]] : i.type === 'wire' ? [[i.id, i.a, i.b]] : i.type === 'code' ? [[i.id, i.for, i.name, i.text]] : [])))
  }
  private listen = () => {
    // A minimized window keeps the circuit and its inputs, but does not need
    // emulation time. A second visible window can keep the same board running.
    this.line?.close()
    const line = new EventSource(`/api/work/${this.file.id}/run${document.hidden ? '?hidden=1' : ''}`)
    line.onmessage = (e) => {
      if (this.line === line) this.heard(JSON.parse(e.data))
    }
    this.line = line
  }
  private heard(h: Heard) {
      if ('frame' in h) {
        const { frame } = h
        this.at = frame.at
        this.rate = frame.rate
        for (const [id, s] of frame.shown) this.shown.set(id, s)
        if (frame.shown.length) this.onFrame?.(frame.shown)
        for (const [id, text] of frame.serial) this.serial.set(id, ((this.serial.get(id) ?? '') + text).slice(-kept))
        for (const { board, t, v } of frame.loops ?? []) {
          const list = this.loops.get(board) ?? []
          this.loops.set(board, list)
          // The board began again.
          if (list.length && t < list.at(-1)!.t) list.length = 0
          list.push({ t, v })
          if (list.length > 4000) list.splice(0, 1000)
        }
        if (frame.serial.length || frame.loops) this.words.forEach((f) => f())
        if (frame.said.length) this.said = [...this.said, ...frame.said].slice(-50)
        // The clock in the bar needs no more than this.
        if (frame.said.length || performance.now() - this.beat > 250) this.tell(() => (this.beat = performance.now()))
      } else if ('serial' in h) {
        this.serial = new Map(Object.entries(h.serial))
        this.shown = new Map(h.shown)
        this.onFrame?.(h.shown)
        this.words.forEach((f) => f())
        this.tell()
      } else {
        const began = h.now.state === 'building' && !this.busy
        this.tell(() => {
          this.now = h.now
          if (began) this.fresh()
          if (h.now.state === 'off' || h.now.state === 'failed') this.shown.clear()
        })
      }
  }
  private fresh() {
    this.serial.clear()
    this.shown.clear()
    this.feels.clear()
    this.loops.clear()
    this.turned.clear()
    this.said = []
    this.at = 0
    this.stale = false
    this.was = this.sum()
    this.words.forEach((f) => f())
  }
  private version = 0
  tell(change?: () => void) {
    change?.()
    this.version++
    this.ears.forEach((f) => f())
  }
  hear = (f: () => void) => (this.ears.add(f), () => void this.ears.delete(f))
  read = (f: () => void) => (this.words.add(f), () => void this.words.delete(f))
  look = () => this.version
  async ask(data: { do: string; [key: string]: unknown }) {
    const res = await fetch(`/api/work/${this.file.id}/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
    if (!res.ok) throw Error((await res.json().catch(() => ({}))).error ?? 'That did not work. Try again.')
  }
  async start() {
    window.dispatchEvent(new Event('circuit:save'))
    await this.file.flush()
    await this.ask({ do: 'start' })
  }
  feel(part: string, name: string, value: string | number) {
    this.tell(() => this.feels.set(part + '.' + name, value))
    void this.ask({ do: 'feel', part, name, value })
  }
  turn(board: string, slot: number, value: number) {
    this.tell(() => this.turned.set(board + '.' + slot, value))
    void this.ask({ do: 'turn', board, slot, value })
  }
  press(part: string, name: string, down: boolean) {
    void this.ask({ do: 'press', part, name, down })
  }
  destroy() {
    document.removeEventListener('visibilitychange', this.listen)
    this.stop()
    this.line?.close()
  }
}
export const usePlay = (play: Play) => useSyncExternalStore(play.hear, play.look, play.look)
