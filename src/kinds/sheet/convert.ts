import init, { Model } from '@ironcalc/wasm'
import { Engine } from './calc'
import { read, write } from './convert-data'
self.onmessage = async ({ data: { data, ext } }) => {
  try {
    if (data instanceof Uint8Array) self.postMessage(read(data, ext))
    else {
      await init()
      const engine = new Engine()
      self.postMessage(
        write(
          data,
          ext,
          engine.run(data, () => Model),
        ),
      )
      engine.dispose()
    }
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
