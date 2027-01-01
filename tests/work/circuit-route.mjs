import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import './ts.mjs'

const { route } = await import('../../src/kinds/circuit/route.ts')
const empty = { walls: [], soft: [], pins: [] }
const pitch = 12.7, eps = 1e-6
const point = ([x, y, out]) => ({ x, y, out })
const wire = (id, a, b, net = id, via) => ({ id, net, a: point(a), b: point(b), via })
const xy = ({ x, y }) => [x, y]
const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < eps
const span = (n, a, b) => Math.min(a, b) - eps <= n && n <= Math.max(a, b) + eps
const inside = (p, b) => span(p[0], b[0], b[2]) && span(p[1], b[1], b[3])
const heading = (a, b) => Math.abs(a[0] - b[0]) > eps ? (a[0] < b[0] ? 'right' : 'left') : a[1] < b[1] ? 'down' : 'up'
const byId = ways => [...ways].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
const segment = (p, q, id, net) => {
  const a = Math.abs(p[0] - q[0]) > eps ? 0 : 1
  return { a, line: p[1 - a], lo: Math.min(p[a], q[a]), hi: Math.max(p[a], q[a]), id, net }
}
const covers = (s, p) => Math.abs(s.line - p[1 - s.a]) < eps && span(p[s.a], s.lo, s.hi)

function verify(label, field, asks, ways, forced = []) {
  const pins = [...field.pins, ...asks.flatMap(a => [xy(a.a), xy(a.b)])], segments = []
  let walls = 0, overlaps = 0, covered = 0, crossings = 0
  assert.equal(ways.size, asks.length, label)
  for (const { id, a, b, via = [], net } of asks) {
    const { points, forced: straight } = ways.get(id)
    const from = xy(a), to = xy(b)
    assert.deepEqual(points[0], from, id)
    assert.deepEqual(points.at(-1), to, id)
    assert(points.every(p => p.every(Number.isFinite)), id)
    assert.equal(!!straight, forced.includes(id), id)
    if (straight) {
      assert.deepEqual(points, [from, ...via, to], id)
      continue
    }
    if (points.length > 1) {
      if (a.out) assert.equal(heading(from, points[1]), a.out, id)
      if (b.out) assert.equal(heading(to, points.at(-2)), b.out, id)
    }
    let nextVia = 0
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i]
      assert(Math.abs(p[0] - q[0]) < eps || Math.abs(p[1] - q[1]) < eps, id)
      if (same(p, q)) continue
      const s = segment(p, q, id, net)
      while (nextVia < via.length && covers(s, via[nextVia])) nextVia++
      for (const box of field.walls) {
        const k = 1 - s.a
        if (!span(s.line, box[k], box[k + 2]) || s.lo > box[s.a + 2] + eps || s.hi < box[s.a] - eps) continue
        const ownEnd = i === 1 && a.out && inside(from, box) && !inside(q, box)
        const ownStart = i === points.length - 1 && b.out && inside(to, box) && !inside(p, box)
        if (!ownEnd && !ownStart) walls++
      }
      for (const v of pins) if (!same(v, from) && !same(v, to) && covers(s, v)) covered++
      for (const t of segments) {
        if (t.id === id || t.net === net) continue
        if (t.a === s.a) overlaps += +(Math.abs(s.line - t.line) < eps && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) > eps)
        else crossings += +(span(s.line, t.lo, t.hi) && span(t.line, s.lo, s.hi))
      }
      segments.push(s)
    }
    assert.equal(nextVia, via.length, id)
    // Every directed terminal may escape through at most one box.
    for (const [e, p] of [[a, from], [b, to]]) if (e.out && points.length > 1)
      assert(field.walls.filter(box => inside(p, box)).length <= 1, id)
  }
  assert.deepEqual({ walls, overlaps, covered }, { walls: 0, overlaps: 0, covered: 0 }, label)
  return { walls, overlaps, covered, crossings }
}

