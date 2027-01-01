import assert from 'node:assert/strict'
import './ts.mjs'
const { check } = await import('../../src/kinds/circuit/check.ts')
function missingSupply(contact, common) {
  const items = [
    { id: 'fan', type: 'part', part: 'fan-dc-40', x: 0, y: 0 },
    { id: 'relay', type: 'part', part: 'relay-2ch-5v', x: 600, y: 0 },
    { id: 'psu', type: 'part', part: 'usb-5v-supply', x: 1200, y: 0 },
    { id: 'g', type: 'wire', a: 'psu.GND', b: 'fan.-' },
    { id: 'in', type: 'wire', a: 'psu.VBUS', b: 'relay.' + common },
    { id: 'out', type: 'wire', a: 'relay.' + contact, b: 'fan.+' },
  ]
  return check(new Map(items.map(i => [i.id, i]))).some(p => p.id === 'fan' && p.text.includes('no supply'))
}
assert.equal(missingSupply('NO', 'COM'), false)
assert.equal(missingSupply('NC.2', 'COM.2'), false)
assert.equal(missingSupply('NO.2', 'COM'), true)
assert.equal(missingSupply('NO', 'COM.2'), true)
console.log('Relay supply checks passed')
