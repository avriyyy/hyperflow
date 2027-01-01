import type { Model, Models, PartCtx } from '../types'
import { ms } from '../types'
import { num } from './help'

// Host gives all its parts the same clock function.
function medium<T>() {
  const runs = new WeakMap<PartCtx['now'], T[]>()
  return (on: PartCtx, receiver: T) => {
    let peers = runs.get(on.now)
    if (!peers) runs.set(on.now, peers = [])
    peers.push(receiver)
    return peers
  }
}

const bytes = (text: string) => Array.from(text, c => c.charCodeAt(0))
const serial = { rx: 'RXD', tx: 'TXD' }
const links = medium<{ on: PartCtx; band: string; ready(): boolean; send(data: number[]): void }>()
const link: Model = {
  start(on) {
    const id = on.part.id, e32 = id === 'lora-e32', classic = id.startsWith('hc-')
    const band = classic ? 'spp' : id
    const ready = () => on.powered() && !(id === 'hc-05' && on.level('EN')) && !(e32 && (on.level('M0') || on.level('M1')))
    const peers = links(on, { on, band, ready, send: data => send(data) })
    const peer = () => {
      for (const p of peers) if (p.on !== on && p.band === band && p.ready()) return p
    }
    let command = '', name = id.toUpperCase(), role = 0, state = -1, cancel: (() => void) | undefined
    const respond = () => {
      const cmd = command.trim()
      command = ''
      let reply = ''
      if (cmd === 'AT') reply = 'OK'
      else if (cmd === 'AT+NAME?') reply = classic ? '+NAME:' + name + '\r\nOK' : 'OK+NAME:' + name
      else if (cmd.startsWith('AT+NAME')) {
        name = cmd.slice(7).replace(/^=/, '')
        reply = id === 'hc-06' ? 'OKsetname' : classic ? 'OK' : 'OK+Set:' + name
      } else if (cmd === 'AT+ROLE?' && id === 'hc-05') reply = '+ROLE:' + role + '\r\nOK'
      else if (cmd === 'AT+ROLE?' && !classic) reply = 'OK+Get:' + role
      else if (id === 'hc-05' && /^AT\+ROLE=[012]$/.test(cmd)) {
        role = Number(cmd.at(-1))
        reply = 'OK'
      } else if (!classic && /^AT\+ROLE[01]$/.test(cmd)) {
        role = Number(cmd.at(-1))
        reply = 'OK+Set:' + role
      } else if (cmd === 'AT+UART?' && id === 'hc-05') reply = '+UART:9600,0,0\r\nOK'
      else if (id === 'hc-05') reply = 'ERROR'
      if (on.powered() && reply) send(bytes(reply + (id === 'hc-05' ? '\r\n' : '')))
    }
    // Release STATE before sampling EN at power-up.
    if (id === 'hc-05') on.drive('STATE', null)
    const baud = id === 'hc-05' && on.level('EN') ? 38400 : 9600
    const send = on.uart(serial, baud, b => {
      const other = ready() && peer()
      if (other) {
        on.show({ air: 'sends' })
        other.on.show({ air: 'hears' })
        other.send([b])
      } else if (!e32 && (id !== 'hc-05' || !ready())) {
        command = (command + String.fromCharCode(b)).slice(-64)
        cancel?.()
        cancel = on.after(4 * ms, respond)
      }
    })
    return {
      tick() {
        const next = !on.powered() ? -1 : ready() && (e32 || peer()) ? 1 : 0
        if (next === state) return
        state = next
        if (id !== 'hc-06') on.drive(e32 ? 'AUX' : 'STATE', next < 0 ? null : next ? 1 : 0)
      },
    }
  },
}

export const radio: Models = {
  'hc-05': link,
  'hc-06': link,
  'hm-10': link,
  'lora-e32': link,
}