const cases = []
function add(label, field, asks, forced = []) {
  const begin = performance.now(), ways = route(field, asks), ms = performance.now() - begin
  const stats = verify(label, field, asks, ways, forced)
  assert.deepEqual(byId(route(field, asks.slice().reverse())), byId(ways), label)
  cases.push({ label, field, asks, ways, stats, ms })
  return ways
}
assert.deepEqual(route(empty, []), new Map())
const coincident = add('Same pin', empty, [wire('same', [-3.6, 2], [-3.6, 2])])
assert.deepEqual(coincident.get('same').points, [[-3.6, 2]])
add('Far from origin', { ...empty, walls: [[-1e9 + 10, -17, -1e9 + 40, 17], [23, -44, 66, 21]] },
  [wire('far', [-1e9, 0], [1e9, 0])])
add('Overlapping walls', { ...empty, walls: [[0, 0, 40, 40], [30, 0, 65, 35]] },
  [wire('trapped', [20, 20, 'right'], [95, 25]), wire('buried', [20, 20], [95, 75])], ['trapped', 'buried'])
const offGrid = { walls: [[-51, -30, -10, 15], [18, -34, 48, 24]], soft: [[72, -54, 109, 65]], pins: [[60, 18.3], [57.9, -41.1], [66, -26]] }
add('Off-grid terminals and waypoints', offGrid, [
  wire('via', [-16.7, -5.2, 'right'], [122.9, 41.3], 'orange', [[9.2, 46.3], [88.6, 49.7]]),
  wire('above', [29.9, -26.2, 'up'], [125.6, -37.3], 'green'),
  wire('below', [-64.1, 53.4], [95.3, 9.8], 'blue'),
])
const separate = add('Parallel wires around a corner', { ...empty, walls: [[35, -10, 96, 63]] }, [
  wire('inner', [25.4, 50.8, 'down'], [101.6, 88.9, 'left']),
  wire('outer', [12.7, 50.8, 'down'], [101.6, 101.6, 'left']),
])
assert.deepEqual(separate.get('inner').points, [[25.4, 50.8], [25.4, 88.9], [101.6, 88.9]])
assert.deepEqual(separate.get('outer').points, [[12.7, 50.8], [12.7, 101.6], [101.6, 101.6]])
const sharing = [wire('trunk', [0, 0], [152.4, 0], 'blue'), wire('branch', [0, 0], [152.4, 0], 'blue')]
const shared = add('Same net side by side', empty, sharing, [])
const narrow = add('Same net can share', { ...empty, walls: [[10, -200, 140, -5], [10, 5, 140, 200]] }, sharing, [])
const trunk = { points: [[0, 0], [0, 12.7], [152.4, 12.7], [152.4, 0]] }
const keep = new Map([['trunk', trunk]])
const retained = route(empty, sharing, keep)
assert.equal(retained.get('trunk'), trunk)
assert.equal(keep.size, 1)
const branches = sharing.map(a => ({ ...a, net: a.id }))
const blockedLane = new Map([['trunk', trunk]])
const displaced = [wire('trunk', [0, 0], [152.4, 0]), wire('branch', [25.4, 0], [127, 0])]
const lockedField = { ...empty, pins: [[76.2, 0]], walls: [[40, -30, 110, -1]] }
const flowed = route(lockedField, displaced, blockedLane)
assert.equal(flowed.get('trunk'), blockedLane.get('trunk'))
cases.push({ label: 'Locked lane', field: lockedField, asks: displaced, ways: flowed, stats: verify('Locked lane', lockedField, displaced, flowed) })
assert.notDeepEqual(shared.get('trunk').points, shared.get('branch').points)
assert.deepEqual(narrow.get('trunk').points, narrow.get('branch').points)
assert.equal(route(empty, branches, new Map([['old', trunk]])).get('old'), trunk)

