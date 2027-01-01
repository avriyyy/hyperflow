// Run on the release runner after signing. Only publish a complete, verified set.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

export function platforms(version) {
  return {
    'linux-x86_64-deb': `Hyperflow_${version}_amd64.deb`,
    'linux-x86_64-rpm': `Hyperflow-${version}-1.x86_64.rpm`,
    'linux-x86_64-appimage': `Hyperflow_${version}_amd64.AppImage`,
    'windows-x86_64-nsis': `Hyperflow_${version}_x64-setup.exe`,
    'darwin-aarch64-app': `Hyperflow_${version}_aarch64.app.tar.gz`,
    'darwin-x86_64-app': `Hyperflow_${version}_x64.app.tar.gz`,
  }
}

export function manifest(folder, version, notes, pubkey) {
  assert(/^\d+\.\d+\.\d+$/.test(version), 'Expected a stable desktop release')
  const temp = mkdtempSync(join(tmpdir(), 'hyperflow-verify-'))
  const keys = {}
  const publicFile = join(temp, 'public.key')
  const signatureFile = join(temp, 'package.minisig')
  try {
    writeFileSync(publicFile, Buffer.from(pubkey, 'base64'))
    for (const [target, name] of Object.entries(platforms(version))) {
      const path = join(folder, name)
      assert(statSync(path).size > 0, name)
      const signature = readFileSync(path + '.sig', 'utf8').trim()
      const decoded = Buffer.from(signature, 'base64')
      writeFileSync(signatureFile, decoded)
      execFileSync('minisign', ['-V', '-m', path, '-p', publicFile, '-x', signatureFile], { stdio: 'pipe' })
      const comment = decoded.toString().split('\n')[2].split('\t')
      assert(comment.includes('version:' + version) && comment.includes('file:' + name), 'Signature metadata mismatch for ' + name)
      keys[target] = { url: `https://github.com/avriyyy/hyperflow/releases/download/v${version}/${name}`, signature }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  return { version, notes, pub_date: new Date().toISOString(), platforms: keys }
}

if (import.meta.main) {
  const { version, notes } = JSON.parse(readFileSync(new URL('../engine/version.json', import.meta.url)))
  const { plugins } = JSON.parse(readFileSync(new URL('./src-tauri/tauri.conf.json', import.meta.url)))
  const folder = resolve(process.argv[2])
  assert.equal(process.argv[3], 'v' + version)
  assert(notes?.length > 0)
  for (const arch of ['aarch64', 'x64']) assert(statSync(join(folder, `Hyperflow_${version}_${arch}.dmg`)).size > 0)
  const result = manifest(folder, version, notes, plugins.updater.pubkey)
  writeFileSync(join(folder, 'latest.json'), JSON.stringify(result, null, 2) + '\n')
  console.log('Verified signed packages for', Object.keys(result.platforms).join(', '))
}
