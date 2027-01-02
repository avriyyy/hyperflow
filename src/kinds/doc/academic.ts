import { z } from 'zod'
import { BadEdit, type Items, type Problem } from '../../work/model'
import { face, level, role, roleNamed, unformatted, words, type Book, type Style } from './data'
import { formatListing, listings } from './listing'
import { program } from '../../work/program'
import { citationStyles } from './sources'

// A starting structure, not an institution's submission template. Expand it
// to ordinary edits so suggestions, undo, fields and Word export all work.
const kinds = {
  makalah: 'Makalah',
  laporan: 'Laporan Tugas',
  praktikum: 'Laporan Praktikum',
  skripsi: 'Skripsi',
  proposal: 'Proposal Penelitian',
}
const plan = z.strictObject({
  id: z.literal('start'),
  academic: z.strictObject({
    kind: z.enum(['makalah', 'laporan', 'praktikum', 'skripsi', 'proposal']),
    title: z.string().trim().min(1).max(350),
    citationStyle: z.enum(citationStyles).optional(),
  }),
})
type Chapter = [string, ...string[]]
function chapters(kind: keyof typeof kinds): Chapter[] {
  const intro: Chapter = ['Pendahuluan', 'Latar Belakang', 'Rumusan Masalah', 'Tujuan']
  const end: Chapter = ['Penutup', 'Kesimpulan', 'Saran']
  if (kind === 'makalah') return [intro, ['Pembahasan', 'Landasan Teori', 'Analisis'], end]
  const thesis = kind === 'skripsi' || kind === 'proposal'
  const method: Chapter = thesis
    ? ['Metode Penelitian', 'Desain Penelitian', 'Sumber Data', 'Teknik Pengumpulan Data', 'Teknik Analisis Data']
    : kind === 'praktikum' ? ['Metode Praktikum', 'Alat dan Bahan', 'Prosedur Kerja']
    : ['Metode Pelaksanaan', 'Alat dan Bahan', 'Tahapan Pelaksanaan']
  const list: Chapter[] = [intro, thesis ? ['Tinjauan Pustaka', 'Penelitian Terdahulu', 'Kerangka Pemikiran'] : ['Landasan Teori'], method]
  if (thesis) intro.push('Manfaat Penelitian')
  if (kind === 'proposal') list.push(['Jadwal Penelitian'])
  else list.push(['Hasil dan Pembahasan', 'Hasil', 'Pembahasan'], end)
  return list
}
const heading: Style = { size: 12, weight: 700, align: 'left', line: 1.5, before: 12, after: 4, numbering: 'decimal', keep: true }
const names: Record<string, Style> = {
  body: { font: 'Times New Roman', color: '#000000', size: 12, line: 1.5, first: 12.5, before: 0, after: 0, align: 'justify', widow: true },
  title: { weight: 700, size: 16, line: 1.25, align: 'center', after: 24 },
  cover: { size: 12, align: 'center', line: 1.25, after: 2 },
  front: { size: 14, align: 'center', weight: 700, line: 1.5, keep: true, after: 18, pageBreak: true },
  heading1: { ...heading, size: 14, align: 'center', numbering: 'chapter', pageBreak: true, before: 0, after: 16 },
  heading2: heading, heading3: heading, heading4: heading,
  list: { size: 12, line: 1.5, align: 'justify', before: 0, after: 0, first: 0 },
  quote: { size: 12, line: 1, italic: false, left: 12.5, right: 12.5, first: 0, before: 6, after: 6, align: 'justify' },
  appendix: { size: 14, align: 'center', line: 1.5, pageBreak: true, before: 0, after: 16 },
  caption: { size: 11, align: 'center', color: '#000000', line: 1, after: 6 },
}

