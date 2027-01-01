import { moduleOf } from '../kinds/modules'
import type { DrawTools } from './kind'
import { workKinds, type Item, type Items, type WorkKind } from './model'

// Files of other programs. The same code runs in the browser and, for agents, on
// the server: so no document, window or canvas here. Read XML with xml.ts, zip
// with fflate.
export type Picture = { bytes: Uint8Array; type: 'image/png' | 'image/svg+xml' }
export type Writing = {
  // Name of the file, without an ending.
  name: string
  tools: DrawTools
  picture(id: string): Promise<Picture | undefined>
}
export type Reading = {
  name: string
  // Stores a picture and gives the id for an item. Takes png, jpeg, webp, gif, svg.
  keep(bytes: Uint8Array): Promise<string>
}
export type Format = {
  // Without the dot.
  ext: string
  // "PowerPoint", as in "Download as PowerPoint".
  title: string
  mime: string
  // `notes` says in plain words what this format cannot hold: "2 gradients became
  // one colour". Empty when nothing was lost.
  write?(items: Items, w: Writing): Promise<{ data: Uint8Array | string; notes: string[] }>
  read?(bytes: Uint8Array, r: Reading): Promise<{ items: Item[]; notes: string[] }>
}
// The modules say what each kind opens, so no converter has to load for the file pickers.
const opens = (kind: WorkKind) => moduleOf(kind).opens ?? []
export const accepts = (kind?: WorkKind) => (kind ? opens(kind) : workKinds.flatMap(opens)).map((ext) => '.' + ext).join()
export function kindFor(name: string) {
  const ext = name.toLowerCase().match(/\.([^.]+)$/)?.[1]
  return ext ? workKinds.find((kind) => opens(kind).includes(ext)) : undefined
}

export const formats = Object.fromEntries(workKinds.map((kind) => [kind, moduleOf(kind).files!])) as Record<WorkKind, () => Promise<{ formats: Format[] }>>
