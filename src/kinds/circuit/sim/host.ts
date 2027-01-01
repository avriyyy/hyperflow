// Between the chips, the electricity and the parts. One circuit, one time: every chip runs a millisecond, then the electricity
// moves on, then the parts look at it. What has to be exact inside of that millisecond goes through set() and wave() of a chip.
import type { Items } from '../../../work/model'
import { bench, split, type Bench } from '../net'
import type { ChipKind, Part, Setting } from '../kit'
import { espConsolePins } from './esp'
import { frames, softI2C, softSPI, softUART } from './soft'
import { ms, type Change, type Chip, type Element, type I2CDevice, type MakeChip, type MakeVolt, type Models, type Ns, type Pad, type PartCtx, type Program, type Running, type Shown, type SPIDevice, type Wiring } from './types'

export type Said = { part: string; what: 'crash' | 'note'; text: string }
export type HostOptions = {
  items: Items
  models: Models
  volt: MakeVolt
  chips: Partial<Record<ChipKind, MakeChip>>
  // What runs on each board, by its id.
  programs: Map<string, Program>
  serial?: (board: string, byte: number, at: Ns) => void
  said?: (s: Said) => void
}
type Net = string
type Level = 0 | 1
type Listener = { soft?: true; level?: Level; hear(level: Level, at: Ns): void; high: number; ref: Net }
type Driver = { id: string; net: Net; volts: number; does: Pad['does']; duty?: number; high: number; pin: string }
// `warm` is what a heater feels: twice the current for half the time heats twice as much.
type Meter = { sum: number; square: number; last: number; warm: number }
type Island = { nets: Set<Net>; drivers: Driver[]; hears: { net: Net; l: Listener }[]; meters: Map<string, Meter>; since: Ns; slow?: true }
type Board = { id: string; part: Part; chip?: Chip; consoleTx: string; consoleRx: string; pads: Map<string, Driver>; adc: [string, Driver][]; rail?: Net; ref: Net; order: number }
type Bus = { id: string; sda: Net; scl: Net; device: I2CDevice }
type Spi = { id: string; sck: Net; data: Net; answer?: Net; cs?: Net; soft: ReturnType<typeof softSPI> }
type Uart = { id: string; rx?: Net; tx?: Net; baud: number; got: (byte: number) => void; soft: ReturnType<typeof softUART> }

const step = ms
class Queue {
  list: { at: Ns; run: () => void; off?: true }[] = []
  add(at: Ns, run: () => void) {
    const e: Queue['list'][number] = { at, run }
    let i = this.list.length
    while (i && this.list[i - 1].at > at) i--
    this.list.splice(i, 0, e)
    return () => void (e.off = true)
  }
}

export class Host {
  now: Ns = 0
  b: Bench
  boards = new Map<string, Board>()
  shown = new Map<string, Shown>()
  dirty = new Set<string>()
  o: HostOptions
  volt: ReturnType<MakeVolt>
  private queue = new Queue()
  private islands: Island[] = []
  private of = new Map<Net, Island>()
  private running = new Map<string, Running>()
  private feels = new Map<string, Map<string, string | number>>()
  private drivers = new Map<string, Driver>()
  private listeners: { net: Net; l: Listener }[] = []
  private elements: Element[] = []
  private buses: Bus[] = []
  private spis: Spi[] = []
  private uarts: Uart[] = []
  private lights = new Map<string, Map<string, { sum: number; n: number; color?: string }>>()
  // The chip that is running, and the time it is at.
  private at?: Board
  private broken = new Set<string>()
  private told = new Set<string>()
  private changed = new Set<Island>()
  private busy = false