export function academicEdits(items: Items, edits: Record<string, unknown>[]) {
  if (edits.some(edit => Object.hasOwn(edit, 'formatCode'))) {
    const [edit] = edits
    const old = listings(items).find(g => g.id === edit.id)
    const name = edit.formatCode
    if (!old || typeof name !== 'string' || !name.trim() || name.length > 80 || edits.length !== 1 ||
        Object.keys(edit).some(k => k !== 'formatCode' && k !== 'id'))
      throw new BadEdit('Use one formatCode edit on the first paragraph of the code listing reported by read_file.')
    return formatListing(items, old, program(name.trim(), old.text))
  }
  if (!edits.some(edit => Object.hasOwn(edit, 'academic'))) return edits.map(edit => {
    // Some clients place a new paragraph's anchor inside its data.
    if (!edit.data || typeof edit.data !== 'object' || 'before' in edit || 'after' in edit) return edit
    const { before, after, ...data } = edit.data as Record<string, unknown>
    if ((data.type !== 'text' && data.type !== 'code') || data.at !== undefined) return edit
    if (typeof after === 'string' && before === undefined) return { ...edit, data, after }
    if (typeof before === 'string' && after === undefined) return { ...edit, data, before }
    return edit
  })
  const parsed = plan.safeParse(edits[0])
  if (!parsed.success || edits.length !== 1)
    throw new BadEdit('Use one edit {id:"start",academic:{kind:"makalah"|"laporan"|"praktikum"|"skripsi"|"proposal",title:"…",citationStyle?}}. Then read_file and fill the sections.')
  if (!unformatted(items))
    throw new BadEdit('The academic starter needs a blank, unformatted document. Keep this file and its contents. Read get_file_guide with topic academic and edit the existing blocks in place.')
  const { kind, title, citationStyle } = parsed.data.academic
  const thesis = kind === 'skripsi' || kind === 'proposal'
  const list: Record<string, unknown>[] = [
    { id: 'page', set: {
      language: 'id-ID', paper: 'A4', top: 40, left: 40, right: 30, bottom: 30,
      footer: { center: '{page}', size: 12, font: 'Times New Roman' }, showNumbers: false, citationStyle: citationStyle ?? 'APA 7',
    } },
    { id: 'styles', set: { names } },
    { id: 'start', set: { style: 'cover', format: { weight: 700, size: 14, after: 28 }, runs: [{ text: kinds[kind].toUpperCase() }] } },
  ]
  function text(id: string, style: string, value: string, format?: Style) {
    list.push({ id, data: { type: 'text', style, runs: [{ text: value }], ...(format && { format }) } })
  }
  const section = (id: string, numbers: 'lowerRoman' | 'decimal') =>
    list.push({ id, data: { type: 'break', kind: 'section', setup: { start: 1, showNumbers: true, numbers } } })
  text('cover-title', 'title', title.toLocaleUpperCase('id-ID'))
  if (!thesis) {
    text('course', 'cover', 'Mata kuliah {{Mata kuliah}}')
    text('lecturer', 'cover', 'Dosen pengampu {{Dosen pengampu}}')
  }
  text('byline', 'cover', 'Disusun oleh', { before: thesis ? 88 : 52, after: 8 })
  text('author', 'cover', '{{Nama mahasiswa}}', { weight: 700 })
  text('student-id', 'cover', 'NIM {{NIM}}')
  text('program', 'cover', 'Program Studi {{Program studi}}', { before: 82, weight: 700 })
  text('faculty', 'cover', 'Fakultas {{Fakultas}}', { weight: 700 })
  text('institution', 'cover', '{{Perguruan tinggi}}', { weight: 700 })
  text('city', 'cover', '{{Kota}}', { before: 12 })
  text('year', 'cover', '{{Tahun}}')
  section('front-matter', 'lowerRoman')
  if (kind === 'skripsi') {
    text('abstract-title', 'heading1', 'ABSTRAK', { numbering: 'none' })
    text('abstract', 'body', '{{Abstrak}}', { first: 0, line: 1 })
    text('keywords', 'body', 'Kata kunci: {{Kata kunci}}', { first: 0, before: 12, align: 'left', line: 1 })
  }
  text('contents-title', 'front', 'DAFTAR ISI')
  list.push({ id: 'contents', data: { type: 'toc', list: 'contents', dots: true, depth: 3 } })
  section('main-text', 'decimal')
  for (const [i, [name, ...parts]] of chapters(kind).entries()) {
    const id = 'bab' + (i + 1)
    text(id, 'heading1', name.toUpperCase())
    if (!parts.length) text(id + '-text', 'body', '{{' + name + '}}')
    for (const [j, part] of parts.entries()) {
      const key = id + '-' + (j + 1)
      text(key, 'heading2', part)
      text(key + '-text', 'body', '{{' + part + '}}')
    }
  }
  text('references-title', 'heading1', 'DAFTAR PUSTAKA', { numbering: 'none' })
  list.push({ id: 'references', data: { type: 'bibliography' } })
  return list
}

