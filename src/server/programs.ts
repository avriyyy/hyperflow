import { execFile } from 'node:child_process'
import { alone } from './here'
import { surroundings } from './runner/program'
import { Issue } from './store'

// The desktop MCP bridge also manages registrations in supported agent clients.
export type Program = { id: string; name: string; here: boolean; on: boolean }
const tool = process.env.HYPERFLOW_MCP_BRIDGE
async function ask(...words: string[]) {
  // A Mac may ask the person for a password meanwhile.
  const wait = 60_000
  if (!alone || !tool) throw new Issue('Agents are only connected by the desktop app.')
  const keep = Object.fromEntries(['HYPERFLOW_COMMAND', 'HYPERFLOW_HOME'].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])))
  const env = await surroundings(keep)
  return new Promise<string>((done, fail) =>
    execFile(process.execPath, [tool, ...words], { env, timeout: wait, windowsHide: true }, (e, out, err) => {
      if (!e) return done(out)
      // It says "Codex: what went wrong".
      const why = (out + err).trim().split('\n').at(-1)?.replace(/^[\w ]+: /, '')
      fail(new Issue(why || 'It did not work. Try again.'))
    }),
  )
}
export const programs = async () => (alone && tool ? (JSON.parse(await ask('agents')) as Program[]) : [])
// Command for clients that start their MCP servers over standard input and output.
export const bridge = () => {
  const own = process.env.HYPERFLOW_COMMAND
  return (own ? [own] : [process.execPath, tool ?? '']).concat('mcp').map((w) => (/[^\w./:\\-]/.test(w) ? JSON.stringify(w) : w)).join(' ')
}
export async function setProgram(id: string, on: boolean) {
  await ask(on ? 'connect' : 'disconnect', id)
  return programs()
}
