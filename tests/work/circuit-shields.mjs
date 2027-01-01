import assert from 'node:assert/strict'
import './ts.mjs'

const { bench } = await import('../../src/kinds/circuit/net.ts')
const { circuit } = await import('../../src/kinds/circuit/model.ts')
const part = (id, board, data = {}) => ({ id, type: 'part', part: board, ...data })
const map = (items) => new Map(items.map((item) => [item.id, item]))

for (const [carrier, board, pin, hostPin, supply, hostSupply] of [
  ['esp32-expansion-30', 'esp32-devkit-v1', 'D17', 'TX2', '5V', 'VIN'],
  ['nano-expansion-shield', 'arduino-nano', 'D0', 'RX0', '5V', '5V'],
  ['uno-sensor-shield', 'arduino-uno-r3', 'D13', 'D13', '5V', '5V'],
]) {
  const host = part('host', board)
  const shield = part('shield', carrier, { mountedOn: host.id })
  const items = map([host, shield])
  const nets = bench(items).netOf
  assert.equal(nets.get('host.' + hostPin), nets.get('shield.' + pin), carrier)
  assert.equal(nets.get('host.' + hostSupply), nets.get('shield.' + supply), carrier)
  assert.equal(nets.get('host.GND'), nets.get('shield.GND'), carrier)
  assert.equal(nets.get('shield.' + supply).volts, 5, carrier)
  const detached = map([{ ...shield, mountedOn: undefined }])
  assert.equal(bench(detached).netOf.get('shield.' + supply).volts, undefined, 'detached shield must not supply power')
  assert(circuit.settle(map([shield]), new Set(['host']), items).some((edit) => edit.id === 'shield' && edit.set?.mountedOn === null))
  const incompatible = map([part('host', 'raspberry-pi-pico'), shield])
  assert(circuit.check(incompatible).some((problem) => problem.id === 'shield' && problem.level === 'error'))
  assert.notEqual(bench(incompatible).netOf.get('host.GND'), bench(incompatible).netOf.get('shield.GND'))
}
console.log('Three shields pass signals and power only when correctly mounted')
