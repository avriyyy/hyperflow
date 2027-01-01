import type { Element, I2CDevice, Model, Models, PartCtx } from '../types'
import { ms, second, us } from '../types'
import { dht } from './core'
import { clamp, num, switchTo } from './help'

type Response = ArrayLike<number> | (() => number)
type Send = (address: number) => Response
type Receive = (bytes: number[], address: number) => void

function packets(on: PartCtx, addresses: number[], receive: Receive, send: Send, sda = 'SDA', scl = 'SCL'): I2CDevice {
  let input: number[] = [], output: Response = [], at = 0, address = 0, writing = false
  const flush = () => {
    if (!writing) return
    writing = false
    if (input.length) receive(input, address)
  }
  const device: I2CDevice = {
    addresses,
    start(next, reads) {
      flush()
      if (!on.powered() || !addresses.includes(next)) return false
      address = next
      at = 0
      if (reads) output = send(address)
      else input = []
      writing = !reads
      return true
    },
    write(byte) {
      input.push(byte)
      return true
    },
    read() { return typeof output === 'function' ? output() : output[at++] ?? 0xff },
    stop: flush,
  }
  on.i2c(sda, scl, device)
  return device
}

type Registers = {
  start?(): void
  read?(reg: number): number | undefined
  write?(reg: number, value: number): void
}
type Address = (on: PartCtx) => number
const fixed = (address: number): Address => () => address
const selected = (address: number, pin?: string, high?: number): Address => (on) =>
  pin && on.volts(pin) > 1.5 && high !== undefined ? high : num(on.setting('address'), address)
function addressesOf(on: PartCtx, locate: Address, pins: string[] = []) {
  const addresses = [locate(on)]
  for (const pin of pins) on.watch(pin, () => { addresses[0] = locate(on) })
  return addresses
}
const be = (n: number) => [n >> 8 & 255, n & 255]
const le = (n: number) => be(n).reverse()
const word = (hi: number, lo: number) => hi * 256 + lo
const signed = (n: number) => Math.round(clamp(n, -32768, 32767))
const field = (on: PartCtx, name: string, fallback = 0) => num(on.feel(name), fallback)

function registers(on: PartCtx, locate: Address, configure: (memory: Uint8Array) => Registers | void, pins?: string[]): void {
  let pointer = 0, next = true
  const memory = new Uint8Array(256), actions = configure(memory)
  const addresses = addressesOf(on, locate, pins)
  on.i2c('SDA', 'SCL', {
    addresses,
    start(address, reads) {
      if (!on.powered() || address !== locate(on)) return false
      next = !reads
      if (reads) actions?.start?.()
      return true
    },
    write(value) {
      if (next) {
        pointer = value
        next = false
      } else {
        memory[pointer] = value
        actions?.write?.(pointer, value)
        pointer = (pointer + 1) & 255
      }
      return true
    },
    read() {
      const value = actions?.read?.(pointer) ?? memory[pointer]
      pointer = (pointer + 1) & 255
      return value
    },
    stop() {},
  })
}

function crc(bytes: number[], polynomial = 0x31, initial = 0xff) {
  let value = initial
  for (const byte of bytes) {
    value ^= byte
    for (let i = 0; i < 8; i++) value = ((value << 1) ^ (value & 128 ? polynomial : 0)) & 255
  }
  return value
}
function crcOneWire(bytes: number[]) {
  let value = 0
  for (const byte of bytes) {
    value ^= byte
    for (let i = 0; i < 8; i++) value = (value >> 1) ^ (value & 1 ? 0x8c : 0)
  }
  return value
}

let serial = 0
const ds18: Model = {
  start(on) {
    const id = ++serial
    const rom = [0x28, id & 255, id >> 8 & 255, id >> 16 & 255, id >>> 24, 0, 0]
    rom.push(crcOneWire(rom))
    let stage = 'idle', down = -1, maskUntil = 0, bits = 0, value = 0, pos = 0, search = 0
    let match = true, output: number[] = [], settings = [75, 70, 0x7f], saved = settings.slice()
    let temperature = 85 * 16, pending = temperature, ready = 0
    const bit = (bytes: number[], i: number) => (bytes[i >> 3] >> (i & 7)) & 1
    const pulse = (at: number, delay: number, width: number) => {
      maskUntil = at + delay + width + us
      on.wave('DQ', [[1, delay], [0, width], [1, us]], at)
      on.after(maskUntil - at, () => on.drive('DQ', null))
    }
    const send = (bytes: number[]) => {
      output = bytes
      pos = 0
      stage = 'send'
    }
    const command = (byte: number, at: number) => {
      if (stage === 'rom') {
        pos = search = 0
        if (byte === 0xf0 || (byte === 0xec && (temperature >> 4 >= settings[0] || temperature >> 4 <= settings[1]))) stage = 'search'
        else if (byte === 0x55) {
          match = true
          stage = 'match'
        }
        else if (byte === 0xcc) stage = 'function'
        else if (byte === 0x33) send(rom)
        else stage = 'idle'
        return
      }
      if (stage === 'match') {
        match &&= byte === rom[pos++]
        if (pos === 8) stage = match ? 'function' : 'idle'
        return
      }
      if (stage === 'settings') {
        settings[pos++] = byte
        if (pos === 3) {
          settings[2] = (settings[2] & 0x60) | 0x1f
          stage = 'idle'
        }
        return
      }
      if (stage !== 'function') return
      if (ready && at >= ready) {
        temperature = pending
        ready = 0
      }
      if (byte === 0x44) {
        const resolution = (settings[2] >> 5) & 3
        pending = Math.round(field(on, 'temperature', 25) * 16) & ~((1 << (3 - resolution)) - 1)
        ready = at + 750 * ms / (1 << (3 - resolution))
        stage = 'conversion'
      } else if (byte === 0xbe) {
        const data = [...le(temperature), ...settings, 0xff, 0x0c, 0x10]
        send([...data, crcOneWire(data)])
        on.show({ label: temperature / 16 + ' °C' })
      } else if (byte === 0xb4) send([0xff])
      else if (byte === 0x4e) {
        pos = 0
        stage = 'settings'
      }
      else {
        if (byte === 0x48) saved = settings.slice()
        if (byte === 0xb8) {
          settings = saved.slice()
          send([0xff])
          return
        }
        stage = 'idle'
      }
    }
    on.watch('DQ', (level, at) => {
      if (at < maskUntil) return
      if (!level) {
        down = at
        return
      }
      if (down < 0) return
      const width = at - down
      down = -1
      if (!on.powered()) return
      if (width >= 440 * us) {
        stage = 'rom'
        value = bits = 0
        pulse(at, 25 * us, 120 * us)
        return
      }
      const one = width < 30 * us ? 1 : 0
      let answer = 1
      if (stage === 'send') {
        answer = bit(output, pos++)
        if (pos === output.length * 8) stage = 'idle'
      } else if (stage === 'conversion') answer = at < ready ? 0 : 1
      else if (stage === 'search') {
        const own = bit(rom, pos)
        if (search === 0) {
          answer = own
          search = 1
        }
        else if (search === 1) {
          answer = 1 - own
          search = 2
        }
        else {
          search = 0
          if (own !== one) stage = 'idle'
          else if (++pos === 64) stage = 'function'
        }
      } else if (stage !== 'idle') {
        value |= one << bits
        if (++bits === 8) {
          command(value, at)
          value = bits = 0
        }
      }
      if (!answer && one) pulse(at, us, Math.max(1, 52 * us - width))
    })
    return {
      reset() {
        stage = 'idle'
        down = -1
      },
    }
  },
}

