import type { Trouble } from '../../work/task'

// One turn of an agent: what it is asked, and what comes back while it works.
export type Turn = Place & { prompt: string; system: string; model?: string; effort?: string; session?: string; url: string; key: string; cwd: string }
export type Ear = {
  session(id: string): void
  // Words as they are written, and the whole when a passage is over.
  add(kind: 'text' | 'thinking', id: string, words: string): void
  over(kind: 'text' | 'thinking', id: string, whole: string): void
  // Called once, whatever happens.
  end(trouble?: Trouble): void
}
export type Model = { id: string; name: string; about?: string; efforts: string[]; effort?: string; old?: boolean }
// The program, and what tells it which account to use.
export type Place = { program: string; args?: string[]; env: Record<string, string> }
export type Found = { models: Model[]; signedIn?: boolean; account?: string }
export type Driver = {
  name: string
  command: string
  // How it calls itself, for its logo.
  app: string
  get: string
  discover?(place: Place): Promise<Found>
  models(place: Place): Promise<Found>
  begin(turn: Turn, ear: Ear): Promise<() => void>
  // The number of the newest version, and how the program gets it.
  newest?(): Promise<string | undefined>
  update?: string[]
  // Opens the page where the person signs in, and ends when they did.
  login?: string[]
  // What they type in a terminal.
  signIn: string
  // Names the folder with the account, so one program can have several.
  home?: string
  // Not everyone has it, so it only shows when it is there.
  guest?: boolean
}
export const signIn = (name: string, command: string): Trouble => ({ why: 'login', say: `${name} is not signed in. Sign in under Manage agents, or run “${command}” in a terminal, and try again.` })
export const tail = (s: string) => s.replace(/\u001b\[[\d;?]*[a-z]/gi, '').replace(/\r/g, '\n').trim().split('\n').slice(-3).join(' ').slice(-400)
async function look(url: string) {
  const answer = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { Accept: 'application/json' } })
  return answer.ok ? ((await answer.json()) as Record<string, string>) : {}
}
export const onNpm = (name: string) => async () => (await look('https://registry.npmjs.org/' + name + '/latest')).version
export const onGitHub = (repo: string) => async () => (await look('https://api.github.com/repos/' + repo + '/releases/latest')).tag_name?.replace(/^\D+/, '')