const crossAsks = [wire('kept', [0, -25.4], [0, 25.4]), wire('detour', [-76.2, 0], [76.2, 0])]
const avoid = route(empty, crossAsks, new Map([['kept', { points: [[0, -25.4], [0, 25.4]] }]]))
const avoidStats = verify('Avoidable crossing', empty, crossAsks, avoid)
assert.equal(avoidStats.crossings, 0)
cases.push({ label: 'Avoidable crossing', field: empty, asks: crossAsks, ways: avoid, stats: avoidStats })
const corridor = { ...empty, walls: [[-50, -24, 20, 50], [25, -24, 96, 50], [-50, 55, 96, 90]] }
add('Narrow corridor', corridor, [wire('slot', [20.5, -6.1, 'down'], [76.6, 53.1, 'left'])])

const rows = [812.8, 787.4, 762, 736.6, 711.2, 635, 609.6, 584.2, 558.8, 533.4]
const rails = [435.9, 461.3, 884.9, 910.3]
const holes = (x, rows, railX, rails) => [
  ...rows.flatMap(y => Array.from({ length: 30 }, (_, i) => [x + 25.4 * i, y])),
  ...rails.flatMap(y => Array.from({ length: 25 }, (_, i) => [railX + 25.4 * (i + Math.floor(i / 5)), y])),
]
const greenhouse = {
  walls: [[65.8, 423, 485.8, 593], [595.6, 326.7, 877.6, 854.7], [1131, 378.7, 1282, 714.7], [1400.7, 620, 1672.7, 892]],
  soft: [[1040.5, 401.6, 1880.5, 944.6]],
  pins: [
    ...holes(1092.2, rows, 1104.9, rails),
    ...[457.2, 508, 558.8].map(y => [125.3, y]), ...[482.6, 508, 533.4].map(y => [431.8, y]),
    ...[609.6, 863.6].flatMap(x => Array.from({ length: 15 }, (_, i) => [x, 393.7 + 25.4 * i])),
    ...[1168.4, 1193.8, 1219.2, 1244.6].map(x => [x, 711.2]),
    ...[1498.6, 1524, 1549.4, 1574.8].map(x => [x, 635]),
  ],
}
const garden = [
  wire('22', [863.6, 419.1, 'right'], [1549.4, 533.4], 'scl'),
  wire('21', [863.6, 495.3, 'right'], [1574.8, 533.4], 'sda'),
  wire('4', [863.6, 647.7, 'right'], [1193.8, 812.8], 'dht'),
  wire('3V3', [863.6, 749.3, 'right'], [1104.9, 910.3], 'v3'),
  wire('GND.2', [863.6, 723.9, 'right'], [1104.9, 884.9], 'gnd'),
  wire('a4', [1168.4, 812.8], [1155.7, 910.3], 'v3'),
  wire('a7', [1244.6, 812.8], [1206.5, 884.9], 'gnd'),
  wire('+25', [1816.1, 910.3], [1816.1, 461.3], 'v3'),
  wire('-25', [1816.1, 884.9], [1816.1, 435.9], 'gnd'),
  wire('j18', [1524, 533.4], [1511.3, 461.3], 'v3'),
  wire('j17', [1498.6, 533.4], [1460.5, 435.9], 'gnd'),
  wire('26', [609.6, 596.9, 'left'], [431.8, 482.6, 'right'], 'rel'),
  wire('GND', [609.6, 723.9, 'left'], [431.8, 508, 'right'], 'gnd'),
  wire('VIN', [609.6, 749.3, 'left'], [431.8, 533.4, 'right'], 'v5'),
]
const softField = { ...empty, soft: [[12.7, -12.7, 241.3, 12.7]] }
const bypass = add('Prefer the free table', softField, [wire('bypass', [0, 0], [254, 0])])
assert(bypass.get('bypass').points.some(([, y]) => Math.abs(y) > 12.7))
add('Greenhouse', greenhouse, garden)
assert(cases.at(-1).stats.crossings <= 1)
const gardenMs = cases.at(-1).ms

