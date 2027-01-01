import { ms, second, us, type Element, type Model, type Models, type PartCtx, type Shown } from '../types'
import { clamp, colors, glow, lamp, lampLife } from './help'

type Screen = NonNullable<Shown['screen']>
type Light = NonNullable<Shown['light']>
const segment = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP']
const names = (count: number, prefix = 'led-') => Array.from({ length: count }, (_, i) => prefix + (i + 1))
const digitNames = (count: number) => names(count, '').flatMap((d) => segment.map((s) => (count === 1 ? '' : d + '-') + s.toLowerCase()))

function lights(on: PartCtx, keys: string[], color = colors.red) {
  const previous = new Uint8Array(keys.length)
  return (level: (i: number) => number) => {
    let light: Light | undefined
    for (let i = 0; i < keys.length; i++) {
      const value = Math.round(clamp(level(i)) * 250)
      if (previous[i] === value) continue
      previous[i] = value
      light ??= {}
      light[keys[i]] = { on: value / 250, color }
    }
    if (light) on.show({ light })
  }
}

function panel(on: PartCtx, paint: () => void, reset: () => void) {
  let dirty = true, was = false, next = 0
  const change = () => { dirty = true }
  const clear = () => { reset(); change() }
  return {
    change,
    running: {
      reset: clear,
      tick() {
        const powered = on.powered()
        if (was && !powered) clear()
        if (powered !== was) change()
        was = powered
        if (!dirty || on.now() < next) return
        dirty = false
        next = on.now() + second / 30
        paint()
      },
    },
  }
}

function connectI2c(on: PartCtx, fallback: number, begin: (reads: boolean) => boolean, write: (byte: number) => void, read = () => 255) {
  on.i2c('SDA', 'SCL', {
    addresses: [Number(on.setting('address') ?? fallback)],
    start: (_address, reads) => on.powered() && begin(reads),
    write(byte) {
      if (!on.powered()) return false
      write(byte)
      return true
    },
    read: () => on.powered() ? read() : 255,
    stop() {},
  })
}

function oled(h: number, sh1106 = false): Model {
  return { start(on) {
    const w = 128, stride = sh1106 ? 132 : w, pages = h / 8
    const ram = new Uint8Array(stride * pages)
    let col = 0, page = 0, x0 = 0, x1 = stride - 1, p0 = 0, p1 = pages - 1, mode = 2
    let enabled = false, inverse = false, all = false, mirror = false, reverse = false, start = 0, offset = 0, contrast = 127
    let command = 0, remaining = 0, arg = 0, control = -1
    const idle: Screen = { w, h }
    let previous: Screen | undefined
    const screen = panel(on, () => {
      if (!on.powered() || !enabled) {
        if (previous !== idle) on.show({ screen: previous = idle })
        return
      }
      const mono = new Uint8Array(w * h)
      const brightness = Math.round(128 + contrast / 2)
      for (let y = 0; y < h; y++) {
        const line = ((reverse ? y : h - 1 - y) + start - offset + h) % h
        for (let x = 0; x < w; x++) {
          const byte = ram[(line >> 3) * stride + (mirror ? x : w - 1 - x) + (sh1106 ? 2 : 0)]
          if (all || !!(byte & (1 << (line & 7))) !== inverse) mono[y * w + x] = brightness
        }
      }
      if (!previous?.mono || mono.some((b, i) => b !== previous!.mono![i])) on.show({ screen: previous = { w, h, mono } })
    }, () => {
      ram.fill(0)
      col = page = x0 = p0 = start = offset = remaining = 0
      x1 = stride - 1
      p1 = pages - 1
      mode = 2
      contrast = 127
      enabled = inverse = all = mirror = reverse = false
    })
    const cmd = (b: number) => {
      if (remaining) {
        if (command === 0x20) mode = b & 3
        if (command === 0x21) {
          if (arg === 0) col = x0 = b & 127
          else x1 = Math.max(x0, b & 127)
        }
        if (command === 0x22) {
          if (arg === 0) page = p0 = b % pages
          else p1 = Math.max(p0, b % pages)
        }
        if (command === 0x81) { contrast = b; screen.change() }
        if (command === 0xd3) { offset = b % h; screen.change() }
        arg++
        remaining--
        return
      }
      command = b
      arg = 0
      if (!sh1106 && b === 0x20) remaining = 1
      else if (!sh1106 && (b === 0x21 || b === 0x22 || b === 0xa3)) remaining = 2
      else if (b === 0x26 || b === 0x27) remaining = 6
      else if (b === 0x29 || b === 0x2a) remaining = 5
      else if ([0x81, 0x8d, 0xa8, 0xad, 0xd3, 0xd5, 0xd9, 0xda, 0xdb].includes(b)) remaining = 1
      else if (b < 0x10) col = (col & 0xf0) | b
      else if (b < 0x20) col = (col & 15) | ((b & 15) << 4)
      else if ((b & 0xf8) === 0xb0) page = (b & 7) % pages
      else {
        if ((b & 0xc0) === 0x40) start = (b & 63) % h
        else if ((b & 0xfe) === 0xa0) mirror = !!(b & 1)
        else if ((b & 0xfe) === 0xa4) all = !!(b & 1)
        else if ((b & 0xfe) === 0xa6) inverse = !!(b & 1)
        else if ((b & 0xfe) === 0xae) enabled = !!(b & 1)
        else if (b === 0xc0 || b === 0xc8) reverse = !!(b & 8)
        else return
        screen.change()
      }
    }
    connectI2c(on, 0x3c, (read) => { control = -1; return !read }, (b) => {
      if (control < 0) { control = b; return }
      if (!(control & 0x40)) cmd(b)
      else {
        if (col < stride && ram[page * stride + col] !== b) {
          ram[page * stride + col] = b
          screen.change()
        }
        if (mode === 1) {
          if (++page > p1) { page = p0; col = col >= x1 ? x0 : col + 1 }
        } else if (++col > (mode === 0 ? x1 : stride - 1)) {
          col = mode === 0 ? x0 : 0
          if (mode === 0) page = page >= p1 ? p0 : page + 1
        }
      }
      if (control & 0x80) control = -1
    })
    return screen.running
  } }
}

