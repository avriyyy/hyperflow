import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import './ts.mjs'

const { Host } = await import('../../src/kinds/circuit/sim/host.ts')
const { avr } = await import('../../src/kinds/circuit/sim/avr.ts')
const { volt } = await import('../../src/kinds/circuit/sim/volt.ts')
const { core } = await import('../../src/kinds/circuit/sim/parts/core.ts')
const { power } = await import('../../src/kinds/circuit/sim/parts/power.ts')

const near = (actual, expected, tolerance, name) =>
  assert(Math.abs(actual - expected) <= tolerance, `${name}: got ${actual}, expected ${expected} ± ${tolerance}`)
const s = (id, a, b, volts, ohms = 0.01) => ({ id, is: 'source', a, b, volts, ohms })
const r = (id, a, b, ohms) => ({ id, is: 'resistor', a, b, ohms })
const inside = (part, set = {}) => power[part].inside((name) => set[name], () => undefined)
function solve(part, other, set) {
  const sim = volt([...inside(part, set), ...other, r('reference', other[0].b, '0', 1e8)])
  sim.solve(0)
  return sim
}

for (const [part, v, ohms] of [
  ['battery-18650-holder-2', 7.4, 0.16], ['battery-18650', 3.7, 0.06], ['battery-9v', 9, 2],
  ['battery-aa-holder-2', 3, 0.5], ['battery-aa-holder-4', 6, 1],
  ['battery-coin-cr2032', 3, 20], ['battery-lipo', 3.7, 0.08], ['power-adapter-12v', 12, 0.25],
  ['solar-panel-6v', 7.2, 12], ['solar-panel-20w', 22, 4], ['usb-5v-supply', 5, 0.2],
]) {
  const [a, b] = part === 'usb-5v-supply' ? ['VBUS', 'GND'] : ['+', '-']
  const sim = solve(part, [r('load', a, b, 10)])
  near(sim.amps('load'), v / (10 + ohms), 1e-8, part)
}
console.log('Eleven sources sag by I × internal resistance under a 10 Ω load.')

for (const part of ['capacitor-ceramic', 'capacitor-film']) {
  const sim = solve(part, [s('s', 'v', '2', 5, 1), r('r', 'v', '1', 9999)], { capacitance: 100 })
  for (let i = 0; i < 100; i++) sim.solve(10_000)
  near(sim.amps('r') * 10_000, 5 / Math.E, 0.02, part)
}
{
  const sim = solve('inductor', [s('s', '1', '2', 1, 0.8)], { inductance: 1000 })
  for (let i = 0; i < 100; i++) sim.solve(10_000)
  near(sim.amps('l'), 1 - 1 / Math.E, 0.005, 'RL current at one time constant')
}
console.log('Ceramic and film capacitors follow the RC curve and the inductor follows the RL curve.')

for (const [part, v, vf, current] of [['diode-1n4148', 1.72, 0.72, 0.01], ['schottky-1n5819', 1.45, 0.45, 0.5]]) {
  const sim = solve(part, [s('s', 's', 'K', v, 0.01), r('r', 's', 'A', 1 / current - 0.01)])
  near(sim.amps('d'), current, 1e-7, part)
  near(sim.volts('A') - sim.volts('K'), vf, 1e-7, part)
  sim.set('s', { volts: -v })
  sim.solve(0)
  near(sim.amps('d'), 0, part === 'schottky-1n5819' ? 0.0001 : 0.000001, part + ' reverse')
}
{
  const sim = solve('zener-diode', [s('s', 's', 'A', 7.3, 10), r('r', 's', 'K', 100)], { volts: 5.1 })
  near(sim.amps('d'), -0.02, 1e-8, '5.1 V zener')
}
{
  const sim = solve('bridge-rectifier', [s('s', 'AC1', 'AC2', 6, 0.2), r('r', '+', '-', 460)])
  for (const volts of [6, -6]) {
    sim.set('s', { volts })
    sim.solve(0)
    near(sim.amps('r'), 0.01, 0.00001, 'bridge load')
  }
}
{
  const sim = solve('varistor', [s('s', 's', '2', 30, 1), r('r', 's', '1', 9299)], { volts: 20 })
  for (const volts of [30, -30]) {
    sim.set('s', { volts })
    sim.solve(0)
    near(sim.amps('r'), Math.sign(volts) * 0.001, 1e-7, 'varistor clamps both polarities')
  }
}
console.log('Signal diode, Schottky, Zener, bridge and varistor match their reference currents.')

