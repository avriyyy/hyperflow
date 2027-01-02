import { z } from 'zod'
import { BadEdit, many, type Item } from '../../work/model'
import { face, level, pattern, plain, role, roleNamed, settings, words, type Block, type Book, type DocRun, type Style, type Styles, type Table, type TextBlock } from './data'
import { cleanName, putWords, sameName, spots } from './fields'
import type { Layout } from './layout'

type Preset = NonNullable<Styles['preset']>
type Row = { block: number; key: string; text: string; name: string; start: number; end: number; fixed?: boolean }
const identity = /^(nama(?: mahasiswa| lengkap| penyusun| penulis| dosen(?: pengampu| pembimbing)?)?|dosen(?: pengampu| pembimbing)?|mata\s*kuliah|matkul|nim|npm|nip|nidn|kelas|jurusan|program studi|prodi|fakultas|tahun(?: akademik)?|semester|judul(?: laporan| tugas)?|subjudul|author|course|instructor|lecturer|name|student id|title|date)\b\s*[:=\t-]?\s*/i
const by = /^(?:disusun|dibuat|diajukan|ditulis) oleh\s*:?\s*|^(?:prepared|submitted) by\s*:?\s*/i
const genre = /^(?:laporan|makalah|skripsi|proposal|tesis|disertasi|tugas akhir|practical report|research proposal)(?:\s+(?:tugas|kuliah|praktikum|akhir|penelitian|kerja|praktek|proyek|magang|lapangan|skripsi|individu|kelompok))*$/i
const front = /^(?:abstrak|abstract|daftar isi|table of contents|kata pengantar|pengantar|pendahuluan|introduction|bab\s+[ivxlcdm\d]+\b.*|chapter\s+\w+\b.*)$/i
const unnumbered = /^(abstrak|abstract|kata pengantar|prakata|preface|daftar (isi|gambar|tabel|pustaka)|table of contents|list of (figures|tables)|references|bibliography|lampiran|appendix)$/i
const institution = /^(?:universitas|politeknik|sekolah tinggi|institut|university|college)\b/i
const student = /^(?:[a-z]\d[a-z]\d{6}|\d{8,15}|[a-z]\d{8,10})$/i
export const documentChoice = z.strictObject({
  version: z.number().int(),
  through: z.number().int().min(0).max(150),
  // Empty means intentionally keep the sample text of this row.
  fields: z.record(z.string().max(80), z.string().max(80).regex(/^[^{}\n\t]*$/)),
})
export type DocumentChoice = z.infer<typeof documentChoice>