function lcd(w: number, h: number, backpack: boolean): Model {
  return {
    inside: backpack ? undefined : () => [
      { id: 'backlight-r', is: 'resistor', a: 'A', b: '~backlight', ohms: 100 },
      lamp('backlight', '~backlight', 'K', 'white'),
    ],
    start(on) {
      const ram = new Uint8Array(104).fill(32), glyph = new Uint8Array(64)
      let four = false, waiting = false, upper = 0, address = 0, shift = 0
      let cgram = false, forward = true, move = false, visible = false, lines = true
      let backlight = false, port = 255, lastBacklight: boolean | undefined
      let last: Screen | undefined, previousLight: boolean | undefined
      const screen = panel(on, () => {
        const powered = on.powered(), lit = powered && backlight
        const text = Array.from({ length: h }, (_, row) => {
          const base = (row & 1) * 64 + (row >> 1) * w
          let line = ''
          for (let i = 0; i < w; i++) line += powered && visible ? String.fromCharCode(ram[(base & 64) + ((base & 63) + i + shift) % 40]) : ' '
          return line
        })
        const glyphs = Array.from({ length: 8 }, (_, i) => Array.from(glyph.subarray(i * 8, i * 8 + 8)))
        if (!last || previousLight !== lit || text.some((s, i) => s !== last!.text![i]) || glyph.some((b, i) => b !== last!.glyphs![i >> 3][i & 7])) {
          on.show({ screen: last = { w, h, text, glyphs }, light: { backlight: { on: lit ? 1 : 0 } } })
          previousLight = lit
        }
      }, () => {
        ram.fill(32)
        glyph.fill(0)
        four = waiting = cgram = move = visible = backlight = false
        forward = lines = true
        address = shift = 0
        port = 255
      })
      const step = (up: boolean) => {
        if (cgram) address = (address + (up ? 1 : 63)) & 63
        else if (!lines) address = (address + (up ? 1 : 79)) % 80
        else if (up) address = address === 39 ? 64 : address === 103 ? 0 : (address + 1) & 127
        else address = address === 0 ? 103 : address === 64 ? 39 : address - 1
      }
      const write = (value: number, rs: boolean) => {
        if (rs) {
          if (cgram) glyph[address] = value & 31
          else if (address < ram.length) ram[address] = value
          step(forward)
          if (move && !cgram) shift = (shift + (forward ? 1 : 39)) % 40
        } else if (value & 0x80) {
          address = value & 127
          cgram = false
          return
        } else if (value & 0x40) {
          address = value & 63
          cgram = true
          return
        } else if (value & 0x20) {
          four = !(value & 0x10)
          lines = !!(value & 8)
          return
        } else if (value & 0x10) {
          if (value & 8) shift = (shift + (value & 4 ? 39 : 1)) % 40
          else { step(!!(value & 4)); return }
        } else if (value & 8) visible = !!(value & 4)
        else if (value & 4) {
          forward = !!(value & 2)
          move = !!(value & 1)
          return
        } else if (value) {
          if (value & 1) { ram.fill(32); forward = true }
          shift = address = 0
          cgram = false
        } else return
        screen.change()
      }
      const latch = (value: number, rs: boolean) => {
        if (!four) write(value, rs)
        else if (waiting) {
          waiting = false
          write(upper | (value >> 4), rs)
        } else {
          waiting = true
          upper = value & 240
        }
      }
      if (backpack) connectI2c(on, 0x27, () => true, (b) => {
        const falling = (port & 4) && !(b & 4)
        port = b
        if (backlight !== !!(b & 8)) { backlight = !!(b & 8); screen.change() }
        if (falling && !(b & 2)) latch(b & 240, !!(b & 1))
      }, () => port)
      else {
        const pins = segment.map((_, i) => 'D' + i)
        on.watch('E', (level) => {
          if (level || !on.powered() || on.level('RW')) return
          let data = 0
          for (let i = four ? 4 : 0; i < 8; i++) data |= on.level(pins[i]) << i
          latch(data, !!on.level('RS'))
        })
      }
      return {
        reset: screen.running.reset,
        tick() {
          if (!backpack) {
            const lit = on.amps('backlight') > 0.001 && on.volts('A') - on.volts('K') > 2
            if (lastBacklight !== lit) { lastBacklight = backlight = lit; screen.change() }
          }
          screen.running.tick()
        },
      }
    },
  }
}

