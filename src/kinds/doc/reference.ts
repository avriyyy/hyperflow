import { BadEdit, limits, type Items, type Item, type Edit } from '../../work/model'
import { bibliographyFace, contentsFace, face, indents, level, mm, pattern, role, split, unformatted, type DocRun, type Face } from './data'
import { spots } from './fields'
import type { Layout } from './layout'

const inMm = (px: number) => Math.round(px / mm * 100) / 100
// A style summary can hide exceptions (e.g. just the NIM is italic). Keep
// explicit false values, inherited formatting and exact run boundaries.
function typography(f: Face, runs: DocRun[]) {
  let at = 0
  return runs.map(r => {
    const from = at
    at += r.text.length
    return {
      from, to: at, sample: r.text.slice(0, 64), field: r.field,
      font: r.font ?? (r.code ? 'Courier New' : f.font), size: r.size ?? f.size,
      bold: r.bold ?? f.weight >= 700, italic: r.italic ?? f.italic, color: r.color ?? f.color,
      underline: r.underline, strike: r.strike, up: r.up, mark: r.mark, code: r.code,
    }
  })
}
export function inspectFormat(layout: Layout, page?: number, ids?: string[]) {
  const { book, frames } = layout
  if (page && page > layout.count) throw new BadEdit('This document has ' + layout.count + ' pages.')
  const selected = ids && new Set(ids)
  if (ids?.some(id => !layout.ids.has(id))) throw new BadEdit('Use block ids from read_file. Omit ids for the shared styles.')
  const detail = []
  let length = 0
  for (const [i, b] of book.blocks.entries()) {
    const frame = frames[i]
    if (page && (frame.page >= page || frame.last < page - 1) || selected && !selected.has(b.id)) continue
    const boxes = frame.boxes.filter(box => (!page || box.p === page - 1) && (b.type !== 'text' || box.editable))
    const first = boxes[0]
    const pos = {
      id: b.id, type: b.type, page: frame.page + 1, endsOn: frame.last + 1,
      x: first && inMm(first.x), y: first && inMm(first.y),
    }
    const describe = () => {
      if (b.type === 'text') {
        const style = role(b), f = face(book.styles, style, b.format)
        return {
          ...pos, style, headingDepth: level(style) || undefined, lines: boxes.length,
          paragraph: { ...f, ...indents(b, f) }, overrides: b.format,
          list: b.list, level: b.level, start: b.start, marker: pattern(b, f) || undefined,
          fields: spots(b.runs).map(s => ({ name: s.name, from: s.from, to: s.to })),
          runs: typography(f, b.runs),
        }
      }
      if (b.type === 'toc') return { ...pos, paragraph: contentsFace(book.styles), list: b.list ?? 'contents', depth: b.depth ?? 4, dots: !!b.dots, automatic: true }
      if (b.type === 'bibliography') return {
        ...pos, paragraph: bibliographyFace(book, layout.references.entries.length),
        citationStyle: book.page.citationStyle ?? 'APA 7',
        sources: layout.references.entries.map(({ source, marker, url }) => ({ id: source.id, marker, url })),
      }
      if (b.type === 'table') {
        const { rows, ...table } = b
        const body = face(book.styles)
        return { ...table, ...pos, rowCount: rows.length, firstRows: rows.slice(0, 3).map((row, i) => row.map(c => ({
          ...c, align: c.align ?? 'left', runs: typography(!i && b.header ? { ...body, weight: 700 } : body, c.runs),
        }))) }
      }
      return { ...b, ...pos }
    }
    const block = describe()
    length += JSON.stringify(block).length
    if (length > 200000) throw new BadEdit('Ask for fewer paragraph ids or use read_file with one id for a large item.')
    detail.push(block)
  }
  const p = page && layout.pageAt(page - 1)
  return {
    units: 'Positions, margins, tabs and indents in mm. Sizes and before/after in pt. Negative first means hanging. lineHeight overrides line. Positions derived from rendered layout.',
    pages: layout.count, page, printed: page && layout.pageNumber(page - 1),
    setup: p ? { ...p, w: inMm(p.w), h: inMm(p.h), inner: inMm(p.inner) } : undefined, blocks: detail,
  }
}

// Reuse native blocks rather than reconstruct a cover from an average style.
// 'through' is the last cover block explicitly identified by the caller.
export function fromReference(items: Items, source: Items, through: string | undefined, copy: (id: string) => string): Edit[] {
  if (!unformatted(items)) throw new BadEdit('Use a blank, unformatted target. For an existing document use suggest_format or edit only its requested paragraphs.')
  const { page, styles, blocks, sources } = split(source)
  const end = through ? blocks.findIndex(b => b.id === through) : blocks.length - 1
  if (end < 0) throw new BadEdit('Identify the last cover block using analyze_format on page 1.')
  const chosen = blocks.slice(0, end + 1)
  if (through && chosen.slice(0, -1).some(b => b.type === 'break'))
    throw new BadEdit('The selected cover crosses a page or section break. Choose its last block or the first break.')
  const keep: Item[] = [page, styles, ...chosen, ...(through ? [] : sources)]
  if (keep.length + items.size > limits.edits) throw new BadEdit('Use the cover only or copy a smaller template.')
  const kept = new Set(keep.map(b => b.id))
  const edits: Edit[] = [...items.keys()].filter(id => !kept.has(id)).map(id => ({ id, drop: true }))
  for (const { id, ...data } of keep) {
    if (data.type === 'image') data.picture = copy(String(data.picture))
    edits.push({ id, data })
  }
  return edits
}
