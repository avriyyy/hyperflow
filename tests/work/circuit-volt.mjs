import assert from 'node:assert/strict'
import './ts.mjs'

const { volt } = await import('../../src/kinds/circuit/sim/volt.ts')
const source = (id, a, volts, ohms = 0.01, b = '0') => ({ id, is: 'source', a, b, volts, ohms })
const resistor = (id, a, b, ohms) => ({ id, is: 'resistor', a, b, ohms })
const diode = (id, a, k, drop = 0.7, at = 0.02) => ({ id, is: 'diode', a, k, drop, at })
const button = (id, a, b, closed = false) => ({ id, is: 'switch', a, b, closed })
const near = (value, target, error) => assert(Math.abs(value - target) <= error, `${value} outside ${target} ± ${error}`)
function test(name, elements, check) {
  const sim = volt(elements)
  sim.solve(0)
  check(sim)
  console.log(name)
}

test('Ohm and 2:1 divider', [source('s', 'v', 9, 100), resistor('r1', 'v', 'tap', 100), resistor('r2', 'tap', '0', 100)], (s) => {
  near(s.volts('v'), 6, 1e-8)
  near(s.volts('tap'), 3, 1e-8)
  near(s.amps('s'), -0.03, 1e-10)
})

test('LED on 220 Ω at 5 V draws 13–14 mA', [source('s', 'v', 5), resistor('r', 'v', 'a', 220), diode('led', 'a', '0', 2)], (s) => {
  near(s.amps('led'), 0.0137, 0.0002)
  near(s.amps('led'), s.amps('r'), 1e-9)
})

test('LED directly on a 25 Ω pin draws about 117 mA', [source('s', 'a', 5, 25), diode('led', 'a', '0', 2)], (s) => {
  near(s.amps('led'), 0.1165, 0.001)
})

test(
  'Two parallel LEDs share one resistor current',
  [source('s', 'v', 5), resistor('r', 'v', 'a', 220), diode('led1', 'a', '0', 2), diode('led2', 'a', '0', 2)],
  (s) => {
    near(s.amps('led1'), 0.00694, 0.0001)
    near(s.amps('led1'), s.amps('led2'), 1e-10)
    near(s.amps('r'), s.amps('led1') + s.amps('led2'), 1e-9)
  },
)

test(
  'RC charges at 1τ and 5τ, holds at 0 ns and settles in one long step',
  [
    source('s', 'v', 5, 1),
    resistor('r', 'v', 'a', 999),
    { id: 'c', is: 'capacitor', a: 'a', b: '0', farads: 1e-6 },
    source('single', 'v2', 5, 1),
    resistor('r2', 'v2', 'b', 999),
    { id: 'c2', is: 'capacitor', a: 'b', b: '0', farads: 1e-6 },
  ],
  (s) => {
    near(s.volts('a'), 0, 1e-10)
    s.set('single', { volts: 0 })
    for (let i = 0; i < 10; i++) s.solve(100_000)
    near(s.volts('a'), 5 * (1 - Math.exp(-1)), 0.02)
    for (let i = 0; i < 40; i++) s.solve(100_000)
    near(s.volts('a'), 5 * (1 - Math.exp(-5)), 0.01)
    const v = s.volts('a')
    s.set('s', { volts: 10 })
    s.set('single', { volts: 5 })
    s.solve(0)
    near(s.volts('a'), v, 1e-9)
    near(s.volts('b'), 0, 1e-10)
    s.solve(5_000_000)
    near(s.volts('b'), 5 * (1 - Math.exp(-5)), 0.02)
    s.solve(1e9)
    near(s.volts('b'), 5, 1e-7)
  },
)

test(
  'Buttons with pull-up and pull-down, both positions',
  [source('s', 'v', 5), resistor('pu', 'v', 'up', 10_000), button('up', 'up', '0'), resistor('pd', 'down', '0', 10_000), button('down', 'v', 'down')],
  (s) => {
    near(s.volts('up'), 5, 1e-5)
    near(s.volts('down'), 0, 1e-5)
    s.set('up', { closed: true })
    s.set('down', { closed: true })
    s.solve(0)
    near(s.volts('up'), 0, 1e-4)
    near(s.volts('down'), 5, 1e-4)
  },
)

