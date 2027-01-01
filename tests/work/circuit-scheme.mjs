import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import sharp from 'sharp'
import './ts.mjs'

const { examples } = await import('../../src/kinds/circuit/guide.ts')
const { bench, isBoard, isJoint, split } = await import('../../src/kinds/circuit/net.ts')
const { parts, partOf } = await import('../../src/kinds/circuit/parts/index.ts')
const { places } = await import('../../src/kinds/circuit/art/index.ts')
const { piece } = await import('../../src/kinds/circuit/piece.ts')
const { cutPiece, placePiece } = await import('../../src/work/part.ts')
const { many, run } = await import('../../src/work/model.ts')
const { symbolOf } = await import('../../src/kinds/circuit/scheme/symbols.ts')
const { scheme } = await import('../../src/kinds/circuit/scheme/lay.ts')
const { drawScheme } = await import('../../src/kinds/circuit/scheme/draw.ts')

const out = join(homedir(), '.cache/hf-circuits/work/scheme')
await mkdir(out, { recursive: true })
const catalog = new Set()
for (const part of parts) {
  const sym = symbolOf(part)
  assert(sym.body.includes('currentColor'), part.id)
  assert(sym.w > 0 && sym.h > 0 && sym.w % 10 === 0 && sym.h % 10 === 0, part.id)
  for (const name of new Set([...Object.keys(part.pins), ...Object.keys(places[part.id]?.pins ?? {})])) {
    const p = sym.pins[name]
    assert(p && p.x % 10 === 0 && p.y % 10 === 0, part.id + '.' + name)
    assert(p.x >= 0 && p.y >= 0 && p.x <= sym.w && p.y <= sym.h)
    assert(p.side === 'left' ? p.x === 0 : p.side === 'right' ? p.x === sym.w : p.side === 'up' ? p.y === 0 : p.y === sym.h)
  }
  for (const group of part.joins ?? []) {
    const known = group.filter(pin => sym.pins[pin])
    for (const pin of known) assert.deepEqual(sym.pins[pin], sym.pins[known[0]], part.id + '.' + pin)
  }
  if (sym.kind === 'symbol') catalog.add(part.id)
}
const compact = symbolOf(partOf.get('arduino-uno-r3'), { used: new Set(['D4', 'GND.2', 'SDA', '5V']) })
assert(compact.pins.D4 && compact.pins.GND && compact.pins['GND.2'] && compact.pins.SDA && compact.pins.A4)
assert(!compact.pins.D8 && compact.body.includes('unused pins'))
console.log(`Found every catalog pin on the 10-unit grid across ${parts.length} parts, with ${catalog.size} dedicated symbols.`)

function items(list) {
  const order = many(list.length)
  return new Map(list.map((p, i) => [p.id, { ...(p.data ?? p), id: p.id, at: order[i] }]))
}
function make(names, wiring) {
  return items([...Object.entries(names).map(([id, p]) => ({ id, type: 'part', ...typeof p === 'string' ? { part: p } : p })),
    ...wiring.trim().split('\n').flatMap(line => {
      const [a, ...rest] = line.trim().split(/\s+/)
      return rest.map(b => ({ a, b }))
    }).map((wire, i) => ({ id: 'wire' + i, type: 'wire', ...wire }))])
}

const cases = new Map([['guide-greenhouse', items(examples[0])], ['guide-blink', items(examples[1])]])
const folder = new URL('../../src/library/templates/circuit/', import.meta.url)
for (const file of (await readdir(folder)).filter(f => f.endsWith('.ts')).sort()) {
  const { default: template } = await import(new URL(file, folder))
  cases.set('template-' + template.id, items(template.items))
}

const source = name => readFile(new URL(name, import.meta.url), 'utf8')
const fixture = async (file, start, end, result) => {
  const text = await source(file), a = text.indexOf(start), b = text.indexOf(end, a)
  assert(a >= 0 && b > a, 'Fixture boundaries changed in ' + file)
  return runInNewContext(text.slice(a, b).replace('export const cases', 'const cases') + '\n' + result, { assert })
}
const basics = await fixture('circuit-run.mjs', 'const part = (id, part,', 'const cache =', 'cases.basics.items')
cases.set('test-uno-basics', items(basics))
const repair = await fixture('circuit-mend.mjs', 'const uno = {', 'for (const [name,', 'cases')
for (const [name, [drawn]] of Object.entries(repair)) {
  const records = Object.entries(drawn).map(([id, p]) => ({ id, ...typeof p === 'string'
    ? { type: 'wire', a: p.split(' ')[0], b: p.split(' ')[1] }
    : { type: p.text ? 'code' : 'part', ...p } }))
  cases.set('test-' + name.replaceAll(/[^a-z0-9]+/gi, '-').toLowerCase(), items(records))
}

