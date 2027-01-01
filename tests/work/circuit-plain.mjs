import assert from 'node:assert/strict'
import './ts.mjs'
const { plain } = await import('../../src/kinds/circuit/sim/parts/plain.ts')
const { volt } = await import('../../src/kinds/circuit/sim/volt.ts')
const empty = () => undefined
const near = (a, b, d = 1e-5) => assert(Math.abs(a - b) < d, `${a} != ${b}`)
const context = () => {
  const changes = {}, shown = [], analog = {}, values = { temperature: 25 }, voltage = { VCC: 5 }, current = { path: 0 }
  let power = true
  return { changes, shown, analog, values, voltage, current, setPower: (v) => power = v, ctx: {
    put: (id, change) => { changes[id] = change }, show: (s) => shown.push(s), feel: (n) => values[n], setting: empty,
    powered: () => power, volts: (n) => voltage[n] ?? 0, amps: (n) => current[n] ?? 0,
    analog: (n, v) => { analog[n] = v }, drive: (n, v) => { analog[n] = v },
  } }
}
for (const id of ['button-12mm-cap', 'button-arcade', 'limit-switch']) {
  const x = context(), run = plain[id].start(x.ctx)
  run.press('cap', true)
  assert.equal(x.changes.no.closed, true)
  run.press('cap', false)
  assert.equal(x.changes.no.closed, false)
  if (id !== 'button-12mm-cap') assert.equal(x.changes.nc.closed, true)
  console.log(id + ': momentary contacts')
}
for (const id of ['slide-switch-spdt', 'toggle-switch', 'rocker-switch', 'emergency-stop']) {
  const x = context(), run = plain[id].start(x.ctx), contact = id === 'emergency-stop' ? 'no' : id === 'rocker-switch' ? 'a' : 'b'
  run.press('0', true); run.press('0', false)
  assert.equal(x.changes[contact].closed, true)
  run.press('0', true); run.press('0', false)
  assert.equal(x.changes[contact].closed, false)
  console.log(id + ': latching contacts')
}
const therm = plain['ntc-thermistor-10k']
near(therm.inside(empty, () => 25)[0].ohms, 10000)
assert(therm.inside(empty, () => 50)[0].ohms < 4000)
console.log('ntc-thermistor-10k: B3950 resistance')
const elements = plain['voltage-sensor-25v'].inside()
const solver = volt([...elements, { id: 'supply', is: 'source', a: 'VCC', b: 'GND', volts: 20, ohms: 0.1 }, { id: 'ground', is: 'source', a: 'GND', b: '0', volts: 0, ohms: 0.1 }])
solver.solve(0)
near(solver.volts('S') - solver.volts('GND'), 4, 0.001)
console.log('voltage-sensor-25v: 20 V divided to 4 V')
{
  const x = context(), run = plain['lm35-to92'].start(x.ctx)
  run.tick(); near(x.analog.OUT, 0.25)
  x.values.temperature = 80; run.feels(); near(x.analog.OUT, 0.8)
  x.setPower(false); run.tick(); assert.equal(x.analog.OUT, null)
  console.log('lm35-to92: temperature and supply')
}
{
  const x = context(), run = plain['acs712-module'].start(x.ctx)
  run.tick(); near(x.analog.OUT, 2.5)
  x.current.path = 2; run.tick(); near(x.analog.OUT, 2.87)
  x.current.path = -2; run.tick(); near(x.analog.OUT, 2.13)
  x.setPower(false); run.tick(); assert.equal(x.analog.OUT, null)
  console.log('acs712-module: signed current and supply')
}
for (const [id, truth] of Object.entries({ '74hc00-dip14': [1, 1, 1, 0], '74hc02-dip14': [1, 0, 0, 0], '74hc04-dip14': [1, 1, 0, 0], '74hc08-dip14': [0, 0, 0, 1], '74hc32-dip14': [0, 1, 1, 1], '74hc86-dip14': [0, 1, 1, 0] })) {
  const x = context(), levels = {}, watches = {}
  x.ctx.level = (n) => levels[n] ?? 0
  x.ctx.watch = (n, f) => { watches[n] = f }
  const run = plain[id].start(x.ctx)
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
    levels['1A'] = a; levels['1B'] = b
    watches['1A'](a, 0)
    assert.equal(x.analog['1Y'], truth[a * 2 + b])
  }
  x.setPower(false); run.tick(); assert.equal(x.analog['1Y'], null)
  console.log(id + ': truth table and supply')
}
{
  const x = context(), run = plain['dip-switch-4'].start(x.ctx)
  run.press('slider-2', true); run.press('slider-2', false)
  assert.equal(x.changes['2'].closed, true)
  run.press('1', true); run.press('1', false)
  assert.equal(x.changes['2'].closed, false)
  run.press('0', true)
  assert.equal(x.changes['1'].closed, true)
  console.log('dip-switch-4: independently latched contacts and indices')
}