const nordic = medium<(source: PartCtx, channel: number, rate: number, address: number[], data: number[]) => boolean>()
radio.nrf24l01 = {
  start(on) {
    const r = new Uint8Array(32)
    r.set([8, 63, 3, 3, 3, 2, 14, 0, 0, 0, 231, 194, 195, 196, 197, 198])
    const addresses = new Map([[10, Array(5).fill(231)], [11, Array(5).fill(194)], [16, Array(5).fill(231)]])
    const rx: { pipe: number; data: number[] }[] = [], tx: { ack: boolean; data: number[] }[] = []
    const width = () => (r[3] & 3) + 2
    const rate = () => r[6] & 0x28
    const irq = () => on.drive('IRQ', r[7] & ~r[0] & 0x70 ? 0 : 1)
    const status = () => r[7] | ((rx[0]?.pipe ?? 7) << 1) | Number(tx.length === 3)
    const peers = nordic(on, (source, channel, speed, address, data) => {
      if (source === on || !on.powered() || !on.level('CE') || (r[0] & 3) !== 3 || r[5] !== channel || rate() !== speed || width() !== address.length || rx.length === 3) return false
      for (let pipe = 0; pipe < 6; pipe++) {
        if (!(r[2] & (1 << pipe))) continue
        const base = addresses.get(pipe ? 11 : 10)!
        if (!address.every((v, i) => v === (pipe > 1 && !i ? r[10 + pipe] : base[i]))) continue
        if (!(r[29] & 4 && r[28] & (1 << pipe)) && r[17 + pipe] !== data.length) continue
        rx.push({ pipe, data })
        r[7] |= 64
        irq()
        on.show({ air: 'hears' })
        return !!(r[1] & (1 << pipe))
      }
      return false
    })
    const transmit = () => {
      if (!on.powered() || (r[0] & 3) !== 2 || !tx.length || r[7] & 16) return
      const address = addresses.get(16)!.slice(0, width())
      let ack = false
      on.show({ air: 'sends' })
      for (const receive of peers) if (receive(on, r[5], rate(), address, tx[0].data)) ack = true
      if (!tx[0].ack || !(r[1] & 1) || (ack && address.every((v, i) => addresses.get(10)![i] === v))) {
        tx.shift()
        r[7] |= 32
      } else r[7] |= 16
      irq()
    }
    on.watch('CE', high => { if (high) transmit() })
    let cmd = -1, at = 0, payload: number[] = []
    on.spi({ sck: 'SCK', data: 'MOSI', answer: 'MISO', cs: 'CSN' }, {
      chosen(yes) {
        if (!yes && cmd === 0x61) rx.shift()
        if (!yes && (cmd === 0xa0 || cmd === 0xb0) && tx.length < 3) {
          tx.push({ data: payload, ack: cmd === 0xa0 })
          if (on.level('CE')) transmit()
        }
        cmd = -1
        at = 0
      },
      transfer(b) {
        if (cmd < 0) {
          cmd = b
          if (cmd === 0xe1) tx.length = 0
          if (cmd === 0xe2) rx.length = 0
          if (cmd === 0xa0 || cmd === 0xb0) payload = []
          return status()
        }
        const reg = cmd & 31, addr = addresses.get(reg), i = at++
        if (cmd === 0x61) return rx[0]?.data[i] ?? 0
        if (cmd === 0x60) return rx[0]?.data.length ?? 0
        if (cmd < 32) {
          if (reg === 7) return status()
          if (reg === 23) return (tx.length ? tx.length === 3 ? 32 : 0 : 16) | (rx.length ? rx.length === 3 ? 2 : 0 : 1)
          return addr ? addr[i] : r[reg]
        }
        if (cmd < 64) {
          if (reg === 7) r[7] &= ~(b & 0x70)
          else if (addr) addr[i] = b
          else r[reg] = b
          if (!reg || reg === 7) irq()
        } else if ((cmd === 0xa0 || cmd === 0xb0) && i < 32) payload.push(b)
        return status()
      },
    })
  },
}