const original = cases.get('guide-greenhouse')
const cut = cutPiece('circuit', original, ['air', 'pull'], piece.cut)
const fitted = placePiece('circuit', new Map(), cut, { x: 100, y: 150 }, piece.fit)
const copied = run(new Map(), fitted.edits).now
const copiedItems = new Map([...copied].flatMap(([id, item]) => item ? [[id, item]] : []))
assert(copiedItems.size >= 3)
cases.set('piece-air-pullup', copiedItems)

const uno = { uno: 'arduino-uno-r3' }
const esp = { esp: 'esp32-devkit-v1' }
cases.set('test-sensor-buses', make({ ...uno, dht: 'dht11-module', p1: 'ds18b20-probe', p2: 'ds18b20-to92',
  pull: { part: 'resistor-axial', set: { ohms: 4700 } }, bme: 'bme280-i2c', bmp: 'bmp180-i2c',
  sht: 'sht31-i2c', aht: 'aht20-i2c', light: 'bh1750-i2c', motion: 'mpu6050-i2c' }, `
  uno.5V dht.VCC p1.VCC p2.VCC pull.1 bmp.VIN sht.VIN aht.VIN light.VCC motion.VCC
  uno.3V3 bme.VCC
  uno.GND dht.GND p1.GND p2.GND bme.GND bmp.GND sht.GND aht.GND light.GND motion.GND
  uno.D4 dht.DATA
  uno.D5 p1.DQ p2.DQ pull.2
  uno.A4 bme.SDA bmp.SDA sht.SDA aht.SDA light.SDA motion.SDA
  uno.A5 bme.SCL bmp.SCL sht.SCL aht.SCL light.SCL motion.SCL`))
cases.set('test-parallel-lcd', make({ ...uno, display: 'lcd-1602-parallel' }, `
  uno.GND uno.A0 uno.A1 uno.A2 display.VSS display.VO display.K display.RW
  uno.5V uno.A3 display.VDD display.A
  uno.D2 display.RS
  uno.D3 display.E
  uno.D4 display.D4
  uno.D5 display.D5
  uno.D6 display.D6
  uno.D7 display.D7`))
cases.set('test-isolated-fuse', make({
  usb: 'usb-5v-supply', fuse: { part: 'fuse-glass', set: { amps: 0.2 } }, short: 'resistor-axial',
  opto: 'optocoupler-pc817', cell: 'battery-aa-holder-2', led: 'resistor-axial', collector: 'resistor-axial',
}, `
  usb.VBUS fuse.1 led.1
  fuse.2 short.1
  usb.GND short.2 opto.K
  led.2 opto.A
  cell.+ collector.1
  collector.2 opto.C
  cell.- opto.E`))
cases.set('supply-12v', make({ power: 'power-adapter-12v', motor: 'motor-dc-130' }, `
  power.+ motor.+
  power.- motor.-`))
cases.set('capacitor-between-supplies', make({ ...uno, cap: 'capacitor-ceramic' }, `
  uno.5V cap.1
  uno.3V3 cap.2`))
cases.set('uno-ten', make({ ...uno, r1: 'resistor-axial', r2: 'resistor-axial', r3: 'resistor-axial', led1: 'led-5mm', led2: 'led-5mm',
  key: 'button-6mm', dht: 'dht22', pot: 'potentiometer-10k', buzz: 'buzzer-passive', cap: 'capacitor-ceramic' }, `
  uno.D4 r1.1
  r1.2 led1.A
  uno.D5 r2.1
  r2.2 led2.A
  uno.GND led1.K led2.K key.2.r dht.GND pot.GND buzz.- cap.2
  uno.D2 key.1.r
  uno.D3 buzz.+
  uno.D7 dht.DATA r3.2
  uno.A0 pot.SIG
  uno.5V dht.VCC r3.1 pot.VCC cap.1`))

