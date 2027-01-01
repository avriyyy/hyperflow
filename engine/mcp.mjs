import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { accessSync, statSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { foldersOf, whoRuns } from './folders.mjs'

class Stop extends Error {}
const stop = (why) => {
  throw new Stop(why)
}
const folders = foldersOf()
const read = (at) => {
  try {
    return JSON.parse(readFileSync(at, 'utf8'))
  } catch {
    return undefined
  }
}
const textOf = (at) => (existsSync(at) ? readFileSync(at, 'utf8') : '')
// Written beside and then swapped, so it is never half there.
function write(at, text) {
  mkdirSync(dirname(at), { recursive: true, mode: 0o700 })
  const next = at + '.' + randomBytes(4).toString('hex')
  writeFileSync(next, text, { mode: 0o600 })
  renameSync(next, at)
}

// ---- Which Hyperflow ----
function target() {
  const { HYPERFLOW_MCP_URL: mcp, HYPERFLOW_KEY: token } = process.env
  if (mcp && token) return { mcp, token }
  const app = whoRuns(folders.run)
  if (app?.port && app.mcpKey) return { mcp: `http://127.0.0.1:${app.port}/mcp`, token: app.mcpKey }
  stop('Open the Hyperflow app on this computer first.')
}
async function fetched(url, init) {
  try {
    return await fetch(url, init)
  } catch (e) {
    stop('Cannot reach ' + new URL(url).host + (e.cause?.code ? ' (' + e.cause.code + ')' : '') + '.')
  }
}
// ---- Speaking to it ----
// Who asks, so the person sees the right name at work.
const env = process.env
const caller = env.HYPERFLOW_AGENT ?? (env.CLAUDECODE ? 'claude-code' : env.CODEX_THREAD_ID || env.CODEX_CI ? 'codex' : env.GEMINI_CLI ? 'gemini-cli' : env.OPENCODE ? 'opencode' : env.CURSOR_AGENT ? 'cursor' : undefined)
async function post(body, version, who = caller) {
  for (const again of [false, true]) {
    const { mcp, token } = target()
    const r = await fetched(mcp, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(version && { 'mcp-protocol-version': version }), ...(who && { 'x-hyperflow-agent': who.replace(/[^\x20-\x7e]/g, '').slice(0, 60) }) },
      body: JSON.stringify(body),
    })
    if (r.status === 401 && !again) continue
    if (r.status === 202) return
    const text = await r.text()
    try {
      // One answer, also when it comes as a stream.
      return JSON.parse(/^\s*[{[]/.test(text) ? text : text.split('\n').filter((l) => l.startsWith('data:')).at(-1).slice(5))
    } catch {
      stop(r.ok ? 'The server did not answer with MCP.' : 'The server answered ' + r.status + '.')
    }
  }
}
async function mcp() {
  let version,
    who = caller
  const say = (v) => process.stdout.write(JSON.stringify(v) + '\n')
  const under = new Set()
  for await (const text of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!text.trim()) continue
    let asked
    try {
      asked = JSON.parse(text)
    } catch {
      say({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'This is not JSON.' } })
      continue
    }
    if (asked.method === 'initialize') (version = undefined), (who = asked.params?.clientInfo?.name ?? who)
    const job = post(asked, version, who)
      .then((r) => {
        if (r?.result?.protocolVersion) version = r.result.protocolVersion
        if (r && asked.id !== undefined) say(r.jsonrpc ? r : { jsonrpc: '2.0', id: asked.id, error: { code: -32000, message: r.message ?? 'The server gave no answer.' } })
      })
      .catch((e) => asked.id !== undefined && say({ jsonrpc: '2.0', id: asked.id, error: { code: -32000, message: e.message } }))
      .finally(() => under.delete(job))
    under.add(job)
    // What follows depends on the version both sides agree on.
    if (asked.method === 'initialize') await job
  }
  await Promise.all(under)
}

// ---- Agents on this computer ----
const self = join(import.meta.dirname, 'mcp.mjs')
// Where the app put this command, else this file with the Node that runs it.
const mine = process.env.HYPERFLOW_COMMAND ? [process.env.HYPERFLOW_COMMAND] : [process.execPath, self]
const bridge = [...mine, 'mcp']
const windows = process.platform === 'win32'
const run = (app, args) => spawnSync(app, args, { encoding: 'utf8', timeout: 60_000, shell: windows })
// Desktop launchers and isolated harnesses may not ship which/where.
const has = (app) => (process.env.PATH ?? '').split(delimiter).some((dir) =>
  dir && (windows ? ['.exe', '.cmd'] : ['']).some((ext) => {
    const path = join(dir, app + ext)
    try {
      accessSync(path, windows ? constants.F_OK : constants.X_OK)
      return statSync(path).isFile()
    } catch {
      return false
    }
  }))
