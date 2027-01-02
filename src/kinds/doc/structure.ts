import { face, level, marker, number, pattern, role, words, type Book } from './data'

export type Target = {
  index: number
  kind: 'heading' | 'image' | 'table' | 'equation'
  depth: number
  title: string
  label: string
  number?: string
  chapter?: boolean
  // This heading begins a new count of the figures in a chapter.
  opens?: boolean
}
export function structure(book: Book) {
  const id = /^id(?:-|$)/i.test(book.page.language ?? '')
  const labels = id
    ? { image: 'Gambar', table: 'Tabel', equation: 'Persamaan' }
    : { image: 'Figure', table: 'Table', equation: 'Equation' }
  const found = new Map<string, Target>()
  const headingCounts: number[] = [], listCounts: number[] = []
  const totals = { image: 0, table: 0, equation: 0 }
  let local = { ...totals }, chapter = 0, appendix = 0, chapterLabel = '1'
  const how = (block: Extract<Book['blocks'][number], { type: 'text' }>) => pattern(block, face(book.styles, role(block), block.format))
  const numbered = book.blocks.some((b) => b.type === 'text' && level(b.style) === 1 && b.style !== 'appendix' && !b.list && how(b))
  for (const [index, block] of book.blocks.entries()) {
    if (block.type === 'text') {
      const depth = level(block.style)
      if (!depth || block.list) continue
      let prefix: string
      if (block.style === 'appendix') {
        prefix = number(++appendix, 'upperLetter') + '.'
        headingCounts.length = 0
        headingCounts[0] = appendix
      } else prefix = marker(block, face(book.styles, role(block), block.format), headingCounts, listCounts)
      const opens = depth === 1 && (block.style === 'appendix' || !numbered || !!how(block))
      if (opens) {
        chapterLabel = block.style === 'appendix' ? number(appendix, 'upperLetter') : String((chapter = block.start ?? chapter + 1))
        local = { image: 0, table: 0, equation: 0 }
      }
      const title = words(block)
      found.set(block.id, { index, kind: 'heading', depth, label: prefix, title, ...(opens ? { opens } : {}) })
    } else if (block.type === 'image' || block.type === 'table' || block.type === 'equation') {
      const kind = block.type, mode = block.captionNumber ?? (kind === 'equation' && block.numbered ? 'document' : 'none')
      const n = mode === 'none' ? undefined : mode === 'chapter' ? chapterLabel + '.' + ++local[kind] : String(++totals[kind])
      const title = block.caption ?? (kind === 'equation' ? block.latex : '')
      found.set(block.id, { index, kind, depth: 1, title, label: n ? labels[kind] + ' ' + n : '', number: n, chapter: mode === 'chapter' })
    }
  }
  return { labels, targets: found }
}
export function targetText(target: Target) {
  return [target.label, target.title].filter(Boolean).join(target.kind === 'heading' ? ' ' : '. ')
}
