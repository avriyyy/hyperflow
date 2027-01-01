import type { Items } from '../../work/model'
import { nameOf, pinName } from './check'
import { bench, isJoint, split, type Bench, type Net } from './net'
import type { Code } from './schema'

export type Mark = { file: string; line: number; column: number; level: 'error' | 'warning'; text: string; hint?: string }
export type WiredPin = { io: string; pin: string; to: string[] }
export type UsedPin = { io: string; name?: string; line: number; column: number; from: number; to: number }

const pinCall1 = new Set([
  'pinMode',
  'digitalWrite',
  'digitalRead',
  'analogRead',
  'analogWrite',
  'tone',
  'noTone',
  'pulseIn',
  'pulseInLong',
  'digitalPinToInterrupt',
  'touchRead',
  'dacWrite',
  'ledcAttach',
  'ledcAttachChannel',
  'ledcAttachPin',
  'ledcDetach',
  'ledcDetachPin',
  'ledcRead',
  'ledcReadFreq',
])
const pinCall2 = new Set(['shiftOut', 'shiftIn'])
const silentNames = new Set([
  'LED_BUILTIN',
  'BUILTIN_LED',
  'SDA',
  'SCL',
  'TX',
  'RX',
  'TX0',
  'RX0',
  'TX1',
  'RX1',
  'MOSI',
  'MISO',
  'SCK',
  'SS',
  'HIGH',
  'LOW',
  'INPUT',
  'OUTPUT',
  'INPUT_PULLUP',
  'INPUT_PULLDOWN',
  'true',
  'false',
])

// Follow resistors on a net to the real parts behind them, as starter() does.
function beyondResistors(b: Bench, board: string, start: Net): string[] {
  const found: string[] = []
  const queue: Net[] = [start]
  const seen = new Set<Net>([start])
  let depth = 0
  while (queue.length && depth < 3) {
    depth++
    const level = queue.splice(0)
    for (const net of level) {
      const ends = net.pins.filter((e) => split(e)[0] !== board && !isJoint(b.parts.get(split(e)[0])?.part))
      for (const e of ends) {
        const part = b.parts.get(split(e)[0])?.part
        if (!part) continue
        if (part.id !== 'resistor-axial') {
          found.push(e)
          continue
        }
        const otherPin = split(e)[1] === '1' ? '2' : '1'
        const next = b.netOf.get(split(e)[0] + '.' + otherPin)
        if (next && !seen.has(next) && !next.ground && !next.volts) {
          seen.add(next)
          queue.push(next)
        }
      }
    }
    if (found.length) break
  }
  return found
}

// Which pins on this board have a wire (or breadboard seat), and what hangs on them.
export function pinsOf(items: Items, board: string): WiredPin[] {
  const b = bench(items)
  const p = b.parts.get(board)
  if (!p?.part.chip) return []
  const direct = new Set<string>()
  for (const w of b.wires) {
    if (split(w.a)[0] === board) direct.add(split(w.a)[1])
    if (split(w.b)[0] === board) direct.add(split(w.b)[1])
  }
  for (const end of b.seat.keys()) if (split(end)[0] === board) direct.add(split(end)[1])

  const entries = Object.entries(p.part.pins).filter(([, v]) => !!v.io)
  // Pick the pin name that actually carries a direct wire when aliases (e.g. A4 / SDA) share an io.
  const chosen = new Map<string, { pin: string; net?: Net; wired: boolean }>()
  for (const [pin, v] of entries) {
    const io = v.io!
    const net = b.netOf.get(board + '.' + pin)
    const others = (net?.pins ?? []).filter((e) => split(e)[0] !== board && !isJoint(b.parts.get(split(e)[0])?.part))
    const hasWire = direct.has(pin) || others.length > 0
    if (!hasWire) continue
    const prev = chosen.get(io)
    if (!prev || (!direct.has(prev.pin) && direct.has(pin))) chosen.set(io, { pin, net, wired: true })
  }

  const out: WiredPin[] = []
  for (const [io, { pin, net }] of chosen) {
    const others = (net?.pins ?? []).filter((e) => split(e)[0] !== board && !isJoint(b.parts.get(split(e)[0])?.part))
    const real = others.filter((e) => b.parts.get(split(e)[0])?.part.id !== 'resistor-axial')
    const targets = real.length ? real : net && others.length ? beyondResistors(b, board, net) : []
    const list = targets.length ? targets : others
    const to = [...new Set(list.map((e) => `${pinName(b, e)} of ${nameOf(b, split(e)[0])}`))]
    out.push({ io, pin, to })
  }
  return out
}

