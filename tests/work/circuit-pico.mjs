import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, symlinkSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import './ts.mjs'
const { Host } = await import('../../src/kinds/circuit/sim/host.ts')
const { avr } = await import('../../src/kinds/circuit/sim/avr.ts')
const { pico } = await import('../../src/kinds/circuit/sim/pico.ts')
const { models } = await import('../../src/kinds/circuit/sim/parts/index.ts')
const { volt } = await import('../../src/kinds/circuit/sim/volt.ts')
const root = join(import.meta.dirname, 'fixtures/circuit')
const ms = 1e6
const part = (id, part, set) => ({ id, type: 'part', part, set })
let n = 0
const wire = (a, b) => ({ id: 'w' + ++n, type: 'wire', a, b })
const main = part('main', 'raspberry-pi-pico')
const program = { fqbn: 'rp2040:rp2040:rpipico', folder: join(root, 'run/pico-main/out') }
// Rebuild with flock /tmp/hyperflow-heavy.lock nice node tests/work/circuit-pico.mjs --build
if (process.argv.includes('--build')) {
  const cache = join(homedir(), '.cache/hf-circuits'), work = join(cache, 'work/pico/firmware')
  mkdirSync(work, { recursive: true })
  for (const [name, path] of [['build', 'build/pico-test'], ['user', 'user'], ['downloads', 'downloads-pico']]) {
    mkdirSync(join(cache, path), { recursive: true })
    if (!existsSync(join(work, name))) symlinkSync(join(cache, path), join(work, name), 'dir')
  }
  process.env.HYPERFLOW_FIRMWARE = work
  process.env.ARDUINO_DIRECTORIES_DATA = join(cache, 'data-pico')
  process.env.ARDUINO_DIRECTORIES_DOWNLOADS = join(cache, 'downloads-pico')
  process.env.ARDUINO_DIRECTORIES_USER = join(cache, 'user')
  const { needs } = await import('../../src/server/firmware.ts')
  const { programs } = await import('../../src/server/circuit-run.ts')
  assert.deepEqual(await needs(program.fqbn, 'pico', true), [])
  const text = readFileSync(join(root, 'run/pico-main/pico-main.ino'), 'utf8')
  const code = { id: 'code', type: 'code', for: 'main', name: 'main.ino', text }
  const result = await programs('pico-test', new Map([['main', main], ['code', code]]), () => {}, (_, status) => {
    if (status.troubles.length) console.log(status.log)
  }, new AbortController().signal)
  const { folder } = result.get('main')
  const file = readdirSync(folder).find(name => name.endsWith('.bin'))
  mkdirSync(program.folder, { recursive: true })
  copyFileSync(join(folder, file), join(program.folder, 'pico-main.ino.bin'))
}
const uno = name => ({ fqbn: 'arduino:avr:uno', folder: join(root, name) })
async function check(title, items, programs, proof) {
  let text = ''
  const start = performance.now()
  const host = new Host({
    items: new Map(items.map(item => [item.id, item])), models, volt, chips: { avr, pico },
    programs: new Map(Object.entries(programs)),
    serial(id, byte) { if (id === 'main') text += String.fromCharCode(byte) },
    said({ what, text }) { if (what === 'crash') assert.fail(text) },
  })
  try {
    await host.start()
    await proof(host, () => text)
    console.log(title, (host.now / ms / (performance.now() - start)).toFixed(2) + '× real time including boot')
  } finally {
    await host.end()
  }
}
const led = (id, pin) => [
  part(id, 'led-5mm'), part(id + 'r', 'resistor-axial', { ohms: 220 }),
  wire(pin, id + 'r.1'), wire(id + 'r.2', id + '.A'), wire(id + '.K', 'main.GND'),
]
await check('DIP-28 stays off without supply', [
  part('main', 'atmega328p-dip28'), ...led('led', 'main.PB5'),
], { main: uno('avr/blink') }, async host => {
  await host.run(20 * ms)
  assert(!host.boards.get('main').chip)
})
await check('Powered DIP-28 PB5 blink', [
  part('main', 'atmega328p-dip28'), part('supply', 'arduino-uno-r3'),
  wire('main.VCC', 'supply.5V'), wire('main.AVCC', 'supply.5V'), wire('main.GND', 'supply.GND'),
  ...led('led', 'main.PB5'),
], { main: uno('avr/blink') }, async host => {
  for (const [time, on] of [[100, true], [1100, false], [2100, true]]) {
    await host.run((time - 50) * ms)
    host.take()
    await host.run(time * ms)
    host.take()
    assert.equal(host.shown.get('led').light.lens.on > 0.5, on)
  }
})

