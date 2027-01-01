import type { Model } from '@ironcalc/wasm'
import type { Items, Item } from '../../work/model'
import {
  cellsOf,
  col,
  Grid,
  measure,
  pages,
  point,
  raw,
  tile,
  unpack,
  type Point,
  type Block,
  type Entry,
  type Value,
  type Values,
} from './grid'

export const quote = (name: string) => "'" + name.replaceAll("'", "''") + "'"
export const absolute = (range: string) => range.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')
// IronCalc understands these Excel equivalents. Never rewrite quoted strings.
export function excel(f: string) {
  return f
    .replace(
      /"(?:[^"]|"")*"|\bCOUNTUNIQUE\(([^()]*)\)|\bJOIN\(("(?:[^"]|"")*"|[^,()]+),|\b(FLATTEN|TO_TEXT)\(([^()]*)\)/gi,
      (s, range, separator, name, arg) => {
        if (s[0] === '"') return s
        if (separator) return 'TEXTJOIN(' + separator + ',FALSE,'
        if (range) return 'IFERROR(ROWS(UNIQUE(TOCOL(' + range + ',1))),0)'
        return name?.toUpperCase() === 'FLATTEN' ? 'TOCOL(' + arg + ')' : '(' + arg + '&"")'
      },
    )
    .replace(/"(?:[^"]|"")*"|(?:_xlfn\.|_xlws\.)+|\b(?:REGEXMATCH|SPLIT|ARRAYFORMULA)(?=\s*\()/gi, (s) =>
      s[0] === '"'
        ? s
        : s[0] === '_'
          ? ''
          : s.toUpperCase() === 'SPLIT'
            ? 'TEXTSPLIT'
            : s.toUpperCase() === 'REGEXMATCH'
              ? 'REGEXTEST'
              : '',
    )
}
// A lookup in whole columns, such as A:N, walks a million rows for every cell. The rows that hold
// something are enough, except where the empty ones are counted.
const columns = /"(?:[^"]|"")*"|'(?:[^']|'')*'|\[[^\]]*\]|(?<![\w.$:])(\$?[A-Z]{1,3}):(\$?[A-Z]{1,3})(?![\w.(:$!])/gi
export const bounded = (f: string, rows: number) =>
  !f.includes(':') || /\b(ROWS|COUNTBLANK)\s*\(/i.test(f) ? f : f.replace(columns, (s, a, b) => (a ? a + '$1:' + b + '$' + rows : s))
// A power of two, so it seldom changes while someone types: every change means a new workbook.
const depth = (grids: Grid[], last: number) => {
  for (const g of grids) for (const b of g.blocks) last = Math.max(last, measure(b).b)
  let rows = 1024
  while (rows < last + 64) rows *= 2
  return Math.min(rows, 1048576)
}
export type Patch = { id: string; data?: Item; cells?: Record<string, Entry | null> }
export function delta(old: Items, items: Items) {
  const out: Patch[] = []
  for (const [id, i] of items) {
    if (!['sheet', 'block', 'name'].includes(i.type)) continue
    const prev = old.get(id)
    if (i === prev) continue
    if (i.type === 'block' && prev?.type === 'block' && i.in === prev.in && i.rows === prev.rows && i.start === prev.start) {
      const a = (prev as Block).cells,
        b = (i as Block).cells,
        cells: Record<string, Entry | null> = {}
      for (const k in a) if (!(k in b)) cells[k] = null
      for (const k in b)
        if (a[k] !== b[k] && (!(k in a) || unpack(a[k]).v !== unpack(b[k]).v || unpack(a[k]).f !== unpack(b[k]).f)) cells[k] = b[k]
      if (Object.keys(cells).length) out.push({ id, cells })
    } else out.push({ id, data: i })
    old.set(id, i)
  }
  for (const id of old.keys())
    if (!items.has(id)) {
      out.push({ id })
      old.delete(id)
    }
  return out
}
export function applyDelta(items: Items, changes: Patch[]) {
  for (const { id, data, cells } of changes) {
    if (data) items.set(id, data)
    else if (cells) {
      const i = items.get(id) as Block,
        next = { ...i.cells }
      for (const [a, v] of Object.entries(cells))
        if (v === null) delete next[a]
        else next[a] = v
      items.set(id, { ...i, cells: next })
    } else items.delete(id)
  }
}
// Large filled columns often have one independent operation per row. Keep
// numeric arithmetic on this path, and delegate coercion and chains to WASM.
const simple = /^=\$?([A-Z]{1,3})\$?(\d+)\s*([-+*/])\s*(?:\$?([A-Z]{1,3})\$?(\d+)|(-?\d+(?:\.\d+)?))$/
type Operation = {
  key: string
  left: string
  l: number
  leftPoint: Point
  right: string
  r: number
  rightPoint: Point
  constant: number
  op: string
}
const plans = new WeakMap<Block, Operation[] | null>()
function plan(block: Block) {
  const known = plans.get(block)
  if (known !== undefined) return known
  const list: Operation[] = []
  for (const key of measure(block).formulas) {
    const m = simple.exec(unpack(raw(block, key)).f!)
    if (!m) {
      plans.set(block, null)
      return null
    }
    const left = m[1] + m[2],
      right = m[4] ? m[4] + m[5] : ''
    const leftPoint = point(left),
      rightPoint = right ? point(right) : leftPoint
    list.push({ key, left, leftPoint, l: tile(leftPoint), right, rightPoint, r: tile(rightPoint), constant: +m[6], op: m[3] })
  }
  plans.set(block, list)
  return list
}
function numeric(g: Grid, t: number, k: string, p: Point) {
  const blocks = g.tiles.get(t)
  if (blocks)
    for (const block of blocks) {
      const v = raw(block, k, p)
      if (v !== undefined) return typeof v === 'object' ? v.v : v
    }
}
function arithmetic(grids: Grid[]) {
  const out: Values = new Map()
  for (const g of grids) {
    const values = new Map<string, Value>()
    out.set(g.page.id, values)
    for (const block of g.blocks) {
      const list = plan(block)
      if (!list) return
      for (const { key, left, l, leftPoint, op, right, r, rightPoint, constant } of list) {
        const x = numeric(g, l, left, leftPoint),
          y = right ? numeric(g, r, right, rightPoint) : constant
        if (typeof x !== 'number' || typeof y !== 'number') return
        const v = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : y === 0 ? '#DIV/0!' : x / y
        values.set(key, typeof v === 'number' && !Number.isFinite(v) ? '#NUM!' : v)
      }
    }
  }
  return out
}
function result(m: Model, index: number, r: number, c: number): Value {
  const type = m.getCellType(index, r, c),
    s = m.getFormattedCellValue(index, r, c)
  if (type === 4) return s === 'TRUE'
  if (type === 1 && Number.isFinite(+s)) return +s
  return s
}
function input(m: Model, index: number, key: string, entry: Entry | null, rows: number) {
  const { r, c } = point(key),
    { v, f } = unpack(entry ?? undefined)
  m.setUserInput(index, r, c, f ? bounded(excel(f), rows) : v === undefined ? '' : typeof v === 'string' ? "'" + v : String(v))
  // getFormattedCellValue is the only numeric result accessor in 0.9.1.
  if (f) m.updateRangeStyle({ sheet: index, row: r, column: c, width: 1, height: 1 }, 'num_fmt', '0.00000000000000E+00')
}
export class Engine {
  model?: Model
  structure = ''
  // The last row a spilled result reached.
  spilled = 1
  blocks = new Map<string, Block>()
  dispose() {
    this.model?.free()
    this.model = undefined
    this.blocks.clear()
  }
  run(items: Items, load: () => typeof Model): Values {
    const grids = pages(items).map((p) => new Grid(items, p))
    const formulaCount = grids.reduce((n, g) => n + g.blocks.reduce((n, b) => n + measure(b).formulas.length, 0), 0)
    const fast = !formulaCount || formulaCount >= 2048 ? arithmetic(grids) : undefined
    if (fast) {
      this.dispose()
      return fast
    }
    const rows = depth(grids, this.spilled)
    const structure = rows + JSON.stringify(grids.map((g) => [g.page.id, g.page.name, g.names]))
    if (!this.model || structure !== this.structure) {
      this.dispose()
      const Model = load(),
        m = (this.model = new Model('Sheet', 'en', 'UTC', 'en'))
      this.structure = structure
      m.pauseEvaluation()
      grids.forEach((g, i) => {
        if (i) m.newSheet()
        m.renameSheet(i, '_hf_' + i + '_' + g.page.id.slice(0, 10))
      })
      grids.forEach((g, i) => m.renameSheet(i, g.page.name))
      for (const g of grids)
        for (const n of g.names)
          try {
            m.newDefinedName(n.name, undefined, quote(g.page.name) + '!' + absolute(n.range))
          } catch {
            /* check reports invalid names */
          }
    }
    const m = this.model!
    for (const [id, old] of this.blocks) {
      const block = items.get(id) as Block | undefined
      if (old === block) continue
      const index = grids.findIndex((g) => g.page.id === old.in)
      for (const k in cellsOf(old)) if (!block || block.in !== old.in || raw(block, k) === undefined) input(m, index, k, null, rows)
      if (!block || block.in !== old.in) this.blocks.delete(id)
    }
    grids.forEach((g, i) => {
      for (const block of g.blocks) {
        const old = this.blocks.get(block.id)
        if (block === old) continue
        const cells = cellsOf(block)
        for (const key in cells) if (!old || cells[key] !== raw(old, key)) input(m, i, key, cells[key], rows)
        this.blocks.set(block.id, block)
      }
    })
    m.evaluate()
    m.flushSendQueue()
    const out: Values = new Map()
    let deepest = 1
    grids.forEach((g, i) => {
      const values = new Map<string, Value>()
      out.set(g.page.id, values)
      for (const block of g.blocks)
        for (const key of measure(block).formulas) {
          const p = point(key),
            shape = m.getCellArrayStructure(i, p.r, p.c)
          const [w, h] = typeof shape === 'object' && 'DynamicAnchor' in shape ? shape.DynamicAnchor : [1, 1]
          if (w * h > 1000000) {
            values.set(key, '#SPILL!')
            continue
          }
          deepest = Math.max(deepest, p.r + h - 1)
          for (let y = 0; y < Math.max(1, h); y++)
            for (let x = 0; x < Math.max(1, w); x++) values.set(col(p.c + x) + (p.r + y), result(m, i, p.r + y, p.c + x))
        }
    })
    if (deepest <= rows) return out
    this.spilled = deepest
    return this.run(items, load)
  }
}
let loaded: typeof Model | undefined
export function nodeModel() {
  if (loaded) return loaded
  // From where this file is, because an app that was opened from a menu runs in any folder.
  const req = process.getBuiltinModule('node:module')!.createRequire(import.meta.url)
  const iron = req('@ironcalc/wasm') as typeof import('@ironcalc/wasm')
  iron.initSync({ module: req('node:fs').readFileSync(req.resolve('@ironcalc/wasm/wasm_bg.wasm')) })
  return (loaded = iron.Model)
}
export const cache = new WeakMap<Items, { snapshot: Items; values: Values }>()
export function calculated(items: Items): Values {
  const prior = cache.get(items)
  if (prior && prior.snapshot.size === items.size && [...items].every(([id, i]) => prior.snapshot.get(id) === i)) return prior.values
  if (typeof process === 'undefined') return prior?.values ?? new Map()
  const engine = new Engine()
  try {
    const values = engine.run(items, nodeModel)
    cache.set(items, { snapshot: new Map(items), values })
    return values
  } finally {
    engine.dispose()
  }
}
export type Results = [string, string, Value | null][]
export function different(prev: Values, next: Values) {
  const out: Results = []
  for (const [id, list] of next) {
    const old = prev.get(id)
    for (const [key, v] of list) if (old?.get(key) !== v) out.push([id, key, v])
  }
  for (const [id, list] of prev) {
    const found = next.get(id)
    for (const key of list.keys()) if (!found?.has(key)) out.push([id, key, null])
  }
  return out
}

export type Batch = { changes: Results; numeric: [string, Float64Array][] }
// Structured cloning a hundred thousand nested arrays can hold up typing.
// Pack large numeric changes in transferable pairs of address and value.
export function batch(changes: Results): Batch {
  if (changes.length < 4096) return { changes, numeric: [] }
  const counts = new Map<string, number>()
  for (const [id, , v] of changes) if (typeof v === 'number') counts.set(id, (counts.get(id) ?? 0) + 2)
  const buffers = new Map([...counts].map(([id, n]) => [id, new Float64Array(n)]))
  const other: Results = []
  for (const change of changes) {
    const [id, key, v] = change
    if (typeof v !== 'number') {
      other.push(change)
      continue
    }
    const buffer = buffers.get(id)!,
      i = counts.get(id)! - 2,
      { r, c } = point(key)
    counts.set(id, i)
    buffer[i] = r * 16384 + c - 1
    buffer[i + 1] = v
  }
  return { changes: other, numeric: [...buffers] }
}
export function receive(values: Values, batch: Batch) {
  function list(id: string) {
    let list = values.get(id)
    if (!list) values.set(id, (list = new Map()))
    return list
  }
  for (const [id, k, v] of batch.changes) {
    const target = list(id)
    if (v === null) target.delete(k)
    else target.set(k, v)
  }
  for (const [id, a] of batch.numeric) {
    const target = list(id)
    for (let i = 0; i < a.length; i += 2) target.set(col((a[i] % 16384) + 1) + Math.floor(a[i] / 16384), a[i + 1])
  }
}