function rgb(r: number, g: number, b: number) {
  const max = Math.max(r, g, b)
  const hex = (v: number) => Math.round(v * 255 / max).toString(16).padStart(2, '0')
  return max ? { on: max, color: '#' + hex(r) + hex(g) + hex(b) } : { on: 0 }
}

function neopixel(count: number, prefix?: string, matrix = false): Model {
  return {
    inside: () => [{ id: 'leds', is: 'resistor', a: prefix === '' ? '5V' : 'VCC', b: 'GND', ohms: 1e7 }],
    start(on) {
      const keys = names(count, prefix), pending = new Uint32Array(count), shown = new Uint32Array(count)
      let bits = 0, value = 0, rise = -1, fall = -Infinity, dirty = false, powered = false
      const drop = () => {
        bits = value = 0
        rise = -1
        fall = -Infinity
      }
      const latch = () => {
        const received = Math.min(count, bits / 24 | 0)
        for (let i = 0; i < received; i++) {
          if (pending[i] === shown[i]) continue
          shown[i] = pending[i]
          dirty = true
        }
        drop()
      }
      on.watch('DIN', (level, at) => {
        if (!on.powered()) return
        if (level) {
          if (at - fall >= 50 * us) latch()
          rise = at
          if (bits >= count * 24) on.drive('DOUT', 1)
        } else if (rise >= 0) {
          const high = at - rise
          fall = at
          if (bits >= count * 24) { on.drive('DOUT', 0); return }
          if (high < 150 || high > 1000) { drop(); return }
          value = (value << 1) | Number(high >= 550)
          if (++bits % 24 === 0) {
            pending[bits / 24 - 1] = value
            value = 0
          }
        }
      })
      return {
        reset() { drop(); shown.fill(0); dirty = true; on.drive('DOUT', null) },
        tick() {
          const supply = on.powered()
          if (powered && !supply) {
            drop()
            if (shown.some(Boolean)) dirty = true
            shown.fill(0)
            on.drive('DOUT', null)
          }
          if (supply !== powered) {
            powered = supply
            if (powered && !dirty) on.put('leds', { ohms: 5 / Math.max(5e-7, count * 0.001 - (on.part.draws ?? 0) / 1000) })
          }
          if (powered && bits && on.now() - fall >= 50 * us) latch()
          if (!dirty) return
          dirty = false
          const light: Light = {}
          let amps = count * 0.001
          for (let i = 0; i < count; i++) {
            const v = shown[i], r = (v >> 8) & 255, g = v >> 16, b = v & 255
            amps += (r + g + b) / 255 * 0.018
            const x = matrix && (i & 8) ? (i & ~7) + 7 - (i & 7) : i
            light[keys[x]] = rgb(r / 255, g / 255, b / 255)
          }
          on.put('leds', { ohms: 5 / Math.max(5e-7, amps - (on.part.draws ?? 0) / 1000) })
          on.show({ light })
        },
      }
    },
  }
}

