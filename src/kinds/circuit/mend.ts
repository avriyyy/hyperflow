import type { Edit, Item, Items } from '../../work/model'
import { newId } from '../../work/model'
import { places } from './art/index'
import { beside, last, partData, taken } from './edits'
import type { Can, Pin } from './kit'
import { bench, isBoard, outOf, split, strip, type Bench, type Net, type Placed, type WireItem, type XY, pitch } from './net'
import { partOf } from './parts/index'

// What is put on the table when a board cannot give what a part needs.
const supplies = ['usb-5v-supply', 'battery-lipo', 'battery-9v', 'power-adapter-12v']
const far = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
const bus = new Set<Can>(['sda', 'scl', 'sck', 'mosi', 'miso'])
// Turns with a current of its own, so a pin cannot feed it: a motor, a fan, a pump, a valve.
export const isLoad = (p: Placed) => p.part.group === 'Outputs' && p.pins.size === 2 && ((p.part.draws ?? 0) > 40 || /^(motor|pump|solenoid|vibration)-/.test(p.part.id))
export const isLamp = (id: string) => /^led-\dmm$/.test(id)

// How picky a pin is: a bus has its own pins, analog and PWM have some, the rest goes anywhere.
export const rank = (v: Pin) => (v.wants ? (['in', 'out'].includes(v.wants) ? 3 : ['pwm', 'adc'].includes(v.wants) ? 2 : 1) : 0)
// Whether the board itself gives what this pin needs.
export const reach = (chip: Placed | undefined, v: Pin) => !!chip && Object.values(chip.part.pins).some((o) => o.gives !== undefined && o.gives >= v.needs![0] && o.gives <= v.needs![1])
// A circuit that is changed step by step the way a person would do it, and at the end the one edit that does all of it.
// A step that cannot be done says false, and then the whole thing is thrown away.
export class Mend {
  items: Map<string, Item>
  b!: Bench
  was: Items
  constructor(was: Items, items: Items = was) {
    this.was = was
    this.items = new Map(items)
    this.look()
  }
  look() {
    this.b = bench(this.items)
  }
  add(data: Record<string, unknown>) {
    const id = newId()
    this.items.set(id, { id, ...data, at: last(this.items) } as Item)
    this.look()
    return id
  }
  set(id: string, set: Record<string, unknown>) {
    this.items.set(id, Object.fromEntries(Object.entries({ ...this.items.get(id), ...set }).filter(([, v]) => v !== null)) as Item)
    this.look()
  }
  drop(id: string) {
    this.items.delete(id)
    this.look()
  }
  edits(): Edit[] {
    const out: Edit[] = []
    for (const [id, now] of this.items) {
      const old = this.was.get(id)
      if (old === now) continue
      const { id: _, ...data } = now
      if (!old) out.push({ id, data: data as { type: string } })
      else {
        const set: Record<string, unknown> = {}
        for (const k of new Set([...Object.keys(old), ...Object.keys(now)])) if (JSON.stringify(old[k]) !== JSON.stringify(now[k])) set[k] = now[k] ?? null
        if (Object.keys(set).length) out.push({ id, set })
      }
    }
    for (const id of this.was.keys()) if (!this.items.has(id)) out.push({ id, drop: true })
    return out
  }