// Classify just the first printed page. The user can shorten the cover or omit it.
export function coverPlan(layout: Layout, version: number) {
  const book = layout.book, body = face(book.styles), page = settings(book.page)
  const blocks: string[] = [], rows: Row[] = []
  const id = /^id\b/i.test(page.language) || book.blocks.slice(0, 15).some(b => /\b(nim|laporan|dosen|disusun|kuliah|universitas)\b/i.test(words(b)))
  const used = new Set<string>()
  let pending = '', titled = false, images = 0, personal = false, centered = 0, cover = false
  const unique = (label: string) => {
    let name = cleanName(label)
    for (let i = 2; name && used.has(sameName(name)); i++) name = cleanName(label).slice(0, 75) + ' ' + i
    used.add(sameName(name))
    return name
  }
  function add(runs: DocRun[], key: string, title = false) {
    const value = plain(runs), existing = spots(runs)
    if (existing.length) {
      for (const s of existing) {
        used.add(sameName(s.name))
        rows.push({ block: blocks.length, key: key + ':' + s.from, text: s.name, name: s.name, start: s.from, end: s.to, fixed: true })
      }
      personal = true
      pending = ''
      return
    }
    for (const match of value.matchAll(/[^\n\f]+/g)) {
      const text = match[0].trim()
      if (!text) continue
      const offset = match.index + match[0].indexOf(text), label = (identity.exec(text) ?? by.exec(text))?.[0]
      let start = offset, name = ''
      if (title && /^(judul|title)\s/i.test(text) && !/[:=]/.test(label ?? '')) {
        name = id ? 'Judul' : 'Title'
        titled = true
      } else if (label) {
        const key = by.test(label) ? (id ? 'Nama mahasiswa' : 'Author') : label.replace(/[\s:=\t-]+$/, '')
        if (label.length === text.length) { pending = key; continue }
        name = key
        start += label.length
      } else if (student.test(text)) name = id ? 'NIM' : 'Student ID'
      else if (/^(19|20)\d{2}(\/\d{4})?$/.test(text)) name = id ? 'Tahun' : 'Year'
      else if (pending) name = pending
      else if (institution.test(text)) name = id ? 'Universitas' : 'University'
      else if (genre.test(text)) cover = true
      else if (!titled && (title || !personal)) {
        name = id ? 'Judul' : 'Title'
        titled = true
      } else if (titled && !personal) name = id ? 'Subjudul' : 'Subtitle'
      else name = id ? 'Isian' : 'Field'
      if (name && (label || pending || student.test(text) || institution.test(text))) personal = true
      pending = ''
      rows.push({ block: blocks.length, key: key + ':' + start, text: text.slice(start - offset, start - offset + 120),
        name: unique(name), start, end: offset + text.length })
    }
  }
  for (const [i, b] of book.blocks.entries()) {
    if (i >= 150 || layout.frames[i].page > 0 || layout.frames[i].last > 0 ||
        !['text', 'image', 'table', 'line'].includes(b.type)) break
    if (b.type === 'text') {
      const v = words(b).trim()
      if (front.test(v) || b.runs.some(r => r.citation || r.reference || r.equation) || b.list) break
      const f = face(book.styles, role(b), b.format)
      if (v && ((level(b.style) && (titled || f.align !== 'center' || f.numbering !== 'none')) || (blocks.length && f.align !== 'center' && roleNamed(role(b)) === 'body' &&
        !pending && !identity.test(v) && !by.test(v) && !spots(b.runs).length && (v.length > 80 || /[.!?]$/.test(v))))) break
      if (v && f.align === 'center') centered++
      if (v && (b.style === 'cover' || b.style === 'title')) cover = true
      if (v.length > 400 && f.align !== 'center') break
      add(b.runs, String(i), b.style === 'title' || f.size > body.size)
    } else if (b.type === 'table') {
      if (b.program || b.rows.length > 20 || b.widths.length > 5 || b.caption || b.rows.some(row => row.some(c => c.runs.some(r => r.citation || r.reference || r.equation)))) break
      b.rows.forEach((row, r) => row.forEach((cell, c) => add(cell.runs, [i, r, c].join('.'))))
    } else if (b.type === 'image') images++
    blocks.push((b.type === 'image' ? 'Image / logo' : words(b).trim().replace(/[{}]/g, '').replace(/\s+/g, ' ').slice(0, 54)) || b.type)
  }
  const detected = cover || (personal && (centered >= 2 || images > 0 || titled))
  const through = detected ? blocks.length : 0
  return { version, blocks, rows, through, images, paper: page.paper, body: body.font + ' ' + body.size + ' pt',
    line: body.lineHeight ? body.lineHeight.points + ' pt' : String(body.line), first: body.first,
    margins: [page.left, page.top, page.right, page.bottom], citation: page.citationStyle ?? 'APA 7' }
}
export type CoverPlan = ReturnType<typeof coverPlan>

