import { spawn } from 'node:child_process'
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { MakeChip, Pad } from './types'

const prefix = '@@HF_ARM@@'
// A simulation worker may be terminated while Renode is stepping firmware.
// This supervisor shuts down Renode when the worker's pipe closes.
const supervise = `
  import { spawn } from 'node:child_process'
  const child = spawn(process.argv[1], ['--console', '--plain', '--hide-log', '--disable-xwt', '-P', '-1'], {
    cwd: process.argv[2], stdio: ['pipe','inherit','inherit'], windowsHide: true,
  })
  child.stdin.on('error', () => {})
  child.once('error', error => { console.error(error.message); process.exit(1) })
  child.once('exit', code => process.exit(code ?? 1))
  const close = () => child.kill('SIGKILL')
  process.stdin.once('end', close)
  process.stdin.once('error', close)
  process.on('SIGTERM', close)
  process.stdin.pipe(child.stdin)
`

// ArduinoCore-renesas, variants/UNOWIFIR4/variant.cpp. Entries are port and pin.
const unoPins = ['3.1', '3.2', '1.4', '1.5', '1.6', '1.7', '1.11', '1.12', '3.4', '3.3', '1.3', '4.11', '4.10', '1.2', '0.14', '0.0', '0.1', '0.2', '1.1', '1.0']
type PortPin = [port: number, pin: number]
type Snapshot = { pads: [number, number][]; bytes: number[][] }
function pinOf(io: string, stm: boolean): PortPin | undefined {
  if (stm) {
    const match = /^P([A-C])(\d{1,2})$/.exec(io)
    if (match && +match[2] <= 15) return [match[1].charCodeAt(0) - 65, +match[2]]
  } else {
    const index = /^A\d$/.test(io) ? 14 + Number(io.slice(1)) : /^\d+$/.test(io) ? Number(io) : -1
    if (unoPins[index]) return unoPins[index].split('.').map(Number) as PortPin
  }
}

const python = `
hf_bus = self.Machine["sysbus"]
hf_ports = [self.Machine["sysbus." + name] for name in hf_port_names]
hf_uart = [self.Machine["sysbus." + name] for name in hf_uart_names]
hf_bytes = [[] for _ in hf_uart]
def hf_capture(queue):
    return lambda byte: queue.append(int(byte)) if len(queue) < 8192 else None
for hf_index, hf_device in enumerate(hf_uart):
    hf_device.CharReceived += hf_capture(hf_bytes[hf_index])
def hf_input(levels, serial):
    for port, pin, level in levels:
        hf_ports[port].OnGPIO(pin, bool(level))
    for uart, byte in serial:
        hf_uart[uart].WriteChar(byte)
def hf_read():
    pads = []
    for port, pin in hf_pins:
        if hf_stm:
            base = 0x40010800 + port * 0x400
            mode = (hf_bus.ReadDoubleWord(base + (4 if pin >= 8 else 0)) >> ((pin % 8) * 4)) & 15
            level = (hf_bus.ReadDoubleWord(base + 12) >> pin) & 1
            kind = 1 if mode & 3 and mode < 8 else ((2 if level else 3) if mode == 8 else 0)
        else:
            value = hf_bus.ReadDoubleWord(0x40040800 + port * 64 + pin * 4)
            level = value & 1
            kind = 0 if value & 0x18000 else (1 if value & 4 else (2 if value & 16 else 0))
        pads.append([kind, int(level)])
    print('@@HF_ARM@@' + '{"pads":' + repr(pads) + ',"bytes":' + repr(hf_bytes) + '}')
    for queue in hf_bytes:
        del queue[:]
`