// Map every io (and A<n> alias) of a board to its preferred pin name, wired pins first.
export function boardIoMap(items: Items, board: string): Map<string, string> {
  const b = bench(items)
  const p = b.parts.get(board)
  const map = new Map<string, string>()
  if (!p?.part.chip) return map
  for (const w of pinsOf(items, board)) map.set(w.io, w.pin)
  for (const [pin, v] of Object.entries(p.part.pins)) {
    if (v.io && !map.has(v.io)) map.set(v.io, pin)
    if (/^A\d+$/i.test(pin) && !map.has(pin)) map.set(pin, pin)
  }
  return map
}

// Replace comments, strings, char literals and #include lines with spaces, keeping \n so offsets match text.
export function stripCode(text: string): string {
  return text.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*(?:\\\n[^\n]*)*|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|^[ \t]*#\s*include\b[^\n]*/gm,
    (m) => m.replace(/[^\n]/g, ' '),
  )
}

function lineOffsets(text: string): number[] {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1)
  return starts
}

function posAt(starts: number[], offset: number): { line: number; column: number } {
  let lo = 0
  let hi = starts.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= offset) lo = mid + 1
    else hi = mid - 1
  }
  return { line: hi + 1, column: offset - starts[hi] + 1 }
}

function normalizeToken(raw: string): string | undefined {
  const s = raw.trim().replace(/^\((.*)\)$/, '$1').trim()
  if (/^A?\d+$/.test(s)) return s
  const gpio = /^GPIO_NUM_(\d+)$/.exec(s)
  if (gpio) return gpio[1]
  if (/^[A-Za-z_]\w*$/.test(s) && !silentNames.has(s)) return s
  return undefined
}

type Def = { at: number; name: string; value: string | string[]; fixed: boolean; from: number; to: number }

