// A mirrored part: its legs change sides, its words do not, and it keeps its place on the table and in a breadboard.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import './ts.mjs'
const { bench } = await import('../../src/kinds/circuit/net.ts')
const { flipped, turned } = await import('../../src/kinds/circuit/edits.ts')
const { artFor, body, defsFor } = await import('../../src/kinds/circuit/render.ts')
const { run } = await import('../../src/work/model.ts')
const items = new Map()
const edit = (list) => { for (const [id, v] of run(items, list).now) v ? items.set(id, v) : items.delete(id) }
const place = (id) => bench(items).parts.get(id)
let n = 0
const part = (id, name, more) => edit([{ id, data: { type: 'part', part: name, at: 'a' + n++, ...more } }])
part('bb', 'breadboard-half', { x: 0, y: 0 })
part('led', 'led-5mm', { on: 'bb', hole: 'f11' })
const kinds = ['arduino-uno-r3', 'tm1637-4digit', 'hc-sr04', 'oled-ssd1306-096']
kinds.forEach((k, i) => part('p' + i, k, { x: 1000 * i, y: 900 }))

const seats = () => { const b = bench(items); return Object.fromEntries([...place('led').pins.keys()].map((k) => [k, b.seat.get('led.' + k)])) }
const before = seats(), [one, two] = Object.keys(before)
edit(flipped(items, ['led']))
assert.deepEqual(seats(), { [one]: before[two], [two]: before[one] }, 'the legs of the lamp change places')
edit(flipped(items, ['led']))
assert.deepEqual(seats(), before)
assert(!('flip' in items.get('led')), 'twice is as before')

for (const turn of [0, 1, 2, 3]) {
  const was = place('p0'), middle = was.x + was.w / 2
  edit(flipped(items, ['p0']))
  const now = place('p0')
  assert.deepEqual(now.box, was.box)
  for (const [pin, [x, y]] of was.pins) {
    const [a, b] = now.pins.get(pin)
    assert(Math.abs(a - (2 * middle - x)) < 0.01 && Math.abs(b - y) < 0.01, `${pin} at ${turn * 90}`)
  }
  edit(flipped(items, ['p0']))
  edit(turned(items, ['p0']))
}
await artFor(kinds)
edit(flipped(items, ['p0', 'p1', 'p2', 'p3']))
const all = kinds.map((_, i) => place('p' + i))
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="-20 880 4000 700" width="2400"><defs>${defsFor(kinds)}</defs><rect x="-20" y="880" width="4000" height="700" fill="#fff"/>${all.map((p) => `<g transform="translate(${p.x} ${p.y})">${body(p)}</g>`).join('')}</svg>`
await sharp(Buffer.from(svg)).png().toFile('tests/work/fixtures/circuit/mirrored.png')
console.log('circuit-flip PASS')