// The upstream STM32F103 platform tags RCC_CR with a fixed value.
// STM32duino changes HSI/HSE/PLL enables and polls their ready and switch bits.
const stmClock = `
bitbandPeripherals: Miscellaneous.BitBanding @ sysbus <0x42000000, +0x2000000>
    peripheralBase: 0x40000000

hfRcc: Python.PythonPeripheral @ sysbus 0x40021000
    size: 0x100
    initable: true
    script: '''
if request.IsInit:
    registers = {0: 0x83}
elif request.IsWrite:
    offset = request.Offset
    value = request.Value
    if offset == 0:
        enabled = (1 << 0) | (1 << 16) | (1 << 24)
        value = (value & ~(enabled << 1)) | ((value & enabled) << 1)
    elif offset == 4:
        value = (value & ~12) | ((value & 3) << 2)
    elif offset in (0x20, 0x24):
        value = (value & ~2) | ((value & 1) << 1)
    registers[offset] = value
elif request.IsRead:
    request.Value = registers.get(request.Offset, 0)
'''

hfFlashControl: Memory.MappedMemory @ sysbus 0x40022000
    size: 0x400
`

function monitor(executable: string, cwd: string) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', supervise, executable, cwd], {
    cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  })
  let buffer = '', problem = '', closed = false
  let waiting: { done(line: string): void; fail(error: Error): void } | undefined
  function close() {
    if (closed) return
    closed = true
    waiting?.fail(Error(problem.trim() || 'The Arm emulator stopped.'))
    child.stdin.end()
  }
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    buffer += chunk
    let split: number
    while ((split = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, split).replaceAll('\r', '')
      buffer = buffer.slice(split + 1)
      if (line.startsWith(prefix)) waiting?.done(line.slice(prefix.length))
      else if (line && !line.startsWith('(machine-') && !line.startsWith('(monitor)')) problem = (problem + '\n' + line).slice(-2000)
    }
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { problem = (problem + chunk).slice(-2000) })
  child.on('error', (error) => { problem = error.message; close() })
  child.on('exit', close)
  child.stdin.on('error', close)
  return {
    call(lines: string[], timeoutMs = 30_000) {
      if (closed) return Promise.reject(Error(problem || 'The Arm emulator stopped.'))
      return new Promise<string>((done, fail) => {
        const finish = () => { clearTimeout(timeout); waiting = undefined }
        const timeout = setTimeout(() => { problem += '\nThe Arm emulator timed out.'; close() }, timeoutMs)
        waiting = {
          done(line) { finish(); done(line) },
          fail(error) { finish(); fail(error) },
        }
        child.stdin.write(lines.join('\n') + '\n')
      })
    },
    close,
  }
}
const script = (code: string) => 'python ' + JSON.stringify(code)