const gpio = (from, pin) => wire(from, 'main.GP' + pin)
const supply = id => [wire(id + '.VCC', 'main.3V3'), wire(id + '.GND', 'main.GND')]
await check('Pico LEDs, PWM, button, ADC, DHT22, servo, SSD1306 and USB CDC', [
  main, ...led('led', 'main.GP2'), ...led('dim', 'main.GP3'),
  part('button', 'button-6mm'), gpio('button.1.l', 6), wire('button.2.l', 'main.GND'),
  part('pot', 'potentiometer-10k'), ...supply('pot'), gpio('pot.SIG', 26),
  part('air', 'dht22'), ...supply('air'), gpio('air.DATA', 7),
  part('pull', 'resistor-axial', { ohms: 10000 }), wire('pull.1', 'main.3V3'), wire('pull.2', 'air.DATA'),
  part('servo', 'servo-sg90'), wire('servo.V+', 'main.VBUS'), wire('servo.GND', 'main.GND'), gpio('servo.PWM', 10),
  part('oled', 'oled-ssd1306-091'), ...supply('oled'), gpio('oled.SDA', 4), gpio('oled.SCL', 5),
], { main: program }, async (host, text) => {
  await host.run(180 * ms)
  host.take()
  assert.match(text(), /b=1 adc=20\d\d t=26 rh=60/)
  const bright = host.shown.get('led').light.lens.on, dim = host.shown.get('dim').light.lens.on
  assert(bright > 0.3 && dim > 0.05 && dim < bright * 0.85, JSON.stringify({ bright, dim }))
  assert(Math.abs(host.shown.get('servo').turn - 122) < 4)
  const { mono, w } = host.shown.get('oled').screen
  assert(mono[32 * w - 1] && mono[25 * w - 1] && mono.filter(Boolean).length === 2)
  host.press('button', 'cap', true)
  host.setFeel('pot', 'turn', 100)
  assert(host.send('main', 'X'))
  await host.run(235 * ms)
  assert.match(text(), /usb=X/)
  assert.match(text(), /b=0 adc=409[45]/)
})
await check('Pico and Uno GPIO and UART', [
  main, part('uno', 'arduino-uno-r3'), wire('main.GND', 'uno.GND'),
  gpio('uno.D11', 6), gpio('uno.D1', 1), gpio('uno.D0', 0),
], { main: program, uno: uno('run/basics/out') }, async (host, text) => {
  await host.run(150 * ms)
  assert.match(text(), /b=0/)
  assert.match(text(), /uno=p/)
  assert(!text().includes('Q'), 'UART TX leaked into the USB console')
})

const sent = [], edges = [], pwm = []
const chip = await pico(program, main, {
  pad(io, state, at) { if (io === '10' && state.does === 'out') edges.push([state.level, at]) },
  pwm(io, duty, hz) { if (io === '3') pwm.push([duty, hz]) },
  sent(io, byte, baud) { sent.push({ io, byte, baud }) },
  i2c() {},
  spi(pins, byte) {
    assert.deepEqual(pins, { sck: '18', mosi: '19', miso: '16' })
    assert.equal(byte, 0x53)
    return 77
  },
  said(_, text) { assert.fail(text) },
})
const output = io => Buffer.from(sent.filter(s => s.io === io).map(s => s.byte)).toString()
chip.watch(new Set(['10']))
chip.run(15 * ms)
assert.equal(output('0'), 'Q\n')
assert.equal(output('8'), 'Z')
assert(chip.receive('9', 82))
assert(chip.receive('1', 65))
chip.run(95 * ms)
assert.match(output('usb'), /^spi=77\n/)
assert.match(output('usb'), /uart1=R/)
assert.match(output('usb'), /uno=A/)
assert(chip.idle > 0 && chip.idle < 1)
assert(pwm.some(([duty, hz]) => Math.abs(duty - 0.25) < 0.01 && Math.abs(hz - 1000) < 2))
const first = edges.findIndex(([level]) => level === 1)
assert(Math.abs(edges[first + 1][1] - edges[first][1] - 1800000) < 10)
assert(Math.abs(edges[first + 2][1] - edges[first][1] - 20000000) < 10)
const before = chip.now
chip.reset()
assert.equal(chip.now, before)
chip.run(before + 20 * ms)
assert.equal(output('8'), 'ZZ')
chip.end()
console.log('Pico SPI reply, absent I2C device, both UARTs, PWM timing, sleep and reset')
