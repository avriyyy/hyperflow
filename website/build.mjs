import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import tailwindcss from '@tailwindcss/vite'

const site = import.meta.dirname
const media = join(site, 'media')
const films = join(media, 'films')
const outDir = join(site, 'dist')
const ssr = join(site, '.ssr')
// Seed both renders with the same count. Offline builds still produce the full site.
const stars = await fetch('https://api.github.com/repos/avriyyy/hyperflow/stargazers/count', {
  signal: AbortSignal.timeout(4000),
}).then(res => res.ok ? res.json() : null).then(data =>
  Number.isSafeInteger(data?.count) && data.count >= 0 ? data.count : null
).catch(() => null)
const marks = {}
for (const file of readdirSync(films).filter(f => f.endsWith('.mp4')).sort()) {
  const stem = file.slice(0, -4)
  const hash = createHash('sha256')
  for (const ext of ['.mp4', '.webp']) hash.update(readFileSync(join(films, stem + ext)))
  marks[stem] = hash.digest('hex').slice(0, 12)
}
const base = {
  configFile: false,
  root: resolve(site, '..'),
  publicDir: 'public',

  define: { __FILMS__: JSON.stringify(marks), __GITHUB_STARS__: JSON.stringify(stars) },
  logLevel: 'warn',
}
await build({
  ...base,
  plugins: [tailwindcss()],
  build: {
    outDir, emptyOutDir: true, copyPublicDir: false, cssCodeSplit: false,
    rolldownOptions: { input: join(site, 'client.tsx') },
    manifest: true,
  },
})
await build({
  ...base,
  ssr: { noExternal: ['gsap'] },
  build: { ssr: join(site, 'server.tsx'), outDir: ssr, copyPublicDir: false, emptyOutDir: true, rolldownOptions: { output: { entryFileNames: 'render.mjs' } } },
})
const manifest = Object.values(JSON.parse(readFileSync(join(outDir, '.vite/manifest.json'))))
const script = manifest.find(it => it.isEntry).file
const style = manifest.find(it => it.file.endsWith('.css')).file
const { generate } = await import(pathToFileURL(join(ssr, 'render.mjs')))
const allowed = new Set()
function write(file, content) {
  if (file.endsWith('.html')) {
    for (const [, body] of content.matchAll(/<script>([\s\S]*?)<\/script>/g))
      allowed.add(`'sha256-${createHash('sha256').update(body).digest('base64')}'`)
  }
  const path = join(outDir, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
const { count, moved } = generate(script, style, write)
write('github-stars.json', JSON.stringify({ count: stars }) + '\n')
const policy = `default-src 'self'; script-src 'self' ${[...allowed].join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
writeFileSync(join(ssr, 'policy.conf'), `add_header Content-Security-Policy "${policy}" always;\n`)
const redirects = Object.entries(moved).flatMap(([from, to]) => ['', '.md'].map(ext => `location = /docs/${from}${ext} { return 301 /docs/${to}${ext}; }`))
writeFileSync(join(ssr, 'redirects.conf'), redirects.join('\n') + '\n')
for (const dir of ['agents', 'art', 'flow', 'library']) cpSync(join(site, '../public', dir), join(outDir, dir), { recursive: true })
cpSync(media, outDir, { recursive: true })
console.log(`Built ${count} public pages plus guides, posters and ${Object.keys(marks).length} films.`)
