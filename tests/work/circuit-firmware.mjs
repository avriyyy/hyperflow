import { homedir } from 'node:os'
import './ts.mjs'
import assert from 'node:assert/strict'
import { access, mkdir, readdir, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const cache = join(homedir(), '.cache', 'hf-circuits')
const root = join(cache, 'work/firmware')
const builds = join(cache, 'build/firmware-test')
const user = join(cache, 'user')
process.env.HYPERFLOW_FIRMWARE = root
process.env.ARDUINO_DIRECTORIES_USER = user
await Promise.all([root, builds, user].map((folder) => mkdir(folder, { recursive: true })))
for (const [name, target] of [['build', builds], ['user', user]])
  await symlink(target, join(root, name), 'dir').catch((e) => { if (e.code !== 'EEXIST') throw e })

const { toolchainEnv } = await import('../../src/server/host-env.ts')
const { build, needs } = await import('../../src/server/firmware.ts')
const { compilerTroubles, buildFailure } = await import('../../src/server/firmware-words.ts')
const fqbn = 'arduino:avr:uno'

const env = { APPDIR: '/mounted', APPIMAGE: '/Hyperflow.AppImage', PATH: '/mounted/usr/bin:/usr/bin', PYTHONHOME: '/mounted/usr/', PYTHONPATH: '/mounted/lib:', LD_LIBRARY_PATH: '/mounted/lib:/local/lib' }
if (process.platform === 'linux') {
  assert.deepEqual(toolchainEnv(env), { APPDIR: env.APPDIR, APPIMAGE: env.APPIMAGE, PATH: '/usr/bin', LD_LIBRARY_PATH: '/local/lib' })
  assert.equal(toolchainEnv({ PYTHONHOME: '/custom' }).PYTHONHOME, '/custom')
}
const failure = buildFailure("sketch.ino:165: warning: truncated\nFatal Python error: Failed to import encodings module\nexit status 1")
assert.equal(failure.level, 'error')
assert.match(failure.text, /encodings/)
const espLog = [
  "C:\\sketch\\sketch.ino:4:3: error: 'ledcSetup' was not declared in this scope",
  "C:\\sketch\\sketch.ino:5:3: error: 'ledcAttachPin' was not declared in this scope",
  "/sketch/sketch.ino:6:19: error: too many arguments to function 'hw_timer_t* timerBegin(uint32_t)'",
  "/sketch/sketch.ino:7:25: error: invalid conversion from 'void (*)(const uint8_t*, const uint8_t*, int)' to 'esp_now_recv_cb_t'",
  "/sketch/sketch.ino:7:25: note: initializing argument 1 of 'esp_err_t esp_now_register_recv_cb(esp_now_recv_cb_t)'",
  "/sketch/sketch.ino:8:16: error: 'Serial1' was not declared in this scope",
  "/sketch/sketch.ino:9:12: error: 'analogWrite' was not declared in this scope",
  "/sketch/sketch.ino:10:15: error: cannot convert 'String' to 'const char*'",
  "/tool/ld: /core/core.a(main.cpp.o):(.text.loopTask+0xc): undefined reference to `loop()'",
  "collect2: error: ld returned 1 exit status",
].join('\n')
const aliases = new Map([['sketch.ino', 'main.ino']])
const esp = compilerTroubles(espLog, aliases, '')
assert.equal(esp.length, 9)
assert.deepEqual([esp[0].file, esp[0].line, esp[0].column], ['main.ino', 4, 3])
for (const [i, clue] of ['ledcAttach(', 'ledcAttach(', 'timerBegin(frequency)', 'esp_now_recv_info_t', 'Serial', 'PWM', 'c_str()', 'void loop()'].entries()) {
  assert(esp[i].hint?.includes(clue), JSON.stringify(esp[i]))
  assert(esp[i].from)
}
console.log('ESP32 diagnostics map back to the sketch, offer core 3 fixes and omit notes')

const beginner = compilerTroubles([
  "/sketch/sketch.ino:2:8: error: expected ';' before '}' token",
  "/sketch/sketch.ino:3:5: error: 'digitalwrite' was not declared in this scope",
  "/sketch/sketch.ino:4:6: error: 'countr' was not declared in this scope",
  "/sketch/sketch.ino:5:7: warning: suggest parentheses around assignment used as truth value [-Wparentheses]",
  "/sketch/sketch.ino:6:1: fatal error: Unknown.h: No such file or directory",
  "/sketch/sketch.ino:7:1: error: expected '}' at end of input",
  "/tool/ld: /core/core.a(main.cpp.o): undefined reference to `setup'",
  "/tool/ld: region `text' overflowed by 20 bytes",
].join('\n'), aliases, 'int counter;')
for (const [i, clue] of ['semicolon', 'digitalWrite', 'counter', '==', 'header spelling', 'brace', 'void setup()', 'less memory'].entries())
  assert(beginner[i].hint?.includes(clue), JSON.stringify(beginner[i]))
assert.equal(beginner[3].level, 'warning')
console.log('GCC and linker messages explain common mistakes and retain the original wording')

assert.deepEqual(await needs(fqbn, 'avr', true), [])
const key = 'uno-test-' + randomUUID()
try {
  const sketch = { key, fqbn, simulate: true, files: [
    { name: 'main.ino', text: '#include "led.h"\nvoid setup() { pinMode(led, OUTPUT); }\nvoid loop() { digitalWrite(led, HIGH); }\n' },
    { name: 'led.h', text: 'const int led = 13;\n' },
  ] }
  const first = await build(sketch)
  assert(first.ok, first.log)
  assert(first.fresh && first.flash.used > 0 && first.ram.used > 0)
  assert.equal(first.flash.max, 32256)
  assert.equal(first.ram.max, 2048)
  await Promise.all(['hex', 'elf'].map((suffix) => access(join(first.program.folder, 'sketch.ino.' + suffix))))
  console.log(`Uno firmware compiled in ${first.ms} ms with HEX, ELF and memory sizes`)

  const start = performance.now()
  const again = await build({ ...sketch, files: [...sketch.files].reverse() })
  const elapsed = performance.now() - start
  assert(again.ok && !again.fresh, again.log)
  assert.deepEqual(again.program, first.program)
  assert(elapsed < 50, `Cache hit took ${elapsed.toFixed(1)} ms`)
  console.log(`The unchanged Uno build returned in ${elapsed.toFixed(1)} ms`)

  const installed = (await readdir(join(user, 'libraries')).catch(() => [])).some((name) => name.toLowerCase() === 'tm1637')
  const steps = []
  const withLibrary = await build({ ...sketch, libraries: ['TM1637@1.2.0'], say: (step) => steps.push(step.text), files: [
    { name: 'main.ino', text: '#include <TM1637Display.h>\nTM1637Display display(2, 3);\nvoid setup() { display.setBrightness(5); display.showNumberDec(1234); }\nvoid loop() {}\n' },
  ] })
  assert(withLibrary.ok, withLibrary.log)
  assert(withLibrary.libraries.some(({ name, version }) => name === 'TM1637' && version === '1.2.0'), withLibrary.log)
  if (!installed) assert(steps.some((text) => text.includes('Getting TM1637@1.2.0')))
  assert.deepEqual(await readdir(join(builds, key, 'sketch')), ['sketch.ino'])
  console.log(`TM1637 1.2.0 ${installed ? 'was reused' : 'was fetched'}, the sketch compiled in ${withLibrary.ms} ms, and the old header was removed`)
} finally {
  await rm(join(builds, key), { recursive: true, force: true })
}
