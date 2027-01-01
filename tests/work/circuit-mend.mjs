// Parts that are connected by themselves, and mistakes that are repaired by themselves.
import assert from 'node:assert/strict'
import './ts.mjs'
const { circuit } = await import('../../src/kinds/circuit/model.ts')
const { check, mend } = await import('../../src/kinds/circuit/check.ts')
const { bench } = await import('../../src/kinds/circuit/net.ts')
const { lay } = await import('../../src/kinds/circuit/render.ts')
const { parts } = await import('../../src/kinds/circuit/parts/index.ts')
const { seat, run } = await import('../../src/work/model.ts')
function edit(items, edits) {
  const was = new Map(items),
    apply = (list) => {
      const { now } = run(items, list)
      for (const [id, v] of now) v ? items.set(id, v) : items.delete(id)
      return new Set(now.keys())
    }
  apply(circuit.settle(items, apply(seat(items, edits)), was))
  for (const { id, type, at, in: _, ...rest } of items.values()) {
    const r = circuit.schema[type].safeParse(rest)
    assert(r.success, id + ' ' + JSON.stringify(r.error?.issues))
  }
  return items
}
const make = (o) => edit(new Map(), Object.entries(o).map(([id, v]) => ({ id, data: typeof v === 'string' ? { type: 'wire', a: v.split(' ')[0], b: v.split(' ')[1] } : v.text ? { type: 'code', ...v } : { type: 'part', ...v } })))
const says = (items) => check(items).map((p) => p.text)
const uno = { part: 'arduino-uno-r3', x: 0, y: 0 },
  esp = { part: 'esp32-devkit-v1', x: 0, y: 0 },
  bb = { part: 'breadboard-half', x: 900, y: 0 }
const has = (items, part, n = 1) => assert.equal([...items.values()].filter((i) => i.part === part).length, n, part)