const { Host } = await import('../../src/kinds/circuit/sim/host.ts')
const { avr } = await import('../../src/kinds/circuit/sim/avr.ts')
const { core } = await import('../../src/kinds/circuit/sim/parts/core.ts')
const { partOf } = await import('../../src/kinds/circuit/parts/index.ts')
const { execFileSync } = await import('node:child_process')
const { cpSync, mkdirSync } = await import('node:fs')
const { homedir } = await import('node:os')
const { join } = await import('node:path')
const fixtures = join(import.meta.dirname, 'fixtures/circuit/run')
const names = ['plain-keys', 'plain-input', 'plain-logic', 'plain-timers']
const cache = join(homedir(), '.cache/hf-circuits')
const ms = 1e6

if (process.argv.includes('--build')) for (const name of names) {
  const build = join(cache, 'build/run-' + name), source = join(fixtures, name), out = join(source, 'out')
  execFileSync('flock', ['/tmp/hyperflow-heavy.lock', 'nice', 'arduino-cli', 'compile', '-b', 'arduino:avr:uno', '--build-path', build, source], {
    stdio: 'inherit', env: { ...process.env, ARDUINO_DIRECTORIES_USER: join(cache, 'user') },
  })
  mkdirSync(out, { recursive: true })
  for (const extension of ['hex', 'elf']) cpSync(join(build, name + '.ino.' + extension), join(out, name + '.ino.' + extension))
}

const part = (id, type, set) => ({ id, type: 'part', part: type, ...set && { set } })
const jumper = (a, b, i) => ({ id: 'w' + i, type: 'wire', a, b })
const uno = part('uno', 'arduino-uno-r3')
const pins = (id, wiring) => Object.entries(wiring).map(([pin, target]) => [id + '.' + pin, target.startsWith('@') ? target.slice(1) : 'uno.' + target])
const powered = (id, wiring = {}) => pins(id, { VCC: '5V', GND: 'GND', ...wiring })
const packed = (parts, wires, program) => new Host({
  items: new Map([...parts, ...wires.map(([a, b], i) => jumper(a, b, i))].map((item) => [item.id, item])),
  models: { ...core, ...plain }, volt, chips: { avr },
  ...program,
})
const sketch = async (name, parts, wires) => {
  let text = ''
  const host = packed([uno, ...parts], wires, {
    programs: new Map([['uno', { folder: join(fixtures, name, 'out'), fqbn: 'arduino:avr:uno' }]]),
    serial: (_board, byte) => { text += String.fromCharCode(byte) },
  })
  await host.start()
  return { host, text: () => text, go: (time) => host.run(host.now + time * ms) }
}
const node = (host, id, pin) => host.volt.volts(host.net(id, pin))
const setFeel = (host, id, key, value) => host.setFeel(id, key, value)
const gpio = (host, id, pin) => +(node(host, id, pin) > 2.5)

