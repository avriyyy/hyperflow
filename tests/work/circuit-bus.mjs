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
const { bus } = await import('../../src/kinds/circuit/sim/parts/bus.ts')

const fixtures = join(import.meta.dirname, 'fixtures/circuit/run')
const cache = join(homedir(), '.cache/hf-circuits')
const fqbn = 'arduino:avr:uno'
const sketches = ['bus-sensors', 'bus-io', 'bus-serial', 'bus-wires']
if (process.argv.includes('--build')) {
  for (const name of sketches) {
    const folder = join(fixtures, name), out = join(folder, 'out'), build = join(cache, 'build/run-' + name)
    execFileSync('flock', ['/tmp/hyperflow-heavy.lock', 'nice', 'arduino-cli', 'compile', '-b', fqbn, '--build-path', build, folder],
      { stdio: 'inherit', env: { ...process.env, ARDUINO_DIRECTORIES_USER: join(cache, 'user') } })
    mkdirSync(out, { recursive: true })
    for (const extension of ['hex', 'elf']) cpSync(join(build, name + '.ino.' + extension), join(out, name + '.ino.' + extension))
  }
}

function board(name, models = { ...core, ...bus }) {
  const items = new Map(), programs = new Map([['uno', { folder: join(fixtures, name, 'out'), fqbn }]])
  let n = 0, text = ''
  const part = (id, part, set) => items.set(id, { id, type: 'part', part, set })
  const wire = (a, b) => {
    const id = 'w' + ++n
    items.set(id, { id, type: 'wire', a, b })
  }
  const supply = (id, pin, rail = '5V') => {
    wire(id + '.' + pin, 'uno.' + rail)
    wire(id + '.GND', 'uno.GND')
  }
  const i2c = (id, model, pin = 'VCC', rail, set) => {
    part(id, model, set)
    if (pin) supply(id, pin, rail)
    wire(id + '.SDA', 'uno.A4')
    wire(id + '.SCL', 'uno.A5')
  }
  const start = async (feels = {}) => {
    const host = new Host({ items, models, volt, chips: { avr }, programs, serial: (_board, byte) => { text += String.fromCharCode(byte) } })
    for (const [id, values] of Object.entries(feels)) for (const [key, value] of Object.entries(values)) host.setFeel(id, key, value)
    await host.start()
    return {
      host,
      go: (ms) => host.run(host.now + ms * 1e6),
      values: () => Object.fromEntries(text.trim().split(/\r?\n/).map((line) => line.split(' '))),
      text: () => text,
    }
  }
  part('uno', 'arduino-uno-r3')
  return { part, wire, supply, i2c, start }
}

function near(values, name, wanted, tolerance = 0.05) {
  assert(Math.abs(Number(values[name]) - wanted) <= tolerance, `${name}: got ${values[name]}, expected ${wanted} ± ${tolerance}`)
}

