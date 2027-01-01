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
const { screens } = await import('../../src/kinds/circuit/sim/parts/screens.ts')
const fixtures = join(import.meta.dirname, 'fixtures/circuit/run')
const programs = ['screen-text', 'screen-leds', 'screen-spi', 'screen-paper']
const ms = 1e6

if (process.argv.includes('--build')) {
  const cache = join(homedir(), '.cache/hf-circuits')
  for (const name of programs) {
    const build = join(cache, 'build', name)
    const source = join(fixtures, name)
    execFileSync('flock', ['/tmp/hyperflow-heavy.lock', 'nice', 'arduino-cli', 'compile', '-b', 'arduino:avr:uno', '--build-path', build, source], {
      stdio: 'inherit', env: { ...process.env, ARDUINO_DIRECTORIES_USER: join(cache, 'user') },
    })
    const out = join(source, 'out')
    mkdirSync(out, { recursive: true })
    for (const ext of ['hex', 'elf']) cpSync(join(build, name + '.ino.' + ext), join(out, name + '.ino.' + ext))
  }
}

const part = (id, part, set) => ({ id, type: 'part', part, set })
const cases = process.argv.slice(2).filter((s) => !s.startsWith('-'))
let number = 0
const wire = (a, b) => ({ id: 'w' + ++number, type: 'wire', a, b })
const links = (id, pins) => Object.entries(pins).map(([p, io]) => wire(id + '.' + p, io.includes('.') ? io : 'uno.' + io))
const straps = (n, count = 2) => Array.from({ length: count }, (_, i) => wire('uno.A' + i, 'uno.' + (n & (1 << i) ? '5V' : 'GND')))
const i2c = { SDA: 'A4', SCL: 'A5', GND: 'GND', VCC: '5V' }
const contrast = { VSS: 'GND', VDD: '5V', VO: 'GND', A: '5V', K: 'GND', RW: 'GND', RS: 'D2', E: 'D3', D4: 'D4', D5: 'D5', D6: 'D6', D7: 'D7' }

async function test(name, fixture, items, check) {
  if (cases.length && !cases.some((c) => name.includes(c))) return
  items = [part('uno', 'arduino-uno-r3'), ...items]
  let text = ''
  const host = new Host({
    items: new Map(items.map((p) => [p.id, p])), models: { ...core, ...screens }, volt, chips: { avr },
    programs: new Map([['uno', { folder: join(fixtures, fixture, 'out'), fqbn: 'arduino:avr:uno' }]]),
    serial: (_id, byte) => { text += String.fromCharCode(byte) },
    said: (s) => assert.notEqual(s.what, 'crash', s.text),
  })
  await host.start()
  try {
    await check({
      host,
      go: (time) => host.run(host.now + time * ms),
      text: () => text,
      shown: (id = 'display') => host.shown.get(id) ?? {},
    })
    console.log(name)
  } finally {
    await host.end()
  }
}

function mono(screen, x, y, on = true) {
  assert.equal((screen?.mono?.[y * screen.w + x] ?? 0) > 0, on, 'pixel at ' + [x, y])
}

for (const [id, mode, height] of [['oled-ssd1306-096', 0, 64], ['oled-ssd1306-091', 1, 32], ['oled-sh1106-13', 2, 64]]) {
  await test(id, 'screen-text', [part('display', id), ...straps(mode, 4), ...links('display', i2c)], async ({ go, shown }) => {
    await go(mode === 2 ? 600 : 200)
    const s = shown().screen
    assert.equal(s?.w, 128)
    assert.equal(s.h, height)
    mono(s, 5, 6)
    mono(s, 7, 9)
    mono(s, 4, 6, false)
    mono(s, 109, mode === 2 ? 50 : height - 5)
    mono(s, 109, 19, false)
  })
}
await test('OLED with no supply', 'screen-text', [part('display', 'oled-ssd1306-096'), ...straps(0, 4),
  ...links('display', { ...i2c, VCC: 'GND' })], async ({ go, shown }) => {
  await go(200)
  assert.equal(shown().screen?.mono, undefined)
})

for (const [id, mode, pins, width, rows] of [
  ['lcd-1602-i2c', 4, i2c, 16, ['   Hello\x01', '  line 2']],
  ['lcd-2004-i2c', 4, i2c, 20, ['   Hello\x01', '  line 2', ' third', 'fourth']],
  ['lcd-1602-parallel', 8, contrast, 16, ['parallel', '  LCD']],
]) {
  await test(id, 'screen-text', [part('display', id), ...straps(mode, 4), ...links('display', pins)], async ({ go, shown }) => {
    await go(mode === 8 ? 250 : 1320)
    const view = shown(), s = view.screen
    assert.equal(s?.w, width)
    assert.deepEqual(s.text.map((str) => str.trimEnd()), rows)
    assert.equal(view.light.backlight.on, 1)
    if (mode === 4) assert.deepEqual(s.glyphs[1], [4, 14, 31, 4, 4, 0, 4, 0])
  })
}