for (const [id, rows, cols, key, index, expected] of [
  ['keypad-4x4', 4, 4, 'key-D', '0', 'D'],
  ['keypad-4x3', 4, 3, 'key-hash', '0', '#'],
  ['keypad-1x4-membrane', 1, 4, 'key-3', '0', '3'],
]) {
  const wires = [
    ...Array.from({ length: rows }, (_, i) => ['keypad.R' + (i + 1), 'uno.D' + (i + 4)]),
    ...Array.from({ length: cols }, (_, i) => ['keypad.C' + (i + 1), 'uno.D' + (i + 8)]),
  ]
  const parts = [part('keypad', id)]
  if (id === 'keypad-4x4') {
    parts.push(part('rx', 'ir-receiver-vs1838b'), part('tx', 'ir-remote'))
    wires.push(...powered('rx', { OUT: 'D2' }))
  }
  const r = await sketch('plain-keys', parts, wires)
  await r.go(60)
  r.host.press('keypad', key, true)
  await r.go(35)
  assert.match(r.text(), new RegExp('key ' + expected + '\\r?\\n'))
  r.host.press('keypad', key, false)
  await r.go(35)
  r.host.press('keypad', index, true)
  await r.go(35)
  assert.match(r.text(), /key 1\r?\n/)
  assert.equal(r.host.shown.get('keypad').press['key-1'], true)
  r.host.press('keypad', index, false)
  if (id === 'keypad-4x4') {
    const other = await sketch('plain-keys', [part('rx', 'ir-receiver-vs1838b')], powered('rx', { OUT: 'D2' }))
    await other.go(165)
    r.host.press('tx', 'key-0', true)
    await r.go(150)
    await other.go(150)
    assert.match(r.text(), /nec BA45FF00/)
    assert.match(r.text(), /repeat/)
    assert.doesNotMatch(other.text(), /nec |repeat/)
    r.host.press('tx', 'key-0', false)
    await other.host.end()
    console.log('VS1838B + IR remote: Uno decoded NEC command 45 and hold repeat on its own bench')
  }
  await r.host.end()
  console.log(id + ': Keypad library scanned named and indexed keys')
}

{
  const parts = [
    part('stick', 'joystick-ky023'), part('knob', 'rotary-encoder-ky040'), part('button', 'button-module-ky004'),
    part('slide', 'potentiometer-slide'), part('trim', 'trimmer-3296'),
    part('soil', 'soil-resistive-yl69'), part('tds', 'tds-sensor-module'), part('touch', 'touch-ttp223'),
    part('flow', 'flow-yf-s201'), part('hall', 'hall-a3144'), part('obstacle', 'ir-obstacle-fc51'),
    part('motion', 'rcwl-0516'), part('pulse', 'pulse-sensor'), part('hallPull', 'resistor-axial', { ohms: 10_000 }),
  ]
  const wires = [
    ...pins('stick', { '+5V': '5V', GND: 'GND', VRx: 'A0', VRy: 'A1', SW: 'D4' }),
    ...pins('knob', { '+': '5V', GND: 'GND', CLK: 'D2', DT: 'D3', SW: 'D5' }),
    ...pins('button', { '+': '5V', '-': 'GND', S: 'D6' }),
    ...pins('slide', { 1: 'GND', 2: 'A2', 3: '5V' }), ...pins('trim', { 1: 'GND', 2: 'A3', 3: '5V' }),
    ...powered('soil', { AO: 'A4' }), ...powered('tds', { A: 'A5' }),
    ...powered('touch', { OUT: 'D7' }), ...powered('flow', { OUT: 'D8' }),
    ...powered('hall', { OUT: 'D9' }), ...pins('hallPull', { 1: '5V', 2: 'D9' }), ...powered('obstacle', { OUT: 'D10' }),
    ...pins('motion', { VIN: '5V', GND: 'GND', OUT: 'D11' }),
    ...pins('pulse', { '+': '5V', '-': 'GND' }),
  ]
  const r = await sketch('plain-input', parts, wires)
  const sample = () => r.text().match(/^sample (\d+(?: -?\d+){14})\r?$/gm)?.at(-1)?.trim().slice(7).split(' ').map(Number)
  await r.go(120)
  const initial = sample()
  assert(initial, r.text())
  for (const i of [0, 1, 2, 3]) near(initial[i], 512, 3)
  assert.deepEqual(initial.slice(6, 14), [1, 1, 1, 0, 1, 0, 0, 0])
  setFeel(r.host, 'stick', 'x', 60)
  setFeel(r.host, 'stick', 'y', -60)
  setFeel(r.host, 'slide', 'turn', 25)
  setFeel(r.host, 'trim', 'turn', 75)
  setFeel(r.host, 'soil', 'moisture', 80)
  setFeel(r.host, 'tds', 'tds', 800)
  setFeel(r.host, 'touch', 'touch', 1)
  setFeel(r.host, 'hall', 'magnet', '1')
  setFeel(r.host, 'obstacle', 'distance', 24)
  setFeel(r.host, 'motion', 'motion', '1')
  setFeel(r.host, 'knob', 'turn', 3)
  for (const [id, key] of [['stick', 'cap'], ['knob', 'shaft'], ['button', 'cap']]) r.host.press(id, key, true)
  await r.go(200)
  const active = sample()
  for (const [i, expected] of [819, 205, 256, 768, 205].entries()) near(active[i], expected, 4)
  const sensorVolts = active[5] * 5 / 1023
  near(0.5 * (133.42 * sensorVolts ** 3 - 255.86 * sensorVolts ** 2 + 857.39 * sensorVolts), 800, 20)
  assert.deepEqual(active.slice(6, 13), [0, 0, 0, 1, 0, 1, 1])
  assert.equal(active[13], 12)
  near(active[14] - initial[14], 7.5, 2)
  setFeel(r.host, 'knob', 'turn', -2)
  for (const [id, key] of [['stick', 'cap'], ['knob', 'shaft'], ['button', 'cap']]) r.host.press(id, key, false)
  await r.go(65)
  const reversed = sample()
  assert.equal(reversed[13], -8)
  assert.deepEqual(reversed.slice(6, 9), [1, 1, 1])
  const samples = []
  setFeel(r.host, 'pulse', 'bpm', 120)
  for (let i = 0; i < 120; i++) {
    await r.go(10)
    samples.push(node(r.host, 'pulse', 'S'))
  }
  const beats = samples.filter((v, i) => v > 3.55 && samples[i - 1] <= 3.55).length
  assert(2 <= beats && beats <= 3, 'pulse peaks: ' + beats)
  await r.host.end()
  console.log('Uno ADC and GPIO: joystick, slide, trimmer, soil, TDS, KY-004, touch, Hall, obstacle and radar')
  console.log('Uno interrupts: encoder direction and 4 edges per click, flow at 37.5 Hz')
  console.log('Pulse sensor: analog heartbeat waveform at 120 bpm')
}