// Catch manual copies of generated material, including older reports with
// custom styles such as "Heading 1". No automatic rewrite of someone's text.
export function academicChecks(book: Book, cited: number): Problem[] {
  const out: Problem[] = []
  const heading = (pattern: RegExp) => book.blocks.find(b => b.type === 'text' && pattern.test(words(b).trim()))
  const toc = heading(/^(daftar isi|table of contents)$/i)
  const bibliography = heading(/^(daftar (pustaka|rujukan|referensi)|bibliography|references)$/i)
  const chapter = heading(/^bab\s+([ivxlcdm]+|\d+)\b/i)
  const contents = book.blocks.find(b => b.type === 'toc' && (!b.list || b.list === 'contents'))
  const refs = book.blocks.find(b => b.type === 'bibliography')
  const warn = (id: string, text: string) => out.push({ id, level: 'warning', text })
  if (toc && !contents) warn(toc.id, 'Replace typed contents and page numbers with one toc block and native heading styles.')
  if (toc?.type === 'text' && level(toc.style)) warn(toc.id, 'The contents title will list itself. Use front or title instead of a heading.')
  if (contents && !book.blocks.some(b => b.type === 'text' && level(b.style)))
    warn(contents.id, 'There are no native headings for the contents. Use heading1 and heading2.')
  if (chapter) warn(chapter.id, 'Use heading1 with chapter numbering and remove typed BAB prefixes. Check the chapter order.')
  if (!refs && (cited || (bibliography && (chapter || toc)))) warn(bibliography?.id ?? book.page.id, 'Add a generated bibliography for the cited sources. Verify and link manual entries before replacing them.')
  if (refs && !cited) warn(refs.id, 'The bibliography is empty. Verify sources and add citation runs where you use them. Never invent references.')
  if (contents || chapter || toc) {
    const seen = new Set<string>()
    const once = (id: string, message: string) => {
      if (!seen.has(message)) warn(id, message)
      seen.add(message)
    }
    const body = face(book.styles)
    for (const b of book.blocks) {
      if (b.type !== 'text') continue
      const value = words(b)
      const f = face(book.styles, role(b), b.format)
      const prose = roleNamed(role(b)) === 'body' || !!b.list
      if (prose && b.runs.some(r => !r.code && !r.field && /\u2014/.test(r.text)))
        once(b.id, 'Rewrite em dash separators as natural sentences with a verb. Preserve exact quotations, titles and code.')
      if (prose && (f.font !== body.font || b.runs.some(r => !r.code && r.font && r.font !== body.font)))
        once(b.id, 'Check the paragraph and list fonts against the template. The body font is ' + body.font + '. Keep intentional exceptions.')
      if (level(b.style) && f.numbering !== 'none' && /^\s*\d+(?:\.\d+)+\.?\s+/.test(value))
        once(b.id, 'Remove typed section numbers. This heading is already numbered.')
      if (b.list && (f.align === 'center' || f.align === 'right' || f.first > 0) && role(b) === 'list')
        once(b.id, 'Check list alignment against the reference. Keep each marker in a separate column with wrapped lines under the first word.')
      if (b.list && /^\s*(?:[-•]|\(?\d+[.)]|[a-z][.)])\s+/i.test(value))
        once(b.id, 'Remove the typed list marker. The list supplies its own number or bullet.')
      if (!b.list && roleNamed(role(b)) === 'body') {
        if (/^(?:\t| {3,})\S/.test(value) && f.first > 0)
          once(b.id, 'Remove leading spaces or tabs. The body style indents the first line already.')
        if (/^\s*1[.)]\s.+\n\s*2[.)]\s/.test(value))
          once(b.id, 'Use one paragraph per step with list "number" and style "list".')
        if (value.length >= 100 && body.align === 'justify' && f.align !== body.align)
          once(b.id, 'This paragraph overrides justified body alignment. Check it against the supplied template.')
      }
    }
  }
  return out
}