  about(end: string): Pin {
    const [id, pin] = split(end)
    return this.b.parts.get(id)?.part.pins[pin] ?? {}
  }
  at(end: string): XY {
    const [id, pin] = split(end)
    return this.b.parts.get(id)?.pins.get(pin) ?? [0, 0]
  }
  net = (end: string) => this.b.netOf.get(end)
  wiresOf = (net?: Net) => this.b.wires.filter((w) => net && (this.b.netOf.get(w.a) ?? this.b.netOf.get(w.b)) === net)
  // The strip of a breadboard this end is in: "bb.12a".
  strip(end: string) {
    const [id, hole] = split(this.b.seat.get(end) ?? end)
    return isBoard(this.b.parts.get(id)?.part) ? id + '.' + strip(hole) : undefined
  }
  // The wires that come to this leg itself, or to the holes beside it.
  wiresAt(end: string) {
    const here = this.strip(end)
    return this.b.wires.flatMap((w) => (['a', 'b'] as const).filter((k) => w[k] === end || (here && this.strip(w[k]) === here)).map((side) => ({ w, side })))
  }
  wire(a: string, b: string) {
    const from = beside(this.b, a)
    if (!from) return false
    const to = beside(this.b, b, taken(this.b).add(from))
    if (!to) return false
    this.add({ type: 'wire', a: from, b: to })
    return true
  }
  // A part with two or three legs: in the breadboard if what it serves is there and has room, else on the table beside it.
  part(id: string, near: string, set?: Record<string, unknown>) {
    const [host, pin] = split(near),
      from = this.at(near),
      data = { ...partData(id), ...(set && { set }) },
      size = places[id],
      legs = Object.values(size.pins),
      board = this.b.parts.get(split(this.b.seat.get(near) ?? near)[0])
    if (isBoard(board?.part)) {
      const full = taken(this.b),
        used = new Set([...full].map((e) => this.strip(e))),
        under = [...this.b.parts.values()].filter((p) => p.item.on === board!.id)
      const open = ([x, y]: XY) => {
        const hole = [...board!.pins].find(([, q]) => far(q, [x, y]) < 5)?.[0]
        return hole && /^[a-j]/.test(hole) && !full.has(board!.id + '.' + hole) && !used.has(board!.id + '.' + strip(hole)) && !under.some((p) => x > p.box[0] - 4 && x < p.box[2] + 4 && y > p.box[1] - 4 && y < p.box[3] + 4) ? strip(hole) : undefined
      }
      const spots = [...board!.pins].filter(([hole]) => /^[a-j]/.test(hole)).sort((a, b) => far(a[1], from) - far(b[1], from))
      const busy = [...under.map((p) => p.box), ...[...full].flatMap((e) => (split(e)[0] === board!.id ? [[...this.at(e), ...this.at(e)]] : []))]
      // With a free row all around first, so its cables have a way out. On a full breadboard any place will do.
      for (const margin of [2 * pitch - 2, pitch - 2, -Infinity])
        for (const [hole, [x, y]] of spots) {
          const left = x - legs[0][0],
            top = y - legs[0][1],
            at = legs.map(([lx, ly]) => open([left + lx, top + ly]))
          if (!at.every(Boolean) || new Set(at).size !== legs.length) continue
          if (!busy.some((v) => left < v[2] + margin && left + size.w > v[0] - margin && top < v[3] + margin && top + size.h > v[1] - margin)) return this.add({ ...data, on: board!.id, hole })
        }
    }
    const p = this.b.parts.get(host)!,
      way = outOf(p, pin),
      [dx, dy] = way === 'left' ? [-1, 0] : way === 'right' ? [1, 0] : way === 'up' ? [0, -1] : [0, 1],
      middle: XY = [from[0] + dx * (size.w / 2 + 110), from[1] + dy * (size.h / 2 + 110)],
      boxes = [...this.b.parts.values()].map((v) => v.box)
    for (let i = 0; i < 500; i++) {
      const r = 26 * Math.sqrt(i),
        x = Math.round(middle[0] + Math.cos(i * 2.4) * r - size.w / 2),
        y = Math.round(middle[1] + Math.sin(i * 2.4) * r - size.h / 2)
      if (!boxes.some((v) => x < v[2] + 40 && x + size.w > v[0] - 40 && y < v[3] + 40 && y + size.h > v[1] - 40)) return this.add({ ...data, x, y })
    }
    return this.add({ ...data, x: Math.round(middle[0]), y: Math.round(middle[1]) })
  }
  // A resistor between a leg and all that is wired to it. Gives the side away from the leg.
  between(end: string, ohms: number): string | false {
    const here = this.strip(end)
    if (here && [...this.b.seat].some(([leg]) => leg !== end && this.strip(leg) === here)) return false
    const mine = this.wiresAt(end)
    if (!mine.length) return false
    const r = this.part('resistor-axial', end, { ohms }),
      [near, away] = [r + '.1', r + '.2'].sort((a, b) => far(this.at(a), this.at(end)) - far(this.at(b), this.at(end)))
    for (const { w, side } of mine) {
      const to = beside(this.b, away)
      if (!to) return false
      this.set(w.id, { [side]: to, via: null })
    }
    return this.wire(near, end) && away
  }

