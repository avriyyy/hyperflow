import assert from 'node:assert/strict'
import './ts.mjs'

const { releaseChecker, updateFor } = await import('../../src/server/releases.ts')
const names = [
  'Hyperflow_0.10.0_amd64.deb',
  'Hyperflow-0.10.0-1.x86_64.rpm',
  'Hyperflow_0.10.0_amd64.AppImage',
  'Hyperflow_0.10.0_x64-setup.exe',
  'Hyperflow_0.10.0_aarch64.dmg',
  'Hyperflow_0.10.0_x64.dmg',
]
const release = {
  tag_name: 'v0.10.0',
  prerelease: false,
  draft: false,
  body: 'New tools',
  html_url: 'https://example.com',
  assets: names.map(name => ({ name, size: 5, state: 'uploaded', browser_download_url: 'https://example.com' })),
}
const check = (changes = {}, current = '0.9.8') => updateFor({ ...release, ...changes }, current, 'linux', 'x64')
assert.equal(check().version, '0.10.0')
assert.equal(check().notes, 'New tools')
assert.equal(check().page, 'https://github.com/avriyyy/hyperflow/releases/tag/v0.10.0')
for (const version of ['0.10.0', '0.10.1', '1.0.0']) assert.equal(check({}, version), null)
for (const tag_name of ['v0.9.7', 'v0.8.99', 'v0.10.0-beta', 'v1.1.0/abc', 'v1', '01.1.0', 'v01.0.0']) assert.equal(check({ tag_name }), null)
for (const flag of ['draft', 'prerelease']) assert.equal(check({ [flag]: true }), null)
assert.equal(check({ tag_name: 'v0.9.9' }).version, '0.9.9')
assert.equal(check({ tag_name: 'v1.0.0' }).version, '1.0.0')
for (const [os, arch, expected] of [
  ['linux', 'x64', [0, 1, 2]],
  ['win32', 'x64', [3]],
  ['darwin', 'arm64', [4]],
  ['darwin', 'x64', [5]],
  ['linux', 'arm64', []],
]) {
  const files = updateFor(release, '0.9.8', os, arch).packages
  assert.deepEqual(
    files.map(a => a.url),
    expected.map(i => 'https://github.com/avriyyy/hyperflow/releases/download/v0.10.0/' + names[i]),
  )
}
assert.deepEqual(
  check({
    assets: [
      { name: names[0], state: 'new', size: 1 },
      { name: names[1], state: 'uploaded', size: 0 },
    ],
  }).packages,
  [],
)
assert.deepEqual(check({ assets: [] }).packages, [])
assert.throws(() => updateFor({}))

let calls = 0,
  now = 0,
  offline = false
const clock = Date.now
Date.now = () => now
try {
  const look = releaseChecker(async () => {
    calls++
    if (offline) throw Error('Offline')
    return check()
  })
  assert.equal((await look()).retryIn, 20_000)
  now += 19_999
  assert.equal((await look()).update, null)
  assert.equal(calls, 0)
  now++
  const two = await Promise.all([look(), look(true)])
  assert.equal(calls, 1)
  assert.deepEqual(two[0], two[1])
  assert.equal(two[0].update.version, '0.10.0')
  now += 6 * 3600_000 - 1
  assert.equal((await look()).retryIn, 1)
  assert.equal(calls, 1)
  now++
  offline = true
  const failed = await look()
  assert.equal(calls, 2)
  assert.equal(failed.failed, true)
  assert.equal(failed.retryIn, 15 * 60_000)
  assert.equal(failed.update.version, '0.10.0')
  assert.equal((await look()).failed, true)
  assert.equal(calls, 2)
  offline = false
  assert.equal((await look(true)).failed, false)
  assert.equal(calls, 3)
} finally {
  Date.now = clock
}
console.log('Desktop updates passed: stable versions, safe installer links, platform selection, scheduling, offline retry and manual checks')