const lora = medium<(source: PartCtx, settings: Uint8Array, data: Uint8Array) => void>()
radio['lora-ra02-sx1278'] = {
  start(on) {
    const r = new Uint8Array(128), fifo = new Uint8Array(256)
    const reset = () => {
      r.fill(0)
      r[0x42] = 0x12
      r[0x39] = 0x12
      r[0x1d] = 0x72
      r[0x1e] = 0x74
    }
    reset()
    on.watch('RESET', high => { if (!high) reset() })
    const irq = () => on.drive('DIO0', r[18] & ~r[17] & (r[64] & 64 ? 8 : 64) ? 1 : 0)
    const peers = lora(on, (source, settings, data) => {
      const mode = r[1] & 7
      if (source === on || !on.powered() || (mode !== 5 && mode !== 6)) return
      if ([6, 7, 8, 0x39].some(i => r[i] !== settings[i]) || (r[29] ^ settings[29]) & 0xf1 || (r[30] ^ settings[30]) & 0xf0) return
      r[16] = r[15]
      data.forEach((b, i) => { fifo[(i + r[16]) & 255] = b })
      r[19] = data.length
      r[18] |= 64
      if (mode === 6) r[1] = 0x81
      irq()
      on.show({ air: 'hears' })
    })
    let cmd = -1
    on.spi({ sck: 'SCK', data: 'MOSI', answer: 'MISO', cs: 'NSS' }, {
      chosen() { cmd = -1 },
      transfer(b) {
        if (cmd < 0) { cmd = b; return 0 }
        const reg = cmd & 127, write = cmd & 128
        if (!reg) {
          const i = r[13]++
          if (write) fifo[i] = b
          return fifo[i]
        }
        cmd++
        if (!write) return r[reg]
        if (reg === 18) r[18] &= ~b
        else r[reg] = b
        if (reg === 1 && (b & 0x87) === 0x83) {
          const data = Uint8Array.from({ length: r[34] }, (_, i) => fifo[(r[14] + i) & 255])
          for (const receive of peers) receive(on, r, data)
          on.show({ air: 'sends' })
          r[18] |= 8
          r[1] = 0x81
        }
        if ([1, 17, 18, 64].includes(reg)) irq()
        return 0
      },
    })
  },
}

const ask = medium<PartCtx>()
radio['rf433-rx'] = { start(on) { ask(on, on) } }
radio['rf433-tx'] = {
  start(on) {
    const receivers = ask(on, on)
    on.watch('DATA', level => {
      if (!on.powered()) return
      on.show({ air: 'sends' })
      for (const rx of receivers) if (rx.part.id === 'rf433-rx' && rx.powered()) {
        rx.drive('DATA', level)
        rx.show({ air: 'hears' })
      }
    })
  },
}

// Mark both wires, so a missing or crossed conductor cannot carry a frame.
function wired(on: PartCtx, a: string, b: string, deliver: (matches: (p: PartCtx) => boolean) => void) {
  on.analog(a, 3.5)
  on.analog(b, 1.5)
  deliver(p => p.powered() && p.volts(a) > 2.7 && p.volts(b) > 1 && p.volts(b) < 2.3)
  on.drive(a, null)
  on.drive(b, null)
}

const rs = medium<{ on: PartCtx; send(data: number[]): void }>()
radio['rs485-max485'] = {
  start(on) {
    const peers = rs(on, { on, send: data => send(data) })
    const send = on.uart({ rx: 'DI', tx: 'RO' }, 9600, byte => {
      if (!on.level('DE')) return
      wired(on, 'A', 'B', matches => {
        for (const p of peers) if (!p.on.level('RE') && matches(p.on)) p.send([byte])
      })
    })
  },
}