const tm1637: Model = {
  inside: () => ['CLK', 'DIO'].map((pin) => ({ id: pin, is: 'resistor', a: 'VCC', b: pin, ohms: 10_000 })),
  start(on) {
    const data = new Uint8Array(6)
    const show = lights(on, [...digitNames(4), 'colon-1', 'colon-2'])
    const duty = [1, 2, 4, 10, 11, 12, 13, 14]
    let clock = 1, active = false, count = 0, byte = 0, index = -1, fixed = false
    let ack = false, release = false, enabled = false, brightness = 0
    let dirty = true, powered = false
    const reset = () => {
      data.fill(0)
      count = byte = brightness = 0
      index = -1
      active = ack = release = enabled = fixed = false
      dirty = true
      on.drive('DIO', null)
    }
    on.watch('DIO', (level) => {
      if (!on.powered() || !clock || ack) return
      active = !level
      count = byte = 0
      index = -1
    })
    on.watch('CLK', (level) => {
      clock = level
      if (!active || !on.powered()) return
      if (ack) {
        if (level) release = true
        else if (release) {
          count = byte = 0
          release = false
          on.drive('DIO', null)
          ack = false
        }
        return
      }
      if (!level) {
        if (count === 8) { ack = true; on.drive('DIO', 0) }
        return
      }
      byte |= on.level('DIO') << count
      if (++count !== 8) return
      if (index >= 0) {
        if (index < data.length && data[index] !== byte) { data[index] = byte; dirty = true }
        if (!fixed) index++
      } else if ((byte & 0xc0) === 0x40) fixed = !!(byte & 4)
      else if ((byte & 0xc0) === 0xc0) index = byte & 7
      else if ((byte & 0xc0) === 0x80) {
        enabled = !!(byte & 8)
        brightness = byte & 7
        dirty = true
      }
    })
    const level = (i: number) => powered && enabled && (i >= 32 ? data[1] & 128 : (i & 7) !== 7 && data[i >> 3] & (1 << (i & 7))) ? duty[brightness] / 16 : 0
    return {
      reset,
      tick() {
        if (powered && !on.powered()) reset()
        powered = on.powered()
        if (dirty) { dirty = false; show(level) }
      },
    }
  },
}

