// Optional integration test. Requires a built desktop engine and local board cores and simulators.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import assert from 'node:assert/strict'
import { toolText } from './mcp.mjs'

const home = mkdtempSync(join(tmpdir(), 'hf-board-test-'))
const env = { ...process.env, HYPERFLOW_HOME: home, HYPERFLOW_FIRMWARE: join(homedir(), '.cache/hyperflow/firmware') }
const engine = spawn(process.execPath, ['--max-old-space-size=384', 'engine/main.mjs'], { env, stdio: ['pipe','pipe','inherit'] })
try {
  const [line] = await once(createInterface({ input: engine.stdout }), 'line')
  const url = new URL('/mcp', JSON.parse(line).open)
  const { mcpKey } = JSON.parse(readFileSync(join(home, 'run/engine.json')))
  const tool = async (name, args) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + mcpKey },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    })
    const { result } = await r.json()
    assert.ok(result && !result.isError, JSON.stringify(result))
    return JSON.parse(toolText(result))
  }
  const inventory = ['nodemcu-esp8266', 'esp-01', 'wemos-d1-mini', 'bluepill-stm32f103', 'arduino-uno-r4-wifi', 'arduino-nano-esp32']
  let failed = 0
  for (const part of inventory) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(part)) continue
    try {
      const { fileId } = await tool('create_file', { kind: 'circuit', name: part })
      const pin = part.startsWith('bluepill') ? 'PC13' : part === 'esp-01' ? '2' : part.startsWith('arduino') ? 'LED_BUILTIN' : 'D4'
      const port = part === 'arduino-nano-esp32' ? 'Serial0' : part === 'arduino-uno-r4-wifi' ? 'Serial1' : 'Serial'
      const code = `void setup() { ${port}.begin(115200); pinMode(${pin}, OUTPUT); }
void loop() { ${port}.println("HYPERFLOW_SIM_OK"); digitalWrite(${pin}, HIGH); delay(120); digitalWrite(${pin}, LOW); delay(120); }`
      const edits = [
        { id: 'board', data: { type: 'part', part, x: 0, y: 0 } },
        { id: 'sketch', data: { type: 'code', for: 'board', name: 'sketch.ino', text: code } },
      ]
      console.log('START', part)
      await tool('edit_file', { fileId, label: 'Smoke sketch', edits })
      let result
      for (let attempt = 0; attempt < 16; attempt++) {
        result = await tool('run_circuit', { fileId, seconds: 1.5, steps: [] })
        if (!result.pending && (result.ran || !/first build|still compiling/i.test(result.why))) break
      }
      assert.equal(result.ran, true, JSON.stringify(result).slice(0, 2000))
      assert.match(JSON.stringify(result.serial), /HYPERFLOW_SIM_OK/, JSON.stringify(result).slice(-900))
      console.log('PASS SIMULATION', part, result.seconds)
    } catch (error) {
      failed++
      console.log('FAIL', part, error.message)
    }
  }
  if (failed) process.exitCode = 1

} finally {
  const stopped = once(engine, 'exit')
  engine.stdin.end()
  await stopped
  rmSync(home, { recursive: true, force: true })
}
