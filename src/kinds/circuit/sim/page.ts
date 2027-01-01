import { outside } from './outside'
import { thread } from './thread'

// The simulation in a thread of the browser. The emulator of the ESP32 comes with the first circuit that has one.
let ready: Promise<unknown> | undefined
outside.emulator = () =>
  (ready ??= import(/* @vite-ignore */ new URL('/esp-emu/1.7.0/esp_emu.js', location.origin).href).then(async (api) => {
    await api.default({ module_or_path: '/esp-emu/1.7.0/esp_emu_bg.wasm' })
    return api.WasmEmulator
  }))
const take = thread({ post: (t) => postMessage(t), close: () => close() })
onmessage = (e) => void take(e.data)
