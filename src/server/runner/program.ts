import { toolchainEnv } from '../host-env'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'

// Finds and starts the agents a person has on their computer.
const windows = platform() === 'win32'

// An app that was started from the menu has a short PATH, and programs of npm, Homebrew or nvm are
// not in it. The shell of the person knows them.
let asked: Promise<string[]> | undefined
const mark = '__hyperflow__'
function shellPath() {
  if (windows) return Promise.resolve([])
  const shell = process.env.SHELL && isAbsolute(process.env.SHELL) ? process.env.SHELL : platform() === 'darwin' ? '/bin/zsh' : '/bin/sh'
  // fish keeps PATH as a list.
  const say = shell.endsWith('fish') ? `printf '${mark}%s${mark}' (string join : $PATH)` : `printf '${mark}%s${mark}' "$PATH"`
  return new Promise<string[]>((done) => {
    const child = execFile(shell, ['-ilc', say], { timeout: 5000, env: { ...toolchainEnv(process.env), DISABLE_AUTO_UPDATE: 'true' } }, (_, out) => done(out?.split(mark)[1]?.split(delimiter) ?? []))
    child.stdin?.end()
  })
}
const usual = () => {
  const home = homedir()
  return windows
    ? [process.env.APPDATA && join(process.env.APPDATA, 'npm'), join(home, '.cargo', 'bin'), join(home, '.bun', 'bin'), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'pnpm'), join(home, '.local', 'bin'), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'codex')]
    : ['.local/bin', 'bin', '.cargo/bin', '.local/share/pnpm', 'Library/pnpm', '.cursor/bin', '.kiro/bin', '.factory/bin', '.claude/local', '.npm-global/bin', '.volta/bin', '.bun/bin', '.opencode/bin'].map((p) => join(home, p)).concat('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin')
}
export async function places() {
  // Only here: for tests.
  const only = process.env.HYPERFLOW_AGENT_PATH
  if (only) return only.split(delimiter)
  const more = await (asked ??= shellPath())
  return [...new Set([...(toolchainEnv(process.env).PATH ?? '').split(delimiter), ...more, ...usual()])].filter((p): p is string => !!p && isAbsolute(p))
}
const runs = (at: string) => {
  try {
    accessSync(at, windows ? constants.F_OK : constants.X_OK)
    return statSync(at).isFile()
  } catch {
    return false
  }
}
export async function find(name: string) {
  if (isAbsolute(name)) return runs(name) ? name : undefined
  const inPath = (paths: string[]) => {
    for (const place of paths.filter(isAbsolute))
      for (const end of windows ? ['.exe', '.cmd'] : ['']) {
        const at = join(place, name + end)
        if (runs(at)) return at
      }
  }
  const direct = (process.env.HYPERFLOW_AGENT_PATH || toolchainEnv(process.env).PATH || '').split(delimiter)
  return inPath(direct) ?? inPath(await places())
}
// Looks again where programs are, after something was installed.
export const forgetPlaces = () => void (asked = undefined)
// What this server knows and an agent has no use for, and what would tell an agent that it
// runs inside another one.
const ours = /^(UNIFLOW_|HYPERFLOW_|RESEND_|GOOGLE_CLIENT|GITHUB_CLIENT|TURSO_|R2_|CLAUDECODE$|CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION|CHILD)|CODEX_(THREAD|SANDBOX|INTERNAL)|NODE_OPTIONS$|PORT$)/
export async function surroundings(more: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(toolchainEnv(process.env))) if (!ours.test(k)) env[k] = v
  return { ...env, PATH: (await places()).join(delimiter), ...more }
}
export async function start(program: string, args: string[], cwd: string, more: Record<string, string>) {
  const env = await surroundings(more)
  // Windows runs .cmd files only through its shell. None of our arguments has a quote or a percent sign.
  const batch = program.endsWith('.cmd')
  const child = batch
    ? spawn('"' + program + '"', args.map((a) => '"' + a + '"'), { cwd, env, shell: true, windowsHide: true })
    : // A group of its own, so what it started goes with it.
      spawn(program, args, { cwd, env, detached: !windows, windowsHide: true })
  children.add(child)
  child.once('exit', () => children.delete(child))
  return child
}
const children = new Set<ChildProcess>()
export function end(child: ChildProcess, how: NodeJS.Signals = 'SIGTERM') {
  if (child.exitCode !== null || child.signalCode || !child.pid) return
  if (windows) return void execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {})
  try {
    process.kill(-child.pid, how)
  } catch {
    child.kill(how)
  }
  if (how === 'SIGTERM') setTimeout(() => end(child, 'SIGKILL'), 3000).unref()
}
process.on('exit', () => children.forEach((c) => end(c, 'SIGKILL')))
export async function ask({ program, env: more }: { program: string; env?: Record<string, string> }, args: string[], wait = 8000) {
  const env = await surroundings(more)
  return new Promise<string>((done) =>
    execFile(program.endsWith('.cmd') ? '"' + program + '"' : program, args, { timeout: wait, shell: program.endsWith('.cmd'), windowsHide: true, env }, (_, out) => done(String(out ?? ''))),
  )
}
// One JSON value per line, however the bytes arrive.
export function lines(stream: NodeJS.ReadableStream, hear: (v: Record<string, any>) => void) {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', (part: string) => {
    const list = (rest + part).split('\n')
    rest = list.pop()!
    for (const line of list) {
      let v
      try {
        v = JSON.parse(line)
      } catch {
        continue
      }
      if (v && typeof v === 'object') hear(v)
    }
  })
}
