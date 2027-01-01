import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import './ts.mjs'

const { avr } = await import('../../src/kinds/circuit/sim/avr.ts')
const { parts } = await import('../../src/kinds/circuit/parts/index.ts')
const ms = 1_000_000
const second = 1000 * ms

async function sketch(name, id = 'arduino-uno-r3', options = {}) {
  const board = parts.find((part) => part.id === id)
  const folder = fileURLToPath(new URL('./fixtures/circuit/avr/' + name, import.meta.url))
  const pad = [], pwm = [], serial = [], notes = [], calls = []
  let last = 0
  function time(at) {
    assert(at >= last, `event at ${at} after ${last}`)
    last = at
  }
  const chip = await avr({ folder, fqbn: board.chip.fqbn }, board, {
    pad(io, state, at) { time(at); pad.push({ io, ...state, at }); options.pad?.(io, state, at) },
    pwm(io, duty, hz, at) { time(at); pwm.push({ io, duty, hz, at }) },
    sent(io, byte, baud, at) { time(at); serial.push({ io, byte, baud, at }) },
    i2c(sda, scl, address, reads, at) {
      time(at)
      calls.push({ sda, scl, address, reads, at })
      return options.i2c?.(address)
    },
    spi(pins, byte, at) { time(at); calls.push({ pins, byte, at }); return options.spi?.(byte) ?? 255 },
    said(what, value) { assert.equal(what, 'note'); notes.push(value) },
  })
  const output = (io) => pad.filter((line) => line.io === io && line.does === 'out')
  const message = () => Buffer.from(serial.map(({ byte }) => byte)).toString()
  return { chip, pad, pwm, serial, notes, calls, output, message }
}

function near(actual, expected, tolerance) {
  assert(Math.abs(actual - expected) <= tolerance, `expected ${expected} ± ${tolerance}, got ${actual}`)
}

const blink = await sketch('blink')
let start = performance.now()
for (let time = ms; time <= 3100 * ms; time += ms) blink.chip.run(time)
const blinkSpeed = 3100 / (performance.now() - start)
const edges = blink.output('13').filter(({ level }, i, all) => i > 0 && level !== all[i - 1].level)
assert.deepEqual(edges.map(({ level }) => level), [1, 0, 1, 0])
for (let i = 1; i < edges.length; i++) near(edges[i].at - edges[i - 1].at, second, 20_000)
assert(blink.chip.idle > 0.9)
console.log('Uno blink delay(1000) stayed within 20 µs across three intervals')
assert.deepEqual(blink.message().trim().split(/\s+/).map(Number), [999, 2999])
console.log('millis() tracked elapsed time within 1 ms of both delays')
blink.chip.end()

const serial = await sketch('serial')
assert.equal(serial.chip.receive('1', 33), false)
serial.chip.run(2 * ms)
assert.equal(serial.message(), 'a')
serial.chip.run(3 * ms)
assert.equal(serial.message(), 'ab')
near(serial.serial[1].at - serial.serial[0].at, 1_040_000, 62.5)
serial.chip.receive('0', 120)
serial.chip.receive('0', 121)
serial.chip.run(4250_000)
assert.equal(serial.message(), 'ab')
serial.chip.run(7 * ms)
assert.equal(serial.message(), 'abxy')
near(serial.serial[3].at - serial.serial[2].at, 1_040_000, 10_000)
serial.chip.receive('0', 33)
serial.chip.run(9 * ms)
assert.equal(serial.message(), 'abxycd')
near(serial.serial[5].at - serial.serial[4].at, 85_000, 62.5)
serial.chip.receive('0', 122)
serial.chip.receive('0', 90)
serial.chip.run(9_160_000)
assert.equal(serial.message(), 'abxycd')
serial.chip.run(10 * ms)
assert.equal(serial.message(), 'abxycdzZ')
near(serial.serial[7].at - serial.serial[6].at, 85_000, 10_000)
assert(serial.serial.every(({ io, baud }, index) => io === '1' && baud === (index < 4 ? 9615 : 117647)))
console.log('UART queued and timed bytes in both directions at 9600 and 115200')

