// The pages of the documentation are Markdown files. This reads the part of
// Markdown they use, so a page, its search entries and its copy have one source.
export type Block =
  | { type: 'h2'; text: string; id: string }
  | { type: 'h3'; text: string; id: string }
  | { type: 'p' | 'note'; text: string }
  | { type: 'ul' | 'ol'; items: string[] }
  | { type: 'code'; text: string; lang: string }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'part'; name: string }
export type Doc = { title: string; lead: string; blocks: Block[]; source: string }

export const plain = (text: string) =>
  text
    .replace(/\[\[(.+?\]?)\]\]/g, '$1')
    .replace(/\[(.+?)\]\(.+?\)/g, '$1')
    .replace(/\*\*|`/g, '')
export const anchor = (text: string) =>
  plain(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
const cells = (line: string) =>
  line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim())

export function read(source: string): Doc {
  const lines = source.trim().split('\n')
  const title = lines.shift()!.replace(/^# /, '')
  const blocks: Block[] = []
  const until = (keep: (line: string) => boolean) => {
    const found: string[] = []
    while (lines.length && keep(lines[0])) found.push(lines.shift()!)
    return found
  }
  while (lines.length) {
    const line = lines[0]
    if (!line.trim()) lines.shift()
    else if (/^###? /.test(line)) {
      const text = lines.shift()!.replace(/^#+ /, '')
      blocks.push({ type: line.startsWith('###') ? 'h3' : 'h2', text, id: anchor(text) } as Block)
    } else if (line.startsWith('```')) {
      const lang = lines.shift()!.slice(3)
      const text = until((l) => l !== '```').join('\n')
      lines.shift()
      blocks.push({ type: 'code', text, lang })
    } else if (line.startsWith('|')) {
      const [head, , ...rows] = until((l) => l.startsWith('|')).map(cells)
      blocks.push({ type: 'table', head, rows })
    } else if (line.startsWith('> ')) blocks.push({ type: 'note', text: until((l) => l.startsWith('> ')).map((l) => l.slice(2)).join(' ') })
    else if (line.startsWith('::')) {
      blocks.push({ type: 'part', name: lines.shift()!.slice(2) })
    } else if (/^(- |\d+\. )/.test(line)) {
      const type = line.startsWith('- ') ? 'ul' : 'ol'
      blocks.push({ type, items: until((l) => (type === 'ul' ? /^- / : /^\d+\. /).test(l)).map((l) => l.replace(/^(- |\d+\. )/, '')) })
    } else blocks.push({ type: 'p', text: until((l) => !!l.trim() && !/^(#|- |\d+\. |\||>|```|::)/.test(l)).join(' ') })
  }
  const lead = blocks[0]?.type === 'p' ? (blocks.shift() as { text: string }).text : ''
  return { title, lead, blocks, source: source.trim() }
}
