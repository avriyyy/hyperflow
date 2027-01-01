// Refresh with: gh api repos/avriyyy/hyperflow/releases/latest | node website/release.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const release = JSON.parse(readFileSync(0, 'utf8'))
const tag = release.tag_name
assert(/^v\d+\.\d+\.\d+$/.test(tag) && !release.draft && !release.prerelease, 'Expected a published stable release')
const base = 'https://github.com/avriyyy/hyperflow/releases/download/' + tag + '/'
const expected = [
  ['linux', 'deb', 'x64', '_amd64.deb'],
  ['linux', 'rpm', 'x64', '.x86_64.rpm'],
  ['linux', 'AppImage', 'x64', '_amd64.AppImage'],
  ['windows', 'exe', 'x64', '_x64-setup.exe'],
  ['mac', 'dmg', 'arm64', '_aarch64.dmg'],
  ['mac', 'dmg', 'x64', '_x64.dmg'],
]
function asset(suffix) {
  const assets = release.assets.filter((a) => a.name.endsWith(suffix))
  assert.equal(assets.length, 1, 'Expected one ' + suffix)
  const [a] = assets
  assert.equal(a.browser_download_url, base + a.name)
  assert.equal(a.state, 'uploaded')
  assert(a.size > 0 && /^sha256:[a-f0-9]{64}$/.test(a.digest))
  return a
}
asset('SHA256SUMS')
const files = expected.map(([os, kind, arch, suffix]) => {
  const a = asset(suffix)
  assert(a.name.includes(tag.slice(1)))
  return { os, kind, arch, url: a.browser_download_url, bytes: a.size, sha256: a.digest.slice(7) }
})
const data = { version: tag.slice(1), date: release.published_at, files }
writeFileSync(new URL('./release.json', import.meta.url), JSON.stringify(data, null, 2) + '\n')