function scanDefs(plain: string): { defs: Def[]; uncertain: Set<string>; rangeLoops: { varName: string; source: string | string[]; bodyStart: number; bodyEnd: number }[] } {
  const defs: Def[] = []
  const uncertain = new Set<string>()
  const rangeLoops: { varName: string; source: string | string[]; bodyStart: number; bodyEnd: number }[] = []

  // Mark variables mutated by ++, --, +=, -=, etc. or classic for(init; cond; step) headers.
  for (const m of plain.matchAll(/(?:\+\+|--)\s*([A-Za-z_]\w*)\b|\b([A-Za-z_]\w*)\s*(?:\+\+|--|[+\-*/%&|^]=)/g)) {
    uncertain.add(m[1] ?? m[2])
  }
  for (const m of plain.matchAll(/\bfor\s*\(([^;{}]*);([^;{}]*);([^){}]*)\)/g)) {
    const init = m[1]
    for (const v of init.matchAll(/\b([A-Za-z_]\w*)\s*=/g)) uncertain.add(v[1])
  }

  // #define NAME VALUE
  for (const m of plain.matchAll(/^[ \t]*#\s*define\s+([A-Za-z_]\w*)[ \t]+([^\n]+)/gm)) {
    const name = m[1]
    const raw = m[2].trim()
    const val = normalizeToken(raw)
    if (val) {
      const lead = m[0].search(/\S/)
      defs.push({ at: m.index, name, value: val, fixed: true, from: m.index + (lead < 0 ? 0 : lead), to: m.index + m[0].length })
    }
  }

  // Array declarations: const int pins[] = {2, 3, 4};
  for (const m of plain.matchAll(/\b(?:(?:const|constexpr|static)\s+)*(?:int|byte|short|long|size_t|uint8_t|int8_t|uint16_t|int16_t|uint32_t|int32_t|gpio_num_t)\s+([A-Za-z_]\w*)\s*\[\s*\d*\s*\]\s*=\s*\{([^}]*)\}/g)) {
    const items = m[2]
      .split(',')
      .map((s) => normalizeToken(s))
      .filter((s): s is string => !!s)
    if (items.length) defs.push({ at: m.index, name: m[1], value: items, fixed: /\b(?:const|constexpr)\b/.test(m[0]), from: m.index, to: m.index + m[0].length })
  }

  // Scalar declarations: int led = 4; or const int a = 2, b = 3;
  for (const m of plain.matchAll(/\b((?:(?:const|constexpr|static|volatile|unsigned|signed)\s+)*(?:int|byte|short|long|size_t|uint8_t|int8_t|uint16_t|int16_t|uint32_t|int32_t|gpio_num_t))\s+([^;{}()]+);/g)) {
    const fixed = /\b(?:const|constexpr)\b/.test(m[1])
    const body = m[2]
    let offset = m.index + m[0].indexOf(body)
    for (const part of body.split(',')) {
      const assign = /^\s*([A-Za-z_]\w*)\s*=\s*([^,]+?)\s*$/.exec(part)
      if (assign && !part.includes('[')) {
        const val = normalizeToken(assign[2])
        if (val) defs.push({ at: offset, name: assign[1], value: val, fixed, from: offset, to: offset + part.length })
      }
      offset += part.length + 1
    }
  }

  // Simple scalar reassignments outside for(...) headers.
  for (const m of plain.matchAll(/(?<![=!<>+\-*/%&|^])([A-Za-z_]\w*)\s*=\s*(\(?\s*(?:A?\d+|GPIO_NUM_\d+|[A-Za-z_]\w*)\s*\)?)\s*;/g)) {
    const name = m[1]
    if (uncertain.has(name)) continue
    // Skip declarations already captured above (preceded by a type keyword).
    const before = plain.slice(Math.max(0, m.index - 24), m.index)
    if (/\b(?:int|byte|short|long|size_t|uint8_t|int8_t|uint16_t|int16_t|uint32_t|int32_t|gpio_num_t|,)\s*$/.test(before)) continue
    const val = normalizeToken(m[2])
    if (val) defs.push({ at: m.index, name, value: val, fixed: false, from: m.index, to: m.index + m[0].length })
  }

  // Range-based for loops: for (int p : pins) { ... } or for (int p : {2, 3, 4}) { ... }
  for (const m of plain.matchAll(/\bfor\s*\(\s*(?:const\s+)?(?:auto|int|byte|uint8_t|int8_t|uint16_t|uint32_t|gpio_num_t)\s*&?\s*([A-Za-z_]\w*)\s*:\s*(\{[^}]*\}|[A-Za-z_]\w*)\s*\)/g)) {
    const rawSource = m[2]
    let source: string | string[] = rawSource
    if (rawSource.startsWith('{')) {
      source = rawSource
        .slice(1, -1)
        .split(',')
        .map((s) => normalizeToken(s))
        .filter((s): s is string => !!s)
    }
    const after = m.index + m[0].length
    let i = after
    while (i < plain.length && /\s/.test(plain[i])) i++
    let bodyEnd = i
    if (plain[i] === '{') {
      let depth = 0
      for (; bodyEnd < plain.length; bodyEnd++) {
        if (plain[bodyEnd] === '{') depth++
        else if (plain[bodyEnd] === '}' && --depth === 0) {
          bodyEnd++
          break
        }
      }
    } else {
      const semi = plain.indexOf(';', i)
      bodyEnd = semi < 0 ? plain.length : semi + 1
    }
    rangeLoops.push({ varName: m[1], source, bodyStart: after, bodyEnd })
  }

  defs.sort((a, b) => a.at - b.at)
  return { defs, uncertain, rangeLoops }
}

function resolveName(
  name: string,
  at: number,
  defs: Def[],
  uncertain: Set<string>,
  rangeLoops: { varName: string; source: string | string[]; bodyStart: number; bodyEnd: number }[],
  extraDefs?: Map<string, string | string[]>,
  depth = 0,
): string[] {
  if (depth > 5 || silentNames.has(name)) return []
  if (/^A?\d+$/.test(name)) return [name]

  for (const rl of rangeLoops) {
    if (rl.varName === name && at >= rl.bodyStart && at <= rl.bodyEnd) {
      if (Array.isArray(rl.source)) return rl.source.flatMap((v) => resolveName(v, at, defs, uncertain, rangeLoops, extraDefs, depth + 1))
      return resolveArray(rl.source, at, defs, uncertain, rangeLoops, extraDefs, depth + 1)
    }
  }

  let found: Def | undefined
  for (let i = defs.length - 1; i >= 0; i--) {
    if (defs[i].at < at && defs[i].name === name) {
      found = defs[i]
      break
    }
  }
  if (!found) {
    const ext = extraDefs?.get(name)
    if (!ext) return []
    return Array.isArray(ext) ? [] : resolveName(ext, at, defs, uncertain, rangeLoops, extraDefs, depth + 1)
  }
  if (!found.fixed && uncertain.has(name)) return []
  if (Array.isArray(found.value)) return []
  return resolveName(found.value, found.at, defs, uncertain, rangeLoops, extraDefs, depth + 1)
}