for (const [is, sign] of [
  ['npn', 1],
  ['pnp', -1],
]) {
  test(
    `${is.toUpperCase()} saturates at about 100 mA with 1 kΩ; limited by gain at 47 kΩ`,
    [source('s', 'v', sign * 5), resistor('load', 'v', 'c', 49), resistor('base', 'v', 'b', 1000), { id: 'q', is, b: 'b', c: 'c', e: '0', gain: 100 }],
    (s) => {
      near(s.amps('q'), sign * 0.1, 0.002)
      near(s.volts('c'), sign * 0.14, 0.04)
      s.set('base', { ohms: 47_000 })
      s.solve(0)
      near(s.amps('q'), sign * 0.009, 0.001)
      near(s.volts('c'), sign * 4.55, 0.06)
    },
  )
}

test(
  'Logic-level N-MOS turns on at 3.3 V and off at 0 V',
  [source('s', 'v', 5), source('gate', 'g', 3.3, 25), resistor('load', 'v', 'd', 10), { id: 'q', is: 'nmos', g: 'g', d: 'd', s: '0', threshold: 2, ohms: 0.05 }],
  (s) => {
    near(s.amps('q'), 5 / 10.06, 1e-6)
    s.set('gate', { volts: 0 })
    s.solve(0)
    near(s.amps('q'), 0, 1e-7)
    near(s.volts('d'), 5, 1e-6)
  },
)

test(
  'P-MOS high-side switch turns on with low gate and has a body diode',
  [source('s', 'v', 5), source('gate', 'g', 0, 25), resistor('load', 'd', '0', 10), { id: 'q', is: 'pmos', g: 'g', d: 'd', s: 'v', threshold: 2, ohms: 0.1 }],
  (s) => {
    near(s.amps('q'), -5 / 10.11, 1e-6)
    s.set('gate', { volts: 5 })
    s.solve(0)
    near(s.amps('q'), 0, 1e-7)
    s.set('s', { volts: -5 })
    s.solve(0)
    near(s.amps('q'), 0.4125, 0.001)
  },
)

test(
  'Flyback diode clamps the coil and its current decays',
  [source('s', 'v', 5), { id: 'coil', is: 'inductor', a: 'v', b: 'low', henries: 0.1, ohms: 50 }, diode('flyback', 'low', 'v'), button('button', 'low', '0', true)],
  (s) => {
    s.solve(100_000_000)
    const amps = s.amps('coil')
    near(amps, 0.09988, 1e-5)
    s.set('button', { closed: false })
    s.solve(0)
    near(s.amps('coil'), amps, 1e-12)
    near(s.amps('flyback'), amps, 1e-8)
    near(s.volts('low') - s.volts('v'), 0.78, 0.01)
    s.solve(2_000_000)
    near(s.amps('coil'), 0.028, 0.002)
    s.solve(100_000_000)
    near(s.amps('coil'), 0, 1e-8)
  },
)

test(
  'Full bridge rectifies both polarities',
  [
    source('s', 'ac1', 6, 0.2, 'ac2'),
    resistor('load', 'dc', '0', 220),
    diode('first', 'ac1', 'dc'),
    diode('second', 'ac2', 'dc'),
    diode('third', '0', 'ac1'),
    diode('fourth', '0', 'ac2'),
  ],
  (s) => {
    const v = s.volts('dc')
    near(v, 4.6, 0.025)
    s.set('s', { volts: -6 })
    s.solve(0)
    near(s.volts('dc'), v, 1e-6)
  },
)

test('Zener reverse breakdown at its specified current', [source('s', 'v', 7.3, 10), resistor('r', 'v', 'k', 100), { ...diode('z', '0', 'k'), zener: 5.1 }], (s) => {
  near(s.volts('k'), 5.1, 1e-7)
  near(s.amps('z'), -0.02, 1e-8)
})

test(
  'Opposing sources take current through their series resistance',
  [source('one', 'a', 5, 0.25), source('two', 'b', 0, 0.5), button('short', 'a', 'b', true), resistor('load', 'a', '0', 1000)],
  (s) => {
    const v = 20 / (4 + 1 / 0.55 + 1 / 1000)
    near(s.volts('a'), v, 1e-8)
    near(s.amps('short'), v / 0.55, 1e-8)
    near(s.amps('one') + s.amps('two') + s.amps('load'), 0, 1e-8)
  },
)