{
  const parts = [part('first', '74hc595-dip16'), part('next', '74hc595-dip16'), part('read', '74hc165-dip16')]
  const wires = [
    ...powered('first', { SER: 'D11', SRCLK: 'D13', RCLK: 'D4', SRCLR: '5V', OE: 'GND', QA: 'D2' }),
    ...powered('next', { SER: "@first.QH'", SRCLK: 'D13', RCLK: 'D4', SRCLR: '5V', OE: 'GND', QA: 'D3' }),
    ...powered('read', { 'SH/LD': 'D7', CLK: 'D8', CLK_INH: 'GND', SER: 'GND', QH: 'D6' }),
    ...Array.from({ length: 8 }, (_, i) => ['read.D' + i, (0xa6 >> i) & 1 ? 'uno.5V' : 'uno.GND']),
  ]
  const r = await sketch('plain-logic', parts, wires)
  await r.go(65)
  assert.match(r.text(), /shiftOut 01/, r.text())
  assert.match(r.text(), /SPI 1/, r.text())
  assert.match(r.text(), /parallel A6/, r.text())
  await r.host.end()
  console.log('Uno shiftOut: chained 74HC595s latched both bytes')
  console.log('Uno SPI.transfer: directly wired 74HC595 latched the hardware byte')
  console.log('Uno GPIO: 74HC165 loaded and clocked A6 MSB first')
}

{
  const parts = [
    part('astable', 'ne555-dip8'), part('mono', 'ne555-dip8'),
    part('ra', 'resistor-axial', { ohms: 10_000 }), part('rb', 'resistor-axial', { ohms: 10_000 }),
    part('rm', 'resistor-axial', { ohms: 20_000 }),
    part('ca', 'capacitor-electrolytic', { farads: 2.2 }), part('cm', 'capacitor-electrolytic', { farads: 4.7 }),
  ]
  const wires = [
    ...powered('astable', { RESET: '5V', OUT: 'D2', TRIG: '@ca.+', THRES: '@ca.+' }),
    ...pins('ra', { 1: '5V', 2: '@astable.DISCH' }),
    ...pins('rb', { 1: '@astable.DISCH', 2: '@ca.+' }), ...pins('ca', { '-': 'GND' }),
    ...powered('mono', { RESET: '5V', OUT: 'D3', TRIG: 'D4', THRES: '@cm.+', DISCH: '@cm.+' }),
    ...pins('rm', { 1: '5V', 2: '@cm.+' }), ...pins('cm', { '-': 'GND' }),
  ]
  const r = await sketch('plain-timers', parts, wires)
  await r.go(420)
  const astable = /astable (\d+) (\d+)/.exec(r.text())
  const mono = /monostable (\d+)/.exec(r.text())
  assert(astable && mono, r.text())
  near(+astable[1] / 1000, Math.log(2) * 20 * 2.2, 4)
  near(+astable[2] / 1000, Math.log(2) * 10 * 2.2, 4)
  near(+mono[1] / 1000, Math.log(3) * 20 * 4.7, 4)
  await r.host.end()
  console.log(`Uno timed NE555: astable ${astable[1]} µs high / ${astable[2]} µs low, monostable ${mono[1]} µs`)
}