const breadNames = { ...esp, bb: 'breadboard-full',
  screen: 'oled-ssd1306-096', dht: 'dht22', buzz: 'buzzer-passive', pot: 'potentiometer-10k',
  cap: { part: 'capacitor-ceramic', on: 'bb', hole: 'a40' },
  pull: { part: 'resistor-axial', on: 'bb', hole: 'a30', set: { ohms: 10000 } },
  ...Object.fromEntries(Array.from({ length: 3 }, (_, i) => [
    ['r' + i, { part: 'resistor-axial', on: 'bb', hole: 'a' + (3 + i * 8) }],
    ['led' + i, { part: 'led-5mm', on: 'bb', hole: 'b' + (7 + i * 8) }],
  ]).flat()),
}
cases.set('esp32-twelve', make(breadNames, `
  esp.3V3 bb.top+1
  esp.GND bb.top-1
  bb.top+2 dht.VCC pot.VCC screen.VCC bb.e30 bb.e40
  bb.top-2 dht.GND pot.GND screen.GND buzz.- bb.e8 bb.e16 bb.e24 bb.e41
  esp.D4 bb.e3
  esp.D5 bb.e11
  esp.D18 bb.e19
  bb.e34 esp.D26 dht.DATA
  esp.D21 screen.SDA
  esp.D22 screen.SCL
  esp.D32 pot.SIG
  esp.D25 buzz.+`))
cases.set('joined-boards', make({ ...uno, ...esp, joint: 'wire-joint', lcd: 'oled-ssd1306-096' }, `
  uno.D1 esp.RX2
  esp.TX2 uno.D0
  uno.GND joint.1
  joint.1 esp.GND lcd.GND
  uno.5V lcd.VCC
  uno.SDA lcd.SDA
  uno.SCL lcd.SCL`))
cases.set('shift-registers', make({ ...uno, a: '74hc595-dip16', b: '74hc595-dip16', c: '74hc595-dip16',
  ca: 'capacitor-ceramic', cb: 'capacitor-ceramic', cc: 'capacitor-ceramic', bar: 'led-bar-10' }, `
  uno.D11 a.SER
  uno.D13 a.SRCLK b.SRCLK c.SRCLK
  uno.D10 a.RCLK b.RCLK c.RCLK
  a.QH' b.SER
  b.QH' c.SER
  uno.5V a.VCC b.VCC c.VCC a.SRCLR b.SRCLR c.SRCLR bar.+
  a.VCC ca.1
  b.VCC cb.1
  c.VCC cc.1
  uno.GND a.GND b.GND c.GND a.OE b.OE c.OE bar.-
  a.GND ca.2
  b.GND cb.2
  c.GND cc.2
  c.QA bar.SIG`))
const motor = parts.find(p => p.id.startsWith('l298n')).id
cases.set('motor-driver', make({ ...uno, driver: motor, m1: 'motor-dc-130', m2: 'motor-tt-gearbox', battery: 'battery-aa-holder-4' }, `
  driver.OUT1 m1.+
  driver.OUT2 m1.-
  driver.OUT3 m2.+
  driver.OUT4 m2.-
  uno.D5 driver.ENA
  uno.D6 driver.ENB
  uno.D7 driver.IN1
  uno.D8 driver.IN2
  uno.D9 driver.IN3
  uno.D10 driver.IN4
  battery.+ driver.12V
  battery.- driver.GND uno.GND`))
cases.set('relay-driver', make({ ...uno, relay: 'relay-1ch-5v', transistor: 'transistor-npn-to92', base: { part: 'resistor-axial', set: { ohms: 1000 } },
  diode: 'diode-1n4007', cell: 'battery-9v', load: 'motor-dc-130' }, `
  uno.D4 base.1
  base.2 transistor.B
  uno.GND transistor.E
  transistor.C relay.IN
  uno.5V relay.VCC
  uno.GND relay.GND
  cell.+ relay.COM
  relay.NO load.+ diode.K
  cell.- load.- diode.A`))
cases.set('crossing', make({
  l: { part: 'resistor-axial', plan: { x: 0, y: 100 } },
  r: { part: 'resistor-axial', plan: { x: 240, y: 100 } },
  u: { part: 'resistor-axial', plan: { x: 140, y: -20, turn: 90 } },
  d: { part: 'resistor-axial', plan: { x: 140, y: 190, turn: 90 } },
}, `
  l.2 r.1
  u.2 d.1`))