const codeB = [0x7e, 0x30, 0x6d, 0x79, 0x33, 0x5b, 0x5f, 0x70, 0x7f, 0x7b, 0x01, 0x4f, 0x37, 0x0e, 0x67, 0]
function max7219(matrix: boolean): Model {
  return { start(on) {
    const ram = new Uint8Array(16)
    const show = lights(on, matrix ? names(64) : digitNames(8))
    let wire = 0, word = 0, dirty = true, powered = false
    const reset = () => { ram.fill(0); word = wire = 0; dirty = true; on.drive('DOUT', null) }
    on.spi({ sck: 'CLK', data: 'DIN', cs: 'CS' }, {
      transfer(b) { word = ((word << 8) | b) & 65535; return 255 },
      chosen(yes) {
        if (yes || !on.powered()) return
        const reg = (word >> 8) & 15, data = word & 255
        if (reg && ram[reg] !== data) { ram[reg] = data; dirty = true }
      },
    })
    on.watch('CLK', (high) => {
      if (!on.powered() || on.level('CS')) return
      if (high) wire = ((wire << 1) | on.level('DIN')) & 65535
      else on.drive('DOUT', (wire >> 15) as 0 | 1)
    })
    const level = (i: number) => {
      if (!powered) return 0
      if (ram[15] & 1) return 1
      const row = i >> 3, digit = matrix ? row : 7 - row, seg = i & 7
      if (!(ram[12] & 1) || digit > (ram[11] & 7)) return 0
      let bits = ram[digit + 1]
      if (ram[9] & (1 << digit)) bits = (bits & 128) | codeB[bits & 15]
      const mask = matrix ? 0x80 >> seg : seg === 7 ? 128 : 64 >> seg
      return bits & mask ? ((ram[10] & 15) * 2 + 1) / 32 : 0
    }
    return {
      reset,
      tick() {
        if (powered && !on.powered()) reset()
        powered = on.powered()
        if (dirty) { dirty = false; show(level) }
      },
    }
  } }
}

function bareDigit(count: number): Model {
  const keys = digitNames(count)
  return {
    inside: () => keys.map((id, i) => {
      const pin = segment[i & 7], common = count === 1 ? 'COM' : 'DIG' + ((i >> 3) + 1)
      return count === 1 ? lamp(id, pin, common) : lamp(id, common, pin)
    }),
    start(on) {
      const show = lights(on, keys), amps = new Float64Array(keys.length)
      const lives = keys.map((id) => lampLife(on, () => on.amps(id)))
      let elapsed = 0
      const level = (i: number) => glow(amps[i] / elapsed)
      return {
        tick() {
          for (let i = 0; i < keys.length; i++) amps[i] += lives[i]()
          if (++elapsed < (count === 1 ? 1 : 20)) return
          show(level)
          elapsed = 0
          amps.fill(0)
        },
      }
    },
  }
}

const nokia: Model = {
  start(on) {
    const w = 84, h = 48, ram = new Uint8Array(w * h / 8)
    const paper = { w, h, on: '#abb797', ink: '#182820' }
    let x = 0, y = 0, extended = false, vertical = false, off = true, mode = 0
    let previous: Uint8Array | undefined
    const reset = () => {
      x = y = mode = 0
      ram.fill(0)
      extended = vertical = false
      off = true
    }
    const screen = panel(on, () => {
      const mono = new Uint8Array(w * h)
      if (on.powered() && !off) {
        if (mode === 1) mono.fill(255)
        else if (mode & 4) for (let i = 0; i < mono.length; i++) {
          const row = Math.floor(i / w), data = ram[(row >> 3) * w + i % w]
          mono[i] = !!(data & (1 << (row & 7))) !== !!(mode & 1) ? 255 : 0
        }
      }
      if (!previous || mono.some((b, i) => b !== previous![i])) {
        previous = mono
        on.show({ screen: { ...paper, mono } })
      }
    }, reset)
    on.watch('RST', (high) => { if (!high) screen.running.reset() })
    on.spi({ sck: 'CLK', data: 'DIN', cs: 'CE' }, {
      transfer(byte) {
        if (!on.powered()) return 255
        if (on.level('DC')) {
          const i = y * w + x
          if (ram[i] !== byte) { ram[i] = byte; screen.change() }
          if (vertical) {
            if (++y === h / 8) { y = 0; x = (x + 1) % w }
          } else if (++x === w) { x = 0; y = (y + 1) % (h / 8) }
        } else if ((byte & 0xf8) === 0x20) {
          extended = !!(byte & 1)
          vertical = !!(byte & 2)
          off = !!(byte & 4)
          screen.change()
        } else if (!extended) {
          if (byte & 128) x = Math.min(w - 1, byte & 127)
          else if (byte & 64) y = Math.min(h / 8 - 1, byte & 7)
          else if ((byte & 0xf8) === 8) { mode = byte & 5; screen.change() }
        }
        return 255
      },
    })
    return screen.running
  },
}

