import type { Program } from './types'

// What the chips need of the world around them. A thread of the engine (node.ts) and one of a page (page.ts) have it in their own way.
type Flow = { send(bytes: Uint8Array): void; end(): void; drop(): void }
export type FlowEars = { open(): void; data(bytes: Uint8Array): void; closed(broken: boolean): void }
export const outside: {
  // The images in a build folder, by name.
  read?(folder: string): Record<string, Uint8Array>
  // The module of esp-emu, ready to make machines.
  emulator?(): Promise<unknown>
  arm?: import('./types').MakeChip
  // A connection to a port of this computer. A page has none.
  connect?(port: number, ears: FlowEars): Flow
} = {}
export type { Flow }

export function filesOf(p: Program) {
  const files = p.files ?? (p.folder ? outside.read?.(p.folder) : undefined)
  if (!files) throw new Error('This program has not been built.')
  return files
}
export const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
// Lets waiting messages in, without the 4 ms a page adds to every timer.
const line = typeof setImmediate === 'undefined' ? new MessageChannel() : undefined
const waits: (() => void)[] = []
if (line) line.port1.onmessage = () => waits.shift()?.()
export const soon = () => new Promise<void>((done) => (line ? (waits.push(done), line.port2.postMessage(0)) : setImmediate(done)))