const sht31: Model = {
  start(on) {
    let command = 0, ready = 0, heater = false
    packets(on, addressesOf(on, selected(0x44, 'ADDR', 0x45), ['ADDR']), (bytes) => {
      command = word(bytes[0], bytes[1] ?? 0)
      if (command === 0x306d || command === 0x3066 || command === 0x30a2) heater = command === 0x306d
      if (command >> 8 === 0x24 || command >> 8 === 0x2c) ready = on.now() + 15 * ms
    }, () => {
      if (command === 0xf32d) {
        const status = [heater ? 0x20 : 0, 0]
        return [...status, crc(status)]
      }
      if (on.now() < ready && command >> 8 !== 0x2c) return []
      const temperature = be(Math.round((field(on, 'temperature') + 45) * 65535 / 175))
      const humidity = be(Math.round(field(on, 'humidity') * 65535 / 100))
      return [...temperature, crc(temperature), ...humidity, crc(humidity)]
    })
  },
}

const aht20: Model = {
  start(on) {
    let status = 8, ready = 0
    packets(on, [0x38], ([command]) => {
      if (command === 0xac) ready = on.now() + 75 * ms
      if (command === 0xba || command === 0xbe || command === 0xe1) {
        status = 8
        ready = 0
      }
    }, () => {
      const h = Math.round(clamp(field(on, 'humidity') / 100) * 0xfffff)
      const t = Math.round(clamp((field(on, 'temperature') + 50) / 200) * 0xfffff)
      const data = [status | (on.now() < ready ? 128 : 0), h >> 12, h >> 4 & 255, (h & 15) << 4 | t >> 16, t >> 8 & 255, t & 255]
      return [...data, crc(data)]
    })
  },
}

const bh1750: Model = {
  start(on) {
    let mode = 0, mt = 69, result = 0, ready = 0
    packets(on, addressesOf(on, selected(0x23, 'ADDR', 0x5c), ['ADDR']), (bytes) => {
      for (const command of bytes) {
        if (command === 0) mode = 0
        else if (command === 7) result = 0
        else if ((command & 0xe0) === 0x40) mt = (mt & 31) | ((command & 7) << 5)
        else if ((command & 0xe0) === 0x60) mt = (mt & 224) | (command & 31)
        else if (command >= 0x10 && command <= 0x23) {
          mode = command
          ready = on.now() + ((mode & 3) === 3 ? 16 : 120) * ms * mt / 69
        }
      }
    }, () => {
      if (mode && on.now() >= ready) {
        result = Math.round(clamp(field(on, 'light') * 1.2 * mt / 69 * ((mode & 3) === 1 ? 2 : 1), 0, 65535))
        if (mode & 0x20) mode = 0
      }
      return be(result)
    })
  },
}

const adc20 = (n: number) => {
  const raw = Math.round(clamp(n, 0, 0xfffff))
  return [raw >> 12, raw >> 4 & 255, (raw & 15) << 4]
}
const bme280: Model = {
  start(on) {
    registers(on, selected(0x76), (reg) => {
      reg[0xd0] = 0x60
      reg.set([16384, 16384, 0, 32768].flatMap(le), 0x88)
      reg.set(le(128), 0xe1)
      return {
        start() {
          reg.set(adc20(1048576 - field(on, 'pressure') * 100 * 32768 / 6250), 0xf7)
          reg.set(adc20(262144 + field(on, 'temperature') * 5120), 0xfa)
          reg.set(be(Math.round(field(on, 'humidity') * 512)), 0xfd)
        },
      }
    })
  },
}

const bmp180: Model = {
  start(on) {
    registers(on, fixed(0x77), (reg) => {
      reg[0xd0] = 0x55
      reg.set([0, 0, 0, 32768, 32768, 32768, 0, 0, 0, 0, 1].flatMap(be), 0xaa)
      return {
        write(address, command) {
          if (address !== 0xf4) return
          reg[address] &= ~0x20
          if ((command & 0x1f) === 0x0e) {
            reg.set(be(32768 + Math.round(field(on, 'temperature') * 160)), 0xf6)
          } else if ((command & 0x3f) === 0x34) {
            const want = field(on, 'pressure') * 100
            let base = want
            for (let i = 0; i < 3; i++) base = want - ((Math.floor((base / 256) ** 2) * 3038 / 65536 + base * -7357 / 65536 + 3791) / 16)
            const raw = Math.round(base * 32768 / 100000 * (1 << (command >> 6))) << (8 - (command >> 6))
            reg.set([raw >> 16, raw >> 8 & 255, raw & 255], 0xf6)
          }
        },
      }
    })
  },
}