{
  const b = board('bus-sensors')
  b.part('dht', 'dht11-module')
  b.supply('dht', 'VCC')
  b.wire('dht.DATA', 'uno.D4')
  b.part('p1', 'ds18b20-probe')
  b.part('p2', 'ds18b20-to92')
  b.part('pull', 'resistor-axial', { ohms: 4700 })
  b.supply('p1', 'VCC')
  b.supply('p2', 'VCC')
  b.wire('p1.DQ', 'uno.D5')
  b.wire('p2.DQ', 'uno.D5')
  b.wire('pull.1', 'uno.5V')
  b.wire('pull.2', 'uno.D5')
  b.i2c('bme', 'bme280-i2c', 'VCC', '3V3')
  b.i2c('bmp', 'bmp180-i2c', 'VIN')
  b.i2c('sht', 'sht31-i2c', 'VIN')
  b.i2c('aht', 'aht20-i2c', 'VIN')
  b.i2c('light', 'bh1750-i2c')
  b.i2c('motion', 'mpu6050-i2c')
  const r = await b.start({
    dht: { temperature: 29, humidity: 64 },
    p1: { temperature: 36.25 }, p2: { temperature: -7.5 },
    bme: { temperature: -12.5, pressure: 845.2, humidity: 42 },
    bmp: { temperature: 31.5, pressure: 968.3 },
    sht: { temperature: -5, humidity: 72 },
    aht: { temperature: 48, humidity: 17 },
    light: { light: 1234 },
    motion: { ax: 1.5, gz: -100 },
  })
  await r.go(3500)
  const values = r.values()
  if (process.argv.includes('--serial')) console.log(r.text())
  near(values, 'probes', 2)
  assert.deepEqual([+values.probe0, +values.probe1].sort((a, b) => a - b), [-7.5, 36.25])
  console.log('DallasTemperature finds two DS18B20 ROMs on one wire and reads both temperatures')
  near(values, 'dhtT', 29)
  near(values, 'dhtH', 64)
  console.log('DHT11 reports 29 °C and 64% humidity')
  for (const name of ['weather', 'pressure', 'humidity', 'air', 'light', 'motion']) near(values, name, 1)
  near(values, 'bmeT', -12.5)
  near(values, 'bmeP', 84520, 4)
  near(values, 'bmeH', 42)
  console.log('BME280 reports −12.5 °C, 845.2 hPa and 42% humidity')
  near(values, 'bmpT', 31.5)
  near(values, 'bmpP', 96830, 5)
  console.log('BMP180 reports 31.5 °C and 968.3 hPa')
  near(values, 'shtT', -5)
  near(values, 'shtH', 72)
  console.log('SHT31 reports −5 °C and 72% humidity')
  near(values, 'ahtT', 48)
  near(values, 'ahtH', 17)
  console.log('AHT20 reports 48 °C and 17% humidity')
  near(values, 'lux', 1234, 1)
  console.log('BH1750 reports 1234 lux')
  near(values, 'ax', 1.5 * 9.80665)
  near(values, 'gz', -100 * Math.PI / 180)
  console.log('MPU6050 reports 1.5 g and −100 °/s using the selected ranges')
  await r.host.end()
}

{
  const b = board('bus-io')
  b.i2c('eeprom', 'eeprom-at24c256')
  b.i2c('clock', 'rtc-ds3231')
  b.i2c('meter', 'ina219-i2c', 'VCC', '5V', { address: '0x41' })
  b.i2c('adc', 'ads1115-i2c', 'VDD')
  b.i2c('dac', 'mcp4725-i2c')
  b.i2c('port', 'pcf8574-module')
  b.i2c('pwm', 'pca9685-16ch')
  b.wire('meter.VIN+', 'uno.5V')
  b.part('load', 'resistor-axial', { ohms: 100 })
  b.wire('meter.VIN-', 'load.1')
  b.wire('load.2', 'uno.GND')
  b.wire('dac.OUT', 'adc.A0')
  b.wire('dac.OUT', 'uno.A0')
  b.wire('port.P0', 'uno.D7')
  b.wire('port.P1', 'uno.GND')
  b.wire('pwm.PWM0', 'uno.D8')
  b.part('spi', 'mcp3008-dip16')
  b.wire('spi.VREF', 'uno.5V')
  b.wire('spi.VDD', 'uno.5V')
  b.wire('spi.AGND', 'uno.GND')
  b.wire('spi.DGND', 'uno.GND')
  b.wire('spi.CH0', 'dac.OUT')
  b.wire('spi.CS/SHDN', 'uno.D10')
  b.wire('spi.DIN', 'uno.D11')
  b.wire('spi.DOUT', 'uno.D12')
  b.wire('spi.CLK', 'uno.D13')
  const r = await b.start()
  await r.go(2600)
  const v = r.values()
  if (process.argv.includes('--serial')) console.log(r.text())
  near(v, 'eepromWrite', 0)
  near(v, 'eeprom0', 0xa5)
  near(v, 'eeprom1', 0x3c)
  console.log('AT24C256 stores and returns a two-byte write at address 0x0140')
  near(v, 'ina', 1)
  near(v, 'busVolts', 4.99, 0.02)
  near(v, 'current', 49.9, 0.3)
  console.log('INA219 measures about 50 mA through a 100 Ω load')
  near(v, 'adc', 1)
  near(v, 'dac', 1)
  near(v, 'adcVolts', 2.5)
  near(v, 'dacVolts', 2.5)
  near(v, 'spiADC', 512, 2)
  console.log('ADS1115, MCP3008 and the Uno ADC agree on the MCP4725 half-scale output')
  near(v, 'port', 1)
  near(v, 'portLow', 0)
  near(v, 'portHigh', 1)
  near(v, 'portIn', 0)
  console.log('PCF8574 sinks and releases an output and reads a grounded input')
  near(v, 'pwm', 1)
  near(v, 'width', 1500, 70)
  console.log('PCA9685 outputs a 1.5 ms pulse')
  near(v, 'rtc', 1)
  near(v, 'day', 29)
  near(v, 'second', 1)
  near(v, 'rtcTemp', 25)
  console.log('DS3231 advances into leap day and reports its temperature')
  await r.host.end()
}

