import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import './ts.mjs'
const { split, face, bookReferences, mm, cellText, indents } = await import('../../src/kinds/doc/data.ts')
const { citationStyles, sourceLink } = await import('../../src/kinds/doc/sources.ts')
const { documentChoice, coverPlan, formatTemplate } = await import('../../src/kinds/doc/template.ts')
const { Layout, drawPage, estimate } = await import('../../src/kinds/doc/layout.ts')
const { writeWord } = await import('../../src/kinds/doc/write.ts')
const { readWord } = await import('../../src/kinds/doc/read.ts')
const { doc } = await import('../../src/kinds/doc/model.ts')
const { outcome } = await import('../../src/work/change.ts')
const { many } = await import('../../src/work/model.ts')
const { fieldsOf } = await import('../../src/kinds/doc/fields.ts')
const type = 'Times New Roman'
const text = (id, value, style, extra) => ({ type: 'text', id, style, runs: [{ text: value }], ...extra })
const cite = (...ids) => ({ text: '\uFFFC', citation: { sources: ids.map(id => ({ id })) } })
const src = (id, title) => ({ type: 'source', id, kind: 'report', title, authors: [{ family: 'Test Lab', literal: true }],
  publisher: 'Test Lab', year: 2024, url: 'https://example.org/' + id })
