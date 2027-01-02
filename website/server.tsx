import { renderToString } from 'react-dom/server'
import { plain } from '../src/docs/markdown'
import { docs, listText, pageText, moved } from './docs/library'
import { legal } from './site/legal'
import { products } from './site/product'
import { App } from './routes'

const origin = 'https://hyperflow.ink'
const pages: [string, string, string][] = [
  ['/', 'Hyperflow Beta · One workspace for you and your agent', 'Write documents, design, present, work with data, draw diagrams, simulate circuits and animate in one open source desktop workspace.'],
  ['/agents', 'Agents', 'Choose a local agent and let it work in your editor. Connect an external agent through MCP.'],
  ['/library', 'Library', 'Explore editable templates, illustrations and sounds included with Hyperflow.'],
  ['/download', 'Download Hyperflow Beta', 'Get the Hyperflow beta for Linux, Windows and macOS from GitHub Releases. Compare installer checksums and find setup instructions.'],
  ['/pricing', 'Pricing', 'Hyperflow is free and open source. Explore all seven desktop editors, licensing and optional agent costs.'],
  ['/about', 'About', 'How Hyperflow brings seven editors and your agent together on your computer.'],
  ['/status', 'Website status', 'Check your connection to the Hyperflow website.'],
  ['/support', 'Support', 'Find installation, editor, simulator and agent help or report an issue.'],
  ['/docs', 'Documentation', 'Install Hyperflow, work with templates, connect an agent and learn the seven editors.'],
]
for (const p of products) pages.push(['/' + p.slug, p.name, p.about])
for (const [slug, doc] of legal) pages.push(['/legal/' + slug, doc.title, plain(doc.lead)])
for (const [slug, doc] of docs) pages.push(['/docs/' + slug, doc.title, plain(doc.lead)])
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;').replaceAll('>', '&gt;')
export function generate(script: string, style: string, write: (path: string, value: string) => void) {
  function page(path: string, name: string, description: string) {
    const title = escape(path === '/' ? name : name + ' · Hyperflow')
    const meta = path === '/404' ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${origin}${path}">
<meta property="og:url" content="${origin}${path}">`
    const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${escape(description)}">
${meta}
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${origin}/art/share.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/svg+xml" href="/favicon.svg" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
<link rel="stylesheet" href="/${style}">
<script type="module" src="/${script}"></script>
</head><body><div id="root" data-page="${path}">${renderToString(<App path={path} />)}</div></body></html>`
    write(path === '/' ? 'index.html' : path.slice(1) + '.html', html)
  }
  for (const [path, name, description] of pages) page(path, name, description)
  page('/404', 'Page not found', 'Find a guide or return to the Hyperflow homepage.')
  for (const slug of docs.keys()) write('docs/' + slug + '.md', pageText(slug))
  for (const path of ['docs/llms.txt', 'llms.txt']) write(path, listText(origin))
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(([path]) => `<url><loc>${origin}${path}</loc></url>`).join('\n')}
</urlset>\n`)
  write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`)
  return { count: pages.length, moved }
}
