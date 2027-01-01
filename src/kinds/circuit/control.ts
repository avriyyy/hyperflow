import { stripCode } from './pins'

// Finds what a program keeps under control: a limit that switches something, two limits with a gap between them, or a PID.
// A guess from the text, so it says where it saw it.
export type Spot = { from: number; to: number; text: string }
// A number of the program that a person can turn while it runs. `at` is every place that reads it.
export type Knob = { name: string; value?: number; at: Spot[] }
export type Loop = {
  kind: 'threshold' | 'hysteresis' | 'pid'
  line: number
  // What is measured, and every place where it is compared.
  value: { name: string; at: Spot[] }
  // The limits, the lower one first, or the target of a PID.
  limits: Knob[]
  gains?: { p?: Knob; i?: Knob; d?: Knob }
  // What it switches or drives: the pin as it is written, and where the new state stands.
  output?: { pin: string; at: Spot[] }
  // The library keeps its own copies, so its numbers go through the object.
  library?: { object: string; input: string; output: string; target: string }
  // On when the value is above, such as a fan, or below, such as a heater.
  on?: 'above' | 'below'
}

const call = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`
const operand = String.raw`(?:-?\d+(?:\.\d*)?f?|-?\.\d+f?|[A-Za-z_]\w*(?:(?:\.|->)\w+)*(?:${call}|\[[^\][]*\])?)`
const side = `${operand}(?:\\s*[-+*]\\s*${operand})*`
const time = /\b(?:millis|micros|now|last\w*|prev\w*|\w*(?:Time|Millis|Ms|Interval)|i|j|k|n|count\w*|available|strlen|length|size)\b/
const outputs = /\b(digitalWrite|analogWrite|ledcWrite|dacWrite)\s*\(\s*([^,()]+(?:\([^()]*\))?)\s*,\s*/g
const wanted = /set|target|goal|ref|want|desir|limit|aim/i

const until = (text: string, at: number, open = '(', close = ')') => {
  let deep = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === open) deep++
    else if (text[i] === close && !--deep) return i
  }
  return text.length
}
// The statement or block that begins here.
function body(text: string, at: number): readonly [number, number] {
  while (/\s/.test(text[at] ?? '')) at++
  if (text[at] === '{') return [at, until(text, at, '{', '}') + 1]
  const nested = /^(?:if|for|while)\s*\(/.exec(text.slice(at))
  if (nested) return [at, body(text, until(text, at + nested[0].length - 1) + 1)[1]]
  const end = text.indexOf(';', at)
  return [at, end < 0 ? text.length : end + 1]
}
// Numbers with a name, and where every name is given a value.
function numbers(text: string) {
  const known = new Map<string, number>()
  for (const [, name, v] of text.matchAll(/^[ \t]*#[ \t]*define[ \t]+(\w+)[ \t]+\(?(-?[\d.]+)f?\)?[ \t]*$/gm)) known.set(name, +v)
  for (const [, list] of text.matchAll(/\b(?:int|long|float|double|byte|short|u?int\d+_t)\s+((?:\w+\s*(?:=\s*[^,;()]+)?,\s*)*\w+\s*=\s*[^,;()]+);/g))
    for (const [, name, v] of list.matchAll(/(\w+)\s*=\s*(-?[\d.]+)f?\s*(?=,|$)/g)) if (!known.has(name)) known.set(name, +v)
  const written = new Map<string, number>()
  for (const [, name] of text.matchAll(/(?<![\w.])([A-Za-z_]\w*)\s*(?:[-+*/]?=(?!=)|\+\+|--)/g)) written.set(name, (written.get(name) ?? 0) + 1)
  // One that gets a new number later is a reading, even when it began with one.
  const fixed = (name: string) => known.has(name) && (written.get(name) ?? 0) <= 1
  const value = (expr: string): number | undefined => {
    let sum = 0
    for (const [, sign, t] of expr.replace(/\s/g, '').matchAll(/(^|[-+])([^-+]+)/g)) {
      const v = /^[\d.]/.test(t) ? parseFloat(t) : known.get(t)
      if (v === undefined || /[*/]/.test(t)) return
      sum += sign === '-' ? -v : v
    }
    return sum
  }
  const isFixed = (expr: string) => expr.split(/[-+*]/).every((t) => !t.trim() || /^\s*[\d.]/.test(t) || fixed(t.trim()))
  return { known, isFixed, value }
}

export function findLoops(source: string): Loop[] {
  const text = stripCode(source),
    { known, isFixed, value } = numbers(text)
  const spot = (from: number, t: string): Spot => ({ from, to: from + t.length, text: source.slice(from, from + t.length) })
  const line = (at: number) => text.slice(0, at).split('\n').length
  const writes = [...text.matchAll(outputs)].map((m) => {
    const from = m.index + m[0].length,
      open = text.indexOf('(', m.index),
      end = until(text, open)
    return { at: m.index, end, pin: m[2].trim(), state: spot(from, text.slice(from, end).trimEnd()), says: m[1] }
  })
  const loops = pids(text, writes, spot, line, known)
  const taken = new Set(loops.flatMap((l) => [l.value.name, ...l.limits.map((k) => k.name)]))

  type Seen = { value: Spot; limit: Spot; above: boolean; pin: string; high?: boolean; at: number }
  const seen: Seen[] = []
  const compare = (from: number, to: number, pinsOf: () => { pin: string; high?: boolean }[]) => {
    for (const m of text.slice(from, to).matchAll(new RegExp(`(${side})\\s*(<=|>=|<|>)(?![<>=])\\s*(${side})`, 'g'))) {
      const [, a, op, b] = m
      if (time.test(a) || time.test(b) || isFixed(a) === isFixed(b)) continue
      const left = isFixed(b),
        at = from + m.index,
        right = at + m[0].length - b.length,
        value = left ? spot(at, a) : spot(right, b),
        limit = left ? spot(right, b) : spot(at, a)
      if (/^-?[\d.]+f?$/.test(value.text) || taken.has(value.text)) continue
      for (const { pin, high } of pinsOf()) seen.push({ value, limit, above: op[0] === '>' === left, pin, high, at })
    }
  }
  const high = (s: string) => (/^(?:HIGH|true|1|255)$/.test(s) ? true : /^(?:LOW|false|0)$/.test(s) ? false : undefined)
  for (const m of text.matchAll(/\bif\s*\(/g)) {
    const open = m.index + m[0].length - 1,
      end = until(text, open),
      [from, to] = body(text, end + 1),
      block = text.slice(from, to)
    // Straight in the block, or through a flag that a write reads somewhere else.
    const flags = [...block.matchAll(/\b([A-Za-z_]\w*)\s*=\s*(true|false|HIGH|LOW|0|1|255)\s*;/g)]
    compare(open + 1, end, () => {
      const direct = writes.filter((w) => w.at >= from && w.at < to && !/\bif\s*\(/.test(text.slice(from, w.at)))
      if (direct.length) return direct.map((w) => ({ pin: w.pin, high: high(w.state.text) }))
      return flags.flatMap(([, name, v]) => writes.filter((w) => new RegExp(`\\b${name}\\b`).test(w.state.text)).slice(0, 1).map((w) => ({ pin: w.pin, high: /^!/.test(w.state.text) ? !high(v) : high(v) })))
    })
  }
  for (const w of writes) {
    const ternary = /\?\s*(\w+)\s*:/.exec(w.state.text)
    compare(w.state.from, w.state.to, () => [{ pin: w.pin, high: ternary ? high(ternary[1]) : true }])
  }

  const groups = new Map<string, Seen[]>()
  for (const s of seen) {
    const key = s.value.text.replace(/\s/g, '') + '>' + s.pin
    groups.set(key, [...(groups.get(key) ?? []), s])
  }
  for (const list of groups.values()) {
    const knobs = new Map<string, Knob>()
    for (const s of list) {
      const k = knobs.get(s.limit.text) ?? { name: s.limit.text, value: value(s.limit.text), at: [] }
      if (!k.at.some((v) => v.from === s.limit.from)) k.at.push(s.limit)
      knobs.set(s.limit.text, k)
    }
    const limits = [...knobs.values()].sort((a, b) => (a.value ?? 0) - (b.value ?? 0)),
      two = limits.length === 2 && list.some((s) => s.above) && list.some((s) => !s.above),
      first = list.find((s) => s.high !== undefined),
      pin = list[0].pin
    loops.push({
      kind: two ? 'hysteresis' : 'threshold',
      line: line(list[0].at),
      value: { name: list[0].value.text, at: list.map((s) => s.value).filter((v, i, all) => all.findIndex((o) => o.from === v.from) === i) },
      limits: limits.slice(0, 4),
      output: { pin, at: writes.filter((w) => w.pin === pin).map((w) => w.state) },
      ...(first && { on: first.above === first.high ? 'above' : 'below' }),
    })
  }
  return loops.sort((a, b) => a.line - b.line).slice(0, 6)
}

type Write = { at: number; end: number; pin: string; state: Spot }
function pids(text: string, writes: Write[], spot: (from: number, t: string) => Spot, line: (at: number) => number, known: Map<string, number>): Loop[] {
  const out: Loop[] = []
  // Every place that reads a name, but not the one that gives it its value.
  const reads = (name: string, from = 0, to = text.length) =>
    [...text.slice(from, to).matchAll(new RegExp(`(?<![\\w.#])${name}\\b(?!\\s*(?:[-+*/]?=(?!=)|\\())`, 'g'))]
      .map((m) => spot(from + m.index, name))
      .filter((s) => !/(?:#[ \t]*define[ \t]+|\b(?:float|double|int|long|const)\s+)$/.test(text.slice(Math.max(0, s.from - 40), s.from)))
  const knob = (name: string, at: Spot[]): Knob => ({ name, value: /^-?[\d.]/.test(name) ? parseFloat(name) : known.get(name), at })
  // Follows a result through a few assignments to the pin it drives.
  const drives = (name: string): Loop['output'] => {
    const names = [name]
    for (let i = 0; i < names.length && i < 6; i++) {
      const uses = new RegExp(`\\b${names[i]}\\b`),
        hit = writes.filter((w) => uses.test(w.state.text))
      if (hit.length) return { pin: hit[0].pin, at: hit.map((w) => w.state) }
      for (const m of text.matchAll(/\b([A-Za-z_]\w*)\s*=(?!=)\s*([^;]+);/g)) if (uses.test(m[2]) && !names.includes(m[1])) names.push(m[1])
    }
  }
  for (const m of text.matchAll(/\bPID\s+(\w+)\s*\(\s*&(\w+)\s*,\s*&(\w+)\s*,\s*&(\w+)\s*,\s*([^,()]+),\s*([^,()]+),\s*([^,()]+),/g)) {
    const [, object, input, output, target, ...k] = m,
      [p, i, d] = k.map((v) => knob(v.trim(), []))
    out.push({ kind: 'pid', line: line(m.index), value: { name: input, at: [] }, limits: [knob(target, [])], gains: { p, i, d }, output: drives(output) ?? { pin: output, at: [] }, library: { object, input, output, target } })
  }
  const names = new Map<string, { p?: string; i?: string; d?: string }>()
  for (const [name, , which, tail] of text.matchAll(/\b(_?[kK]_?)([pPiIdD])(\w{0,8})\b/g)) {
    const g = names.get(tail) ?? {}
    g[which.toLowerCase() as 'p'] ??= name
    names.set(tail, g)
  }
  const lib = out.length > 0
  for (const g of names.values()) {
    if (lib || !g.p || (!g.i && !g.d)) continue
    const error = [...text.matchAll(new RegExp(`\\b(\\w+)\\s*=\\s*(${operand})\\s*-\\s*(${operand})\\s*;`, 'g'))].find((m) => new RegExp(`\\b${g.p}\\b\\s*\\*\\s*${m[1]}\\b|\\b${m[1]}\\b\\s*\\*\\s*${g.p}\\b`).test(text))
    if (!error || time.test(error[2] + ' ' + error[3])) continue
    const [whole, , a, b] = error,
      from = error.index + whole.indexOf(a, whole.indexOf('=')),
      to = error.index + whole.lastIndexOf(b),
      swap = !wanted.test(a) && (wanted.test(b) || known.has(b)) && !known.has(a),
      target = swap ? spot(to, b) : spot(from, a),
      input = swap ? spot(from, a) : spot(to, b),
      result = text.slice(error.index).match(new RegExp(`\\b(\\w+)\\s*=(?!=)[^;]*\\b${g.p}\\b[^;]*;`))
    const gain = (name?: string) => (name ? knob(name, reads(name)) : undefined)
    out.push({
      kind: 'pid',
      line: line(error.index),
      value: { name: input.text, at: [input] },
      limits: [knob(target.text, [target])],
      gains: { p: gain(g.p), i: gain(g.i), d: gain(g.d) },
      output: result ? drives(result[1]) : undefined,
    })
  }
  return out
}

// ---- while it runs ----

// Where the numbers of one loop stand in the memory that `hf_v` and `hf_o` share with the simulation.
export type Slots = { value: number; limits: number[]; gains: { p?: number; i?: number; d?: number }; output?: number }
type File = { name: string; text: string }
export const maxSlots = 32
// In a struct, or Arduino declares the templates a second time. On one line, before the first statement of a file. An #include of its own would move the lines and hide the libraries from Arduino.
const tools = `extern volatile float hf_v[], hf_o[]; extern volatile unsigned long hf_b; struct Hf { template <typename T> static inline T see(unsigned char n, T v) { hf_v[n] = (float)v; return v; } template <typename T> static inline T set(unsigned char n, T v) { if (hf_b >> n & 1) v = (T)hf_o[n]; hf_v[n] = (float)v; return v; } }; `
// The same program, with every number of a loop passing through a place the simulation can read, and the limits and gains
// through one it can also write. No line moves, so what the compiler says still fits.
export function instrument(files: File[]): { files: File[]; loops: (Loop & { file: string; slots: Slots })[] } {
  let next = 0
  const loops: (Loop & { file: string; slots: Slots })[] = []
  const out = files.map((f) => {
    const mine = findLoops(f.text),
      wraps: { from: number; to: number; as: string }[] = [],
      after: string[] = []
    for (const l of mine) {
      if (next + 5 + l.limits.length > maxSlots) break
      const slot = () => next++,
        slots: Slots = { value: slot(), limits: l.limits.map(slot), gains: {}, ...(l.output && { output: slot() }) }
      for (const s of l.value.at) wraps.push({ ...s, as: `Hf::see(${slots.value}, ` })
      l.limits.forEach((k, i) => k.at.forEach((s) => wraps.push({ ...s, as: `Hf::set(${slots.limits[i]}, ` })))
      for (const g of ['p', 'i', 'd'] as const) {
        const k = l.gains?.[g]
        if (!k) continue
        const n = (slots.gains[g] = slot())
        for (const s of k.at) wraps.push({ ...s, as: `Hf::set(${n}, ` })
      }
      if (l.library) {
        const { object, input, output, target } = l.library,
          { p, i, d } = slots.gains
        after.push(`Hf::see(${slots.value}, ${input}); Hf::see(${slots.output}, ${output}); ${target} = Hf::set(${slots.limits[0]}, ${target});`)
        after.push(`{ float p = Hf::set(${p}, (float)${object}.GetKp()), i = Hf::set(${i}, (float)${object}.GetKi()), d = Hf::set(${d}, (float)${object}.GetKd()); if (hf_b & ${(2 ** p! + 2 ** i! + 2 ** d!) >>> 0}UL) ${object}.SetTunings(p, i, d); }`)
      } else for (const s of l.output?.at ?? []) wraps.push({ ...s, as: `Hf::see(${slots.output}, ` })
      loops.push({ ...l, file: f.name, slots })
    }
    if (!wraps.length && !after.length) return f
    // The outer one opens first and closes last.
    const cuts = wraps.flatMap((w) => [
      { at: w.from, text: w.as, open: 1, size: w.to - w.from },
      { at: w.to, text: ')', open: 0, size: w.to - w.from },
    ])
    cuts.sort((a, b) => a.at - b.at || a.open - b.open || (a.open ? b.size - a.size : a.size - b.size))
    const plain = stripCode(f.text).replace(/^[ \t]*#(?:[^\n]*\\\n)*[^\n]*/gm, (d) => d.replace(/[^\n]/g, ' '))
    let text = '',
      at = 0
    cuts.unshift({ at: plain.search(/\S/), text: tools, open: 0, size: 0 })
    for (const c of cuts) {
      text += f.text.slice(at, c.at) + c.text
      at = c.at
    }
    text += f.text.slice(at)
    if (after.length) text = text.replace(/\bvoid(\s+)loop(\s*\()/, 'void$1hf_loop$2') + `\nvoid loop() { hf_loop(); ${after.join(' ')} }\n`
    return { ...f, text }
  })
  if (!loops.length) return { files, loops }
  return {
    files: [...out, { name: 'hf_loops.cpp', text: `volatile float hf_v[${next}], hf_o[${next}];\nvolatile unsigned long hf_b;\n` }],
    loops,
  }
}

// ---- how good it is ----

// One moment of a loop. Times in seconds.
export type Moment = { t: number; value: number; target: number; low?: number; output?: number }
export type Verdict = {
  // From 10% to 90% of the way to the target.
  rise?: number
  // Beyond the target, in percent of the step.
  overshoot?: number
  // When it stays within 5% of the step.
  settle?: number
  // What is left at the end, in the unit of the value.
  error?: number
  // How often the output switched, for each minute.
  switches?: number
  // How much the reading shakes by itself, and the gap between two limits that would calm it.
  noise?: number
  gap?: number
}
export function judge(kind: Loop['kind'], all: Moment[]): Verdict {
  if (all.length < 8) return {}
  const span = all.at(-1)!.t - all[0].t
  if (kind !== 'pid') {
    let switches = 0
    for (let i = 1; i < all.length; i++) if (all[i].output !== undefined && !!all[i].output !== !!all[i - 1].output) switches++
    // The middle of the small steps is the shaking. Large ones are the thing itself moving.
    const steps = all.slice(1).map((m, i) => Math.abs(m.value - all[i].value)).filter((v) => v > 0).sort((a, b) => a - b),
      noise = steps[Math.floor(steps.length / 2)] ?? 0,
      out: Verdict = { switches: span ? Math.round((switches / span) * 60 * 10) / 10 : 0 }
    if (switches > 6 && noise) Object.assign(out, { noise, gap: tidy(noise * 4) })
    return out
  }
  // Since the target was last changed.
  let from = all.length - 1
  while (from > 0 && Math.abs(all[from - 1].target - all[from].target) < 1e-6) from--
  const run = all.slice(from),
    { target, value: start } = run[0],
    step = target - start
  if (run.length < 8 || Math.abs(step) < 1e-6) return {}
  const way = (m: Moment) => (m.value - start) / step,
    at = (share: number) => run.find((m) => way(m) >= share)?.t,
    a = at(0.1),
    b = at(0.9),
    top = Math.max(...run.map(way)),
    lastOut = run.length - 1 - run.slice().reverse().findIndex((m) => Math.abs(way(m) - 1) > 0.05),
    tail = run.slice(-Math.max(3, Math.floor(run.length / 5)))
  return {
    ...(a !== undefined && b !== undefined && { rise: b - a }),
    ...(b !== undefined && { overshoot: Math.max(0, Math.round((top - 1) * 1000) / 10) }),
    ...(run.some((m) => Math.abs(way(m) - 1) > 0.05) && lastOut < run.length - 3 && { settle: run[lastOut + 1].t - run[0].t }),
    error: tail.reduce((n, m) => n + m.value - m.target, 0) / tail.length,
  }
}
// A round number a person would choose: 1, 2 or 5 with zeros.
function tidy(v: number) {
  const ten = 10 ** Math.floor(Math.log10(v))
  return (v / ten <= 1 ? 1 : v / ten <= 2 ? 2 : v / ten <= 5 ? 5 : 10) * ten
}

// Writes a number that was found by turning a slider into the program, where the name gets its value.
export function keepNumber(text: string, knob: Pick<Knob, 'name' | 'at'>, value: number, library?: Loop['library'], gain?: 'p' | 'i' | 'd'): string | undefined {
  const plain = stripCode(text),
    put = (from: number, to: number) => text.slice(0, from) + asWritten(text.slice(from, to), value) + text.slice(to)
  if (/^-?[\d.]+f?$/.test(knob.name)) {
    const at = library && gain ? undefined : knob.at[0]
    if (at) return put(at.from, at.to)
    // The arguments of the constructor of the library.
    const m = new RegExp(`\\bPID\\s+${library?.object}\\s*\\(([^()]*)\\)`).exec(plain)
    if (!m) return
    let from = m.index + m[0].indexOf('(') + 1
    const args = m[1].split(','),
      n = 3 + 'pid'.indexOf(gain!)
    for (let i = 0; i < n; i++) from += args[i].length + 1
    from += /^\s*/.exec(args[n])![0].length
    return put(from, from + args[n].trim().length)
  }
  if (!/^\w+$/.test(knob.name)) return
  const m = new RegExp(`(?:^[ \\t]*#[ \\t]*define[ \\t]+${knob.name}[ \\t]+\\(?|(?<![\\w.])${knob.name}\\s*=\\s*)(-?[\\d.]+f?)(?![\\w.])`, 'm').exec(plain)
  return m ? put(m.index + m[0].length - m[1].length, m.index + m[0].length) : undefined
}
// 30 stays 30, 2.0 stays a number with a point.
const asWritten = (was: string, v: number) => {
  const s = String(+v.toPrecision(5))
  return (/\./.test(was) && !/\./.test(s) ? s + '.0' : s) + (/f$/.test(was) && /\./.test(was) ? 'f' : '')
}