const items = [
  { id: 'page', type: 'page', language: 'id-ID', left: 40, citationStyle: 'IEEE', footer: { center: '{page}', right: 'Private text' } },
  { id: 'styles', type: 'styles', names: {
    Isi: { font: type, size: 12, line: 1.5, first: 12.5, align: 'justify' },
    Keterangan: { size: 10, italic: true }, IsiTOC: { size: 11, line: 1 },
    'Heading 1': { size: 14, align: 'center', weight: 700 },
  } },
  text('genre', 'LAPORAN TUGAS KULIAH', 'cover'),
  text('judul', 'Judul sampel', 'title'),
  { id: 'logo', type: 'image', picture: 'logo-file', width: 29, height: 31, align: 'center' },
  text('course', 'Mata Kuliah: Teknik Mesin', 'cover'),
  text('teacher', 'Dosen Pengampu: Dr. Contoh', 'cover'),
  text('filled', '', 'cover', { runs: [{ text: 'Private value', field: 'Nama', bold: true }] }),
  text('number', 'NIM: 12345678', 'cover'),
  { id: 'first', type: 'break', kind: 'section', setup: { numbers: 'lowerRoman' } },
  text('front', 'DAFTAR ISI', 'front'),
  { id: 'contents', type: 'toc', depth: 3, dots: true },
  { id: 'second', type: 'break', kind: 'section', setup: { numbers: 'decimal', start: 1 } },
  text('h', 'PENDAHULUAN', 'Heading 1', { format: { numbering: 'chapter', marker: 'BAB {I}' } }),
  text('sub', 'Latar Belakang', 'heading2', { format: { numbering: 'decimal', marker: '{1}.{1}' } }),
  text('sub3', 'Prosedur', 'heading3', { format: { numbering: 'decimal', size: 11, italic: true, keep: true, before: 8, after: 3 } }),
  text('sub4', 'Kondisi awal', 'heading4', { format: { numbering: 'decimal', weight: 400, first: 4, marker: '{1}.{1}.{1}.{1}.' } }),
  text('paragraph', '', 'Isi', { runs: [{ text: 'Example conclusion ' }, cite('z', 'a'), { text: ' and ' }, cite('a')] }),
  text('list', 'Pin — D4', 'list', { list: 'number', level: 0, format: { marker: '({a})', left: 8 } }),
  { id: 'table', type: 'table', caption: 'Observasi', captionNumber: 'chapter', widths: [35, 56], header: true,
    border: '#101011', headFill: '#aaccee', cellMargins: { top: 1, bottom: 1, left: 2, right: 2 },
    rows: [[{ runs: [{ text: 'A', bold: true }] }, { runs: [{ text: 'B' }] }], [{ runs: [{ text: 'Example content' }] }, { align: 'right', runs: [{ text: '2', size: 10, italic: true }] }]] },
  { id: 'refs', type: 'bibliography' },
  src('a', 'A study of data collection systems and decision support. '.repeat(3).trim()),
  src('unused', 'Other work'), src('z', 'Z test'),
]
const keys = many(items.length)
const m = new Map(items.map((b, i) => [b.id, { at: keys[i], ...b }]))
const book = split(m)
const take = b => new Layout(b, { ...estimate, links: true })
const initial = take(book)
const boxes = (l, id) => l.frames[l.ids.get(id)].boxes
assert.equal(face(book.styles, 'list').size, 12)
assert.equal(face(book.styles, 'list').first, 0)
assert.equal(face(book.styles, 'list').align, 'justify')
for (const list of ['bullet', 'number']) {
  const b = text('wrap', 'Uji beberapa sensor pada rangkaian dengan jarak yang berbeda. '.repeat(4), 'list', { list })
  const layout = take({ ...book, blocks: [b] })
  const [label, ...lines] = boxes(layout, b.id)
  assert(lines.length >= 3 && lines.every(line => Math.abs(line.x / mm - 52.5) < 0.01))
  assert(Math.abs(label.x / mm - 46.15) < 0.01)
  assert(lines[0].line.extra !== 0 && lines.at(-1).line.extra === 0)
  const specific = face({ names: { body: book.styles.names.Isi, list: { align: 'left', left: 10, first: -5 } } }, 'list')
  assert.equal(specific.align, 'left')
  assert.deepEqual(indents(b, specific), { left: 10, first: -5 })
}
assert.equal(face({ names: { body: { font: 'Georgia' }, Isi: { font: type } } }, 'list').font, 'Georgia')
for (const id of ['contents', 'refs', 'list', 'table']) for (const b of boxes(initial, id)) if (b.f) assert.equal(b.f.font, type)
assert.equal(boxes(initial, 'contents')[0].f.size, 11)
assert.equal(initial.band(0)[0].f.font, type)
assert.equal(face(book.styles, 'caption').italic, true)
assert(doc.check(m, undefined, true).some(v => /em dash/.test(v.text)))
for (const style of citationStyles) {
  const page = { ...book.page, citationStyle: style }
  const l = take({ ...book, page })
  const r = l.references
  assert.equal(r.entries.length, 2)
  const numbered = ['IEEE', 'Vancouver'].includes(style)
  assert.equal(r.entries[0].source.id, numbered ? 'z' : 'a')
  if (numbered) {
    assert(!/2024[a-z]/.test(r.entries.map(x => x.text).join(' ')))
    const body = boxes(l, 'refs').filter(b => !r.entries.some(e => e.marker === b.line.parts[0].run.text))
    assert(body.length > 2 && body.every(b => b.x === body[0].x && b.x > 40 * mm))
  }
  if (style === 'APA 7') {
    assert.match(r.inline(cite('a').citation), /2024a/)
    assert.match(r.inline(cite('z').citation), /2024b/)
    assert.equal(boxes(l, 'refs')[0].f.first, -12.7)
  }
  if (style === 'IEEE') {
    assert.equal(r.inline(cite('z', 'a').citation), '[1], [2]')
    assert.equal(r.entries[0].text.match(/Test Lab/g).length, 1)
  }
  const links = Array.from({ length: l.count }, (_, i) => drawPage(l, i).navigation.links).flat().filter(v => v.url)
  assert.deepEqual(links.slice(0, 3).map(l => l.url), ['https://example.org/z', 'https://example.org/a', 'https://example.org/a'])
  assert(links.length >= 5)
  const word = await writeWord(new Map(m).set('page', page), { tools: estimate, picture: () => undefined })
  const zip = unzipSync(word.data)
  const xml = strFromU8(zip['word/document.xml'])
  assert.match(xml, /CITATION [^>]+><w:hyperlink r:id/)
  assert.match(strFromU8(zip['word/_rels/document.xml.rels']), /Target="https:\/\/example.org\/z" TargetMode="External"/)
  assert.equal(xml.includes('Test Lab'), true)
  if (numbered) assert.match(xml, /HyperflowBibliography[\s\S]+?w:hanging="[0-9]+"[\s\S]+?<w:tab\/>/)
  const restored = split((await readWord(word.data, {})).items)
  assert.equal(bookReferences(restored).entries.length, 2)
}
assert.equal(sourceLink({ doi: 'https://doi.org/10.3390/iot4030012', url: 'https://example.org' }), 'https://doi.org/10.3390/iot4030012')
for (const url of ['file:///secret', 'javascript:alert(1)', 'https://user:pass@example.org', 'https://']) assert.equal(sourceLink({ url }), undefined)
assert.equal(sourceLink({ doi: 'bad', url: 'https://example.org/manual' }), 'https://example.org/manual')
const plan = coverPlan(initial, 5)
assert.equal(plan.through, 7)
const choice = documentChoice.parse({ through: 7, version: 5, fields: {} })
const created = formatTemplate(book, plan, choice)
assert.throws(() => formatTemplate(book, plan, { ...choice, version: 3 }), /changed/)
assert(!/Private|Teknik Mesin|Dr\. Contoh|Example content|12345678|Example conclusion|Test Lab/.test(JSON.stringify(created)))
assert(m.get('filled').runs[0].text === 'Private value')
const copied = split(created)
assert.deepEqual(fieldsOf(copied).map(v => v.name), ['Judul', 'Mata Kuliah', 'Dosen Pengampu', 'Nama', 'NIM'])
assert.equal(created.find(b => b.id === 'logo').picture, 'logo-file')
assert.equal(created.find(b => b.id === 'filled').runs[0].bold, true)
assert.equal(copied.styles.names.body.first, 12.5)
assert.equal(copied.styles.names.heading1.marker, 'BAB {I}')
assert.equal(copied.styles.names.heading2.marker, '{1}.{1}')
assert.equal(copied.styles.names['Heading 1'].marker, 'BAB {I}')
assert.equal(copied.styles.names.heading3.italic, true)
assert.equal(copied.styles.names.heading3.before, 8)
assert.equal(copied.styles.names.heading4.first, 4)
assert.equal(copied.styles.names.heading4.weight, 400)
assert.equal(created.find(b => b.id === 'judul').runs[0].text, '{{Judul}}')
assert.equal(copied.styles.preset.table.cellMargins.left, 2)
assert.equal(copied.styles.preset.lists.number0.marker, '({a})')
const dest = new Map(created.map(b => [b.id, b]))
const changes = outcome(doc, dest, [
  { id: 'body-start', set: { style: 'heading1', runs: [{ text: 'Metode' }] } },
  { id: 's2', data: { type: 'text', style: 'heading2', at: 'b01', runs: [{ text: 'Data' }] } },
  { id: 's3', data: { type: 'text', style: 'heading3', at: 'b011', runs: [{ text: 'Bahan' }] } },
  { id: 's4', data: { type: 'text', style: 'heading4', at: 'b012', runs: [{ text: 'Kualitas' }] } },
  { id: 'li', data: { type: 'text', style: 'list', list: 'number', at: 'b02', runs: [{ text: 'Measure' }] } },
  { id: 'grid', data: { type: 'table', widths: [40, 40], caption: 'Hasil', at: 'b03', rows: [[{ runs: [{ text: 'Pin' }] }, { runs: [] }], [{ runs: [] }, { runs: [] }]] } },
])
for (const [key, item] of changes.now) dest.set(key, item)
assert.equal(dest.get('li').format.marker, '({a})')
assert.equal(dest.get('grid').headFill, '#aaccee')
assert.equal(dest.get('grid').rows[0][0].runs[0].bold, true)
assert.equal(dest.get('grid').rows[1][1].align, 'right')
assert.equal(dest.get('grid').captionNumber, 'chapter')
assert.equal(dest.get('body-start').runs[0].text, 'METODE')
const current = take(split(dest))
assert.equal(current.structure.targets.get('body-start').label, 'BAB I')
assert.equal(current.structure.targets.get('s2').label, '1.1')
assert.equal(current.structure.targets.get('s3').label, '1.1.1')
assert.equal(current.structure.targets.get('s4').label, '1.1.1.1.')
assert(boxes(current, 'contents').some(box => box.target === 's3'))
assert(!boxes(current, 'contents').some(box => box.target === 's4'))
const rows = structuredClone(dest.get('grid').rows)
rows[1][1].runs = cellText(rows[1][1], '7')
const edited = outcome(doc, dest, [{ id: 'grid', set: { rows } }]).now.get('grid').rows[1][1]
assert.equal(edited.runs[0].size, 10)
assert.equal(cellText(edited, '8')[0].italic, true)
console.log('Document fonts, six citation styles, linked DOCX and PDF navigation, cover fields and reusable formatting passed')

