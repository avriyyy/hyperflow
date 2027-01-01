// The ground of circuits: nets, checks, places, names, and a picture of both examples.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import sharp from 'sharp'
import './ts.mjs'
const { circuit, starter } = await import('../../src/kinds/circuit/model.ts')
const { examples, topics } = await import('../../src/kinds/circuit/guide.ts')
const { bench } = await import('../../src/kinds/circuit/net.ts')
const { parts } = await import('../../src/kinds/circuit/parts/index.ts')
const { places } = await import('../../src/kinds/circuit/art/index.ts')
const { bandsOf } = await import('../../src/kinds/circuit/render.ts')
const { seat, run } = await import('../../src/work/model.ts')
const tools = { measure: (s, l) => s.length * l.size * 0.52, font: (l) => l, picture: () => undefined }
const out = 'tests/work/fixtures/circuit'
mkdirSync(out, { recursive: true })
function apply(items, edits) {
  const { now } = run(items, edits)
  for (const [id, v] of now) v ? items.set(id, v) : items.delete(id)
  return new Set(now.keys())
}
function edit(items, edits) {
  const was = new Map(items),
    changed = apply(items, seat(items, edits))
  apply(items, circuit.settle(items, changed, was))
  for (const { id, type, at, in: _, ...rest } of items.values()) {
    const r = circuit.schema[type].safeParse(rest)
    assert(r.success, id + ' ' + JSON.stringify(r.error?.issues))
  }
}
const make = (...edits) => {
  const items = new Map()
  for (const e of edits) edit(items, e)
  return items
}
const says = (items) => circuit.check(items).map((p) => p.text ?? p.message ?? JSON.stringify(p))

for (const p of parts) {
  const at = places[p.id]
  assert(at, p.id + ' has no picture')
  if (p.group !== 'Breadboards') assert.deepEqual(Object.keys(p.pins).sort(), Object.keys(at.pins).sort(), p.id)
}
assert(circuit.guide.split(/\s+/).length < 1100, String(circuit.guide.split(/\s+/).length))
const [greenhouse, blink] = examples.map((e) => make(e))
for (const [name, items] of [['greenhouse', greenhouse], ['blink', blink]]) {
  console.log('--- ' + name + '\n' + circuit.outline(items) + '\n', circuit.check(items))
  await circuit.prepareDrawing(items)
  const d = circuit.draw(items, undefined, tools)
  assert(!/NaN|undefined|<script/.test(d.svg))
  new DOMParser({ onError: (_, m) => { throw Error(m) } }).parseFromString(d.svg, 'image/svg+xml')
  writeFileSync(`${out}/${name}.svg`, d.svg)
  await sharp(Buffer.from(d.svg), { density: 40 }).resize(1500).png().toFile(`${out}/${name}.png`)
}
// The same parts for other files, on white and on a dark slide.
for (const [name, items] of [['greenhouse', greenhouse], ['blink', blink]])
  for (const { id } of circuit.parts(items))
    for (const on of [undefined, ['#17151f']]) {
      const d = circuit.draw(items, id, { ...tools, on }),
        file = `${out}/${name}-${id.replace(/\W/g, '-')}${on ? '-dark' : ''}`
      assert(!/NaN|undefined|<script/.test(d.svg), id)
      new DOMParser({ onError: (_, m) => { throw Error(m) } }).parseFromString(d.svg, 'image/svg+xml')
      await sharp(Buffer.from(d.svg), { density: 110 }).flatten({ background: on?.[0] ?? '#fff' }).resize({ width: 1100, withoutEnlargement: true }).png().toFile(file + '.png')
    }
console.log(starter(blink, 'uno').data.text, starter(greenhouse, 'esp').data.text)

// Two boards that talk by serial, each with its own program.
{
  const pair = (from, to, ...more) =>
    make([
      { id: 'e1', data: { type: 'part', part: 'esp32-devkit-v1', x: 0, y: 0 } },
      { id: 'e2', data: { type: 'part', part: 'esp32-devkit-v1', x: 1200, y: 0 } },
      { id: 'w1', data: { type: 'wire', a: 'e1.' + from, b: 'e2.' + to } },
      ...more,
      { id: 'p1', data: { type: 'code', name: 'send.ino', for: 'e1', text: 'void setup(){pinMode(17,OUTPUT);}void loop(){}' } },
      { id: 'p2', data: { type: 'code', name: 'read.ino', for: 'e2', text: 'void setup(){pinMode(16,INPUT);}void loop(){}' } },
    ])
  const alone = pair('TX2', 'RX2')
  const [no, ...others] = circuit.check(alone)
  assert(/no ground together/.test(no.text) && !others.length, says(alone).join('\n'))
  edit(alone, no.repair)
  assert.deepEqual(says(alone), [])
  assert(says(pair('TX2', 'TX2')).some((t) => /TX of one board goes to RX/.test(t)))
}

