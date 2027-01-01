// The thing a sensor feels answers an actuator, late and slowly.
import assert from 'node:assert/strict'
import './ts.mjs'
const { World, guess, work } = await import('../../src/kinds/circuit/sim/world.ts')
const { judge } = await import('../../src/kinds/circuit/control.ts')
const { parts } = await import('../../src/kinds/circuit/parts/index.ts')
const items = (...list) => new Map(list.map(([id, part]) => [id, { id, type: 'part', part }]))
const has = (id) => assert(parts.some((p) => p.id === id), 'no part ' + id)
;['heater-pad', 'peltier-tec1', 'fan-dc-40', 'lamp-220v', 'led-5mm', 'pump-mini-5v', 'pump-12v', 'solenoid-valve-12v', 'dht22', 'relay-2ch-5v'].forEach(has)

const room = items(['uno', 'arduino-uno-r3'], ['air', 'dht22'], ['heat', 'heater-pad'], ['fan', 'fan-dc-40'])
assert.deepEqual(guess(room).map((l) => [l.by, l.on, l.feel, Math.sign(l.reach)]), [['heat', 'air', 'temperature', 1], ['fan', 'air', 'temperature', -1]])
assert.equal(guess(items(['air', 'dht22'], ['r', 'relay-2ch-5v']), 'temperature', true)[0].reach, -12)
assert.equal(work('fan-dc-40', { spin: 41.7 }).toFixed(1), '0.5')
assert.equal(work('relay-2ch-5v', { closed: { nc1: true, no1: false } }), 0)

// A heater that is switched with a gap keeps the room between the limits, and a PID settles on its target.
const dt = 0.05
function live(control) {
  const w = new World(room, guess(room).slice(0, 1)),
    all = []
  let t = 25, u = 0
  for (let i = 0; i < 4000; i++) {
    u = control(t, u)
    t = w.step(dt, () => ({ label: 20 * u + ' W' }), () => 25)[0].value
    all.push({ t: i * dt, value: t, target: 50, output: u })
  }
  return all
}
const gap = live((t, u) => (t > 51 ? 0 : t < 49 ? 1 : u)),
  steady = gap.slice(2000).map((m) => m.value)
assert(Math.min(...steady) > 46 && Math.max(...steady) < 54 && judge('hysteresis', gap).switches > 2, [Math.min(...steady), Math.max(...steady)].join())
let sum = 0
const pid = judge('pid', live((t) => {
  const e = 50 - t
  sum = Math.min(1, Math.max(0, sum + 0.0035 * e * dt))
  return Math.min(1, Math.max(0, 0.1 * e + sum))
}))
assert(pid.overshoot < 25 && Math.abs(pid.error) < 0.5 && pid.settle > 0, JSON.stringify(pid))
console.log('ok: a room answers a heater,', JSON.stringify(pid))
