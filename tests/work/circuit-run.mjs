// Real programs on a simulated Uno with real parts around it: what the person sees has to follow from the wiring and the code.
//   node tests/work/circuit-run.mjs            uses the compiled programs in fixtures/circuit/run
//   node tests/work/circuit-run.mjs --build    compiles them anew with arduino-cli
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import './ts.mjs'
const { Host } = await import('../../src/kinds/circuit/sim/host.ts')
const { avr } = await import('../../src/kinds/circuit/sim/avr.ts')
const { volt } = await import('../../src/kinds/circuit/sim/volt.ts')
const { models } = await import('../../src/kinds/circuit/sim/parts/index.ts')
const at = join(import.meta.dirname, 'fixtures/circuit/run'),
  ms = 1e6
const part = (id, part, more = {}) => ({ id, type: 'part', part, ...more })
let n = 0
const wire = (a, b) => ({ id: 'w' + ++n, type: 'wire', a, b })
export const cases = {
  basics: {
    items: [part('uno', 'arduino-uno-r3'), part('led', 'led-5mm'), part('r', 'resistor-axial'), part('dim', 'led-5mm', { set: { color: 'blue' } }), part('r2', 'resistor-axial'), part('bare', 'led-5mm'), part('b', 'button-6mm'), part('pot', 'potentiometer-10k'), part('servo', 'servo-sg90'), part('buzz', 'buzzer-passive'), part('air', 'dht22'), part('pull', 'resistor-axial', { set: { ohms: 10000 } }), part('eye', 'hc-sr04'), part('relay', 'relay-1ch-5v'),
      wire('uno.D13', 'r.1'), wire('r.2', 'led.A'), wire('led.K', 'uno.GND'), wire('uno.D5', 'r2.1'), wire('r2.2', 'dim.A'), wire('dim.K', 'uno.GND'), wire('uno.D12', 'bare.A'), wire('bare.K', 'uno.GND'),
      wire('uno.D2', 'b.1.l'), wire('b.2.l', 'uno.GND'), wire('pot.VCC', 'uno.5V'), wire('pot.GND', 'uno.GND'), wire('pot.SIG', 'uno.A0'), wire('servo.PWM', 'uno.D10'), wire('servo.V+', 'uno.5V'), wire('servo.GND', 'uno.GND'), wire('buzz.+', 'uno.D8'), wire('buzz.-', 'uno.GND'),
      wire('air.VCC', 'uno.5V'), wire('air.GND', 'uno.GND'), wire('air.DATA', 'uno.D4'), wire('pull.1', 'uno.5V'), wire('pull.2', 'air.DATA'), wire('eye.VCC', 'uno.5V'), wire('eye.GND', 'uno.GND'), wire('eye.TRIG', 'uno.D6'), wire('eye.ECHO', 'uno.D7'), wire('relay.VCC', 'uno.5V'), wire('relay.GND', 'uno.GND'), wire('relay.IN', 'uno.D11')],
  },
}
const cache = join(homedir(), '.cache/hf-circuits')
export async function run(name, items, programs, more = {}) {
  let text = ''
  const said = []
  const host = new Host({ items: new Map(items.map((i) => [i.id, i])), models, volt, chips: { avr, ...more.chips }, programs: new Map(programs), serial: (b, byte) => (text += String.fromCharCode(byte)), said: (s) => said.push(s) })
  await host.start()
  return { host, said, text: () => text, shown: (id) => (host.take(), host.shown.get(id) ?? {}), go: (t) => host.run(host.now + t * ms) }
}
if (process.argv.includes('--build'))
  for (const name of Object.keys(cases)) {
    const build = join(cache, 'build/run-' + name)
    execFileSync('arduino-cli', ['compile', '-b', 'arduino:avr:uno', '--build-path', build, join(at, name)], { stdio: 'inherit', env: { ...process.env, ARDUINO_DIRECTORIES_USER: join(cache, 'user') } })
    mkdirSync(join(at, name, 'out'), { recursive: true })
    cpSync(join(build, name + '.ino.hex'), join(at, name, 'out', name + '.ino.hex'))
    cpSync(join(build, name + '.ino.elf'), join(at, name, 'out', name + '.ino.elf'))
  }
{
  const r = await run('basics', cases.basics.items, [['uno', { folder: join(at, 'basics/out'), fqbn: 'arduino:avr:uno' }]])
  const near = (v, want, by, what) => assert(Math.abs(v - want) <= by, `${what}: ${v}, wanted ${want}`)
  await r.go(300)
  assert.match(r.text(), /ready/)
  const led = r.shown('led')
  assert(led.light.lens.on > 0.6, 'LED on: ' + JSON.stringify(led))
  near(parseFloat(led.label), 13, 2, 'mA of an LED behind 220 ohm')
  const dim = r.shown('dim').light.lens.on
  assert(dim > 0.1 && dim < 0.75 && r.shown('dim').light.lens.color === '#3b7bff', 'a dimmed blue LED: ' + dim)
  assert.match(r.shown('bare').broken ?? '', /Burned out: \d+ mA/)
  near(r.shown('buzz').sound?.hz, 440, 3, 'tone')
  await r.go(1200)
  near(r.shown('servo').turn, 30, 2, 'servo')
  const last = () => Object.fromEntries((r.text().trim().split(/\r?\n/).at(-2) ?? '').split(' ').map((p) => p.split(':')))
  near(+last().pot, 512, 6, 'analogRead in the middle')
  near(+last().t, 26, 0.05, 'temperature')
  near(+last().h, 60, 0.05, 'humidity')
  // pulseIn counts too little while the tone and the servo interrupt it, as on a real board.
  near(+last().cm, 60, 3, 'distance')
  assert.equal(last().b, '1')
  r.host.setFeel('pot', 'turn', 100)
  r.host.setFeel('eye', 'distance', 12)
  r.host.setFeel('air', 'temperature', -4.5)
  r.host.press('b', 'cap', true)
  await r.go(5200)
  near(+last().pot, 1023, 2, 'analogRead turned up')
  near(+last().cm, 12, 1, 'distance changed')
  near(+last().t, -4.5, 0.05, 'below zero')
  assert.equal(last().b, '0')
  assert.deepEqual(r.shown('relay').closed, { no: true, nc: false }, 'the button switches the relay')
  r.host.press('b', 'cap', false)
  await r.go(600)
  assert.deepEqual(r.shown('relay').closed, { no: false, nc: true })
  assert(r.host.send('uno', 'servo 120\n'))
  await r.go(900)
  near(r.shown('servo').turn, 120, 2, 'servo told over serial')
  const t = performance.now()
  await r.go(2000)
  const real = 2000 / (performance.now() - t)
  console.log(`Uno with ten parts: LED, PWM, burned LED, tone, servo, analog, DHT22, HC-SR04, button, relay, serial. ${real.toFixed(1)}x real time`)
  assert(real > 0.5, 'far too slow')
  await r.host.end()
}