const expand5 = (v: number) => (v << 3) | (v >> 2)
const expand6 = (v: number) => (v << 2) | (v >> 4)
function tft(w: number, h: number, controller: 'ili9341' | 'st7735' | 'st7789'): Model {
  const ili = controller === 'ili9341', ips = controller === 'st7789'
  const wiring = ili ? { sck: 'SCK', data: 'SDI', cs: 'CS', answer: 'SDO' } : { sck: 'SCL', data: 'SDA', cs: ips ? undefined : 'CS' }
  const backlight = ili ? 'LED' : 'BLK', cropX = controller === 'st7735' ? 2 : 0
  const nativeWidth = w + 2 * cropX, nativeHeight = ips ? 320 : controller === 'st7735' ? 162 : h
  const cropY = ips ? nativeHeight - h : (nativeHeight - h) / 2
  const mount = ili ? 0x48 : ips ? 0xc0 : 0xc8
  return {
    inside: () => [{ id: 'backlight', is: 'resistor', a: backlight, b: 'GND', ohms: 180 }],
    start(on) {
      const pixels = new Uint8Array(w * h * 3)
      const args = new Uint8Array(4)
      const blank: Screen = { w, h, on: '#101014' }
      let command = 0, n = 0, format = 6, mad = 0, x = 0, y = 0, x0 = 0, y0 = 0, x1 = nativeWidth - 1, y1 = nativeHeight - 1
      let cursor = 0, value = 0, asleep = true, enabled = false, inverted = false, back = false, readIndex = 0
      let last: Screen | undefined
      const screen = panel(on, () => {
        if (!on.powered() || !enabled || asleep || !back) {
          if (last !== blank) on.show({ screen: last = blank })
          return
        }
        const image = pixels.slice()
        if (inverted !== ips) for (let i = 0; i < image.length; i++) image[i] ^= 255
        if (!last?.rgb || image.some((v, i) => v !== last!.rgb![i])) on.show({ screen: last = { w, h, rgb: image } })
      }, () => {
        pixels.fill(0)
        command = n = mad = cursor = value = x = y = x0 = y0 = readIndex = 0
        x1 = nativeWidth - 1
        y1 = nativeHeight - 1
        format = 6
        enabled = inverted = false
        asleep = true
      })
      on.watch(ili ? 'RESET' : 'RES', (high) => { if (!high) screen.running.reset() })
      const pixel = (r: number, g: number, b: number) => {
        const swap = mad & 0x20
        let px = swap ? y : x, py = swap ? x : y
        if ((mad ^ mount) & 0x40) px = nativeWidth - 1 - px
        if ((mad ^ mount) & 0x80) py = nativeHeight - 1 - py
        px -= cropX
        py -= cropY
        if (px >= 0 && px < w && py >= 0 && py < h) {
          const i = (py * w + px) * 3
          if ((mad ^ mount) & 8) { const red = r; r = b; b = red }
          if (pixels[i] !== r || pixels[i + 1] !== g || pixels[i + 2] !== b) {
            pixels[i] = r
            pixels[i + 1] = g
            pixels[i + 2] = b
            screen.change()
          }
        }
        if (++x > x1) { x = x0; y = y >= y1 ? y0 : y + 1 }
      }
      on.spi(wiring, {
        transfer(byte) {
          if (!on.powered()) return 255
          if (!on.level('DC')) {
            command = byte
            n = cursor = value = 0
            if (byte === 0x01) screen.running.reset()
            else if (byte === 0x10 || byte === 0x11) { asleep = byte === 0x10; screen.change() }
            else if (byte === 0x20 || byte === 0x21) { inverted = byte === 0x21; screen.change() }
            else if (byte === 0x28 || byte === 0x29) { enabled = byte === 0x29; screen.change() }
            else if (byte === 0x2c) { x = x0; y = y0 }
          } else if (command === 0x2c || command === 0x3c) {
            value = (value << 8) | byte
            if (++cursor === (format === 5 ? 2 : 3)) {
              if (format === 5) pixel(expand5(value >> 11), expand6((value >> 5) & 63), expand5(value & 31))
              else if (format === 6) pixel(expand6(value >> 18), expand6((value >> 10) & 63), expand6((value >> 2) & 63))
              else if (format === 3) {
                pixel(((value >> 20) & 15) * 17, ((value >> 16) & 15) * 17, ((value >> 12) & 15) * 17)
                pixel(((value >> 8) & 15) * 17, ((value >> 4) & 15) * 17, (value & 15) * 17)
              }
              value = cursor = 0
            }
          } else if ((command === 0x2a || command === 0x2b) && n < 4) {
            args[n++] = byte
            if (n === 4) {
              const lo = (args[0] << 8) | args[1], hi = (args[2] << 8) | args[3]
              if (command === 0x2a) { x0 = lo; x1 = hi }
              else { y0 = lo; y1 = hi }
            }
          } else if (command === 0x36) mad = byte
          else if (command === 0x3a) format = byte & 7
          else if (ili) {
            if (command === 0xd9) readIndex = (byte - 0x10) & 15
            else if (command === 0xd3) return [0, 0, 0x93, 0x41][readIndex] ?? 0
            else if (command === 0x0b) return mad
            else if (command === 0x0c) return (format << 4) | format
            else if (command === 0x0a) return 8 | (asleep ? 0 : 0x10) | (enabled ? 4 : 0)
          }
          return 255
        },
      })
      return {
        reset: screen.running.reset,
        tick() {
          const lit = on.volts(backlight) >= 2
          if (lit !== back) { back = lit; screen.change() }
          screen.running.tick()
        },
      }
    },
  }
}

