import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { arm } from './arm'
import { outside } from './outside'

outside.arm = arm

outside.read = (folder) => {
  const all = readdirSync(folder).filter((f) => /\.(?:hex|elf|bin|uf2)$/.test(f)),
    // The image of an ESP32 is all there is to run, and its .elf is large.
    one = all.find((f) => f.endsWith('.merged.bin'))
  return Object.fromEntries((one ? [one] : all).map((f) => [f, new Uint8Array(readFileSync(join(folder, f)))]))
}
let ready: Promise<unknown> | undefined
outside.emulator = () =>
  (ready ??= (async () => {
    const root = process.env.HYPERFLOW_ESP_EMU
    if (!root) throw new Error('Set HYPERFLOW_ESP_EMU to the esp-emu folder to run this board.')
    const name = 'esp-emu-1.7.0-wasm',
      folder = [root, join(root, 'www/pkg'), join(root, name, name, 'www/pkg')].find((p) => existsSync(join(p, 'esp_emu.js')))
    if (!folder) throw new Error('Set HYPERFLOW_ESP_EMU to the folder containing the WebAssembly build of esp-emu 1.7.0.')
    const api = await import(/* @vite-ignore */ pathToFileURL(join(folder, 'esp_emu.js')).href)
    await api.default({ module_or_path: readFileSync(join(folder, 'esp_emu_bg.wasm')) })
    return api.WasmEmulator
  })())
outside.connect = (port, ears) => {
  const socket = createConnection(port, '127.0.0.1').setNoDelay()
  let failed = false
  socket.on('connect', ears.open)
  socket.on('data', (bytes) => ears.data(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes))
  socket.on('error', () => ((failed = true), ears.closed(true)))
  socket.on('close', () => failed || ears.closed(false))
  return { send: (bytes) => void socket.write(bytes), end: () => void socket.end(), drop: () => void socket.destroy() }
}
