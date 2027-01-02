import { plain, read, type Doc } from '../../src/docs/markdown'

// The order of the sidebar, of next and previous, and of /docs/llms.txt.
export const groups: [string, string[]][] = [
  ['Get started', ['what-is-hyperflow', 'desktop-app', 'quickstart', 'templates']],
  ['Design', ['canvas-basics', 'layout-and-style', 'text-and-fonts', 'images-and-icons', 'variables', 'components', 'design-with-an-agent', 'design-to-code']],
  ['Slides', ['slides', 'slides-layout', 'slides-present']],
  ['Document', ['document', 'document-academic', 'document-templates', 'document-citations']],
  ['Sheet', ['sheet', 'sheet-formulas', 'sheet-charts']],
  ['Diagram', ['diagram', 'diagram-layout', 'diagram-import']],
  ['Motion', ['motion', 'motion-timeline', 'motion-export']],
  ['Circuit', ['circuits', 'circuit-wiring', 'circuit-simulation']],
  ['Work with agents', ['flowy', 'connect-an-agent', 'recipes-and-rules', 'control-an-agent', 'mcp-tools', 'mcp']],
  ['Import and export', ['paste-code', 'figma', 'export']],
  ['Files and projects', ['files-and-folders', 'brand-and-parts', 'library', 'storage', 'share-and-sync', 'work-together', 'workspaces']],
  ['Settings and help', ['whats-new', 'your-account', 'keyboard-shortcuts', 'troubleshooting', 'alpha-limits']],
]
const files = import.meta.glob<string>('./pages/*.md', { query: '?raw', import: 'default', eager: true })
export const docs = new Map<string, Doc>(
  groups.flatMap(([, slugs]) => slugs.map((slug) => [slug, read(files['./pages/' + slug + '.md'])] as const)),
)
// Addresses of pages that are gone, for links people kept.
export const moved: Record<string, string> = {
  'build-a-prototype': 'design-to-code',
  'customize-a-prototype': 'design-to-code',
  'publish-a-prototype': 'export',
  'share-a-file': 'share-and-sync',
  'command-line': 'connect-an-agent',
  'web-agents': 'connect-an-agent',
  'agents-in-the-app': 'flowy',
}
export const order = [...docs.keys()]
export const groupOf = (slug: string) => groups.find(([, slugs]) => slugs.includes(slug))![0]

export type Entry = { slug: string; id: string; page: string; title: string; text: string }
let entries: Entry[]
// One entry for every heading, with everything that is written below it.
function index() {
  if (entries) return entries
  entries = []
  for (const [slug, doc] of docs) {
    let now: Entry = { slug, id: '', page: doc.title, title: doc.title, text: plain(doc.lead) }
    entries.push(now)
    for (const b of doc.blocks) {
      if (b.type === 'h2' || b.type === 'h3') entries.push((now = { slug, id: b.id, page: doc.title, title: plain(b.text), text: '' }))
      else {
        const more = 'text' in b ? b.text : 'items' in b ? b.items.join(' ') : 'rows' in b ? b.rows.flat().join(' ') : ''
        now.text += ' ' + plain(more)
      }
    }
  }
  return entries
}
export function search(query: string): (Entry & { from: number })[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return index()
    .map((e) => {
      const title = e.title.toLowerCase(),
        text = e.text.toLowerCase(),
        page = e.page.toLowerCase()
      let score = 0
      for (const w of words) {
        const here = (title.startsWith(w) ? 9 : title.includes(w) ? 6 : 0) + (page.includes(w) ? 3 : 0) + (text.includes(w) ? 1 : 0)
        if (!here) return { e, score: 0, from: 0 }
        score += here
      }
      if (!e.id) score += 1
      return { e, score, from: text.indexOf(words[0]) }
    })
    .filter((r) => r.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((r) => ({ ...r.e, from: r.from }))
}

export const pageText = (slug: string) =>
  docs.get(slug)!.source.replace(/^::.*\n?/gm, '').replace(/\[\[(.+?\]?)\]\]/g, '`$1`').replace(/\n{3,}/g, '\n\n') + '\n'
export const listText = (origin: string) =>
  '# Hyperflow\n\n> Local desktop workspace for designs, slides, documents, sheets, diagrams, circuits and motion. Connect installed agents over MCP.\n' +
  groups
    .map(([name, slugs]) => '\n## ' + name + '\n\n' + slugs.map((s) => `- [${docs.get(s)!.title}](${origin}/docs/${s}.md): ${plain(docs.get(s)!.lead)}`).join('\n') + '\n')
    .join('')