// Every mistake: what is drawn, what is said about it, and what must be there afterwards.
const cases = {
  'lamp without resistor': [{ u: uno, l: { part: 'led-5mm', x: 900, y: 0 }, a: 'u.D9 l.A', b: 'u.GND l.K' }, /has no resistor/, (i) => has(i, 'resistor-axial')],
  'the same in a breadboard': [{ u: uno, bb, l: { part: 'led-5mm', on: 'bb', hole: 'e10' }, a: 'u.D9 bb.a10', b: 'u.GND bb.a11' }, /has no resistor/, (i) => assert([...i.values()].some((v) => v.part === 'resistor-axial' && v.on === 'bb'))],
  'three colors': [{ u: uno, l: { part: 'led-rgb-5mm', x: 900, y: 0 }, a: 'u.D9 l.R', b: 'u.D10 l.G', c: 'u.D11 l.B', d: 'u.GND l.K' }, /has no resistor/, (i) => has(i, 'resistor-axial', 3)],
  'lamp the wrong way round': [{ u: uno, l: { part: 'led-5mm', x: 900, y: 0 }, r: { part: 'resistor-axial', x: 900, y: 300 }, a: 'u.D9 r.1', c: 'r.2 l.K', b: 'u.GND l.A' }, /wrong way round/],
  'lamp the wrong way round in a breadboard': [{ u: uno, bb, l: { part: 'led-5mm', on: 'bb', hole: 'e10' }, r: { part: 'resistor-axial', on: 'bb', hole: 'c11' }, a: 'u.D9 bb.a15', b: 'u.GND bb.a10' }, /wrong way round/],
  'capacitor the wrong way round': [{ u: uno, c: { part: 'capacitor-electrolytic', x: 900, y: 0 }, a: 'u.5V c.-', b: 'u.GND c.+' }, /can burst/],
  'transistor without a base resistor': [{ u: uno, q: { part: 'transistor-npn-to92', x: 900, y: 0 }, a: 'u.D9 q.B', b: 'u.GND q.E' }, /base of/, (i) => has(i, 'resistor-axial')],
  '5 V into an ESP32': [{ u: esp, s: { part: 'hc-sr04', x: 700, y: 0 }, a: 'u.VIN s.VCC', b: 'u.GND s.GND', c: 'u.D4 s.TRIG', d: 'u.D18 s.ECHO' }, /2\.2 kΩ/, (i) => has(i, 'resistor-axial', 2)],
  'sensor without ground and supply': [{ u: esp, s: { part: 'dht22', x: 700, y: 0 }, c: 'u.D4 s.DATA' }, /no (ground|supply)/],
  'sensor on too few volts': [{ u: uno, s: { part: 'hc-sr04', x: 900, y: 0 }, a: 'u.3V3 s.VCC', b: 'u.GND s.GND', c: 'u.D4 s.TRIG', d: 'u.D5 s.ECHO' }, /gets 3\.3 V/],
  'supply on ground': [{ u: uno, s: { part: 'hc-sr04', x: 900, y: 0 }, a: 'u.GND.2 s.VCC', b: 'u.GND s.GND', c: 'u.D4 s.TRIG', d: 'u.D5 s.ECHO' }, /connected to ground/],
  'short circuit': [{ u: uno, s: { part: 'hc-sr04', x: 900, y: 0 }, a: 'u.5V s.VCC', b: 'u.GND s.GND', c: 'u.D4 s.TRIG', d: 'u.D5 s.ECHO', x: 'u.5V.2 u.GND.2' }, /short circuit/],
  'analog on a digital pin': [{ u: uno, s: { part: 'soil-capacitive', x: 900, y: 0 }, a: 'u.5V s.VCC', b: 'u.GND s.GND', c: 'u.D4 s.AOUT', p: { name: 'main.ino', for: 'u', text: '#define SOIL 4\nvoid setup(){}\nvoid loop(){ analogRead(SOIL); }' } }, /needs an analog input/, (i) => assert(/#define SOIL A\d/.test(i.get('p').text), i.get('p').text)],
  'light sensor alone': [{ u: uno, s: { part: 'photoresistor-5mm', x: 900, y: 0 }, a: 'u.5V s.1', b: 'u.A0 s.2' }, /second resistor/, (i) => has(i, 'resistor-axial')],
  'two screens with one address': [{ u: esp, s: { part: 'oled-ssd1306-096', x: 700, y: 0 }, t: { part: 'oled-ssd1306-096', x: 700, y: 500 }, a: 'u.3V3 s.VCC', b: 'u.GND s.GND', c: 'u.D21 s.SDA', d: 'u.D22 s.SCL', e: 'u.3V3 t.VCC', f: 'u.GND t.GND', g: 'u.D21 t.SDA', h: 'u.D22 t.SCL' }, /same I²C/],
  'fan on a pin': [{ u: uno, f: { part: 'fan-dc-40', x: 900, y: 0 }, a: 'u.D9 f.+', b: 'u.GND f.-' }, /gives about 20 mA/, (i) => (has(i, 'transistor-npn-to92'), has(i, 'diode-1n4007'), has(i, 'resistor-axial'))],
  'serial straight': [{ u: esp, v: { ...esp, x: 1200 }, a: 'u.TX2 v.TX2', b: 'u.RX2 v.RX2', c: 'u.GND v.GND' }, /TX of one board/],
}
for (const [name, [drawn, says1, then]] of Object.entries(cases)) {
  const items = make(drawn),
    before = check(items),
    p = before.find((v) => says1.test(v.text))
  assert(p, name + ': ' + says(items).join('\n'))
  assert(p.repair?.length, name + ' has no repair')
  edit(items, mend(items))
  assert.deepEqual(says(items), [], name)
  then?.(items)
  const forced = [...lay(bench(items)).ways].filter(([, w]) => w.forced)
  assert.equal(forced.length, 0, name + ' has a cable without a way: ' + forced.map(([id]) => JSON.stringify(items.get(id))) + '\n' + circuit.outline(items))
}
console.log(Object.keys(cases).length + ' mistakes repaired')

// Every part that belongs to a board, alone beside each kind of board.
const skipped = []
let done = 0
const wrong = []
for (const [board, first] of [['arduino-uno-r3', uno], ['esp32-devkit-v1', esp]])
  for (const p of parts) {
    if (p.chip || ['Boards', 'Breadboards', 'Basics', 'Power', 'Connectors', 'Chips'].includes(p.group)) continue
    const items = make({ u: first, s: { part: p.id, x: 1000, y: 0 } }),
      edits = mend(items, true)
    if (!edits.length) {
      skipped.push(p.id + ' on ' + board)
      continue
    }
    edit(items, edits)
    const bad = check(items).filter((v) => v.level === 'error')
    if (bad.length) { wrong.push(p.id + ' on ' + board + ': ' + bad.map((v) => v.text).join(' | ')); continue }
    if (says(items).some((t) => /no wires yet/.test(t))) wrong.push(p.id + ' has no wires')
    done++
  }
assert.deepEqual(wrong, [])
console.log(done + ' parts connected, not possible: ' + (skipped.join(', ') || 'none'))

// A whole table of parts at once.
{
  const items = make({ u: esp, a: { part: 'dht22' }, b: { part: 'oled-ssd1306-096' }, c: { part: 'button-6mm' }, d: { part: 'led-5mm' }, e: { part: 'hc-sr04' }, f: { part: 'servo-sg90' }, g: { part: 'bme280-i2c' }, h: { part: 'buzzer-passive' } }),
    begin = performance.now()
  edit(items, mend(items, true))
  console.log('nine parts in ' + Math.round(performance.now() - begin) + ' ms')
  assert.deepEqual(says(items), [])
  const b = bench(items)
  assert.equal(b.netOf.get('b.SDA'), b.netOf.get('g.SDA'), 'one bus')
  assert.equal([...lay(b).ways].filter(([, w]) => w.forced).length, 0)
}

// Sent by an agent without places: a fan, whose driver comes in between, is one of them. New ids each time, so more than once.
for (let i = 0; i < 25; i++) {
  const items = make({ esp: { part: 'esp32-devkit-v1' }, air: { part: 'dht22' }, eye: { part: 'hc-sr04' }, lamp: { part: 'led-5mm' }, screen: { part: 'oled-ssd1306-096' }, fan: { part: 'fan-dc-40' }, press: { part: 'button-6mm' } })
  edit(items, mend(items, true))
  assert.deepEqual(says(items), [])
  const b = bench(items)
  for (const [id, w] of lay(b).ways) assert(!w.forced, JSON.stringify([items.get(id), w.points, [...b.parts.values()].map((p) => [p.item.part, p.box.map(Math.round)])]))
}

// Wired and tidied by itself, no part lies on another and every cable has a way.
{
  const { mend } = await import('../../src/kinds/circuit/check.ts')
  const { arrange } = await import('../../src/kinds/circuit/arrange.ts')
  const { bench } = await import('../../src/kinds/circuit/net.ts')
  const { lay } = await import('../../src/kinds/circuit/render.ts')
  const { seat, run } = await import('../../src/work/model.ts')
  const put = (items, edits) => {
    for (const [id, v] of run(items, seat(items, edits)).now) v ? items.set(id, v) : items.delete(id)
  }
  for (const parts of [
    ['dht22', 'hc-sr04', 'led-5mm', 'oled-ssd1306-096', 'fan-dc-40', 'button-6mm'],
    ['ds18b20', 'dht22', 'dht22', 'buzzer-active', 'servo-sg90'],
    ['oled-ssd1306-096', 'dht22', 'led-5mm', 'led-5mm', 'led-5mm', 'button-6mm', 'button-6mm'],
  ])
    for (const board of ['esp32-devkit-v1', 'arduino-uno-r3']) {
      const items = new Map()
      put(items, [board, ...parts].map((part, i) => ({ id: 'p' + i, data: { type: 'part', part } })))
      put(items, arrange(items))
      put(items, mend(items, true))
      for (const step of ['wired', 'tidied']) {
        if (step === 'tidied') put(items, arrange(items, true))
        const b = bench(items),
          all = [...b.parts.values()]
        const over = all.flatMap((p, i) => all.slice(i + 1).filter((q) => p.box[0] < q.box[2] && q.box[0] < p.box[2] && p.box[1] < q.box[3] && q.box[1] < p.box[3]).map((q) => p.part.id + ' on ' + q.part.id))
        assert.deepEqual(over, [], `${board}, ${parts}, ${step}`)
        assert.deepEqual([...lay(b).ways].filter(([, w]) => w.forced).map(([id]) => [items.get(id).a, items.get(id).b]), [], `${board}, ${parts}, ${step}`)
      }
    }
}