const mpu6050: Model = {
  start(on) {
    registers(on, selected(0x68, 'AD0', 0x69), (reg) => {
      const reset = () => {
        reg.fill(0)
        reg[0x6b] = 0x40
        reg[0x75] = 0x68
      }
      reset()
      return {
        start() {
          const gyro = [131, 65.5, 32.8, 16.4][reg[0x1b] >> 3 & 3]
          const accel = 16384 >> (reg[0x1c] >> 3 & 3)
          const values = ['ax', 'ay', 'az'].map((name) => signed(field(on, name) * accel))
          values.push(Math.round((25 - 36.53) * 340))
          for (const name of ['gx', 'gy', 'gz']) values.push(signed(field(on, name) * gyro))
          reg.set(values.flatMap(be), 0x3b)
          reg[0x3a] = reg[0x6b] & 0x40 ? 0 : 1
        },
        write(address, value) { if (address === 0x6b && value & 0x80) reset() },
      }
    }, ['AD0'])
  },
}

function eeprom(on: PartCtx, address: number, size: number, page: number) {
  const bytes = new Uint8Array(size).fill(255)
  let pointer = 0, count = 0, offset = 0, ready = 0
  const pending: number[] = []
  const finish = () => {
    if (!pending.length) return
    const base = offset - offset % page
    for (const key of Object.keys(pending)) bytes[base + Number(key)] = pending[Number(key)]
    pointer = base + (offset + count - 2) % page
    pending.length = 0
    ready = on.now() + 5 * ms
  }
  on.i2c('SDA', 'SCL', {
    addresses: [address],
    start(_address, reads) {
      finish()
      count = reads ? -1 : 0
      return on.powered() && on.now() >= ready
    },
    write(byte) {
      if (count === 0) offset = byte << 8
      else if (count === 1) pointer = offset = (offset | byte) % size
      else {
        pending[(offset + count - 2) % page] = byte
      }
      count++
      return true
    },
    read() {
      const byte = bytes[pointer]
      pointer = (pointer + 1) % size
      return byte
    },
    stop: finish,
  })
}

const bcd = (n: number) => (Math.floor(n / 10) << 4) | n % 10
const decimal = (n: number) => (n >> 4) * 10 + (n & 15)
function rtc(compensated: boolean): Model {
  return {
    start(on) {
      eeprom(on, compensated ? 0x57 : 0x50, 4096, 32)
      const reg = new Uint8Array(64)
        let stamp = Date.UTC(2000, 0, 1), since = 0, pointer = 0, running = compensated
      let hourMode = false, dayOffset = 0
      reg[compensated ? 0x0f : 0] = 0x80
      if (compensated) {
        reg[0x0e] = 0x1c
        reg[0x11] = 25
      }
      const update = () => {
        const date = new Date(stamp + (running ? Math.floor((on.now() - since) / second) * 1000 : 0))
        const hours = date.getUTCHours(), alarm = hourMode ? 0x40 | (hours >= 12 ? 0x20 : 0) | bcd(hours % 12 || 12) : bcd(hours)
        reg.set([bcd(date.getUTCSeconds()) | (!compensated && !running ? 0x80 : 0),
          bcd(date.getUTCMinutes()), alarm, (date.getUTCDay() + dayOffset + 7) % 7 + 1,
          bcd(date.getUTCDate()), bcd(date.getUTCMonth() + 1) | (compensated && date.getUTCFullYear() >= 2100 ? 0x80 : 0), bcd(date.getUTCFullYear() % 100)])
      }
      const size = compensated ? 0x13 : 64
      packets(on, [0x68], ([first, ...data]) => {
        pointer = first % size
        update()
        const clock = data.length > 0 && pointer < 7
        for (const value of data) {
          reg[pointer] = value
          pointer = (pointer + 1) % size
        }
        if (!clock) return
        const hours = reg[2]
        hourMode = !!(hours & 0x40)
        const year = 2000 + decimal(reg[6]) + (compensated && reg[5] & 0x80 ? 100 : 0)
        stamp = Date.UTC(year, decimal(reg[5] & 0x1f) - 1, decimal(reg[4] & 0x3f),
          hourMode ? decimal(hours & 0x1f) % 12 + (hours & 0x20 ? 12 : 0) : decimal(hours & 0x3f),
          decimal(reg[1] & 0x7f), decimal(reg[0] & 0x7f))
        dayOffset = (reg[3] & 7) - 1 - new Date(stamp).getUTCDay()
        since = on.now()
        running = compensated || !(reg[0] & 0x80)
      }, () => {
        update()
        return () => {
          const value = reg[pointer]
          pointer = (pointer + 1) % size
          return value
        }
      })
    },
  }
}

function wordRegisters(on: PartCtx, addresses: number[], read: (reg: number) => number, write: (reg: number, value: number) => void) {
  let pointer = 0
  packets(on, addresses, ([reg, hi, lo]) => {
    pointer = reg
    if (lo !== undefined) write(reg, word(hi, lo))
  }, () => be(read(pointer)))
}

const ina219: Model = {
  inside: () => [{ id: 'shunt', is: 'resistor', a: 'VIN+', b: 'VIN-', ohms: 0.1 }],
  start(on) {
    let config = 0x399f, calibration = 0
    wordRegisters(on, [selected(0x40)(on)], (reg) => {
      const gain = 1 << (config >> 11 & 3)
      const shunt = Math.round(clamp(on.amps('shunt') * 10000, -4000 * gain, 4000 * gain))
      const voltage = Math.round(clamp(on.volts('VIN-'), 0, config & 0x2000 ? 32 : 16) / 0.004)
      const current = Math.trunc(shunt * calibration / 4096)
      if (reg === 0) return config
      if (reg === 1) return shunt
      if (reg === 2) return (voltage << 3) | 2 | (Math.abs(current) > 32767 ? 1 : 0)
      if (reg === 3) return Math.max(0, Math.trunc(current * voltage / 5000))
      if (reg === 4) return signed(current)
      if (reg === 5) return calibration
      return 0
    }, (reg, value) => {
      if (reg === 0) {
        config = value & 0x8000 ? 0x399f : value
        if (value & 0x8000) calibration = 0
      } else if (reg === 5) calibration = value & 0xfffe
    })
  },
}