  constructor(o: HostOptions) {
    this.o = o
    this.b = bench(o.items)
    const add = (e: Element) => this.elements.push(e)
    let order = 0
    for (const p of this.b.parts.values()) {
      const pins = Object.entries(p.part.pins),
        earth = pins.find(([, v]) => v.ground)?.[0],
        ref = earth ? this.net(p.id, earth) : '0'
      const set = (n: string) => this.setting(p.id, n),
        feel = (n: string) => this.feel(p.id, n),
        inside = o.models[p.part.id]?.inside?.(set, feel) ?? []
      // A battery or a converter with a source of its own has no need of an ideal one.
      const given = new Set<Net>(inside.flatMap((e) => (e.is === 'source' ? [this.net(p.id, e.a)] : [])))
      for (const [name, v] of pins)
        if (v.gives !== undefined && earth && !given.has(this.net(p.id, name))) {
          given.add(this.net(p.id, name))
          add({ id: `give:${p.id}.${name}`, is: 'source', a: this.net(p.id, name), b: ref, volts: v.gives, ohms: 0.1 })
        }
      const need = pins.find(([, v]) => v.needs && !v.io)
      if (need && earth && (!p.part.chip || p.part.id === 'atmega328p-dip28')) {
        const [least, most] = need[1].needs!
        add({ id: `load:${p.id}`, is: 'resistor', a: this.net(p.id, need[0]), b: ref, ohms: ((least + most) / 2 / Math.max(p.part.draws ?? 1, 0.05)) * 1000 })
      }
      if (p.part.chip) {
        const chip = p.part.chip
        const port = espConsolePins(chip.name)
        const consoleTx = port?.[0] ?? (chip.name === 'STM32F103C8T6' ? 'PA9' : chip.runs === 'pico' ? 'usb' : '1')
        const consoleRx = port?.[1] ?? (chip.name === 'STM32F103C8T6' ? 'PA10' : chip.runs === 'avr' ? '0' : Object.values(p.part.pins).find((v) => v.can?.includes('rx') && v.io)?.io ?? '0')
        const board: Board = { id: p.id, part: p.part, consoleTx, consoleRx, pads: new Map(), adc: [], ref, order: order++ }
        for (const [name, v] of pins)
          if (v.io && !board.pads.has(v.io)) {
            const id = `pad:${p.id}.${v.io}`,
              d: Driver = { id, net: this.net(p.id, name), volts: 0, does: 'in', high: v.high ?? 5, pin: name }
            board.pads.set(v.io, d)
            if (v.can?.includes('adc')) board.adc.push([v.io, d])
            add({ id, is: 'source', a: d.net, b: ref, volts: 0, ohms: 25, open: true })
          }
        this.boards.set(p.id, board)
      }
      for (const e of inside) add(this.own(p.id, e))
    }
    // Grounds that no wire connects still need a place to be measured from.
    for (const g of new Set([...this.b.nets.filter((n) => n.ground).map((n) => n.id)])) if (this.id(g) !== '0') add({ id: 'far:' + g, is: 'resistor', a: g, b: '0', ohms: 1e8 })
    const start: [string, NonNullable<Models[string]['start']>][] = []
    for (const p of this.b.parts.values()) {
      const model = o.models[p.part.id]
      if (!model?.start) continue
      // A part can put a level on each of its pins, from the first time it does.
      for (const pin of Object.keys(p.part.pins)) {
        if (p.part.pins[pin].ground || p.part.pins[pin].needs || p.part.pins[pin].free) continue
        const id = `drive:${p.id}.${pin}`,
          net = this.net(p.id, pin)
        this.drivers.set(id, { id, net, volts: 0, does: 'in', high: 5, pin })
        add({ id, is: 'source', a: net, b: this.ref(p.id), volts: 0, ohms: 40, open: true })
      }
      start.push([p.id, model.start])
    }
    this.volt = o.volt(this.elements)
    this.split()
    for (const [id, go] of start) this.running.set(id, go(this.ctx(id)) || {})
    // Listeners came with the parts.
    this.split()
    for (const i of this.islands) this.settle(i, 0)
  }

  // ---- the drawing ----