for (const [part, gate, gateOff, ohms, sign] of [
  ['mosfet-2n7000', 5, 0, 3, 1], ['mosfet-irlz44n', 5, 0, 0.035, 1], ['mosfet-p-irf9540', -10, 0, 0.2, -1],
]) {
  const sim = solve(part, [s('s', 'v', 'S', 5 * sign), s('g', 'G', 'S', gate), r('load', 'v', 'D', 100)])
  near(sim.amps('q'), sign * 5 / (100.01 + ohms), 1e-6, part)
  sim.set('g', { volts: gateOff })
  sim.solve(0)
  near(sim.amps('q'), 0, 1e-7, part + ' off')
}
{
  const sim = solve('transistor-pnp-to92', [s('s', 'v', 'E', -5), r('base', 'v', 'B', 1000), r('load', 'C', 'v', 100)])
  near(sim.amps('load'), 0.048, 0.002, 'PNP saturation')
}
{
  const sim = solve('darlington-tip120', [s('s', 'v', 'E', 5), r('base', 'v', 'B', 470), r('load', 'v', 'C', 100)])
  assert(sim.amps('load') > 0.035 && sim.amps('load') < 0.05, 'Darlington saturation: ' + sim.amps('load'))
}
{
  const sim = solve('resistor-network-8', [s('s', 'COM', '0', 5), ...Array.from({ length: 8 }, (_, i) => r('load' + i, 'R' + (i + 1), '0', 10_000))])
  for (let i = 0; i < 8; i++) near(sim.amps('load' + i), 0.00025, 1e-8, 'independent resistor')
}
console.log('MOSFETs, PNP, Darlington and all eight resistor-network branches carry the expected current.')

const part = (id, name, set) => ({ id, type: 'part', part: name, set })
let wireId = 0
const wire = (a, b) => ({ id: 'w' + ++wireId, type: 'wire', a, b })
const connect = (pin, ...others) => others.map((other) => wire(pin, other))
const ohms = (id, value) => part(id, 'resistor-axial', { ohms: value })
async function circuit(items, folder, extra = {}) {
  let sim, serial = ''
  const host = new Host({
    items: new Map(items.map((item) => [item.id, item])),
    programs: new Map(folder ? [['uno', { folder, fqbn: 'arduino:avr:uno' }]] : []),
    models: { ...core, ...power, ...extra },
    volt(elements) { return sim = volt(elements) },
    chips: { avr },
    serial: (_board, byte) => { serial += String.fromCharCode(byte) },
  })
  await host.start()
  const voltage = (pin) => {
    const at = pin.indexOf('.')
    return sim.volts(host.net(pin.slice(0, at), pin.slice(at + 1))) ?? 0
  }
  return {
    host,
    voltage,
    amps: (id) => sim.amps(id),
    go: (ms) => host.run(host.now + ms * 1e6),
    shown: (id) => host.shown.get(id) ?? {},
    serial: () => serial,
  }
}

{
  const c = await circuit([
    part('strong', 'battery-aa-holder-4'), part('weak', 'battery-9v'), part('motor', 'motor-dc-130'), part('pump', 'motor-dc-130'),
    wire('strong.+', 'motor.+'), wire('strong.-', 'motor.-'), wire('weak.+', 'pump.+'), wire('weak.-', 'pump.-'),
  ])
  near(c.amps('motor/winding'), 6 / 7, 0.001, 'motor startup')
  near(c.voltage('strong.+') - c.voltage('strong.-'), 36 / 7, 0.001, 'loaded 4×AA rail')
  near(c.amps('pump/winding'), 9 / 8, 0.001, 'PP3 startup')
  await c.go(500)
  near(c.amps('motor/winding'), 0.15 / (1 + 0.15 / 6), 0.003, 'motor running')
  near(c.shown('motor').spin, 195, 2, 'motor speed in turns per second')
  await c.host.end()
}
console.log('DC motor draws about 0.86 A at startup and 0.15 A running; the 4×AA rail sags to 5.14 V at startup.')