cases.set('labels', make({
  a: { part: 'resistor-axial', plan: { x: 10.5, y: 23.25, turn: 270 } },
  b: { part: 'resistor-axial', plan: { x: 740, y: 140 } },
  c: { part: 'resistor-axial', plan: { x: 970, y: -30, turn: 180 } },
}, `a.1 b.1 c.2`))
cases.set('isolated-grounds', make({ ...uno, ...esp, led: 'led-5mm', buzz: 'buzzer-passive' }, `
  uno.GND led.K
  esp.GND buzz.-
  uno.D4 led.A
  esp.D4 buzz.+`))

const families = [
  'resistor-axial', 'capacitor-ceramic', 'capacitor-electrolytic', 'inductor', 'crystal-16mhz',
  'diode-1n4007', 'zener-diode', 'schottky-1n5819', 'led-rgb-5mm', 'photoresistor-5mm',
  'ntc-thermistor-10k', 'potentiometer-10k', 'trimmer-3296', 'button-6mm', 'slide-switch-spdt',
  'transistor-npn-to92', 'transistor-pnp-to92', 'mosfet-2n7000', 'mosfet-p-irf9540', 'relay-1ch-5v',
  'motor-dc-130', 'buzzer-passive', 'speaker-8ohm', 'battery-9v', 'fuse-glass',
  'lm741-dip8', 'lm358-dip8', '74hc00-dip14', '74hc86-dip14', '74hc04-dip14',
]
cases.set('symbol-families', make(Object.fromEntries(families.map((part, i) => ['p' + i, { part, plan: {
  x: 190 * (i % 5), y: 130 * Math.floor(i / 5),
} }])), ''))

const range = Array.from({ length: 19 }, (_, i) => i)
const stress = make({ ...uno, u2: 'arduino-mega-2560', ...Object.fromEntries(range.flatMap(i => [
  ['r' + i, 'resistor-axial'], ['led' + i, 'led-5mm'],
])) }, range.map(i => `
  ${i < 9 ? 'uno' : 'u2'}.D${i + 2} r${i}.1
  r${i}.2 led${i}.A
  led${i}.K uno.GND`).join('\n') + '\nuno.GND u2.GND')
cases.set('forty-parts', stress)

