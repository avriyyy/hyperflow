import { toolchainEnv } from './host-env'
import type { ChipKind } from '../kinds/circuit/kit'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { constants, homedir, setPriority } from 'node:os'
import { constants as fs } from 'node:fs'
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import { buildFailure, compilerTroubles, missingHeader } from './firmware-words'

export type Say = (step: { text: string; share?: number }) => void
export type Trouble = { file: string; line: number; column: number; level: 'error' | 'warning'; text: string; hint?: string; from?: string }
type Library = { name: string; version: string }
type Good = { program: { folder: string; fqbn: string }; flash: { used: number; max: number }; ram: { used: number; max: number }; libraries: Library[] }
export type Built = { log: string; ms: number; troubles: Trouble[] } & ({ ok: true; fresh: boolean } & Good | { ok: false })
export type Need = { id: string; name: string; bytes?: number; why: string }

const home = homedir()
const windows = process.platform === 'win32'
const mac = process.platform === 'darwin'
const local = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local')
const root = resolve(process.env.HYPERFLOW_FIRMWARE || (windows ? join(local, 'Hyperflow', 'Cache', 'firmware')
  : mac ? join(home, 'Library', 'Caches', 'Hyperflow', 'firmware') : join(process.env.XDG_CACHE_HOME || join(home, '.cache'), 'hyperflow', 'firmware')))
const data = resolve(process.env.ARDUINO_DIRECTORIES_DATA || (windows ? join(local, 'Arduino15') : mac ? join(home, 'Library', 'Arduino15') : join(home, '.arduino15')))
const user = join(root, 'user')
const standardBook = join(home, windows || mac ? 'Documents/Arduino' : 'Arduino')
const config = join(root, 'arduino-cli.yaml')
const cliVersion = '1.5.1'
const emuVersion = '1.7.0'
const renodeVersion = '1.17.1'
const cliName = windows ? 'arduino-cli.exe' : 'arduino-cli'
const ownCli = join(root, 'cli-' + cliVersion, cliName)
const ownEmu = join(root, 'esp-emu-' + emuVersion)
const ownRenode = join(root, 'renode-' + renodeVersion, 'renode')
const esp8266Index = 'https://arduino.esp8266.com/stable/package_esp8266com_index.json'
const stmIndex = 'https://raw.githubusercontent.com/stm32duino/BoardManagerFiles/main/package_stmicroelectronics_index.json'
const espIndex = 'https://espressif.github.io/arduino-esp32/package_esp32_index.json'
const digistumpIndex = 'https://raw.githubusercontent.com/ArminJo/DigistumpArduino/master/package_digistump_index.json'
const picoIndex = 'https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json'
const boardId = (fqbn: string) => fqbn.split(':').slice(0, 2).join(':')
const espBoard = (fqbn: string) => /^(esp32|arduino):esp32:/.test(fqbn)
const indexArgs = (core: string) => core === 'esp32:esp32' ? ['--additional-urls', espIndex]
  : core === 'rp2040:rp2040' ? ['--additional-urls', picoIndex]
    : core === 'digistump:avr' ? ['--additional-urls', digistumpIndex]
      : core === 'STMicroelectronics:stm32' ? ['--additional-urls', stmIndex]
        : core === 'esp8266:esp8266' ? ['--additional-urls', esp8266Index] : []
const exists = (path: string, mode?: number) => access(path, mode).then(() => true, () => false)
const dirs = (path: string) => readdir(path, { withFileTypes: true }).catch((e: NodeJS.ErrnoException) => {
  if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(e.code ?? '')) return []
  throw e
})
const jsonFile = async <T>(path: string): Promise<T | undefined> => {
  try { return JSON.parse(await readFile(path, 'utf8')) as T } catch (e) {
    if (e instanceof SyntaxError || (e as NodeJS.ErrnoException).code === 'ENOENT') return
    throw e
  }
}

async function cli() {
  const ide = windows ? [local + '/Programs/Arduino IDE', process.env.ProgramFiles && join(process.env.ProgramFiles, 'Arduino IDE')]
    : mac ? ['/Applications/Arduino IDE.app/Contents', join(home, 'Applications/Arduino IDE.app/Contents')]
    : ['/opt/arduino-ide', '/usr/lib/arduino-ide', '/usr/share/arduino-ide', '/app/arduino-ide']
  const paths = [...(process.env.PATH ?? '').split(delimiter), join(home, '.local/bin'), '/usr/local/bin', '/opt/homebrew/bin']
    .filter(Boolean).map((dir) => join(dir, cliName))
  const candidates = [process.env.HYPERFLOW_ARDUINO_CLI, ownCli, ...paths,
    ...ide.filter(Boolean).map((dir) => join(dir!, mac ? 'Resources' : 'resources', 'app/lib/backend/resources', cliName))]
  return (await Promise.all([...new Set(candidates)].map(async (file) => {
    if (file && await exists(file, fs.X_OK) && (await stat(file).catch(() => undefined))?.isFile()) return resolve(file)
  }))).find(Boolean)
}

