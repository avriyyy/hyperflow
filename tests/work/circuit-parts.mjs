// A circuit in other files: as a picture that follows, as a table of their own, and pieces of it in the library.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import './ts.mjs'
const data = mkdtempSync(join(tmpdir(), 'hf-circuit-'))
process.env.UNIFLOW_DATA = data
process.env.HYPERFLOW_LOCAL = '1'
process.env.UNIFLOW_ORIGIN = 'http://127.0.0.1:4999'
const { db, ready, read, storedFile } = await import('../../src/server/store.ts')
await ready
const work = await import('../../src/server/work.ts')
const living = await import('../../src/server/living.ts')
const { checkFile } = await import('../../src/server/ready.ts')
const { createFile } = await import('../../src/server/workspace.ts')
const { examples } = await import('../../src/kinds/circuit/guide.ts')
const { cutPiece, placePiece } = await import('../../src/work/part.ts')
const { models } = await import('../../src/work/models.ts')
const { seat } = await import('../../src/work/model.ts')
const { bench } = await import('../../src/kinds/circuit/net.ts')
db.prepare("INSERT INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES('ann','ann','ann@example.com',1,'2026-01-01','2026-01-01')").run()
const make = (name, kind) => createFile('ann', { name, kind }, 'File created').id
const at = (id) => read('ann', id),
  items = (id) => work.itemsOf(at(id)),
  change = (id, edits) => work.edit('ann', at(id), edits, { by: 'Ann' })
const board = make('Greenhouse', 'circuit'),
  paper = make('Report', 'doc'),
  deck = make('Deck', 'slides'),
  sums = make('Costs', 'sheet'),
  flow = make('Plan', 'diagram'),
  film = make('Film', 'motion')
change(board, seat(items(board), examples[0]))
const show = process.env.SHOW
if (show) mkdirSync(show, { recursive: true })
async function put(target, more) {
  const made = await living.insertion('ann', at(target), living.insertInput.parse({ from: board, ...more }))
  change(target, made.edits)
  return items(target).get(made.id)
}
const parts = living.partsIn(at(board)).map((p) => p.id)
assert.deepEqual(parts.slice(0, 4), ['wiring', 'wires', 'list', 'esp!pins'])
// As pictures, everywhere, and nothing to complain about.
for (const target of [paper, deck, flow, film]) {
  const item = await put(target, { item: 'wiring' })
  const png = storedFile('ann', item.picture, target),
    { width, height } = await sharp(png).metadata()
  assert(Math.abs(width / height - item.source.ratio) < 0.03, target)
  if (target === paper) assert.match(item.alt, /^Greenhouse, Wiring: .*Air sensor/)
  if (show) writeFileSync(join(show, at(target).kind + '.png'), png)
}
// As tables of their own.
const table = await put(paper, { item: 'wires', as: 'table' })
assert.equal(table.type, 'table')
assert.equal(table.source, undefined)
assert.deepEqual(table.rows[0].map((c) => c.runs[0].text), ['No.', 'From', 'Pin', 'To', 'Pin', 'Signal', 'Color'])
assert.equal(table.rows.length, 9)
const wide = table.widths.reduce((a, b) => a + b, 0)
assert(wide > 140 && wide < 170, 'as wide as the text: ' + wide)
const cells = await put(deck, { item: 'list', as: 'table' })
assert.equal(cells.cells.length, 5)
assert(cells.size >= 12 && cells.w > 300)
const page = await put(sums, { item: 'list', as: 'table' })
assert.equal(page.name, 'Parts')
const again = await put(sums, { item: 'list', as: 'table' })
assert.equal(again.name, 'Parts 2')
const block = [...items(sums).values()].find((i) => i.type === 'block' && i.in === page.id)
assert(JSON.stringify(block).includes('"ESP32 DevKit V1"') || JSON.stringify(block).includes('ESP32'), JSON.stringify(block).slice(0, 300))
await assert.rejects(put(paper, { item: 'wiring', as: 'table' }), /not a table. These are: wires, list, esp!pins/)
await assert.rejects(put(sums, { item: 'wires' }), /cannot go into a sheet/)
for (const id of [paper, deck, sums]) assert.deepEqual(checkFile('ann', at(id)).problems.filter((p) => p.level === 'error'), [], id)
// It follows.
const shown = [...items(paper).values()].find((i) => i.source)
change(board, [{ id: 'air', set: { name: 'Leaf sensor' } }])
await living.renew('ann', at(paper), shown.id, { by: 'Ann' })
const now = items(paper).get(shown.id)
assert(now.source.rev > shown.source.rev && now.alt.includes('Leaf sensor'))

// A piece: some parts, the wires between them, and the program of a board.
const from = items(board)
const cut = cutPiece('circuit', from, ['air', 'pull'], models.circuit.piece.cut)
assert.deepEqual(cut.items.filter((i) => i.type === 'wire').map((i) => i.id).sort(), ['w4', 'w5'])
const into = new Map(models.circuit.blank?.().map((i) => [i.id, i]) ?? [])
for (let n = 1; n < 3; n++) {
  const { edits } = placePiece('circuit', into, cut, { x: 0, y: 0 }, models.circuit.piece.fit)
  for (const e of edits) into.set(e.id, { id: e.id, ...e.data })
  const b = bench(into)
  assert.equal(b.parts.size, 2 * n)
  assert.equal(b.missing.length, 0, 'wires found their parts')
  const boxes = [...b.parts.values()].map((p) => p.box)
  boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => assert(p[2] <= q[0] || q[2] <= p[0] || p[3] <= q[1] || q[3] <= p[1], 'parts lie on each other')))
}
rmSync(data, { recursive: true, force: true })
console.log('circuit parts ok')
// What stands still while a circuit runs says so on the shelf. Plugs and boards of holes have nothing to do anyway.
{
  const { models } = await import('../../src/kinds/circuit/sim/parts/index.ts'),
    { partOf } = await import('../../src/kinds/circuit/parts/index.ts'),
    { readFileSync, writeFileSync } = await import('node:fs'),
    file = new URL('../../src/kinds/circuit/parts/still.ts', import.meta.url),
    still = [...partOf.values()].filter((p) => !models[p.id] && !p.chip?.runs && !['Breadboards', 'Connectors'].includes(p.group) && !/shield|expansion|dc-jack/.test(p.id)).map((p) => p.id),
    text = `// Made by tests/work/circuit-parts.mjs --write. No model of these is in sim/parts yet.\nexport const still = new Set('${still.join(' ')}'.split(' '))\n`
  if (process.argv.includes('--write')) writeFileSync(file, text)
  assert.equal(readFileSync(file, 'utf8'), text, 'run it with --write')
  console.log(partOf.size - still.length + ' of ' + partOf.size + ' parts work in the simulation or have nothing to do in it')
}
