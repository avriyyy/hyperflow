import { run, type Edit, type Items } from '../../work/model'
import { cellsOf, area, Changes, col, compact, Grid, MAXC, MAXR, num, pages, point, rect, linkPlace, safeLink, type Box, type Page, type Point } from './grid'
import { quote } from './calc'

// Include the sheet on a range once. A quoted string or a function such as LOG10 is never an address.
const refs = /"(?:[^"]|"")*"|(?<![\w.])((?:'(?:[^']|'')+'|[\w.]+)!)?(\$?[A-Z]{1,3}\$?[1-9]\d*)(?::(\$?[A-Z]{1,3}\$?[1-9]\d*))?(?![\w.(])/gi
function mapRefs(f: string, change: (a: string, b: string | undefined, name: string | undefined, prefix: string) => string) {
  return f.replace(refs, (s, t, a, b) =>
    a ? change(a.toUpperCase(), b?.toUpperCase(), t?.slice(0, -1).replace(/^'|'$/g, '').replaceAll("''", "'"), t ?? '') : s,
  )
}
const plain = (s: string) => point(s.replaceAll('$', ''))
const rebuild = (s: string, p: Point) =>
  p.r <= 0 || p.c <= 0 || p.r > MAXR || p.c > MAXC ? '#REF!' : (s.startsWith('$') ? '$' : '') + col(p.c) + (/\$\d/.test(s) ? '$' : '') + p.r