// Circuit, the native dialog and agent-provided snippets share one editable representation.
{
  const { blank, plain } = await import('../../src/kinds/doc/data.ts')
  const { academicEdits } = await import('../../src/kinds/doc/academic.ts')
  const { adopt } = await import('../../src/kinds/doc/host.ts')
  const { formats } = await import('../../src/kinds/doc/files.ts')
  const { program } = await import('../../src/work/program.ts')
  const { programEdits, listings } = await import('../../src/kinds/doc/listing.ts')
  const { seat } = await import('../../src/work/model.ts')
  const fresh = () => new Map(blank().map(b => [b.id, b]))
  const apply = (m, list) => {
    const { now, back } = outcome(doc, m, list)
    for (const [id, item] of now) item ? m.set(id, item) : m.delete(id)
    return back
  }
  const title = 'main.ino'
  const source = ['#include <Wire.h>', '', 'void loop() {', '  // {{literal}}', '  Serial.println("' + 'reading'.repeat(22) + '");',
    ...Array.from({ length: 185 }, (_, i) => '  delay(' + i + ');'), '}'].join('\n')
  const content = t => t.rows.slice(1).map(row => plain(row[1].runs)).join('\n')
  const f = fresh()
  const edits = seat(f, [
    { id: 'page', set: { left: 40, right: 30 } },
    { id: 'start', set: { runs: [{ text: 'Program in main.ino' }] } },
    { id: 'listing', data: { type: 'code', name: title, text: source } },
  ])
  apply(f, programEdits(f, edits))
  const b = f.get('listing')
  assert(b.program && b.header && b.widths[0] + b.widths[1] <= 140)
  assert.equal(content(b), source)
  assert.equal(fieldsOf(split(f)).length, 0)
  const native = adopt(f, program(title, source), { after: 'start' }).edits[0].data
  assert.deepEqual(native.rows, b.rows)
  const layout = take(split(f))
  assert(layout.count > 2)
  const cells = boxes(layout, 'listing').filter(b => b.cell)
  for (let p = 0; p < layout.count; p++) assert.equal(cells.filter(c => c.p === p && !c.cell[0]).length, 1)
  assert.deepEqual(cells.filter(c => c.cell[0] && c.cell[1] === 0).map(c => c.cell[0]), source.split('\n').map((_, i) => i + 1))
  assert(cells.find(c => c.cell[0] === 5).h > cells.find(c => c.cell[0] === 1).h)
  assert(cells.filter(c => c.p === layout.count - 1 && c.cell[1] === 1).length >= 4)
  const word = await writeWord(f, { tools: estimate, picture: () => undefined })
  const xml = strFromU8(unzipSync(word.data)['word/document.xml'])
  assert(xml.includes('w:tblHeader') && xml.includes('HyperflowCode') && !xml.includes('w:sdt'))
  const imported = split((await readWord(word.data, {})).items).blocks.find(v => v.program)
  assert(imported)
  assert.equal(content(imported), source)
  for (const format of formats.filter(f => ['txt', 'md'].includes(f.ext))) {
    const { data } = await format.write(f)
    assert(data.includes(source) && !data.includes('191  }'))
    if (format.ext === 'md') {
      const reopened = await format.read(new TextEncoder().encode(data))
      assert.equal(content(reopened.items.find(i => i.program)), source)
    }
  }
  const old = fresh()
  const legacy = seat(old, ['  1  void setup() {', '  2    delay(5);', '  3', '  4  }'].map((s, i) => ({
    id: 'old' + i, data: { type: 'text', runs: [{ text: s, code: true, size: 8 }] },
  })))
  const auto = programEdits(old, legacy)
  assert.equal(auto.length, 1)
  assert.equal(content(auto[0].data), 'void setup() {\n  delay(5);\n\n}')
  apply(old, legacy)
  assert.equal(listings(old).length, 1)
  assert(doc.check(old).some(v => v.text.includes('formatCode')))
  const before = new Map(old)
  const undo = apply(old, academicEdits(old, [{ id: 'old0', formatCode: title }]))
  assert.equal(content(old.get('old0')), content(auto[0].data))
  assert(!old.has('old3'))
  apply(old, undo)
  assert.deepEqual(old, before)
  const inline = seat(old, [{ id: 'para', data: { type: 'text', runs: [{ text: 'Use ' }, { text: 'INPUT', code: true }] } }])
  assert.deepEqual(programEdits(old, inline), inline)
  const parts = programEdits(f, seat(f, [{ id: 'long', data: { type: 'code', name: title, text: 'a\n'.repeat(1100) + 'b' } }]))
  assert(parts.length >= 2)
  assert.equal(parts.map(e => content(e.data)).join('\n'), 'a\n'.repeat(1100) + 'b')
  assert.equal(plain(parts[1].data.rows[1][0].runs), String(parts[0].data.rows.length))
  console.log('Code layout, headers, Word round-trip, exports, legacy conversion, undo and numbering passed')
}
