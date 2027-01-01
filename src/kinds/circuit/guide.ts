import { groups, type Part } from './kit'
import { holes } from './net'
import { parts } from './parts/index'

export const examples = [
  [
    { id: 'esp', data: { type: 'part', part: 'esp32-devkit-v1', name: 'Greenhouse 1' } },
    { id: 'air', data: { type: 'part', part: 'dht22', name: 'Air sensor' } },
    { id: 'pull', data: { type: 'part', part: 'resistor-axial', set: { ohms: 10000 } } },
    { id: 'fan', data: { type: 'part', part: 'relay-1ch-5v', name: 'Fan relay' } },
    { id: 'w1', data: { type: 'wire', a: 'esp.3V3', b: 'air.VCC' } },
    { id: 'w2', data: { type: 'wire', a: 'esp.D4', b: 'air.DATA' } },
    { id: 'w3', data: { type: 'wire', a: 'esp.GND.2', b: 'air.GND' } },
    { id: 'w4', data: { type: 'wire', a: 'air.VCC', b: 'pull.1' } },
    { id: 'w5', data: { type: 'wire', a: 'air.DATA', b: 'pull.2' } },
    { id: 'w6', data: { type: 'wire', a: 'esp.D26', b: 'fan.IN' } },
    { id: 'w7', data: { type: 'wire', a: 'esp.VIN', b: 'fan.VCC' } },
    { id: 'w8', data: { type: 'wire', a: 'esp.GND', b: 'fan.GND' } },
  ],
  [
    { id: 'uno', data: { type: 'part', part: 'arduino-uno-r3' } },
    { id: 'bb', data: { type: 'part', part: 'breadboard-half' } },
    { id: 'r1', data: { type: 'part', part: 'resistor-axial', on: 'bb', hole: 'g11', set: { ohms: 220 } } },
    { id: 'led', data: { type: 'part', part: 'led-5mm', on: 'bb', hole: 'f11', turn: 180, set: { color: 'green' } } },
    { id: 'a1', data: { type: 'wire', a: 'uno.D13', b: 'bb.j15' } },
    { id: 'a2', data: { type: 'wire', a: 'bb.j10', b: 'bb.top-9' } },
    { id: 'a3', data: { type: 'wire', a: 'uno.GND', b: 'bb.top-1' } },
    {
      id: 'main',
      data: {
        type: 'code', name: 'main.ino', for: 'uno',
        text: '#define LED 13\n\nvoid setup() {\n  pinMode(LED, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED, HIGH);\n  delay(500);\n  digitalWrite(LED, LOW);\n  delay(500);\n}\n',
      },
    },
  ],
]
const kind = (p: Part, pin: string) => {
  const v = p.pins[pin]
  return pin + (v.ground ? ' ground' : v.gives ? ` gives ${v.gives} V` : v.needs ? ` needs ${v.needs[0] === v.needs[1] ? v.needs[0] : v.needs.join('-')} V` : v.free ? ' (nothing)' : v.can ? ` [${v.can.filter((c) => c !== 'in' && c !== 'out').join(' ')}${v.can.includes('out') ? '' : ' input only'}]` : v.wants ? ` to ${v.wants}` : '').replace(' []', '')
}
const line = (p: Part) => {
  const set = Object.entries(p.set ?? {}).map(([k, s]) => k + ': ' + (s.kind === 'choice' ? s.choices.map(([v]) => v).join(' | ') : `number in ${s.unit}`))
  return `${p.id}: ${p.name}. ${p.about}` + (Object.keys(p.pins).length ? ` Pins: ${Object.keys(p.pins).map((k) => kind(p, k)).join(', ')}.` : ` It has ${holes(p)}.`) + (set.length ? ` set { ${set.join(', ')} }.` : '') + (p.library ? ` Library ${p.library}.` : '')
}
const topicOf = (group: string) => 'parts-' + group.toLowerCase()
const list = groups.map((g) => [g, parts.filter((p) => p.group === g)] as const).filter(([, l]) => l.length)
// Every part in full is far more than a circuit needs, so the first topic has only the names.
export const topics: Record<string, string> = {
  parts: 'The ids of all parts. Pins, volts and settings are in the topic of each group.\n\n' + list.map(([g, l]) => `${g} (topic ${topicOf(g)})\n${l.map((p) => (p.id.includes(p.short.toLowerCase()) ? p.id : `${p.id} (${p.short})`)).join(', ')}`).join('\n\n'),
  ...Object.fromEntries(list.map(([g, l]) => [topicOf(g), l.map(line).join('\n')])),
}
export const guide = `A circuit file holds parts, the wires between them, and the program of every board. Draw what a person can build on a table: real parts, real pins, each with ground and a supply it can stand.

Read the topic parts first (get_file_guide with topic parts). It has the ids of all parts by group. Then read the topics of the groups you use, such as parts-boards and parts-sensors, for the exact pin names. Use only those.

part {part, name?, x?, y?, turn? 0|90|180|270, flip? true to mirror it left to right, on?, hole?, mountedOn?, set?}. Give it a short id that reads well in a wire: esp, air, led1. Leave x and y out: parts find their place beside the board, in the order of its pins, and wires are laid by themselves. In a breadboard a part has on (the id of the breadboard) and hole (where its first pin goes, such as e4) instead of x and y. Without a breadboard, wires go from pin to pin, which is clearer for modules.

Set mountedOn on a carrier shield to the id of its compatible host board. The shield's signal and power headers then share the host nets. Use esp32-expansion-30 with esp32-devkit-v1, nano-expansion-shield with arduino-nano, or uno-sensor-shield with arduino-uno-r3 or arduino-uno-r4-wifi.

wire {a, b, color?}. An end is part.pin: esp.D4, uno.GND.2, bb.a12. Several wires can start at one pin. Where cables meet between parts, put a part wire-joint there, give it no place, and let three or more wires start at its pin 1. Leave color out: ground is dark, supply is red, SDA blue, SCL yellow, others differ by themselves.

Breadboard: a to e of one column are connected, f to j too, but not with each other. The rails top+, top-, bot+ and bot- run along the whole board and have power only when a wire brings it. A resistor covers 5 columns, an LED 2, so its legs land in different columns. An LED covers the holes behind its legs: with turn 180 it lies over the middle and leaves the holes above it free.

code {name, for, text}. for is the id of the board. The first file is main.ino. Write Arduino C++ that compiles: includes first, pins as #define with the names from the drawing, then setup and loop. Print a line over Serial when something important happens, so a person can follow. Never write a Wi-Fi password or a key into it: include "secrets.h" and use WIFI_NAME and WIFI_PASSWORD.

world {by, on, feel, reach, seconds, back?, delay?}. Only for the simulation: by (a heater, fan, pump, lamp or relay) moves what the sensor on feels, such as temperature. reach is how far it goes when it is fully on for long, seconds how long two thirds of that take. Add one when a program controls something, so that run_circuit can say how well it does.

note {x, y, text}. Only when something cannot be seen in the drawing.

Rules that keep parts alive
- ESP32 pins stand 3.3 V. A signal of 5 V needs a divider or a level shifter. The Uno works with 5 V.
- An LED always has a resistor in series, 220 to 330 ohms.
- A pin gives about 20 mA. Motors, fans, pumps, relay coils and strips of LEDs get a supply of their own, with the ground shared.
- DHT sensors and buttons need a pull-up. INPUT_PULLUP does it for a button.
- On an ESP32 use D32 to D35, VP and VN for analog reading when Wi-Fi is on. D34, D35, VP and VN can only read. Leave D12, D2, D15 and D5 for last.
- Give Serial2 of an ESP32 its pins: Serial2.begin(9600, SERIAL_8N1, 16, 17). Without them it is not on RX2 and TX2.
- Two parts on one I2C bus share SDA and SCL and need different addresses.

Order of work: all parts and wires in one edit, then the code, then check_file with fix=true, then run_circuit, then look_at_file once. The check with fix=true connects parts that have no wires, adds the resistors, transistors and diodes that are missing, moves wires off wrong pins and lays every cable anew. So for a plain circuit it is enough to send the parts, let it connect them, and read the file to see which pins it chose before you write the code.

run_circuit compiles and runs it. Give it a scenario that proves what was asked: set what a sensor feels to both sides of a limit, press each button, and read in the answer whether the lamp, motor or display did what it should. Repair and run again until it does.

An ESP32 that measures the air and switches a fan
${JSON.stringify(examples[0])}

An Uno that blinks an LED on a breadboard
${JSON.stringify(examples[1])}`
