import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import './ts.mjs'

const { Host } = await import('../../src/kinds/circuit/sim/host.ts')
const { avr } = await import('../../src/kinds/circuit/sim/avr.ts')
const { volt } = await import('../../src/kinds/circuit/sim/volt.ts')
const { core } = await import('../../src/kinds/circuit/sim/parts/core.ts')
const { radio } = await import('../../src/kinds/circuit/sim/parts/radio.ts')
const fixtures = join(import.meta.dirname, 'fixtures/circuit/run')
const cache = join(homedir(), '.cache/hf-circuits')
const fqbn = 'arduino:avr:uno'
if (process.argv.includes('--build')) {
  const sketches = process.argv.slice(3)
  if (!sketches.length) sketches.push(...readdirSync(fixtures).filter(s => s.startsWith('radio-')).map(s => s.slice(6)))
  for (const suffix of sketches) {
    const name = 'radio-' + suffix
    const folder = join(fixtures, name), out = join(folder, 'out'), build = join(cache, 'build/run-' + name)
    execFileSync('flock', ['/tmp/hyperflow-heavy.lock', 'nice', 'arduino-cli', 'compile', '-b', fqbn, '--build-path', build, folder],
      { stdio: 'inherit', env: { ...process.env, ARDUINO_DIRECTORIES_USER: join(cache, 'user') } })
    mkdirSync(out, { recursive: true })
    for (const extension of ['hex', 'elf']) cpSync(join(build, name + '.ino.' + extension), join(out, name + '.ino.' + extension))
  }
  process.exit()
}

async function run(sketch, parts, pins, duration, links = [], feels = {}) {
  const items = new Map(), programs = new Map(), text = ['', '']
  function wire(a, b) {
    const id = 'w' + items.size
    items.set(id, { id, type: 'wire', a, b })
  }
  parts.forEach((part, i) => {
    const id = 'u' + i, device = 'p' + i
    items.set(id, { id, type: 'part', part: 'arduino-uno-r3' })
    items.set(device, { id: device, type: 'part', part })
    programs.set(id, { folder: join(fixtures, 'radio-' + sketch, 'out'), fqbn })
    for (const [pin, pad] of Object.entries({ GND: 'GND', VCC: '5V', ...pins[i] })) if (pad) wire(device + '.' + pin, id + '.' + pad)
    if (!i) wire(id + '.D4', id + '.5V')
    else wire(id + '.GND', 'u0.GND')
  })
  for (const pin of links) wire('p0.' + pin, 'p1.' + pin)
  if (sketch === 'rails') {
    items.set('usb', { id: 'usb', type: 'part', part: 'usb-ttl-ch340' })
    wire('usb.GND', 'u0.GND')
    wire('usb.VCC', 'u0.A2')
  }
  if (sketch === 'sms') {
    items.set('cell', { id: 'cell', type: 'part', part: 'battery-lipo' })
    wire('cell.+', 'p0.VCC')
    wire('cell.-', 'p0.GND')
  }
  const host = new Host({ items, programs, volt, chips: { avr }, models: { ...core, ...radio }, serial: (id, byte) => { text[+id[1]] += String.fromCharCode(byte) } })
  for (const [name, value] of Object.entries(feels)) host.setFeel('p0', name, value)
  await host.start()
  await host.run(duration * 1e6)
  host.take()
  return { text, host, shown: (i) => host.shown.get('p' + i) }
}

const uart = { RXD: 'D1', TXD: 'D0' }
for (const pair of [['hc-05', 'hc-06'], ['hm-10', 'hm-10'], ['lora-e32', 'lora-e32']]) {
  const r = await run('link', pair, [uart, uart], 45)
  assert.equal(r.text[1], 'Q')
  assert.equal(r.shown(1).air, 'sends')
  assert.equal(r.shown(0).air, 'hears')
  console.log(pair.join(' and '), 'exchanged bytes')
}
{
  const r = await run('link', ['hc-05', 'hc-06'], [uart, { ...uart, VCC: null }], 30)
  assert.equal(r.text[1], '')
  assert.equal(r.shown(0)?.air, undefined)
  console.log('Unpowered HC-06 cannot pair')
}
for (const part of ['hc-05', 'hc-06', 'hm-10']) {
  const r = await run(part === 'hc-05' ? 'key' : 'at', [part], [{ ...uart, ...(part === 'hc-05' && { EN: '5V' }) }], 50)
  assert.match(r.text[0], /AT.*OK/s)
  console.log(part, 'answered AT')
}

const spi = { SCK: 'D13', MOSI: 'D11', MISO: 'D12', VCC: '3V3' }
{
  const pins = { ...spi, CE: 'D9', CSN: 'D10' }
  const r = await run('nrf', ['nrf24l01', 'nrf24l01'], [pins, pins], 70)
  assert.deepEqual(r.text.map(s => s.trim()), ['1\r\n0\r\n0\r\n0', '73'])
  console.log('RF24 delivered 73, acknowledged only with matching channel, rate and address')
}