function modules(pins: string[], palette: string[], ground: string, combined = false): Model {
  return {
    inside: () => pins.flatMap((pin, i): Element[] => [
      { id: pin + '-r', is: 'resistor', a: pin, b: '~' + pin, ohms: 220 },
      lamp(pin, '~' + pin, ground, palette[i]),
    ]),
    start(on) {
      const past = new Float32Array(pins.length).fill(-1)
      return {
        tick() {
          let light: Light | undefined
          let dirty = false
          for (let i = 0; i < pins.length; i++) {
            const n = Math.round(glow(on.amps(pins[i])) * 250)
            if (n === past[i]) continue
            past[i] = n
            dirty = true
            if (!combined) (light ??= {})['led-' + (i + 1)] = { on: n / 250, color: colors[palette[i]] }
          }
          if (dirty) on.show({ light: combined ? { led: rgb(past[0] / 250, past[1] / 250, past[2] / 250) } : light })
        },
      }
    },
  }
}

const ledBar: Model = {
  inside: () => [
    { id: 'input', is: 'resistor', a: 'SIG', b: '-', ohms: 1e7 },
    { id: 'bank', is: 'resistor', a: '+', b: '-', ohms: 1e6 },
  ],
  start(on) {
    let count = -1
    return {
      tick() {
        const next = on.powered() ? clamp(Math.floor((on.volts('SIG') + 0.025) * 2), 0, 10) : 0
        if (next === count) return
        count = next
        on.put('bank', { ohms: 5 / (0.003 + next * 0.01) })
        const light: Light = {}
        for (let i = 0; i < 10; i++) light['led-' + (i + 1)] = { on: Number(i < next) }
        on.show({ light })
      },
    }
  },
}

const powerLed: Model = {
  inside: () => [{ id: 'led', is: 'diode', a: '+', k: '-', drop: 3.2, at: 0.35 }],
  start(on) {
    const amps = lampLife(on, () => on.amps('led'), 0.55)
    const show = lights(on, ['led'], colors.white)
    let brightness = 0
    const level = () => brightness
    return { tick() { brightness = glow(amps(), 0.35); show(level) } }
  },
}