const ads1115: Model = {
  start(on) {
    const addresses = addressesOf(on, selected(0x48, 'ADDR', 0x49), ['ADDR'])
    const reg = new Uint16Array([0, 0x8583, 0x8000, 0x7fff])
    let due = 0
    wordRegisters(on, addresses, (index) => {
      const config = reg[1], mux = (config >> 12) & 7
      const idle = on.now() >= due
      if (index === 1) return config & 0x7fff | (idle ? 0x8000 : 0)
      if (index === 0 && idle) {
        const a = mux < 4 ? (mux === 3 ? 2 : 0) : mux - 4
        const b = mux === 0 ? 1 : mux === 1 ? 3 : mux === 2 ? 2 : 3
        const voltage = on.volts('A' + a) - (mux < 4 ? on.volts('A' + b) : 0)
        const full = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256][(config >> 9) & 7]
        reg[0] = signed(voltage / full * 32768)
      }
      return reg[index] ?? 0
    }, (index, value) => {
      if (!index || index > 3) return
      reg[index] = value
      if (index === 1) due = second / [8, 16, 32, 64, 128, 250, 475, 860][value >> 5 & 7] + on.now()
    })
  },
}

const mcp4725: Model = {
  start(on) {
    let value = 0, saved = 0, mode = 0, savedMode = 0, ready = 0, powered = false
    const tell = () => {
      if (!on.powered() || mode) on.drive('OUT', null)
      else on.analog('OUT', on.volts('VCC') * value / 4096)
    }
    packets(on, addressesOf(on, selected(0x60, 'A0', 0x61), ['A0']), ([command, a, b]) => {
      if (a === undefined) return
      if (command >> 6 === 0) {
        value = (command & 15) << 8 | a
        mode = command >> 4 & 3
      } else if ((command & 0xe0) === 0x40 || (command & 0xe0) === 0x60) {
        if (b === undefined) return
        value = (a << 4) | (b >> 4)
        mode = command >> 1 & 3
        if (command & 0x20) {
          saved = value
          savedMode = mode
          ready = on.now() + 25 * ms
        }
      }
      tell()
    }, () => [(on.now() >= ready ? 128 : 0) | mode << 1, value >> 4, (value & 15) << 4, savedMode << 5 | saved >> 8, saved & 255])
    return { tick() {
      const now = on.powered()
      if (now === powered) return
      powered = now
      if (now) {
        value = saved
        mode = savedMode
      }
      tell()
    } }
  },
}

const mcp3008: Model = {
  start(on) {
    let phase = 0, result = 0
    on.spi({ sck: 'CLK', data: 'DIN', answer: 'DOUT', cs: 'CS/SHDN' }, {
      chosen() { phase = 0 },
      transfer(byte) {
        if (!on.powered() || on.volts('VDD') < 2.5 || on.volts('VREF') < 0.25) return 255
        if (phase === 0) {
          if (byte & 1) phase = 1
          return 0
        }
        if (phase === 1) {
          const channel = byte >> 4 & 7
          const reference = on.volts('VREF') - on.volts('AGND')
          const voltage = on.volts('CH' + channel) - on.volts(byte & 0x80 ? 'AGND' : 'CH' + (channel ^ 1))
          result = Math.floor(clamp(voltage / reference * 1024, 0, 1023))
          phase = 2
          return result >> 8
        }
        if (phase !== 2) return 0
        phase = 3
        return result & 255
      },
    })
  },
}

const ports = Array.from({ length: 8 }, (_, i) => 'P' + i)
const pcf8574: Model = {
  inside: () => ports.flatMap((pin): Element[] => [
    { id: pin + 'up', is: 'resistor', a: pin, b: 'VCC', ohms: 50_000 },
    { id: pin + 'down', is: 'switch', a: pin, b: 'GND', closed: false },
  ]),
  start(on) {
    let latch = 255, last = 255, powered = false, irq = false
    const outputs = () => {
      for (let i = 0; i < ports.length; i++) on.put(ports[i] + 'down', { closed: powered && !(latch & (1 << i)) })
    }
    const sample = () => ports.reduce((mask, pin, i) => mask | (on.level(pin) << i), 0)
    const interrupt = (active: boolean) => {
      if (active !== irq) {
        irq = active
        on.drive('INT', active ? 0 : null)
      }
    }
    const clear = () => {
      last = sample()
      interrupt(false)
    }
    packets(on, [selected(0x20)(on)], (bytes) => {
      latch = bytes.at(-1)!
      outputs()
      clear()
    }, () => {
      clear()
      return [last]
    })
    return { tick() {
      const now = on.powered()
      if (now !== powered) {
        powered = now
        if (!now) latch = 255
        outputs()
        clear()
      }
      if (now) interrupt(!!((sample() ^ last) & latch))
    } }
  },
}