  private zero?: string
  private id(net: string) {
    this.zero ??= this.earth()
    return net === this.zero ? '0' : net
  }
  private earth() {
    for (const p of this.b.parts.values()) {
      if (!p.part.chip && ![...Object.values(p.part.pins)].some((v) => v.gives !== undefined)) continue
      const g = Object.entries(p.part.pins).find(([, v]) => v.ground)?.[0],
        net = g && this.b.netOf.get(p.id + '.' + g)
      if (net) return net.id
    }
    return this.b.nets.find((n) => n.ground)?.id ?? '0'
  }
  net(part: string, pin: string): Net {
    const n = this.b.netOf.get(part + '.' + pin)
    return n ? this.id(n.id) : part + '.' + pin
  }
  private ref(part: string): Net {
    const g = Object.entries(this.b.parts.get(part)!.part.pins).find(([, v]) => v.ground)?.[0]
    return g ? this.net(part, g) : '0'
  }
  private own(part: string, e: Element): Element {
    const at = (n: string) => (n === '0' ? '0' : n[0] === '~' ? part + n : this.net(part, n))
    const out: Record<string, unknown> = { ...e, id: part + '/' + e.id }
    for (const k of e.is === 'npn' || e.is === 'pnp' ? ['b', 'c', 'e'] : e.is === 'nmos' || e.is === 'pmos' ? ['g', 'd', 's'] : e.is === 'diode' ? ['a', 'k'] : ['a', 'b']) out[k] = at(String(out[k]))
    return out as Element
  }
  // Nets that feel each other. The ground and a stiff supply do not carry anything over. A transistor to ground is no supply.
  private split() {
    const root = new Map<Net, Net>(),
      rails = new Set<Net>(['0'])
    for (const e of this.elements) if (e.is === 'source' && !e.open && e.ohms < 1 && e.b === '0') rails.add(e.a)
    const find = (n: Net): Net => {
      while (root.has(n) && root.get(n) !== n) n = root.get(n)!
      if (!root.has(n)) root.set(n, n)
      return n
    }
    const ends = (e: Element) => [...this.ends(e)].filter((n) => !rails.has(n))
    for (const e of this.elements) {
      const [first, ...rest] = ends(e)
      if (first) find(first)
      for (const n of rest) root.set(find(n), find(first))
    }
    const meters = new Map([...this.islands].flatMap((i) => [...i.meters]))
    this.islands = []
    this.of.clear()
    const by = new Map<Net, Island>()
    const island = (net: Net) => {
      const r = find(net)
      let i = by.get(r)
      if (!i) {
        by.set(r, (i = { nets: new Set(), drivers: [], hears: [], meters: new Map(), since: this.now }))
        this.islands.push(i)
      }
      i.nets.add(net)
      this.of.set(net, i)
      return i
    }
    for (const n of [...root.keys()]) island(n)
    for (const e of this.elements) {
      const net = ends(e)[0],
        m = meters.get(e.id)
      if (net && (e.is === 'capacitor' || e.is === 'inductor')) island(net).slow = true
      if (net && m) island(net).meters.set(e.id, m)
    }
    for (const d of [...this.drivers.values(), ...[...this.boards.values()].flatMap((b) => [...b.pads.values()])]) if (!rails.has(d.net)) island(d.net).drivers.push(d)
    for (const h of this.listeners) island(h.net).hears.push(h)
  }

  // ---- electricity and who hears it ----

  // What went through the island since the last change counts for as long as it lasted.
  private count(i: Island, at: Ns) {
    const t = at - i.since
    if (t <= 0) return
    i.since = at
    if (!i.meters.size) return
    const fast = i.drivers.filter((d) => d.duty !== undefined)
    if (!fast.length || i.slow) {
      for (const [id, m] of i.meters) this.meter(m, this.volt.amps(id), t)
      return
    }
    // A pin with PWM is high for a part of the time. Its lamps get the current of a high pin for that part.
    for (let k = 0; k < 1 << Math.min(fast.length, 4); k++) {
      let share = 1
      fast.forEach((d, n) => {
        const on = n < 4 && (k >> n) & 1
        share *= n < 4 ? (on ? d.duty! : 1 - d.duty!) : 1
        this.volt.set(d.id, { volts: n < 4 ? (on ? d.high : 0) : d.duty! * d.high })
      })
      if (share <= 0) continue
      this.volt.solve(0)
      for (const [id, m] of i.meters) this.meter(m, this.volt.amps(id), t * share)
    }
    for (const d of fast) this.volt.set(d.id, { volts: d.duty! * d.high })
    this.volt.solve(0)
  }
  private meter(m: Meter, amps: number, t: Ns) {
    m.sum += amps * t
    m.square += amps * amps * t
  }
  private put(d: Driver, change: Change & { duty?: number }, at: Ns) {
    const i = this.of.get(d.net)
    if (i) this.count(i, at)
    d.duty = change.duty
    this.volt.set(d.id, { volts: change.volts, ohms: change.ohms, open: change.open })
    if (i) this.settle(i, at)
  }
  private settle(i: Island, at: Ns) {
    // A part that answers in the middle of this changes the island again. That is done after everybody has heard the first.
    if (this.busy) return void this.changed.add(i)
    this.busy = true
    try {
      this.changed.add(i)
      for (let n = 0; this.changed.size && n < 50; n++) {
        const all = [...this.changed]
        this.changed.clear()
        this.volt.solve(0)
        for (const j of all) for (const h of j.hears) this.hear(h.net, h.l, at)
      }
    } finally {
      this.busy = false
    }
  }
  private hear(net: Net, l: Listener, at: Ns) {
    const v = this.volt.volts(net)
    if (v === undefined) return
    const x = (v - (l.ref === '0' ? 0 : (this.volt.volts(l.ref) ?? 0))) / l.high,
      level = x > 0.58 ? 1 : x < 0.32 ? 0 : l.level
    if (level === undefined || level === l.level) return
    l.level = level
    l.hear(level, at)
  }
  // `soft` only reads what a bus says, which the hardware of a chip also tells in whole bytes.
  private listen(net: Net, hear: Listener['hear'], high = 5, ref: Net = '0', soft?: true) {
    const l: Listener = { hear, high, ref, soft }
    this.listeners.push({ net, l })
    return l
  }

