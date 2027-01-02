import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import './ts.mjs'
const { asEdits, outcome } = await import('../../src/work/change.ts')
const { doc } = await import('../../src/kinds/doc/model.ts')
const { academicEdits } = await import('../../src/kinds/doc/academic.ts')
const { fromReference, inspectFormat } = await import('../../src/kinds/doc/reference.ts')
const { fillFields } = await import('../../src/kinds/doc/fields.ts')
const { readWord } = await import('../../src/kinds/doc/read.ts')
const { split } = await import('../../src/kinds/doc/data.ts')
const { Layout, estimate } = await import('../../src/kinds/doc/layout.ts')
const { writeWord } = await import('../../src/kinds/doc/write.ts')
const { diagram } = await import('../../src/kinds/diagram/model.ts')
const { editLabel } = await import('../../src/kinds/diagram/commands.ts')
const { tidy } = await import('../../src/kinds/diagram/tidy.ts')
const { scene } = await import('../../src/kinds/diagram/geometry.ts')
const { onPaper } = await import('../../src/kinds/diagram/ground.ts')
const { contrast } = await import('../../src/work/legible.ts')
const { replyTable } = await import('../../src/work/reply-table.ts')

const label = [{ text: 'Tangki kosong?', bold: true }, { text: '\nJarak 20 cm', size: 11 }]
assert.deepEqual(editLabel(label, 'Tangki kosong?\nJarak 28 cm'), [label[0], { text: '\nJarak 28 cm', size: 11 }])
assert.deepEqual(editLabel(label, 'Air habis?\nJarak 20 cm'), [{ text: 'Air habis?', bold: true }, label[1]])
assert.deepEqual(editLabel(label, 'Tangki kosong?\nJarak 20 cm!')[1], { text: '\nJarak 20 cm!', size: 11 })