for (const [id, power, first, later] of [
  ['ws2812-strip', 'VCC', 'led-1'],
  ['ws2812-stick-8', '5V', '1'],
  ['ws2812-ring-16', 'VCC', 'led-1', 'led-9'],
  ['ws2812-matrix-8x8', 'VCC', 'led-1', 'led-16'],
]) {
  await test(id, 'screen-leds', [part('display', id), ...straps(0), ...links('display', { [power]: '5V', GND: 'GND', DIN: 'D6' })], async ({ go, shown }) => {
    await go(60)
    const { light } = shown()
    assert.deepEqual(light?.[first], { on: 1, color: '#ff0000' })
    if (later) assert.deepEqual(light[later], { on: 1, color: '#00ff00' })
    if (id.endsWith('8x8')) assert.deepEqual(light['led-17'], { on: 1, color: '#0000ff' })
  })
}
await test('ws2812 cascade', 'screen-leds', [
  part('display', 'ws2812-stick-8'), part('next', 'ws2812-stick-8'), ...straps(0),
  ...links('display', { '5V': '5V', GND: 'GND', DIN: 'D6' }),
  ...links('next', { '5V': '5V', GND: 'GND', DIN: 'display.DOUT' }),
], async ({ go, shown }) => {
  await go(60)
  assert.equal(shown().light?.['1']?.color, '#ff0000')
  assert.equal(shown('next').light?.['1']?.color, '#00ff00')
})

await test('tm1637-4digit', 'screen-leds', [
  part('display', 'tm1637-4digit'), ...straps(0), ...links('display', { VCC: '5V', GND: 'GND', CLK: 'D2', DIO: 'D3' }),
], async ({ go, shown }) => {
  await go(60)
  const l = shown().light
  assert(l?.['1-b']?.on > 0.8)
  assert.equal(l['1-a']?.on ?? 0, 0)
  assert(l['2-a'].on > 0.8)
  assert(l['colon-1'].on > 0.8)
  assert(l['4-g'].on > 0.8)
})

await test('max7219-7seg-8 and max7219-matrix-8x8 cascade', 'screen-leds', [
  part('display', 'max7219-7seg-8'), part('matrix', 'max7219-matrix-8x8'), ...straps(0),
  ...links('display', { VCC: '5V', GND: 'GND', DIN: 'D4', CLK: 'D5', CS: 'D7' }),
  ...links('matrix', { VCC: '5V', GND: 'GND', DIN: 'display.DOUT', CLK: 'display.CLK.2', CS: 'display.CS.2' }),
], async ({ go, shown }) => {
  await go(60)
  const l = shown().light, matrix = shown('matrix').light
  assert(l?.['1-a']?.on > 0.9)
  assert.equal(l['1-c']?.on ?? 0, 0)
  assert(l['1-dp'].on > 0.9)
  assert(matrix?.['led-22']?.on > 0.9)
  assert.equal(matrix['led-21']?.on ?? 0, 0)
})

const resist = (from, to, r, ohms = 330) => [part(r, 'resistor-axial', { ohms }), wire(from, r + '.1'), wire(r + '.2', to)]
for (const [id, mode] of [['seven-segment-1', 1], ['seven-segment-4', 2]]) {
  const segs = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP']
  await test(id, 'screen-leds', [part('display', id), ...straps(mode),
    ...segs.flatMap((pin, i) => resist('uno.D' + (4 + i), 'display.' + pin, 'res-' + pin)),
    ...links('display', mode === 1 ? { COM: 'GND' } : { DIG1: 'D2', DIG2: 'D3', DIG3: 'D12', DIG4: 'D13' }),
  ], async ({ go, shown }) => {
    await go(45)
    const light = shown().light
    if (mode === 1) {
      assert(light?.a?.on > 0.6)
      assert(light.g.on > 0.6)
      assert.equal(light.b?.on ?? 0, 0)
      return
    }
    for (const [i, s] of segs.slice(0, 4).entries()) {
      assert(light?.[(i + 1) + '-' + s.toLowerCase()]?.on > 0.25)
      assert.equal(light[(i + 1) + '-dp']?.on ?? 0, 0)
    }
    await go(20)
    assert(shown().light['1-a'].on > 0.25)
  })
}