{
  const c = await circuit([
    part('cell', 'battery-9v'), part('reg', 'lm7805-to220'), part('dead', 'lm7805-to220'), part('buck', 'buck-lm2596'),
    part('boost', 'boost-mt3608'), part('lipo', 'battery-lipo'), part('adj', 'lm317-to220'),
    ohms('load', 100), ohms('deadLoad', 100), ohms('buckLoad', 100), ohms('boostLoad', 100), ohms('top', 240), ohms('bottom', 720),
    ...connect('cell.+', 'reg.INPUT', 'buck.IN+', 'adj.INPUT'),
    ...connect('cell.-', 'reg.GND', 'dead.GND', 'load.2', 'deadLoad.2', 'buck.IN-', 'buckLoad.2', 'bottom.2'),
    wire('reg.OUTPUT', 'load.1'), wire('dead.OUTPUT', 'deadLoad.1'), wire('buck.OUT+', 'buckLoad.1'),
    wire('lipo.+', 'boost.IN+'), ...connect('lipo.-', 'boost.IN-', 'boostLoad.2'), wire('boost.OUT+', 'boostLoad.1'),
    wire('adj.OUTPUT', 'top.1'), ...connect('adj.ADJUST', 'top.2', 'bottom.1'),
  ])
  await c.go(80)
  near(c.voltage('reg.OUTPUT') - c.voltage('reg.GND'), 5 / 1.0015, 0.01, 'loaded 7805')
  near(c.voltage('dead.OUTPUT') - c.voltage('dead.GND'), 0, 0.001, 'unpowered 7805')
  near(c.voltage('buck.OUT+') - c.voltage('buck.OUT-'), 5 / 1.0015, 0.01, 'loaded buck')
  near(c.voltage('boost.OUT+') - c.voltage('boost.OUT-'), 5 / 1.0015, 0.01, 'loaded boost')
  near(c.voltage('adj.OUTPUT') - c.voltage('cell.-'), 1.25 * (1 + 720 / 240), 0.04, 'LM317 divider')
  assert(c.amps('reg/in') > 0.05 && c.amps('buck/in') < c.amps('reg/in'))
  await c.host.end()
}
console.log('Loaded 7805, buck and boost settle near 4.99 V; the LM317 divider sets 5 V.')

{
  const c = await circuit([
    part('usb', 'usb-5v-supply'), part('fuse', 'fuse-glass', { amps: 0.2 }), ohms('short', 1),
    wire('usb.VBUS', 'fuse.1'), wire('fuse.2', 'short.1'), wire('short.2', 'usb.GND'),
    part('opto', 'optocoupler-pc817'), part('isolated', 'battery-aa-holder-2'),
    ohms('led', 470), ohms('collector', 1000),
    wire('usb.VBUS', 'led.1'), wire('led.2', 'opto.A'), wire('opto.K', 'usb.GND'),
    wire('isolated.+', 'collector.1'), wire('collector.2', 'opto.C'), wire('opto.E', 'isolated.-'),
  ])
  near(c.amps('fuse/fuse'), 5 / 1.25, 0.01, 'fuse current')
  await c.go(25)
  assert.match(c.shown('fuse').broken, /Fuse opened/)
  near(c.amps('fuse/fuse'), 0, 1e-7, 'open fuse')
  near(c.amps('opto/collector'), (3 - 0.2) / 1000, 0.0003, 'PC817 isolated output')
  await c.host.end()
}
console.log('The overcurrent fuse opens and the PC817 sinks current from a separate battery.')

for (const [id, ohms, type] of [
  ['motor-gear-n20', 6 / 0.65, 'source'], ['motor-tt-gearbox', 6, 'source'], ['fan-dc-40', 5 / 0.26, 'source'],
  ['pump-mini-5v', 5 / 0.35, 'source'], ['pump-12v', 6, 'source'], ['vibration-motor', 3 / 0.13, 'source'],
  ['solenoid-lock-12v', 12, 'inductor'], ['solenoid-valve-12v', 24, 'inductor'], ['heater-pad', 7.2, 'resistor'],
  ['peltier-tec1', 2, 'resistor'], ['speaker-8ohm', 8, 'resistor'],
]) {
  const sim = solve(id, [s('s', '+', '-', 3, 0.1)])
  if (type === 'inductor') for (let i = 0; i < 100; i++) sim.solve(1e6)
  near(-sim.amps('s'), 3 / (ohms + 0.1), 0.001, id)
}
console.log('Motor windings, both solenoids, heater, Peltier tile and speaker match their DC load currents.')