const table = replyTable(['A|B|C', ':---|:---:|---:', '| `a|b` | a\\|b | 3 |', '**Next**'], 0)
assert.deepEqual(table.align, ['left', 'center', 'right'])
assert.deepEqual(table.rows, [['`a|b`', 'a|b', '3']])
assert.equal(table.end, 3)
assert.equal(replyTable(['x | y', '---'], 0), undefined)
assert.equal(replyTable(['A|B', '|---|'], 0), undefined)
assert.deepEqual(replyTable(['|a|b|','|---|---|','|partial'], 0).rows, [['partial']])
const blank = kind => new Map(kind.blank().map(item => [item.id, item]))
const apply = (kind, items, edits) => {
  const { now, back } = outcome(kind, items, edits)
  for (const [id, item] of now) item ? items.set(id, item) : items.delete(id)
  return back
}
for (const kind of ['makalah', 'laporan', 'praktikum', 'skripsi', 'proposal']) {
  const items = blank(doc)
  const init = [{ id: 'start', academic: { kind, title: 'Sistem Kendali Greenhouse Berbasis ESP32' } }]
  const undo = apply(doc, items, asEdits(items, academicEdits(items, init)))
  assert.throws(() => academicEdits(items, init), /blank/)
  const layout = new Layout(split(items), estimate)
  const page = id => layout.pageNumber(layout.frames[layout.ids.get(id)].page)
  assert.equal(page('cover-title'), '')
  assert.equal(page('contents'), kind === 'skripsi' ? 'ii' : 'i')
  assert.equal(page('bab1'), '1')
  assert.equal(layout.structure.targets.get('bab1').label, 'BAB I')
  assert.equal(layout.structure.targets.get('bab1-1').label, '1.1')
  assert.equal(layout.structure.targets.get('references-title').label, '')
  assert(!layout.structure.targets.has('contents-title'))
  assert(doc.check(items, undefined, true).some(v => /bibliography is empty/.test(v.text)))
  assert.equal(items.has('bab5'), !['makalah', 'proposal'].includes(kind))
  if (kind === 'proposal') assert(!doc.outline(items).includes('HASIL DAN PEMBAHASAN'))
  if (kind === 'laporan') {
    const guide = doc.topics.academic
    const sample = guide.split('\n').filter(line => line.startsWith('{"id"')).map(line => JSON.parse(line))
    assert.equal(sample.length, 2)
    apply(doc, items, asEdits(items, sample))
    assert(!doc.check(items, undefined, true).some(v => /citation|bibliography|missing source/i.test(v.text)))
    const word = await writeWord(items, { tools: estimate })
    const xml = strFromU8(unzipSync(word.data)['word/document.xml'])
    for (const field of ['TOC ', 'HyperflowBibliography', 'CITATION ', 'lowerRoman', 'w:hanging="720"']) assert(xml.includes(field), field)
    assert.match(xml, /Huruf Kapital/)
    const imported = split((await readWord(word.data, {})).items)
    assert.equal(imported.blocks.filter(b => b.type === 'toc').length, 1)
    const again = new Layout(imported, estimate)
    assert([...again.structure.targets.values()].some(h => h.label === 'BAB I' && h.title === 'PENDAHULUAN'))
    assert.equal(imported.styles.names.body.align, 'justify')
    assert(Math.abs(imported.styles.names.body.first - 12.5) < 0.05)
    const sub = items.get('bab1-1-text')
    apply(doc, items, asEdits(items, [
      { id: sub.id, set: { runs: [{ text: 'Analisis data pengukuran. '.repeat(180) }] } },
      { id: 'bab1-2', set: { runs: [{ text: 'Pertanyaan Penelitian' }] } },
      { id: 'topic', after: 'bab1-2', data: { type: 'text', style: 'heading3', runs: [{ text: 'Kondisi Minimum' }] } },
    ]))
    const moved = new Layout(split(items), estimate)
    const rows = moved.frames[moved.ids.get('contents')].boxes
    const row = id => rows.filter(b => b.target === id).flatMap(b => b.line.parts.map(p => p.run.text))
    assert(row('bab1-2').includes('1.2 Pertanyaan Penelitian'))
    assert(row('topic').includes('1.2.1 Kondisi Minimum'))
    assert.equal(row('bab2')[0], moved.pageNumber(moved.frames[moved.ids.get('bab2')].page))
    assert(+row('bab2')[0] > 2)
    assert(!row('contents-title').length)
    const body = inspectFormat(moved, 3).blocks.find(b => b.id === sub.id)
    assert.equal(body.paragraph.align, 'justify')
    assert.equal(body.paragraph.first, 12.5)
    assert.equal(body.paragraph.line, 1.5)
    assert.match(doc.draw(items, 'page-3', estimate).svg, /<tspan x=/)
    apply(doc, items, [{ id: 'topic', drop: true }, { id: 'bab1-2', set: { style: 'body' } }])
    const removed = new Layout(split(items), estimate)
    assert(!removed.frames[removed.ids.get('contents')].boxes.some(b => ['topic', 'bab1-2'].includes(b.target)))
  } else if (kind === 'praktikum') {
    const steps = JSON.parse(doc.topics.academic.split('\n').find(line => line.startsWith('[{"id":"bab3-2-text"')))
    apply(doc, items, asEdits(items, academicEdits(items, steps)))
    const [last] = steps.slice(-1)
    apply(doc, items, asEdits(items, academicEdits(items, [{ id: 'nested', data: { ...last.data, level: 1, after: last.id } }])))
    const numbered = new Layout(split(items), estimate)
    const index = numbered.ids.get('bab3-2-text')
    assert.deepEqual(numbered.frames.slice(index, index + 3).map(f => f.boxes[0].prefix), ['1.', '2.', 'a.'])
    const list = inspectFormat(numbered, undefined, ['nested']).blocks[0]
    assert.equal(list.paragraph.first, -6.35)
    assert.equal(list.paragraph.left, 18.85)
    assert.equal(list.paragraph.align, 'justify')
    const first = inspectFormat(numbered, undefined, ['bab3-2-text']).blocks[0]
    assert.equal(first.paragraph.left, 12.5)
    assert.equal(first.paragraph.first, -6.35)
    assert.equal(list.paragraph.size, 12)
  } else {
    apply(doc, items, undo)
    assert.deepEqual(items, blank(doc))
  }
}
const source = blank(doc)
apply(doc, source, asEdits(source, [
  { id: 'styles', set: { names: { title: { font: 'Georgia', size: 18, weight: 700, align: 'center', lineHeight: { rule: 'exact', points: 23 } }, 'Heading 1': { size: 14 } } } },
  { id: 'start', set: { style: 'title', format: { before: 24 }, runs: [{ text: 'Nama ' }, { text: '{{Penulis}}', bold: false, italic: true }] } },
  { id: 'logo', data: { type: 'image', width: 33, picture: 'icon', fixed: { x: 78, y: 31 }, alt: 'Campus' } },
  { id: 'end', data: { type: 'break', kind: 'section', setup: { numbers: 'lowerRoman' } } },
  { id: 'toc', data: { type: 'toc' } },
  { id: 'chapter', data: { type: 'text', style: 'Heading 1', runs: [{ text: 'Hasil' }] } },
]))
const original = structuredClone(source)
const target = blank(doc)
const back = apply(doc, target, asEdits(target, fromReference(target, source, 'logo', id => id + '2')))
assert.equal(target.get('logo').picture, 'icon2')
assert(!target.has('chapter'))
assert.throws(() => fromReference(target, source, 'logo', String), /blank/)
apply(doc, target, fillFields(split(target), { Penulis: 'Rani' }))
const report = inspectFormat(new Layout(split(target), estimate), 1)
const title = report.blocks[0]
assert.equal(title.paragraph.align, 'center')
assert.equal(title.paragraph.before, 24)
assert.equal(title.paragraph.lineHeight.points, 23)
assert.deepEqual(title.runs.map(r => [r.sample, r.font, r.size, r.bold, r.italic]), [['Nama ', 'Georgia', 18, true, false], ['Rani', 'Georgia', 18, false, true]])
assert.deepEqual(source, original)
apply(doc, target, back)
assert.deepEqual(target, blank(doc))
apply(doc, target, fromReference(target, source, undefined, String))
assert.deepEqual(target, source)
assert.equal(new Layout(split(target), estimate).structure.targets.get('chapter').depth, 1)
console.log('Automatic contents reflow, Word re-import, nested steps, cover copy, field typography and undo passed')
const old = blank(doc)
apply(doc, old, asEdits(old, ['DAFTAR ISI', 'BAB I PENDAHULUAN', 'DAFTAR PUSTAKA'].map((text, i) =>
  ({ id: 'old' + i, data: { type: 'text', runs: [{ text }] } }))))
