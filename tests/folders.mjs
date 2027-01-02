import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { announce, foldersOf, migrateData } from '../engine/folders.mjs'

const linux = foldersOf('linux', {}, '/home/test')
assert.equal(linux.data, '/home/test/.local/share/hyperflow')
assert.equal(linux.shared, '/home/test/Documents/hyperflow')
assert.equal(foldersOf('linux', { XDG_DATA_HOME: '/tmp/data' }, '/home/test').data, '/tmp/data/hyperflow')
assert.equal(foldersOf('linux', { XDG_DATA_HOME: 'relative' }, '/home/test').data, linux.data)
const mac = foldersOf('darwin', {}, '/Users/test')
assert.equal(mac.data, '/Users/test/Library/Application Support/hyperflow')
assert.equal(mac.run, mac.data + '/run')
assert.equal(mac.cache, '/Users/test/Library/Caches/hyperflow')
assert.equal(mac.logs, '/Users/test/Library/Logs/hyperflow')
const win = foldersOf('win32', { LOCALAPPDATA: 'D:\\Apps' }, 'C:\\Users\\test')
assert.equal(win.data, 'D:\\Apps\\hyperflow\\Data')
assert.equal(win.run, 'D:\\Apps\\hyperflow\\Run')
assert.equal(win.shared, 'C:\\Users\\test\\Documents\\hyperflow')
assert.equal(foldersOf('win32', {}, 'C:\\Users\\test').data, 'C:\\Users\\test\\AppData\\Local\\hyperflow\\Data')
assert.equal(foldersOf('darwin', { HYPERFLOW_HOME: '/portable' }, '/Users/test').data, '/portable/data')
assert.equal(foldersOf('darwin', { HYPERFLOW_DATA: '/workspace' }, '/Users/test').data, '/workspace')

// Exercise the three directory shapes on the native filesystem of every runner.
for (const platform of ['linux', 'darwin', 'win32']) {
  const base = mkdtempSync(join(tmpdir(), 'hf-migration-'))
  try {
    const win = platform === 'win32'
    const parent = platform === 'darwin' ? join(base, 'Library', 'Application Support') : base
    const root = join(parent, 'hyperflow'), before = join(parent, platform === 'linux' ? 'hyperflow-local' : 'Hyperflow Local')
    const data = win ? join(root, 'Data') : root, old = win ? join(before, 'Data') : before
    const run = join(root, win ? 'Run' : 'run')
    const paths = platform === process.platform
      ? foldersOf(platform, { LOCALAPPDATA: base, XDG_DATA_HOME: base, XDG_STATE_HOME: base }, base)
      : { data, run }
    assert.equal(paths.data, data)
    assert.equal(paths.run, run)
    const move = (env = {}) => migrateData(paths, env, platform)
    move()
    assert.ok(!existsSync(paths.data))
    mkdirSync(join(old, 'fonts'), { recursive: true })
    writeFileSync(join(old, 'studio.sqlite'), 'local')
    writeFileSync(join(old, 'studio.sqlite-wal'), 'pending')
    writeFileSync(join(old, 'fonts', 'test.ttf'), 'custom')
    const close = announce(join(before, win ? 'Run' : 'run'), {})
    assert.throws(() => move(), /busy/)
    close()
    move({ HYPERFLOW_HOME: base })
    move({ HYPERFLOW_DATA: data })
    assert.ok(existsSync(old))
    mkdirSync(paths.data, { recursive: true })
    writeFileSync(join(paths.data, 'studio.sqlite'), 'earlier')
    assert.throws(() => move(), /conflict/)
    assert.equal(readFileSync(join(paths.data, 'studio.sqlite'), 'utf8'), 'earlier')
    assert.equal(readFileSync(join(old, 'studio.sqlite'), 'utf8'), 'local')
    writeFileSync(join(paths.data, 'moved.json'), '{}')
    move()
    move()
    assert.ok(!existsSync(old))
    assert.equal(readFileSync(join(paths.data, 'studio.sqlite-wal'), 'utf8'), 'pending')
    assert.equal(readFileSync(join(paths.data, 'studio.sqlite'), 'utf8'), 'local')
    assert.equal(readFileSync(join(paths.data, 'fonts', 'test.ttf'), 'utf8'), 'custom')
    const archive = readdirSync(dirname(data)).find(name => name.startsWith(basename(data) + '-legacy-'))
    assert.equal(readFileSync(join(dirname(data), archive, 'studio.sqlite'), 'utf8'), 'earlier')
    // A clean destination may have no parent yet, notably under LocalAppData.
    rmSync(root, { recursive: true })
    mkdirSync(old, { recursive: true })
    writeFileSync(join(old, 'studio.sqlite'), 'new')
    move()
    assert.equal(readFileSync(join(data, 'studio.sqlite'), 'utf8'), 'new')
    console.log(platform + ' folder migration passed')
  } finally { rmSync(base, { recursive: true, force: true }) }
}