// Those that add a server themselves.
const byCommand = (name, app, on, remove, add) => ({
  name,
  here: () => has(app),
  on,
  leave() {
    const r = run(app, remove)
    return r.status === 0 ? { done: 'disconnected' } : { trouble: (r.stderr || r.stdout || r.error?.message || 'it did not work').trim().split('\n').at(-1) }
  },
  add() {
    if (!has(app)) return { trouble: app + ' is not installed.' }
    const put = () => run(app, windows ? add.map((v) => (/\s/.test(v) ? '"' + v + '"' : v)) : add)
    let r = put()
    // An entry of before is in the way.
    if (r.status !== 0 && /exist/i.test(r.stderr + r.stdout)) run(app, remove), (r = put())
    return r.status === 0 ? { done: 'connected' } : { trouble: (r.stderr || r.stdout || r.error?.message || 'it did not work').trim().split('\n').at(-1) }
  },
})
// Those with a settings file.
const byFile = (name, app, places, entry, put, holder) => ({
  name,
  here: () => has(app) || existsSync(dirname(places[0])),
  on: () => !!holder(read(places.find(existsSync) ?? places[0]) ?? {})?.hyperflow,
  leave() {
    const at = places.find(existsSync),
      all = read(at)
    copyFileSync(at, at + '.before-hyperflow')
    delete holder(all).hyperflow
    write(at, JSON.stringify(all, null, 2) + '\n')
    return { done: 'disconnected' }
  },
  add() {
    const at = places.find(existsSync) ?? places[0]
    let all = {}
    if (existsSync(at)) {
      const text = readFileSync(at, 'utf8')
      try {
        all = text.trim() ? JSON.parse(text) : {}
      } catch {
        // Writing it again would lose the comments of the person.
        return { trouble: at + ' has comments or is not plain JSON. Add this yourself:\n' + JSON.stringify(entry, null, 2) }
      }
      copyFileSync(at, at + '.before-hyperflow')
    }
    put(all)
    write(at, JSON.stringify(all, null, 2) + '\n')
    return { done: 'connected in ' + at }
  },
})
const local = { command: bridge[0], args: bridge.slice(1) },
  open = { type: 'local', command: bridge, enabled: true },
  home = homedir()
const agents = {
  claude: byCommand('Claude Code', 'claude', () => !!read(join(process.env.CLAUDE_CONFIG_DIR || home, '.claude.json'))?.mcpServers?.hyperflow, ['mcp', 'remove', '--scope', 'user', 'hyperflow'], ['mcp', 'add', '--transport', 'stdio', '--scope', 'user', 'hyperflow', '--', ...bridge]),
  codex: byCommand('Codex', 'codex', () => /^\s*\[mcp_servers\."?hyperflow"?\]/m.test(textOf(join(process.env.CODEX_HOME || join(home, '.codex'), 'config.toml'))), ['mcp', 'remove', 'hyperflow'], ['mcp', 'add', 'hyperflow', '--', ...bridge]),
  gemini: byFile('Gemini', 'gemini', [join(home, '.gemini', 'settings.json')], { mcpServers: { hyperflow: local } }, (v) => ((v.mcpServers ??= {}).hyperflow = local), (v) => v.mcpServers),
  opencode: byFile('OpenCode', 'opencode', [join(home, '.config', 'opencode', 'opencode.json'), join(home, '.config', 'opencode', 'opencode.jsonc')], { mcp: { hyperflow: open } }, (v) => {
    const mcp = (v.mcp ??= {})
    // Its second version keeps them one level deeper.
    if (mcp.servers) mcp.servers.hyperflow = { type: 'local', command: bridge }
    else mcp.hyperflow = open
  }, (v) => v.mcp?.servers ?? v.mcp),
  cursor: byFile('Cursor', has('cursor-agent') ? 'cursor-agent' : 'cursor', [join(home, '.cursor', 'mcp.json')], { mcpServers: { hyperflow: local } }, (v) => ((v.mcpServers ??= {}).hyperflow = local), (v) => v.mcpServers),
}


const legacySkills = {
  claude: join(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'skills'),
  codex: join(home, '.agents', 'skills'),
  gemini: join(home, '.gemini', 'skills'),
  opencode: join(home, '.config', 'opencode', 'skills'),
  cursor: join(home, '.cursor', 'skills'),
}
function removeLegacySkill(id) {
  const at = join(legacySkills[id], 'hyperflow', 'SKILL.md')
  if (!textOf(at).includes('Written by "hyperflow connect"')) return
  rmSync(at, { force: true })
  try { rmdirSync(dirname(at)) } catch { /* There may be other files there. */ }
  if (id === 'codex') {
    const rules = join(process.env.CODEX_HOME || join(home, '.codex'), 'rules', 'hyperflow.rules')
    if (textOf(rules).includes('Written by "hyperflow connect"')) rmSync(rules, { force: true })
  }
}

const [action, id] = process.argv.slice(2)
try {
  if (action === 'mcp') await mcp()
  else if (action === 'agents') {
    console.log(JSON.stringify(Object.entries(agents).map(([id, a]) => ({
      id, name: a.name, here: a.here(), on: a.on(),
    }))))
  } else if ((action === 'connect' || action === 'disconnect') && Object.hasOwn(agents, id)) {
    const agent = agents[id]
    const result = action === 'connect' ? agent.add() : agent.on() ? agent.leave() : {}
    if (result.trouble) stop(result.trouble)
    removeLegacySkill(id)
  } else stop('Use Settings → External access to connect an MCP client.')
} catch (error) {
  if (!(error instanceof Stop)) throw error
  console.error(error.message)
  process.exitCode = 1
}