const epaper: Model = {
  start(on) {
    const w = 200, h = 200, stride = w / 8
    const ram = new Uint8Array(stride * h).fill(255), glass = ram.slice()
    const window = new Uint8Array(7)
    let cmd = 0, arg = 0, x = 0, y = 0, x0 = 0, y0 = 0, x1 = stride - 1, y1 = h - 1
    let partial = false, powered = false, awake = false, refresh = false, due = 0
    let left = 0, right = 0, top = 0, bottom = 0
    const idle = () => on.drive('BUSY', 1)
    const reset = () => {
      cmd = arg = x = y = x0 = y0 = due = 0
      x1 = stride - 1
      y1 = h - 1
      partial = awake = refresh = false
      if (on.powered()) idle()
    }
    const show = () => {
      const mono = new Uint8Array(w * h)
      for (let i = 0; i < mono.length; i++) mono[i] = glass[i >> 3] & (128 >> (i & 7)) ? 0 : 255
      on.show({ screen: { w, h, mono, on: '#f0f0e9', ink: '#24252a' } })
    }
    const busy = (time: number) => {
      due = on.now() + time * ms
      on.drive('BUSY', 0)
    }
    on.watch('RST', (high) => { if (!high) reset() })
    on.spi({ sck: 'CLK', data: 'DIN', cs: 'CS' }, {
      transfer(byte) {
        if (!on.powered()) return 255
        if (!on.level('DC')) {
          cmd = byte
          arg = 0
          if (cmd === 0x04 || cmd === 0x02) {
            awake = cmd === 0x04
            busy(10)
          } else if (cmd === 0x07) awake = false
          else if (cmd === 0x91 || cmd === 0x92) partial = cmd === 0x91
          else if (cmd === 0x13) { x = partial ? x0 : 0; y = partial ? y0 : 0 }
          else if (cmd === 0x12 && awake && !refresh) {
            refresh = true
            left = partial ? x0 : 0
            right = partial ? x1 : stride - 1
            top = partial ? y0 : 0
            bottom = partial ? y1 : h - 1
            busy(partial ? 320 : 920)
          }
        } else if (cmd === 0x90 && arg < window.length) {
          window[arg++] = byte
          if (arg === window.length) {
            x0 = window[0] >> 3
            x1 = Math.min(stride - 1, window[1] >> 3)
            y0 = (window[2] << 8) | window[3]
            y1 = Math.min(h - 1, (window[4] << 8) | window[5])
          }
        } else if (cmd === 0x13) {
          if (x < stride && y < h) ram[y * stride + x] = byte
          if (++x > (partial ? x1 : stride - 1)) { x = partial ? x0 : 0; y++ }
        }
        return 255
      },
    })
    show()
    return {
      reset,
      tick() {
        const supply = on.powered()
        if (supply !== powered) {
          powered = supply
          if (!supply) { reset(); ram.fill(255); on.drive('BUSY', null) }
          else idle()
        }
        if (due && on.now() >= due) {
          due = 0
          idle()
          if (refresh) {
            refresh = false
            let dirty = false
            for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) {
              const i = row * stride + col
              if (glass[i] !== ram[i]) {
                glass[i] = ram[i]
                dirty = true
              }
            }
            if (dirty) show()
          }
        }
      },
    }
  },
}

export const screens: Models = {
  'oled-ssd1306-096': oled(64),
  'oled-ssd1306-091': oled(32),
  'oled-sh1106-13': oled(64, true),
  'lcd-1602-i2c': lcd(16, 2, true),
  'lcd-2004-i2c': lcd(20, 4, true),
  'lcd-1602-parallel': lcd(16, 2, false),
  'ws2812-strip': neopixel(6),
  'ws2812-stick-8': neopixel(8, ''),
  'ws2812-ring-16': neopixel(16),
  'ws2812-matrix-8x8': neopixel(64, undefined, true),
  'tm1637-4digit': tm1637,
  'max7219-7seg-8': max7219(false),
  'max7219-matrix-8x8': max7219(true),
  'seven-segment-1': bareDigit(1),
  'seven-segment-4': bareDigit(4),
  'led-bar-10': ledBar,
  'rgb-module-ky016': modules(['R', 'G', 'B'], ['red', 'green', 'blue'], '-', true),
  'traffic-light-module': modules(['R', 'Y', 'G'], ['red', 'yellow', 'green'], 'GND'),
  'led-power-1w': powerLed,
  'nokia-5110': nokia,
  'tft-ili9341-24': tft(240, 320, 'ili9341'),
  'tft-st7735-18': tft(128, 160, 'st7735'),
  'tft-st7789-13': tft(240, 240, 'st7789'),
  'epaper-154': epaper,
}