const can = medium<{ on: PartCtx; r: Uint8Array; receive(frame: Uint8Array): void }>()
radio['can-mcp2515'] = {
  start(on) {
    const r = new Uint8Array(256)
    const irq = () => on.drive('INT', r[43] & r[44] ? 0 : 1)
    const reset = () => {
      r.fill(0)
      r[14] = 0x80
      r[15] = 0x87
      irq()
    }
    const receive = (frame: Uint8Array) => {
      const slot = r[44] & 1
      if (r[44] & (1 << slot)) { r[45] |= 0x80; return }
      r.set(frame, 0x61 + slot * 16)
      r[44] |= 1 << slot
      irq()
    }
    const peers = can(on, { on, r, receive })
    const transmit = (addr: number) => {
      const frame = r.slice(addr + 1, addr + 14)
      let ack = false
      if (r[14] === 64) {
        receive(frame)
        ack = true
      } else if (!r[14]) wired(on, 'CANH', 'CANL', matches => {
        for (const p of peers) {
          if (p.on === on || !matches(p.on) || ![0, 96].includes(p.r[14]) || ![40, 41, 42].every(i => p.r[i] === r[i])) continue
          p.receive(frame)
          if (!p.r[14]) ack = true
        }
      })
      r[addr] = ack ? 0 : 16
      if (ack) r[44] |= 4 << ((addr - 48) >> 4)
      irq()
    }
    let cmd = -1, addr = -1, mask = -1
    on.spi({ sck: 'SCK', data: 'SI', answer: 'SO', cs: 'CS' }, {
      chosen() { cmd = addr = mask = -1 },
      transfer(b) {
        if (cmd < 0) {
          cmd = b
          if (cmd === 0xc0) reset()
          if ((cmd & 0xf8) === 0x80) for (let i = 0; i < 3; i++) if (cmd & (1 << i)) transmit(48 + i * 16)
        } else if (cmd === 0xa0) return r[44] & 3
        else if (addr < 0) addr = b
        else if (cmd === 3) return r[addr++]
        else if (cmd === 5 && mask < 0) mask = b
        else if (cmd === 2 || cmd === 5) {
          r[addr] = (r[addr] & ~mask) | (b & mask)
          if (addr === 15) r[14] = r[15] & 0xe0
          if ([48, 64, 80].includes(addr) && r[addr] & 8) transmit(addr)
          if (addr === 43 || addr === 44) irq()
          addr++
        }
        return 0
      },
    })
  },
}

const word = (n: number) => [n >> 8 & 255, n & 255]
const sum = (data: number[]) => data.reduce((a, b) => a + b, 0)
const ttl = { rx: 'RX', tx: 'TX' }
radio['dfplayer-mini'] = {
  start(on) {
    let volume = 20, track = 0, playing = false, power = false
    const show = () => {
      on.drive('BUSY', power ? playing ? 0 : 1 : null)
      on.show({ sound: playing ? { hz: 440, level: volume / 30 } : undefined, label: playing ? 'Track ' + track : undefined })
    }
    const reply = (cmd: number, value: number) => {
      const data = [255, 6, cmd, 0, ...word(value)]
      send([126, ...data, ...word(-sum(data)), 239])
    }
    const frame: number[] = []
    const send = on.uart(ttl, 9600, b => {
      if (!frame.length && b !== 126) return
      frame.push(b)
      if (frame.length < 10) return
      const f = frame.splice(0), cmd = f[3], value = f[5] * 256 + f[6]
      if (b !== 239 || (sum(f.slice(1, 7)) + f[7] * 256 + f[8]) & 65535) return
      if (cmd === 12) {
        playing = false
        if (f[4]) reply(0x41, 0)
        reply(0x3f, 2)
      } else {
        if (cmd === 6) volume = Math.min(30, value)
        if (cmd === 3 || cmd === 0x12) { track = value; playing = true }
        if (cmd === 13) playing = !!track
        if (cmd === 14 || cmd === 22) playing = false
        if (cmd === 0x43) reply(cmd, volume)
        else if (f[4]) reply(0x41, 0)
      }
      show()
    })
    return {
      tick() {
        if (power === on.powered()) return
        power = !power
        playing = false
        show()
      },
    }
  },
}

radio['fingerprint-as608'] = {
  start(on) {
    const packet: number[] = []
    const send = on.uart(ttl, 57600, b => {
      if (!packet.length && b !== 0xef) return
      packet.push(b)
      if (packet.length < 9) return
      const size = packet[7] * 256 + packet[8]
      if (size > 256) packet.length = 0
      if (packet.length < size + 9) return
      const f = packet.splice(0)
      if (f[1] !== 1 || f[6] !== 1 || (sum(f.slice(6, -2)) & 65535) !== f[f.length - 2] * 256 + b) return
      let result = [1]
      if (f[9] === 0x13) result = [sum(f.slice(10, -2)) ? 0x13 : 0]
      if (f[9] === 1) result = [2]
      if (f[9] === 0x1d) result = [0, 0, 0]
      if (f[9] === 0x0f) result = [0, ...word(0), ...word(9), ...word(162), ...word(3), ...f.slice(2, 6), ...word(2), ...word(6)]
      const data = [7, ...word(result.length + 2), ...result]
      send([...f.slice(0, 6), ...data, ...word(sum(data))])
    })
  },
}

