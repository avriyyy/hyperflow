// The engine of the desktop app: the server of Hyperflow, for one person and only on this computer.
//
// It says one line of JSON on standard output, and nothing else goes there:
//   {"open": "http://…"}     ready, and where the window has to go
//   {"runs": true}           another one has this folder already
//   {"trouble": "…"}         a sentence for the person
// It ends when standard input closes. That is how it follows the window on every system, also when
// the window crashed.
import { randomBytes } from 'node:crypto'
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { format } from 'node:util'
import { announce, foldersOf, migrateLinux, troubleWith, whoRuns } from './folders.mjs'

process.umask(0o077)
const tell = (v) => process.stdout.write(JSON.stringify(v) + '\n')
const folders = foldersOf()
async function start() {
  if (whoRuns(folders.run)) return tell({ runs: true })
  migrateLinux(folders)
  const trouble = troubleWith(folders.data)
  if (trouble) return tell({ trouble })
  keepLogs()

  await beforeNew()
  const port = await freePort()
  const key = randomBytes(32).toString('hex'),
    programs = randomBytes(32).toString('hex')
  const origin = 'http://127.0.0.1:' + port
  Object.assign(process.env, {
    NODE_ENV: 'production',
    HYPERFLOW_LOCAL: '1',
    HYPERFLOW_DOOR_KEY: key,
    HYPERFLOW_AGENT_KEY: programs,
    HYPERFLOW_PERSON: fullName(),
    HYPERFLOW_MCP_BRIDGE: join(import.meta.dirname, 'mcp.mjs'),
    UNIFLOW_DATA: folders.data,
    UNIFLOW_ORIGIN: origin,
    HOST: '127.0.0.1',
    PORT: String(port),
  })
  // Settings of a server have no say here.
  for (const name of ['UNIFLOW_MCP_URL', 'UNIFLOW_OLD_HOSTS', 'UNIFLOW_DRAIN', 'UNIFLOW_ADMIN_ID', 'UNIFLOW_LOGIN_STANDIN']) delete process.env[name]
  let theme,
    open
  process.on('hyperflow:theme', (v) => {
    theme = v
    if (open) tell({ theme })
  })
  await import('../server.mjs')
  // Makes the person and lets programs in before anybody asks.
  const door = origin + '/api/window?key=' + key
  const first = await fetch(door, { redirect: 'manual' })
  if (first.status !== 302) throw Error('The engine did not let its own window in: ' + first.status)
  // Old terminal integrations looked for "key". Only the MCP bridge uses this record now.
  const forget = announce(folders.run, { port, mcpKey: programs })
  process.on('exit', forget)
  open = door
  // The shell can restore this HttpOnly cookie without reloading a form in progress.
  tell({ open, theme, windowCookie: first.headers.get('set-cookie') })
  setInterval(copies, 3600_000).unref()
  setTimeout(copies, 60_000).unref()
}

const leave = () => (process.listenerCount('SIGTERM') ? process.emit('SIGTERM', 'SIGTERM') : process.exit(0))
process.stdin.on('end', leave).on('close', leave).on('error', leave).resume()

// A newer version may change how things are kept. The projects are put aside first, as they were.
async function beforeNew() {
  const now = JSON.parse(readFileSync(new URL('./version.json', import.meta.url), 'utf8')).version
  const note = join(folders.data, 'version'),
    file = join(folders.data, 'studio.sqlite')
  const last = existsSync(note) ? readFileSync(note, 'utf8').trim() : ''
  if (last === now) return
  if (last && later(last, now)) return Promise.reject(Object.assign(Error('older'), { say: `These projects were last open in Hyperflow ${last}. This is ${now}. Install the newer one again.` }))
  if (last && existsSync(file)) {
    const place = join(folders.data, 'backups')
    mkdirSync(place, { recursive: true })
    const { backup, DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      await backup(db, join(place, 'unfinished'))
    } finally {
      db.close()
    }
    renameSync(join(place, 'unfinished'), join(place, `before-${now}.sqlite`))
    const old = readdirSync(place).filter((f) => f.startsWith('before-')).map((f) => [statSync(join(place, f)).mtimeMs, f]).sort((a, b) => b[0] - a[0])
    for (const [, f] of old.slice(3)) rmSync(join(place, f))
  }
  writeFileSync(note, now)
}
const later = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  const i = x.findIndex((n, i) => n !== y[i])
  return i >= 0 && x[i] > y[i]
}

// The same port every time, because a web view keeps what it remembers per address.
async function freePort() {
  const note = join(folders.data, 'port')
  let last = 0
  try {
    last = Number(readFileSync(note, 'utf8'))
  } catch {
    /* The first start. */
  }
  const listen = (port) =>
    new Promise((done) => {
      const s = createServer()
        .on('error', () => done(0))
        .listen(port, '127.0.0.1', () => {
          const got = s.address().port
          s.close(() => done(got))
        })
    })
  const port = (last > 1023 && last < 65536 && (await listen(last))) || (await listen(0))
  if (!port) throw Error('No port is free.')
  if (port !== last) writeFileSync(note, String(port))
  return port
}

function fullName() {
  const { username } = userInfo()
  let name = ''
  try {
    if (process.platform === 'linux') name = readFileSync('/etc/passwd', 'utf8').split('\n').find((l) => l.startsWith(username + ':'))?.split(':')[4].split(',')[0] ?? ''
    if (process.platform === 'darwin') name = execFileSync('id', ['-F'], { encoding: 'utf8', timeout: 2000 }).trim()
  } catch {
    /* The name of the account does. */
  }
  return name.trim() || username.replace(/^./, (c) => c.toUpperCase())
}

// What the server says goes to a file, a few days of it.
function keepLogs() {
  mkdirSync(folders.logs, { recursive: true })
  const old = readdirSync(folders.logs).filter((f) => /^engine-[\d-]+\.log$/.test(f)).sort()
  for (const f of old.slice(0, -5)) rmSync(join(folders.logs, f), { force: true })
  const out = createWriteStream(join(folders.logs, 'engine-' + new Date().toISOString().slice(0, 10) + '.log'), { flags: 'a' })
  const line = (...a) => void out.write(new Date().toISOString() + ' ' + format(...a) + '\n')
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) console[name] = line
}

// The newest three finished copies also stand where the person looks.
function copies() {
  try {
    const from = join(folders.data, 'backups'),
      to = join(folders.shared, 'Backups'),
      made = (dir) => readdirSync(dir).filter((f) => /^studio-[\d-]+\.sqlite$/.test(f)).sort()
    const last = made(from).at(-1)
    if (!last) return
    mkdirSync(to, { recursive: true })
    if (!made(to).includes(last)) {
      copyFileSync(join(from, last), join(to, 'unfinished'))
      renameSync(join(to, 'unfinished'), join(to, last))
    }
    for (const f of made(to).slice(0, -3)) rmSync(join(to, f), { force: true })
  } catch (e) {
    console.error('Copy of the backup failed:', e.message)
  }
}

start().catch((e) => {
  console.error(e)
  tell({ trouble: e?.say ? e.say : e?.code === 'ERR_SQLITE_ERROR' && /malformed|not a database/.test(e.message) ? 'The database of your projects is damaged. A copy of the last days is in ' + join(folders.data, 'backups') + '.' : 'Hyperflow could not start. What went wrong is in ' + folders.logs + '.' })
  process.exitCode = 1
  setTimeout(() => process.exit(1), 500)
})