function resolveArray(
  name: string,
  at: number,
  defs: Def[],
  uncertain: Set<string>,
  rangeLoops: { varName: string; source: string | string[]; bodyStart: number; bodyEnd: number }[],
  extraDefs?: Map<string, string | string[]>,
  depth = 0,
): string[] {
  if (depth > 5) return []
  let found: Def | undefined
  for (let i = defs.length - 1; i >= 0; i--) {
    if (defs[i].at < at && defs[i].name === name) {
      found = defs[i]
      break
    }
  }
  const vals = found ? (Array.isArray(found.value) ? found.value : undefined) : Array.isArray(extraDefs?.get(name)) ? (extraDefs!.get(name) as string[]) : undefined
  if (!vals) return []
  return vals.flatMap((v) => resolveName(v, found?.at ?? 0, defs, uncertain, rangeLoops, extraDefs, depth + 1))
}

function resolveExpr(
  expr: string,
  at: number,
  defs: Def[],
  uncertain: Set<string>,
  rangeLoops: { varName: string; source: string | string[]; bodyStart: number; bodyEnd: number }[],
  extraDefs?: Map<string, string | string[]>,
): { ios: string[]; name?: string } {
  const s = expr.trim().replace(/^\((.*)\)$/, '$1').trim()
  if (/^A?\d+$/.test(s)) return { ios: [s] }
  const gpio = /^GPIO_NUM_(\d+)$/.exec(s)
  if (gpio) return { ios: [gpio[1]] }
  if (/^[A-Za-z_]\w*$/.test(s)) return { ios: resolveName(s, at, defs, uncertain, rangeLoops, extraDefs), name: s }
  const arr = /^([A-Za-z_]\w*)\s*\[\s*([^\]]+)\s*\]$/.exec(s)
  if (arr) {
    const items = resolveArray(arr[1], at, defs, uncertain, rangeLoops, extraDefs)
    if (!items.length) return { ios: [] }
    const idx = arr[2].trim()
    if (/^\d+$/.test(idx)) {
      const k = Number(idx)
      return k >= 0 && k < items.length ? { ios: [items[k]], name: arr[1] } : { ios: [] }
    }
    return { ios: items, name: arr[1] }
  }
  return { ios: [] }
}

// Extract comma-separated arguments inside balanced parentheses starting at `openParen`.
function splitArgs(plain: string, openParen: number): { raw: string; from: number; to: number }[] {
  const args: { raw: string; from: number; to: number }[] = []
  let depth = 0
  let paren = 0
  let start = openParen + 1
  for (let i = openParen; i < plain.length; i++) {
    const ch = plain[i]
    if (ch === '(') {
      paren++
      if (paren === 1) start = i + 1
    } else if (ch === ')') {
      paren--
      if (paren === 0) {
        if (i > start) args.push({ raw: plain.slice(start, i), from: start, to: i })
        break
      }
    } else if (ch === '[') depth++
    else if (ch === ']') depth = Math.max(0, depth - 1)
    else if (ch === ',' && paren === 1 && depth === 0) {
      args.push({ raw: plain.slice(start, i), from: start, to: i })
      start = i + 1
    }
  }
  return args.map((a) => {
    const lead = a.raw.length - a.raw.trimStart().length
    const trimmed = a.raw.trim()
    return { raw: trimmed, from: a.from + lead, to: a.from + lead + trimmed.length }
  })
}

