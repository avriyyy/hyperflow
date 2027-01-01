import type { Kind } from '../../work/kind'
import { inOrder, newId, slot, type Edit, type Item, type Items } from '../../work/model'
import { arrange } from './arrange'
import { check, mend, nameOf, pinName } from './check'
import { guide, topics } from './guide'
import { bench, isBoard, isJoint, split, type Net, type PartItem } from './net'
import { partOf } from './parts/index'
import type { Part } from './kit'
import { draw, prepare } from './draw'
import { piece } from './piece'
import { schema, type Code } from './schema'
import { partsOf, table } from './tables'

const words = (i: Item) =>
  i.type === 'part' ? [i.name, partOf.get(String(i.part))?.name].filter(Boolean).join(' ') : i.type === 'code' ? i.name + '\n' + i.text : i.type === 'note' ? String(i.text) : ''
// "LED", then "LED 2": the first name that nobody has.
export function freeName(items: Items, part: string) {
  const short = partOf.get(part)?.short ?? part,
    taken = new Set([...items.values()].filter((i) => i.type === 'part').map((i) => i.name))
  let n = 1
  while (taken.has(n > 1 ? short + ' ' + n : short)) n++
  return n > 1 ? short + ' ' + n : short
}
export const circuit: Kind = {
  kind: 'circuit',
  title: 'Circuit',
  part: 'view',
  schema,
  holds: { '': ['part', 'wire', 'code', 'world', 'note'] },
  blank: () => [],
  words,
  guide,
  topics,
  check: (items, changed) => check(items, changed),
  mend: (items) => mend(items, true),
  prepareDrawing: prepare,
  draw,
  piece,
  parts: partsOf,
  table,
  outline(items) {
    const b = bench(items),
      list = [...items.values()].sort(inOrder),
      parts = list.filter((i) => i.type === 'part') as PartItem[]
    const lines = parts.map((i) => `${i.id} part ${i.part}${i.name ? ` "${i.name}"` : ''}${i.mountedOn ? ` mounted on ${i.mountedOn}` : i.on ? ` in ${i.on} at ${i.hole}` : ` at ${Math.round(i.x ?? 0)},${Math.round(i.y ?? 0)}`}${i.set ? ' ' + JSON.stringify(i.set) : ''}`)
    const nets = b.nets
      .filter((n) => n.pins.some((e) => split(e)[0] !== split(n.pins[0])[0]))
      .map((n) => n.name + ': ' + n.pins.map((e) => `${split(e)[0]}.${split(e)[1]}`).join(', '))
    const wires = b.wires.map((w) => `${w.id} ${w.a} - ${w.b}`)
    const code = list.filter((i) => i.type === 'code').map((i) => `${i.id} code ${i.name} for ${i.for}, ${(i as Code).text.split('\n').length} lines`)
    return [
      parts.length ? 'Parts\n' + lines.join('\n') : 'Empty. Add a board first.',
      wires.length && 'Wires\n' + wires.join('\n'),
      nets.length && 'What is connected\n' + nets.join('\n'),
      code.length && 'Code\n' + code.join('\n'),
    ]
      .filter(Boolean)
      .join('\n\n')
  },
  settle(items, changed, was) {
    const out: Edit[] = [],
      gone = new Set([...changed].filter((id) => was.get(id)?.type === 'part' && !items.has(id)))
    // A part that is taken away takes its wires and its program with it, and what stood in a breadboard lies on the table.
    if (gone.size) {
      const before = bench(was)
      for (const i of items.values()) {
        if (i.type === 'wire' ? [i.a, i.b].some((e) => gone.has(split(String(e))[0])) : i.type === 'world' && (gone.has(String(i.by)) || gone.has(String(i.on)))) out.push({ id: i.id, drop: true })
        else if (i.type === 'code' && gone.has(String(i.for))) out.push({ id: i.id, drop: true })
        else if (i.type === 'part' && i.mountedOn && gone.has(String(i.mountedOn))) out.push({ id: i.id, set: { mountedOn: null } })
        else if (i.type === 'part' && i.on && gone.has(String(i.on))) {
          const p = before.parts.get(i.id)
          out.push({ id: i.id, set: { on: null, hole: null, x: Math.round(p?.x ?? 0), y: Math.round(p?.y ?? 0) } })
        }
      }
    }
    // A joint is for three or more. With two cables left they are one again, and with one it goes.
    const loose = new Set([...changed].flatMap((id) => (was.get(id)?.type === 'wire' ? [was.get(id)!.a, was.get(id)!.b].map((e) => split(String(e))[0]) : [])))
    for (const id of loose) {
      if (!isJoint(partOf.get(String(items.get(id)?.part)))) continue
      const left = [...items.values()].filter((i) => i.type === 'wire' && [i.a, i.b].some((e) => split(String(e))[0] === id))
      if (left.length > 2) continue
      const ends = left.map((i) => String(split(String(i.a))[0] === id ? i.b : i.a))
      if (left.length === 2 && ends[0] !== ends[1]) out.push({ id: left[0].id, set: { a: ends[0], b: ends[1], via: null } }, { id: left[1].id, drop: true })
      else for (const i of left) out.push({ id: i.id, drop: true })
      out.push({ id, drop: true })
    }
    const fresh = [...changed].map((id) => items.get(id)).filter((i): i is PartItem => i?.type === 'part' && partOf.has(String(i.part)))
    if (fresh.length) {
      const named = new Map(items)
      for (const i of fresh)
        if (!i.name && !was.has(i.id)) {
          const name = freeName(named, i.part)
          named.set(i.id, { ...i, name })
          out.push({ id: i.id, set: { name } })
        }
      if (fresh.some((i) => !i.on && (i.x === undefined || i.y === undefined))) out.push(...arrange(items))
    }
    return out
  },
}
// What a library is included with, where that is not its name.
const heads: Record<string, string> = {
  'Adafruit ADS1X15': 'Adafruit_ADS1X15',
  'Adafruit AHTX0': 'Adafruit_AHTX0',
  'Adafruit BME280 Library': 'Adafruit_BME280',
  'Adafruit BMP085 Library': 'Adafruit_BMP085',
  'Adafruit PWM Servo Driver Library': 'Adafruit_PWMServoDriver',
  'Adafruit PCD8544 Nokia 5110 LCD Library': 'Adafruit_PCD8544',
  'Adafruit SHT31 Library': 'Adafruit_SHT31',
  'DHT sensor library': 'DHT',
  'HX711 Arduino Library': 'HX711',
  'LiquidCrystal I2C': 'LiquidCrystal_I2C',
  'SparkFun MAX3010x Pulse and Proximity Sensor Library': 'MAX30105',
  GxEPD2: 'GxEPD2_BW',
  U8g2: 'U8g2lib',
}
function headOf(part: Part, chip?: string) {
  if (!part.library) return
  if (part.library === 'Servo' && chip === 'esp') return 'ESP32Servo'
  if (part.library.includes('ST7735 and')) return part.id.includes('st7789') ? 'Adafruit_ST7789' : 'Adafruit_ST7735'
  return heads[part.library] ?? part.library.replace(/ /g, '_')
}
// The first file of a board: the pins that have a wire, by name, and what is on them.
export function starter(items: Items, board: string): Edit {
  const b = bench(items),
    p = b.parts.get(board)!,
    lines: string[] = [],
    setup: string[] = [],
    include = new Set<string>()
  const seen = new Set<string>()
  for (const [pin, v] of Object.entries(p.part.pins)) {
    const net = b.netOf.get(board + '.' + pin)
    if (!v.io || !net || net.pins.length < 2 || seen.has(v.io)) continue
    // Behind a resistor stands what the pin is for.
    const beyond = (n: Net, seen: Net[] = []): string | undefined => {
      const ends = n.pins.filter((e) => split(e)[0] !== board),
        real = ends.find((e) => b.parts.get(split(e)[0])!.part.id !== 'resistor-axial')
      if (real || seen.length > 2) return real
      for (const e of ends) {
        const next = b.netOf.get(split(e)[0] + '.' + (split(e)[1] === '1' ? '2' : '1'))
        if (next && next !== n && !next.ground && !next.volts && !seen.includes(next)) return beyond(next, [...seen, n])
      }
    }
    const other = beyond(net)
    if (!other) continue
    seen.add(v.io)
    const [id, end] = split(other),
      part = b.parts.get(id)!.part,
      name = nameOf(b, id).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^(\d)/, '_$1') + (Object.keys(part.pins).length > 2 && !/^(IN|SIG|DATA|PWM|A$|K$|1\.|2\.)/.test(end) ? '_' + end.toUpperCase().replace(/\W/g, '') : '')
    lines.push(`#define ${name} ${v.io}`)
    const can = part.pins[end]?.can ?? []
    if (part.library && can.includes('sda')) include.add('Wire')
    if (part.library && can.includes('sck')) include.add('SPI')
    const head = headOf(part, p.part.chip?.runs || undefined)
    if (head) include.add(head)
    if (part.id === 'button-6mm') setup.push(`  pinMode(${name}, INPUT_PULLUP);`)
    else if (part.group === 'Outputs' && part.id !== 'servo-sg90') setup.push(`  pinMode(${name}, OUTPUT);`)
  }
  const text = [...[...include].map((h) => `#include <${h}.h>`), include.size ? '' : undefined, ...lines, lines.length ? '' : undefined, 'void setup() {', `  Serial.begin(${p.part.chip?.runs === 'esp' ? 115200 : 9600});`, ...setup, '}', '', 'void loop() {', '}', ''].filter((l) => l !== undefined).join('\n')
  return { id: newId(), data: { type: 'code', name: 'main.ino', for: board, text, at: slot([...items.values()].sort(inOrder)) } }
}
export { isBoard, pinName }