{
  const c = await circuit([
    part('source', 'power-adapter-12v'), part('reg', 'lm7812-to220'), part('low', 'ams1117-module'),
    part('buck', 'buck-mp1584'), part('boost', 'buck-boost-xl6009'), part('panel', 'solar-panel-20w'),
    ohms('regLoad', 120), ohms('lowLoad', 100), ohms('buckLoad', 100), ohms('boostLoad', 120),
    wire('panel.+', 'reg.INPUT'), ...connect('panel.-', 'reg.GND', 'regLoad.2'), wire('reg.OUTPUT', 'regLoad.1'),
    ...connect('source.+', 'low.VIN', 'buck.IN+', 'boost.IN+'),
    ...connect('source.-', 'low.GND', 'buck.IN-', 'boost.IN-', 'lowLoad.2', 'buckLoad.2', 'boostLoad.2'),
    wire('low.VOUT', 'lowLoad.1'), wire('buck.OUT+', 'buckLoad.1'), wire('boost.OUT+', 'boostLoad.1'),
  ])
  await c.go(40)
  near(c.voltage('reg.OUTPUT') - c.voltage('reg.GND'), 12 / 1.00125, 0.02, 'loaded 7812')
  near(c.voltage('low.VOUT') - c.voltage('low.GND'), 3.3 / 1.0015, 0.02, 'loaded AMS1117')
  near(c.voltage('buck.OUT+') - c.voltage('buck.OUT-'), 5 / 1.0015, 0.02, 'loaded MP1584')
  near(c.voltage('boost.OUT+') - c.voltage('boost.OUT-'), 12 / 1.00125, 0.02, 'loaded XL6009')
  await c.host.end()
}
console.log('7812, AMS1117, MP1584 and XL6009 produce their nominal voltages under load.')

{
  const c = await circuit([
    part('mains', 'power-adapter-12v'), part('lamp', 'lamp-220v'), part('psu', 'power-supply-12v-psu'),
    part('esc', 'bldc-motor-esc'), part('escOff', 'bldc-motor-esc'), ohms('becLoad', 50), ohms('becOff', 50),
    part('hilink', 'hi-link-5v'), ohms('psuLoad', 120), ohms('hlLoad', 100),
    ...connect('mains.+', 'lamp.L', 'psu.L', 'hilink.AC1'), ...connect('mains.-', 'lamp.N', 'psu.N', 'hilink.AC2'),
    wire('psu.+V', 'psuLoad.1'), wire('psu.-V', 'psuLoad.2'), wire('hilink.+VO', 'hlLoad.1'), wire('hilink.-VO', 'hlLoad.2'),
    wire('psu.+V', 'esc.BAT+'), wire('psu.-V', 'esc.BAT-'), wire('esc.VCC', 'becLoad.1'), wire('esc.GND', 'becLoad.2'),
    wire('escOff.VCC', 'becOff.1'), wire('escOff.GND', 'becOff.2'),
  ], undefined, { 'power-adapter-12v': { inside: () => [s('supply', '+', '-', 220)] } })
  await c.go(5)
  near(c.amps('lamp/load'), 60 / 220, 0.001, '60 W symbolic lamp')
  assert.equal(c.shown('lamp').light.bulb.on, 1)
  near(c.amps('psuLoad/r'), 12 / 120.12, 0.001, 'PSU DC load')
  near(c.amps('becLoad/r'), 5 / 50.15, 0.001, 'ESC BEC under load')
  near(c.amps('becOff/r'), 0, 0.001, 'ESC BEC without a battery')
  near(c.amps('hlLoad/r'), 5 / 100.3, 0.001, 'Hi-Link DC load')
  await c.host.end()
}
console.log('A symbolic 220 V supply lights the lamp and powers both isolated mains modules; the ESC BEC provides 5 V when powered.')