const pwmPins = Array.from({ length: 16 }, (_, i) => 'PWM' + i)
const pca9685: Model = {
  start(on) {
    let refresh = () => {}
    registers(on, fixed(0x40), (reg) => {
      reg[0] = 1
      reg[1] = 4
      reg[0xfe] = 0x1e
      const last = new Float64Array(16).fill(-1)
      const timers: (() => void)[] = []
      const cancel = (i: number) => { timers[i]?.() }
      refresh = () => {
        const power = on.powered() && !(reg[0] & 0x10) && on.volts('OE') < 1.5
        const period = (reg[0xfe] + 1) * 4096 * second / 25_000_000
        for (let i = 0; i < pwmPins.length; i++) {
          const addr = 6 + i * 4
          const begin = word(reg[addr + 1] & 15, reg[addr])
          const end = word(reg[addr + 3] & 15, reg[addr + 2])
          const alwaysOff = !power || !!(reg[addr + 3] & 16)
          const alwaysOn = !alwaysOff && !!(reg[addr + 1] & 16)
          const width = alwaysOff ? 0 : alwaysOn ? 4096 : (end - begin + 4096) % 4096
          const inverted = !!(reg[1] & 0x10)
          const timing = width === 0 || width === 4096 ? width : begin * 4097 + width + 4097 + reg[0xfe] * 2 ** 25
          const signature = power ? timing * 2 + Number(inverted) : -2
          if (signature === last[i]) continue
          last[i] = signature
          cancel(i)
          const pin = pwmPins[i]
          const high = inverted ? 0 : 1, low = inverted ? 1 : 0
          on.drive(pin, power ? alwaysOn ? high : low : on.powered() ? 0 : null)
          if (width <= 0 || width >= 4096) continue
          const pulse = () => {
            on.drive(pin, high)
            timers[i] = on.after(width * period / 4096, gap)
          }
          const gap = () => {
            on.drive(pin, low)
            timers[i] = on.after(period - width * period / 4096, pulse)
          }
          timers[i] = on.after(period * begin / 4096, pulse)
        }
      }
      return {
        write(address, value) {
          if (address >= 0xfa && address <= 0xfd) {
            for (let offset = 6 + address - 0xfa; offset < 70; offset += 4) reg[offset] = value
          }
        },
      }
    })
    return { tick: () => refresh() }
  },
}

const adxl345: Model = {
  start(on) {
    registers(on, selected(0x53, 'SDO', 0x1d), (reg) => {
      reg[0] = 0xe5
      reg[0x2c] = 0x0a
      return {
        start() {
          const format = reg[0x31]
          const scale = (format & 8) ? 256 : 256 >> (format & 3)
          const moving = reg[0x2d] & 8
          reg.set([0, 0, moving ? scale : 0].flatMap((n, i) => le(n + 4 * ((reg[0x1e + i] << 24) >> 24))), 0x32)
          reg[0x30] = moving ? 0x80 : 0
        },
      }
    }, ['SDO'])
  },
}

const hmc5883l: Model = {
  start(on) {
    registers(on, fixed(0x1e), (reg) => {
      reg.set([0x10, 0x20, 1])
      reg.set([0x48, 0x34, 0x33], 0x0a)
      return {
        start() {
          const gain = [1370, 1090, 820, 660, 440, 390, 330, 230][reg[1] >> 5]
          reg.set([...be(Math.round(0.25 * gain)), ...be(Math.round(0.4 * gain)), 0, 0], 3)
          reg[9] = 1
        },
      }
    })
  },
}

const as5600: Model = {
  start(on) {
    let memory: Uint8Array, dirty = true, last = -1, cancel: (() => void) | undefined
    const update = (raw: number) => {
      const reg = memory
      const start = word(reg[1] & 15, reg[2]), end = word(reg[3] & 15, reg[4])
      const span = word(reg[5] & 15, reg[6]) || ((end - start + 4096) % 4096) || 4096
      const angle = Math.round(clamp((raw - start + 4096) % 4096 * 4096 / span, 0, 4095))
      reg.set([...be(raw), ...be(angle)], 0x0c)
      return angle
    }
    const raw = () => on.volts('DIR') > 1.5 ? 3072 : 1024
    registers(on, fixed(0x36), (reg) => {
      memory = reg
      reg[0x0b] = 0x20
      reg[0x1a] = 128
      reg[0x1b] = 0x08
      return {
        start: () => { update(raw()) },
        write: (address) => { if (address >= 1 && address <= 8) dirty = true },
      }
    })
    return { tick() {
      const angle = on.powered() ? raw() : -1
      if (angle === last && !dirty) return
      dirty = false
      last = angle
      cancel?.()
      if (angle < 0) {
        on.drive('OUT', null)
        return
      }
      const value = update(angle)
      const mode = memory[8] >> 4 & 3
      if (mode < 2) {
        const scale = mode ? 0.1 + 0.8 * value / 4095 : value / 4095
        on.analog('OUT', scale * on.volts('VCC'))
      } else if (mode === 2) {
        const period = second / (115 << (memory[8] >> 6))
        const width = period * (128 + value) / 4351
        const up = () => {
          on.drive('OUT', 1)
          cancel = on.after(width, down)
        }
        const down = () => {
          on.drive('OUT', 0)
          cancel = on.after(period - width, up)
        }
        up()
      } else on.drive('OUT', null)
    } }
  },
}

const apds9960: Model = {
  start(on) {
    registers(on, fixed(0x39), (reg) => {
      reg[0x92] = 0xab
      return {
        start() {
          const enabled = (reg[0x80] & 1) !== 0
          reg[0x93] = enabled ? (reg[0x80] >> 1 & 1) | (reg[0x80] >> 1 & 2) : 0
        },
      }
    })
  },
}

const gyUs42: Model = {
  start(on) {
    let complete = 0
    packets(on, [0x70], (bytes) => {
      if (bytes.at(-1) === 0x51) complete = on.now() + 100 * ms
    }, () => be(complete && on.now() >= complete ? 0xffff : 0), 'DT', 'CR')
  },
}

const tca9548a: Model = {
  inside: () => [
    { id: 'reset', is: 'resistor', a: 'RST', b: 'VIN', ohms: 10_000 },
    ...ports.flatMap((_, i) => [switchTo('sda' + i, 'SDA', 'SD' + i), switchTo('scl' + i, 'SCL', 'SC' + i)]),
  ],
  start(on) {
    let active = 0
    const select = (value: number) => {
      const changed = active ^ value
      active = value
      for (let i = 0; i < 8; i++) {
        const bit = 1 << i
        if (!(changed & bit)) continue
        on.put('sda' + i, { closed: !!(value & bit) })
        on.put('scl' + i, { closed: !!(value & bit) })
      }
    }
    const pins = ['A0', 'A1', 'A2']
    const addresses = addressesOf(on, (part) => 0x70 | pins.reduce((value, pin, i) => value | (Number(part.volts(pin) > 1.5) << i), 0), pins)
    packets(on, addresses, (bytes) => { if (on.volts('RST') > 0.8) select(bytes.at(-1)!) }, () => [active])
    return { tick() { if (active && (!on.powered() || on.volts('RST') < 0.8)) select(0) } }
  },
}

