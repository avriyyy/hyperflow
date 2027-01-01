// What an agent reads after a run: when each part changed, the serial lines with the steps between them.
import assert from 'node:assert/strict'
import './ts.mjs'
const { inWords, attempt } = await import('../../src/kinds/circuit/sim/tried.ts')
assert.equal(inWords({ light: { lens: { on: 0.02 } } }), 'dark')
assert.equal(inWords({ light: { r: { on: 1 }, g: { on: 0.42, color: '#0f0' } }, turn: 89.7 }), 'r lit, g lit 40% #0f0, 90°')
assert.equal(inWords({ press: { cap: true } }), 'cap down')
assert.equal(inWords({ screen: { w: 16, h: 2, text: ['Hello   ', '21 C'] } }), 'Hello / 21 C')
const did = [],
  serial = new Map()
let now = 0
const host = {
  boards: new Map([['uno', {}]]),
  async run(to) {
    now = to
  },
  take: () => [['led', { light: { lens: { on: Math.floor(now / 1e9) % 2 } } }]],
  feel: (...a) => did.push([now / 1e9, ...a]),
  press: (...a) => did.push([now / 1e9, ...a]),
  send: (...a) => did.push([now / 1e9, ...a]),
}
const r = await attempt(host, { ...host, see() {}, step() {}, samples: [] }, serial, [], 40, [{ at: 2.005, do: 'press', part: 'b', name: '0', down: true }, { at: 0, do: 'feel', part: 'air', name: 'temperature', value: 30 }], 5000)
assert.deepEqual(did, [[0, 'air', 'temperature', 30], [2.005, 'b', '0', true]])
assert.equal(r.seconds, 40)
assert.match(r.serial.uno, /0 s: air temperature = 30\n--- 2.005 s: b pressed/)
assert.deepEqual(r.parts.led.slice(0, 2), [[0.02, 'dark'], [1, 'lit']])
assert(r.parts.led.length === 15 && /more changes/.test(r.parts.led[8][1]))
console.log('ok')