export const arm: MakeChip = async (program, part, hooks) => {
  const executable = process.env.HYPERFLOW_RENODE
  if (!executable) throw new Error('Install Renode to run this board.')
  if (!program.folder) throw new Error('Compile the sketch before running this board.')
  const elf = (await readdir(program.folder)).find((name) => name.endsWith('.ino.elf'))
  if (!elf) throw new Error('The compiler did not produce an Arm ELF.')
  const stm = part.id === 'bluepill-stm32f103'
  const firmware = resolve(program.folder, elf), base = dirname(executable)
  const portNames = stm ? ['gpioPortA', 'gpioPortB', 'gpioPortC'] : ['port0', 'port1', 'port2', 'port3', 'port4']
  const uarts = stm ? [{ name: 'usart1', rx: 'PA10', tx: 'PA9' }, { name: 'usart2', rx: 'PA3', tx: 'PA2' }, { name: 'usart3', rx: 'PB11', tx: 'PB10' }]
    : [{ name: 'sci9', rx: 'usb', tx: 'usb' }, { name: 'sci2', rx: '0', tx: '1' }]
  const pins = [...new Set(Object.values(part.pins).flatMap(({ io }) => io === undefined ? [] : [io]))]
    .flatMap((io) => { const pin = pinOf(io, stm); return pin ? [{ io, pin }] : [] })
  const pinMap = new Map(pins.map(({ io, pin }) => [io, pin]))
  const cpu = stm ? 'stm32f103' : 'renesas-r7fa4m1a'
  const vector = stm ? '0x08000000' : '0x4000'
  const load = ['sysbus LoadELF @firmware.elf', 'sysbus.cpu VectorTableOffset ' + vector]
  const definition = await readFile(join(base, 'platforms', 'cpus', cpu + '.repl'), 'utf8')
  const offline = definition.replace(/^\s*ApplySVD @https?:[^\n]+$/gm, '')
  const platform = stm ? offline.replace(/sysbus:\s*init:\s*Tag <0x40021000,[^\n]+/, '') + stmClock : offline
  const cwd = await mkdtemp(join(tmpdir(), 'hyperflow-arm-'))
  const bridge = join(cwd, 'bridge.py')
  try {
    await copyFile(firmware, join(cwd, 'firmware.elf'))
    await writeFile(join(cwd, 'board.repl'), platform)
    await writeFile(bridge, 'hf_stm = ' + (stm ? 'True' : 'False') + '\n' +
      'hf_pins = ' + JSON.stringify(pins.map(({ pin }) => pin)) + '\n' +
      'hf_port_names = ' + JSON.stringify(portNames) + '\n' +
      'hf_uart_names = ' + JSON.stringify(uarts.map(({ name }) => name)) + '\n' + python)
  } catch (error) {
    await rm(cwd, { recursive: true, force: true })
    throw error
  }
  const own = monitor(executable, cwd)
  async function end() {
    own.close()
    await rm(cwd, { recursive: true, force: true })
  }
  try {
    // The first reply includes starting Renode and loading the platform and ELF.
    // On a cold start under memory pressure this can outlast a normal step.
    await own.call(['mach create', 'machine LoadPlatformDescription @board.repl', ...load,
      script("execfile(u''.join(map(unichr, " + JSON.stringify([...bridge].map((char) => char.codePointAt(0))) + ")))"), script('hf_read()')], 90_000)
  } catch (e) {
    await end()
    throw e
  }

  let now = 0, resetting = false
  const pads = new Map<string, Pad>()
  const inputs: { pin: PortPin; level: 0 | 1; at: number }[] = []
  let bytes: [number, number][] = []
  const levels: Pad['does'][] = ['in', 'out', 'up', 'down']
  function set(io: string, level: 0 | 1, at = now) {
    const pin = pinMap.get(io)
    if (pin) inputs.push({ pin, level, at })
  }

  hooks.said('note', 'Arm simulation covers digital GPIO and UART. Analog inputs and external hardware buses require a physical board.')
  return {
    high: stm ? 3.3 : 5,
    get now() { return now },
    async run(until) {
      while (until > now) {
        const due = inputs.filter((event) => event.at <= now)
        const next = Math.min(until, ...inputs.filter((event) => event.at > now).map(({ at }) => at))
        const call = resetting ? ['machine Reset', ...load] : []
        resetting = false
        const serial = bytes
        bytes = []
        for (const event of due) inputs.splice(inputs.indexOf(event), 1)
        call.push(script('hf_input(' + JSON.stringify(due.map(({ pin, level }) => [...pin, level])) + ',' + JSON.stringify(serial) + ')'),
          'emulation RunFor "' + ((next - now) / 1e9).toFixed(9) + '"', script('hf_read()'))
        const snapshot = JSON.parse(await own.call(call)) as Snapshot
        now = next
        for (const [index, [kind, level]] of snapshot.pads.entries()) {
          const { io } = pins[index]
          const pad: Pad = { does: levels[kind], level: level ? 1 : 0 }
          const previous = pads.get(io)
          if (previous?.does === pad.does && previous.level === pad.level) continue
          pads.set(io, pad)
          hooks.pad(io, pad, now)
        }
        for (const [index, series] of snapshot.bytes.entries()) for (const value of series) hooks.sent(uarts[index].tx, value, 115200, now)
      }
    },
    set,
    wave(io, steps, at = now) {
      for (const [level, duration] of steps) {
        set(io, level, at)
        at += duration
      }
    },
    receive(io, value) {
      const uart = uarts.findIndex(({ rx }) => rx === io)
      if (uart < 0 || bytes.length >= 8192) return false
      bytes.push([uart, value])
      return true
    },
    analog() {},
    watch() {},
    reset() { resetting = true },
    end,
  }
}
