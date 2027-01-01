import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import './ts.mjs'

const cache = join(homedir(), '.cache/hf-circuits')
const work = join(cache, 'work/boards')
const fixtures = join(import.meta.dirname, 'fixtures/circuit/run')
const fqbn = 'esp32:esp32:esp32doit-devkit-v1'
const boards = ['main', 'peer', 'uno']
process.env.HYPERFLOW_ESP_EMU ??= join(cache, 'emu')
if (process.argv.includes('--build') && !process.argv.includes('--locked')) {
  execFileSync('flock', ['/tmp/hyperflow-heavy.lock', 'nice', process.execPath, import.meta.filename, ...process.argv.slice(2), '--locked'], { stdio: 'inherit' })
  process.exit(0)
}
if (process.argv.includes('--build')) {
  process.env.HYPERFLOW_FIRMWARE = cache
  process.env.ARDUINO_DIRECTORIES_USER = join(cache, 'user')
}

const { programs, sketchWifi } = await import('../../src/server/circuit-run.ts')
const { avr } = await import('../../src/kinds/circuit/sim/avr.ts')
const { Host } = await import('../../src/kinds/circuit/sim/host.ts')
const { esp } = await import('../../src/kinds/circuit/sim/esp.ts')
const { models } = await import('../../src/kinds/circuit/sim/parts/index.ts')
const { volt } = await import('../../src/kinds/circuit/sim/volt.ts')
const { ms } = await import('../../src/kinds/circuit/sim/types.ts')

const part = (id, part, set) => ({ id, type: 'part', part, set })
const board = (id) => part(id, id === 'uno' ? 'arduino-uno-r3' : 'esp32-devkit-v1')
const code = (id, name = 'boards-' + id) => {
  const file = name + '.ino'
  return { id: 'code-' + id, type: 'code', for: id, name: file, text: readFileSync(join(fixtures, name, file), 'utf8') }
}
const map = (items) => new Map(items.map((item) => [item.id, item]))
let n = 0
const wire = (a, b) => ({ id: 'w' + ++n, type: 'wire', a, b })

const source = code('main')
assert.deepEqual(sketchWifi([source]), { ssid: 'CircuitBench', password: 'board-test' })
assert.deepEqual(sketchWifi([{ text: 'WiFi.begin("a//b", "a\\\"b");' }]), { ssid: 'a//b', password: 'a"b' })
assert.deepEqual(sketchWifi([
  { text: '// WiFi.begin("ignored", "wrong");\nSerial.println("WiFi.begin(\\\"x\\\")"); WiFi.begin(S, P);' },
  { text: '#define S NAME // comment\n#define NAME "bench"\nchar const * const P = "code";' },
]), { ssid: 'bench', password: 'code' })
assert.deepEqual(sketchWifi([{ text: 'WiFi.begin("open");' }]), { ssid: 'open', password: '' })
assert.equal(sketchWifi([{ text: 'WiFi.begin("unused", ask());' }]), undefined)
console.log('WiFi.begin credentials resolve from literals, macros and constant pointers across sketch files')

const firmware = new Map()
if (process.argv.includes('--build')) {
  for (const id of boards) {
    const made = await programs('boards', map([board(id), code(id)]), (text) => console.log(id, text), (_, result) => {
      if (result.troubles.some((trouble) => trouble.level === 'error')) console.error(result.log)
    }, new AbortController().signal)
    assert(made, 'could not build ' + id)
    const program = made.get(id)
    if (id === 'main') assert.deepEqual(program.wifi, sketchWifi([source]))
    const folder = join(work, 'boards-' + id)
    mkdirSync(folder, { recursive: true })
    for (const file of readdirSync(program.folder)) if (/\.(?:merged\.bin|hex|elf)$/.test(file) && (id === 'uno' || file.endsWith('.merged.bin'))) copyFileSync(join(program.folder, file), join(folder, file))
  }
}
for (const id of boards) {
  const folder = join(work, 'boards-' + id)
  const suffix = id === 'uno' ? '.ino.hex' : '.merged.bin'
  if (existsSync(folder) && readdirSync(folder).some((name) => name.endsWith(suffix)))
    firmware.set(id, { fqbn: id === 'uno' ? 'arduino:avr:uno' : fqbn, folder, wifi: id === 'main' ? sketchWifi([source]) : undefined })
}