function common<T>(values: T[]) {
  const groups = new Map<string, { count: number; value: T }>()
  for (const value of values) {
    const key = JSON.stringify(value)
    const group = groups.get(key) ?? { value, count: 0 }
    group.count++
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => b.count - a.count)[0]?.value
}
function tableFormat(b: Table): Preset['table'] {
  const { header, widths, border, stroke, fill, headFill, cellMargins } = b
  const cells = (row: Table['rows'][number] = []) => row.map(({ align, fill, runs }) => ({
    align, fill, font: common(runs.filter(r => r.text.trim()).map(r => ({
      font: r.font, size: r.size, weight: r.bold == null ? undefined : r.bold ? 700 : 400,
      color: r.color, italic: r.italic,
    }))),
  }))
  return { header: !!header, widths, border, stroke, fill, headFill, cellMargins,
    head: header ? cells(b.rows[0]) : [], cells: common(b.rows.slice(header ? 1 : 0, 51).map(cells)) ?? [] }
}
function paragraph(book: Book, b: TextBlock): Style {
  const f = face(book.styles, role(b), b.format)
  const runs = b.runs.filter(r => r.text.trim() && !r.citation && !r.equation && !r.code)
  // A single emphasized word must not turn every future paragraph bold.
  for (const k of ['font', 'size', 'color', 'italic', 'bold'] as const) {
    const v = runs[0]?.[k]
    if (v === undefined || !runs.every(r => r[k] === v)) continue
    if (k === 'bold') f.weight = v ? 700 : 400
    else Object.assign(f, { [k]: v })
  }
  return f
}
export function formatProfile(book: Book, after: number) {
  const names: Record<string, Style> = { ...book.styles.names }
  const blocks = book.blocks.slice(after), texts = blocks.filter((b): b is TextBlock => b.type === 'text' && !!words(b).trim())
  const preset: Preset = { lists: {}, captions: {}, uppercase: [], ...structuredClone(book.styles.preset) }
  const normal = texts.filter(b => !b.list && roleNamed(role(b)) === 'body')
  const body = common((normal.some(b => words(b).length > 80) ? normal.filter(b => words(b).length > 80) : normal).map(b => paragraph(book, b)))
  names.body = body ?? face(book.styles)
  for (let d = 1; d <= 4; d++) {
    const heads = texts.filter(b => level(b.style) === d && b.style !== 'appendix' && !unnumbered.test(words(b).trim()))
    if (!heads.length) continue
    const f = common(heads.map(b => paragraph(book, b)))!
    if (f.numbering === 'none') {
      const titles = heads.map(b => words(b).trim())
      const chapter = d === 1 && titles[0].match(/^(BAB|Bab|CHAPTER|Chapter)\s+([IVXLCDM]+|\d+)([.)]?)\s/)
      if (chapter) {
        f.numbering = 'chapter'
        f.marker = chapter[1] + (/^\d/.test(chapter[2]) ? ' {1}' : ' {I}') + chapter[3]
      } else if (titles.every(t => /^\d+(?:\.\d+)*\.?\s/.test(t))) {
        f.numbering = 'decimal'
        f.marker = Array(d).fill('{1}').join('.') + (/^\d+(?:\.\d+)*\.\s/.test(titles[0]) ? '.' : '')
      }
    }
    preset.uppercase = preset.uppercase.filter(n => n !== d)
    if (heads.every(b => words(b) === words(b).toUpperCase())) preset.uppercase.push(d)
    names['heading' + d] = f
    // An imported “Heading 1” and the toolbar’s “heading1” must keep the
    // same numbering, including overrides found only on individual chapters.
    for (const key of Object.keys(names)) if (key !== 'appendix' && level(key) === d) names[key] = f
  }
  const lists = texts.filter(b => b.list)
  for (const key of new Set(lists.map(b => b.list! + (b.level ?? 0)))) {
    preset.lists[key] = common(lists.filter(b => b.list! + (b.level ?? 0) === key).map(b => {
      const f = face(book.styles, role(b), b.format)
      return { ...paragraph(book, b), marker: pattern(b, f) }
    }))!
  }
  const tables = blocks.filter((b): b is Table => b.type === 'table' && !b.program)
  preset.table = common(tables.map(tableFormat)) ?? preset.table
  for (const kind of ['table', 'image', 'equation'] as const) {
    const mode = common(blocks.flatMap(b => b.type === kind && b.captionNumber ? [b.captionNumber] : []))
    if (mode) preset.captions[kind] = mode
  }
  return { ...book.styles, names, preset }
}