let seed = 0x7e854a4b
function random(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return Math.floor(seed / 2 ** 32 * n)
}
const field = { walls: [], soft: [], pins: [] }, groups = []
for (let board = 0; board < 4; board++) {
  const x = 1150 * (board % 2), y = 900 * (board >> 1), ends = [], taps = []
  field.soft.push([x, y, x + 840, y + 543])
  const sockets = holes(x + 51, rows.map(n => y + n - 401.6), x + 64, rails.map(n => y + n - 401.6))
  field.pins.push(...sockets)
  for (let j = 0; j < 15; j++) {
    const a = x + (j % 5) * 158 + random(14), b = y + 584 + (j / 5 | 0) * 87 + random(14)
    field.walls.push([a, b, a + 80, b + 42])
    const partPins = [[a + 8.4, b + 12.8, 'left'], [a + 8.4, b + 30.5, 'left'],
      [a + 73.2, b + 12.8, 'right'], [a + 73.2, b + 30.5, 'right']]
    field.pins.push(...partPins.map(p => p.slice(0, 2)))
    ends.push(...partPins)
  }
  const available = sockets.slice()
  while (taps.length < 155) taps.push(...available.splice(random(available.length), 1))
  groups.push({ ends, taps })
}
const stress = []
for (const { ends, taps } of groups) {
  for (let i = 0; i < 75; i++) {
    const a = i < 19 ? ends.splice(random(ends.length), 1)[0] : taps.pop()
    let nearest = 0, cost = Infinity
    for (let j = 0; j < taps.length; j++) {
      const b = taps[j], d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + random(i < 19 ? 480 : 360)
      if (d < cost) { cost = d; nearest = j }
    }
    const b = taps.splice(nearest, 1)[0]
    stress.push(wire(String(stress.length), a, b))
  }
}
for (const [a, b] of [[4, 79], [10, 160], [84, 234], [158, 233], [50, 125], [170, 245]]) {
  const to = stress[a].b
  stress[a].b = stress[b].b
  stress[b].b = to
}
const cpuMs = start => {
  const { user, system } = process.threadCpuUsage(start)
  return (user + system) / 1000
}
const begin = performance.now(), fullStart = process.threadCpuUsage()
const ways = route(field, stress)
const fullMs = performance.now() - begin, fullCpu = cpuMs(fullStart)
const incremental = []
for (let i = 0; i < 15; i++) {
  const keep = new Map(ways)
  const choice = stress[(i * 59 + 7) % stress.length]
  keep.delete(choice.id)
  const elapsed = [], cpu = []
  let updated
  for (let trial = 0; trial < 3; trial++) {
    const begin = performance.now(), cpuStart = process.threadCpuUsage()
    updated = route(field, stress, keep)
    elapsed.push(performance.now() - begin)
    cpu.push(cpuMs(cpuStart))
  }
  assert.deepEqual(byId(new Map([...updated].filter(([id]) => id !== choice.id))), byId(keep))
  assert(!updated.get(choice.id).forced, choice.id)
  if (i === 14) verify('Incremental', field, stress, updated)
  if (i >= 3) incremental.push({ elapsed: elapsed.sort((a, b) => a - b)[1], cpu: cpu.sort((a, b) => a - b)[1] })
}
const sorted = incremental.map(s => s.elapsed).sort((a, b) => a - b)
const cpu = incremental.map(s => s.cpu).sort((a, b) => a - b)
const mid = sorted.length / 2 | 0, p90 = Math.ceil(sorted.length * 0.9) - 1
const stats = verify('Seeded stress', field, stress, ways)
const reverseStart = performance.now(), reverseCpuStart = process.threadCpuUsage()
const reversed = route(field, stress.slice().reverse())
const reverseMs = performance.now() - reverseStart, reverseCpu = cpuMs(reverseCpuStart)
assert.deepEqual(byId(reversed), byId(ways))
cases.push({ label: 'Seeded stress', field, asks: stress, ways, stats })
for (const { label, stats } of cases) console.log(label, stats)
const timing = (elapsed, cpu) => `${elapsed.toFixed(2)} ms elapsed / ${cpu.toFixed(2)} ms CPU`
console.log(`Greenhouse ${gardenMs.toFixed(2)} ms elapsed`)
console.log(`300 wires ${timing(fullMs, fullCpu)}, reversed ${timing(reverseMs, reverseCpu)}`)
console.log(`Incremental median ${timing(sorted[mid], cpu[mid])}, p90 ${timing(sorted[p90], cpu[p90])}`)
assert(Math.max(fullCpu, reverseCpu) < 800, `300 routes used ${fullCpu.toFixed(2)} and ${reverseCpu.toFixed(2)} ms CPU`)
assert(cpu[p90] < 16, `Incremental p90 used ${cpu[p90].toFixed(2)} ms CPU`)