  // The board a part belongs to: the one it is wired to, else the nearest.
  home(id: string): Placed | undefined {
    const p = this.b.parts.get(id)!,
      boards = [...this.b.parts.values()].filter((v) => v.part.chip && v.id !== id)
    const wired = new Set([...p.pins.keys()].flatMap((pin) => (this.net(id + '.' + pin)?.pins ?? []).map((e) => split(e)[0])))
    const middle = (v: Placed): XY => [v.x + v.w / 2, v.y + v.h / 2]
    return boards.sort((a, c) => Number(wired.has(c.id)) - Number(wired.has(a.id)) || far(middle(a), middle(p)) - far(middle(c), middle(p)))[0]
  }
  // The level of its signals.
  level = (chip: Placed) => Object.values(chip.part.pins).find((v) => v.io && v.high)?.high ?? 5
  // Ground or a supply: a rail that has it already, or the pin of the board that is near and has few wires.
  feed(end: string, volts?: [number, number], wish = 5): boolean {
    const chip = this.home(split(end)[0])
    if (!chip) return false
    const from = this.at(end),
      fits = (v?: number) => v !== undefined && !!volts && v >= volts[0] && v <= volts[1]
    const list: { end: string; cost: number }[] = []
    const offer = (e: string, v: number | undefined, wires: number) => list.push({ end: e, cost: far(this.at(e), from) + wires * 60 + Math.abs((v ?? wish) - wish) * 10_000 })
    // A battery or an adapter on the table counts too.
    for (const p of volts ? [chip, ...[...this.b.parts.values()].filter((v) => v.part.group === 'Power')] : [chip]) for (const [pin, v] of Object.entries(p.part.pins)) {
      const e = p.id + '.' + pin
      if (volts ? fits(v.gives) : v.ground) offer(e, v.gives, this.b.wires.filter((w) => w.a === e || w.b === e).length)
    }
    const full = taken(this.b)
    for (const w of this.b.wires)
      for (const e of [w.a, w.b]) {
        const rail = this.strip(e),
          net = this.net(w.a) ?? this.net(w.b)
        if (!rail || !/[+-]$/.test(rail) || !(volts ? !net?.ground && fits(net?.volts) : net?.ground)) continue
        const [id] = split(e)
        for (const hole of this.b.parts.get(id)!.pins.keys()) if (strip(hole) === split(rail)[1] && !full.has(id + '.' + hole)) offer(id + '.' + hole, net?.volts, 0)
      }
    let best = list.sort((a, b) => a.cost - b.cost)[0]?.end
    if (!best && volts) {
      const source = supplies.find((id) => Object.values(partOf.get(id)?.pins ?? {}).some((v) => fits(v.gives)))
      if (!source) return false
      const id = this.part(source, end)
      best = id + '.' + Object.entries(partOf.get(source)!.pins).find(([, v]) => fits(v.gives))![0]
    }
    if (!best || !this.wire(end, best)) return false
    // What has two supplies needs one ground.
    const own = this.b.parts.get(split(best)[0])!,
      minus = own.part.group === 'Power' && Object.keys(own.part.pins).find((k) => own.part.pins[k].ground)
    return !minus || this.net(own.id + '.' + minus)!.pins.some((e) => split(e)[0] === chip.id) || this.feed(own.id + '.' + minus)
  }
  // The best pin of a board for a wish: free, near, and not one that is needed for something else.
  pin(chip: Placed, want: Can, near: XY): string | undefined {
    const list: { end: string; cost: number }[] = []
    for (const [pin, v] of Object.entries(chip.part.pins)) {
      if (!v.io || !v.can?.includes(want)) continue
      const end = chip.id + '.' + pin,
        net = this.net(end),
        others = (net?.pins ?? []).filter((e) => split(e)[0] !== chip.id),
        used = others.length > 0 || this.wiresOf(net).length > 0,
        shared = used && bus.has(want) && others.length > 0 && others.every((e) => this.about(e).wants === want)
      if (used && !shared) continue
      const spare = v.can.filter((c) => c !== want && !['in', 'out', 'touch'].includes(c) && !(want === 'pwm' && c === 'adc')).length
      // The programming header has some pins a second time, where a cable is in the way.
      const again = !!net && list.some((e) => this.net(e.end) === net)
      list.push({ end, cost: far(this.at(end), near) + (again ? 8000 : 0) + (shared ? -5000 : 0) + (v.care ? 3000 : 0) + spare * 60 })
    }
    return list.sort((a, b) => a.cost - b.cost)[0]?.end
  }
  // A signal of this part to the board.
  signal(end: string, want: Can) {
    const chip = this.home(split(end)[0]),
      to = chip && (this.pin(chip, want, this.at(end)) ?? (want === 'pwm' || want === 'cs' || ((want === 'sda' || want === 'scl') && chip.part.chip!.fqbn.startsWith('esp')) ? this.pin(chip, 'out', this.at(end)) : undefined))
    return !!to && this.wire(end, to)
  }
  // A motor behind a transistor: the pin only switches, and the supply does the work.
  driver(id: string) {
    const p = this.b.parts.get(id)!,
      [plus, minus] = [...p.pins.keys()].map((k) => id + '.' + k),
      chip = this.home(id)
    if (!chip || (p.part.draws ?? 0) > 5000 || this.strip(plus)) return false
    let io: string | undefined
    for (const leg of [plus, minus])
      for (const { w, side } of this.wiresAt(leg)) {
        const other = side === 'a' ? w.b : w.a
        if (this.about(other).io) io ??= other
        this.drop(w.id)
      }
    const strong = (p.part.draws ?? 999) > 500 && partOf.has('mosfet-irlz44n'),
      [gate, load, ground] = strong ? ['.G', '.D', '.S'] : ['.B', '.C', '.E'],
      q = this.part(strong ? 'mosfet-irlz44n' : 'transistor-npn-to92', minus)
    io ??= this.pin(chip, 'pwm', this.at(q + gate)) ?? this.pin(chip, 'out', this.at(q + gate))
    if (!io || !this.wire(minus, q + load) || !this.wire(io, q + gate) || !this.between(q + gate, 1000)) return false
    if (!this.feed(q + ground) || !this.feed(plus, this.about(plus).needs ?? (/12v$/.test(p.part.id) ? [11, 13] : [4.5, 6]))) return false
    // Takes the kick of the coil when it is switched off.
    if (partOf.has('diode-1n4007')) {
      const d = this.part('diode-1n4007', plus)
      return this.wire(d + '.K', plus) && this.wire(d + '.A', minus)
    }
    return true
  }
  // All pins of a part that have no wire yet, each to where it belongs.
  connect(id: string): boolean {
    const p = this.b.parts.get(id)!,
      chip = this.home(id)
    if (!chip || p.part.chip || isBoard(p.part) || ['Basics', 'Power', 'Connectors', 'Chips'].includes(p.part.group)) return false
    const level = this.level(chip),
      bare = (pin: string) => !this.wiresAt(id + '.' + pin).length,
      e = (pin: string) => id + '.' + pin
    if (isLamp(p.part.id)) return (!bare('A') || (this.signal(e('A'), 'pwm') && !!this.between(e('A'), 220))) && (!bare('K') || this.feed(e('K')))
    if (isLoad(p)) return this.driver(id)
    const plain = Object.entries(p.part.pins).every(([, v]) => !Object.keys(v).length),
      // Legs that are one piece inside count as one.
      ways = [...p.pins.keys()].filter((k) => !p.part.joins?.some((j) => j.indexOf(k) > 0))
    if (plain) {
      // A switch with a middle contact goes to ground, and the pin holds itself high.
      const pole = ways.find((k) => /^(COM|C)$/.test(k))
      if (ways.length === 3 && pole && p.part.group === 'Input') return this.signal(e(ways.find((k) => k === 'NO') ?? ways.find((k) => k !== pole)!), 'in') && this.feed(e(pole))
      if (ways.length !== 2 || !['Input', 'Sensors'].includes(p.part.group)) return false
      const [one, two] = ways
      if (!/photoresistor|ntc|thermistor/.test(p.part.id)) return this.signal(e(one), 'in') && this.feed(e(two))
      if (!this.feed(e(one), [level, level], level) || !this.signal(e(two), 'adc')) return false
      const r = this.part('resistor-axial', e(two), { ohms: 10_000 })
      return this.wire(r + '.1', e(two)) && this.feed(r + '.2')
    }
    const pins = Object.entries(p.part.pins).filter(([k, v]) => bare(k) && !v.free && !p.part.joins?.some((j) => j.includes(k) && j.some((o) => o !== k && !bare(o))))
    // Pins that can do only one thing are given away first.
    pins.sort((a, c) => rank(a[1]) - rank(c[1]))
    for (const [k, v] of pins) {
      // One of two that are joined is enough, and it may have got its wire a moment ago.
      if (p.part.joins?.some((j) => j.includes(k) && j.some((o) => !bare(o)))) continue
      const good = v.ground || /^(GND|G|-|K)$/.test(k)
        ? this.feed(e(k))
        : v.needs
          ? this.feed(e(k), v.needs, level) || !reach(chip, v)
          : v.wants
            ? this.signal(e(k), v.wants) && (p.part.id !== 'led-rgb-5mm' || !!this.between(e(k), 220))
            : /^(VCC|VDD|\+)$/.test(k)
              ? this.feed(e(k), [level, level], level)
              : true
      if (!good) return false
    }
    return pins.length > 0
  }
  // Two legs change places: the wires if it lies on the table, the part itself in a breadboard.
  swap(id: string, a: string, b: string) {
    const p = this.b.parts.get(id)!,
      [x, y] = [id + '.' + a, id + '.' + b]
    if (!p.item.on) {
      const [one, two] = [this.wiresAt(x), this.wiresAt(y)]
      for (const { w, side } of one) this.set(w.id, { [side]: y, via: null })
      for (const { w, side } of two) this.set(w.id, { [side]: x, via: null })
      return one.length + two.length > 0
    }
    const [from, to] = [this.b.seat.get(x), this.b.seat.get(y)],
      first = [...p.pins.keys()][0]
    if (!from || !to) return false
    this.set(id, { turn: (p.turn + 180) % 360 || null, hole: split(first === a ? to : from)[1] })
    return this.b.seat.get(x) === to && this.b.seat.get(y) === from
  }
  // A signal goes to another pin of the board, and the program follows if it names the pin in one place.
  move(end: string, want: Can, near: string) {
    const [id, pin] = split(end),
      chip = this.b.parts.get(id)!,
      to = this.pin(chip, want, this.at(near)),
      mine = this.wiresAt(end)
    if (!to || mine.length !== 1) return false
    this.set(mine[0].w.id, { [mine[0].side]: to, via: null })
    const old = chip.part.pins[pin].io!,
      now = this.about(to).io!
    for (const c of this.items.values()) {
      if (c.type !== 'code' || c.for !== id) continue
      const named = new RegExp(`(#define[ \\t]+\\w+[ \\t]+|\\b(?:int|byte|uint8_t|gpio_num_t)\\s+\\w+\\s*=\\s*)${old}\\b`, 'g'),
        text = String(c.text)
      if (text.match(named)?.length === 1) this.set(c.id, { text: text.replace(named, (_, head: string) => head + now) })
    }
    return true
  }
  // The one wire that joins two things that must not meet.
  unjoin(net: Net, apart: (m: Mend) => boolean) {
    for (const w of this.wiresOf(this.net(net.pins[0])) as WireItem[]) {
      const trial = new Mend(this.was, this.items)
      trial.drop(w.id)
      if (!apart(trial)) continue
      this.drop(w.id)
      return true
    }
    return false
  }
}
