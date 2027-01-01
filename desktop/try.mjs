import { askMcp, toolText } from '../tests/mcp.mjs'
// The installed app on this system: starts with files that are there, shows one of each kind, is used by
// an agent through MCP, closes by itself and starts again. Leaves a picture of every window.
//   KEEP=<folder> ENGINE=<engine of the installed app> node tests/local.mjs   makes the files
//   node desktop/try.mjs <program> <the same folder> <folder for pictures>
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const [program, home, out] = process.argv.slice(2).map((v) => resolve(v)),
  sys = process.platform,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms))
assert.ok(existsSync(program), program)
mkdirSync(out, { recursive: true })
// A menu opens it in some folder that has nothing to do with it.
process.chdir(tmpdir())
const env = { ...process.env, HYPERFLOW_HOME: home, HYPERFLOW_AGENT_PATH: home, UNIFLOW_BACKUPS: 'off' }
const engine = process.env.ENGINE
const ask = (method, params) => sys === 'win32'
  ? askMcp(join(engine, 'node.exe'), [join(engine, 'app/engine/mcp.mjs'), 'mcp'], env, method, params)
  : askMcp(program, ['mcp'], env, method, params)
const tool = (name, args) => toolText(ask('tools/call', { name, arguments: args }))
const picture = (name) => {
  const to = join(out, `${sys}-${name}.png`)
  try {
    if (sys === 'win32') {
      const script = join(out, 'picture.ps1')
      writeFileSync(script, 'param($to)\nAdd-Type -AssemblyName System.Windows.Forms,System.Drawing\n$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds\n$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height\n[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size)\n$i.Save($to)\n')
      execFileSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', script, to])
    } else if (sys === 'darwin') execFileSync('screencapture', ['-x', to])
    else execFileSync('import', ['-window', 'root', to])
  } catch (e) {
    console.log('  no picture:', e.message.split('\n')[0])
  }
}
const note = join(home, 'run/engine.json'),
  began = () => existsSync(note)
async function until(what, ask, most = 60_000) {
  for (const end = Date.now() + most; Date.now() < end; await sleep(200)) if (await ask()) return
  throw Error('Waited too long for: ' + what)
}
let app
async function open(page) {
  const t = Date.now()
  app = spawn(program, [], { env: { ...env, ...(page ? { HYPERFLOW_START: page } : {}) }, stdio: 'inherit' })
  app.over = new Promise((done) => app.once('exit', (code, signal) => done(signal ?? code)))
  await until('the engine', began)
  return Date.now() - t
}
// As a person closes it.
async function close() {
  if (sys === 'win32') execFileSync('taskkill', ['/PID', String(app.pid)])
  else if (sys === 'darwin') execFileSync('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${app.pid}) to true`, '-e', 'tell application "System Events" to keystroke "q" using command down'], { stdio: 'inherit' })
  // An AppImage that unpacks itself waits in front of the app, which is its child.
  else execFileSync('bash', ['-c', `xdotool search --pid ${app.pid} --name Hyperflow windowclose 2>/dev/null || kill -TERM ${program.endsWith('.AppImage') ? `$(pgrep -P ${app.pid} || echo ${app.pid})` : app.pid}`])
  const how = await Promise.race([app.over, sleep(15_000).then(() => 'still there')])
  if (how === 'still there') {
    console.log('  did not close when asked, ended by force')
    app.kill('SIGKILL')
    await app.over
  }
  await until('the end of the engine', () => !began(), 20_000)
  return how
}
try {
  console.log('starts in', await open(), 'ms')
  await sleep(9000)
  picture('home')
  const { files } = JSON.parse(tool('list_files', {}))
  const id = (kind) => files.find(file => file.name === 'My ' + kind)?.fileId
  assert.match(tool('read_file', { fileId: id('doc') }), /Roof garden/)
  tool('edit_file', { fileId: id('doc'), label: 'Wrote where it was', edits: [{ id: 'try', data: { type: 'text', runs: [{ text: 'Written on ' + sys }] } }] })
  assert.match(tool('read_file', { fileId: id('doc') }), new RegExp('Written on ' + sys))
  console.log('MCP works, closes with', await close())
  for (const kind of ['doc', 'slides', 'sheet', 'diagram', 'motion', 'design', 'circuit']) {
    assert.ok(id(kind), 'the id of ' + kind)
    await open('/app/file/' + id(kind))
    await sleep(8000)
    picture(kind)
    await close()
    console.log(' ', kind)
  }
  console.log('app PASS')
} catch (e) {
  picture('trouble')
  app?.kill('SIGKILL')
  throw e
}
process.exit()