  // ---- chips ----

  async start() {
    for (const board of this.boards.values()) {
      const program = this.o.programs.get(board.id),
        make = board.part.chip!.runs && this.o.chips[board.part.chip!.runs]
      if (!program || !make) continue
      if (board.part.id === 'atmega328p-dip28' && !this.powered(board.id)) continue
      board.chip = await make(program, board.part, {
        pad: (io, pad, at) => this.pad(board, io, pad, at),
        pwm: (io, duty, _hz, at) => {
          const d = board.pads.get(io)
          if (d) ((d.does = 'out'), this.put(d, { open: false, ohms: 25, volts: duty * d.high, duty: duty > 0 && duty < 1 ? duty : undefined }, at))
        },
        sent: (io, byte, baud, at) => this.sent(board, io, byte, baud, at),
        i2c: (sda, scl, address) => {
          const [a, b] = [board.pads.get(sda)?.net, board.pads.get(scl)?.net]
          return this.find(a, b, address)
        },
        spi: (pins, byte) => {
          const net = (io: string) => board.pads.get(io)?.net,
            [sck, mosi, miso] = [net(pins.sck), net(pins.mosi), net(pins.miso)]
          let back = 255
          for (const s of this.spis) {
            if (s.sck !== sck || s.data !== mosi || !this.powered(s.id)) continue
            const got = s.soft.byte(byte)
            if (got !== undefined && s.answer && s.answer === miso) back = got
          }
          return back & 255
        },
        said: (what, text) => this.o.said?.({ part: board.id, what, text }),
      }, this.wiring(board))
      const chip = board.chip
      const rail = Object.entries(board.part.pins).find(([, pin]) => pin.gives !== undefined && Math.abs(pin.gives - chip.high) < 0.2)?.[0]
      board.rail = rail && this.net(board.id, rail)
      for (const [io, d] of board.pads) {
        const l = this.listen(d.net, (level, at) => this.into(board, io, level, at), chip.high, board.ref)
        this.ears.set(l, board)
      }
    }
    this.split()
    // Pads whose edges somebody follows one by one.
    for (const board of this.boards.values()) {
      if (!board.chip) continue
      board.chip.watch(
        new Set(
          [...board.pads].filter(([, d]) => this.of.get(d.net)?.hears.some((h) => this.ears.get(h.l) !== board && !(h.l.soft && board.part.chip!.runs === 'esp'))).map(([io]) => io),
        ),
      )
    }
    for (const i of this.islands) this.settle(i, 0)
    // Sensors stand on their first value before the program asks.
    for (const r of this.running.values()) r.tick?.()
    this.analogs()
  }
  private wiring(board: Board): Wiring {
    const at = (net?: Net) => (net ? [...board.pads].filter(([, d]) => d.net === net).map(([io]) => io)[0] : undefined),
      out: Wiring = { i2c: [], spi: [], uart: [] }
    for (const b of this.buses) {
      const [sda, scl] = [at(b.sda), at(b.scl)]
      if (sda && scl) for (const address of b.device.addresses) if (!out.i2c.some((v) => v.sda === sda && v.address === address)) out.i2c.push({ sda, scl, address })
    }
    for (const s of this.spis) {
      const [cs, sck, mosi] = [at(s.cs), at(s.sck), at(s.data)]
      if (cs && sck && mosi) out.spi.push({ cs, sck, mosi, miso: at(s.answer) ?? '' })
    }
    const pins = board.part.pins
    const linked = (io: string, direction: 'tx' | 'rx') => {
      const net = board.pads.get(io)?.net
      return !!net && [...this.boards.values()].some((peer) => peer !== board && this.o.programs.has(peer.id) &&
        [...peer.pads.values()].some((pad) => pad.net === net && peer.part.pins[pad.pin].can?.includes(direction)))
    }
    for (const [name, pin] of Object.entries(pins)) {
      if (!pin.io || !pin.can?.includes('tx')) continue
      const rx = /TX/i.test(name) ? pins[name.replace(/TX/i, 'RX')]?.io : undefined
      if (!rx || (!linked(pin.io, 'rx') && !linked(rx, 'tx'))) continue
      out.uart.push({ tx: pin.io, rx, baud: 9600 })
    }
    for (const u of this.uarts) {
      const [tx, rx] = [at(u.rx), at(u.tx)]
      if (tx || rx) {
        const pair = out.uart.find((port) => (!tx || port.tx === tx) && (!rx || port.rx === rx))
        if (pair) pair.baud = u.baud
        else out.uart.push({ tx: tx ?? rx!, rx: rx ?? tx!, baud: u.baud })
      }
    }
    return out
  }
  private ears = new WeakMap<Listener, Board>()
  private pad(board: Board, io: string, pad: Pad, at: Ns) {
    const d = board.pads.get(io)
    if (!d) return
    d.does = pad.does
    const high = board.chip?.high ?? d.high
    d.high = high
    if (pad.does === 'out') this.put(d, { open: false, ohms: 25, volts: pad.level ? high : 0 }, at)
    else if (pad.does === 'dac') this.put(d, { open: false, ohms: 100, volts: pad.volts ?? 0 }, at)
    else if (pad.does === 'in') this.put(d, { open: true, volts: 0, ohms: 25 }, at)
    else this.put(d, { open: false, ohms: 40_000, volts: pad.does === 'up' ? high : 0 }, at)
  }
  // A level that reaches a chip. One that has already run this millisecond hears it a millisecond later, all edges alike.
  private into(board: Board, io: string, level: Level, at: Ns) {
    const chip = board.chip
    if (!chip || board.pads.get(io)?.does === 'out') return
    if (this.at === board) return chip.set(io, level)
    const late = this.at && this.at.order > board.order ? step : 0
    chip.set(io, level, Math.max(at + late, chip.now))
  }
  private sent(board: Board, io: string, byte: number, baud: number, at: Ns) {
    if (io === 'usb' || io === board.consoleTx) this.o.serial?.(board.id, byte, at)
    const net = board.pads.get(io)?.net
    if (!net) return
    for (const u of this.uarts) if (u.rx === net) this.bytes(u, byte, baud)
    for (const other of this.boards.values())
      if (other !== board && other.chip) for (const [pin, d] of other.pads) if (d.net === net) other.chip.receive(pin, byte)
  }
  private bytes(u: Uart, byte: number, baud: number) {
    if (!this.powered(u.id)) return
    if (Math.abs(baud / u.baud - 1) < 0.04) return u.got(byte)
    this.note(u.id, `${this.name(u.id)} listens at ${u.baud} baud, the program sends at ${baud}.`)
    u.got((byte * 7 + 85) & 255)
  }
  private find(sda: Net | undefined, scl: Net | undefined, address: number) {
    for (const b of this.buses) if (b.sda === sda && b.scl === scl && this.powered(b.id) && b.device.addresses.includes(address)) return b.device
  }
  send(board: string, text: string) {
    const b = this.boards.get(board)
    if (!b?.chip) return false
    let ok = false
    for (const byte of new TextEncoder().encode(text)) ok = b.chip.receive('usb', byte) || b.chip.receive(b.consoleRx, byte)
    return ok
  }