radio['nfc-pn532'] = {
  start(on) {
    const input: number[] = [], output: number[][] = []
    const irq = () => on.drive('IRQ', output.length ? 0 : 1)
    const command = () => {
      const f = input.splice(0)
      if (f.length < 9 || f[2] !== 255 || f[5] !== 0xd4 || (sum(f.slice(3)) & 255)) return
      const cmd = f[6]
      const data = [0xd5, cmd + 1]
      if (cmd === 2) data.push(0x32, 1, 6, 7)
      else if (cmd === 0x4a) {
        data.push(0)
        on.show({ label: 'No card' })
      }
      output.length = 0
      output.push([0, 0, 255, 0, 255, 0], [0, 0, 255, data.length, -data.length & 255, ...data, -sum(data) & 255, 0])
      irq()
    }
    let at = 0, reads = false
    on.i2c('SDA', 'SCL', {
      addresses: [0x24],
      start(_, read) { reads = read; at = 0; return on.powered() },
      write(b) { input.push(b); return true },
      read() { return at++ ? output[0]?.[at - 2] ?? 0 : Number(!!output.length) },
      stop() {
        if (!reads) command()
        else if (at > 1) { output.shift(); irq() }
      },
    })
    let op = 0
    on.spi({ sck: 'SCK', data: 'MOSI', answer: 'MISO', cs: 'SS' }, {
      chosen(yes) {
        if (!yes && op === 1) command()
        if (!yes && op === 3) { output.shift(); irq() }
        op = at = 0
      },
      transfer(b) {
        if (!op) op = b
        else if (op === 1) input.push(b)
        else if (op === 2) return Number(!!output.length)
        else if (op === 3) return output[0]?.[at++] ?? 0
        return 0
      },
    })
  },
}

radio['vl53l0x-i2c'] = {
  inside: () => [
    { id: 'up', is: 'resistor', a: 'SHDN', b: 'VIN', ohms: 10000 },
    { id: 'rail', is: 'source', a: '2V8', b: 'GND', volts: 2.8, ohms: 1, open: true },
  ],
  start(on) {
    const pages = Array.from({ length: 8 }, () => new Uint8Array(256)), addresses = [0x29]
    let page = 0, at = 0, first = true, power = false
    pages[0][0xc0] = 0xee
    pages[0].fill(255, 0xb0, 0xb6)
    pages[7][0x92] = 0x8c
    on.i2c('SDA', 'SCL', {
      addresses,
      start() { first = true; return on.powered() && !!on.level('SHDN') },
      write(b) {
        if (first) { first = false; at = b; return true }
        const reg = at++ & 255
        pages[page][reg] = b
        if (reg === 255) page = b & 7
        else if (!page && reg === 0x8a) addresses[0] = b & 127
        else if (!page && !reg && b) {
          pages[0][0] &= 254
          pages[0][0x13] = 4
        }
        return true
      },
      read() {
        const reg = at++ & 255
        if (page === 7 && reg === 0x83) return 1
        if (!page && reg === 0x1e) {
          const mm = Math.round(num(on.feel('distance'), 350))
          pages[0].set(word(mm), reg)
          on.show({ sense: mm, label: mm + ' mm' })
        }
        return pages[page][reg]
      },
      stop() {},
    })
    return {
      tick() {
        if (power === on.powered()) return
        power = !power
        on.put('rail', { open: !power })
      },
    }
  },
}

radio.sim800l = {
  start(on) {
    let input = '', number = '', text = false, count = 0
    const answer = (line: string) => send(bytes('\r\n' + line + '\r\n'))
    const send = on.uart(serial, 9600, b => {
      if (number) {
        if (b === 26 || b === 27) {
          if (b === 26) {
            on.show({ air: 'sends', label: number + ': ' + input })
            answer('+CMGS: ' + ++count + '\r\n\r\nOK')
          } else answer('OK')
          number = input = ''
        } else if (input || b !== 10) input = (input + String.fromCharCode(b)).slice(0, 160)
        return
      }
      if (b !== 13 && b !== 10) {
        input = (input + String.fromCharCode(b)).slice(-256)
        return
      }
      const cmd = input.trim().toUpperCase()
      input = ''
      if (!cmd) return
      const recipient = cmd.match(/^AT\+CMGS="(\+?\d+)"$/)
      if (recipient && text) {
        number = recipient[1]
        send(bytes('\r\n> '))
      } else if (cmd === 'AT+CREG?') answer('+CREG: 0,1\r\n\r\nOK')
      else if (cmd === 'AT+CPIN?') answer('+CPIN: READY\r\n\r\nOK')
      else if (/^AT\+CMGF=[01]$/.test(cmd)) { text = cmd.endsWith('1'); answer('OK') }
      else answer(/^(AT|ATE[01])$/.test(cmd) ? 'OK' : 'ERROR')
    })
  },
}

