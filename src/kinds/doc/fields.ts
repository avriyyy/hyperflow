import type { Edit } from '../../work/model'
import { level, type Block, type Book, type DocRun } from './data'

// The parts of a document that differ each time, such as the title and the names on a cover. An empty one
// stands in the text as {{Name}}. A filled one is a run that knows its name, so it can be filled again.
const empty = /{{[^\S\n]*([^{}\n]+?)[^\S\n]*}}/g
export const sameName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
export const cleanName = (name: string) => name.replace(/[{}\n\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
export type Spot = { name: string; from: number; to: number; value: string }
export function spots(runs: DocRun[]): Spot[] {
  const out: Spot[] = []
  let at = 0,
    open: Spot | undefined
  for (const r of runs) {
    if (r.field) {
      if (open?.name === r.field) {
        open.to += r.text.length
        open.value += r.text
      } else out.push((open = { name: r.field, from: at, to: at + r.text.length, value: r.text }))
    } else open = undefined
    at += r.text.length
  }
  if (runs.some((r) => r.text.includes('{')))
    for (const m of runs.map((r) => r.text).join('').matchAll(empty)) out.push({ name: m[1], from: m.index, to: m.index + m[0].length, value: '' })
  return out.sort((a, b) => a.from - b.from)
}
// Puts words in the place of others. They look like the first letter there was.
export function putWords(runs: DocRun[], from: number, to: number, text: string, field?: string): DocRun[] {
  const out: DocRun[] = []
  let at = 0,
    done = false
  for (const r of runs) {
    const start = at,
      end = (at += r.text.length)
    const head = r.text.slice(0, Math.max(0, from - start)),
      tail = r.text.slice(Math.max(0, to - start))
    if (head) out.push({ ...r, text: head })
    if (!done && end > from) {
      done = true
      const { field: _, ...look } = r
      if (text) out.push({ ...look, text, ...(field ? { field } : {}) })
    }
    if (tail && end > to) out.push(head && tail === r.text ? r : { ...r, text: tail })
  }
  return out
}
export function fillRuns(runs: DocRun[], values: Map<string, string>) {
  let out = runs
  for (const s of spots(runs).reverse()) {
    const said = values.get(sameName(s.name))
    if (said === undefined || said === s.value) continue
    out = said ? putWords(out, s.from, s.to, said, s.name) : putWords(out, s.from, s.to, '{{' + s.name + '}}')
  }
  return out
}
// Every list of runs of a block, with its place in the item.
const places = (b: Block): [string, DocRun[]][] =>
  b.type === 'text' || b.type === 'footnote' ? [['', b.runs]] : b.type === 'table' && !b.program ? b.rows.flatMap((row, r) => row.map((c, k): [string, DocRun[]] => [r + '/' + k, c.runs])) : []
export type Field = { name: string; value: string; ids: string[] }
const bands = ['header', 'footer', 'firstHeader', 'firstFooter'] as const
export function fieldsOf(book: Book): Field[] {
  const found = new Map<string, Field>()
  const add = (name: string, value: string, id: string) => {
    const f = found.get(sameName(name)) ?? { name, value: '', ids: [] }
    f.value ||= value
    if (!f.ids.includes(id)) f.ids.push(id)
    found.set(sameName(name), f)
  }
  for (const b of book.blocks) {
    for (const [, runs] of places(b)) for (const s of spots(runs)) add(s.name, s.value, b.id)
    if (b.type === 'signature') for (const s of b.signers) for (const v of Object.values(s)) for (const m of v.matchAll(empty)) add(m[1], '', b.id)
  }
  for (const key of bands) for (const v of Object.values(book.page[key] ?? {})) if (typeof v === 'string') for (const m of v.matchAll(empty)) add(m[1], '', book.page.id)
  return [...found.values()]
}
// Text outside of the paragraphs, such as the header, says what the paragraphs say.
export const saying = (fields: Field[]) => {
  const values = new Map(fields.filter((f) => f.value).map((f) => [sameName(f.name), f.value]))
  return (text: string) => (values.size && text.includes('{{') ? text.replace(empty, (all, name) => values.get(sameName(name)) ?? all) : text)
}
export function fillFields(book: Book, said: Record<string, string>, except?: Set<string>): Edit[] {
  const values = new Map(Object.entries(said).map(([k, v]) => [sameName(k), v.replace(/[{}]{2}/g, '').slice(0, 5000)])),
    edits: Edit[] = [],
    inText = new Set<string>()
  for (const b of book.blocks) {
    const lists = places(b)
    for (const [, runs] of lists) for (const s of spots(runs)) inText.add(sameName(s.name))
    if (except?.has(b.id) || !lists.length) continue
    const next = lists.map(([, runs]) => fillRuns(runs, values))
    if (next.every((runs, i) => runs === lists[i][1])) continue
    if (b.type === 'table') {
      let i = 0
      edits.push({ id: b.id, set: { rows: b.rows.map((row) => row.map((c) => ({ ...c, runs: next[i++] }))) } })
    } else edits.push({ id: b.id, set: { runs: next[0] } })
  }
  // A name that is only in the header or below a signature has no run to stay in.
  const put = (v: string) => v.replace(empty, (all, name) => (!inText.has(sameName(name)) && values.get(sameName(name))) || all)
  return [...edits, ...outside(book, put)]
}
// The signatures, the header and the footer are plain text.
function outside(book: Book, put: (text: string) => string) {
  const edits: Edit[] = []
  for (const b of book.blocks)
    if (b.type === 'signature') {
      const signers = b.signers.map((s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, put(v)])))
      if (JSON.stringify(signers) !== JSON.stringify(b.signers)) edits.push({ id: b.id, set: { signers } })
    }
  const set: Record<string, unknown> = {}
  for (const key of bands) {
    const band = book.page[key]
    if (!band) continue
    const next = Object.fromEntries(Object.entries(band).map(([k, v]) => [k, typeof v === 'string' && k !== 'font' ? put(v) : v]))
    if (JSON.stringify(next) !== JSON.stringify(band)) set[key] = next
  }
  if (Object.keys(set).length) edits.push({ id: book.page.id, set })
  return edits
}
export function renameField(book: Book, from: string, to: string): Edit[] {
  const name = cleanName(to)
  if (!name) return []
  const inside = book.blocks.flatMap((b): Edit[] => {
    const lists = places(b)
    const next = lists.map(([, runs]) => {
      let out = runs
      for (const s of spots(runs).reverse())
        if (sameName(s.name) === sameName(from)) out = s.value ? out.map((r) => (r.field === s.name ? { ...r, field: name } : r)) : putWords(out, s.from, s.to, '{{' + name + '}}')
      return out
    })
    if (next.every((runs, i) => runs === lists[i][1])) return []
    let i = 0
    return [{ id: b.id, set: b.type === 'table' ? { rows: b.rows.map((row) => row.map((c) => ({ ...c, runs: next[i++] }))) } : { runs: next[0] } }]
  })
  return [...inside, ...outside(book, (v) => v.replace(empty, (all, n) => (sameName(n) === sameName(from) ? '{{' + name + '}}' : all)))]
}
const filler = /^[\s.…_\-–]*$/
// Words of a paragraph become a field. Dots and lines are an empty one, other words are its value.
export function makeField(runs: DocRun[], from: number, to: number, name: string): DocRun[] {
  const text = runs.map((r) => r.text).join('').slice(from, to)
  if (filler.test(text) || sameName(text) === sameName(name)) return putWords(runs, from, to, '{{' + name + '}}')
  let at = 0
  return runs.flatMap((r) => {
    const start = at
    at += r.text.length
    const a = Math.max(0, from - start), b = Math.min(r.text.length, to - start)
    if (b <= a) return [r]
    return [{ ...r, text: r.text.slice(0, a) }, { ...r, text: r.text.slice(a, b), field: name }, { ...r, text: r.text.slice(b) }].filter((v) => v.text)
  })
}
// What people write where something still has to come: dots after a label, [Name], <<Name>>, or only the
// word "Title" on a line of its own.
const alone = /^(judul( (laporan|makalah|skripsi|proposal|tugas|penelitian|praktikum))?|title|subtitle|sub ?judul|nama( (lengkap|mahasiswa|penulis|kelompok|dosen))?|name|author|nim|npm|nip|nidn|kelas|class|kelompok|tanggal|date|dosen( pengampu| pembimbing)?|mata kuliah|course|company|perusahaan|instansi)$/i
const student = /(?<![\w])(?:[A-Z]\d[A-Z]\d{6}|\d{8,15}|[A-Z]\d{8,10})(?![\w])/
export type Guess = { id: string; from: number; to: number; name: string }
export function guessFields(book: Book): Guess[] {
  const out: Guess[] = [],
    used = new Map(fieldsOf(book).map((f) => [sameName(f.name), 1]))
  const id = /^id\b/i.test(book.page.language ?? '') || book.blocks.some((b) => b.type === 'text' && /\b(nama|judul|dosen|kuliah|universitas)\b/i.test(b.runs.map((r) => r.text).join('')))
  const named = (name: string) => {
    const base = cleanName(name) || (id ? 'Isian' : 'Field'),
      n = (used.get(sameName(base)) ?? 0) + 1
    used.set(sameName(base), n)
    return n > 1 ? base + ' ' + n : base
  }
  let cover = true
  for (const b of book.blocks) {
    if (b.type === 'break' || (b.type === 'text' && level(b.style) && b !== book.blocks[0])) cover = false
    if (b.type !== 'text') continue
    const text = b.runs.map((r) => r.text).join('')
    if (!text.trim() || b.runs.some((r) => r.field || r.citation || r.reference || r.equation) || text.includes('{{')) continue
    const add = (from: number, to: number, name: string) => out.push({ id: b.id, from, to, name: named(name) })
    const start = text.length - text.trimStart().length, end = text.trimEnd().length
    if (alone.test(text.trim())) {
      add(start, end, text.trim())
      continue
    }
    const marks = [...text.matchAll(/\[([^\][\n]{2,60})\]|<<([^<>\n]{2,60})>>|«([^«»\n]{2,60})»|<([\p{L} ]{2,40})>|(?:\.{3,}|…+|_{3,})(?:[\s.…_]*[.…_])?/gu)]
    for (const m of marks) {
      const own = m[1] ?? m[2] ?? m[3] ?? m[4]
      if (own && /^\d+$/.test(own)) continue
      // Three dots after a word only leave something out.
      if (!own && m[0].length < 6 && /[\p{L}\p{N}]\s?$/u.test(text.slice(0, m.index))) continue
      const label = text.slice(0, m.index).split(/[\t|\n]|\s{2,}/).map((v) => v.trim()).filter((v) => /\p{L}/u.test(v)).at(-1)
      add(m.index, m.index + m[0].length, own ?? label?.replace(/\s*[:=]\s*$/, '').split(/\s+/).slice(-4).join(' ') ?? '')
    }
    const number = !marks.length && cover ? student.exec(text) : undefined
    if (number) {
      const before = text.slice(0, number.index), who = /[\p{L}][\p{L}'’. ]+[\p{L}.]/u.exec(before)
      if (who) add(who.index, who.index + who[0].trimEnd().length, id ? 'Nama' : 'Name')
      add(number.index, number.index + number[0].length, id ? 'NIM' : 'ID')
    }
    if (cover && /^(19|20)\d\d$/.test(text.trim())) add(start, end, id ? 'Tahun' : 'Year')
  }
  return out
}
export function applyGuesses(book: Book, list: Guess[]): Edit[] {
  const byId = new Map<string, Guess[]>()
  for (const g of list) byId.set(g.id, [...(byId.get(g.id) ?? []), g])
  return book.blocks.flatMap((b): Edit[] => {
    const own = byId.get(b.id)
    if (!own || b.type !== 'text') return []
    return [{ id: b.id, set: { runs: own.sort((x, y) => y.from - x.from).reduce((runs, g) => makeField(runs, g.from, g.to, g.name), b.runs) } }]
  })
}