  // ---- parts ----

  name = (id: string) => String(this.b.parts.get(id)?.item.name ?? id)
  note(part: string, text: string) {
    if (this.told.has(part + text)) return
    this.told.add(part + text)
    this.o.said?.({ part, what: 'note', text })
  }
  setting(id: string, name: string) {
    const p = this.b.parts.get(id)!
    return p.item.set?.[name] ?? (p.part.set?.[name] as Setting | undefined)?.start
  }
  feel(id: string, name: string) {
    return this.feels.get(id)?.get(name) ?? this.b.parts.get(id)!.part.feels?.[name]?.start ?? this.setting(id, name)
  }
  numbers(): [board: string, numbers: number[]][] {
    return [...this.boards].flatMap(([id, b]) => {
      const list = b.chip?.numbers?.() ?? []
      return list.length ? [[id, list]] : []
    })
  }
  turn(board: string, slot: number, value: number) {
    this.boards.get(board)?.chip?.turn?.(slot, value)
  }
  setFeel(id: string, name: string, value: string | number) {
    const m = this.feels.get(id) ?? new Map<string, string | number>()
    this.feels.set(id, m.set(name, value))
    this.running.get(id)?.feels?.(name)
    this.analogs()
  }
  press(id: string, name: string, down: boolean) {
    this.running.get(id)?.press?.(name, down)
  }
  private powered(id: string) {
    if (this.broken.has(id)) return false
    const pins = this.b.parts.get(id)!.part.pins,
      need = Object.entries(pins).find(([, v]) => v.needs && !v.io)
    if (!need || !Object.values(pins).some((v) => v.ground)) return true
    const v = (this.volt.volts(this.net(id, need[0])) ?? 0) - (this.volt.volts(this.ref(id)) ?? 0)
    return v >= need[1].needs![0] * 0.88
  }
  private time = () => Math.max(this.now, this.at?.chip?.now ?? 0)
  private ctx(id: string): PartCtx {
    const host = this,
      part = this.b.parts.get(id)!.part,
      ref = this.ref(id),
      need = Object.entries(part.pins).find(([, v]) => v.needs && !v.io)?.[0]
    const net = (pin: string) => this.net(id, pin)
    const volts = (pin: string) => (this.volt.volts(net(pin)) ?? 0) - (ref === '0' ? 0 : (this.volt.volts(ref) ?? 0))
    // The volts of its own supply make its 1.
    const high = (pin: string) => Math.min(need ? volts(need) || 5 : 5, part.pins[pin].high ?? 5.5)
    const driver = (pin: string) => this.drivers.get(`drive:${id}.${pin}`)
    const drive = (pin: string, level: Level | null, at?: Ns) => {
      if (at !== undefined && at > this.time()) return void wave(pin, [[this.levelOf(net(pin)), at - this.time()]], level)
      const d = driver(pin)
      if (d) this.put(d, level === null ? { open: true, volts: 0 } : { open: false, volts: level ? high(pin) : 0, ohms: 40 }, this.time())
    }
    const wave = (pin: string, steps: [Level, Ns][], last?: Level | null, at = this.time()) => {
      const d = driver(pin)
      if (!d || !steps.length) return
      const i = this.of.get(d.net)
      // What each pad on the wire makes of a 0 and of a 1 of this part.
      const reach: { board: Board; io: string; low: Level; high: Level }[] = []
      if (i) {
        const seen = (v: number) => {
          this.volt.set(d.id, { open: false, volts: v, ohms: 40 })
          this.volt.solve(0)
          return [...this.boards.values()].flatMap((b) => (b.chip ? [...b.pads].filter(([, p]) => i.nets.has(p.net) && p.does !== 'out').map(([io, p]) => ({ board: b, io, v: ((this.volt.volts(p.net) ?? 0) - (this.volt.volts(b.ref) ?? 0)) / b.chip!.high })) : []))
        }
        const lows = seen(0),
          highs = seen(high(pin))
        lows.forEach((l, n) => reach.push({ board: l.board, io: l.io, low: l.v > 0.5 ? 1 : 0, high: highs[n].v > 0.5 ? 1 : 0 }))
        this.volt.set(d.id, { open: d.does === 'in', volts: d.volts })
        this.volt.solve(0)
      }
      for (const r of reach) {
        const late = this.at && this.at !== r.board && this.at.order > r.board.order ? step : 0
        r.board.chip!.wave(r.io, steps.map(([l, t]) => [l ? r.high : r.low, t]), at + late)
      }
      // The wire keeps the last level. Nobody else has to see each edge at its time.
      const end = at + steps.reduce((a, s) => a + s[1], 0)
      this.queue.add(end, () => drive(pin, last === undefined ? steps.at(-1)![0] : last))
    }
    return {
      part,
      now: this.time,
      setting: (n) => this.setting(id, n),
      feel: (n) => this.feel(id, n),
      volts,
      amps(e, warm) {
        const key = id + '/' + e,
          i = host.islands.find((v) => v.meters.has(key))
        if (i) return i.meters.get(key)![warm ? 'warm' : 'last']
        const el = host.elements.find((v) => v.id === key)
        if (!el) return 0
        const at = [('a' in el && el.a) || ('c' in el && el.c) || ('d' in el && el.d) || '', ('k' in el && el.k) || ('b' in el && el.b) || ('s' in el && el.s) || ''].find((n) => n && host.of.has(n))
        if (at) host.of.get(at)!.meters.set(key, { sum: 0, square: 0, last: host.volt.amps(key), warm: Math.abs(host.volt.amps(key)) })
        return host.volt.amps(key)
      },
      level: (pin) => this.levelOf(net(pin)),
      powered: () => this.powered(id),
      put: (e, change) => {
        const key = id + '/' + e,
          el = this.elements.find((v) => v.id === key)
        if (!el) return
        const i = [...this.ends(el)].map((n) => this.of.get(n)).filter((v) => !!v)
        for (const v of i) this.count(v, this.time())
        this.volt.set(key, change)
        if (!i.length) this.volt.solve(0)
        for (const v of i) this.settle(v, this.time())
      },
      drive,
      wave: (pin, steps, at) => wave(pin, steps, undefined, at),
      analog: (pin, v) => {
        const d = driver(pin)
        if (d) this.put(d, { open: false, volts: v, ohms: 40 }, this.time())
      },
      after: (ns, then) => this.queue.add(this.time() + ns, then),
      watch: (pin, on) => void this.listen(net(pin), on, 5, ref),
      i2c: (sda, scl, device) => {
        this.buses.push({ id, sda: net(sda), scl: net(scl), device })
        const first = !this.lines.has(net(sda) + ' ' + net(scl))
        this.lines.add(net(sda) + ' ' + net(scl))
        if (!first) return
        const soft = softI2C({ level: () => this.levelOf(net(sda)), drive: (l) => drive(sda, l) }, (address, reads) => {
          const d = this.find(net(sda), net(scl), address)
          return d?.start(address, reads) ? d : undefined
        })
        this.listen(net(sda), (l) => soft.data(l), 5, ref, true)
        this.listen(net(scl), (l) => soft.clock(l), 5, ref, true)
      },
      spi: (pins, device) => {
        const soft = softSPI({ level: () => this.levelOf(net(pins.data)), drive: () => {} }, pins.answer ? { level: () => 1, drive: (l) => drive(pins.answer!, l) } : undefined, device, !pins.cs)
        this.spis.push({ id, sck: net(pins.sck), data: net(pins.data), answer: pins.answer && net(pins.answer), cs: pins.cs && net(pins.cs), soft })
        this.listen(net(pins.sck), (l) => soft.clock(l), 5, ref, pins.cs ? true : undefined)
        if (pins.cs) this.listen(net(pins.cs), (l) => soft.chosen(!l), 5, ref, true)
      },
      uart: (pins, baud, got) => {
        const soft = softUART(baud, (byte) => this.powered(id) && got(byte))
        this.uarts.push({ id, rx: pins.rx && net(pins.rx), tx: pins.tx && net(pins.tx), baud, got, soft })
        if (pins.rx) this.listen(net(pins.rx), (l, at) => soft.edge(l, at), 5, ref, true)
        return (bytes) => {
          if (!pins.tx) return
          // Straight into a chip that listens with its hardware, as edges for all others.
          const to = net(pins.tx)
          let heard = false
          for (const b of this.boards.values()) for (const [io, d] of b.pads) if (d.net === to && b.chip) for (const x of bytes) heard = b.chip.receive(io, x) || heard
          if (!heard) wave(pins.tx, frames(baud, bytes), 1)
        }
      },
      show: (now) => this.show(id, now),
      broke: (why) => {
        if (this.broken.has(id)) return
        this.broken.add(id)
        // Nothing goes through it any more.
        for (const e of this.elements) if (e.id.startsWith(id + '/')) this.volt.set(e.id, e.is === 'source' ? { open: true } : e.is === 'switch' ? { closed: false } : { ohms: 1e9 })
        for (const i of this.islands) this.settle(i, this.time())
        this.show(id, { broken: why, light: Object.fromEntries(Object.keys(this.shown.get(id)?.light ?? {}).map((k) => [k, { on: 0 }])), sound: undefined, spin: 0 })
        this.o.said?.({ part: id, what: 'note', text: why })
      },
    }
  }
  private lines = new Set<string>()
  private ends = (e: Element) => new Set(['a', 'b', 'k', 'c', 'e', 'g', 'd', 's'].map((k) => (e as unknown as Record<string, unknown>)[k]).filter((v): v is string => typeof v === 'string'))
  private levelOf(net: Net): Level {
    const l = this.listeners.find((h) => h.net === net)?.l.level
    return l ?? ((this.volt.volts(net) ?? 0) > 1.5 ? 1 : 0)
  }
  private show(id: string, now: Shown) {
    const was = this.shown.get(id) ?? {}
    if (was.broken && !now.broken) return
    if (now.light) {
      const all = this.lights.get(id) ?? new Map()
      this.lights.set(id, all)
      for (const [lamp, v] of Object.entries(now.light)) {
        const m = all.get(lamp) ?? { sum: 0, n: 0 }
        all.set(lamp, { sum: m.sum + v.on, n: m.n + 1, color: v.color ?? m.color })
      }
    }
    for (const k of Object.keys(now) as (keyof Shown)[]) {
      if (k !== 'light' && k !== 'screen' && JSON.stringify(was[k]) === JSON.stringify(now[k])) continue
      this.dirty.add(id)
      break
    }
    this.shown.set(id, { ...was, ...now, ...(now.light && { light: { ...was.light, ...now.light } }) })
  }
  // What changed since the last picture. A lamp that flickered in between gives its average.
  take(): [string, Shown][] {
    const out: [string, Shown][] = []
    for (const [id, lamps] of this.lights) {
      const s = this.shown.get(id)!
      const light = Object.fromEntries([...lamps].map(([k, m]) => [k, { on: Math.round((m.sum / m.n) * 250) / 250, ...(m.color && { color: m.color }) }]))
      this.shown.set(id, { ...s, light: { ...s.light, ...light } })
    }
    this.lights.clear()
    for (const id of this.dirty) out.push([id, this.shown.get(id)!])
    this.dirty.clear()
    return out
  }