// Precomputed pin index for fast cursor lookup without re-scanning on every arrow key.
export function indexPins(text: string, extraDefs?: Map<string, string | string[]>) {
  const plain = stripCode(text)
  const starts = lineOffsets(text)
  const { defs, uncertain, rangeLoops } = scanDefs(plain)
  const uses: UsedPin[] = []
  const callRe = /(?:(\.|->)\s*(attach)|(?<![.\w>])([A-Za-z_]\w*))\s*\(/g
  for (const m of plain.matchAll(callRe)) {
    const fn = m[2] ?? m[3]
    const isMethod = !!m[1]
    if (isMethod && fn !== 'attach') continue
    if (!isMethod && !pinCall1.has(fn) && !pinCall2.has(fn)) continue
    const before = plain.slice(Math.max(0, m.index - 16), m.index)
    if (/\b(?:void|int|bool|byte|uint8_t)\s+$/.test(before)) continue
    const openParen = m.index + m[0].length - 1
    const args = splitArgs(plain, openParen)
    const count = pinCall2.has(fn) ? 2 : 1
    for (let k = 0; k < count && k < args.length; k++) {
      const arg = args[k]
      if (!arg.raw) continue
      const { ios, name } = resolveExpr(arg.raw, arg.from, defs, uncertain, rangeLoops, extraDefs)
      if (!ios.length) continue
      const pos = posAt(starts, arg.from)
      for (const io of ios) uses.push({ io, ...(name && { name }), line: pos.line, column: pos.column, from: arg.from, to: arg.to })
    }
  }
  const usedNames = new Set(uses.map((u) => u.name).filter((n): n is string => !!n))
  const resolvedDefs: { from: number; to: number; io: string; name: string; fixed: boolean }[] = []
  for (const d of defs) {
    if (Array.isArray(d.value)) continue
    const ios = resolveName(d.name, d.to + 1, defs, uncertain, rangeLoops, extraDefs)
    if (!ios.length) continue
    resolvedDefs.push({ from: d.from, to: d.to, io: ios[0], name: d.name, fixed: d.fixed })
  }
  return {
    uses,
    at(offset: number, boardIos?: ReadonlySet<string>): string | undefined {
      for (const u of uses) if (offset >= u.from && offset <= u.to) return u.io
      for (const d of resolvedDefs) {
        if (offset >= d.from && offset <= d.to && (usedNames.has(d.name) || (d.fixed && boardIos?.has(d.io)))) return d.io
      }
      return undefined
    },
  }
}

export function usedPins(text: string, extraDefs?: Map<string, string | string[]>): UsedPin[] {
  return indexPins(text, extraDefs).uses
}

// Header definitions shared with .ino / .cpp files of the same board.
function collectHeaderDefs(files: readonly { name: string; text: string }[]): Map<string, string | string[]> {
  const map = new Map<string, string | string[]>()
  for (const f of files) {
    if (!/\.(h|hpp)$/i.test(f.name)) continue
    const { defs } = scanDefs(stripCode(f.text))
    for (const d of defs) if (d.fixed) map.set(d.name, d.value)
  }
  return map
}

export function pinTroubles(items: Items, board: string, files?: readonly { name: string; text: string }[]): Mark[] {
  const b = bench(items)
  const p = b.parts.get(board)
  if (!p?.part.chip) return []

  const list = files ?? [...items.values()].filter((i): i is Code => i.type === 'code' && i.for === board)
  if (!list.length) return []

  const byIo = new Map<string, string[]>()
  for (const [pin, v] of Object.entries(p.part.pins)) {
    if (v.io) byIo.set(v.io, [...(byIo.get(v.io) ?? []), pin])
    if (/^A\d+$/i.test(pin) && !byIo.has(pin)) byIo.set(pin, [pin])
  }

  const wired = new Set<string>()
  for (const w of pinsOf(items, board)) {
    wired.add(w.io)
    if (/^A\d+$/i.test(w.pin)) wired.add(w.pin)
  }
  // If a pin like A0 on Nano ESP32 has a wire under pin name A0 (io 17), also treat A0 as wired.
  for (const [pin, v] of Object.entries(p.part.pins)) {
    if (v.io && wired.has(v.io) && /^A\d+$/i.test(pin)) wired.add(pin)
  }

  const headerDefs = collectHeaderDefs(list)
  const out: Mark[] = []

  for (const f of list) {
    const seen = new Set<string>()
    for (const u of usedPins(f.text, headerDefs)) {
      if (seen.has(u.io)) continue
      seen.add(u.io)
      const pins = byIo.get(u.io)
      if (!pins) {
        out.push({
          file: f.name,
          line: u.line,
          column: u.column,
          level: 'error',
          text: `${f.name} uses pin ${u.io}, and ${p.part.short} has no such pin.`,
          hint: `Check the pins printed on ${p.part.short}.`,
        })
        continue
      }
      if (wired.has(u.io)) continue
      // Built-in LEDs and onboard USB serial lines do not need external wires.
      const builtin =
        (u.io === '13' && p.part.chip.runs === 'avr') ||
        (u.io === '2' && p.part.chip.runs === 'esp') ||
        pins.some((pin) => p.part.pins[pin]?.care?.includes('lamp'))
      const usbSerial = pins.some((pin) => p.part.pins[pin]?.care?.includes('USB serial'))
      if (builtin || usbSerial) continue
      out.push({
        file: f.name,
        line: u.line,
        column: u.column,
        level: 'warning',
        text: `${f.name} uses pin ${u.io}, and no wire is on it.`,
        hint: `Connect a wire to ${pins[0]} on ${nameOf(b, board)}.`,
      })
    }
  }
  return out
}

// Which pin io lies under the cursor offset, for highlighting its wire on the drawing.
export function pinAt(text: string, offset: number, boardIos?: ReadonlySet<string>): string | undefined {
  return indexPins(text).at(offset, boardIos)
}