{
  const c = await circuit([
    part('usb', 'usb-5v-supply'), part('charger', 'charger-tp4056'), part('cell', 'battery-18650'), ohms('load', 100),
    wire('usb.VBUS', 'charger.IN+'), wire('usb.GND', 'charger.IN-'),
    wire('charger.B+', 'cell.+'), wire('charger.B-', 'cell.-'), wire('charger.OUT+', 'load.1'), wire('charger.OUT-', 'load.2'),
    part('bms', 'bms-3s'), part('c1', 'battery-18650'), part('c2', 'battery-18650'), part('c3', 'battery-18650'), ohms('pack', 100),
    wire('c1.-', 'bms.B-'), ...connect('c1.+', 'c2.-', 'bms.B1'), ...connect('c2.+', 'c3.-', 'bms.B2'),
    wire('c3.+', 'bms.B+'), wire('bms.P+', 'pack.1'), wire('bms.P-', 'pack.2'),
    part('dead', 'bms-3s'), ohms('protected', 100), wire('c1.-', 'dead.B-'), wire('c1.+', 'dead.B+'),
    wire('dead.P+', 'protected.1'), wire('dead.P-', 'protected.2'),
    part('sun', 'solar-panel-20w'), part('controller', 'charge-controller-pwm'), part('battery', 'power-adapter-12v'),
    ohms('solarLoad', 120), wire('sun.+', 'controller.PV+'), wire('sun.-', 'controller.PV-'),
    wire('battery.+', 'controller.BAT+'), wire('battery.-', 'controller.BAT-'),
    wire('controller.LOAD+', 'solarLoad.1'), wire('controller.LOAD-', 'solarLoad.2'),
  ])
  await c.go(20)
  assert(c.amps('cell/supply') > 0.4, 'TP4056 charges the cell')
  near(c.amps('load/r'), 0.037, 0.003, 'TP4056 battery supplies its output')
  near(c.amps('pack/r'), 11.1 / 100.23, 0.001, '3S pack load')
  near(c.amps('protected/r'), 0, 0.00001, 'BMS rejects a missing cell stack')
  near(c.amps('solarLoad/r'), 0.104, 0.006, 'solar controller load output')
  assert(c.amps('battery/supply') > 1, 'solar controller passes panel current to battery')
  await c.host.end()
}
console.log('TP4056 charges while supplying its output, BMS enables a valid 3S pack, and the solar controller connects panel and load.')

const fixtures = join(import.meta.dirname, 'fixtures/circuit/run')
const sketchDir = join(fixtures, 'driver-proof')
const compiled = join(sketchDir, 'out')
if (process.argv.includes('--build')) {
  const cache = join(homedir(), '.cache/hf-circuits')
  const buildDir = join(cache, 'build/power-driver-proof')
  execFileSync('flock', ['/tmp/hyperflow-heavy.lock', 'nice', 'arduino-cli', 'compile', '-b', 'arduino:avr:uno', '--build-path', buildDir, sketchDir], {
    env: { ...process.env, ARDUINO_DIRECTORIES_USER: join(cache, 'user') },
    stdio: 'inherit',
  })
  mkdirSync(compiled, { recursive: true })
  for (const ext of ['hex', 'elf']) cpSync(join(buildDir, 'driver-proof.ino.' + ext), join(compiled, 'driver-proof.ino.' + ext))
}

