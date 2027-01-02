import { simulationWindow } from './simulation-window.mjs'
import { askMcp, toolText } from './mcp.mjs'
// Run against the source build or a packaged engine with ENGINE=desktop/engine.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
const base = resolve(process.env.ENGINE || '.')
const app = process.env.ENGINE ? join(base,'app') : base
const
  // With KEEP the folder stays for desktop/try.mjs, which opens the installed app on it.
  home = process.env.KEEP || mkdtempSync(join(tmpdir(), 'hf-engine-'))
// The app is opened from a menu, so it may run in any folder.
process.chdir(tmpdir())
const bin = join(home, 'bin')
mkdirSync(bin, { recursive:true })
if (process.platform !== 'win32') writeFileSync(join(bin, 'claude'), '#!/bin/sh\necho "2.0.0 (Claude Code)"\n', {mode:0o755})
if (process.platform !== 'win32') writeFileSync(join(bin, 'muse'), '#!/bin/sh\necho "Muse Code 1.5.5 (1.5.5-R11585.1)"\n', {mode:0o755})
if (process.platform !== 'win32') writeFileSync(join(bin, 'opencode'), '#!/bin/sh\nif [ "$1" = models ]; then /bin/sleep 4; echo test/slow-model; else echo "OpenCode 1.0.0"; fi\n', {mode:0o755})
const env = { ...process.env, HOME:home, USERPROFILE:home, CODEX_HOME:join(home,'.codex'), HYPERFLOW_HOME:home, HYPERFLOW_AGENT_PATH:bin, UNIFLOW_BACKUPS:'off' }
const node = process.env.ENGINE ? join(base,process.platform==='win32'?'node.exe':'node') : process.execPath
const all = []
const start = () => {
  const t = performance.now(),
    c = spawn(node, ['--max-old-space-size=512', join(app, 'engine/main.mjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  all.push(c)
  let err = ''
  c.stderr.on('data', (d) => (err += d))
  return new Promise((done, no) => {
    createInterface({ input: c.stdout }).once('line', (l) => done({ c, said: JSON.parse(l), ms: Math.round(performance.now() - t) }))
    c.on('exit', (code) => no(Error('It ended with ' + code + '\n' + err)))
    setTimeout(() => no(Error('It does not answer.\n' + err)), 30_000).unref()
  })
}
const gone = (c) => new Promise((done) => (c.on('exit', done), c.stdin.end()))
const ask = (method, params) => askMcp(node, [join(app, 'engine/mcp.mjs'), 'mcp'], env, method, params)
const call = (name, args = {}) => ask('tools/call', { name, arguments: args })
const tool = (name, args) => toolText(call(name, args))
const listFiles = () => JSON.parse(tool('list_files')).files
try {
  const one = await start(),
    origin = new URL(one.said.open ?? (()=>{throw Error(one.said.trouble)})()).origin
  assert.deepEqual((await start()).said, { runs: true }, 'one engine for a folder')
  const endpoint = JSON.parse(readFileSync(join(home, 'run/engine.json'), 'utf8'))
  assert.ok(endpoint.mcpKey)
  assert.equal(endpoint.key, undefined, 'legacy terminal integrations cannot recover the MCP key')
  assert.notEqual((await fetch(origin + '/api/window?key=' + 'a'.repeat(64), { redirect: 'manual' })).status, 302)
  assert.equal((await fetch(origin + '/api/account')).status, 401)
  const door = await fetch(one.said.open, { redirect: 'manual' })
  const cookie = door.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const api = async (path, body) => {
    const r = await fetch(origin + '/api/' + path, { method: body ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    const text = await r.text()
    assert.equal(r.status, 200, path + ' ' + r.status + ' ' + text.slice(0, 200))
    return JSON.parse(text)
  }
  assert.equal(door.status,302)
  assert.equal(door.headers.get('location'),'/app')
  assert.ok((await api('account')).user.name)
  // A rejected window session must leave the write untouched so the desktop can retry it.
  const projectName = 'Recovered window project'
  const createProject = { name: projectName, org: '' }
  const expired = await fetch(origin + '/api/folder', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(createProject),
  })
  assert.equal(expired.status, 401)
  assert.equal((await expired.json()).code, 'window-session-required')
  assert.ok(!(JSON.stringify((await api('account')).folders).includes(projectName)))
  assert.equal(await api('folder', createProject), true)
  assert.ok(JSON.stringify((await api('account')).folders).includes(projectName))
  assert.equal(door.headers.get('set-cookie'), one.said.windowCookie, 'native recovery receives the same HttpOnly session')
  if (process.platform !== 'win32') {
    const first = await api('runners')
    assert.equal(first.scanning, true)
    assert.ok(first.agents.some(agent => agent.id === 'muse' && agent.version))
    assert.ok(first.agents.some(agent => agent.id === 'opencode' && agent.version && agent.checking))
    const deadline = Date.now() + 15_000
    let updated = first
    while (updated.scanning && Date.now() < deadline) {
      await sleep(250)
      updated = await api('runners')
    }
    assert.ok(!updated.scanning)
    assert.ok(updated.agents.some(agent => agent.id === 'opencode' && agent.models.some(model => model.id === 'test/slow-model')))
  }

  for (const path of ['auth/login/ways','sign-in','plan','cloud']) assert.notEqual((await fetch(origin+'/api/'+path,{headers:{cookie}})).status,200,path)
  assert.equal((await fetch(origin+'/api/account',{headers:{cookie,origin:'https://untrusted.invalid'}})).status,403)
  assert.ok(Array.isArray(ask('tools/list').tools))
  const desk = await fetch(origin + '/api/desk', { headers: { cookie } })
  const reader = desk.body.getReader()
  const first = new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  assert.deepEqual(JSON.parse(first.slice(6)).there, [], 'status must not create a thinking cursor')
  assert.match(tool('get_file_guide', { kind: 'circuit' }), /circuit/i)
  assert.ok(Array.isArray(listFiles()))
  await api('profile', { name: 'Local author', photo: '' })
  assert.equal((await api('account')).user.name, 'Local author')
  await api('theme', { value:'Dark' })
  assert.equal((await api('account')).theme.value, 'Dark')
  const settings = join(home, '.gemini', 'settings.json')
  const skill = join(home, '.gemini', 'skills', 'hyperflow', 'SKILL.md')
  mkdirSync(join(home, '.gemini', 'skills', 'hyperflow'), { recursive: true })
  writeFileSync(skill, '<!-- Written by "hyperflow connect" -->')
  assert.ok((await api('programs/gemini', { on: true })).some(v => v.id === 'gemini' && v.on))
  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')).mcpServers.hyperflow.args.slice(-1), ['mcp'])
  assert.ok(!existsSync(skill))
  assert.ok((await api('programs/gemini', { on: false })).some(v => v.id === 'gemini' && !v.on))
  assert.equal(JSON.parse(readFileSync(settings, 'utf8')).mcpServers.hyperflow, undefined)
  console.log('Local profile, theme, and MCP connections passed')
  assert.ok((await api('runners')).agents.some(r=>r.id==='claude' && (process.platform==='win32'||r.version)))
  if (process.platform !== 'win32') {
    const muse = (await api('runners')).agents.find(r => r.id === 'muse')
    assert.equal(muse.name, 'Muse Code')
    assert.equal(muse.version, '1.5.5')
    assert.equal(muse.catalog, 'pending')
    assert.equal(muse.models[0].id, '')
  }
  console.log('Local window and agent detection passed')
  const text = (t) => [{ text: t }]
  const files = {
    slides: [{ id: 's9', data: { type: 'slide', layout: 'title', name: 'One' } }, { id: 't9', data: { type: 'text', in: 's9', role: 'title', runs: text('Roof garden') } }],
    doc: [{ id: 'x9', data: { type: 'text', style: 'heading1', runs: text('Roof garden') } }],
    sheet: [{ id: 'n9', data: { type: 'sheet', name: 'Costs' } }, { id: 'r9', data: { type: 'range', in: 'n9', start: 'A1', rows: [['Soil', 12], ['Seeds', 30], ['Sum', '=SUM(B1:B2)']] } }],
    diagram: [{ id: 'p9', data: { type: 'page', name: 'Water' } }, { id: 'a9', data: { type: 'shape', in: 'p9', x: 0, y: 0, w: 160, h: 60, text: text('Water') } }],
    motion: [],
    design: [],
    circuit: [{id:'uno',data:{type:'part',part:'arduino-uno-r3',x:0,y:0}}],
  }
  const empty = {}
  for (const kind of Object.keys(files)) {
    const tab = await api('create', { kind, name: 'Empty ' + kind, temporary: true })
    empty[kind] = tab
    if (kind !== 'design') assert.equal((await api('work/' + tab.id)).rev, 1)
  }
  assert.doesNotMatch(JSON.stringify(listFiles()), /Empty /)
  assert.equal((await api('account')).projects.some(p => p.name.startsWith('Empty ')), false)
  await api('archive', { project: empty.sheet.id, version: 1 })
  assert.equal((await api('account')).projects.some(p => p.id === empty.sheet.id), false)
  assert.equal((await api('account')).blankTabs.some(p => p.id === empty.sheet.id), false)
  tool('edit_file', { fileId: empty.doc.id, label: 'First words', edits: files.doc })
  assert.match(tool('read_file', { fileId: empty.doc.id }), /Roof garden/)
  await api('rename', { project: empty.design.id, version: 1, name: 'Named design' })
  assert.match(JSON.stringify(listFiles()), /Named design/)
  console.log('Temporary tabs, discard and first edit passed')
    for (const [kind, edits] of Object.entries(files)) {
    const made = tool('create_file', { name: 'My ' + kind, kind, requestId: randomUUID() })
    const id = /[\da-f]{8}-[\da-f-]{27}/.exec(made)?.[0]
    assert.ok(id, kind + ': ' + made)
    if (edits.length) assert.match(tool('edit_file', { fileId: id, label: 'First words', edits }), /"rev"/, kind)
    if (kind === 'sheet') assert.match(tool('read_file', { fileId: id }), /42/, 'formulas are calculated')
    if (kind !== 'design' && kind !== 'motion') tool('look_at_file', { fileId: id })
    console.log(' ', kind)
  }
  const list = JSON.stringify(listFiles())
  assert.ok(listFiles().length >= 7)
  const idOf = (name) => listFiles().find(file => file.name === name).fileId
  assert.match(tool('read_file', { fileId: idOf('My doc'), part: 'p1' }), /Roof garden/)
  tool('check_file', { fileId: idOf('My sheet') })
  tool('get_selection', {})
  const diagram = idOf('My diagram')
  tool('edit_file', { fileId: diagram, label: 'Add overlapping labels', edits: [
    { id: 'edgeA', data: { type: 'link', in: 'p9', from: { x: 40, y: 100 }, to: { x: 240, y: 100 }, label: 'Incoming requests' } },
    { id: 'edgeB', data: { type: 'link', in: 'p9', from: { x: 45, y: 104 }, to: { x: 240, y: 104 }, label: 'Request events' } },
  ] })
  assert.match(tool('check_file', { fileId: diagram }), /Incoming requests.*overlaps.*Request events/)
  const requestId = randomUUID()
  const makeDesign = () => JSON.parse(tool('create_file', { kind: 'design', name: 'MCP board', requestId }))
  const design = makeDesign()
  assert.equal(makeDesign().fileId, design.fileId)
  const elements = [{ x: 10, y: 10, w: 220, h: 120, graphic: { type: 'Rectangle', name: 'Swatch', fill: '#aa2255' } }]
  tool('update_elements', { pageId: design.pageId, elements, expectedVersion: design.version, requestId: randomUUID() })
  assert.match(tool('read_page', { pageId: design.pageId }), /Swatch/)
  tool('finish_artboard', { pageId: design.pageId })
  assert.ok(call('take_screenshot', { pageId: design.pageId, mode: 'full' }).content.some(item => item.type === 'image' && item.data.length > 100))
  const tools = ask('tools/list').tools.map(t => t.name)
  assert.ok(tools.includes('tidy_diagram') && tools.includes('fill_fields'))
  assert.ok(tools.includes('find_sources') && tools.includes('save_template'))
  assert.match(tool('get_file_guide', { kind: 'doc' }), /topic="academic"/)
  assert.match(tool('get_file_guide', { kind: 'doc', topic: 'academic' }), /skripsi/)
  assert.match(tool('get_file_guide', { kind: 'doc', topic: 'code' }), /insert_part/)
  const from = idOf('My circuit'), paper = idOf('My doc')
  tool('edit_file', { fileId: from, label: 'Add program', edits: [
    { id: 'firmware', data: { type: 'code', for: 'uno', name: 'main.ino', text: 'void setup() {}\n\nvoid loop() {}' } },
  ] })
  const { parts } = JSON.parse(tool('insert_part', { fileId: paper, from }))
  assert(parts.some(part => part.id === 'firmware' && part.code))
  const code = JSON.parse(tool('insert_part', { fileId: paper, from, part: 'firmware' }))
  const [listing] = JSON.parse(tool('analyze_format', { fileId: paper, ids: [code.id] })).blocks
  assert.equal(listing.program, true)
  assert.equal(listing.rowCount, 4)
  assert.equal(listing.firstRows[0][0].runs[0].sample, 'main.ino')
  console.log('Circuit source inserted as a native document code block')

  const report = JSON.parse(tool('create_file', { name: 'Report test', kind: 'doc', requestId: randomUUID() }))
  const init = { fileId: report.fileId, label: 'Set up report', edits: [{ id: 'start', academic: { kind: 'laporan', title: 'Pengujian Pengendali' } }] }
  const revision = JSON.parse(tool('edit_file', init)).rev
  const outline = JSON.parse(tool('read_file', { fileId: report.fileId })).outline
  assert.match(outline, /p2 \[i\] contents toc/)
  assert.match(outline, /p3 \[1\] bab1 heading1 BAB I PENDAHULUAN/)
  assert.match(outline, /references bibliography/)
  assert.throws(() => tool('edit_file', init), /blank/)
  for (const part of ['p1', 'p2', 'p3']) {
    assert.ok(call('look_at_file', { fileId: report.fileId, part, width: 600 }).content.some(c => c.type === 'image' && c.data.length > 1000))
  }
  assert.match(tool('get_file_guide', { kind: 'doc', topic: 'reference' }), /analyze_format/)
  const cover = JSON.parse(tool('analyze_format', { fileId: report.fileId, page: 1 }))
  assert.equal(cover.blocks.find(b => b.id === 'author').runs[0].bold, true)
  assert.equal(cover.blocks.find(b => b.id === 'student-id').runs[0].bold, false)
  const copy = JSON.parse(tool('create_file', { name: 'Cover copy', kind: 'doc' }))
  const clone = { fileId: copy.fileId, label: 'Copy cover', edits: [{ id: 'start', reference: { fileId: report.fileId, scope: 'cover', through: 'year' } }] }
  tool('edit_file', clone)
  assert.deepEqual(JSON.parse(tool('analyze_format', { fileId: copy.fileId, page: 1 })).blocks, cover.blocks)
  assert.throws(() => tool('edit_file', clone), /blank/)
  tool('fill_fields', { fileId: copy.fileId, values: { 'Nama mahasiswa': 'Rani', NIM: '12345' } })
  assert.match(tool('read_file', { fileId: copy.fileId }), /Rani/)
  assert.doesNotMatch(tool('read_file', { fileId: report.fileId }), /Rani/)
  // A copied cover must keep the image after the template goes away, and
  // discard filled-in values even when starting directly from the library.
  await sleep(0)
  const logo = await api('work/' + copy.fileId + '/picture', {
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8" fill="#2377aa"/></svg>',
  })
  tool('edit_file', { fileId: copy.fileId, label: 'Insert cover logo', edits: [
    { id: 'logo', after: 'cover-title', data: { type: 'image', picture: logo.picture, width: 14, height: 14, align: 'center' } },
  ] })
  const branded = JSON.parse(tool('save_template', { fileId: copy.fileId, title: 'Logo and fields', format: true }))
  const student = JSON.parse(tool('create_file', { name: 'New assignment', template: branded.id }))
  tool('manage_template', { template: branded.id, remove: true })
  const studentFile = JSON.parse(tool('read_file', { fileId: student.fileId, ids: ['logo', 'author', 'student-id'] }))
  assert.doesNotMatch(JSON.stringify(studentFile.items), /Rani|12345/)
  const image = studentFile.items.find(i => i.id === 'logo')
  assert.equal(image.width, 14)
  assert.notEqual(image.picture, logo.picture)
  const svgOf = async (fileId, key) => {
    const res = await fetch(origin + '/api/work/' + fileId + '/picture/' + key, { headers: { cookie, origin } })
    assert.equal(res.status, 200)
    return res.text()
  }
  assert.equal(await svgOf(student.fileId, image.picture), await svgOf(copy.fileId, logo.picture))
  const saved = JSON.parse(tool('save_template', { fileId: report.fileId, title: 'Class format', format: true }))
  const fresh = JSON.parse(tool('create_file', { name: 'New lab report', kind: 'doc' }))
  const use = { fileId: fresh.fileId, label: 'Use class format', edits: [{ id: 'start', template: saved.id }] }
  tool('edit_file', use)
  assert.throws(() => tool('edit_file', use), /blank/)
  const freshOutline = JSON.parse(tool('read_file', { fileId: fresh.fileId })).outline
  assert.doesNotMatch(freshOutline, /PENGUJIAN PENGENDALI|PENDAHULUAN|references bibliography/)
  assert.match(freshOutline, /contents toc/)
  assert.match(freshOutline, /body-start body/)
  tool('edit_file', { fileId: fresh.fileId, label: 'Begin chapter', edits: [
    { id: 'body-start', set: { style: 'heading1', runs: [{ text: 'Metode' }] } },
    { id: 'subsection', after: 'body-start', data: { type: 'text', style: 'heading2', runs: [{ text: 'Prosedur' }] } },
  ] })
  const written = JSON.parse(tool('read_file', { fileId: fresh.fileId })).outline
  assert.match(written, /p3 \[1\] body-start heading1 BAB I METODE/)
  assert.match(written, /subsection heading2 1.1 Prosedur/)
  tool('edit_file', { fileId: fresh.fileId, label: 'Flow a long step', edits: [
    { id: 'procedure', after: 'subsection', data: { type: 'text', style: 'list', list: 'number', runs: [{ text: 'Verify the readings at 10 kΩ. '.repeat(220) }] } },
  ] })
  const [step] = JSON.parse(tool('analyze_format', { fileId: fresh.fileId, ids: ['procedure'] })).blocks
  assert.ok(step.endsOn > step.page)
  const lastPage = { fileId: fresh.fileId, part: 'p' + step.endsOn }
  assert.ok(JSON.parse(tool('read_file', lastPage)).items.some(x => x.id === 'procedure'))
  assert.ok(call('look_at_file', { ...lastPage, width: 400 }).content.some(c => c.type === 'image'))
  tool('manage_template', { template: saved.id, remove: true })
  assert.match(tool('read_file', { fileId: fresh.fileId }), /BAB I METODE/)
  tool('undo_change', { fileId: report.fileId, rev: revision })
  assert.doesNotMatch(tool('read_file', { fileId: report.fileId }), /BAB I/)
  console.log('Design MCP, retry, file checks, diagram and document tools passed')
  for (const kind of Object.keys(files)) assert.ok(list.includes('My ' + kind), kind)
  // Synchronous MCP clients can block the event loop past the server's keep-alive
  // window. Let the client observe closed sockets before the next HTTP request.
  await sleep(0)
  for (const page of ['/app', '/app/settings/agents']) assert.equal((await fetch(origin + page, { headers: { cookie } })).status, 200, page)

  await simulationWindow(origin, cookie, api, empty.circuit.id)
  await sleep(2500)
  const mem = process.platform === 'linux' ? Math.round(+/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${one.c.pid}/status`, 'utf8'))[1] / 1024) + ' MB' : 'memory not measured'
  const t = performance.now()
  await gone(one.c)
  console.log('after all of it', mem + ', ends in', Math.round(performance.now() - t), 'ms')
  assert.ok(!existsSync(join(home, 'run/engine.json')))
  const again = await start()
  assert.equal(new URL(again.said.open).origin, origin, 'the same address, so the window keeps what it knows')
  assert.equal((await fetch(origin+'/api/account',{headers:{cookie}})).status,401)
  assert.ok(JSON.stringify(listFiles()).includes('My doc'))
  assert.match(tool('read_file', { fileId: empty.doc.id }), /Roof garden/)
  assert.doesNotMatch(JSON.stringify(listFiles()), /Empty (slides|motion|circuit|diagram|sheet)/)
  await gone(again.c)
  if (process.platform !== 'win32') assert.equal(statSync(join(home, 'data')).mode & 0o077, 0, 'nobody else can read it')
  console.log('engine PASS')
} finally {
  all.forEach((c) => c.kill('SIGKILL'))

  if (!process.env.KEEP) rmSync(home,{recursive:true,force:true})
}
process.exit()