function attrs(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) =>
    [k, v.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&')]))
}
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
const box = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
const intersects = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
const contains = ([x, y], b) => b[0] <= x && x <= b[2] && b[1] <= y && y <= b[3]
const partition = groups => [...groups.values()].map(g => g.sort().join('|')).sort()
function readBack(name, items, drawing, svg) {
  assert.deepEqual(drawing.unrouted, [], name + ' unrouted')
  const b = bench(items), pins = new Map(), spans = [], dots = new Set(), labels = new Map()
  assert.deepEqual(b.missing, [], name + ' fixture has missing pins')
  let owner
  for (const [tag] of svg.matchAll(/<[^>]+>/g)) {
    const a = attrs(tag)
    if (a['data-id']) owner = a['data-id']
    if (a['data-pin']) pins.set(owner + '.' + a['data-pin'], [+a.cx, +a.cy])
    if (a['data-wire']) {
      const logical = a['data-points'].split(' ').map(p => p.split(',').map(Number))
      const drawn = [...a.d.matchAll(/([MLQ])([-\d.e+]+) ([-\d.e+]+)(?: ([-\d.e+]+) ([-\d.e+]+))?/g)].map(([, c, x, y, u, v]) =>
        c === 'Q' ? [+u, +v] : [+x, +y])
      assert(same(logical[0], drawn[0]) && same(logical.at(-1), drawn.at(-1)), name + ' SVG path endpoints')
      for (let i = 1; i < drawn.length; i++) {
        const a = drawn[i - 1], b = drawn[i]
        if (same(a, b)) continue
        assert((a[0] === b[0]) !== (a[1] === b[1]), name + ' orthogonal')
        const span = box(a, b)
        assert(logical.slice(1).some((q, i) => contains(a, box(logical[i], q)) && contains(b, box(logical[i], q))), name + ' SVG path geometry')
        spans.push({ a, b, span })
      }
    }
    if ('data-junction' in a) dots.add([+a.cx, +a.cy].join(','))
    if (a['data-at']) {
      const at = a['data-at'].split(' ').map(Number)
      const label = a['data-label'] ?? a['data-ground'] ?? a['data-supply']
      const list = labels.get(label) ?? []
      list.push(at)
      labels.set(label, list)
    }
  }
  const parent = new Map()
  const root = a => {
    if (!parent.has(a)) parent.set(a, a)
    if (parent.get(a) !== a) parent.set(a, root(parent.get(a)))
    return parent.get(a)
  }
  const merge = (a, b) => parent.set(root(a), root(b))
  const pinNode = end => 'p:' + end
  spans.forEach((s, i) => {
    for (const [end, pin] of pins) if (contains(pin, s.span)) merge(i, pinNode(end))
    for (let j = 0; j < i; j++) {
      const o = spans[j]
      const hit = [Math.max(s.span[0], o.span[0]), Math.max(s.span[1], o.span[1]),
        Math.min(s.span[2], o.span[2]), Math.min(s.span[3], o.span[3])]
      if (hit[0] > hit[2] || hit[1] > hit[3]) continue
      if (hit[0] < hit[2] || hit[1] < hit[3] || dots.has(hit.slice(0, 2).join(',')) ||
        [s.a, s.b].some(a => [o.a, o.b].some(p => same(a, p)))) merge(i, j)
    }
  })
  for (const [label, locations] of labels) for (const at of locations) {
    const attached = spans.flatMap((s, i) => contains(at, s.span) ? [i] : [])
    assert(attached.length, name + ' label attaches at ' + at)
    for (const i of attached) merge('l:' + label, i)
  }
  const expected = new Map(), read = new Map()
  for (const [end, at] of pins) {
    const net = b.netOf.get(end)
    assert(net, name + ' unknown pin ' + end)
    for (const [other, pin] of pins) if (same(at, pin)) merge(pinNode(end), pinNode(other))
    const group = expected.get(net.id) ?? []
    group.push(end)
    expected.set(net.id, group)
  }
  for (const end of pins.keys()) {
    const id = root(pinNode(end))
    const group = read.get(id) ?? []
    group.push(end)
    read.set(id, group)
  }
  for (const net of b.nets) {
    const visible = net.pins.filter(end => !isJoint(b.parts.get(split(end)[0])?.part))
    if (new Set(visible.map(end => split(end)[0])).size < 2) continue
    const wired = new Set([...b.wires.flatMap(w => [w.a, w.b]), ...b.seat.keys()])
    for (const end of visible.filter(end => wired.has(end))) assert(pins.has(end), name + ' wired pin missing ' + end)
  }
  assert.deepEqual(partition(read), partition(expected), name + ' connectivity')

  const symbols = drawing.symbols
  assert(symbols.every(p => !isBoard(b.parts.get(p.id)?.part) && !isJoint(b.parts.get(p.id)?.part)))
  for (const [i, p] of symbols.entries()) {
    for (const q of symbols.slice(0, i)) {
      assert(!intersects(p.box, q.box), name + ' symbols overlap ' + p.id + ' ' + q.id)
      assert(!intersects(p.text.box, q.box) && !intersects(q.text.box, p.box), name + ' text overlaps symbol ' + p.id + ' ' + q.id)
    }
    for (const s of spans) assert(!intersects(s.span, p.box), name + ' wire crosses symbol ' + p.id)
    const plan = items.get(p.id)?.plan
    if (plan) assert.deepEqual([p.x, p.y, p.turn], [plan.x, plan.y, plan.turn ?? 0], name + ' exact own placement')
  }
  const texts = [...symbols, ...drawing.labels, ...drawing.supplies].map(p => p.text.box)
  for (const [i, t] of texts.entries()) {
    assert(!texts.slice(0, i).some(b => intersects(t, b)), name + ' text overlap')
    assert(!spans.some(s => intersects(s.span, t)), name + ' wire crosses text')
  }
  const wires = drawing.wires.flatMap(w => w.points.slice(1).map((p, i) =>
    ({ id: w.id, span: box(w.points[i], p), net: w.net })))
  const crossings = new Map()
  for (const [i, s] of wires.entries()) for (const t of wires.slice(0, i)) if (s.net !== t.net) {
    const hit = [Math.max(s.span[0], t.span[0]), Math.max(s.span[1], t.span[1]), Math.min(s.span[2], t.span[2]), Math.min(s.span[3], t.span[3])]
    assert(hit[0] > hit[2] || hit[1] > hit[3] || hit[0] === hit[2] && hit[1] === hit[3], name + ' other net shares a segment')
    if (hit[0] === hit[2] && hit[1] === hit[3]) {
      assert(drawing.hops.some(h => same(h.at, hit)), name + ' crossing without hop')
      for (const w of [s, t]) {
        const seen = crossings.get(w.id) ?? new Set()
        seen.add(hit.slice(0, 2).join(','))
        crossings.set(w.id, seen)
      }
    }
  }
  assert([...crossings.values()].every(set => set.size <= 2), name + ' wire has more than two crossings')
}