test(
  'Floating input, then held by a closed switch or driving source',
  [{ ...source('pin', 'a', 5, 25), open: true }, resistor('r', 'a', 'b', 1000), button('btn', 'b', '0')],
  (s) => {
    assert.equal(s.volts('a'), undefined)
    assert.equal(s.volts('b'), undefined)
    assert.equal(s.volts('missing'), undefined)
    assert.equal(s.amps('pin'), 0)
    s.set('btn', { closed: true })
    s.solve(0)
    near(s.volts('a'), 0, 1e-10)
    s.set('btn', { closed: false })
    s.set('pin', { open: false })
    s.solve(0)
    near(s.volts('b'), 5, 1e-7)
  },
)

test(
  'Shared rail updates its branches and a short brings its series resistance into the solve',
  [source('s', 'v', 5, 0.01), resistor('load', 'v', '0', 1000), resistor('branch', 'v', 'tap', 1000), button('short', 'tap', '0')],
  (s) => {
    near(s.amps('s'), -0.005, 1e-6)
    s.set('s', { volts: 3 })
    s.solve(0)
    near(s.volts('tap'), 3, 1e-6)
    near(s.amps('s'), -0.003, 1e-6)
    s.set('branch', { ohms: 0.1 })
    s.set('short', { closed: true })
    s.solve(0)
    const volts = 3 / (1 + 0.01 / 0.15 + 0.01 / 1000)
    near(s.volts('v'), volts, 1e-8)
    near(s.amps('short'), volts / 0.15, 1e-8)
    near(s.amps('s') + s.amps('load') + s.amps('short'), 0, 1e-8)
  },
)

test(
  '80-node resistor ladder',
  [source('s', '1', 8.1, 100), ...Array.from({ length: 79 }, (_, i) => resistor('r' + i, String(i + 1), String(i + 2), 100)), resistor('end', '80', '0', 100)],
  (s) => {
    near(s.volts('40'), 4.1, 1e-6)
    near(s.volts('80'), 0.1, 1e-7)
    near(s.amps('end'), 0.001, 1e-9)
  },
)

