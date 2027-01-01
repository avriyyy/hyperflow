// Lets node read the TypeScript of the app: import this first, then import() it.
import { globSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
export const swap = {}
const mime = { ttf: 'font/ttf', png: 'image/png' }
// What Vite makes of pictures, fonts and data that are imported.
function asset(name, parent) {
  const [path, how] = name.split('?'),
    ext = path.split('.').pop()
  if (how === 'url') return JSON.stringify(path)
  const bytes = readFileSync(new URL(path, parent))
  if (ext === 'json') return bytes.toString()
  return JSON.stringify(how === 'raw' ? bytes.toString() : 'data:' + mime[ext] + ';base64,' + bytes.toString('base64'))
}
const globbed = /import\.meta\.glob(?:<[^(]*>)?\s*\(\s*'([^']+)',\s*\{[^}]*import: 'default'[^}]*\}\s*\)/g
registerHooks({
  // What Vite makes of a pattern: a function for every file that fits.
  load(url, context, next) {
    const it = next(url, context)
    if (!/\/src\/.*\.ts$/.test(url) || !String(it.source).includes('import.meta.glob')) return it
    const list = (_, pattern) => '{' + globSync(new URL(pattern, url).pathname).map((f) => JSON.stringify(pattern.slice(0, pattern.indexOf('*')) + f.slice(new URL(pattern.slice(0, pattern.indexOf('*')), url).pathname.length)) + ':()=>import(' + JSON.stringify('file://' + f) + ').then((m)=>m.default)').join() + '}'
    return { ...it, source: String(it.source).replace(globbed, list) }
  },
  resolve: (name, context, next) => {
    const ours = !(context.parentURL || '').includes('node_modules')
    if (Object.hasOwn(swap, name)) return { url: swap[name], shortCircuit: true }
    if (ours && /^\./.test(name) && /\.(json$|ttf|png)/.test(name))
      return { url: 'data:text/javascript;base64,' + Buffer.from('export default ' + asset(name, context.parentURL)).toString('base64'), shortCircuit: true }
    return next(ours && /^(\.\.?\/)+([\w-]+\/)*[\w-]+$/.test(name) ? name + '.ts' : name, context)
  },
})
// The simulation reads what the tests built from disk, as in the engine.
await import('../../src/kinds/circuit/sim/node.ts')
