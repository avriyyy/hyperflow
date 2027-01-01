import type { FileKind } from './model'

// What a key did, file by file, the newest first.
export type Activity = {
  suggest: boolean
  files: { id: string; name: string; kind: FileKind; archived?: boolean; gone?: boolean; last: number; did: { at: number; text: string; times: number; changed: boolean }[] }[]
}
// What taking back means for each file. A design goes back to how it was at one moment.
export type TakenBack = {
  files: { id: string; name: string; kind: FileKind; how: 'steps' | 'earlier' | 'trash' | 'stays'; steps?: number; kept?: number; at?: number; mixed?: boolean }[]
}