const warnings = doc.check(old, undefined, true).map(v => v.text).join(' ')
assert.match(warnings, /typed contents/)
assert.match(warnings, /chapter numbering/)
assert.match(warnings, /generated bibliography/)
console.log('Reply tables, five academic layouts, fields, citations, Word export and legacy report checks passed')

const graph = blank(diagram)
const page = [...graph.values()][0]
const edits = [
  ...['Baca sensor', 'Perlu menyiram?', 'Aktifkan pompa', 'Tunggu'].map((text, i) =>
    ({ id: 'n' + i, data: { in: page.id, type: 'shape', shape: i === 1 ? 'diamond' : 'rounded', text: [{ text }] } })),
  ...[[0, 1], [1, 2, 'Ya'], [1, 3, 'Tidak'], [2, 3], [3, 0, 'Ulang']].map(([a, b, label], i) =>
    ({ id: 'l' + i, data: { in: page.id, type: 'link', from: { id: 'n' + a }, to: { id: 'n' + b }, label } })),
]
apply(diagram, graph, asEdits(graph, edits))
assert.ok(Number.isFinite(graph.get('n2').x))
apply(diagram, graph, [{ id: 'n0', set: { w: 600, pinned: true } }])
assert(!(await tidy(graph, {})).list.some(edit => edit.id === 'n0'))
const before = structuredClone(graph)
const revert = apply(diagram, graph, (await tidy(graph, { direction: 'TB', compact: true })).list)
assert(graph.get('n0').w < 600 && graph.get('n0').pinned)
const s = scene(graph, graph.get(page.id))
for (const bg of ['#ffffff', '#272a31', '#000000']) {
  const { item } = onPaper(s.entries.get('n0'), page, bg).entry
  assert(contrast(item.color, item.fill) >= 4.5)
  const { entry, shade } = onPaper(s.entries.get('l4'), page, bg)
  assert(contrast(entry.item.stroke, bg) >= 3)
  assert(contrast(shade.ink(), bg) >= 4.5)
}
const markup = diagram.draw(graph, page.id, estimate).svg
assert(markup.includes('Aktifkan pompa'))
assert(!markup.includes('NaN'))
apply(diagram, graph, revert)
assert.deepEqual(graph, before)
apply(diagram, graph, [{ id: 'n1', set: { locked: true } }])
await assert.rejects(tidy(graph, { compact: true }), /locked/)
console.log('Flow layout, pins, locks, undo, run rendering and light/dark contrast passed')