{
  const b = board('bus-io')
  b.i2c('clock', 'rtc-ds1307')
  b.wire('uno.D2', 'uno.GND')
  const r = await b.start()
  await r.go(2400)
  const v = r.values()
  if (process.argv.includes('--serial')) console.log(r.text())
  near(v, 'rtc', 1)
  near(v, 'day', 29)
  near(v, 'second', 1)
  console.log('DS1307 starts after adjust() and advances into leap day')
  await r.host.end()
}

{
  const b = board('bus-serial')
  b.part('sd', 'sd-card-module')
  b.part('rfid', 'rfid-rc522')
  b.part('scale', 'hx711-module')
  b.part('bridge', 'load-cell-bar')
  b.part('gps', 'gps-neo6m')
  b.supply('sd', 'VCC')
  b.supply('rfid', '3.3V', '3V3')
  b.supply('scale', 'VCC')
  b.supply('gps', 'VCC')
  b.i2c('pulse', 'max30102-i2c', 'VIN')
  for (const id of ['sd', 'rfid']) {
    b.wire(id + '.MOSI', 'uno.D11')
    b.wire(id + '.MISO', 'uno.D12')
    b.wire(id + '.SCK', 'uno.D13')
  }
  b.wire('sd.CS', 'uno.D10')
  b.wire('rfid.SDA', 'uno.D9')
  b.wire('rfid.RST', 'uno.D4')
  b.wire('scale.SCK', 'uno.D2')
  b.wire('scale.DT', 'uno.D3')
  for (const pin of ['E+', 'E-', 'A+', 'A-']) b.wire('scale.' + pin, 'bridge.' + pin)
  b.wire('gps.TX', 'uno.D6')
  const r = await b.start({ bridge: { mass: 2 }, pulse: { pulse: 90, oxygen: 95 } })
  await r.go(3200)
  const v = r.values()
  if (process.argv.includes('--serial')) console.log(r.text())
  near(v, 'sd', 1)
  near(v, 'file', 4321)
  console.log('Arduino SD mounts a FAT16 card and creates, closes, and reads a file')
  near(v, 'rc522', 0x92)
  near(v, 'card', 0)
  console.log('MFRC522 reads the chip version and reports no card')
  near(v, 'mass', 858993, 200)
  console.log('HX711 reads approximately 859,000 counts from a 2 kg load on the bridge')
  assert(+v.sentences >= 2, r.text())
  near(v, 'location', 0)
  console.log('TinyGPSPlus validates NMEA checksums over UART and reports no fix')
  near(v, 'pulse', 1)
  near(v, 'bpm', 90, 2)
  near(v, 'ratio', 0.6, 0.02)
  console.log('MAX30102 FIFO carries a 90 bpm waveform with the red/IR ratio for 95% oxygen')
  await r.host.end()
}