function svg(cases) {
  const colors = { gnd: '#262632', v3: '#dc4740', v5: '#db8016', sda: '#3476cc', scl: '#d9a900', dht: '#209267', rel: '#8755cd' }
  const palette = ['#1b8362', '#555cbe', '#ac522d', '#a43773', '#3476cc', '#91850f', '#2e8594']
  let y = 0, col = 0, height = 0
  const plots = cases.map(({ label, field, asks, ways }) => {
    const all = [...field.walls.flatMap(([x, y, u, v]) => [[x, y], [u, v]]), ...field.pins, ...[...ways.values()].flatMap(w => w.points)]
    const bounds = [0, 1].map(k => [Math.min(...all.map(p => p[k])) - 32, Math.max(...all.map(p => p[k])) + 32])
    const [[x1, x2], [y1, y2]] = bounds, big = asks.length > 8
    const scale = Math.min(0.92, (big ? 1130 : 350) / (x2 - x1)), vertical = label === 'Far from origin' ? 0.68 : scale
    if (big && col) { y += height; col = height = 0 }
    const rect = ([x, y, u, v], fill, stroke) => `<rect x="${x}" y="${y}" width="${u - x}" height="${v - y}" rx="8" fill="${fill}" stroke="${stroke}"/>`
    const circle = ([x, y], r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
    const rounded = points => {
      const pair = p => p.map(n => n.toFixed(3)).join(' ')
      let d = 'M' + pair(points[0])
      for (let i = 1; i + 1 < points.length; i++) {
        const p = points[i], at = q => {
          const len = Math.hypot(p[0] - q[0], p[1] - q[1])
          const k = len ? Math.min(8 / len, 0.5) : 0
          return pair(p.map((n, j) => n + (q[j] - n) * k))
        }
        d += `L${at(points[i - 1])}Q${pair(p)} ${at(points[i + 1])}`
      }
      return d + 'L' + pair(points.at(-1))
    }
    const wires = asks.map((a, i) => {
      const { points, forced } = ways.get(a.id), color = colors[a.net] ?? palette[i % palette.length]
      const d = rounded(points), scaleStroke = label === 'Far from origin' ? ' vector-effect="non-scaling-stroke"' : ''
      const dash = forced ? ' stroke-dasharray="9 5"' : ''
      return `<path d="${d}" fill="none" stroke="#fbfaf7" stroke-width="7.5"${scaleStroke}/>
        <path d="${d}" fill="none" stroke="${color}" stroke-width="4.2"${scaleStroke}${dash}/>
        ${circle(points[0], 3.8, color)}${circle(points.at(-1), 3.8, color)}`
    })
    const plot = `<g transform="translate(${20 + 390 * col},${y + 20})"><text font-size="17" font-family="sans-serif" fill="#31313b">${label}</text>
      <g transform="translate(0,12) scale(${scale},${vertical}) translate(${-x1},${-y1})">
      ${field.soft.map(b => rect(b, '#eeeddf', '#b8b7a9')).join('')}
      ${field.walls.map(b => rect(b, '#dce1eb', '#9da9bf')).join('')}
      ${field.pins.map(p => circle(p, 2.7, '#878887')).join('')}
      <g stroke-linejoin="round" stroke-linecap="round">${wires.join('')}</g></g></g>`
    height = Math.max(height, (y2 - y1) * vertical + 38)
    if (big || ++col === 3) { y += height; col = height = 0 }
    return plot
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1170" height="${Math.ceil(y + height)}"><rect width="100%" height="100%" fill="#fbfaf7"/>${plots.join('')}</svg>`
}

const output = process.argv.indexOf('--svg')
if (output >= 0) {
  assert(process.argv[output + 1], '--svg requires a file path')
  writeFileSync(process.argv[output + 1], svg(cases))
}

// A lamp anywhere in a breadboard, and an Uno beside it at any height and turn: both legs get a cable that goes around things.
{
  const { bench } = await import('../../src/kinds/circuit/net.ts')
  const { lay } = await import('../../src/kinds/circuit/render.ts')
  const { seat, run } = await import('../../src/work/model.ts')
  for (const row of ['a', 'c', 'e', 'f', 'h', 'j'])
    for (const col of [3, 10, 28])
      for (const y of [-300, -127, 0])
        for (const turn of [0, 90, 180]) {
          const items = new Map()
          const { now } = run(items, seat(items, [
            { id: 'bb', data: { type: 'part', part: 'breadboard-half', x: 0, y: 0 } },
            { id: 'uno', data: { type: 'part', part: 'arduino-uno-r3', x: 970, y, turn } },
            { id: 'led', data: { type: 'part', part: 'led-5mm', on: 'bb', hole: row + col } },
            { id: 'w1', data: { type: 'wire', a: 'uno.GND', b: 'led.K' } },
            { id: 'w2', data: { type: 'wire', a: 'uno.D13', b: 'led.A' } },
          ]))
          for (const [id, v] of now) if (v) items.set(id, v)
          const forced = [...lay(bench(items)).ways].filter(([, w]) => w.forced).map(([id]) => id)
          assert.deepEqual(forced, [], `${row}${col}, Uno at ${y} turned ${turn}`)
          // And so with the resistor the check puts in.
          if (turn) continue
          const { mend } = await import('../../src/kinds/circuit/check.ts')
          for (const [id, v] of run(items, mend(items)).now) v ? items.set(id, v) : items.delete(id)
          const b = bench(items),
            r = [...b.parts.values()].find((p) => p.part.id === 'resistor-axial')
          assert(r, 'a resistor')
          const bad = [...lay(b).ways].filter(([, w]) => w.forced).map(([id]) => [items.get(id).a, items.get(id).b])
          assert.deepEqual(bad, [], `${row}${col}, Uno at ${y}, with its resistor at ${r.item.hole ?? 'the table'}`)
        }
}

// A cable from any hole that a sensor lies over goes around, also with a second part behind it.
{
  const { bench } = await import('../../src/kinds/circuit/net.ts')
  const { lay } = await import('../../src/kinds/circuit/render.ts')
  const bad = []
  for (const from of ['bb.j2', 'bb.a5'])
    for (const row of 'jihgfedc')
      for (const col of [13, 16, 20, 22, 25, 30]) {
        const list = [
          { id: 'bb', type: 'part', part: 'breadboard-half', x: 0, y: 0 },
          { id: 'cap', type: 'part', part: 'capacitor-electrolytic', on: 'bb', hole: 'h26' },
          { id: 'eye', type: 'part', part: 'hc-sr04', on: 'bb', hole: 'b20' },
          { id: 'w', type: 'wire', a: from, b: 'bb.' + row + col },
        ]
        const { ways } = lay(bench(new Map(list.map((v, i) => [v.id, { ...v, at: 'a' + i }]))))
        if (ways.get('w').forced) bad.push(from + ' ' + row + col)
      }
  assert.deepEqual(bad, [])
}

// Part drags keep the old routes until a pin moves. Returning to the start restores the original bends.
{
  const { dragWires } = await import('../../src/kinds/circuit/render.ts')
  const a = [0, 0], z = [100, 100], via = [20, 50]
  const old = { points: [a, [0, 50], via, [100, 50], z] }
  const start = { ways: new Map([['w', old]]) }
  const pins = new Map([['a', a], ['b', z]])
  const bench = { parts: new Map([['p', { pins }]]), wires: [{ id: 'w', a: 'p.a', b: 'p.b', via: [via] }] }
  const preview = () => dragWires(bench, start).ways.get('w')
  assert.equal(preview(), old)
  pins.set('a', [10, 20])
  assert.deepEqual(preview().points, [[10, 20], via, z])
  pins.set('a', a)
  assert.equal(preview(), old)
}