{
  let seed = 0xe392a1b7
  function random() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 0x100000000
  }
  const take = (n) => Math.floor(n * random())
  const log = (low, high) => 10 ** (low + (high - low) * random())
  let missed = 0,
    maxError = 0
  for (let trial = 0; trial < 20_000; trial++) {
    const size = 2 + take(11)
    const pin = () => String(take(size + 1))
    const elements = [source('main', '1', 1 + 12 * random(), log(-2, 2)), source('other', pin(), 16 * random() - 8, log(-2, 2), pin())]
    const switches = [],
      bases = new Map()
    for (let n = 1; n <= size; n++) elements.push(resistor('reference' + n, String(n), '0', log(2, 5)))
    const count = 4 + take(size * 2)
    for (let n = 0; n < count; n++) {
      const id = 'p' + n,
        a = pin(),
        b = pin()
      switch (take(9)) {
        case 0:
          switches.push(id)
          elements.push(button(id, a, b, random() < 0.5))
          break
        case 1:
        case 2:
          elements.push({ ...diode(id, a, b, 0.45 + 3 * random(), log(-3, -1)), ...(random() < 0.2 ? { zener: 1 + 7 * random() } : {}) })
          break
        case 3:
          if (trial % 4 === 0) {
            const base = 'b' + n,
              meter = 'meter' + n
            elements.push(resistor(meter, pin(), base, 1))
            elements.push({ id, is: random() < 0.5 ? 'npn' : 'pnp', c: a, e: b, b: base, gain: 10 + take(250) })
            bases.set(id, meter)
          } else elements.push(resistor(id, a, b, log(-1, 5)))
          break
        case 4:
          if (trial % 4 === 0) {
            elements.push({ id, is: random() < 0.5 ? 'nmos' : 'pmos', g: pin(), d: a, s: b, threshold: 0.8 + 3 * random(), ohms: log(-2, 1) })
          } else elements.push(resistor(id, a, b, log(-1, 5)))
          break
        case 5:
          if (trial % 32 === 0) {
            elements.push(random() < 0.5 ? { id, is: 'capacitor', a, b, farads: log(-7, -4) } : { id, is: 'inductor', a, b, henries: log(-4, -1), ohms: log(-1, 2) })
          } else elements.push(resistor(id, a, b, log(-1, 5)))
          break
        default:
          elements.push(resistor(id, a, b, log(-1, 5)))
      }
    }
    const s = volt(elements),
      sums = new Map()
    function add(node, amps) {
      sums.set(node, (sums.get(node) ?? 0) + amps)
    }
    function residual() {
      sums.clear()
      let largest = 0
      for (const element of elements) {
        const { id, is } = element
        const amps = s.amps(id)
        assert(Number.isFinite(amps), `trial ${trial}: ${id} amperage`)
        largest = Math.max(largest, Math.abs(amps))
        if (is === 'npn' || is === 'pnp') {
          const base = s.amps(bases.get(id))
          add(element.c, amps)
          add(element.b, base)
          add(element.e, -amps - base)
        } else {
          add(element.a ?? element.d, amps)
          add(element.k ?? element.b ?? element.s, -amps)
        }
      }
      let error = 0
      for (const [node, sum] of sums) {
        const value = s.volts(node)
        assert(value === undefined || Number.isFinite(value), `trial ${trial}: ${node} voltage`)
        error = Math.max(error, Math.abs(sum))
      }
      return error / Math.max(largest, 1e-6)
    }
    s.solve(0)
    let error = residual()
    s.set('main', { volts: 16 * random() - 8, open: random() < 0.1 })
    s.set('other', { volts: 16 * random() - 8, ohms: log(-2, 3) })
    for (const id of switches) s.set(id, { closed: random() < 0.5 })
    s.solve(trial % 32 === 0 ? 50_000 : 0)
    error = Math.max(error, residual())
    if (error > 1e-6) missed++
    else maxError = Math.max(maxError, error)
  }
  assert(missed < 200, `${missed} of 20,000 circuits missed the KCL tolerance`)
  console.log(
    `20,000 seeded random circuits before and after changes were finite. ${missed} missed 1e-6 relative KCL. Maximum among passes: ${maxError.toExponential(2)}`,
  )
}

{
  const elements = [source('rail', 'v', 5, 0)]
  for (let i = 0; i < 41; i++) {
    elements.push(resistor('r' + i, 'v', 'a' + i, 220), diode('led' + i, 'a' + i, 'pin' + i, 2), source('pin' + i, 'pin' + i, 5, 25))
  }
  const s = volt(elements),
    change = { volts: 0 }
  const run = (count) => {
    for (let i = 0; i < count; i++) {
      change.volts = i & 1 ? 5 : 0
      s.set('pin0', change)
      s.solve(0)
    }
  }
  s.solve(0)
  s.set('pin0', { volts: 0 })
  s.solve(0)
  near(s.amps('led0'), 0.0123, 0.0002)
  near(s.amps('led40'), 0, 1e-9)
  run(2000)
  const start = performance.now()
  run(100_000)
  console.log(`100,000 LED pin toggles with 40 other LEDs on the same rail: ${(performance.now() - start).toFixed(2)} ms (goal 60 ms)`)
}

{
  const elements = [source('pin', '10', 5, 25), resistor('bottom', '1', '0', 1000)]
  for (let i = 1; i < 10; i++) {
    elements.push(resistor('r' + i, String(i + 1), String(i), 330))
    if (i % 3 === 0) elements.push(diode('d' + i, String(i + 1), String(i), 0.7))
  }
  const s = volt(elements),
    change = { volts: 0 }
  const run = (count) => {
    for (let i = 0; i < count; i++) {
      change.volts = 4 + i * 0.00017 + (i & 1)
      s.set('pin', change)
      s.solve(0)
    }
  }
  run(2000)
  const start = performance.now()
  run(10_000)
  console.log(`One changed 10-node island with 3 diodes, uncached: ${((performance.now() - start) / 10).toFixed(2)} µs (goal 40 µs)`)
}