{
  const items = [
    part('uno', 'arduino-uno-r3'), part('usb', 'usb-5v-supply'), part('adapter', 'power-adapter-12v'),
    part('servo', 'servo-mg996r'), part('digipot', 'potentiometer-digital-x9c'), part('buzz', 'buzzer-module'), part('laser', 'laser-ky008'),
    part('mos', 'mosfet-module-irf520'), ohms('mosLoad', 100), part('ssr', 'ssr-25da'), part('g3mb', 'ssr-module-g3mb'),
    ohms('ssrLoad', 100), ohms('g3mbLoad', 100),
    ...connect('uno.GND', 'usb.GND', 'adapter.-', 'servo.GND', 'digipot.GND', 'digipot.VL', 'buzz.GND', 'laser.-', 'mos.GND', 'ssr.4', 'g3mb.DC-', 'ssrLoad.2', 'g3mbLoad.2'),
    ...connect('usb.VBUS', 'servo.VCC', 'digipot.VCC', 'digipot.VH', 'buzz.VCC', 'laser.+', 'mos.VCC', 'mos.VIN', 'g3mb.DC+'),
    ...connect('uno.D8', 'buzz.I/O', 'laser.S', 'mos.SIG', 'ssr.3', 'g3mb.CH1'),
    ...connect('uno.D2', 'digipot.U/D'), wire('uno.D3', 'digipot.INC'), wire('uno.D7', 'digipot.CS'),
    wire('uno.D13', 'servo.SIG'), wire('mos.V-', 'mosLoad.1'), wire('mos.V+', 'mosLoad.2'),
    ...connect('adapter.+', 'ssr.1', 'g3mb.AC1'),
    wire('ssr.2', 'ssrLoad.1'), wire('g3mb.AC2', 'g3mbLoad.1'),
  ]
  for (const [id, name, pins] of [
    ['l298', 'l298n-module', ['12V', null, 'ENA', 'IN1', 'IN2', 'OUT1', 'OUT2']],
    ['l293', 'l293d-dip16', ['VCC2', 'VCC1', 'EN1', 'IN1', 'IN2', 'OUT1', 'OUT2']],
    ['tb', 'tb6612-module', ['VM', 'VCC', 'PWMA', 'AIN1', 'AIN2', 'AO1', 'AO2']],
  ]) {
    const [vm, logic, enable, a, b, out1, out2] = pins
    items.push(part(id, name), part(id + 'motor', 'motor-tt-gearbox'),
      wire('adapter.+', id + '.' + vm), wire('uno.GND', id + '.GND'),
      wire('uno.D4', id + '.' + enable), wire('uno.D5', id + '.' + a), wire('uno.D6', id + '.' + b),
      wire(id + '.' + out1, id + 'motor.+'), wire(id + '.' + out2, id + 'motor.-'))
    if (logic) items.push(wire('usb.VBUS', id + '.' + logic))
    if (id === 'tb') items.push(wire('usb.VBUS', 'tb.STBY'))
  }
  for (const [id, name, pins] of [
    ['allegro', 'a4988-module', ['VMOT', 'VDD', '1A', '1B', '2A', '2B']],
    ['ti', 'drv8825-module', ['VMOT', null, 'A1', 'A2', 'B1', 'B2']],
    ['trinamic', 'tmc2209-module', ['VM', 'VIO', 'OA1', 'OA2', 'OB1', 'OB2']],
  ]) {
    const [vm, logic, a1, a2, b1, b2] = pins
    items.push(part(id, name), part(id + 'motor', 'stepper-nema17'),
      wire('adapter.+', id + '.' + vm), wire('uno.GND', id + '.GND'),
      wire('uno.D2', id + '.DIR'), wire('uno.D3', id + '.STEP'),
      wire(id + '.' + a1, id + 'motor.A+'), wire(id + '.' + a2, id + 'motor.A-'),
      wire(id + '.' + b1, id + 'motor.B+'), wire(id + '.' + b2, id + 'motor.B-'))
    if (logic) items.push(wire('usb.VBUS', id + '.' + logic))
    if (id !== 'trinamic') items.push(...connect('usb.VBUS', id + '.SLEEP', id + '.RESET'))
  }
  items.push(part('uln', 'uln2003-module'), part('geared', 'stepper-28byj48'),
    wire('usb.VBUS', 'uln.VCC'), wire('uno.GND', 'uln.GND'), wire('uln.+', 'geared.RED'))
  for (const [i, phase] of ['BLUE', 'PINK', 'YELLOW', 'ORANGE'].entries()) {
    items.push(wire('uno.D' + (i + 9), 'uln.IN' + (i + 1)), wire('uln.' + 'ABCD'[i], 'geared.' + phase))
  }
  for (const channels of [2, 4, 8]) {
    const id = 'relay' + channels
    items.push(part(id, 'relay-' + channels + 'ch-5v'), ohms(id + 'load', 100),
      wire('usb.VBUS', id + '.VCC'), wire('uno.GND', id + '.GND'), wire('uno.D7', id + '.IN1'),
      wire('adapter.+', id + '.COM'), wire(id + '.NO', id + 'load.1'), wire('uno.GND', id + 'load.2'))
    if (channels > 2) items.push(wire('usb.VBUS', id + '.JD-VCC'))
  }
  items.push(part('triac', 'triac-bt136'), ohms('gate', 220), ohms('triacLoad', 100),
    wire('uno.D8', 'gate.1'), wire('gate.2', 'triac.G'), wire('adapter.+', 'triacLoad.1'),
    wire('triacLoad.2', 'triac.MT2'), wire('triac.MT1', 'uno.GND'))
  const c = await circuit(items, compiled)
  await c.go(240)
  assert.match(c.serial(), /forward/)
  for (const b of ['l298', 'l293', 'tb']) assert(c.shown(b + 'motor').spin > 2, b + ' forward: ' + JSON.stringify(c.shown(b + 'motor')))
  for (const id of ['allegro', 'ti']) near(c.shown(id + 'motor').turn, 21.6, 0.2, id + ' 12 full steps')
  near(c.shown('trinamicmotor').turn, 360 - 12 * 1.8 / 8, 0.2, 'TMC2209 12 reverse microsteps')
  near(c.shown('geared').turn, 11 * 360 / 32 / 63.684, 0.2, 'geared stepper')
  near(c.shown('servo').turn, 30, 2, 'Servo library angle')
  near(c.voltage('digipot.VW') / c.voltage('digipot.VH'), 12 / 99, 0.005, 'X9C wiper voltage')
  assert(c.shown('laser').light.laser.on > 0.8)
  assert.equal(c.shown('buzz').sound.hz, 2300)
  assert(c.amps('mosLoad/r') < -0.045)
  assert(c.amps('triacLoad/r') > 0.1)
  for (const id of ['ssr', 'g3mb', 'relay2', 'relay4', 'relay8']) {
    assert.equal(c.shown(id).closed.no, true, id)
    assert(c.amps(id + 'Load/r') > 0.1 || c.amps(id + 'load/r') > 0.1, id + ' contact current')
  }
  assert(c.host.send('uno', 'r'))
  await c.go(440)
  assert.match(c.serial(), /reverse/)
  for (const b of ['l298', 'l293', 'tb']) assert(c.shown(b + 'motor').spin < -2, b + ' reverse')
  for (const id of ['allegro', 'ti', 'trinamic']) near(c.shown(id + 'motor').turn, 0, 0.2, id + ' reversed to origin')
  near(c.shown('servo').turn, 120, 2, 'Servo library next angle')
  assert.equal(c.shown('buzz').sound, undefined)
  assert(c.amps('triacLoad/r') > 0.1, 'TRIAC stays latched after the gate pulse')
  near(c.shown('laser').light.laser.on, 0, 0.01, 'laser off')
  for (const id of ['ssr', 'g3mb', 'relay2', 'relay4', 'relay8']) assert.equal(c.shown(id).closed.no, false, id)
  await c.host.end()
}
console.log('Uno reverses the three H-bridges and STEP/DIR drivers, turns the geared stepper, and moves the servo to 30° then 120°.')
console.log('Uno programs the X9C wiper and switches both SSRs, all relay families, the IRF520, laser and buzzer.')