const active = new Set<number>()
function kill(pid: number) {
  if (windows) spawnSync(join(process.env.SystemRoot || 'C:/Windows', 'System32/taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  else try { process.kill(-pid, 'SIGKILL') } catch { /* It already ended. */ }
}
function stopChildren() {
  for (const pid of active) kill(pid)
}
process.on('exit', stopChildren)
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
  process.on(signal, () => {
    stopChildren()
    if (process.listenerCount(signal) === 1) process.exit(code)
  })
}

type Command = { out: string; err: string; code: number | null }
function run(file: string, args: string[], signal?: AbortSignal, env?: NodeJS.ProcessEnv, line?: (text: string) => void): Promise<Command> {
  signal?.throwIfAborted()
  return new Promise((done, fail) => {
    const child = spawn(file, args, { env, detached: !windows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const pid = child.pid
    if (pid) {
      active.add(pid)
      try { setPriority(pid, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* It may have already ended. */ }
    }
    const abort = () => { if (pid) kill(pid) }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    let out = '', err = ''
    function listen(stream: NodeJS.ReadableStream, append: (text: string) => void) {
      let tail = ''
      stream.setEncoding('utf8')
      stream.on('data', (text: string) => {
        append(text)
        if (!line) return
        const lines = (tail + text).split(/[\r\n]+/)
        tail = lines.pop() ?? ''
        for (const text of lines) if (text.trim()) line(text.trim())
      })
      stream.on('end', () => { if (tail.trim()) line?.(tail.trim()) })
    }
    listen(child.stdout, (text) => { out += text })
    listen(child.stderr, (text) => { err += text })
    child.once('error', fail)
    child.once('close', (code) => {
      if (pid) active.delete(pid)
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) fail(signal.reason)
      else done({ out, err, code })
    })
  })
}

async function arduino(file: string, args: string[], signal?: AbortSignal, line?: (text: string) => void) {
  const temp = join(root, 'temp')
  const cache = join(root, 'cache')
  await Promise.all([user, temp, cache].map((dir) => mkdir(dir, { recursive: true })))
  await writeFile(config, '{}\n', { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST') throw e })
  return run(file, ['--config-file', config, '--no-color', ...args], signal, { ...toolchainEnv(process.env),
    ARDUINO_DIRECTORIES_DATA: data, ARDUINO_DIRECTORIES_USER: await realpath(user),
    ARDUINO_DIRECTORIES_DOWNLOADS: join(root, 'downloads'), ARDUINO_BUILD_CACHE_PATH: cache,
    ARDUINO_SKETCH_ALWAYS_EXPORT_BINARIES: 'false', LC_ALL: 'C', TMPDIR: temp, TEMP: temp, TMP: temp }, line)
}

let queued: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(work: () => Promise<T>, signal?: AbortSignal) {
  const next = queued.then(() => {
    signal?.throwIfAborted()
    return work()
  })
  queued = next.catch(() => {})
  if (!signal) return next
  return new Promise<T>((done, fail) => {
    const abort = () => fail(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    next.then(done, fail).finally(() => signal.removeEventListener('abort', abort))
  })
}

type Asset = { name: string; bytes: number; hash: string }
const asset = (name: string, bytes: number, hash: string): Asset => ({ name, bytes, hash })
const cliAsset: Asset | undefined = ({
  'linux:x64': asset('Linux_64bit.tar.gz', 17630765, '28a8e119c498a25607821c36cb2dc49e8463941b261a0d99091baa7bc692dd2b'),
  'linux:arm64': asset('Linux_ARM64.tar.gz', 16155457, '1e69e077479f300614d4551334e0a33f08ee40b04315d83b8e7e0e94f0d0ee62'),
  'linux:arm': asset('Linux_ARMv6.tar.gz', 16447595, '168aa0c632d7079fea0ccd30b3f1e928e89e2f59a339404f1d2f4a07ed6cc566'),
  'linux:ia32': asset('Linux_32bit.tar.gz', 17006509, '85ed48978e7553b16f187971f8202d380421b352696ab28327a36cc6d8f11c6a'),
  'darwin:x64': asset('macOS_64bit.tar.gz', 19355892, 'c982e940027996bea9901050e95fae99c59c1dcfee54beedecaf28141e7bf2e7'),
  'darwin:arm64': asset('macOS_ARM64.tar.gz', 17370016, 'cb952e8c1621c95ef5f1d17831c945e3d0ec5973f89c557a7ec8feb9c4f7d4c9'),
  'win32:x64': asset('Windows_64bit.zip', 17965819, 'fabe42e0eb04d00e776a66178299ff95a46c623dbc260f997e58fd514853dd40'),
  'win32:arm64': asset('Windows_64bit.zip', 17965819, 'fabe42e0eb04d00e776a66178299ff95a46c623dbc260f997e58fd514853dd40'),
  'win32:ia32': asset('Windows_32bit.zip', 17468455, '885e491c7c7fb8b396151c09daa5c4c56d8b60697d172a5cfe72c939eed50fe3'),
} as Record<string, Asset>)[process.platform + ':' + process.arch]
const wasm = asset('wasm', 6380341, 'de48ea776db8b91761fbb6391e6da060d19b20170d7da05eba759cfac81702b1')
const native = process.platform === 'linux' && process.arch === 'x64'
  ? asset('x86_64-unknown-linux-gnu', 9332196, '1f76d0a7857846cbbb5d2f0c2ab56bc1c3109097722e003b859b9c6b544dc95d')
  : mac && process.arch === 'arm64' ? asset('aarch64-apple-darwin', 7832326, '355f45c052ff3422b8a2e1a9100c1823027d1b7701415aff0b7c849eb8b55ee7') : undefined
const renodeAsset = process.platform === 'linux' && process.arch === 'x64'
  ? asset('linux-portable', 72753449, 'ac94177678f0ad8f76f0a95bb1b8ad666b448d9a71545b1a06c80b3a847f8d9c')
  : process.platform === 'linux' && process.arch === 'arm64'
    ? asset('linux-arm64-portable', 69989285, 'b5f3a084a760d9efb27655bf0e6e030b81a1265801ea1104e0fdf0ca43b5100e') : undefined
export async function renodeExecutable() {
  for (const file of [process.env.HYPERFLOW_RENODE, ownRenode])
    if (file && await exists(file, fs.X_OK)) return resolve(file)
}
const emuAssets = native ? [native, wasm] : [wasm]
const wasmFiles = ['esp_emu.js', 'esp_emu_bg.wasm']
const wasmFolder = 'esp-emu-' + emuVersion + '-wasm'

async function hasWasm(root: string) {
  for (const folder of [root, join(root, 'www/pkg'), join(root, wasmFolder, wasmFolder, 'www/pkg')])
    if ((await Promise.all(wasmFiles.map((file) => exists(join(folder, file))))).every(Boolean)) return true
  return false
}

export async function emulatorFolder() {
  const given = process.env.HYPERFLOW_ESP_EMU
  if (given && await hasWasm(given)) return given
  if (await hasWasm(ownEmu) && (!native || await exists(join(ownEmu, 'esp-emu'), fs.X_OK))) return ownEmu
}

async function unpack(release: string, item: Asset, name: string, folder: string, archive: string, strip: boolean, say: Say, signal?: AbortSignal) {
  say({ text: 'Downloading ' + name, share: 0 })
  const response = await fetch(release + '/' + name, { signal: AbortSignal.any([AbortSignal.timeout(300_000), ...(signal ? [signal] : [])]) })
  if (!response.ok || !response.body) throw new Error(`Could not download ${name} (HTTP ${response.status}).`)
  const chunks: Uint8Array[] = [], hash = createHash('sha256'), reader = response.body.getReader()
  let bytes = 0, percent = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > item.bytes) throw new Error(`The download for ${name} was larger than expected.`)
      hash.update(value)
      chunks.push(value)
      const next = Math.floor(bytes * 100 / item.bytes)
      if (next > percent) {
        percent = next
        say({ text: 'Downloading ' + name, share: percent / 100 })
      }
    }
  } finally { await reader.cancel().catch(() => {}) }
  if (bytes !== item.bytes || hash.digest('hex') !== item.hash) throw new Error(`The download for ${name} did not match its checksum.`)
  await writeFile(archive, Buffer.concat(chunks), { signal })
  say({ text: 'Unpacking ' + name })
  const tar = windows ? join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe') : 'tar'
  const result = await run(tar, ['-xf', archive, '-C', folder, ...(strip ? ['--strip-components=1'] : [])], signal)
  if (result.code !== 0) throw new Error(result.err.trim() || `Could not unpack ${name}.`)
}

async function installArchive(id: 'cli' | 'emulator' | 'renode', say: Say, signal?: AbortSignal) {
  const target = id === 'cli' ? dirname(ownCli) : id === 'renode' ? dirname(ownRenode) : ownEmu
  const folder = await mkdtemp(join(root, id + '-'))
  const archive = join(folder, 'download')
  try {
    if (id === 'cli') {
      if (!cliAsset) throw new Error('There is no Arduino CLI download for this system.')
      await unpack(`https://github.com/arduino/arduino-cli/releases/download/v${cliVersion}`, cliAsset,
        `arduino-cli_${cliVersion}_${cliAsset.name}`, folder, archive, false, say, signal)
      if (!await exists(join(folder, cliName), fs.X_OK)) throw new Error('The Arduino CLI archive did not contain the program.')
    } else if (id === 'renode') {
      if (!renodeAsset) throw new Error('The Arm simulator download is available for Linux.')
      await unpack(`https://github.com/renode/renode/releases/download/v${renodeVersion}`, renodeAsset,
        `renode-${renodeVersion}.${renodeAsset.name}.tar.gz`, folder, archive, true, say, signal)
      if (!await exists(join(folder, 'renode'), fs.X_OK)) throw new Error('The Renode archive did not contain the simulator.')
    } else {
      for (const item of emuAssets)
        await unpack(`https://github.com/espressif/esp-emulator/releases/download/v${emuVersion}`, item,
          `esp-emu-${emuVersion}-${item.name}.tar.gz`, folder, archive, true, say, signal)
      if (!await hasWasm(folder) || (native && !await exists(join(folder, 'esp-emu'), fs.X_OK)))
        throw new Error('The emulator archives did not contain the programs.')
    }
    await rm(archive)
    signal?.throwIfAborted()
    await rm(target, { recursive: true, force: true })
    await rename(folder, target)
    say({ text: id === 'cli' ? 'Arduino CLI is ready.' : id === 'renode' ? 'Renode is ready.' : 'The ESP32 emulator is ready.', share: 1 })
  } finally { await rm(folder, { recursive: true, force: true }) }
}

const coreFolder = (core: string) => {
  const [pack, arch] = core.split(':')
  return join(data, 'packages', pack, 'hardware', arch)
}
async function coreVersions(core: string) {
  const folder = coreFolder(core)
  return (await Promise.all((await dirs(folder)).map(async (entry) => {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) return
    const path = join(folder, entry.name, 'platform.txt')
    return (await stat(path).catch(() => undefined))?.isFile() ? entry.name : undefined
  }))).filter(Boolean).sort()
}

type ToolRef = { packager: string; name: string; version: string }
type Package = {
  name: string
  platforms: { architecture: string; size: string; toolsDependencies?: ToolRef[] }[]
  tools: { name: string; version: string; systems: { host: string; size: string }[] }[]
}
const host = windows ? /mingw|windows/ : mac ? /darwin|apple/ : /linux/
const machine = process.arch === 'arm64' ? /arm64|aarch64/ : process.arch === 'arm' ? /^arm/ : process.arch === 'ia32' ? /i[3-6]86/ : /x86_64|amd64/
async function coreBytes(core: string) {
  const [pack, arch] = core.split(':')
  const names = ['package_index.json', ...indexArgs(core).slice(1).map((url) => basename(url))]
  const indexes = await Promise.all(names.map((name) => jsonFile<{ packages: Package[] }>(join(data, name)).catch(() => undefined)))
  const packages = indexes.flatMap((index) => index?.packages ?? [])
  const platform = packages.find((pkg) => pkg.name === pack)?.platforms?.find((item) => item.architecture === arch)
  if (!platform || !Number(platform.size)) return
  let bytes = Number(platform.size)
  for (const tool of platform.toolsDependencies ?? []) {
    if (await exists(join(data, 'packages', tool.packager, 'tools', tool.name, tool.version))) continue
    const systems = packages.filter((pkg) => pkg.name === tool.packager).flatMap((pkg) => pkg.tools ?? [])
      .find((entry) => entry.name === tool.name && entry.version === tool.version)?.systems ?? []
    const system = systems.find((entry) => host.test(entry.host) && machine.test(entry.host))
      ?? (windows || mac ? systems.find((entry) => host.test(entry.host)) : undefined)
    if (!Number(system?.size)) return
    bytes += Number(system?.size)
  }
  return bytes
}

// Sketch compatibility only. Physical uploads always use the actual ESP8266 core.
const compatTarget = 'esp32:esp32:esp32doit-devkit-v1'
const esp8266 = (fqbn: string) => fqbn.startsWith('esp8266:esp8266:')
function compatibilityFiles(files: Input['files']) {
  const aliases = [16, 5, 4, 0, 2, 14, 12, 13, 15].map((pin, n) => 'static constexpr uint8_t D' + n + ' = ' + pin + ';').join('\n')
  let first = true
  return files.map(({ name, text }) => {
    text = text.replace(/^(\s*#\s*include\s*[<"])ESP8266WiFi\.h([>"])/gm, '$1WiFi.h$2')
    if (first && name.endsWith('.ino')) {
      first = false
      text = '#include <Arduino.h>\n' + aliases + '\n#line 1\n' + text
    }
    return { name, text }
  })
}

export async function needs(fqbn: string, runs: ChipKind | false, simulate: boolean): Promise<Need[]> {
  const out: Need[] = []
  if (simulate && !runs) return out
  if (simulate && esp8266(fqbn)) fqbn = compatTarget
  if (!await cli()) out.push({ id: 'cli', name: 'Arduino CLI', bytes: cliAsset?.bytes, why: 'Arduino CLI builds the sketch.' })
  const core = boardId(fqbn)
  if (/^[\w-]+:[\w-]+$/.test(core) && !(await coreVersions(core)).length) {
    const bytes = await coreBytes(core)
    out.push({ id: 'core:' + core, name: core === 'arduino:avr' ? 'Arduino AVR Boards' : core === 'esp32:esp32' ? 'ESP32 boards' : core,
      bytes: bytes ?? (runs === 'esp' ? 1e9 : runs === 'pico' ? 300e6 : runs === 'arm' ? 400e6 : 50e6),
      why: 'This board needs its Arduino core.' + (bytes === undefined ? ' The download size is an estimate.' : '') })
  }
  if (simulate && runs === 'esp' && !await emulatorFolder())
    out.push({ id: 'emulator', name: 'ESP32 emulator', bytes: emuAssets.reduce((sum, item) => sum + item.bytes, 0), why: 'The emulator runs ESP32 sketches on this computer.' })
  if (simulate && runs === 'arm' && !await renodeExecutable())
    out.push({ id: 'renode', name: 'Renode Arm simulator', bytes: renodeAsset?.bytes, why: 'Renode runs Arm sketches on this computer.' })
  return out
}

const progress = (say: Say) => (text: string) => {
  const percent = /(?:\[|\s)(\d+(?:\.\d+)?)%/.exec(' ' + text)?.[1]
  say(percent ? { text, share: Math.min(1, Number(percent) / 100) } : { text })
}
function checked(result: Command) {
  if (result.code !== 0) throw new Error((result.err || result.out).trim() || 'Arduino CLI could not finish.')
  return result.out
}

export async function getNeed(id: string, say: Say, signal?: AbortSignal): Promise<void> {
  return oneAtATime(async () => {
    if (id === 'cli' || id === 'emulator' || id === 'renode') {
      if (!await (id === 'cli' ? cli() : id === 'renode' ? renodeExecutable() : emulatorFolder())) {
        await mkdir(root, { recursive: true })
        await installArchive(id, say, signal)
      }
      return
    }
    const core = /^core:([\w-]+:[\w-]+)$/.exec(id)?.[1]
    if (!core) throw new Error('Unknown firmware download.')
    if ((await coreVersions(core)).length) return
    const file = await cli()
    if (!file) throw new Error('Set up Arduino CLI first.')
    const urls = indexArgs(core)
    say({ text: 'Getting the board packages for ' + core })
    const index = urls.length ? basename(urls[1]) : 'package_index.json'
    if (!await exists(join(data, index))) checked(await arduino(file, ['core', 'update-index', ...urls], signal, progress(say)))
    checked(await arduino(file, ['core', 'install', core, ...urls], signal, progress(say)))
  }, signal)
}

type Release = Library & { author?: string; sentence?: string; architectures?: string[]; provides_includes?: string[] }
type Index = { libraries?: Release[] }
const preferred: Record<string, string> = {
  'DHT.h': 'DHT sensor library', 'Adafruit_SSD1306.h': 'Adafruit SSD1306', 'LiquidCrystal_I2C.h': 'LiquidCrystal I2C',
  'Servo.h': 'Servo', 'ESP32Servo.h': 'ESP32Servo', 'FastLED.h': 'FastLED', 'Adafruit_NeoPixel.h': 'Adafruit NeoPixel',
  'PubSubClient.h': 'PubSubClient', 'ArduinoJson.h': 'ArduinoJson', 'OneWire.h': 'OneWire', 'DallasTemperature.h': 'DallasTemperature',
  'MFRC522.h': 'MFRC522', 'Keypad.h': 'Keypad', 'AccelStepper.h': 'AccelStepper', 'U8g2lib.h': 'U8g2',
  'TM1637Display.h': 'TM1637', 'HX711.h': 'HX711 Arduino Library', 'RTClib.h': 'RTClib',
  'IRremote.hpp': 'IRremote', 'IRremote.h': 'IRremote', 'LedControl.h': 'LedControl',
}
const namesMatch = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const byVersion = (a: Release, b: Release) => b.version.localeCompare(a.version, 'en', { numeric: true })
const sketchbooks = new Map<string, Promise<string[]>>()
async function localBooks(file: string) {
  const given = process.env.ARDUINO_DIRECTORIES_USER
  if (given) return [resolve(given, 'libraries')]
  let books = sketchbooks.get(file)
  if (!books) {
    books = (async () => {
      const paths = [join(standardBook, 'libraries')]
      for (const config of [join(home, '.arduinoIDE', 'arduino-cli.yaml'), join(data, 'arduino-cli.yaml')]) {
        if (!await exists(config)) continue
        const result = await run(file, ['config', 'get', 'directories.user', '--config-file', config], undefined, toolchainEnv(process.env)).catch(() => undefined)
        const book = result?.out.trim()
        if (result?.code === 0 && book && !/[\r\n]/.test(book) && isAbsolute(book)) paths.unshift(join(book, 'libraries'))
      }
      return [...new Set(paths)]
    })()
    sketchbooks.set(file, books)
  }
  return books
}
const ownLibraries = join(user, 'libraries')
type Installed = Library & { path: string; stamp: number }
// Recheck every manifest on disk, but avoid opening and parsing unchanged ones
// for each click of Run. Limit the cache even if sketchbook paths change.
const manifests = new Map<string, { key: string; library: Installed }>()
async function visibleLibraries(folders: string[]) {
  return (await Promise.all(folders.map(async (folder) => Promise.all((await dirs(folder)).map(async (entry): Promise<Installed | undefined> => {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) return
    const path = join(folder, entry.name), props = join(path, 'library.properties')
    const info = await stat(props).catch(() => undefined)
    if (!info?.isFile()) return
    const key = [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':')
    const cached = manifests.get(props)
    if (cached?.key === key) return cached.library
    const text = await readFile(props, 'utf8').catch(() => '')
    const name = /^name\s*=\s*(.+)$/m.exec(text)?.[1]?.trim()
    const version = /^version\s*=\s*(.+)$/m.exec(text)?.[1]?.trim()
    if (!name || !version) return
    const library = { name, version, path, stamp: info.mtimeMs }
    if (manifests.size >= 2048) manifests.clear()
    manifests.set(props, { key, library })
    return library
  }))))).flat().filter((item): item is Installed => !!item).sort((a, b) => a.path.localeCompare(b.path))
}

export async function findLibraries(words: string) {
  const text = words.trim()
  if (!text) return []
  const file = await cli()
  if (!file) throw new Error('Set up Arduino CLI first.')
  const result = await arduino(file, ['lib', 'search', '--omit-releases-details', '--json', '--', text])
  const matches = JSON.parse(checked(result)) as { libraries?: { name: string; latest: Release }[] }
  const installed = await visibleLibraries([ownLibraries, ...await localBooks(file)])
  return (matches.libraries ?? []).map(({ name, latest }) => ({ name, version: latest.version, author: latest.author ?? '',
    sentence: latest.sentence ?? '', installed: installed.some((lib) => namesMatch(lib.name, name)) }))
}

const libraryName = (name: string) => !!name.trim() && !/^\s*-/.test(name) && !/[@\u0000-\u001f\u007f]/.test(name)
const libraryVersion = (version: string) => /^[\w][\w.+-]*$/.test(version)
function libraryRequest(spec: string) {
  const [name, version, ...extra] = spec.split('@')
  if (!libraryName(name) || extra.length || (version !== undefined && !libraryVersion(version))) throw new Error('Use a library name with an optional @version.')
  return { name: name.trim(), version }
}

async function installLibrary(file: string, name: string, version: string | undefined, say: Say, signal?: AbortSignal) {
  const spec = version ? name + '@' + version : name
  say({ text: 'Getting ' + spec })
  const result = await arduino(file, ['lib', 'install', '--', spec], signal, progress(say))
  checked(result)
  return result.out + result.err
}

export async function addLibrary(name: string, version: string | undefined, say: Say, signal?: AbortSignal): Promise<void> {
  const request = libraryRequest(version === undefined ? name : name + '@' + version)
  return oneAtATime(async () => {
    const file = await cli()
    if (!file) throw new Error('Set up Arduino CLI first.')
    await installLibrary(file, request.name, request.version, say, signal)
  }, signal)
}

async function releaseIndex() {
  try {
    return (await jsonFile<Index>(join(data, 'library_index.json')))?.libraries ?? []
  } catch { return [] }
}

function provider(header: string, arch: string, requests: ReturnType<typeof libraryRequest>[], index: Release[]) {
  const fits = (lib: Release) => !lib.architectures?.length || lib.architectures.includes('*') || lib.architectures.includes(arch)
  const supplies = (lib: Release) => lib.provides_includes?.some((name) => name === header || name === basename(header))
  const stem = basename(header).replace(/\.[^.]+$/, '')
  const common = preferred[header]
  for (const request of requests) {
    const match = index.some((lib) => namesMatch(lib.name, request.name) && (!request.version || lib.version === request.version)
      && fits(lib) && (supplies(lib) || (common && namesMatch(common, lib.name)) || namesMatch(lib.name, stem)))
    if (match) return request
  }
  const choices = index.filter((lib) => fits(lib) && (supplies(lib) || (common && namesMatch(lib.name, common)) || namesMatch(lib.name, stem)))
  const order = (lib: Release) => common && namesMatch(lib.name, common) ? 0 : supplies(lib) ? 1 : 2
  return choices.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name) || byVersion(a, b))[0]
}

type Input = { key: string; fqbn: string; simulate: boolean; files: { name: string; text: string }[]; libraries?: string[]; say?: Say; signal?: AbortSignal }
type Section = { name: string; size?: number; max_size?: number; used?: number; max?: number }
const sectionMemory = (part: Section) => ({ used: Number(part.size ?? part.used ?? 0), max: Number(part.max_size ?? part.max ?? 0) })
type Compile = {
  compiler_out?: string
  compiler_err?: string
  error?: string
  builder_result?: { used_libraries?: (Library & { install_dir?: string })[]; executable_sections_size?: Section[] }
}
type Saved = { hash: string; board: string; log: string; troubles: Trouble[]; good: Good; artifacts: string[] }
const idle = `#include <Arduino.h>
extern "C" void __real__Z4loopv();
extern "C" void __wrap__Z4loopv() {
  const uint32_t start = micros();
  __real__Z4loopv();
  if (micros() - start < 900) vTaskDelay(1);
}
// The emulator has two serial ports of three. Serial2 gets the second one, with its own pins, unless Serial1 has it.
#define HF_BEGIN(name) name(HardwareSerial *port, unsigned long baud, uint32_t config, int8_t rx, int8_t tx, bool invert, unsigned long timeout, uint8_t full)
#define HF_REAL __real__ZN14HardwareSerial5beginEmmaabmh
#define HF_WRAP __wrap__ZN14HardwareSerial5beginEmmaabmh
extern "C" void HF_BEGIN(HF_REAL) __attribute__((weak));
struct HfPort : HardwareSerial { static uint8_t &number(HardwareSerial *port) { return port->*&HfPort::_uart_nr; } };
extern "C" void HF_BEGIN(HF_WRAP) {
  static HardwareSerial *second;
  uint8_t &n = HfPort::number(port);
  if (n && second && second != port) Serial.println("[Hyperflow] Only one serial port beside Serial works in the simulation.");
  else if (n) {
    second = port;
#ifdef RX2
    if (n == 2) {
      n = 1;
      if (rx < 0 && tx < 0) rx = RX2, tx = TX2;
    }
#endif
  }
  HF_REAL(port, baud, config, rx, tx, invert, timeout, full);
}
`

function checkedFiles(files: Input['files']) {
  const names = new Set<string>()
  for (const { name } of files) {
    const lower = name.toLowerCase()
    if (!/^[\w.-]+\.(?:ino|h|hpp|c|cpp|S)$/.test(name) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name))
      throw new Error('Use Arduino source files with simple names and no folders.')
    if (names.has(lower)) throw new Error('Two sketch files have the same name.')
    names.add(lower)
  }
  const primary = files.find(({ name }) => name === 'main.ino') ?? files.find(({ name }) => name.endsWith('.ino'))
  if (!primary) throw new Error('Add an .ino file to the sketch.')
  let sketch = 'sketch'
  while (names.has(sketch + '.ino')) sketch += '_'
  let wrapper = 'hf_idle.cpp'
  while (names.has(wrapper)) wrapper = '_' + wrapper
  return { primary, sketch, wrapper }
}

async function putSketch(folder: string, files: Map<string, string>) {
  await mkdir(folder, { recursive: true })
  for (const entry of await dirs(folder))
    if (!entry.isFile() || !files.has(entry.name)) await rm(join(folder, entry.name), { recursive: true, force: true })
  for (const [name, text] of files) {
    const file = join(folder, name)
    if (await readFile(file, 'utf8').catch(() => undefined) !== text) await writeFile(file, text)
  }
}

// Arduino CLI reads these path arguments as CSV.
const pathArg = (path: string) => /[,"]/.test(path) ? '"' + path.replace(/"/g, '""') + '"' : path

function memory(compiled: Compile, log: string) {
  const sizes = compiled.builder_result?.executable_sections_size ?? []
  const flash = sizes.find((size) => /^(text|flash|program)$/i.test(size.name))
  const ram = sizes.find((size) => /^(data|ram)$/i.test(size.name))
  const a = /Sketch uses (\d+) bytes.*?Maximum is (\d+) bytes/s.exec(log)
  const b = /Global variables use (\d+) bytes.*?Maximum is (\d+) bytes/s.exec(log)
  return { flash: flash ? sectionMemory(flash) : { used: Number(a?.[1] ?? 0), max: Number(a?.[2] ?? 0) },
    ram: ram ? sectionMemory(ram) : { used: Number(b?.[1] ?? 0), max: Number(b?.[2] ?? 0) } }
}

export async function build(input: Input): Promise<Built> {
  return oneAtATime(async () => {
    const started = performance.now()
    const ms = () => Math.round(performance.now() - started)
    const say = input.say ?? (() => {})
    const { key, simulate, signal } = input
    const compat = simulate && esp8266(input.fqbn)
    const fqbn = compat ? compatTarget : input.fqbn
    const files = compat ? compatibilityFiles(input.files) : input.files
    let log = '', troubles: Trouble[] = []
    try {
      if (!/^[\w-]{1,120}$/.test(key) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(key)) throw new Error('The build key is invalid.')
      if (!/^[\w-]+:[\w-]+:[\w-]+(?::[\w.=-]+(?:,[\w.=-]+)*)?$/.test(fqbn)) throw new Error('Choose an Arduino board to compile for.')
      const requests = (input.libraries ?? []).map(libraryRequest)
      const { primary, sketch, wrapper } = checkedFiles(files)
      const wrapped = simulate && espBoard(fqbn)
      const parent = join(root, 'build')
      const core = boardId(fqbn), arch = core.split(':')[1]
      const [file, directory, versions, own] = await Promise.all([
        cli(), mkdir(parent, { recursive: true }).then(() => realpath(parent)),
        coreVersions(core), realpath(user).catch(() => user),
      ])
      if (!file) throw new Error('Set up Arduino CLI before building this sketch.')
      const base = join(directory, key)
      // A queued simulation and upload can both hand their images to a caller.
      const variant = createHash('sha256').update(JSON.stringify([fqbn, wrapped ? 'shared-core' : false])).digest('hex').slice(0, 16)
      const folder = join(base, 'out-' + variant), source = join(base, sketch), save = join(base, 'built.json')
      const [, modified, paths] = await Promise.all([
        Promise.all([base, source, folder].map(async (dir) => {
          if ((await lstat(dir).catch(() => undefined))?.isSymbolicLink()) throw new Error('The build folder points outside the cache.')
        })),
        stat(file),
        localBooks(file).then((books) => Promise.all(books.map((path) => realpath(path).catch(() => undefined)))),
      ])
      const signature = JSON.stringify([1, fqbn, simulate, versions, file, modified.mtimeMs, wrapped ? idle : ''])
      const bookFolders = paths.filter((path): path is string => !!path && path !== join(own, 'libraries'))
      const installed = () => visibleLibraries([ownLibraries, ...bookFolders])
      const ordered = [primary, ...files.filter((entry) => entry !== primary).sort((a, b) => a.name.localeCompare(b.name))]
      const hash = (libraries: Installed[]) => createHash('sha256').update(JSON.stringify([signature, ordered, requests, libraries])).digest('hex')
      const [old, current] = await Promise.all([jsonFile<Saved>(save), installed()])
      let known = current
      if (old?.hash === hash(known) && old.good.program.folder === folder &&
        (await Promise.all(old.artifacts.map((name) => exists(join(folder, name))))).every(Boolean))
        return { ...old.good, ok: true, fresh: false, log: old.log, troubles: old.troubles, ms: ms() }

      if (old?.good.program.folder === folder && old.board !== signature) await rm(folder, { recursive: true, force: true })
      await rm(save, { force: true })
      const realName = sketch + '.ino'
      const sourceFiles = new Map(ordered.map(({ name, text }) => [name === primary.name ? realName : name, text]))
      const aliases = new Map(ordered.map(({ name }) => [name, name]))
      aliases.set(realName, primary.name)
      aliases.set(realName + '.cpp', primary.name)
      if (wrapped) sourceFiles.set(wrapper, idle)
      await putSketch(source, sourceFiles)
      const sourceText = ordered.map(({ text }) => text).join('\n')
      const tried = new Set<string>()
      let index: Release[] | undefined
      for (let round = 0; round <= 4; round++) {
        say({ text: 'Compiling the sketch' })
        const resolved = requests.flatMap((request) => {
          if (!request.version) return []
          const library = known.find((lib) => namesMatch(lib.name, request.name) && lib.version === request.version)
          return library ? ['--library', pathArg(library.path)] : []
        })
        const cmd = await arduino(file, ['compile', '--fqbn', fqbn, '--json', '--warnings', 'more', '--jobs', '2', wrapped ? '--output-dir' : '--build-path', folder,
          ...indexArgs(core), ...bookFolders.flatMap((path) => ['--libraries', pathArg(path)]), ...resolved,
          ...(wrapped ? ['--build-property', 'compiler.c.elf.extra_flags=-Wl,--wrap=_Z4loopv,--wrap=_ZN14HardwareSerial5beginEmmaabmh'] : []), source], signal)
        let compiled: Compile = {}
        try { compiled = JSON.parse(cmd.out) as Compile } catch { /* Keep the plain output from older versions. */ }
        const output = [compiled.compiler_out ?? (Object.keys(compiled).length ? '' : cmd.out), compiled.compiler_err, compiled.error, cmd.err]
          .filter(Boolean).join('\n')
        log += output
        troubles = compilerTroubles(output, aliases, sourceText)
        const libraries = (compiled.builder_result?.used_libraries ?? []).map(({ name, version }) => ({ name, version }))
        const pin = requests.find((request) => request.version && libraries.some((lib) => namesMatch(lib.name, request.name) && lib.version !== request.version))
        if (cmd.code === 0 && !pin) {
          const artifacts = (await readdir(folder)).filter((name) => name.startsWith(realName + '.') && /\.(?:elf|hex|bin|uf2)$/.test(name))
          if (!artifacts.length || (wrapped && !artifacts.includes(realName + '.merged.bin'))) throw new Error('Arduino CLI did not leave a firmware image for this board.')
          const good: Good = { ...memory(compiled, output), program: { folder, fqbn }, libraries }
          const saved: Saved = { hash: hash(known), board: signature, good, log, troubles, artifacts }
          const record = save + '.new'
          await writeFile(record, JSON.stringify(saved))
          await rename(record, save)
          return { ...good, ok: true, fresh: true, log, troubles, ms: ms() }
        }
        if (!troubles.some(t => t.level === 'error')) troubles.unshift(buildFailure(output))
        const header = troubles.map(({ text, from }) => missingHeader(from ?? text)).find(Boolean)
        if (round === 4 || (!header && !pin)) break
        if (!pin) index ??= await releaseIndex()
        const picked = pin ?? (header && provider(header, arch, requests, index ?? []))
        if (!picked) break
        const spec = picked.name.toLowerCase() + '@' + (picked.version ?? '')
        if (tried.has(spec)) break
        tried.add(spec)
        log += '\n' + await installLibrary(file, picked.name, picked.version, say, signal)
        known = await installed()
      }
      if (!troubles.some(t => t.level === 'error')) troubles.unshift(buildFailure(log))
    } catch (e) {
      signal?.throwIfAborted()
      const text = e instanceof Error ? e.message : String(e)
      log += (log ? '\n' : '') + text
      troubles.unshift({ file: '', line: 0, column: 0, level: 'error', text })
    }
    return { ok: false, log, ms: ms(), troubles }
  }, input.signal)
}