const bus = []
const device = {
  start(address, reads) { bus.push(['start', address, reads]); return true },
  write(byte) { bus.push(['write', byte]); return byte !== 255 },
  read() { const value = bus.at(-1)[0] === 'read' ? 91 : 37; bus.push(['read', value]); return value },
  stop() { bus.push(['stop']) },
}
const buses = await sketch('buses', 'arduino-uno-r3', {
  i2c: (address) => address === 0x42 ? device : undefined,
  spi: (byte) => byte ^ 0xff,
})
buses.chip.analog('A0', 2.5)
buses.chip.analog('A1', 0.55)
buses.chip.run(30 * ms)
assert.deepEqual(buses.message().trim().split(/\s+/).map(Number), [512, 512, 0, 37, 91, 2, 3, 218])
console.log('ADC used AVCC and the internal 1.1 V reference')
assert.deepEqual(bus, [['start', 0x42, false], ['write', 0x17], ['start', 0x42, true], ['read', 37], ['read', 91], ['stop'],
  ['start', 0x42, false], ['write', 255], ['stop']])
assert(buses.calls.slice(0, -1).every(({ sda, scl }) => sda === 'A4' && scl === 'A5'))
assert(buses.calls[1].at - buses.calls[0].at >= 180_000)
console.log('Wire handled repeated START, ACK, address and data NACK, and timed bus bytes')
assert.deepEqual(buses.calls.at(-1).pins, { sck: '13', mosi: '11', miso: '12' })
assert.equal(buses.calls.at(-1).byte, 0x25)
assert(buses.calls.at(-1).at > buses.output('10').findLast(({ level }) => !level).at)
console.log('SPI exchanged a byte with the selected device')

let signals
signals = await sketch('signals', 'arduino-uno-r3', {
  pad(io, state, at) {
    if (io === '4' && state.does === 'out' && state.level) signals.chip.wave('12', [[0, 700_000], [1, 1_234_000], [0, 0]], at)
  },
})
signals.chip.watch(new Set(['5']))
signals.chip.set('2', 0)
signals.chip.set('2', 1, 28 * ms + 31)
signals.chip.set('10', 1, 31 * ms + 62)
signals.chip.run(83 * ms)
near(Number(signals.message().trim()), 1234, 2)
console.log('pulseIn measured the scheduled 1234 µs input wave')
const duty = signals.pwm.filter(({ io, duty }) => io === '6' && duty > 0.01)
assert(duty.length >= 3)
near(duty[0].duty, 0.25, 1 / 255)
near(duty[0].hz, 976.5625, 0.001)
assert(signals.output('6').some(({ level, at }) => level === 1 && at > duty[1].at && at < duty.at(-1).at))
assert.equal(signals.output('6').at(-1).level, 0)
assert.equal(signals.pwm.some(({ io }) => io === '5'), false)
assert(signals.output('5').length > 20)
console.log('PWM reported duty and frequency, kept watched edges, and relinquished 0, 255 and digitalWrite')
const servo = signals.output('9')
const servoHigh = servo.findIndex(({ level }) => level === 1)
near(servo[servoHigh + 1].at - servo[servoHigh].at, 1_500_000, 8_000)
near(servo[servoHigh + 2].at - servo[servoHigh].at, 20 * ms, 8000)
console.log('Servo pulse and frame stayed within 8 µs')
const tone = signals.output('3').slice(3, 15)
assert(tone.length >= 10)
near((tone.at(-1).at - tone[0].at) / (tone.length - 1), 500_000, 1500)
console.log('tone() generated plain pad edges at 1 kHz')
const ext = signals.output('7').find(({ level }) => level)
const pinChange = signals.output('8').find(({ level }) => level)
assert(signals.pad.some(({ io, does, level }) => io === '2' && does === 'up' && level === 0))
assert(ext.at >= 28 * ms + 31 && ext.at < 28 * ms + 5000)
assert(pinChange.at >= 31 * ms + 62 && pinChange.at < 31 * ms + 5000)
assert(signals.chip.idle > 0.5)
console.log('External and pin-change interrupts woke SLEEP on scheduled input edges')