const report = console.log
console.log = (...args) => { if (!/^\[(esp_emu|cosim)/.test(args[0])) report(...args) }
async function run(name, items, ids, proof) {
  if (!ids.every((id) => firmware.has(id)) || !existsSync(process.env.HYPERFLOW_ESP_EMU)) {
    report('Skipping ' + name + '. Run with --build and set HYPERFLOW_ESP_EMU to the unpacked emulator.')
    return
  }
  const serial = new Map(ids.map((id) => [id, '']))
  const crashes = []
  const start = performance.now()
  const host = new Host({
    items: map(items), models, volt, chips: { avr, esp },
    programs: new Map(ids.map((id) => [id, firmware.get(id)])),
    serial(id, byte) { serial.set(id, serial.get(id) + String.fromCharCode(byte)) },
    said({ what, text }) { if (what === 'crash') crashes.push(text) },
  })
  try {
    await host.start()
    const booted = performance.now()
    const cold = await proof(host, (id = 'main') => serial.get(id))
    const wall = performance.now() - booted
    assert.deepEqual(crashes, [], [...serial.values()].join('\n'))
    report(name + ' ' + (host.now / ms / wall).toFixed(2) + '× real time including sketch boot, ' + Math.round(booted - start) + ' ms Host setup')
    if (cold) report(name + ' ' + cold)
  } finally {
    await host.end()
  }
}

const ground = (to) => wire(to, 'main.GND')
const supply = (to, rail = '3V3') => wire(to, 'main.' + rail)
const gpio = (from, pin) => wire(from, 'main.' + pin)
const parts = [
  part('led', 'led-5mm'), part('r', 'resistor-axial'), part('dim', 'led-5mm'), part('r2', 'resistor-axial'),
  part('button', 'button-6mm'), part('pot', 'potentiometer-10k'),
  part('air', 'dht22'), part('pull', 'resistor-axial', { ohms: 10000 }),
  part('servo', 'servo-sg90'), part('oled', 'oled-ssd1306-091'),
  gpio('r.1', 'D25'), wire('r.2', 'led.A'), ground('led.K'),
  gpio('r2.1', 'D26'), wire('r2.2', 'dim.A'), ground('dim.K'),
  gpio('button.1.l', 'D13'), ground('button.2.l'),
  supply('pot.VCC'), ground('pot.GND'), gpio('pot.SIG', 'D34'),
  supply('air.VCC'), ground('air.GND'), gpio('air.DATA', 'D27'), supply('pull.1'), wire('pull.2', 'air.DATA'),
  supply('servo.V+', 'VIN'), ground('servo.GND'), gpio('servo.PWM', 'D18'),
  supply('oled.VCC'), ground('oled.GND'), gpio('oled.SDA', 'D21'), gpio('oled.SCL', 'D22'),
]
await run('ESP32 parts', [board('main'), ...parts], ['main'], async (host, text) => {
  await host.run(750 * ms)
  assert.match(text(), /main b=1 adc=(17\d\d|18\d\d|19\d\d|20\d\d) t=26\.0 rh=60\.0 level=0/)
  host.take()
  const bright = host.shown.get('led').light.lens.on, dim = host.shown.get('dim').light.lens.on
  assert(bright > 0.4 && dim > 0.1 && dim < bright * 0.85, JSON.stringify({ bright, dim }))
  const turn = host.shown.get('servo')?.turn
  assert(Math.abs(turn - 122) < 4, 'servo was ' + turn + '°')
  const { mono, w, h } = host.shown.get('oled').screen
  assert.equal(mono.filter(Boolean).length, 2)
  assert.equal(w, 128)
  assert.equal(h, 32)
  assert(mono[17 * w + 31] && mono[18 * w + 32])
  host.press('button', 'cap', true)
  host.setFeel('pot', 'turn', 100)
  const warm = performance.now()
  await host.run(1050 * ms)
  assert.match(text(), /main b=0 adc=4095/)
  host.press('button', 'cap', false)
  await host.run(1200 * ms)
  assert.match(text().trim().split('\n').at(-1), /main b=1 adc=4095/)
  return 'proved GPIO, dimmed LED, button, ADC, DHT22, servo, SSD1306 and Serial at ' + (450 / (performance.now() - warm)).toFixed(2) + '× real time after boot'
})

await run('two ESP32s', [
  board('main'), board('peer'), ground('peer.GND'), gpio('peer.D23', 'D23'),
  gpio('peer.RX2', 'TX2'), gpio('peer.TX2', 'RX2'),
], ['main', 'peer'], async (host, text) => {
  await host.run(850 * ms)
  assert.match(text(), /main b=1 adc=\d+ t=nan rh=nan level=1/)
  assert.match(text(), /main received R/)
  assert.match(text('peer'), /peer ready.*peer received Q/s)
  assert.doesNotMatch(text(), /peer ready/)
  assert.doesNotMatch(text('peer'), /main ready/)
  return 'proved a GPIO connection, a crossed Serial2 and Serial1 and separate console output'
})

await run('ESP32 Wi-Fi', [board('main')], ['main'], async (host, text) => {
  await host.run(450 * ms)
  assert.match(text(), /main ready/)
  assert(host.send('main', 'w'))
  await host.run(2200 * ms)
  assert.match(text(), /wifi 192\.168\.4\.2/)
  return 'connected to the sketch network and printed its IP address'
})

const divider = (id, from, to) => [
  part(id + '-top', 'resistor-axial', { ohms: 1000 }), part(id + '-bottom', 'resistor-axial', { ohms: 2000 }),
  wire(from, id + '-top.1'), wire(id + '-top.2', to), wire(id + '-bottom.1', to), ground(id + '-bottom.2'),
]
await run('Uno and ESP32', [
  board('main'), board('uno'), ground('uno.GND'), gpio('uno.D8', 'D19'),
  ...divider('uart', 'uno.D9', 'main.D5'), ...divider('level', 'uno.D7', 'main.D23'),
], ['main', 'uno'], async (host, text) => {
  await host.run(450 * ms)
  assert.match(text(), /main .*level=1/)
  assert(host.send('main', 's'))
  await host.run(750 * ms)
  assert.match(text(), /main received software A/)
  assert.match(text().trim().split('\n').at(-1), /main .*level=0/)
  assert.match(text('uno'), /uno ready.*uno received U/s)
  assert.doesNotMatch(text(), /uno ready/)
  assert.doesNotMatch(text('uno'), /main ready/)
  return 'proved bidirectional SoftwareSerial, a GPIO transition and separate console output'
})
