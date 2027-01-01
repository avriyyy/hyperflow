// Makes the simulation of circuits one file: dist/sim/sim.mjs. The engine runs it in a thread.
import { rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { rolldown } from 'rolldown'

const root = resolve(import.meta.dirname, '..'),
  dir = join(root, 'dist/sim')
rmSync(dir, { recursive: true, force: true })
const all = await rolldown({ input: { sim: join(root, 'src/kinds/circuit/sim/worker.ts') }, cwd: root, platform: 'node', external: [/^node:/] })
await all.write({ dir, format: 'esm', minify: true, entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' })
await all.close()
console.log('Simulation of circuits:', (statSync(join(dir, 'sim.mjs')).size / 1e3).toFixed(0) + ' KB')