const themes = { light: { ink: '#22252b', paper: '#fff' }, dark: { ink: '#ebedf1', paper: '#161b25' } }
const rasterize = new Set(['guide-greenhouse', 'uno-ten', 'esp32-twelve', 'motor-driver', 'shift-registers', 'relay-driver', 'crossing', 'labels', 'symbol-families'])
const previews = []
for (const [name, input] of cases) {
  const drawing = scheme(input), day = drawScheme(drawing, themes.light)
  await writeFile(join(out, name + '-light.svg'), day.svg)
  const night = drawScheme(drawing, themes.dark)
  await writeFile(join(out, name + '-dark.svg'), night.svg)
  if (rasterize.has(name)) {
    for (const [mode, picture] of [['light', day], ['dark', night]]) await sharp(Buffer.from(picture.svg)).png().toFile(join(out, name + '-' + mode + '.png'))
  }
  readBack(name, input, drawing, day.svg)
  assert.equal(drawScheme(scheme(input), themes.light).svg, day.svg, name + ' deterministic')
  if (name === 'crossing') assert(drawing.hops.length > 0 && day.svg.includes('Q'))
  if (name === 'labels') assert(drawing.labels.length >= 2)
  if (name === 'supply-12v') assert(drawing.supplies.some(p => p.text.text === '+12V'))
  previews.push(`<section><h2>${name.replaceAll('-', ' ')}</h2><div>${['light', 'dark'].map(mode => `<a href="${name}-${mode}.svg"><img loading="lazy" src="${name}-${mode}.svg" alt="${name} in ${mode} mode"></a>`).join('')}</div></section>`)
}
await writeFile(join(out, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Circuit schematics</title><style>
body{background:#e9edf2;color:#22252b;font:14px Inter,system-ui,sans-serif;margin:2rem}section{margin-bottom:2rem}h1,h2{font-weight:600}
section div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,450px),1fr));gap:1rem;align-items:start}img{display:block;max-width:100%;height:auto}
</style><h1>Circuit schematics</h1>${previews.join('')}</html>`)
console.log(`${cases.size} drawings reconstruct bench connectivity from SVG, with clear paths, symbols, labels, dots and hops.`)

const input = cases.get('uno-ten'), first = scheme(input)
const moved = new Map(input)
moved.set('r1', { ...moved.get('r1'), plan: { x: 860.5, y: 23.5, turn: 90 } })
const next = scheme(moved, first), retained = first.wires.filter(w => !w.id.includes('r1.'))
for (const p of first.symbols.filter(p => p.id !== 'r1')) {
  const now = next.symbols.find(q => q.id === p.id)
  assert.deepEqual([p.x, p.y, p.turn, p.ref], [now.x, now.y, now.turn, now.ref])
}
for (const w of retained.filter(w => !w.id.startsWith('mark:'))) assert.deepEqual(next.wires.find(q => q.id === w.id), w)
readBack('move', moved, next, drawScheme(next).svg)
assert.match(drawScheme(next, { only: ['r1'] }).svg, /data-id="r1"/)
assert(!drawScheme(next, { only: ['r1'] }).svg.includes('data-id="uno"'))
console.log('Explicit positions, rotations, reference designators and unaffected wires survive an incremental move.')

const timings = Array.from({ length: 7 }, () => {
  const start = performance.now(), cpu = process.threadCpuUsage()
  scheme(stress)
  const used = process.threadCpuUsage(cpu)
  return { wall: performance.now() - start, cpu: (used.user + used.system) / 1000 }
})
const elapsed = timings.map(t => t.wall).sort((a, b) => a - b)
const median = elapsed[Math.floor(elapsed.length / 2)], mostCpu = Math.max(...timings.map(t => t.cpu))
assert(median < 150 && mostCpu < 150, '40-part timings ' + JSON.stringify(timings))
console.log(`40 parts in ${median.toFixed(1)} ms median elapsed, ${mostCpu.toFixed(1)} ms peak CPU. SVGs, PNGs and index at ${out}.`)