export function offset(f: string, dr: number, dc: number) {
  const shift = (s: string) => {
    const p = plain(s)
    return rebuild(s, { r: p.r + (/\$\d/.test(s) ? 0 : dr), c: p.c + (s.startsWith('$') ? 0 : dc) })
  }
  return mapRefs(f, (a, b, _, prefix) => prefix + shift(a) + (b ? ':' + shift(b) : ''))
}
export function pattern(f: string, p: Point) {
  const rel = (s: string) => {
    const q = plain(s)
    return 'R' + (/\$\d/.test(s) ? q.r : '[' + (q.r - p.r) + ']') + 'C' + (s.startsWith('$') ? q.c : '[' + (q.c - p.c) + ']')
  }
  return mapRefs(f, (a, b, _, prefix) => prefix + rel(a) + (b ? ':' + rel(b) : ''))
}
export function series(g: Grid, a: Box, target: Box, vertical: boolean, auto = true) {
  const changes = new Changes(g)
  for (const p of area(target)) {
    if (p.r >= a.r && p.r <= a.b && p.c >= a.c && p.c <= a.d) continue
    const h = a.b - a.r + 1,
      w = a.d - a.c + 1,
      r = a.r + ((((p.r - a.r) % h) + h) % h),
      c = a.c + ((((p.c - a.c) % w) + w) % w)
    const v = g.get(r, c),
      first = vertical ? g.get(a.r, c) : g.get(r, a.c),
      last = vertical ? g.get(a.b, c) : g.get(r, a.d),
      n = vertical ? h : w
    if (v.f) v.f = offset(v.f, p.r - r, p.c - c)
    else if (
      auto &&
      typeof v.v === 'number' &&
      typeof first.v === 'number' &&
      typeof last.v === 'number' &&
      (n > 1 || g.style(r, c).format === 'date')
    )
      v.v = first.v + (vertical ? p.r - a.r : p.c - a.c) * (n > 1 ? (last.v - first.v) / (n - 1) : 1)
    else if (auto && typeof v.v === 'string')
      v.v = v.v.replace(/\d+$/, (s) => String(+s + (vertical ? p.r - r : p.c - c)).padStart(s.length, '0'))
    changes.put(p, compact(v))
  }
  return changes.edits()
}
// Two sheets can swap names in one step, so every name first becomes one nobody has.
export function renamed(items: Items, names: { page: Page; before: string }[]) {
  const out: Edit[] = [],
    next: Items = new Map(items)
  const step = (page: Page, from: string, to: string) => {
    const edits = structure(next, { ...page, name: from }, 'r', 1, 'rename', 1, to)
    for (const [id, v] of run(next, edits).now) v ? next.set(id, v) : next.delete(id)
    out.push(...edits)
  }
  if (names.length === 1) step(names[0].page, names[0].before, names[0].page.name)
  else {
    for (const { page, before } of names) step(page, before, '~' + page.id)
    for (const { page } of names) step(page, '~' + page.id, page.name)
  }
  return out
}
export function structure(
  items: Items,
  page: Page,
  axis: 'r' | 'c',
  at: number,
  kind: 'insert' | 'delete' | 'move' | 'rename',
  to = at,
  name = '',
) {
  const edits: Edit[] = [],
    isRow = axis === 'r'
  const index = (n: number) =>
    kind === 'insert'
      ? n >= at
        ? n + 1
        : n
      : kind === 'delete'
        ? n === at
          ? 0
          : n > at
            ? n - 1
            : n
        : kind !== 'move'
          ? n
          : n === at
            ? to
            : n > at && n <= to
              ? n - 1
              : n < at && n >= to
                ? n + 1
                : n
  const shift = (p: Point) => ({ ...p, [axis]: index(p[axis]) })
  const change = (f: string, local: boolean) =>
    mapRefs(f, (a, b, sheet, prefix) => {
      const suffix = a + (b ? ':' + b : '')
      if (sheet ? sheet.toLowerCase() !== page.name.toLowerCase() : !local) return prefix + suffix
      if (kind === 'rename') return (sheet ? quote(name) + '!' : '') + suffix
      const x = shift(plain(a)),
        y = b && shift(plain(b))
      if (y && x[axis] !== y[axis]) {
        if (!x[axis]) x[axis] = at
        if (!y[axis]) y[axis] = at - 1
      }
      if (!x[axis] || (y && !y[axis])) return '#REF!'
      return prefix + rebuild(a, x) + (b && y ? ':' + rebuild(b, y) : '')
    })
  for (const other of pages(items)) {
    const g = new Grid(items, other),
      patch = new Changes(g),
      local = other.id === page.id
    if (local && kind !== 'rename')
      for (const block of g.blocks)
        for (const k in cellsOf(block)) {
          const p = point(k)
          if (index(p[axis]) !== p[axis]) patch.put(p, null)
        }
    for (const block of g.blocks)
      for (const k in cellsOf(block)) {
        const p = point(k),
          q = local ? shift(p) : p
        if (!q[axis]) continue
        const v = g.get(p.r, p.c),
          f = v.f && change(v.f, local)
        const place = v.link && linkPlace(v.link),
          link = place ? safeLink(change(quote(place.sheet) + '!' + place.address, false)) : v.link
        if (f !== v.f || link !== v.link || p[axis] !== q[axis]) patch.put(q, compact({ ...v, f, link }))
      }
    edits.push(...patch.edits())
  }
  if (kind === 'rename') return [...edits, { id: page.id, set: { name } }] as Edit[]
  const key = (s: string) => {
    const n = index(isRow ? +s : num(s))
    return n ? (isRow ? String(n) : col(n)) : ''
  }
  const moved = (obj?: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(obj ?? {})
        .map(([k, v]) => [key(k), v])
        .filter(([k]) => k),
    )
  const set: Record<string, unknown> = isRow
    ? { heights: moved(page.heights), hiddenRows: page.hiddenRows?.map(index).filter(Boolean) ?? [] }
    : { widths: moved(page.widths), columns: moved(page.columns), hiddenColumns: page.hiddenColumns?.map(key).filter(Boolean) ?? [] }
  if (page.print) {
    const print = { ...page.print }
    if (print.area) print.area = print.area.map((s) => change(s, true)).filter((s) => !s.includes('#'))
    if (isRow && print.repeatRows) {
      const rows = change(print.repeatRows.split(':').map((r) => 'A' + r).join(':'), true)
      const [first, last = first] = rows.replaceAll('A', '').split(':')
      print.repeatRows = rows.includes('#') ? undefined : Math.min(+first, +last) + ':' + Math.max(+first, +last)
    }
    set.print = print
  }
  set.merges = page.merges?.map((s) => change(s, true)).filter((s) => !s.includes('#')) ?? []
  for (const field of ['sort', 'filter'] as const) {
    const obj = page[field]
    if (obj) {
      const column = isRow ? obj.column : key(obj.column),
        range = obj.range && change(obj.range, true)
      set[field] = column && !range?.includes('#') ? { ...obj, column, range } : null
    }
  }
  edits.push({ id: page.id, set })
  for (const item of items.values()) {
    if (item.type === 'comment' && item.on === page.id && typeof item.quote === 'string' && /^[A-Z]+\d+$/.test(item.quote))
      edits.push({ id: item.id, set: { quote: change(item.quote, true) } })
    if (item.in !== page.id || typeof item.range !== 'string') continue
    const range = change(item.range, true),
      set: Record<string, unknown> = { range }
    if (item.type === 'chart') set.anchor = change(String(item.anchor), true).replace('#REF!', String(item.anchor))
    if (!isRow && item.type === 'table')
      for (const k of ['types', 'choices']) if (item[k]) set[k] = moved(item[k] as Record<string, unknown>)
    edits.push(range.includes('#') ? { id: item.id, drop: true } : { id: item.id, set })
  }
  return edits
}

export function ordered(g: Grid) {
  const { sort, filter } = g.page
  if (!sort && !filter && !g.page.hiddenRows?.length) return
  const hidden = new Set(g.page.hiddenRows)
  let rows = Array.from({ length: g.b }, (_, i) => i + 1)
  const data = (range?: string) => (range ? rect(range) : { r: 1, b: g.b })
  if (sort) {
    const { r, b } = data(sort.range),
      c = num(sort.column)
    const sorted = rows.slice(r, b).map((row) => ({ row, v: g.value(row, c) ?? '' }))
    const cmp = new Intl.Collator(g.page.locale ?? 'en-US', { numeric: true, sensitivity: 'base' })
    sorted.sort(
      (a, b) =>
        (sort.descending ? -1 : 1) *
        (typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : cmp.compare(String(a.v), String(b.v))),
    )
    sorted.forEach((v, i) => (rows[r + i] = v.row))
  }
  if (filter) {
    const { r, b } = data(filter.range),
      c = num(filter.column),
      text = filter.text.toLowerCase()
    rows = rows.filter((row) => row <= r || row > b || g.text(row, c).toLowerCase().includes(text))
  }
  return rows.filter((r) => !hidden.has(r))
}