const levelShifter: Model = {
  inside: () => Array.from({ length: 4 }, (_, i): Element[] => [
    { id: 'low' + i, is: 'resistor', a: 'LV', b: 'LV' + (i + 1), ohms: 10_000 },
    { id: 'high' + i, is: 'resistor', a: 'HV', b: 'HV' + (i + 1), ohms: 10_000 },
    { id: 'q' + i, is: 'nmos', g: 'LV', d: 'HV' + (i + 1), s: 'LV' + (i + 1), threshold: 1.3, ohms: 4 },
  ]).flat(),
}

const loadCell: Model = {
  inside: () => [
    { id: 'plus', is: 'resistor', a: 'E+', b: 'A+', ohms: 350 },
    { id: 'minus', is: 'resistor', a: 'A+', b: 'E-', ohms: 350 },
    { id: 'top', is: 'resistor', a: 'E+', b: 'A-', ohms: 350 },
    { id: 'bottom', is: 'resistor', a: 'A-', b: 'E-', ohms: 350 },
  ],
  start(on) {
    const weigh = () => {
      const mass = clamp(field(on, 'mass'), 0, 5)
      const shift = 350 * 2 * mass / 5000
      on.put('plus', { ohms: 350 - shift })
      on.put('minus', { ohms: 350 + shift })
      on.show({ label: mass + ' kg' })
    }
    weigh()
    return { feels: weigh }
  },
}

const hx711: Model = {
  inside: () => [
    { id: 'excitation', is: 'source', a: 'E+', b: 'E-', volts: 0, ohms: 1, open: true },
    { id: 'return', is: 'resistor', a: 'E-', b: 'GND', ohms: 0.01 },
  ],
  start(on) {
    let powered = false, available = false, high = false, sleep = false
    let due = 0, since = 0, pulses = 0, raw = 0, gain = 128
    const begin = () => {
      pulses = 0
      available = false
      due = on.now() + 100 * ms
      on.drive('DT', 1)
    }
    on.watch('SCK', (level, at) => {
      high = !!level
      if (high) {
        since = at
        if (!powered || sleep || !available) return
        if (++pulses <= 24) on.drive('DT', (raw >> (24 - pulses) & 1) as 0 | 1)
        else on.drive('DT', 1)
      } else if (sleep) {
        sleep = false
        gain = 128
        begin()
      } else if (available && pulses >= 25) {
        due = at + 100 * ms
      }
    })
    return {
      tick() {
        const now = on.now(), live = on.powered()
        if (live !== powered) {
          powered = live
          on.put('excitation', { open: !live, volts: Math.min(on.volts('VCC'), 4.3) })
          if (live) begin()
          else on.drive('DT', null)
        }
        if (!live) return
        if (high && now - since >= 60 * us) {
          if (!sleep) {
            sleep = true
            available = false
            on.drive('DT', 1)
          }
          return
        }
        if (now < due || (available && pulses < 25)) return
        if (pulses >= 25) gain = pulses === 26 ? 32 : pulses === 27 ? 64 : 128
        const ref = on.volts('E+') - on.volts('E-')
        const attached = Math.abs(on.amps('excitation')) > 0.0005
        const channel = gain === 32 ? 'B' : 'A'
        const volts = attached || gain === 32 ? on.volts(channel + '+') - on.volts(channel + '-') : field(on, 'signal') / 1000
        raw = Math.round(clamp(volts * gain * 2 ** 24 / (ref || 4.3), -0x800000, 0x7fffff))
        pulses = 0
        available = true
        on.drive('DT', 0)
      },
    }
  },
}

const nmea = (body: string) => {
  let sum = 0
  for (let i = 0; i < body.length; i++) sum ^= body.charCodeAt(i)
  return '$' + body + '*' + sum.toString(16).padStart(2, '0').toUpperCase() + '\r\n'
}
const gps: Model = {
  start(on) {
    const baud = 9600
    const send = on.uart({ tx: 'TX', rx: 'RX' }, baud, () => {})
    const byte = [0]
    let due = 0, text = '', offset = 0
    const transmit = () => {
      if (!on.powered() || offset >= text.length) return
      byte[0] = text.charCodeAt(offset++)
      send(byte)
      on.after(10 * second / baud, transmit)
    }
    return {
      tick() {
        const now = on.now()
        if (!on.powered() || now < due) return
        due = now + second
        text = nmea('GPRMC,,V,,,,,,,,,N') + nmea('GPGGA,,,,,,0,00,99.99,,,,,,')
        offset = 0
        transmit()
      },
    }
  },
}

const rc522: Model = {
  inside: () => [{ id: 'reset', is: 'resistor', a: 'RST', b: '3.3V', ohms: 10_000 }],
  start(on) {
    const reg = new Uint8Array(64), fifo: number[] = []
    let address = -1, reading = false
    const reset = () => {
      reg.fill(0)
      reg[0x01] = 0x20
      reg[0x2a] = 0x80
      reg[0x37] = 0x92
      fifo.length = 0
    }
    reset()
    on.watch('RST', (level) => { if (!level) reset() })
    on.spi({ sck: 'SCK', data: 'MOSI', answer: 'MISO', cs: 'SDA' }, {
      chosen() { address = -1 },
      transfer(byte) {
        if (!on.powered() || on.volts('RST') < 1) return 255
        if (address === -1) {
          address = (byte >> 1) & 63
          reading = !!(byte & 128)
          return 0
        }
        if (reading) {
          if (address === 9) return fifo.shift() ?? 0
          if (address === 10) return fifo.length
          return reg[address]
        }
        if (address === 1 && byte === 0x0f) reset()
        else if (address === 4 || address === 5) reg[address] &= ~(byte & 0x7f)
        else if (address === 9 && fifo.length < 64) fifo.push(byte)
        else if (address === 10 && byte & 128) fifo.length = 0
        else {
          reg[address] = byte
          if (address === 0x0d && byte & 128 && reg[1] === 0x0c) reg[4] |= 1
        }
        return 0
      },
    })
  },
}