function crc(data: number[]) {
  let value = 65535
  for (const b of data) {
    value ^= b
    for (let i = 0; i < 8; i++) value = (value >> 1) ^ (value & 1 ? 0xa001 : 0)
  }
  return value
}

radio['pzem-004t'] = {
  start(on) {
    const frame: number[] = [], holding = [2300, 1]
    let last = 0, energy = 0
    const send = on.uart(ttl, 9600, b => {
      if (on.now() - last > 4 * ms) frame.length = 0
      last = on.now()
      if (!frame.length && b !== 248 && b !== holding[1]) return
      frame.push(b)
      if (frame.length < (frame[1] === 0x42 ? 4 : 8)) return
      const f = frame.splice(0)
      if (crc(f)) return
      const [addr, cmd] = f, reg = f[2] * 256 + f[3], count = f[4] * 256 + f[5]
      const reply = (data: number[]) => send([...data, ...word(crc(data)).reverse()])
      if (cmd === 0x42) { energy = 0; send(f); return }
      if (cmd === 6 && (reg === 1 || reg === 2 && count > 0 && count <= 247)) {
        holding[reg - 1] = count
        send(f)
        return
      }
      const v = num(on.feel('voltage')), a = num(on.feel('current')), pf = num(on.feel('factor'), 1)
      const ma = Math.round(a * 1000), power = Math.round(v * a * pf * 10), wh = Math.floor(energy)
      const values = cmd === 4 ? [Math.round(v * 10), ma, ma >> 16, power, power >> 16, wh, wh >> 16, Math.round(num(on.feel('frequency'), 50) * 10), Math.round(pf * 100), power > holding[0] * 10 ? 65535 : 0] : holding
      const start = cmd === 4 ? reg : reg - 1
      if (cmd !== 3 && cmd !== 4) reply([addr, cmd | 128, 1])
      else if (start < 0 || !count || start + count > values.length) reply([addr, cmd | 128, 2])
      else reply([addr, cmd, count * 2, ...values.slice(start, start + count).flatMap(word)])
    })
    return {
      tick() {
        if (on.powered()) energy += num(on.feel('voltage')) * num(on.feel('current')) * num(on.feel('factor'), 1) / 3600000
      },
    }
  },
}

radio['breadboard-power-mb102'] = {
  inside: () => [
    { id: 'five', is: 'source', a: '5V', b: 'GND', volts: 5, ohms: 0.15, open: true },
    { id: 'low', is: 'source', a: '3V3', b: 'GND', volts: 3.3, ohms: 0.15, open: true },
  ],
  start(on) {
    let power = false
    return {
      tick() {
        const vin = on.part.pins.VIN ? on.volts('VIN') : num(on.feel('input'))
        if (power === (vin >= 6.5)) return
        power = !power
        on.put('five', { open: !power })
        on.put('low', { open: !power })
      },
    }
  },
}

radio['usb-ttl-ch340'] = {
  inside: () => [
    { id: 'usb', is: 'source', a: 'VCC', b: 'GND', volts: 5, ohms: 0.25 },
    { id: 'idle', is: 'resistor', a: 'TXD', b: 'VCC', ohms: 100 },
  ],
}

// A representative motional branch in parallel with the holder capacitance.
radio['crystal-16mhz'] = {
  inside: () => [
    { id: 'holder', is: 'capacitor', a: '1', b: '2', farads: 4e-12 },
    { id: 'spring', is: 'capacitor', a: '1', b: '~x', farads: 1e-14 },
    { id: 'mass', is: 'inductor', a: '~x', b: '2', henries: 1 / ((2 * Math.PI * 16e6) ** 2 * 1e-14), ohms: 40 },
  ],
}
