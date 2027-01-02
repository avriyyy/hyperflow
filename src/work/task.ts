import type { AgentSignal } from '../studio/model'
import type { FileKind, WorkKind } from './model'

// What the page and the server both know about work for agents.
export type TaskState = 'waiting' | 'working' | 'asking' | 'done' | 'stopped'
type FileName = { id: string; name: string; kind: FileKind }
// An agent this app starts itself: the app it is and, for a second account, a number.
export type RunChoice = {
  app: string
  model?: string
  effort?: string
  // It may only look.
  look?: boolean
}
export type RunnerModel = { id: string; name: string; about?: string; efforts: string[]; effort?: string; old?: boolean; hidden?: boolean; own?: boolean }
export type Crew = { auto: boolean; agents: Runner[]; scanning?: boolean }
export type Runner = {
  id: string
  kind: string
  // For its logo.
  app: string
  name: string
  // Added by the person, next to the one that is always there.
  own: boolean
  off?: boolean
  // Where the program was found, and what the person set about it.
  program?: string
  path?: string
  args?: string
  home?: string
  hasHome: boolean
  // Names of the settings it starts with. Their values stay on the server.
  env: string[]
  version?: string
  newest?: string
  signedIn?: boolean
  account?: string
  checking?: boolean
  catalog?: 'pending' | 'default' | 'failed'
  models: RunnerModel[]
  get: string
  signIn: string
  updates: boolean
  logsIn: boolean
  busy?: 'update' | 'login'
  failed?: string
}
export type Trouble = { why: 'login' | 'limit' | 'missing' | 'broken'; say: string; until?: number }
export type Listener = { id: string; name: string; app?: string }
export type Task = {
  id: string
  org: string
  folder: string
  file?: FileName
  title: string
  // The colour of whoever does it, everywhere.
  color: string
  state: TaskState
  made: number
  changed: number
  agent?: Listener
  // Milliseconds of work before `since`, when the present stretch began.
  worked: number
  since?: number
  // The last step and the file it was in, while an agent works on it.
  now?: string
  at?: string
  undone: boolean
  run?: RunChoice
  // What was quoted for it, until it is done.
  marks?: Spot[]
}
// What goes along with a message: a file from the computer, or one of the workspace.
export type Along =
  | { id: string; name: string; kind: 'picture' | 'pdf' | 'text' | WorkKind; size: number; w?: number; h?: number; file?: undefined }
  | { file: string; name: string; kind: FileKind }
// A place in a file, called `name` in the message: a part, items, cells or words of it.
export type Spot = { file: string; name: string; template?: true; part?: string; ids?: string[]; cell?: string; quote?: string }
export type ResponseInfo = { name?: string; color: string; app?: string; model?: string; effort?: string; elapsed?: number }
export type Said = {
  n: number
  at: number
  who: 'user' | 'agent' | 'step' | 'trouble'
  text: string
  file?: string
  part?: string
  about?: { part?: string; ids?: string[]; names?: string[]; cell?: string; quote?: string }
  // Places the message names with an @.
  spots?: Spot[]
  with?: Along[]
  // Answers to a question that can be pressed.
  options?: string[]
  response?: ResponseInfo
  // A step that changed a file, as its history knows it.
  rev?: number
  times?: number
  why?: Trouble['why']
  until?: number
}
// What an agent writes at this moment. `at` is where the words belong, so a page that
// missed some asks for all of them.
export type Now = { id: string; kind: 'text' | 'thinking'; at: number; words: string; since: number } | { id: string; over: true; said?: number } | { id: ''; over: true }
export type TaskView = Task & { promptAt?: number; said: Said[]; files: FileName[]; undoable: boolean }
// An agent that is in a file right now.
export type There = Pick<AgentSignal, 'id' | 'name' | 'color' | 'project' | 'action' | 'at' | 'mood'>
// `next` is the colour the next task will have.
export type Desk = { listening: Listener[]; tasks: Task[]; there: There[]; next?: string }
