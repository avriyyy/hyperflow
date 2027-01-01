import { shieldHosts } from './shields'
import type { Edit, Items, Problem } from '../../work/model'
import type { Pin } from './kit'
import { bench, holes, isBoard, split, type Bench, type Net } from './net'
import { isLamp, isLoad, Mend, rank, reach } from './mend'
import type { Code } from './schema'

type Way = (m: Mend) => boolean
const ways = new WeakMap<Problem, Way>()
const worst = (list: Problem[]) => list.filter((p) => p.level === 'error').length
export const unwired = / has no wires yet\.$/
// Tries a repair on a copy. It counts only when the problem is gone and nothing worse came.
function attempt(items: Items, was: Items, p: Problem, before: Problem[]): Mend | undefined {
  const m = new Mend(was, items)
  if (!ways.get(p)?.(m)) return
  const after = check(m.items)
  if (after.some((v) => v.id === p.id && v.text === p.text) || worst(after) > worst(before) - Number(p.level === 'error')) return
  return m
}
// All of them, one after the other, because each has to see what the last one did. With `connect` also parts that have no wire yet.
export function mend(items: Items, connect = false): Edit[] {
  let now = new Mend(items)
  // Ways that were bent by hand are found anew.
  if (connect) for (const w of now.b.wires) if (w.via) now.set(w.id, { via: null })
  const tried = new Set<string>()
  for (let i = 0; i < 80; i++) {
    const list = check(now.items),
      // The picky ones get their pins first.
      turn = (p: Problem) => (unwired.test(p.text) ? Math.min(4, ...Object.values(now.b.parts.get(p.id!)?.part.pins ?? {}).map((v) => rank(v) || 4)) : 0),
      next = list.slice().sort((a, c) => turn(a) - turn(c)).find((p) => ways.has(p) && !tried.has(p.id + p.text) && (connect || !unwired.test(p.text)))
    if (!next) break
    tried.add(next.id + next.text)
    now = attempt(now.items, items, next, list) ?? now
  }
  return now.edits()
}
// Ohms between two nets, through one resistor.
function resistors(b: Bench) {
  const out: { id: string; a?: Net; b?: Net; ohms: number }[] = []
  for (const p of b.parts.values())
    if (p.part.id === 'resistor-axial') out.push({ id: p.id, a: b.netOf.get(p.id + '.1'), b: b.netOf.get(p.id + '.2'), ohms: Number(p.item.set?.ohms ?? 220) })
  return out
}
export const nameOf = (b: Bench, id: string) => b.parts.get(id)?.item.name || b.parts.get(id)?.part.short || id
// "GPIO 4" for a chip whose pins have numbers, else what is printed beside it.
export const pinName = (b: Bench, end: string) => {
  const [id, pin] = split(end),
    part = b.parts.get(id)?.part,
    io = part?.pins[pin]?.io
  return part?.chip?.fqbn.startsWith('esp32') && io ? 'GPIO ' + io : pin.replace(/\.\d+$/, '')
}

