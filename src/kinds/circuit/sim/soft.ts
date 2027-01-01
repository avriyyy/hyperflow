// Buses that a library makes with plain pins (shiftOut, SoftwareSerial, a display on any two pins), read back from the edges.
import type { I2CDevice, Ns, SPIDevice } from './types'

type Level = 0 | 1
export type Line = { level(): Level; drive(level: Level | null): void }

// Mode 0: data counts when the clock rises, the answer changes when it falls.
export function softSPI(data: Line, answer: Line | undefined, device: SPIDevice & { chosen?(yes: boolean): void }, always: boolean) {
  let on = always,
    n = 0,
    byte = 0,
    back = 0
  return {
    chosen(yes: boolean) {
      if (yes === on) return
      on = yes
      n = byte = back = 0
      if (!on) answer?.drive(null)
      device.chosen?.(yes)
    },
    clock(level: Level) {
      if (!on) return
      if (level) {
        byte = ((byte << 1) | data.level()) & 255
        if (++n === 8) {
          back = device.transfer(byte)
          n = byte = 0
        }
      } else if (answer) {
        answer.drive(((back >> 7) & 1) as Level)
        back = (back << 1) & 255
      }
    },
    byte: (value: number) => (on ? device.transfer(value) : undefined),
    get on() {
      return on
    },
  }
}

export function softI2C(sda: Line, find: (address: number, reads: boolean) => I2CDevice | undefined) {
  let device: I2CDevice | undefined,
    state: 'idle' | 'address' | 'write' | 'read' = 'idle',
    n = 0,
    byte = 0,
    scl: Level = 1
  const end = () => {
    device?.stop()
    device = undefined
    state = 'idle'
    sda.drive(null)
  }
  return {
    data(level: Level) {
      if (!scl) return
      // It moves while the clock is high: a start or a stop.
      if (level) return end()
      device?.stop()
      device = undefined
      state = 'address'
      n = byte = 0
    },
    clock(level: Level) {
      scl = level
      if (state === 'idle') return
      if (level) {
        if (n < 8 && state !== 'read') byte = ((byte << 1) | sda.level()) & 255
        else if (n === 8 && state === 'read' && sda.level()) return void ((state = 'idle'), device?.stop(), (device = undefined))
        n++
        return
      }
      if (n === 8) {
        if (state === 'read') return sda.drive(null)
        let ok: boolean
        if (state === 'address') {
          device = find(byte >> 1, !!(byte & 1))
          ok = !!device
        } else ok = device!.write(byte)
        if (!ok) return
        sda.drive(0)
        return
      }
      if (n === 9) {
        sda.drive(null)
        if (state === 'address') {
          if (!device) return void (state = 'idle')
          state = byte & 1 ? 'read' : 'write'
        }
        n = 0
        byte = state === 'read' ? device!.read() : 0
      }
      if (state === 'read' && n < 8) sda.drive((byte >> (7 - n)) & 1 ? null : 0)
    },
  }
}

export function softUART(baud: number, got: (byte: number) => void) {
  const bit = 1e9 / baud
  let began: Ns = -1,
    last: Ns = 0,
    level: Level = 1,
    bits = 0,
    n = 0
  // How far the byte has come by this time, with the level that lasted until now.
  const fill = (at: Ns) => {
    const until = Math.min(9, Math.floor((at - began) / bit + 0.5))
    for (; n < until; n++) if (n) bits |= level << (n - 1)
    if (n < 9) return
    const byte = bits
    began = -1
    got(byte)
  }
  return {
    edge(now: Level, at: Ns) {
      if (began >= 0) fill(at)
      if (began < 0 && !now && level) {
        began = at
        bits = n = 0
      }
      level = now
      last = at
    },
    // A byte that ends in ones has no last edge.
    rest(at: Ns) {
      if (began >= 0 && at - began > bit * 9.4) fill(at)
      return last
    },
  }
}
export function frames(baud: number, bytes: Iterable<number>) {
  const bit = Math.round(1e9 / baud),
    out: [Level, Ns][] = []
  const put = (level: Level) => (out.at(-1)?.[0] === level ? (out.at(-1)![1] += bit) : out.push([level, bit]))
  for (const b of bytes) {
    put(0)
    for (let i = 0; i < 8; i++) put(((b >> i) & 1) as Level)
    put(1)
  }
  return out
}