// From above the legs are in the same holes and the cables in the same places. Only what stands is smaller.
{
  const { bench } = await import('../../src/kinds/circuit/net.ts')
  const { topOf } = await import('../../src/kinds/circuit/top.ts')
  const { parts } = await import('../../src/kinds/circuit/parts/index.ts')
  const { turned } = await import('../../src/kinds/circuit/edits.ts')
  const { seat, run } = await import('../../src/work/model.ts')
  const make = (list) => {
    const items = new Map()
    for (const [id, v] of run(items, seat(items, [{ id: 'bb', data: { type: 'part', part: 'breadboard-full', x: 0, y: 0 } }, ...list])).now) if (v) items.set(id, v)
    return items
  }
  let tops = 0
  for (const p of parts) {
    if (!topOf(p.id)) continue
    tops++
    for (const turn of [0, 90, 180, 270]) {
      const items = make([{ id: 'x', data: { type: 'part', part: p.id, on: 'bb', hole: 'e30', turn } }]),
        [front, above] = [bench(items), bench(items, true)].map((b) => b.parts.get('x'))
      assert(above.top, p.id)
      for (const [pin, at] of front.pins) for (const k of [0, 1]) assert(Math.abs(at[k] - above.pins.get(pin)[k]) < 0.6, `${p.id} ${pin} turned ${turn}`)
      for (const [x, y] of above.pins.values()) assert(x >= above.box[0] - 0.5 && x <= above.box[2] + 0.5 && y >= above.box[1] - 0.5 && y <= above.box[3] + 0.5, p.id + ' stands beside its legs')
    }
  }
  assert(tops > 50, tops + ' parts from above')
  // Turned, a part stays in the breadboard, and four turns bring it back to where it looked at first.
  let items = make([{ id: 'x', data: { type: 'part', part: 'led-5mm', on: 'bb', hole: 'j20' } }])
  for (let i = 0; i < 8; i++) {
    const edits = turned(items, ['x'], i > 3)
    for (const [id, v] of run(items, edits).now) if (v) items.set(id, v)
    assert.equal(items.get('x').on, 'bb', 'turn ' + (i + 1))
  }
  assert.equal(items.get('x').turn, undefined)
}

// The legs of a part at the back do not show through the part in front of it, also when it was added later.
{
  const { bench } = await import('../../src/kinds/circuit/net.ts')
  const { order } = await import('../../src/kinds/circuit/render.ts')
  const items = new Map([
    ['bb', { part: 'breadboard-half', x: 0, y: 0 }],
    ['near', { part: 'hc-sr04', on: 'bb', hole: 'b20' }],
    ['far', { part: 'capacitor-electrolytic', on: 'bb', hole: 'h26' }],
    ['mid', { part: 'dht22', on: 'bb', hole: 'd14' }],
  ].map(([id, v], i) => [id, { id, type: 'part', at: 'a' + i, ...v }]))
  assert.deepEqual([...bench(items).parts.values()].sort(order).map((p) => p.id), ['bb', 'far', 'mid', 'near'])
}