export function check(items: Items, changed?: Set<string>): Problem[] {
  const b = bench(items),
    out: Problem[] = [],
    ohms = resistors(b)
  const say = (level: Problem['level'], id: string, text: string, way?: Way) => {
    if (out.length >= 300) return
    const p: Problem = { id, level, text }
    if (way) {
      ways.set(p, way)
      let found: Edit[] | undefined | null = null
      // Worked out when somebody asks for it.
      Object.defineProperty(p, 'repair', { enumerable: true, get: () => (found === null ? (found = attempt(items, items, p, out)?.edits()) : found) })
    }
    out.push(p)
  }
  // The supply of a part, taken from another pin.
  const again = (end: string, pin: Pin): Way => (m) => {
    const mine = m.wiresAt(end)
    if (mine.length !== 1) return false
    m.drop(mine[0].w.id)
    return m.feed(end, pin.needs)
  }
  const about = (end: string): Pin => {
    const [id, pin] = split(end)
    return b.parts.get(id)?.part.pins[pin] ?? {}
  }
  const where = (end: string) => pinName(b, end) + ' of ' + nameOf(b, split(end)[0])
  for (const { wire, end } of b.missing) {
    const [id, pin] = split(end),
      p = b.parts.get(id)
    say('error', wire.id, p ? `${nameOf(b, id)} has no pin ${pin}. It has ${isBoard(p.part) ? holes(p.part) : [...p.pins.keys()].join(', ')}.` : `The wire ends at ${id}, which is not there.`, (m) => (m.drop(wire.id), true))
  }
  for (const p of b.parts.values()) {
    if (!p.item.mountedOn) continue
    const host = b.parts.get(p.item.mountedOn)
    if (!host || !shieldHosts(p.part.id).includes(host.part.id))
      say('error', p.id, 'Choose a compatible board for this shield.')
  }
  const wired = new Set<string>(),
    touched = new Set(b.wires.map((w) => b.netOf.get(w.a) ?? b.netOf.get(w.b)))
  const apart = new Set<string>()
  for (const net of b.nets) {
    if (net.pins.length < 2) continue
    // Legs that are one piece inside are not a wire.
    if (touched.has(net) || net.pins.some((p) => split(p)[0] !== split(net.pins[0])[0])) net.pins.forEach((p) => wired.add(p))
    const first = net.pins[0],
      at = split(first)[0]
    const sources = net.pins.filter((p) => about(p).gives !== undefined)
    if (net.ground && sources.length) {
      say('error', split(sources[0])[0], `${where(sources[0])} is connected to ground. That is a short circuit.`, (m) => m.unjoin(net, (t) => !sources.some((p) => t.net(p)?.ground)))
      continue
    }
    const volts = [...new Set(sources.map((p) => about(p).gives!))]
    if (volts.length > 1) say('error', at, `${volts.sort().join(' V and ')} V are connected to each other: ${sources.map(where).join(', ')}.`, (m) =>
        m.unjoin(net, (t) => sources.every((p) => t.net(p)!.pins.every((e) => (about(e).gives ?? about(p).gives) === about(p).gives))),
      )
    for (const p of net.pins) {
      const pin = about(p),
        id = split(p)[0]
      if (net.volts && pin.most && net.volts > pin.most) say('error', id, `${where(p)} gets ${net.volts} V and stands ${pin.most} V at most.`)
      if (pin.needs && net.volts && (net.volts < pin.needs[0] || net.volts > pin.needs[1])) say(net.volts > pin.needs[1] ? 'error' : 'warning', id, `${where(p)} gets ${net.volts} V. It needs ${pin.needs[0] === pin.needs[1] ? pin.needs[0] : pin.needs.join(' to ')} V.`, again(p, pin))
      if (pin.needs && net.ground) say('error', id, `${where(p)} is the supply of the part, and it is connected to ground.`, again(p, pin))
      if (pin.io && net.ground && !pin.can?.includes('in')) say('error', id, `${where(p)} is connected to ground.`)
    }
    const chips = net.pins.filter((p) => about(p).io)
    for (const p of net.pins) {
      const wants = about(p).wants
      if (!wants || wants === 'in' || !chips.length) continue
      const good = chips.some((c) => about(c).can?.includes(wants))
      const chip = b.parts.get(split(chips[0])[0])!
      // Any pin of an ESP32 can be I2C, the others have two pins for it.
      const free = chip.part.chip?.fqbn.startsWith('esp') && (wants === 'sda' || wants === 'scl') && about(chips[0]).can?.includes('out')
      if (!good && !free) {
        const words = { out: 'an output', pwm: 'a PWM pin', adc: 'an analog input', sda: 'SDA', scl: 'SCL' } as Record<string, string>
        say('error', split(p)[0], `${where(p)} needs ${words[wants] ?? wants}, and ${where(chips[0])} is not one. ${chip.part.short} has ${Object.entries(chip.part.pins).filter(([, v]) => v.can?.includes(wants)).slice(0, 6).map(([k]) => k).join(', ')}.`, (m) => chips.length === new Set(chips.map((c) => split(c)[1])).size && m.move(chips.find((c) => m.wiresAt(c).length === 1) ?? chips[0], wants, p))
      }
    }
    // A care about analog reading only matters where something is read that way.
    const analog = net.pins.some((p) => about(p).wants === 'adc')
    for (const c of chips) if (about(c).care && (analog || !about(c).care!.startsWith('Analog'))) say('warning', split(c)[0], `${where(c)}: ${about(c).care}`)
    // What a sensor puts out, for a chip that stands less. It cannot be more than its own supply.
    for (const p of net.pins) {
      const pin = about(p),
        own = b.parts.get(split(p)[0])!
      if (!pin.high || own.part.chip) continue
      const supply = Object.entries(own.part.pins).find(([, v]) => v.needs)?.[0],
        volts = Math.min(pin.high, (supply && b.netOf.get(own.id + '.' + supply)?.volts) || pin.high),
        weak = chips.find((c) => (about(c).most ?? 99) < volts)
      if (weak) say('warning', own.id, `${where(p)} gives ${volts} V, and ${where(weak)} stands ${about(weak).most} V. Put 1 kΩ between them and 2.2 kΩ from ${pinName(b, weak)} to ground.`, (m) => {
          const away = m.between(p, 1000)
          if (!away) return false
          const r = m.part('resistor-axial', away, { ohms: 2200 })
          return m.wire(r + '.1', away) && m.feed(r + '.2')
        })
    }
    // Boards that talk to each other.
    const talk = [...new Set(chips.map((p) => split(p)[0]))]
    if (talk.length > 1 && !net.ground && !net.volts) {
      const [one, two] = talk,
        ground = (id: string) => Object.entries(b.parts.get(id)!.part.pins).filter(([, v]) => v.ground).map(([k]) => id + '.' + k),
        shared = ground(one).some((g) => ground(two).some((h) => b.netOf.get(g) === b.netOf.get(h) && b.netOf.get(g)))
      if (!shared && !apart.has(one + two)) {
        apart.add(one + two)
        say('error', two, `${nameOf(b, one)} and ${nameOf(b, two)} are connected and have no ground together. Connect GND of one to GND of the other.`, (m) => m.wire(ground(one)[0], ground(two)[0]))
      }
      for (const way of ['tx', 'rx'] as const) {
        const same = chips.filter((p) => about(p).can?.includes(way))
        if (new Set(same.map((p) => split(p)[0])).size > 1) say('warning', two, `${same.map(where).join(' and ')} are connected. For serial, TX of one board goes to RX of the other.`, (m) => {
          const [from, to] = [same.find((p) => split(p)[0] === one)!, same.find((p) => split(p)[0] === two)!],
            mine = m.wiresAt(to).filter(({ w }) => w.a === from || w.b === from),
            other = Object.entries(b.parts.get(two)!.part.pins).find(([, v]) => v.can?.includes(way === 'tx' ? 'rx' : 'tx') && !!v.care === !!about(to).care)?.[0]
          if (mine.length !== 1 || !other) return false
          m.set(mine[0].w.id, { [mine[0].side]: two + '.' + other, via: null })
          return true
        })
      }
    }
    // A motor or a lamp takes more than a pin gives.
    for (const p of net.pins) {
      const own = b.parts.get(split(p)[0])!,
        part = own.part
      if (isLoad(own) && chips.length && !net.volts && !net.ground) say('error', split(p)[0], `${nameOf(b, split(p)[0])} takes ${part.draws} mA and ${where(chips[0])} gives about 20 mA. Put a relay or a transistor between them.`, (m) => m.driver(own.id))
    }
  }
  const address = new Map<string, string>(),
    boards = [...b.parts.values()].filter((p) => p.part.chip)
  for (const p of b.parts.values()) {
    if (isBoard(p.part)) continue
    const on = (pin: string) => b.netOf.get(p.id + '.' + pin),
      used = [...p.pins.keys()].some((pin) => wired.has(p.id + '.' + pin)),
      name = nameOf(b, p.id)
    if (!used) {
      if (b.parts.size > 1) say('warning', p.id, name + ' has no wires yet.', (m) => m.connect(p.id))
      continue
    }
    if (!p.part.chip)
      for (const [pin, v] of Object.entries(p.part.pins)) {
        const net = on(pin)
        if (v.ground && !net?.ground) say('error', p.id, `${name} has no ground. Connect ${pin} to a GND pin.`, (m) => m.feed(p.id + '.' + pin))
        // A relay contact conducts only while closed. Never auto-wire around the switch.
        const switched = v.needs && net?.pins.some(end => {
          const [id, contact] = split(end)
          if (!b.parts.get(id)?.part.id.startsWith('relay-')) return false
          const match = /^(NO|NC|COM)(\.\d+)?$/.exec(contact)
          if (!match) return false
          const peers = match[1] === 'COM' ? ['NO', 'NC'] : ['COM']
          return peers.some(peer => !!b.netOf.get(id + '.' + peer + (match[2] ?? ''))?.volts)
        })
        if (v.needs && !net?.volts && !net?.ground && !switched) {
          const own = boards.length > 0 && !boards.some((c) => reach(c, v))
          say(own ? 'warning' : 'error', p.id, own ? `${name} needs ${v.needs[0] === v.needs[1] ? v.needs[0] : v.needs.join(' to ')} V on ${pin}, and the board does not give that. Add a battery or an adapter for it.` : `${name} has no supply. Connect ${pin} to ${v.needs[1] < 4.5 || v.needs[0] < 3.4 ? '3V3' : '5 V'}.`, (m) => m.feed(p.id + '.' + pin, v.needs, m.home(p.id) && m.level(m.home(p.id)!)))
        }
        if (v.wants && !wired.has(p.id + '.' + pin)) say('warning', p.id, `${pin} of ${name} is not connected.`, (m) => m.signal(p.id + '.' + pin, v.wants!))
      }
    if (p.item.on && p.pins.size === 2 && !p.part.joins && !isLamp(p.part.id)) {
      const [a, k] = [...p.pins.keys()].map(on)
      if (a && a === k) say('warning', p.id, `Both legs of ${name} are connected to each other, so it does nothing. Turn it, or put its legs in different rows of holes.`)
    }
    if (isLamp(p.part.id)) {
      const [a, k] = [on('A'), on('K')]
      const via = (n?: Net) => ohms.some((r) => n && (r.a === n || r.b === n))
      const strong = (n?: Net) => n && (n.volts || n.ground || n.pins.some((e) => about(e).io))
      if (a && k && a === k) say('error', p.id, `Both legs of ${name} are connected to each other.`)
      else if (!via(a) && !via(k) && strong(a) && strong(k)) say('error', p.id, `${name} has no resistor. It takes too much current and burns out. Put 220 Ω in series.`, (m) => !!(m.between(p.id + '.A', 220) || m.between(p.id + '.K', 220)))
      if (a?.ground || k?.volts) say('warning', p.id, `${name} is the wrong way round. A, the leg with the bend, goes to the plus.`, (m) => m.swap(p.id, 'A', 'K'))
    }
    if (p.part.id === 'led-rgb-5mm')
      for (const leg of ['R', 'G', 'B']) {
        const net = on(leg)
        if (net && wired.has(`${p.id}.${leg}`) && (net.volts || net.pins.some((e) => about(e).io))) say('error', p.id, `${leg} of ${name} has no resistor. It takes too much current and burns out. Put 220 Ω in series.`, (m) => !!m.between(`${p.id}.${leg}`, 220))
      }
    if (p.part.id === 'transistor-npn-to92' && on('B')?.pins.some((e) => about(e).io)) say('error', p.id, `The base of ${name} has no resistor, and the pin gives too much current. Put 1 kΩ between them.`, (m) => !!m.between(p.id + '.B', 1000))
    if (p.part.id === 'capacitor-electrolytic' && ((on('-')?.volts && !on('+')?.volts) || on('+')?.ground)) say('error', p.id, `${name} is the wrong way round and can burst. The side with the stripe goes to ground.`, (m) => m.swap(p.id, '+', '-'))
    if (p.part.id === 'photoresistor-5mm')
      for (const leg of ['1', '2']) {
        const net = on(leg)
        if (net?.pins.some((e) => about(e).can?.includes('adc')) && !ohms.some((r) => r.a === net || r.b === net)) say('warning', p.id, `${name} needs a second resistor to be read. Put 10 kΩ from ${where(net.pins.find((e) => about(e).io)!)} to ground, and the other leg to the supply.`, (m) => {
          const r = m.part('resistor-axial', `${p.id}.${leg}`, { ohms: 10_000 })
          return m.wire(r + '.1', `${p.id}.${leg}`) && m.feed(r + '.2')
        })
      }
    if (p.part.id === 'dht22') {
      const data = on('DATA')
      if (data && wired.has(p.id + '.DATA') && !ohms.some((r) => (r.a === data && r.b?.volts) || (r.b === data && r.a?.volts))) say('warning', p.id, `DATA of ${name} has no pull-up. A resistor of 10 kΩ to the supply makes readings steady.`, (m) => {
        const r = m.part('resistor-axial', p.id + '.DATA', { ohms: 10_000 })
        return m.wire(r + '.1', p.id + '.DATA') && m.wire(r + '.2', p.id + '.VCC')
      })
    }
    if (p.part.address) {
      const bus = on('SDA')
      if (bus && wired.has(p.id + '.SDA')) {
        const key = bus.id + (p.item.set?.address ?? p.part.address[0]),
          other = address.get(key)
        if (other) say('error', p.id, `${name} and ${nameOf(b, other)} have the same I²C address ${p.item.set?.address ?? p.part.address[0]}. Change one of them.`, (m) => {
          const used = [...b.parts.values()].filter((o) => o.part.address && b.netOf.get(o.id + '.SDA') === bus).map((o) => String(o.item.set?.address ?? o.part.address![0])),
            free = p.part.set?.address && p.part.address!.find((v) => !used.includes(v))
          if (!free) return false
          m.set(p.id, { set: { ...p.item.set, address: free } })
          return true
        })
        address.set(key, p.id)
      }
    }
  }
  // Milliamperes from the regulator of a board.
  const load = new Map<string, number>()
  for (const p of b.parts.values())
    if (p.part.draws && !p.part.chip)
      for (const [pin, v] of Object.entries(p.part.pins)) {
        const net = v.needs && b.netOf.get(p.id + '.' + pin)
        if (net && net.volts) load.set(net.id, (load.get(net.id) ?? 0) + p.part.draws)
      }
  for (const net of b.nets) {
    const mA = load.get(net.id) ?? 0,
      from = net.pins.find((p) => about(p).gives !== undefined && b.parts.get(split(p)[0])?.part.chip),
      most = net.volts === 3.3 ? (b.parts.get(split(from ?? '')[0])?.part.chip?.runs === 'avr' ? 50 : 500) : 500
    if (from && mA > most) say('warning', split(from)[0], `The parts on ${where(from)} take about ${mA} mA, and it gives ${most} mA. Use a supply of their own with a shared ground.`)
  }
  // Pins that the program uses and the drawing does not.
  for (const c of items.values()) {
    if (c.type !== 'code') continue
    const code = c as Code,
      p = b.parts.get(code.for)
    if (!p?.part.chip) {
      say('error', c.id, `${code.name} belongs to ${code.for}, which is not a board in this file.`)
      continue
    }
    const plain = code.text.replace(/\/\*[\s\S]*?\*\/|\/\/.*|"(?:\\.|[^"\\\n])*"/g, ' '),
      names = new Map([...plain.matchAll(/(?:#define\s+(\w+)\s+|\b(?:const\s+|constexpr\s+|static\s+)*(?:int|byte|uint8_t|gpio_num_t)\s+(\w+)\s*=\s*)(A?\d+)\b/g)].map((m) => [m[1] ?? m[2], m[3]])),
      byIo = new Map<string, string[]>()
    for (const [pin, v] of Object.entries(p.part.pins)) if (v.io) byIo.set(v.io, [...(byIo.get(v.io) ?? []), pin])
    // The names printed on the board are those of an older core.
    const bare = p.part.chip.name === 'ESP32' && /\bSerial2\s*\.\s*begin\s*\(\s*([^,()]+)\)/.exec(plain)
    if (bare) say('warning', c.id, `${code.name} starts Serial2 without its pins. That is GPIO 4 and 25, not RX2 and TX2. Write Serial2.begin(${bare[1].trim()}, SERIAL_8N1, 16, 17).`)
    const seen = new Set<string>()
    for (const [, said] of plain.matchAll(/\b(?:pinMode|digitalWrite|digitalRead|analogRead|analogWrite|tone|attach|ledcAttach)\s*\(\s*(\w+)/g)) {
      const io = names.get(said) ?? said
      if (!/^A?\d+$/.test(io) || seen.has(io)) continue
      seen.add(io)
      const pins = byIo.get(io)
      if (!pins) say('error', c.id, `${code.name} uses pin ${io}. ${p.part.short} has no such pin.`)
      else if (!pins.some((pin) => wired.has(p.id + '.' + pin)) && !(io === '13' && p.part.chip.runs === 'avr') && !(io === '2' && p.part.chip.runs === 'esp')) say('warning', c.id, `${code.name} uses pin ${io}, and no wire is on it.`)
    }
  }
  return changed ? out.filter((p) => !p.id || near(b, items, p.id, changed)) : out
}
// Only what touches the change: the part itself, or one that shares a wire with it.
function near(b: Bench, items: Items, id: string, changed: Set<string>) {
  if (changed.has(id)) return true
  const mine = b.wires.filter((w) => split(w.a)[0] === id || split(w.b)[0] === id)
  if (mine.some((w) => changed.has(w.id) || changed.has(split(w.a)[0]) || changed.has(split(w.b)[0]))) return true
  const on = items.get(id)?.on ?? items.get(id)?.for
  return typeof on === 'string' && changed.has(on)
}