const tcs3200: Model = {
  start(on) {
    let state = -1, pulse = 0, output: 0 | 1 = 0
    return { tick() {
      const power = on.powered()
      const scale = power ? on.level('S0') * 2 + on.level('S1') : 0
      const filter = power ? on.level('S2') * 2 + on.level('S3') : 0
      const next = scale * 4 + filter
      if (next !== state) {
        state = next
        pulse = on.now()
        output = 0
        if (!scale) on.drive('OUT', null)
      }
      if (!scale || on.now() < pulse) return
      // With no light setting, the photodiodes are dark and only the dark frequency remains.
      const half = second / (10 * [0, 0.02, 0.2, 1][scale] * 2)
      output = output ? 0 : 1
      on.drive('OUT', output)
      pulse = on.now() + half
    } }
  },
}

function fat16() {
  const blockSize = 512, blocks = 8192, fatSize = 32
  const sectors = new Map<number, Uint8Array>()
  const blank = new Uint8Array(blockSize)
  const boot = new Uint8Array(blockSize)
  boot.set([0xeb, 0x3c, 0x90])
  boot.set(new TextEncoder().encode('MSDOS5.0'), 3)
  const data = new DataView(boot.buffer)
  data.setUint16(11, blockSize, true)
  boot[13] = 1
  data.setUint16(14, 1, true)
  boot[16] = 2
  data.setUint16(17, 64, true)
  data.setUint16(19, blocks, true)
  boot[21] = 0xf8
  data.setUint16(22, fatSize, true)
  data.setUint16(24, 32, true)
  data.setUint16(26, 64, true)
  boot[36] = 0x80
  boot[38] = 0x29
  data.setUint32(39, 1, true)
  boot.set(new TextEncoder().encode('NO NAME    FAT16   '), 43)
  boot.set([0x55, 0xaa], 510)
  sectors.set(0, boot)
  const first = new Uint8Array(blockSize)
  first.set([0xf8, 0xff, 0xff, 0xff])
  sectors.set(1, first)
  sectors.set(1 + fatSize, first.slice())
  return { sectors, blank, blocks }
}
const sdCard: Model = {
  start(on) {
    const { sectors, blank, blocks } = fat16()
    const command: number[] = []
    const cid = [3, 0x48, 0x46, 0x43, 0x41, 0x52, 0x44, 0x31, 0x10, 0, 0, 0, 1, 0x01, 0x21, 1]
    const csd = [0, 0x0e, 0, 0x32, 0x5b, 0x59, 0, 0xff, 0xc0, 0, 0xff, 0x80, 0x0a, 0x40, 0, 1]
    let idle = true, app = false, response: ArrayLike<number> = [], pos = 0
    let writeBlock = -1, writeAt = -1, writeData: Uint8Array | undefined
    let multiRead = -1, multiWrite = false
    const reply = (bytes: ArrayLike<number>) => {
      response = bytes
      pos = 0
    }
    const block = (data: ArrayLike<number>, status: number[] = []) => reply([...status, 0xff, 0xfe, ...Array.from(data), 0xff, 0xff])
    const process = () => {
      const op = command[0] & 63
      const argument = ((command[1] << 24) | (command[2] << 16) | (command[3] << 8) | command[4]) >>> 0
      const address = argument / 512
      const status = idle ? 1 : 0
      const extended = app
      app = op === 55
      command.length = 0
      if (op === 0) {
        idle = true
        multiRead = -1
        reply([1])
        return
      }
      if (op === 8) {
        reply([status, 0, 0, 1, 0xaa])
        return
      }
      if (op === 55) {
        reply([status])
        return
      }
      if (op === 41 && extended) {
        idle = false
        reply([0])
        return
      }
      if (op === 58) {
        reply([status, idle ? 0 : 0x80, 0xff, 0x80, 0])
        return
      }
      if (idle) {
        reply([status | 4])
        return
      }
      if (op === 9) block(csd, [0])
      else if (op === 10) block(cid, [0])
      else if (op === 12) {
        multiRead = -1
        reply([255, 0])
      }
      else if (op === 13) reply([0, 0])
      else if (op === 16) reply([argument === 512 ? 0 : 0x40])
      else if (op === 23 && extended) reply([0])
      else if (op === 17 || op === 18) {
        if (!Number.isInteger(address) || address >= blocks) {
          reply([0x20])
          return
        }
        block(sectors.get(address) ?? blank, [0])
        if (op === 18) multiRead = address + 1
      } else if (op === 24 || op === 25) {
        if (!Number.isInteger(address) || address >= blocks) {
          reply([0x20])
          return
        }
        writeBlock = address
        multiWrite = op === 25
        reply([0])
      } else reply([4])
    }
    on.spi({ sck: 'SCK', data: 'MOSI', answer: 'MISO', cs: 'CS' }, {
      chosen(yes) {
        if (yes) return
        command.length = 0
        multiRead = writeBlock = writeAt = -1
        writeData = undefined
        reply([])
      },
      transfer(byte) {
        if (!on.powered()) return 255
        if (pos < response.length) return response[pos++]
        if (writeBlock >= 0) {
          if (writeAt < 0) {
            if (byte === (multiWrite ? 0xfc : 0xfe)) {
              writeData = new Uint8Array(512)
              writeAt = 0
            }
            else if (multiWrite && byte === 0xfd) writeBlock = -1
          } else {
            if (writeAt < 512) writeData![writeAt] = byte
            if (++writeAt === 514) {
              const valid = writeBlock < blocks
              if (valid) sectors.set(writeBlock, writeData!)
              writeBlock = multiWrite ? writeBlock + 1 : -1
              writeAt = -1
              reply([valid ? 5 : 13, 0, 255])
            }
          }
          return 255
        }
        if (command.length || (byte & 0xc0) === 0x40) {
          command.push(byte)
          if (command.length === 6) process()
          return 255
        }
        if (multiRead >= 0 && multiRead < blocks && byte === 255) {
          block(sectors.get(multiRead++) ?? blank)
          return response[pos++]
        }
        return 255
      },
    })
  },
}