  // ---- time ----

  // A chip measures against its own supply, which sinks a little under load.
  private analogs() {
    for (const b of this.boards.values()) {
      if (!b.chip) continue
      const ground = b.ref === '0' ? 0 : (this.volt.volts(b.ref) ?? 0),
        { high } = b.chip,
        full = (b.rail && this.volt.volts(b.rail)! - ground) || high
      for (const [io, d] of b.adc) if (d.does !== 'out') b.chip.analog(io, Math.max(0, (((this.volt.volts(d.net) ?? 0) - ground) / full) * high))
    }
  }
  async run(until: Ns) {
    while (this.now < until) {
      const next = Math.min(until, (Math.floor(this.now / step) + 1) * step, Math.max(this.now + 1000, this.queue.list[0]?.at ?? Infinity))
      for (const b of this.boards.values()) {
        if (!b.chip) continue
        this.at = b
        try {
          const done = b.chip.run(next)
          if (done) await done
        } finally {
          this.at = undefined
        }
      }
      this.now = next
      while (this.queue.list[0]?.at <= next) {
        const e = this.queue.list.shift()!
        if (!e.off) e.run()
      }
      for (const u of this.uarts) u.soft.rest(next)
      if (next % step) continue
      let slow = false
      for (const i of this.islands) {
        this.count(i, next)
        slow ||= !!i.slow
        for (const m of i.meters.values()) ((m.last = m.sum / step), (m.warm = Math.sqrt(m.square / step)), (m.sum = m.square = 0))
      }
      if (slow) {
        this.volt.solve(step)
        for (const i of this.islands) if (i.slow) for (const h of i.hears) this.hear(h.net, h.l, next)
      }
      for (const [id, r] of this.running) if (!this.broken.has(id)) r.tick?.()
      this.analogs()
    }
  }
  reset(board?: string) {
    for (const b of this.boards.values()) if (!board || b.id === board) b.chip?.reset()
    if (!board) for (const r of this.running.values()) r.reset?.()
  }
  async end() {
    for (const b of this.boards.values()) await b.chip?.end()
  }
}