const bare = (id, levels = {}) => {
  const x = context(), callbacks = {}
  Object.assign(x.voltage, { VDD: 5 }, levels)
  const part = partOf.get(id)
  Object.assign(x.ctx, {
    part, now: () => 0, watch: (name, f) => { callbacks[name] = f },
    feel: (name) => x.values[name] ?? part.feels?.[name]?.start,
  })
  const run = plain[id].start(x.ctx)
  const input = (name, volts) => {
    x.voltage[name] = volts
    callbacks[name]?.(+(volts > 2.5), 0)
    run.tick?.()
  }
  run.tick?.()
  return { ...x, run, input }
}
{
  const x = bare('74hc74-dip14', { '1PRE': 5, '1CLR': 5, '2PRE': 5, '2CLR': 5 })
  x.input('1D', 5); x.input('1CLK', 5); x.input('1D', 0)
  assert.equal(x.analog['1Q'], 1)
  assert.equal(x.analog['2Q'], 0)
  x.input('1CLR', 0)
  assert.equal(x.analog['1Q'], 0)
  x.input('2PRE', 0)
  assert.equal(x.analog['2Q'], 1)
  assert.equal(x.analog['2Q_N'], 0)
  console.log('74HC74: positive-edge latch and independent asynchronous preset and clear')
}
{
  const x = bare('cd4017-dip16')
  for (let i = 1; i <= 10; i++) {
    x.input('CLK', 5)
    assert.equal(x.analog['Q' + i % 10], 5)
    assert.equal(x.analog.CO, i % 10 < 5 ? 5 : 0)
    x.input('CLK', 0)
  }
  x.input('CE', 5); x.input('CLK', 5)
  assert.equal(x.analog.Q0, 5)
  x.input('CE', 0)
  assert.equal(x.analog.Q1, 5)
  x.input('MR', 5)
  assert.equal(x.analog.Q0, 5)
  console.log('CD4017: full decade, carry, clock inhibit and reset')
}
{
  const parts = [uno, part('mux', 'cd4051-dip16'), part('load', 'resistor-axial', { ohms: 10_000 }), part('select', 'button-6mm')]
  const host = packed(parts, [
    ...pins('mux', { VDD: '5V', VSS: 'GND', VEE: 'GND', INH: 'GND', A: '5V', B: 'GND', C: 'GND', CH1: '@select.1.l', COM: '@load.1' }),
    ...pins('select', { '2.l': '5V' }), ...pins('load', { 2: 'GND' }),
  ], { programs: new Map() })
  await host.start()
  await host.run(2 * ms)
  assert.equal(gpio(host, 'mux', 'COM'), 0)
  host.press('select', 'cap', true)
  near(node(host, 'mux', 'COM'), 5 * 10_000 / 10_470, 0.02)
  await host.end()
  const x = bare('cd4051-dip16', { A: 5, C: 5 })
  assert.equal(x.changes.CH5.closed, true)
  x.input('INH', 5)
  assert.equal(x.changes.CH5.closed, false)
  console.log('CD4051: physical channel resistance, address and inhibit')
}
{
  const x = bare('cd4511-dip16', { LT: 5, BL: 5 })
  const segments = () => [...'abcdefg'].filter((name) => x.analog[name] > 2.5).join('')
  assert.equal(segments(), 'abcdef')
  x.input('A', 5); x.input('LE', 5); x.input('A', 0)
  assert.equal(segments(), 'bc')
  x.input('BL', 0)
  assert.equal(segments(), '')
  x.input('LT', 0)
  assert.equal(segments(), 'abcdefg')
  x.input('LT', 5); x.input('BL', 5); x.input('LE', 0); x.input('B', 5); x.input('D', 5)
  assert.equal(segments(), '')
  x.input('D', 0); x.input('C', 5)
  assert.equal(segments(), 'cdefg')
  x.input('C', 0); x.input('B', 0); x.input('D', 5); x.input('A', 5)
  assert.equal(segments(), 'abcfg')
  console.log('CD4511: BCD decode, held latch, blank, lamp test and invalid digit')
}
{
  const x = bare('lm393-dip8', { '1IN+': 1, '1IN-': 2 })
  assert.equal(x.analog['1OUT'], 0)
  x.input('1IN+', 2.1)
  assert.equal(x.analog['1OUT'], null)
  assert.equal(x.analog['2OUT'], null)
  console.log('LM393: comparator sinks below reference and releases above it')
}
{
  const parts = [uno, part('amp', 'lm358-dip8'), part('upper', 'resistor-axial', { ohms: 15_000 }), part('lower', 'resistor-axial', { ohms: 10_000 })]
  const host = packed(parts, [
    ...powered('amp', { '1IN-': '@amp.1OUT', '1IN+': '@upper.2' }),
    ...pins('upper', { 1: '5V', 2: '@lower.1' }), ...pins('lower', { 2: 'GND' }),
  ], { programs: new Map() })
  await host.start()
  await host.run(12 * ms)
  near(node(host, 'amp', '1OUT'), 2, 0.03)
  await host.end()
  const x = bare('lm741-dip8', { 'V+': 15, 'V-': -15, 'IN+': 1 })
  assert.equal(x.analog.OUT, 13)
  x.input('IN-', 2)
  assert.equal(x.analog.OUT, -13)
  x.input('V-', 0)
  assert.equal(x.analog.OUT, null)
  console.log('LM358 and LM741: negative-feedback follower and split-supply saturation')
}

