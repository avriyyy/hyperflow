import init, { Model } from '@ironcalc/wasm'
import { applyDelta, batch, different, Engine, type Patch } from './calc'
import type { Items } from '../../work/model'
import type { Values } from './grid'

const items: Items = new Map(),
  engine = new Engine()
let values: Values = new Map()
const ready = init()
self.onmessage = async ({ data }: { data: { patches: Patch[]; more: boolean } }) => {
  try {
    await ready
    applyDelta(items, data.patches)
    if (data.more) return
    const next = engine.run(items, () => Model)
    const result = batch(different(values, next))
    self.postMessage(result, { transfer: result.numeric.map(([, a]) => a.buffer as ArrayBuffer) })
    values = next
  } catch (e) {
    engine.dispose()
    self.postMessage({ error: String(e) })
  }
}
