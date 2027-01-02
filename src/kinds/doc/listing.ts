import { linesOf, type Table as Part } from '../../work/kind'
import { BadEdit, between, limits, newId, run, type Edit, type Items } from '../../work/model'
import { program } from '../../work/program'
import { mm, plain, schema, sectionPage, settings, split, type Block, type Table } from './data'

// Insert → Code, programs from Circuit, clipboard and agent edits all use
// editable document tables. A logical line owns its number and all its wraps.
export function listing(items: Items, input: Part, id: string, at: string, start = 1): Edit[] {
  const { page, blocks } = split(items)
  const section = blocks.slice().reverse().find(b => b.at < at && b.type === 'break' && b.kind === 'section')
  const p = settings(sectionPage(page, section?.type === 'break' ? section : undefined))
  const column = (p.inner / mm - (p.columns - 1) * p.gap) / p.columns
  const lines = linesOf(input.code!)
  const digits = String(start + lines.length - 1).length
  const font = 'Courier New'
  const room = (chars: number, size: number) => chars * size * 0.602 * 25.4 / 72 + 4
  const longest = lines.reduce((max, line) => Math.max(max, plain(line).length), 1)
  const size = [9, 8.5, 8].find(s => room(digits, s) + room(longest, s) <= column) ?? 8
  const side = Math.ceil(room(digits, size) * 10) / 10
  const header = [{ runs: [{ text: input.title, font, size: 9, bold: true }], span: 2 }]
  const edits: Edit[] = []
  let rows: Table['rows'] = [header], length = 0
  const push = () => {
    edits.push({ id, data: {
      type: 'table', program: true, at, header: true, border: '#d5d5dc', headFill: '#eef0f3',
      cellMargins: { top: 0.2, bottom: 0.2, left: 2, right: 2 },
      widths: [side, Math.floor((column - side) * 100) / 100], rows,
    } })
  }
  // Respect both document limits without resetting the line counter.
  const next = blocks.find(b => b.at > at)?.at
  for (const [i, line] of lines.entries()) {
    const row: Table['rows'][number] = [
      { runs: [{ text: String(start + i), font, size, color: '#62616e' }], fill: '#f5f6f8', align: 'right' },
      { runs: line.map(r => ({ ...r, font, size })) },
    ]
    const bytes = JSON.stringify(row).length + 1
    if (rows.length > 1 && (rows.length >= 1000 || length + bytes > limits.item - 2000)) {
      push()
      rows = [header]
      length = 0
      id = newId()
      at = between(at, next)
    }
    rows.push(row)
    length += bytes
  }
  push()
  return edits
}

