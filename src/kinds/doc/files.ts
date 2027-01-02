import type { Format } from '../../work/files'
import type { Run } from '../../work/kind'
import { program } from '../../work/program'
import { listing } from './listing'
import { between, newId, type Items } from '../../work/model'
import { blank, bookReferences, level, plain, split, words, type DocRun } from './data'
import { Layout, estimate } from './layout'
import type { Token } from 'marked'

function inline(tokens: Token[], notes: Set<string>, marks: Partial<Run> = {}): Run[] {
  return tokens.flatMap((t) => {
    const f = { ...marks }
    if (t.type === 'strong') f.bold = true
    if (t.type === 'em') f.italic = true
    if (t.type === 'del') f.strike = true
    if (t.type === 'codespan') f.code = true
    if (t.type === 'link' && /^(https?:|mailto:|#)/.test(t.href)) f.link = t.href
    if (t.type === 'image') notes.add('Image addresses were replaced by alternative text.')
    if (t.type === 'html') notes.add('HTML was kept as plain text.')
    if ('tokens' in t && t.tokens) return inline(t.tokens, notes, f)
    return [{ ...f, text: t.type === 'br' ? '\n' : 'text' in t ? t.text : t.raw }]
  })
}
async function read(bytes: Uint8Array, markdown: boolean) {
  const text = new TextDecoder().decode(bytes).replaceAll('\r\n', '\n'),
    items = blank().slice(0, 2),
    notes = new Set<string>()
  let at = 'a1'
  function add(type: string, fields: object) {
    items.push({ id: newId(), at: (at = between(at)), type, ...fields })
  }
  if (!markdown) for (const line of text.split('\n')) add('text', { runs: line ? [{ text: line }] : [] })
  else {
    const { marked } = await import('marked')
    function visit(tokens: Token[], depth = 0) {
      for (const t of tokens) {
        if (t.type === 'space') continue
        if (t.type === 'hr') add('line', {})
        else if (t.type === 'list')
          for (const li of t.items) {
            add('text', {
              list: li.task ? 'check' : t.ordered ? 'number' : 'bullet',
              level: Math.min(8, depth),
              ...(li.task ? { checked: !!li.checked } : {}),
              runs: inline(
                li.tokens.filter((v: Token) => v.type !== 'list'),
                notes,
              ),
            })
            visit(
              li.tokens.filter((v: Token) => v.type === 'list'),
              depth + 1,
            )
          }
        else if (t.type === 'table') {
          const count = t.header.length
          add('table', {
            header: true,
            widths: Array(count).fill(155 / count),
            rows: [t.header, ...t.rows].map((row) => row.map((c: { tokens: Token[] }) => ({ runs: inline(c.tokens, notes) }))),
          })
        } else if (t.type === 'code') {
          const name = t.lang?.trim().slice(0, 80) || 'Code'
          const list = listing(new Map(), program(name, t.text), newId(), between(at))
          for (const entry of list) if ('data' in entry) {
            at = String(entry.data.at)
            items.push({ ...entry.data, id: entry.id, type: 'table', at })
          }
        } else {
          if (t.type === 'heading' && t.depth > 4) notes.add('Heading levels above four became level four.')
          const style = t.type === 'heading' ? 'heading' + Math.min(4, t.depth) : t.type === 'blockquote' ? 'quote' : undefined
          add('text', { ...(style ? { style } : {}), runs: inline([t], notes) })
        }
      }
    }
    visit(marked.lexer(text))
  }
  if (items.length === 2) add('text', { runs: [] })
  return { items, notes: [...notes] }
}
function write(items: Items, md: boolean) {
  const notes = new Set<string>(), book = split(items),
    { page, styles, blocks } = book, refs = bookReferences(book)
  let layout: Layout | undefined
  if (Object.keys(page).length > 3 || styles.names) notes.add('Page setup and named style definitions are omitted.')
  if ([...items.values()].some((i) => ['comment', 'suggestion'].includes(i.type)))
    notes.add('Comments and suggestions remain in Hyperflow.')
  const escape = (s: string) => s.replace(/[\\*`_[\]~|]/g, '\\$&')
  const cited = (text: string, url?: string) => url ? '[' + escape(text) + '](<' + url + '>)' : escape(text)
  const inline = (runs: DocRun[], markdown = true) =>
    runs
      .map((r) => {
        if (r.reference) {
          const text = (layout ??= new Layout(book, estimate)).referenceText(r.reference)
          return markdown ? escape(text) : text
        }
        if (r.equation) return markdown ? '$' + r.equation + '$' : r.equation
        if (r.citation) return markdown ? refs.inlineParts(r.citation).map(p => cited(p.text, p.url)).join('') : refs.inline(r.citation)
        const plain = r.text.replaceAll('\f', '\n')
        if (!markdown) return plain
        let s = r.code ? '`' + plain + '`' : escape(plain)
        if (r.bold) s = '**' + s + '**'
        if (r.italic) s = '*' + s + '*'
        if (r.strike) s = '~~' + s + '~~'
        if (r.link) s = '[' + s + '](' + r.link + ')'
        if (r.font || r.color || r.size || r.up || r.mark || r.underline)
          notes.add('Markdown omits direct type, color, baseline and underline settings.')
        return s
      })
      .join('')
  const data = blocks
    .map((b) => {
      if (b.type === 'equation') return md ? '$$\n' + b.latex + '\n$$' : b.latex
      if (b.type === 'bibliography') return refs.entries.map((entry) => md ? cited(entry.text, entry.url) : entry.text).join(md ? '\n\n' : '\n')
      if (b.type === 'table' && b.program && b.rows.length > 1 && b.rows.slice(1).every(r => r.length === 2)) {
        const source = b.rows.slice(1).map(row => plain(row[1].runs)).join('\n')
        if (!md) return source
        const name = plain(b.rows[0][0].runs).replace(/[`\r\n]/g, '')
        const ticks = (source.match(/`+/g) ?? []).reduce((n, part) => Math.max(n, part.length), 2)
        const fence = '`'.repeat(ticks + 1)
        return fence + name + '\n' + source + '\n' + fence
      }
      if (!md) {
        notes.add('Plain text keeps only words and line breaks.')
        return b.type === 'text' || b.type === 'footnote' ? inline(b.runs, false) : words(b)
      }
      if (b.type === 'text') {
        const s = inline(b.runs),
          n = level(b.style)
        if (b.format || (b.style && !['body', 'code', 'quote', 'list'].includes(b.style) && !n))
          notes.add('Custom paragraph formatting is simplified.')
        if (n) return '#'.repeat(n) + ' ' + s
        if (b.style === 'quote') return '> ' + s.replaceAll('\n', '\n> ')
        if (b.style === 'code') return '```\n' + words(b) + '\n```'
        if (b.list)
          return (
            '    '.repeat(b.level ?? 0) +
            (b.list === 'number' ? '1. ' : b.list === 'check' ? (b.checked ? '- [x] ' : '- [ ] ') : '- ') +
            s
          )
        return s.replace(/^(#{1,6}|>|[-+]) /, '\\$1 ')
      }
      if (b.type === 'table') {
        notes.add('Tables use the first row as a header without widths, merges, fills or borders.')
        const rows = b.rows.map((row) => '| ' + row.map((c) => inline(c.runs)).join(' | ') + ' |')
        rows.splice(1, 0, '| ' + b.widths.map(() => '---').join(' | ') + ' |')
        return rows.join('\n')
      }
      if (b.type === 'line') return '---'
      notes.add('A ' + b.type + ' became plain text without layout or embedded media.')
      return words(b)
    })
    .join(md ? '\n\n' : '\n')
  return { data, notes: [...notes] }
}
export const formats: Format[] = [
  {
    ext: 'docx',
    title: 'Word',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    write: async (i, w) => (await import('./write')).writeWord(i, w),
    read: async (b, r) => (await import('./read')).readWord(b, r),
  },
  {
    // Read only. Pages are saved as a PDF by work/pdf.ts, in the browser.
    ext: 'pdf',
    title: 'PDF',
    mime: 'application/pdf',
    read: async (b, r) => (await import('./pdf')).readPdf(b, r),
  },
  ...['md', 'txt'].map((ext) => ({
    ext,
    title: ext === 'md' ? 'Markdown' : 'Plain text',
    mime: ext === 'md' ? 'text/markdown' : 'text/plain',
    read: async (b: Uint8Array) => read(b, ext === 'md'),
    write: async (i: Items) => write(i, ext === 'md'),
  })),
]
