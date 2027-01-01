import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { foldersOf, migrateLinux } from '../engine/folders.mjs'

if (process.platform === 'linux') {
  const base = mkdtempSync(join(tmpdir(), 'hf-migration-'))
  try {
    const env = { XDG_DATA_HOME: base }
    const paths = foldersOf('linux', env, base)
    const old = join(base, 'hyperflow-local')
    assert.equal(paths.data, join(base, 'hyperflow'))
    mkdirSync(old)
    writeFileSync(join(old, 'studio.sqlite'), 'local')
    writeFileSync(join(old, 'studio.sqlite-wal'), 'pending')
    mkdirSync(paths.data)
    writeFileSync(join(paths.data, 'studio.sqlite'), 'earlier')
    assert.throws(() => migrateLinux(paths, env), /conflict/)
    writeFileSync(join(paths.data, 'moved.json'), '{}')
    migrateLinux(paths, { ...env, HYPERFLOW_HOME: base })
    assert.ok(existsSync(old))
    migrateLinux(paths, env)
    migrateLinux(paths, env)
    assert.equal(readFileSync(join(paths.data, 'studio.sqlite-wal'), 'utf8'), 'pending')
    assert.equal(readFileSync(join(paths.data, 'studio.sqlite'), 'utf8'), 'local')
    const archive = readdirSync(base).find(name => name.startsWith('hyperflow-legacy-'))
    assert.equal(readFileSync(join(base, archive, 'studio.sqlite'), 'utf8'), 'earlier')
    console.log('Linux folder migration passed')
  } finally { rmSync(base, { recursive: true, force: true }) }
}