let dht, pulledLow = false
const dhtSteps = [[1, 30_000], [0, 80_000], [1, 80_000]]
for (const byte of [2, 11, 0, 234, 247]) {
  for (let bit = 7; bit >= 0; bit--) dhtSteps.push([0, 50_000], [1, byte & (1 << bit) ? 70_000 : 26_000])
}
dhtSteps.push([0, 50_000], [1, 0])
dht = await sketch('dht', 'arduino-nano', {
  pad(io, state, at) {
    if (io !== '2') return
    if (state.does === 'out' && !state.level) pulledLow = true
    if (state.does === 'up' && pulledLow) {
      pulledLow = false
      dht.chip.wave(io, dhtSteps, at)
    }
  },
})
dht.chip.set('2', 1)
dht.chip.run(20 * ms)
assert.equal(dht.message(), '52.3\r\n23.4\r\n')
console.log('The DHT22 library read scheduled temperature and humidity pulses on Nano')

const pro = await sketch('pro', 'arduino-pro-mini')
assert.equal(pro.chip.high, 3.3)
pro.chip.analog('A7', 1.65)
pro.chip.run(25 * ms)
const proEdges = pro.output('13').slice(-2)
assert.deepEqual(proEdges.map(({ level }) => level), [1, 0])
near(proEdges[1].at - proEdges[0].at, 10 * ms, 20_000)
assert.equal(pro.message(), '512\r\n')
console.log('Pro Mini ran at 8 MHz and used the 3.3 V supply for its analog-only A7 pad')

const mega = await sketch('mega', 'arduino-mega-2560')
mega.chip.analog('A15', 1.25)
mega.chip.run(ms)
mega.chip.receive('19', 81)
mega.chip.set('19', 1, 2 * ms + 30)
mega.chip.run(5 * ms)
assert.equal(mega.message(), '256\r\nQ')
assert(mega.serial.every(({ io }) => io === '18'))
assert.equal(mega.output('22').at(-1).level, 1)
assert.equal(mega.output('42').at(-1).level, 1)
near(mega.pwm.find(({ io, duty }) => io === '44' && duty > 0).hz, 490.196, 0.01)
console.log('Mega 2560 ran Serial1, ADC15, Timer5 PWM, external interrupts and pins 22 and 42')

const leo = await sketch('leonardo', 'arduino-leonardo')
leo.chip.analog('A0', 2.5)
leo.chip.run(8 * ms)
leo.chip.receive('0', 76)
leo.chip.run(12 * ms)
assert.equal(leo.message(), '512\r\nL')
assert(leo.serial.every(({ io }) => io === '1'))
assert.equal(leo.output('13').at(-1).level, 1)
assert(leo.pwm.some(({ io, duty }) => io === '5' && duty > 0))
assert(leo.notes.some((note) => note.includes('USB Serial')))
console.log('Leonardo ran GPIO, ADC, Timer3 PWM and Serial1 and reported its USB limitation')

const reset = await sketch('reset')
reset.chip.run(60 * ms)
assert.deepEqual(reset.serial.map(({ byte }) => byte), [1, 255, 8, 73])
reset.chip.reset()
reset.chip.run(65 * ms)
assert.deepEqual(reset.serial.map(({ byte }) => byte), [1, 255, 8, 73, 2, 73])
console.log('Watchdog and manual reset restarted the sketch and retained EEPROM')

const busy = await sketch('busy')
start = performance.now()
for (let time = ms; time <= second; time += ms) busy.chip.run(time)
const busySpeed = 1000 / (performance.now() - start)
assert.equal(busy.chip.idle, 0)
console.log(`Performance on this machine ${busySpeed.toFixed(2)}× real time for counter + digitalRead, ${blinkSpeed.toFixed(2)}× for delay blink`)

{
  const { chip, output } = await sketch('digispark', 'digispark-attiny85')
  for (let n = 1; n <= 330; n++) chip.run(n * ms)
  const edges = output('1').filter((pad, i, all) => i && pad.level !== all[i - 1].level)
  assert.deepEqual(edges.map(pad => pad.level), [1, 0, 1, 0])
  for (let i = 1; i < edges.length; i++) assert.ok(Math.abs(edges[i].at - edges[i - 1].at - 100 * ms) < 2 * ms)
  chip.end()
  console.log('Digispark ATtiny85 toggled P1 every 100 ms')
}