// Cables: ground dark, supply red, and a cable that comes with the part goes on in its color. A motor behind a transistor does not.
{
  const { bench } = await import('../../src/kinds/circuit/net.ts')
  const { colors, netOf } = await import('../../src/kinds/circuit/render.ts')
  const wires = [['uno.D9', 'servo.PWM'], ['uno.GND', 'servo.GND'], ['uno.5V', 'servo.V+'], ['uno.D7', 'step.BLUE'], ['uno.D3', 'pump.-'], ['uno.D4', 'led.A'], ['uno.D5', 'led2.A']]
  const items = new Map([
    ...[['uno', 'arduino-uno-r3'], ['servo', 'servo-sg90'], ['step', 'stepper-28byj48'], ['pump', 'pump-mini-5v'], ['led', 'led-5mm'], ['led2', 'led-5mm']].map(([id, part], i) => [id, { id, type: 'part', part, at: 'a' + i, x: i * 900, y: 0 }]),
    ...wires.map(([a, b], i) => ['w' + i, { id: 'w' + i, type: 'wire', a, b, at: 'b' + i }]),
  ])
  const b = bench(items),
    paint = colors(b),
    [signal, ground, supply, blue, pump, one, two] = b.wires.map((w) => paint.get(netOf(b, w).id))
  assert.equal(signal, '#ed8831')
  assert.equal(ground, '#2b2b33')
  assert.equal(supply, '#d22f27')
  assert.equal(blue, '#2e6bbc')
  assert.equal(new Set([signal, ground, supply, blue, pump, one, two]).size, 7)
  assert(parseInt(pump.slice(1, 3), 16) + parseInt(pump.slice(3, 5), 16) + parseInt(pump.slice(5), 16) > 200, 'looks like ground: ' + pump)
}

// Cables that meet: a joint makes one of them two, all are one net, and it goes when only two are left.
{
  const { bench } = await import('../../src/kinds/circuit/net.ts')
  const { lay } = await import('../../src/kinds/circuit/render.ts')
  const { jointOn } = await import('../../src/kinds/circuit/edits.ts')
  const { arrange } = await import('../../src/kinds/circuit/arrange.ts')
  const { circuit } = await import('../../src/kinds/circuit/model.ts')
  const { run } = await import('../../src/work/model.ts')
  let items = new Map()
  const put = (edits) => {
    const was = new Map(items),
      changed = new Set(edits.map((e) => e.id))
    for (const list of [edits, null]) for (const [id, v] of run(items, list ?? circuit.settle(items, changed, was)).now) v ? items.set(id, v) : items.delete(id)
  }
  put([['uno', 'arduino-uno-r3', 0], ['one', 'led-5mm', 900], ['two', 'led-5mm', 1200]].map(([id, part, x], i) => ({ id, data: { type: 'part', part, x, y: 0, at: 'a' + i } })))
  put([{ id: 'w', data: { type: 'wire', a: 'uno.D9', b: 'one.A', at: 'b0' } }])
  const way = lay(bench(items)).ways.get('w').points,
    middle = way[1]
  const { end, edits } = jointOn(items, 'w', middle)
  put([...edits, { id: 'v', data: { type: 'wire', a: end, b: 'two.A', at: 'c0' } }])
  let b = bench(items)
  assert.equal(b.wires.length, 3)
  assert.equal(new Set(['uno.D9', 'one.A', 'two.A', end].map((e) => b.netOf.get(e).id)).size, 1)
  assert.equal(b.netOf.get('two.A').name, 'D9')
  assert.deepEqual([...lay(b).ways.values()].filter((v) => v.forced), [])
  assert(!JSON.stringify(circuit.table(items, 'uno!pins')).includes('Joint'))
  put(arrange(items, true))
  b = bench(items)
  const [x, y] = b.parts.get(end.split('.')[0]).pins.get('1')
  for (const id of ['uno', 'one', 'two']) assert(!(x > b.parts.get(id).box[0] && x < b.parts.get(id).box[2] && y > b.parts.get(id).box[1] && y < b.parts.get(id).box[3]), 'a joint on ' + id)
  assert.deepEqual([...lay(b).ways.values()].filter((v) => v.forced), [])
  put([{ id: 'v', drop: true }])
  b = bench(items)
  assert.equal(b.wires.length, 1)
  assert.deepEqual([b.wires[0].a, b.wires[0].b].sort(), ['one.A', 'uno.D9'])
  assert.equal(b.parts.size, 3)
}
{
  const put = (text) => new Map([['e', { id: 'e', type: 'part', part: 'esp32-devkit-v1', at: 'a0' }], ['c', { id: 'c', type: 'code', name: 'main.ino', for: 'e', text, at: 'a1' }]])
  const warned = (text) => circuit.check(put(text)).some((p) => /starts Serial2 without its pins/.test(p.text))
  assert(warned('void setup(){Serial2.begin(9600);}void loop(){}'))
  assert(!warned('void setup(){Serial2.begin(9600, SERIAL_8N1, 16, 17);}void loop(){}'))
}