{
  const c = await circuit([
    part('uno', 'arduino-uno-r3'), part('usb', 'usb-5v-supply'),
    part('mos', 'mosfet-module-irf520'), part('speaker', 'speaker-8ohm'),
    ...connect('uno.GND', 'usb.GND', 'mos.GND'), ...connect('usb.VBUS', 'mos.VCC', 'mos.VIN'),
    wire('uno.D8', 'mos.SIG'), wire('mos.V+', 'speaker.+'), wire('mos.V-', 'speaker.-'),
  ], join(fixtures, 'basics/out'))
  await c.go(180)
  near(c.shown('speaker').sound?.hz, 440, 3, 'speaker pitch')
  assert(c.shown('speaker').sound.level > 0.8)
  await c.host.end()
}
console.log('Uno tone() drives the speaker at 440 Hz through the MOSFET.')
{
  // A transistor to ground follows each edge, and is not taken for a supply.
  const { Host } = await import('../../src/kinds/circuit/sim/host.ts'),
    { models } = await import('../../src/kinds/circuit/sim/parts/index.ts')
  const items = new Map([['gate', 'mosfet-module-irf520'], ['plug', 'power-adapter-12v'], ['heat', 'heater-pad'], ['logic', 'usb-5v-supply']].map(([id, part]) => [id, { id, type: 'part', part }]))
  for (const [n, [a, b]] of [['gate.VIN', 'plug.+'], ['gate.GND', 'plug.-'], ['gate.V+', 'heat.+'], ['gate.V-', 'heat.-'], ['gate.VCC', 'logic.VBUS'], ['logic.GND', 'gate.GND']].entries()) items.set('w' + n, { id: 'w' + n, type: 'wire', a, b })
  const host = new Host({ items, models, volt, chips: {}, programs: new Map() })
  await host.start()
  for (const on of [1, 0, 1, 0]) {
    host.volt.set('drive:gate.SIG', { open: false, volts: on * 5 })
    host.settle(host.of.get(host.net('gate', 'SIG')), host.now)
    near(host.volt.amps('heat/load'), on ? 1.49 : 0, 0.02, 'heater after an edge to ' + on)
  }
  console.log('A MOSFET module follows each edge of its input.')
}