{
  const pins = { ...spi, VCC: null, '3.3V': '3V3', NSS: 'D10', RESET: 'D9' }
  const r = await run('lora', ['lora-ra02-sx1278', 'lora-ra02-sx1278'], [pins, pins], 85)
  assert.equal(r.text[1], 'hello')
  console.log('LoRa delivered hello at 433 MHz')
}
{
  const r = await run('ask', ['rf433-tx', 'rf433-rx'], [{ DATA: 'D8' }, { DATA: 'D2' }], 125)
  assert.match(r.text[1], /123/)
  console.log('rc-switch decoded 123')
}

{
  const tx = { DI: 'D1', RO: 'D0', RE: '5V', DE: '5V' }
  const rx = { DI: 'D1', RO: 'D0', RE: 'GND', DE: 'GND' }
  for (const [a, b, links, want] of [[tx, rx, ['A', 'B'], 'Q'], [tx, rx, ['A'], ''], [rx, rx, ['A', 'B'], ''], [tx, tx, ['A', 'B'], '']]) {
    const r = await run('link', ['rs485-max485', 'rs485-max485'], [a, b], 30, links)
    assert.equal(r.text[1], want)
  }
  console.log('MAX485 needs both wires, DE high and receiver enabled')
}

{
  const pins = { SCK: 'D13', SI: 'D11', SO: 'D12', CS: 'D10' }
  const r = await run('can', ['can-mcp2515', 'can-mcp2515'], [pins, pins], 75, ['CANH', 'CANL'])
  assert.deepEqual(r.text.map(s => s.trim()), ['291', '42'])
  const broken = await run('can', ['can-mcp2515', 'can-mcp2515'], [pins, pins], 75, ['CANH'])
  assert.equal(broken.text[1], '')
  console.log('MCP2515 loopback ID 0x123 and two-node CAN data 42')
}

const ttl = { RX: 'D1', TX: 'D0' }
{
  const r = await run('player', ['dfplayer-mini'], [{ ...ttl, BUSY: 'D7' }], 950)
  assert.match(r.text[0], /playing/)
  assert.equal(r.shown(0).sound.level, 0.4)
  assert.equal(r.shown(0).label, 'Track 3')
  console.log('DFPlayer track 3, volume 12, BUSY low')
}
{
  const r = await run('finger', ['fingerprint-as608'], [ttl], 1060)
  assert.match(r.text[0], /empty/)
  console.log('AS608 password accepted, no finger')
}

const i2c = { SDA: 'A4', SCL: 'A5' }
{
  const r = await run('pnspi', ['nfc-pn532'], [{ ...spi, SS: 'D10' }], 220)
  assert.equal(r.text[0], 'empty')
  assert.equal(r.shown(0).label, 'No card')
  console.log('PN532 over hardware SPI, no card')
}
{
  const r = await run('nfc', ['nfc-pn532'], [{ ...i2c, IRQ: 'D2' }], 220)
  assert.equal(r.text[0], 'empty')
  assert.equal(r.shown(0).label, 'No card')
  console.log('PN532 firmware and SAM configuration, no card')
}
{
  const r = await run('range', ['vl53l0x-i2c'], [{ ...i2c, VCC: null, VIN: '5V' }], 160, [], { distance: 721 })
  assert.equal(r.text[0].trim(), '721')
  console.log('Pololu VL53L0X initialized and measured 721 mm')
}

{
  const r = await run('sms', ['sim800l'], [{ ...uart, VCC: null }], 155)
  assert.match(r.text[0], /CREG: 0,1/)
  assert.equal(r.shown(0).label, '123: hello')
  console.log('SIM800L registered and displayed a simulated SMS')
}
{
  const r = await run('meter', ['pzem-004t'], [ttl], 350, [], { voltage: 227.6 })
  assert.match(r.text[0], /227\.6/)
  console.log('PZEM004Tv30 read 227.6 V over Modbus')
}
{
  const pins = { VCC: null, '5V': 'A0', '3V3': 'A1' }
  for (const input of [0, 9]) {
    const r = await run('rails', ['breadboard-power-mb102'], [pins], 35, [], { input })
    const [five, low, usb] = r.text[0].trim().split(/\s+/).map(Number)
    assert.equal(five, input ? 1023 : 0)
    assert(Math.abs(low - (input ? 675 : 0)) < 2)
    assert.equal(usb, 1023)
  }
  console.log('MB102 rails follow input, CH340 supplies 5 V')
}
{
  const elements = radio['crystal-16mhz'].inside()
  const c = elements.find(e => e.id === 'spring'), l = elements.find(e => e.id === 'mass')
  assert.equal(Math.round(1 / (2 * Math.PI * Math.sqrt(c.farads * l.henries))), 16e6)
  console.log('Quartz series resonance at 16 MHz')
}
{
  const a = await run('link', ['hm-10'], [uart], 5)
  const b = await run('link', ['hm-10'], [uart], 30)
  await a.host.run(30e6)
  assert.equal(a.shown(0)?.air, undefined)
  assert.equal(b.shown(0)?.air, undefined)
  console.log('Two live Hosts cannot pair')
}