for (const [id, pins, check] of [
  ['led-bar-10', { '+': '5V', '-': 'GND', SIG: 'D3' }, (light) => assert.equal(light?.['led-10']?.on, 1)],
  ['rgb-module-ky016', { '-': 'GND', R: 'D3', B: 'D5', G: 'D4' }, (light) => assert.match(light?.led?.color ?? '', /^#ff00[1-9a-f][0-9a-f]$/)],
  ['traffic-light-module', { GND: 'GND', R: 'D3', Y: 'D4', G: 'D5' }, (light) => {
    assert(light?.['led-1']?.on > 0.6)
    assert.equal(light['led-2'].on, 0)
    assert(light['led-3'].on > 0.4)
  }],
]) {
  await test(id, 'screen-leds', [part('display', id), ...straps(3), ...links('display', pins)], async ({ go, shown }) => {
    await go(60)
    check(shown().light)
  })
}
await test('led-power-1w', 'screen-leds', [
  part('display', 'led-power-1w'), ...straps(3), ...resist('uno.5V', 'display.+', 'res', 12), wire('display.-', 'uno.GND'),
], async ({ go, shown }) => { await go(50); assert(shown().light?.led?.on > 0.5) })

for (const [id, mode, w, h, pins] of [
  ['nokia-5110', 0, 84, 48, { CE: 'D10', RST: 'D9', CLK: 'D13', DIN: 'D11', VCC: '3V3' }],
  ['tft-ili9341-24', 1, 240, 320, { CS: 'D10', RESET: 'D9', SCK: 'D13', SDI: 'D11', LED: '5V', VCC: '5V' }],
  ['tft-st7735-18', 2, 128, 160, { CS: 'D10', RES: 'D9', SCL: 'D13', SDA: 'D11', BLK: '5V', VCC: '5V' }],
  ['tft-st7789-13', 3, 240, 240, { RES: 'D9', SCL: 'D13', SDA: 'D11', BLK: '3V3', VCC: '3V3' }],
]) {
  await test(id, 'screen-spi', [part('display', id), ...straps(mode), ...links('display', { ...pins, DC: 'D8', GND: 'GND' })], async ({ go, shown, host }) => {
    await go(mode === 0 ? 300 : 1240)
    const screen = shown().screen
    assert.equal(screen?.w, w)
    assert.equal(screen.h, h)
    if (mode === 0) {
      mono(screen, 5, 6)
      mono(screen, 7, 9)
      mono(screen, 4, 6, false)
      mono(screen, 71, 41)
    } else {
      assert.equal(screen.rgb?.length, w * h * 3)
      const pixel = (x, y) => Array.from(screen.rgb.subarray((y * w + x) * 3, (y * w + x) * 3 + 3))
      assert.deepEqual(pixel(5, 6), [255, 0, 0])
      assert.deepEqual(pixel(17, 21), [0, 255, 0])
      assert.deepEqual(pixel(19, 22), [0, 255, 0])
      assert.deepEqual(pixel(w - 1 - 13, 9), [0, 0, 255])
      assert.deepEqual(pixel(15, 15), [0, 0, 0])
      await go(240)
      let previous = screen
      const frames = []
      for (let i = 0; i < 320; i++) {
        await go(1)
        const next = shown().screen
        if (next !== previous) {
          previous = next
          frames.push(host.now / ms)
        }
      }
      assert(frames.length >= 4, 'animation submitted frames')
      assert(frames.every((t, i) => !i || t - frames[i - 1] >= 1000 / 30), 'TFT frame rate exceeded 30 Hz')
      assert.deepEqual(pixel(Math.floor(w / 3), 40), [0, 0, 0], 'published buffers stay unchanged')
    }
  })
}

await test('epaper-154 full and partial refresh, BUSY, and hibernate', 'screen-paper', [
  part('display', 'epaper-154'), ...links('display', { CS: 'D10', RST: 'D9', DC: 'D8', BUSY: 'D7', CLK: 'D13', DIN: 'D11', VCC: '5V', GND: 'GND' }),
], async ({ go, shown, host, text }) => {
  await go(350)
  assert.equal(host.volt.volts(host.net('display', 'BUSY')), 0)
  assert.equal(text(), '')
  mono(shown().screen, 11, 19, false)
  while (!text().includes('partial refreshed') && host.now < 5250 * ms) await go(50)
  assert.match(text(), /full refreshed\r?\npartial refreshed/)
  const s = shown().screen
  assert.equal(s.w, 200)
  assert.equal(s.h, 200)
  mono(s, 11, 19)
  mono(s, 14, 21)
  mono(s, 15, 21, false)
  mono(s, 45, 52)
  assert(host.volt.volts(host.net('display', 'BUSY')) > 2.9)
})