// No text from running headers, old answers, data rows, notes or source records
// belongs in a format. Keep automatic fields and their position on the page.
function pageFormat<T extends Partial<Book['page']>>(page: T) {
  const copy = structuredClone(page)
  for (const band of [copy.header, copy.footer, copy.firstHeader, copy.firstFooter]) {
    if (!band) continue
    for (const k of ['left', 'center', 'right'] as const) {
      if (!band[k]) continue
      const fields = band[k].match(/\{\{[^{}]+\}\}|\{(?:page|pages|chapter)\}/g)
      if (fields) band[k] = fields.join(' / ')
      else delete band[k]
    }
  }
  return copy
}
export function formatTemplate(book: Book, plan: CoverPlan, choice: DocumentChoice): Item[] {
  const { through, fields } = choice
  if (choice.version !== plan.version || through > plan.blocks.length) throw new BadEdit('The document changed. Review the cover again before saving.')
  const kept: Item[] = [pageFormat(book.page), formatProfile(book, through)]
  function blank(runs: DocRun[], key: string) {
    let result = runs
    for (const row of plan.rows.filter(r => r.key.startsWith(key + ':')).reverse()) {
      const name = row.fixed ? row.name : cleanName(fields[row.key] ?? row.name)
      if (name) result = putWords(result, row.start, row.end, '{{' + name + '}}')
    }
    return result.map(({ link: _, ...run }) => run)
  }
  for (const [i, b] of book.blocks.slice(0, through).entries()) {
    if (b.type === 'text') kept.push({ ...b, runs: blank(b.runs, String(i)) })
    if (b.type === 'table') kept.push({ ...b, rows: b.rows.map((row, r) => row.map((cell, c) =>
      ({ ...cell, runs: blank(cell.runs, [i, r, c].join('.')) }))) })
    if (b.type === 'image') {
      const { source: _, caption: __, alt: ___, ...image } = b
      kept.push(image)
    }
    if (b.type === 'line') kept.push(b)
  }
  function next(id: string, data: { type: string; [key: string]: unknown }) {
    while (kept.some(b => b.id === id)) id += '1'
    kept.push({ id, at: '', ...data })
  }
  const toc = book.blocks.find(b => b.type === 'toc' && (!b.list || b.list === 'contents'))
  const sections = book.blocks.slice(through).filter((b): b is Extract<Block, { type: 'break' }> => b.type === 'break' && b.kind === 'section')
  const section = (b?: typeof sections[number]) => b ? { type: 'break', kind: 'section', columns: b.columns, setup: pageFormat(b.setup ?? {}) } : { type: 'break', kind: 'page' }
  const firstChapter = book.blocks.findIndex((b, i) => i >= through && b.type === 'text' && b.style !== 'appendix' &&
    (level(b.style) === 1 || /^bab\s/i.test(words(b))) && !unnumbered.test(words(b).trim()))
  const main = sections.filter(b => firstChapter < 0 || book.blocks.indexOf(b) < firstChapter).at(-1)
  if (through) next('after-cover', section(toc ? sections.find(b => book.blocks.indexOf(b) < book.blocks.indexOf(toc)) : main))
  if (toc && toc.type === 'toc') {
    const heading = book.blocks[book.blocks.indexOf(toc) - 1]
    if (heading?.type === 'text' && /^(daftar isi|table of contents)$/i.test(words(heading).trim()))
      next('contents-title', { type: 'text', style: level(heading.style) ? 'tocTitle' : heading.style,
        format: { ...paragraph(book, heading), numbering: 'none', marker: '' }, runs: heading.runs })
    next('contents', { type: 'toc', dots: toc.dots, list: toc.list, depth: toc.depth })
    next('after-contents', section(main))
  }
  next('body-start', { type: 'text', runs: [], style: 'body' })
  const keys = many(kept.length)
  return kept.map((item, i) => JSON.parse(JSON.stringify({ ...item, at: keys[i] })))
}

// Apply only on insertion or a change of role. The user's later overrides
// (including removing a border or changing an indent) must survive editing.
export function applyPreset(preset: Preset, item: Item, previous?: Item) {
  const set: Record<string, unknown> = {}
  const b = item as Block
  if (b.type === 'text') {
    const d = level(b.style)
    if (d && preset.uppercase.includes(d) && b.style !== previous?.style && b.runs.some(r => r.text !== r.text.toUpperCase()))
      set.runs = b.runs.map(r => r.field || r.code || r.text.includes('{{') ? r : { ...r, text: r.text.toUpperCase() })
    if (b.list && (b.list !== previous?.list || b.level !== previous?.level)) {
      const look = preset.lists[b.list + (b.level ?? 0)]
      if (look) set.format = { ...look, ...b.format }
    }
  }
  if (b.type === 'image' || b.type === 'equation' || b.type === 'table') {
    if (b.caption && !previous?.caption && b.captionNumber == null && preset.captions[b.type])
      set.captionNumber = preset.captions[b.type]
  }
  if (b.type === 'table' && !b.program && preset.table && b.rows !== previous?.rows) {
    const { head, cells, widths, ...look } = preset.table
    if (!previous) {
      for (const [k, v] of Object.entries(look)) if (v !== undefined && b[k] == null) set[k] = v
      if (widths.length === b.widths.length && b.widths.every(w => w === b.widths[0])) set.widths = widths
    }
    const before = previous as Table | undefined
    let changed = false
    const rows = b.rows.map((row, r) => row.map((cell, c) => {
      const old = before?.rows[r]?.[c]
      if (old && (old.runs.some(run => run.text) || !cell.runs.length)) return cell
      const styles = r === 0 && (b.header ?? look.header) ? head : cells
      const { font, ...cellLook } = styles[c] ?? styles.at(-1) ?? {}
      const { weight, ...type } = font ?? {}
      const text = weight == null ? type : { ...type, bold: weight >= 600 }
      changed = true
      return { ...(!old && cellLook), ...cell, runs: cell.runs.map(run => ({ ...text, ...run })) }
    }))
    if (changed) set.rows = rows
  }
  return set
}
