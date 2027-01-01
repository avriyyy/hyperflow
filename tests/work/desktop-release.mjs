import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { platforms, manifest } from '../../desktop/updates.mjs'

const json = file => JSON.parse(readFileSync(new URL('../../' + file, import.meta.url)))
const { version } = json('engine/version.json')
const { updater } = json('desktop/src-tauri/tauri.conf.json').plugins
assert.equal(version, json('package.json').version)
assert.equal(version, json('package-lock.json').version)
assert.equal(updater.requireSignedVersion, true)
assert.deepEqual(updater.endpoints, ['https://github.com/avriyyy/hyperflow/releases/latest/download/latest.json'])
assert.match(Buffer.from(updater.pubkey, 'base64').toString(), /^untrusted comment:/)
assert.deepEqual(platforms('0.6.5'), {
  'linux-x86_64-deb': 'Hyperflow_0.6.5_amd64.deb',
  'linux-x86_64-rpm': 'Hyperflow-0.6.5-1.x86_64.rpm',
  'linux-x86_64-appimage': 'Hyperflow_0.6.5_amd64.AppImage',
  'windows-x86_64-nsis': 'Hyperflow_0.6.5_x64-setup.exe',
  'darwin-aarch64-app': 'Hyperflow_0.6.5_aarch64.app.tar.gz',
  'darwin-x86_64-app': 'Hyperflow_0.6.5_x64.app.tar.gz',
})
assert.throws(() => manifest('.', '1.0.1-beta'), /stable/)
assert.throws(() => manifest('.', version, '', updater.pubkey), /ENOENT/)
console.log('Desktop update targets, version consistency and required signature checks passed')