const max30102: Model = {
  start(on) {
    const reg = new Uint8Array(256), fifo = new Uint32Array(64)
    let pointer = 0, due = 0, byte = 0, count = 0, phase = 0, irq = false
    const reset = () => {
      reg.fill(0)
      reg[0xfe] = 3
      reg[0xff] = 0x15
      count = byte = 0
    }
    reset()
    const interrupt = () => {
      const active = on.powered() && !!(reg[0] & reg[2] || reg[1] & reg[3])
      if (active !== irq) {
        irq = active
        on.drive('INT', active ? 0 : null)
      }
    }
    const redAndIr = () => (reg[9] & 7) !== 2
    packets(on, [0x57], ([address, ...bytes]) => {
      pointer = address
      for (const value of bytes) {
        reg[pointer] = value
        if (pointer === 9 && value & 0x40) reset()
        else if (pointer === 4 || pointer === 6) {
          byte = 0
          count = (reg[4] - reg[6]) & 31
        }
        else if (pointer === 0x21 && value & 1) {
          reg[0x1f] = 25
          reg[0x20] = 0
          reg[0x21] = 0
          reg[1] |= 2
        }
        pointer = (pointer + 1) & 255
      }
      interrupt()
    }, () => () => {
      if (pointer === 7) {
        if (!count) return 0
        const value = fifo[reg[6] * 2 + Math.floor(byte / 3)] >> (16 - byte % 3 * 8) & 255
        if (++byte === (redAndIr() ? 6 : 3)) {
          reg[6] = (reg[6] + 1) & 31
          count--
          byte = 0
        }
        reg[0] &= ~0x40
        interrupt()
        return value
      }
      const value = reg[pointer]
      if (pointer <= 1) {
        reg[pointer] = 0
        interrupt()
      }
      pointer = (pointer + 1) & 255
      return value
    })
    const frequencies = [50, 100, 200, 400, 800, 1000, 1600, 3200]
    return { tick() {
      const now = on.now()
      const mode = reg[9] & 7
      if (!on.powered() || reg[9] & 0x80 || (mode !== 2 && mode !== 3 && mode !== 7)) {
        due = 0
        if (irq) interrupt()
        return
      }
      if (now < due) return
      const interval = second * (1 << Math.min(reg[8] >> 5, 5)) / frequencies[reg[0x0a] >> 2 & 7]
      if (!due) due = now
      while (due <= now) {
        phase = (phase + interval / second * field(on, 'pulse') / 60) % 1
        const ac = 0.025 * Math.sin(phase * 2 * Math.PI)
        const ratio = clamp((110 - field(on, 'oxygen')) / 25, 0, 4.4)
        const index = reg[4] * 2
        const bits = (reg[0x0a] & 3) + 15
        const mask = 0x3ffff & ~((1 << (18 - bits)) - 1)
        if (count === 32) {
          reg[5] = Math.min(31, reg[5] + 1)
          if (!(reg[8] & 0x10)) {
            due += interval
            continue
          }
          reg[6] = (reg[6] + 1) & 31
          byte = 0
        } else count++
        fifo[index] = Math.min(0x3ffff, Math.round(100000 * reg[0x0c] / 31 * (1 + ac * ratio))) & mask
        fifo[index + 1] = Math.min(0x3ffff, Math.round(100000 * reg[0x0d] / 31 * (1 + ac))) & mask
        reg[4] = (reg[4] + 1) & 31
        reg[0] |= 0x40
        if (count >= 32 - (reg[8] & 15)) reg[0] |= 0x80
        due += interval
      }
      interrupt()
    } }
  },
}

export const bus: Models = {
  'dht11-module': {
    inside: () => [{ id: 'pull', is: 'resistor', a: 'VCC', b: 'DATA', ohms: 10_000 }],
    start: dht((t, h) => {
      const temperature = Math.round(t * 10), humidity = Math.round(h * 10)
      return [Math.floor(humidity / 10), humidity % 10, Math.floor(temperature / 10), temperature % 10]
    }),
  },
  'ds18b20-probe': ds18,
  'ds18b20-to92': ds18,
  'sht31-i2c': sht31,
  'aht20-i2c': aht20,
  'bh1750-i2c': bh1750,
  'bme280-i2c': bme280,
  'bmp180-i2c': bmp180,
  'mpu6050-i2c': mpu6050,
  'eeprom-at24c256': { start: (on) => eeprom(on, 0x50, 32768, 64) },
  'rtc-ds1307': rtc(false),
  'rtc-ds3231': rtc(true),
  'ina219-i2c': ina219,
  'ads1115-i2c': ads1115,
  'mcp4725-i2c': mcp4725,
  'mcp3008-dip16': mcp3008,
  'pcf8574-module': pcf8574,
  'pca9685-16ch': pca9685,
  'adxl345-i2c': adxl345,
  'hmc5883l-i2c': hmc5883l,
  'as5600-i2c': as5600,
  'apds9960-i2c': apds9960,
  'gy-us42': gyUs42,
  'tca9548a-i2c': tca9548a,
  'level-shifter-4ch': levelShifter,
  'load-cell-bar': loadCell,
  'hx711-module': hx711,
  'gps-neo6m': gps,
  'rfid-rc522': rc522,
  tcs3200,
  'sd-card-module': sdCard,
  'max30102-i2c': max30102,
}