for (const [id, key, pin, low, high, rises] of [
  ['ldr-module', 'light', 'AO', 1, 1000, true],
  ['soil-resistive-yl69', 'moisture', 'AO', 10, 90, false],
  ['water-level-sensor', 'level', 'S', 0, 40, true],
  ['rain-sensor-yl83', 'wetness', 'AO', 10, 90, false],
  ['mq2-module', 'gas', 'AO', 300, 10_000, true],
  ['mq135-module', 'gas', 'AO', 10, 300, true],
  ['flame-sensor-module', 'infrared', 'AO', 10, 90, false],
  ['sound-sensor-ky037', 'sound', 'AO', 10, 90, true],
  ['tcrt5000-line', 'reflectance', 'AO', 10, 90, true],
  ['hall-ky024', 'field', 'AO', -100, 100, true],
  ['ph-sensor-module', 'ph', 'PO', 4, 10, false],
  ['tds-sensor-module', 'tds', 'A', 10, 900, true],
  ['turbidity-module', 'cloudy', 'AO', 0, 3000, false],
]) {
  const x = bare(id)
  assert(partOf.get(id).feels[key])
  x.values[key] = low; x.run.feels(key)
  const first = x.analog[pin]
  x.values[key] = high; x.run.feels(key)
  assert(rises ? x.analog[pin] > first : x.analog[pin] < first)
  x.setPower(false); x.run.tick()
  assert.equal(x.analog[pin], null)
  console.log(id + ': analog calibration direction and power-off output')
}
{
  const x = bare('line-sensor-5ch')
  assert.equal(x.analog.OUT3, 0)
  x.values.line = 2; x.run.feels('line')
  assert.equal(x.analog.OUT3, null)
  assert.equal(x.analog.OUT5, 0)
  x.setPower(false); x.run.tick()
  assert.equal(x.analog.OUT5, null)
  console.log('line-sensor-5ch: five open-collector reflectance channels')
}
{
  const x = bare('vibration-sw420')
  assert.equal(x.analog.DO, 1)
  x.values.vibration = 100; x.run.feels('vibration')
  assert.equal(x.analog.DO, 0)
  console.log('SW-420: comparator output changes under vibration')
}
for (const [id, key, value, closed] of [['tilt-sw520d', 'tilted', '1', false], ['reed-switch', 'magnet', 100, true]]) {
  const x = bare(id)
  x.values[key] = value; x.run.feels(key)
  assert.equal(x.changes.contact.closed, closed)
  console.log(id + ': passive contacts follow position')
}
