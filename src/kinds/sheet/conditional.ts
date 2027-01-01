import { contains, measure, point, rect, raw, cellsOf, styleOf, matches, type Grid, type Rule, type Value, type Style } from './grid'

type Threshold = NonNullable<Rule['bar']>['min']
type Stats = { values: number[]; counts: Map<string, number> }
type Bar = { left: number; width: number; color: string; showValue: boolean }

const keyOf = (v: Value) => typeof v + ':' + (typeof v === 'string' ? v.toLowerCase() : v)
const clamp = (n: number) => Math.max(0, Math.min(1, n))
function threshold(t: Threshold, values: number[]) {
  const low = values[0] ?? 0,
    high = values.at(-1) ?? 0
  if (t.type === 'min') return low
  if (t.type === 'max') return high
  if (t.type === 'num') return Number(t.value) || 0
  const part = clamp(Number(t.value) / 100 || 0)
  if (t.type === 'percent') return low + (high - low) * part
  if (t.type === 'percentile') {
    const i = (values.length - 1) * part,
      a = values[Math.floor(i)] ?? low
    return a + ((values[Math.ceil(i)] ?? a) - a) * (i % 1)
  }
  return undefined
}
function mix(from: string, to: string, ratio: number) {
  return '#' + [1, 3, 5].map((i) => {
    const a = parseInt(from.slice(i, i + 2), 16),
      b = parseInt(to.slice(i, i + 2), 16)
    return Math.round(a + (b - a) * ratio).toString(16).padStart(2, '0')
  }).join('')
}
function dates(v: number, period: Rule['period']) {
  const now = new Date(),
    year = now.getFullYear(),
    month = now.getMonth(),
    day = now.getDate(),
    serial = (y: number, m: number, d: number) => Date.UTC(y, m, d) / 86400000 + 25569,
    today = serial(year, month, day),
    week = today - now.getDay()
  switch (period) {
    case 'yesterday': return v === today - 1
    case 'tomorrow': return v === today + 1
    case 'last7Days': return v >= today - 6 && v <= today
    case 'thisWeek': return v >= week && v < week + 7
    case 'lastWeek': return v >= week - 7 && v < week
    case 'nextWeek': return v >= week + 7 && v < week + 14
    case 'thisMonth': return v >= serial(year, month, 1) && v < serial(year, month + 1, 1)
    case 'lastMonth': return v >= serial(year, month - 1, 1) && v < serial(year, month, 1)
    case 'nextMonth': return v >= serial(year, month + 1, 1) && v < serial(year, month + 2, 1)
    default: return v === today
  }
}
export class ConditionalFormats {
  private stats = new Map<Rule, Stats>()
  private last?: { r: number; c: number; v?: Value; result: { styles: Style[]; bar?: Bar } }
  private grid: Grid
  constructor(grid: Grid) {
    this.grid = grid
  }
  private measure(t: Rule) {
    const known = this.stats.get(t)
    if (known) return known
    const a = rect(t.range),
      values: number[] = [],
      counts = new Map<string, number>(),
      counting = t.op === 'duplicates' || t.op === 'unique'
    for (const block of this.grid.blocks) {
      const { key, b, d } = measure(block),
        r = Math.floor(key / 512) * 64 + 1,
        c = key % 512 * 32 + 1
      if (r > a.b || c > a.d || b < a.r || d < a.c) continue
      for (const k in cellsOf(block)) {
        const p = point(k)
        if (!contains(a, p.r, p.c)) continue
        const cell = raw(block, k, p),
          v = this.grid.values.get(k) ?? (typeof cell === 'object' ? cell.v : typeof cell === 'string' && cell.startsWith('=') ? undefined : cell)
        if (v === undefined || v === '') continue
        if (counting) {
          const key = keyOf(v)
          counts.set(key, (counts.get(key) ?? 0) + 1)
        } else if (typeof v === 'number') values.push(v)
      }
    }
    values.sort((a, b) => a - b)
    const stats = { counts, values }
    this.stats.set(t, stats)
    return stats
  }
  cell(r: number, c: number, v = this.grid.value(r, c), rules = this.grid.meta(r, c).rules) {
    if (this.last?.r === r && this.last.c === c && this.last.v === v) return this.last.result
    const styles: Style[] = []
    let bar: Bar | undefined
    if (v === undefined || v === '') return { styles, bar }
    for (const t of rules) {
      if (t.kind !== 'format') continue
      let applies = false
      if (t.op === 'duplicates' || t.op === 'unique') {
        const count = this.measure(t).counts.get(keyOf(v)) ?? 0
        applies = t.op === 'duplicates' ? count > 1 : count === 1
      } else if (t.op === 'contains') applies = String(v).toLowerCase().includes(String(t.value ?? '').toLowerCase())
      else if (t.op === 'date') applies = typeof v === 'number' && dates(Math.floor(v), t.period)
      else if (t.op === 'top' && typeof v === 'number') {
        const { values } = this.measure(t),
          n = Math.min(values.length, t.percent ? Math.ceil(values.length * Math.min(100, t.rank ?? 10) / 100) : (t.rank ?? 10))
        applies = n > 0 && (t.bottom ? v <= values[n - 1] : v >= values[values.length - n])
      } else if (t.op === 'colorScale' && typeof v === 'number' && t.stops?.length) {
        const { values } = this.measure(t),
          stops = t.stops.flatMap((s) => {
            const n = threshold(s, values)
            return n === undefined ? [] : [{ n, color: s.color }]
          }).sort((a, b) => a.n - b.n)
        if (stops.length !== t.stops.length) continue
        const i = stops.findIndex((s) => v <= s.n),
          a = stops[Math.max(0, i - 1)],
          b = stops[i]
        styles.unshift({ fill: i > 0 ? mix(a.color, b.color, clamp((v - a.n) / (b.n - a.n || 1))) : (b ?? stops.at(-1)!).color })
        applies = true
      } else if (t.op === 'dataBar' && typeof v === 'number' && t.bar && !bar) {
        const { values } = this.measure(t),
          low = threshold(t.bar.min, values),
          high = threshold(t.bar.max, values)
        if (low === undefined || high === undefined) continue
        const axis = low < 0 && high > 0 ? -low / (high - low) : Number(high <= 0),
          end = low === high ? Number(high > 0) : low >= 0 ? clamp((v - low) / (high - low)) : high <= 0
            ? clamp((v - low) / (high - low || 1)) : clamp(axis + v / (high - low || 1)),
          distance = Math.abs(axis - end),
          min = (t.bar.minLength ?? 0) / 100,
          max = (t.bar.maxLength ?? 100) / 100,
          width = distance ? distance * (max - min) + min : 0
        bar = { left: end < axis ? Math.max(0, axis - width) : axis, width: Math.min(width, end < axis ? axis : 1 - axis),
          color: v < 0 ? t.bar.negativeColor ?? t.bar.color : t.bar.color, showValue: t.bar.showValue !== false }
        applies = true
      } else applies = !!matches(t, v)
      if (applies && t.s) styles.unshift(styleOf(this.grid.items, t.s))
      if (applies && t.stop) break
    }
    const result = { styles, bar }
    this.last = { r, c, v, result }
    return result
  }
}
