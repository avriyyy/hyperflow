// Puts together what the desktop app ships beside its window: the built server, what it imports,
// and a Node to run it.   node desktop/pack.mjs <where to> [folder with dist]
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { rolldown } from 'rolldown'

const root = resolve(import.meta.dirname, '..'),
  to = resolve(process.argv[2] ?? join(root, 'desktop/engine')),
  from = resolve(process.argv[3] ?? root)
if (!existsSync(join(from, 'dist/server/server.js'))) throw Error('Build first: npm run build')
rmSync(join(to, 'app'), { recursive: true, force: true })
const app = join(to, 'app')
mkdirSync(app, { recursive: true })
for (const f of ['package.json', 'NOTICE', 'LICENSE', 'engine', 'scripts/alive.mjs']) cpSync(join(root, f), join(app, f), { recursive: true })
// The site is on the web: its pictures stay there, and its films but the one of the first steps.
const site = /^client\/(email(\/|$)|art\/share\.png|films\/(?!first-steps\.))/
const inside = join(from, 'dist/client')
cpSync(inside, join(app, 'dist/client'), { recursive: true, filter: (f) => !site.test('client/' + f.slice(inside.length + 1).replaceAll('\\', '/')) && !f.endsWith('.map') })

// Everything the server imports becomes part of it, without what it never calls. Two stay packages:
// sharp is a program for each system, and the one that calculates sheets reads its own file.
const outside = /^sharp$/
const used = new Set()
async function bundle(input, dir, more = []) {
  const all = await rolldown({
    input,
    cwd: root,
    platform: 'node',
    external: [outside, /^node:/, ...more],
    resolve: { conditionNames: ['node', 'import', 'default'] },
    transform: { define: { 'process.env.NODE_ENV': '"production"' } },
    onLog: (level, log) => level === 'warn' && !/EVAL|CIRCULAR|DIRECTIVE|IMPORT_IS_UNDEFINED/.test(log.code ?? '') && console.warn(log.code, String(log.message).slice(0, 200)),
  })
  const { output } = await all.write({ dir, format: 'esm', minify: true, entryFileNames: '[name].' + (dir === app ? 'mjs' : 'js'), chunkFileNames: 'assets/[name]-[hash].js' })
  await all.close()
  for (const c of output)
    for (const id of c.moduleIds ?? []) {
      const at = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll('\\', '/'))
      if (at) used.add(at[1])
    }
}
await bundle({ server: join(from, 'dist/server/server.js') }, join(app, 'dist/server'))
cpSync(join(from, 'dist/sim'), join(app, 'dist/sim'), { recursive: true })
await bundle({ server: join(root, 'server.mjs') }, app, [/dist\/server\/server\.js$/])

// Their authors are named with the words of their licenses.
const legal = [...used].sort().map((dir) => {
  const { name, version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const texts = readdirSync(dir).filter((f) => /^(licen[cs]e|notice|copying)/i.test(f) && statSync(join(dir, f)).isFile())
  return `${name} ${version} (${typeof license === 'string' ? license : 'see below'})\n\n` + texts.map((f) => readFileSync(join(dir, f), 'utf8').trim()).join('\n\n')
})
writeFileSync(join(app, 'LICENSES.txt'), legal.join('\n\n' + '-'.repeat(60) + '\n\n') + '\n')

const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))
const done = new Set()
const useless = /\.(map|d\.[mc]?ts|flow|md|markdown|ts|tsx)$|\/(\.github|docs?|tests?|__tests__|examples?|benchmarks?)$/i
function take(name, near) {
  let at = near
  while (!existsSync(join(at, 'node_modules', name, 'package.json'))) {
    if (at === dirname(at) || !at.startsWith(root)) return false
    at = dirname(at)
  }
  const dir = join(at, 'node_modules', name)
  if (done.has(dir)) return true
  done.add(dir)
  const goal = join(app, dir.slice(root.length + 1))
  cpSync(dir, goal, {
    recursive: true,
    filter: (f) => f === dir || (!f.slice(dir.length).includes('node_modules') && (!useless.test(f.replaceAll('\\', '/')) || /licen[cs]e|notice|copying/i.test(f))),
  })
  const about = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  for (const d of Object.keys({ ...about.dependencies, ...about.optionalDependencies })) if (!take(d, dir) && !about.optionalDependencies?.[d]) console.warn('missing', d, 'of', name)
  for (const d of Object.keys(about.peerDependencies ?? {})) if (!about.peerDependenciesMeta?.[d]?.optional) take(d, dir)
  return true
}
for (const name of ['sharp', '@ironcalc/wasm']) if (!take(name, root)) throw Error(name + ' is missing')

const node = join(to, process.platform === 'win32' ? 'node.exe' : 'node')
rmSync(node, { force: true })
copyFileSync(realpathSync(process.execPath), node)
chmodSync(node, 0o755)
const size = (dir) => files(dir).reduce((n, f) => n + statSync(f).size, 0)
const mb = (n) => (n / 1e6).toFixed(1) + ' MB'
console.log(`${used.size} packages in one, ${done.size} beside it ${mb(size(join(app, 'node_modules')))}, app ${mb(size(join(app, 'dist')))}, Node ${mb(statSync(node).size)}`)
const heavy = [...done].map((d) => [size(join(app, d.slice(root.length + 1))), d.slice(root.length + 14)]).sort((a, b) => b[0] - a[0])
console.log(heavy.slice(0, 12).map(([n, d]) => d + ' ' + mb(n)).join(', '))
