// Verify the exact pages and media that will reach the static server.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const site = import.meta.dirname
const out = join(site, 'dist')
const host = 'https://hyperflow.ink'
const read = path => readFileSync(join(out, path), 'utf8')
const paths = readdirSync(out, { recursive: true }).map(p => p.replaceAll('\\', '/'))
const files = new Set(paths.filter(p => statSync(join(out, p)).isFile()))
const pages = paths.filter(p => p.endsWith('.html'))
const sitemap = read('sitemap.xml')
const broken = new Set()
const errors = (file, value) => broken.add(file + ' → ' + value)
const seen = new Set()
const ids = new Map()
const index = new Set()
for (const p of pages) {
  const html = read(p)
  const route = p === 'index.html' ? '/' : '/' + p.slice(0, -5)
  index.add(route)
  if (!html.includes('<h1') || !html.includes('<title>')) errors(p, 'missing heading or title')
  if (p !== '404.html') {
    if (!html.includes(`rel="canonical" href="${host}${route}"`)) errors(p, 'canonical URL')
    if (!sitemap.includes(`<loc>${host}${route}</loc>`)) errors(p, 'missing from sitemap')
  }
  if (/mcp\.hyperflow\.ink|\/api\/auth|href="\/app[/"?#]|{{MCP_URL}}|\?v=undefined/i.test(html)) errors(p, 'stale connection or media URL')
  if (!html.includes('rel="icon" type="image/svg+xml" href="/favicon.svg"')) errors(p, 'missing favicon')
  if (p.startsWith('docs/') && !files.has(p.slice(0, -5) + '.md')) errors(p, 'no Markdown copy')
  ids.set(p, new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])))
}
for (const p of pages) {
  const html = read(p)
  const route = p === 'index.html' ? '/' : '/' + p.slice(0, -5)
  for (const [, ref] of html.matchAll(/(?:\s|^)(?:href|src|poster)="([^"]*)"/g)) {
    const link = new URL(ref.replaceAll('&amp;', '&'), host + route)
    if (link.origin !== host) continue
    const target = decodeURIComponent(link.pathname)
    seen.add(target)
    const file = target === '/' ? 'index.html' : index.has(target) ? target.slice(1) + '.html' : target.slice(1)
    if (!files.has(file)) errors(p, target)
    else if (link.hash && !ids.get(file)?.has(decodeURIComponent(link.hash.slice(1)))) errors(p, ref)
  }
}
for (const route of index)
  if (route !== '/404' && !seen.has(route)) errors('No incoming link', route)
// A new guide must be reachable from the docs home and Markdown catalog.
const guides = readdirSync(join(site, 'docs/pages')).filter(name => name.endsWith('.md'))
const catalog = read('docs/llms.txt')
const home = read('docs.html')
for (const name of guides) {
  const route = '/docs/' + name.slice(0, -3)
  if (!index.has(route) || !home.includes('href="' + route + '"')) errors('Missing guide', route)
  if (!catalog.includes('(' + host + route + '.md)')) errors('Missing Markdown guide', route)
}
for (const editor of ['Design', 'Slides', 'Document', 'Sheet', 'Diagram', 'Motion', 'Circuit']) {
  if (!catalog.includes('\n## ' + editor + '\n')) errors('Missing editor section', editor)
}
for (const key of ['circuit', 'circuit-2x']) {
  for (const type of ['mp4', 'webp']) {
    const file = `films/${key}.${type}`
    if (!files.has(file) || statSync(join(out, file)).size < 1024) errors('Circuit film', file)
  }
}
const templates = JSON.parse(readFileSync(join(site, '../src/library/cards.json')))
for (const c of templates) {
  if (!files.has(`library/templates/${c.id}.webp`)) errors('Missing thumbnail', c.id)
}
const release = JSON.parse(readFileSync(join(site, 'release.json')))
assert.equal(new Set(release.files.map(f => f.url)).size, 6)
const download = read('download.html')
for (const f of release.files) {
  if (!f.url.startsWith(`https://github.com/avriyyy/hyperflow/releases/download/v${release.version}/`)) errors('release', f.url)
  if (!download.includes(f.sha256) || !/^[a-f0-9]{64}$/.test(f.sha256)) errors('checksum', f.url)
}
assert.equal(new Set(release.files.filter(f => f.os === 'mac').map(f => f.arch)).size, 2)
assert(!paths.some(p => /(^|\/)(\.env.*|.*\.sqlite.*|.*\.map|Dockerfile|package\.json)$/.test(p)), 'Private or build file found in web output')
assert.equal(broken.size, 0, [...broken].join('\n'))
console.log(`Checked ${pages.length} HTML pages, ${seen.size} linked paths, ${templates.length} thumbnails and all six installers.`)