{
  const b = board('bus-wires')
  b.i2c('gravity', 'adxl345-i2c')
  b.wire('gravity.CS', 'uno.3V3')
  b.i2c('compass', 'hmc5883l-i2c')
  b.i2c('optics', 'apds9960-i2c', 'VCC', '3V3')
  b.i2c('dust', 'bh1750-i2c', null, undefined, { address: '0x5c' })
  b.wire('dust.GND', 'uno.GND')
  b.part('sonar', 'gy-us42')
  b.supply('sonar', 'VCC')
  b.wire('sonar.DT', 'uno.A4')
  b.wire('sonar.CR', 'uno.A5')
  b.i2c('encoder', 'as5600-i2c')
  b.wire('encoder.DIR', 'uno.GND')
  b.wire('encoder.OUT', 'uno.A0')
  b.wire('encoder.OUT', 'uno.D12')
  b.i2c('mux', 'tca9548a-i2c', 'VIN')
  b.wire('mux.A0', 'uno.5V')
  b.wire('mux.SD0', 'uno.D4')
  b.wire('mux.SD1', 'uno.D5')
  for (const pin of ['mux.SDA', 'mux.SCL', 'mux.SD0', 'mux.SC0', 'mux.SD1', 'mux.SC1']) {
    b.part('pull' + pin, 'resistor-axial', { ohms: 4700 })
    b.wire('pull' + pin + '.1', 'uno.5V')
    b.wire('pull' + pin + '.2', pin)
  }
  b.part('shift', 'level-shifter-4ch')
  b.supply('shift', 'HV')
  b.wire('shift.LV', 'uno.3V3')
  b.wire('shift.HV1', 'uno.D7')
  b.wire('shift.LV1', 'uno.D8')
  b.wire('shift.LV1', 'uno.A1')
  b.part('color', 'tcs3200')
  b.supply('color', 'VCC')
  b.wire('color.S0', 'uno.D9')
  b.wire('color.S1', 'uno.D10')
  b.wire('color.S2', 'uno.GND')
  b.wire('color.S3', 'uno.GND')
  b.wire('color.OUT', 'uno.D11')
  const r = await b.start()
  await r.go(420)
  const v = r.values()
  if (process.argv.includes('--serial')) console.log(r.text())
  near(v, 'adxl', 0xe5)
  near(v, 'gravity', 256)
  console.log('ADXL345 reports 1 g on the stationary Z axis')
  assert.match(r.text(), /^H43\r?$/m)
  console.log('HMC5883L returns its H43 device ID')
  near(v, 'apds', 0xab)
  near(v, 'optics', 3)
  console.log('APDS9960 identifies itself and reports optical data ready')
  near(v, 'unpowered', 2)
  console.log('An unpowered BH1750 gives no I²C acknowledgment')
  near(v, 'sonar', 0)
  near(v, 'echo', 65535)
  console.log('GY-US42 accepts ranging and reports no echo')
  near(v, 'angle', 1024)
  near(v, 'angleVolts', 256, 2)
  near(v, 'anglePulse', 2302, 50)
  console.log('AS5600 reports 90° over I²C, analog and PWM')
  near(v, 'muxAck', 0)
  near(v, 'mux', 1)
  near(v, 'selected0', 0, 15)
  near(v, 'selected1', 0, 15)
  near(v, 'isolated0', 1023, 6)
  near(v, 'isolated1', 1023, 6)
  near(v, 'disabled', 1023, 6)
  console.log('TCA9548A control transactions connect only the selected channel')
  near(v, 'idleHV', 1)
  near(v, 'idleLV', 675, 6)
  near(v, 'lowLV', 0, 40)
  near(v, 'lowHV', 0)
  console.log('BSS138 level shifter keeps the LV idle at 3.3 V and passes lows in both directions')
  near(v, 'color', 50000, 500)
  console.log('TCS3200 produces its 10 Hz dark output at full scaling')
  await r.host.end()
}