// Keep inline code, data lists, human annotations and ordinary numbered text
// intact. Remove only a consistent line-number column from an entire listing.
function codeOnly(b: Block) {
  return b.type === 'text' && !b.list && b.runs.every(r => !r.field && !r.reference && !r.citation && !r.equation && !r.link) &&
    (b.style === 'code' || (b.runs.length > 0 && b.runs.every(r => r.code)))
}
function unpack(lines: string[]) {
  const first = lines[0].match(/^ *(\d+)(\t| {2}| |[|:] ?|$)/)
  const start = Number(first?.[1])
  if (!first || !Number.isSafeInteger(start) || !start || lines.length < 3 || lines.every(s => /^ *\d+ *$/.test(s))) return
  const gap = first[2] || '  '
  const source: string[] = []
  for (const [i, line] of lines.entries()) {
    const match = line.match(/^ *(\d+)(.*)$/)
    if (!match || +match[1] !== start + i || (match[2] && !match[2].startsWith(gap))) return
    source.push(match[2].slice(gap.length))
  }
  return { start, text: source.join('\n') }
}
export function listings(items: Items) {
  const found = []
  const { blocks } = split(items)
  const attached = new Set([...items.values()].flatMap(b => typeof b.on === 'string' ? [b.on] : []))
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (b.type !== 'text') continue
    const fenced = /^\s*```([^\n`]*)\n([\s\S]*?)\n```\s*$/.exec(plain(b.runs))
    if (fenced && (b.list || b.runs.some(r => r.link || r.field || r.citation || r.reference || r.equation))) continue
    if (!fenced && !codeOnly(b)) continue
    const from = i
    if (!fenced) while (i + 1 < blocks.length && codeOnly(blocks[i + 1])) i++
    const group = blocks.slice(from, i + 1)
    if (group.length > limits.edits || group.some(v => attached.has(v.id))) continue
    const lines = (fenced?.[2] ?? group.map(v => v.type === 'text' ? plain(v.runs) : '').join('\n')).replace(/\r\n?/g, '\n').split('\n')
    const numbered = fenced ? undefined : unpack(lines)
    if (!numbered && !fenced && lines.length < 2) continue
    const text = numbered?.text ?? lines.join('\n')
    if (!text.trim()) continue
    const before = blocks[from - 1]
    const nearby = before?.type === 'text' && plain(before.runs).match(/\b[\w-]+\.(?:ino|c|cpp|h|py|js|ts|java|sql|sh|rs|go)\b/i)
    const name = (fenced?.[1].trim().split(/\s/)[0] || (nearby && nearby[0]) || 'Code').slice(0, 80)
    found.push({ id: b.id, at: b.at, ids: group.map(v => v.id), name, text, start: numbered?.start ?? 1, numbered: !!numbered, fenced: !!fenced })
  }
  return found
}
export type Listing = ReturnType<typeof listings>[number]

export function formatListing(items: Items, old: Listing, input: Part): Edit[] {
  return [
    ...listing(items, input, old.id, old.at, old.start),
    ...old.ids.slice(1).map(id => ({ id, drop: true as const })),
  ]
}

// Expand the agent shorthand only after ordering, so headings, section margins
// and the following paragraphs may all be part of the same undoable change.
export function programEdits(items: Items, edits: Edit[]): Edit[] {
  const needsCode = edits.some(e => {
    if (!('data' in e)) return false
    const d = e.data
    if (d.type === 'code') return true
    if (d.type !== 'text' || items.has(e.id)) return false
    return d.style === 'code' || (Array.isArray(d.runs) && d.runs.some(r =>
      r?.code || (typeof r?.text === 'string' && r.text.includes('```'))))
  })
  if (!needsCode) return edits
  const fresh = new Set<string>()
  const next = new Map(items)
  for (const [id, item] of run(items, edits).now) {
    if (!item) next.delete(id)
    else if (item.type === 'code') {
      // Reserve its position when a long listing is split across items.
      next.set(id, { id, type: 'text', runs: [], at: item.at })
    } else {
      if (item.type === 'text') {
        const { id: _, at, type, ...fields } = item
        if (!schema.text.safeParse(fields).success) throw new BadEdit('Invalid document paragraph ' + id + '. Check the text runs and paragraph style.')
        if (!items.has(id)) fresh.add(id)
      }
      next.set(id, item)
    }
  }
  const seen = new Set<string>(), repeated = new Set<string>()
  for (const { id } of edits) {
    if (seen.has(id)) repeated.add(id)
    seen.add(id)
  }
  const made = new Map<string, Edit[]>()
  for (const e of edits) {
    if (!('data' in e) || e.data.type !== 'code') continue
    if (repeated.has(e.id)) throw new BadEdit('Use one code edit per listing.')
    const { name, text, at } = e.data
    if (typeof name !== 'string' || !name.trim() || name.length > 80 || typeof text !== 'string' || !text.trim() ||
        text.length > 300000 || typeof at !== 'string' || Object.keys(e.data).some(k => !['name', 'text', 'type', 'at'].includes(k)))
      throw new BadEdit('Use data {type:"code", name:"main.ino", text:"..."} with the original source, without line numbers.')
    made.set(e.id, listing(next, program(name.trim(), text), e.id, at))
  }
  // Compatibility for agents using older instructions. Never merge existing
  // paragraphs or infer code from prose that merely contains an identifier.
  if (fresh.size) {
    for (const group of listings(next)) {
      if (!group.ids.every(id => fresh.has(id) && !repeated.has(id))) continue
      if (!group.numbered && !group.fenced && next.get(group.id)?.style !== 'code' &&
          !/[{}();]|^ *(?:#include|def |import |class |function |const |let )/m.test(group.text)) continue
      made.set(group.id, listing(next, program(group.name, group.text), group.id, group.at, group.start))
      for (const id of group.ids.slice(1)) made.set(id, [])
    }
  }
  return edits.flatMap(e => made.get(e.id) ?? [e])
}
