import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { join } from 'node:path'
import './ts.mjs'

const root = process.env.HYPERFLOW_ESP_EMU ??= join(homedir(), '.cache/hf-circuits/emu')
if (!root || !existsSync(root)) {
  console.log('Skipping ESP32 tests. Set HYPERFLOW_ESP_EMU to the unpacked esp-emu folder.')
  process.exit(0)
}
const { esp } = await import('../../src/kinds/circuit/sim/esp.ts')
const { boards } = await import('../../src/kinds/circuit/parts/boards.ts')
const examples = 'esp-emu-1.7.0-examples'
const { ms, us } = await import('../../src/kinds/circuit/sim/types.ts')
const report = console.log
// The WebAssembly build prints every ROM load and registration.
console.log = (...args) => { if (!/^\[(esp_emu|cosim)/.test(args[0])) report(...args) }
async function run(name, duration, test = {}, wiring = {}) {
  const iot = name === 'iotw', folder = iot ? join(root, '..', name) : join(root, examples, examples, name)
  const board = boards.find((p) => p.chip?.name === (iot ? 'ESP32' : 'ESP32-C3'))
  const start = performance.now()
  let text = ''
  const chip = await esp({ folder, fqbn: board.chip.fqbn }, board, {
    said(what, why) { if (what === 'crash') assert.fail(why) },
    pad(io, pad, at) { assert.equal(chip.now, at); test.pad?.(io, pad, at, chip) },
    pwm(io, duty, hz, at) { assert.equal(chip.now, at); test.pwm?.(io, duty, hz) },
    sent(io, byte, baud, at) {
      assert.equal(chip.now, at)
      if (io === (iot ? '1' : '21')) {
        assert.equal(baud, 115200)
        text += String.fromCharCode(byte)
      } else test.sent(io, byte, baud, chip)
    },
    i2c: test.i2c,
    spi: test.spi,
  }, wiring)
  try {
    test.setup?.(chip)
    await chip.run(duration * ms)
    assert.ok(Math.abs(chip.now - duration * ms) < us)
    if (iot) await new Promise((resolve) => setImmediate(resolve))
    test.check(text)
    const speed = duration / (performance.now() - start)
    report(name, test.proof, speed.toFixed(2) + '× real time including boot,', Math.round(process.memoryUsage().rss / 1048576), 'MiB RSS')
    if (iot) {
      const warm = performance.now()
      await chip.run((duration + 250) * ms)
      report('Arduino after boot', (250 / (performance.now() - warm)).toFixed(2) + '× real time over 250 ms')
    }
  } finally {
    await chip.end()
  }
}

let pull = false
await run('button', 300, {
  proof: 'GPIO9 pull-up, press and release',
  setup(chip) {
    chip.set('9', 1)
    chip.set('9', 0, 100 * ms)
    chip.set('9', 1, 200 * ms)
  },
  pad(io, pad) { if (io === '9' && pad.does === 'up') pull = true },
  check(text) {
    assert.ok(pull)
    assert.match(text, /BUTTON: ready level=1.*BUTTON: pressed.*BUTTON: released/s)
  },
})

let low
await run('dht', 560, {
  proof: 'DHT22 answered after 30 µs, 45% RH and 23.5 °C',
  setup(chip) { chip.watch(new Set(['5'])) },
  pad(io, pad, at, chip) {
    if (io !== '5') return
    if (!pad.level && pad.does === 'out') low = at
    else if (pad.level && at - low > ms) {
      low = undefined
      const steps = [[0, 80 * us], [1, 80 * us]]
      for (const byte of [1, 194, 0, 235, 174]) {
        for (let bit = 7; bit >= 0; bit--) steps.push([0, 50 * us], [1, (byte & (1 << bit) ? 70 : 26) * us])
      }
      chip.wave('5', [...steps, [0, 50 * us], [1, us]], at + 30 * us)
    }
  },
  check(text) { assert.match(text, /DHT22: read round=0 mode=od rh=45.0 t=23.5 lo=(79|80|81) hi=(79|80|81)/) },
})

function sensor(sda, scl) {
  let index, command = []
  const device = {
    start(address, read) {
      if (read) index = 0
      else command = []
      return address === 68
    },
    write(byte) { command.push(byte); return true },
    read() {
      assert.ok([36, 44].includes(command[0]))
      return [102, 102, 147, 128, 0, 162][index++]
    },
    stop() {},
  }
  return (a, b, address) => {
    assert.deepEqual([a, b, address], [sda, scl, 68])
    return device
  }
}
await run('sensor', 150, {
  proof: 'SHT31 scan, separate and repeated starts, 400 kHz read',
  i2c: sensor('5', '6'),
  check(text) { assert.match(text, /found=0x44.*two t=25.00 rh=50.00 crc=ok.*one t=25.00 rh=50.00 crc=ok.*FAST: port=0 read=6/s) },
}, { i2c: [{ address: 68, sda: '5', scl: '6' }] })

const pulses = []
await run('servo', 300, {
  proof: '50 Hz LEDC pulses of 1000 and 1500 µs',
  pwm(io, duty, hz) { if (io === '4' && hz === 50) pulses.push(Math.round(duty * 1e6 / hz)) },
  check() { assert.ok(pulses.includes(1000) && pulses.includes(1500)) },
})
await run('analog', 150, {
  proof: '1.65 V measured on GPIO3',
  setup(chip) { chip.analog('3', 1.65) },
  check(text) { assert.match(text, /ADC: read=0 raw=2421 mv=1650/) },
})
let request = []
await run('co2', 350, {
  proof: 'UART1 command and 500 ppm response at 9600 baud',
  sent(io, byte, baud, chip) {
    assert.equal(io, '4')
    assert.equal(baud, 9600)
    request.push(byte)
    if (request.length < 9) return
    assert.deepEqual(request, [255, 1, 134, 0, 0, 0, 0, 0, 121])
    request = []
    for (const value of [255, 134, 1, 244, 0, 0, 0, 0, 133]) assert.ok(chip.receive('5', value))
  },
  check(text) { assert.match(text, /read=0 co2=500 crc=ok/) },
}, { uart: [{ tx: '4', rx: '5', baud: 9600 }] })
let bytes = 0
await run('thermometer', 150, {
  proof: 'SPI polling, interrupt and DMA each read 25 °C',
  spi(pins) { assert.equal(pins.miso, '2'); return bytes++ % 2 ? 128 : 12 },
  check(text) { for (const mode of ['polling', 'interrupt', 'dma']) assert.ok(text.includes(mode + ' raw=0x0C80 t=25.0000'), text) },
}, { spi: [{ cs: '7', sck: '6', miso: '2', mosi: '' }] })

const widths = []
let high
await run('ws2812', 100, {
  proof: 'WS2812 frame with sub-microsecond high pulses',
  setup(chip) { chip.watch(new Set(['8'])) },
  pad(io, pad, at) {
    if (io !== '8' || pad.does !== 'out') return
    if (pad.level) high = at
    else if (high) widths.push(at - high)
  },
  check() {
    assert.ok(widths.length >= 192)
    assert.ok(widths.some((ns) => ns >= 350 && ns <= 450) && widths.some((ns) => ns >= 750 && ns <= 850))
  },
})

let received = ''
const server = createServer((socket) => {
  socket.on('data', (data) => {
    if (!received) socket.write(Buffer.from([32, 2, 0, 0]))
    received += data.toString('latin1')
  })
})
server.listen(18830, '127.0.0.1')
await once(server, 'listening')
try {
  await run('iotw', 1700, {
    proof: 'Arduino Wi-Fi through the gateway to 127.0.0.1, TCP handshake and sensor data',
    setup(chip) { chip.analog('34', 1.65) },
    i2c: sensor('21', '22'),
    check(text) {
      assert.match(text, /wifi 192.168.4.2.*mqtt ok.*sent .*i2c=0/s)
      assert.match(received, /esp32-sim.*lab\/data.*"t":25.0,"knob":1872/s)
    },
  }, { wifi: { ssid: 'Hyperflow', password: 'circuits1' }, i2c: [{ address: 68, sda: '21', scl: '22' }] })
} finally {
  server.close()
}
