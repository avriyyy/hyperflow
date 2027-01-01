import { keep, keepChoice, pieceChoice, pieceInto } from '../../library/keep'
import { partPicker } from '../../work/part-picker'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ClipboardEvent } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpAZ,
  Bold,
  ChartColumn,
  CheckSquare,
  ChevronDown,
  Download,
  Filter,
  Grid2x2,
  Italic,
  Link2,
  Lock,
  Merge,
  MessageSquare,
  MoreHorizontal,
  PaintBucket,
  Plus,
  Redo2,
  Search,
  Sigma,
  Underline,
  Undo2,
  WrapText,
} from 'lucide-react'
import type { EditorProps } from '../../work/editor'
import { newId, slot, run as applyEdits, type Edit, type Items, type Item } from '../../work/model'
import {
  Button,
  Color,
  Dialog,
  download,
  Menu,
  Num,
  Props,
  Row,
  Section,
  Select,
  Switch,
  Text,
  Top,
  toast,
  type Choice,
} from '../../work/parts'
import { Font } from '../../work/font'
import { useInside, type WorkFile } from '../../work/file'
import { tools } from '../../work/draw'
import {
  cellsOf,
  Changes,
  address,
  area,
  box,
  charts,
  groupings,
  legends,
  col,
  compact,
  contains,
  display,
  formats,
  Grid,
  safeLink,
  linkPlace,
  MAXC,
  MAXR,
  num,
  pageName,
  printSchema,
  pages,
  point,
  range,
  rect,
  ref,
  types,
  type Block,
  type Box,
  type Page,
  type Point,
  type Style,
  type Values,
} from './grid'
import { cache, delta, receive, type Patch, type Batch } from './calc'
import { headers, margins } from './excel-print'
import { ConditionalRules } from './rule-editor'
import { chartDrawing } from './draw'
import { series, structure, offset } from './operations'
import { left, paint, refColors, top, View } from './canvas'
import { useHand } from '../../work/crew/hand'
import { setFine } from '../../work/desk'
import { mentionChoice, mentionSelection } from '../../work/mention'
import { sheetHand } from './crew'
import { copy, entered, paste, Styles, validate } from './paste'
import './sheet.css'
import { keepView, viewOf } from '../../work/spot'

const functions = [
  'SUM(number1, number2, …)',
  'SUMIF(range, criteria, sum_range)',
  'SUMIFS(sum_range, criteria_range, criteria, …)',
  'SUMPRODUCT(array1, array2, …)',
  'SUBTOTAL(function_num, ref1, …)',
  'AVERAGE(number1, number2, …)',
  'AVERAGEIF(range, criteria, average_range)',
  'ABS(number)',
  'AND(logical1, logical2, …)',
  'COUNT(value1, value2, …)',
  'COUNTA(value1, value2, …)',
  'COUNTIF(range, criteria)',
  'COUNTIFS(range, criteria, …)',
  'CONCAT(text1, text2, …)',
  'DATE(year, month, day)',
  'DAY(date)',
  'EOMONTH(start_date, months)',
  'FILTER(array, include, if_empty)',
  'IF(test, if_true, if_false)',
  'IFS(test, value, …)',
  'IFERROR(value, fallback)',
  'INDEX(array, row, column)',
  'LEFT(text, count)',
  'LEN(text)',
  'MAX(number1, number2, …)',
  'MATCH(value, array, match_type)',
  'MIN(number1, number2, …)',
  'MONTH(date)',
  'NOW()',
  'NPV(rate, values)',
  'OR(logical1, logical2, …)',
  'PMT(rate, nper, pv)',
  'RIGHT(text, count)',
  'ROUND(number, digits)',
  'SORT(array, index, order)',
  'TEXT(value, format)',
  'TEXTJOIN(delimiter, ignore_empty, text, …)',
  'TODAY()',
  'TRIM(text)',
  'UNIQUE(array)',
  'VLOOKUP(value, table, column, approximate)',
  'XLOOKUP(value, keys, results, if_missing)',
  'YEAR(date)',
]
const options = (values: readonly string[]) => values.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))
const first = { r: 1, c: 1 }
const clamp = (v: number, max: number) => Math.min(max, Math.max(1, v))
const edit = (item: Item, set: Record<string, unknown>): Edit => ({ id: item.id, set })
const make = (data: Record<string, unknown>): Edit => ({ id: newId(), data: { at: 'a0', ...data } })
type Popup = { x: number; y: number; choices?: { label: string; color?: string }[]; p?: Point }
type Drag = {
  kind: 'column' | 'row' | 'select' | 'fill' | 'point' | 'resizeX' | 'resizeY' | 'chart'
  p: Point
  x: number
  y: number
  size?: number
  id?: string
  before?: string
  after?: string
}
type Modal = 'find' | 'filter' | 'rename' | 'comment' | 'name' | 'table' | 'choice' | 'move row' | 'move column' | 'delete' | 'rule' | 'link' | 'note' | 'unprotect'

// Subscribe to the sheet and its children by id. A change to one tile is
// compared with its previous version before it crosses the worker boundary.
function useBook(file: WorkFile) {
  const top = useInside(file),
    [version, update] = useState(0)
  const send = useRef<(patches: Patch[]) => void>(() => {}),
    sent = useRef<Items>(new Map()),
    values = useRef<Values>(new Map())
  const [tick, refresh] = useState(0)
  const tabs = useMemo(() => pages(file.items), [file, top, version])
  const key = tabs.map((t) => t.id).join()
  useLayoutEffect(() => {
    const change = () => update((n) => n + 1)
    const listeners = [...file.items.keys(), ...tabs.map((t) => 'in:' + t.id)].map((k) => file.on(k, change))
    return () => listeners.forEach((stop) => stop())
  }, [file, top, key, version])
  useEffect(() => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    // A large paste or initial load is cloned a few tiles at a time. Let the
    // browser paint and dispatch keyboard events between messages.
    const queue: Patch[] = []
    let timer = 0
    function flush() {
      timer = 0
      const patches = queue.splice(0, 80)
      worker.postMessage({ patches, more: queue.length > 0 })
      if (queue.length) timer = window.setTimeout(flush, 0)
    }
    send.current = (changes) => {
      queue.push(...changes)
      if (!timer) {
        if (queue.length > 80) timer = window.setTimeout(flush, 0)
        else flush()
      }
    }
    worker.onmessage = ({ data }: { data: Batch & { error?: string } }) => {
      if (data.error) {
        toast.show('Calculation failed. ' + data.error)
        return
      }
      receive(values.current, data)
      cache.set(file.items, { snapshot: new Map(file.items), values: values.current })
      if (data.changes.length || data.numeric.length) refresh((n) => n + 1)
    }
    worker.onerror = () => toast.show('Could not start the calculation worker.')
    return () => {
      clearTimeout(timer)
      worker.terminate()
      sent.current.clear()
      values.current.clear()
    }
  }, [file])
  useEffect(() => {
    const changes = delta(sent.current, file.items)
    if (changes.length) send.current(changes)
  }, [file, version, top])
  return { tabs, version, tick, values: values.current }
}
export default function SheetEditor(props: EditorProps) {
  const { file, part } = props,
    book = useBook(file)
  const visible = book.tabs.filter((p) => !p.state)
  const active = visible.find((p) => p.id === part || p.id === file.get(part ?? '')?.in) ?? visible[0] ?? book.tabs[0]
  if (!active) return <Button onClick={() => file.edit([make({ type: 'sheet', name: 'Sheet 1' })], 'Added sheet')}>Add sheet</Button>
  return <Editor key={active.id} {...props} {...book} page={active} />
}
function Editor({
  file,
  page,
  tabs,
  openPart,
  select,
  values,
  tick,
  version,
  brand,
  part,
  cell: wanted,
}: EditorProps & ReturnType<typeof useBook> & { page: Page }) {
  const g = useMemo(() => new Grid(file.items, page, values), [file, page, tabs, version, tick])
  const view = useMemo(() => new View(g), [page, g.b, page.sort || page.filter ? g : null])
  const pictures = useMemo(
    () => new Map(g.charts.map((t) => [t.id, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(chartDrawing(g, t).svg)])),
    [g],
  )
  const comments = useMemo(() => [...file.items.values()].filter((i) => i.type === 'comment' && i.on === page.id && !i.done), [g])
  const markers = useMemo(() => new Set(comments.map((i) => String(i.quote))), [comments])
  const grid = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    bar = useRef<HTMLInputElement>(null),
    drag = useRef<Drag | null>(null)
  const [seen] = useState(() => viewOf<{ x: number; y: number; at: Point; to: Point }>(file.id, page.id))
  const [anchor, start] = useState(seen?.at ?? first),
    [end, finish] = useState(seen?.to ?? first),
    [whole, setWhole] = useState(''),
    [preview, setPreview] = useState<Box>()
  const [draft, write] = useState<string>(),
    [jump, jumping] = useState<string>(),
    [popup, menu] = useState<Popup>(),
    [gridFocused, setGridFocused] = useState(false),
    [hoverNote, setHoverNote] = useState<{ key: string; text: string; x: number; y: number }>()
  const [modal, show] = useState<Modal>(),
    [chartId, choose] = useState(part),
    [query, search] = useState(''),
    [linkError, setLinkError] = useState(false),
    [replace, substitute] = useState(''),
    [saving, save] = useState(false)
  const visible = tabs.filter((t) => !t.state || t.id === page.id),
    protectedSheet = !!page.protection && page.protection.sheet !== false,
    sheet = page.id,
    { r, c } = anchor,
    k = col(c),
    key = address(anchor),
    a = box(anchor, end),
    single = a.b === a.r && a.c === a.d
  const cell = g.get(r, c),
    href = cell.link && safeLink(cell.link),
    style = g.style(r, c),
    cellMeta = g.meta(r, c),
    table = g.tables.find((t) => contains(rect(t.range), r, c)),
    chart = g.charts.find((i) => i.id === chartId)
  const merged = g.merges.find((b) => contains(b, r, c)),
    selected = preview ?? (single && merged ? merged : a)
  const locked = protectedSheet && g.locked(r, c),
    hideFormula = locked && style.hideFormula
  const value = (hideFormula ? g.text(r, c) : cell.f) ?? (typeof cell.v === 'number' && page.locale === 'id-ID' ? String(cell.v).replace('.', ',') : String(cell.v ?? ''))
  const text = draft ?? value,
    formula = text.startsWith('=')
  const partial = formula ? text.match(/[a-z_]+$/i)?.[0] : undefined
  const matches = partial ? functions.filter((s) => s.startsWith(partial.toUpperCase())).slice(0, 6) : []
  const suggestion = functions.find((s) => s.startsWith((text.match(/([A-Z]+)\([^()]*$/i)?.[1]?.toUpperCase() ?? '!') + '('))
  const focus = () => grid.current?.focus({ preventScroll: true })
  const run = (edits: Edit[], label: string, join?: string) => {
    if (file.readOnly) return
    if (protectedSheet) {
      for (const [id, item] of applyEdits(file.items, edits).now) {
        const before = file.get(id)
        if (item?.type === 'style' || item?.type === 'comment' || (before?.type === 'comment' && !item)) continue
        if (item?.type !== 'block' || item.in !== page.id) return toast.show('This sheet is protected.')
        const old = before ? cellsOf(before as Block) : {},
          next = cellsOf(item as Block)
        for (const k of new Set([...Object.keys(old), ...Object.keys(next)])) {
          const p = point(k)
          if (g.locked(p.r, p.c) && JSON.stringify(old[k]) !== JSON.stringify(next[k]))
            return toast.show(address(p) + ' is locked on this protected sheet.')
        }
      }
    }
    file.edit(edits, label, join)
  }
  function setPrint(key: string, value: unknown) {
    const print = printSchema.safeParse({ ...page.print, [key]: value })
    if (!print.success) return toast.show('Check the page setup value.')
    setPage({ print: print.data }, 'Changed page setup')
  }
  const setPage = (set: Record<string, unknown>, label: string, join?: string) => run([edit(page, set)], label, join)
  function guard(fn: () => void) {
    try {
      fn()
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e))
    }
  }
  function reveal(p: Point) {
    const el = grid.current!
    el.scrollLeft = view.x.reveal(p.c, el.clientWidth)
    el.scrollTop = view.y.reveal(p.r, el.clientHeight)
  }
  function selectCell(p: Point, extend = false, scroll = true) {
    const m = g.merges.find((a) => contains(a, p.r, p.c))
    const next = m ? { r: m.r, c: m.c } : p
    if (!extend) start(next)
    finish(next)
    setWhole('')
    choose(undefined)
    select([page.id])
    if (scroll) reveal(next)
  }
  useEffect(() => {
    if (wanted?.in === page.id) selectCell(point(wanted.at))
  }, [wanted])
  function move(dy: number, dx: number, extend = false, edge = false) {
    let { r, c } = extend ? end : anchor
    if (merged && !extend) {
      if (dx > 0) c = merged.d
      if (dy > 0) r = merged.b
    }
    if (edge) {
      const full = g.value(r, c) !== undefined && g.value(r + dy, c + dx) !== undefined
      for (let n = 0; n < Math.max(g.d, g.b) + 1; n++) {
        const nr = r + dy,
          nc = c + dx
        if (nr < 1 || nc < 1 || nr > g.b || nc > g.d) break
        const filled = g.value(nr, nc) !== undefined
        if (full && !filled) break
        r = nr
        c = nc
        if (!full && filled) break
      }
    } else {
      if (dy) r = view.y.id(clamp(view.y.index(r) + dy, view.y.count))
      if (dx)
        do {
          c = clamp(c + dx, MAXC)
        } while (!g.width(c) && c > 1 && c < MAXC)
    }
    selectCell({ r, c }, extend)
  }
  function pick(a: Box) {
    choose(undefined)
    select([page.id])
    start({ r: a.r, c: a.c })
    finish({ r: a.b, c: a.d })
    setWhole('')
    reveal(a)
  }
  const caret = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (caret.current !== undefined) {
      bar.current?.setSelectionRange(caret.current, caret.current)
      caret.current = undefined
    }
  }, [draft])
  function begin(v: string) {
    if (file.readOnly || locked) return
    bar.current?.focus()
    caret.current = v.length
    write(v)
  }
  function entry(p: Point, raw: string) {
    const styles = new Styles(g),
      patch = new Changes(g),
      v = entered(g, p, raw, styles)
    validate(g, p, v)
    patch.put(p, compact(v))
    run([...styles.edits, ...patch.edits()], 'Edited ' + address(p))
  }
  function commit() {
    if (draft === undefined) return true
    try {
      if (draft !== value) entry(anchor, draft)
      write(undefined)
      return true
    } catch (e) {
      toast.show(String(e))
      return false
    }
  }
  function each(fn: (p: Point, patch: Changes, styles: Styles) => void, label: string, join?: string) {
    if ((a.b - a.r + 1) * (a.d - a.c + 1) > 250000) {
      toast.show('Choose a smaller selection.')
      return
    }
    const patch = new Changes(g),
      styles = new Styles(g)
    for (const p of area(a)) fn(p, patch, styles)
    run([...styles.edits, ...patch.edits()], label, join)
  }
  function format(s: Style, join?: string) {
    if (whole === 'column') {
      const styles = new Styles(g),
        set: Record<string, string> = {}
      for (let c = a.c; c <= a.d; c++) set['columns/' + col(c)] = styles.add({ ...g.style(2, c), ...s })
      run([...styles.edits, edit(page, set)], 'Formatted columns', join)
    } else
      each(
        (p, patch, styles) => patch.put(p, { ...g.get(p.r, p.c), s: styles.add({ ...g.style(p.r, p.c), ...s }) }),
        'Formatted cells',
        join,
      )
  }
  function clear(cut = false) {
    each((p, patch) => {
      const { s, note } = g.get(p.r, p.c)
      patch.put(p, compact({ s, note: cut ? undefined : note }))
    }, 'Cleared cells')
  }
  function merge() {
    if (merged) setPage({ merges: page.merges?.filter((s) => ref(rect(s)) !== ref(merged)) }, 'Unmerged cells')
    else if (!single) {
      if (g.merges.some((b) => b.c <= a.d && b.d >= a.c && b.r <= a.b && b.b >= a.r)) {
        toast.show('Unmerge overlapping cells first.')
        return
      }
      for (const p of area(a))
        if ((p.r !== a.r || p.c !== a.c) && (g.value(p.r, p.c) !== undefined || g.get(p.r, p.c).f)) {
          toast.show('Clear all but the top left cell before merging.')
          return
        }
      setPage({ merges: [...(page.merges ?? []), ref(a)] }, 'Merged cells')
    }
  }
  useHand(file, {
    ...sheetHand(g, view, () => grid.current, page.id),
    picked() {
      const r = grid.current?.getBoundingClientRect(),
        many = selected.r !== selected.b || selected.c !== selected.d
      if (!r || !many || chartId) return
      const b = view.bounds(selected)
      return { x: r.left + b.x, y: r.top + b.y, w: b.w, h: b.h }
    },
  })
  const draw = () => {
    if (canvas.current) paint(canvas.current, g, view, selected, anchor, text, markers)
  }
  // The cells that were in view the last time, and the ones that were selected.
  const note = () => grid.current && keepView(file.id, { x: grid.current.scrollLeft, y: grid.current.scrollTop, at: anchor, to: end }, page.id)
  useLayoutEffect(() => {
    if (seen && wanted?.in !== page.id) {
      if (seen.x === undefined && seen.y === undefined && seen.at) reveal(seen.at)
      else grid.current!.scrollTo(seen.x ?? 0, seen.y ?? 0)
    }
  }, [])
  useEffect(() => void note(), [anchor, end])
  // An agent hears which cells are selected.
  useEffect(() => {
    const at = address({ r: selected.r, c: selected.c }),
      to = address({ r: selected.b, c: selected.d })
    setFine(file.id, { cell: chartId ? undefined : at === to ? at : at + ':' + to })
  }, [file, chartId, selected.r, selected.c, selected.b, selected.d])
  useLayoutEffect(() => {
    draw()
  })
  useLayoutEffect(() => {
    const host = grid.current!,
      observer = new ResizeObserver(draw)
    observer.observe(host)
    return () => observer.disconnect()
  }, [g, view, ref(selected), text])
  useEffect(() => {
    focus()
  }, [sheet])
  useEffect(() => {
    if (!modal && !popup) focus()
  }, [modal, popup])
  const summary = useMemo(() => {
    if (single) return ''
    let count = 0,
      n = 0,
      sum = 0
    if ((a.d - a.c + 1) * (a.b - a.r + 1) > 2000000) return a.b - a.r + 1 + ' rows'
    for (const p of area(a)) {
      const v = g.value(p.r, p.c)
      if (v !== undefined) count++
      if (typeof v === 'number') {
        n++
        sum += v
      }
    }
    return (n ? 'Sum ' + display(sum, {}, page.locale) + '   Average ' + display(sum / n, {}, page.locale) + '   ' : '') + 'Count ' + count
  }, [ref(a), g])
  const locate = (e: { clientX: number; clientY: number }) => {
    const b = canvas.current!.getBoundingClientRect(),
      x = e.clientX - b.left,
      y = e.clientY - b.top
    return { x, y, p: view.hit(x, y) }
  }
  function openLink(raw: string) {
    const href = safeLink(raw)
    if (!href) return
    const place = linkPlace(href)
    if (!place) {
      window.open(href, '_blank', 'noopener,noreferrer')
      return
    }
    const target = tabs.find((t) => t.name.toLowerCase() === place.sheet.toLowerCase())
    if (!target || target.state) return toast.show('Show the target sheet to open this link.')
    if (target.id === page.id) selectCell(point(place.address))
    else {
      keepView(file.id, { at: point(place.address), to: point(place.address) }, target.id)
      openPart(target.id)
    }
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    setHoverNote(undefined)
    const { x, y, p } = locate(e),
      { r, c } = p
    if (e.button === 2 && contains(a, r, c)) return
    if (e.pointerType !== 'touch' || draft?.startsWith('=')) e.preventDefault()
    const href = r && c && g.get(r, c).link
    if (e.button === 0 && (e.ctrlKey || e.metaKey) && href) return openLink(href)
    const hit = view.bounds(selected)
    const base = { p, x, y }
    if (draft?.startsWith('=') && r && c && bar.current) {
      const from = bar.current.selectionStart ?? draft.length,
        to = bar.current.selectionEnd ?? from
      const before = draft.slice(0, from),
        after = draft.slice(to)
      if (/[=(,+\-*/^<>:&]\s*$/.test(before) || from !== to) {
        drag.current = { ...base, kind: 'point', before, after }
        begin(before + address(p) + after)
        canvas.current!.setPointerCapture(e.pointerId)
        return
      }
    }
    if (!commit()) return
    focus()
    canvas.current!.setPointerCapture(e.pointerId)
    if (!file.readOnly && Math.abs(hit.x + hit.w - x) < 6 && Math.abs(hit.y + hit.h - y) < 6) drag.current = { ...base, kind: 'fill' }
    else if (!r && c && Math.abs(x - view.x.pixel(c) - g.width(c)) < 6) drag.current = { ...base, kind: 'resizeX', size: g.width(c) }
    else if (!c && r && Math.abs(y - view.y.pixel(r) - g.height(r)) < 5) drag.current = { ...base, kind: 'resizeY', size: g.height(r) }
    else if (!r || !c) {
      const kind = !r ? 'column' : 'row'
      drag.current = { ...base, kind }
      start({ r: r || 1, c: c || 1 })
      finish({ r: r || g.b, c: c || g.d })
      setWhole(r || c ? kind : 'all')
    } else {
      selectCell(p, e.shiftKey, false)
      drag.current = { ...base, kind: 'select' }
      if (e.button === 0 && !file.readOnly) {
        const { type, choices } = g.meta(r, c)
        if (type === 'checkbox') {
          entry(p, String(!g.value(r, c)))
          drag.current = null
        } else if (choices) {
          menu({ x: e.clientX, y: e.clientY, p, choices })
          drag.current = null
        }
      }
    }
  }
  function motion(e: PointerEvent<HTMLCanvasElement>) {
    const { p, x, y } = locate(e),
      d = drag.current,
      b = view.bounds(selected)
    if (!d) {
      const cell = p.r && p.c ? g.get(p.r, p.c) : undefined
      const note = cell?.note
      const key = address(p)
      if (note && hoverNote?.key !== key) setHoverNote({
        key, text: (note.author ? note.author + ': ' : '') + note.text,
        x: Math.min(e.clientX + 14, window.innerWidth - 270),
        y: Math.min(e.clientY + 14, window.innerHeight - 150),
      })
      else if (!note && hoverNote) setHoverNote(undefined)
      e.currentTarget.style.cursor =
        !p.r && p.c && Math.abs(x - view.x.pixel(p.c) - g.width(p.c)) < 6
          ? 'col-resize'
          : !p.c && p.r && Math.abs(y - view.y.pixel(p.r) - g.height(p.r)) < 5
            ? 'row-resize'
            : Math.abs(b.x + b.w - x) < 6 && Math.abs(b.y + b.h - y) < 6
              ? 'crosshair'
              : 'default'
      return
    }
    if (d.kind === 'resizeX' || d.kind === 'resizeY') {
      const h = d.kind === 'resizeX'
      setPage(
        {
          [h ? 'widths/' + col(d.p.c) : 'heights/' + d.p.r]: Math.min(
            h ? 2000 : 600,
            Math.max(12, Math.round(d.size! + (h ? x - d.x : y - d.y))),
          ),
        },
        h ? 'Resized column' : 'Resized row',
        'resize ' + e.pointerId,
      )
    } else if (d.kind === 'column' && p.c) finish({ c: p.c, r: g.b })
    else if (d.kind === 'row' && p.r) finish({ r: p.r, c: g.d })
    else if (p.r && p.c) {
      if (d.kind === 'select') finish(p)
      if (d.kind === 'point') begin(d.before + ref(box(d.p, p)) + d.after)
      if (d.kind === 'fill') {
        const v = Math.max(a.r - p.r, p.r - a.b) >= Math.max(a.c - p.c, p.c - a.d)
        setPreview(v ? { ...a, b: Math.max(p.r, a.b), r: Math.min(a.r, p.r) } : { ...a, d: Math.max(a.d, p.c), c: Math.min(a.c, p.c) })
      }
    }
  }
  function up() {
    if (drag.current?.kind === 'fill' && preview) {
      run(series(g, a, preview, preview.b !== a.b || preview.r !== a.r), 'Filled series')
      pick(preview)
    }
    drag.current = null
    setPreview(undefined)
  }
  function clipboard(e: ClipboardEvent, mode: string) {
    e.preventDefault()
    guard(() => {
      if (mode === 'paste') {
        const { edits, selection } = paste(g, anchor, e.clipboardData)
        run(edits, 'Pasted cells')
        pick(selection)
      } else {
        copy(g, a, e.clipboardData)
        if (mode === 'cut') clear(true)
      }
    })
  }
  function autoSum() {
    let row = r - 1
    while (row > 0 && g.value(row, c) !== undefined) row--
    begin('=SUM(' + (r > row + 1 ? k + (row + 1) + ':' + k + (r - 1) : '') + ')')
  }
  function prompt(m: Modal) {
    setLinkError(false)
    search(
      m === 'note' ? cell.note?.text ?? '' : m === 'link' ? cell.link ?? '' : m === 'rename'
        ? page.name
        : m === 'filter'
          ? (page.filter?.text ?? '')
          : m.startsWith('move')
            ? String(m === 'move row' ? r : k)
            : '',
    )
    substitute('')
    show(m)
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    const ctrl = e.ctrlKey || e.metaKey,
      key = e.key.toLowerCase(),
      shift = e.shiftKey
    if (e.nativeEvent.isComposing) return
    if (ctrl && ['s', 'z', 'y', 'c', 'x', 'v'].includes(key)) return
    if (ctrl && key === 'k' && !file.readOnly) {
      e.stopPropagation()
      prompt('link')
    } else if (ctrl && key === 'enter' && cell.link) openLink(cell.link)
    else if (ctrl && key === 'g') {
      const name = grid.current?.parentElement?.querySelector<HTMLInputElement>('.sheet-address')
      name?.focus()
      name?.select()
    } else if (shift && key === 'f11') tabAction('add')
    else if (ctrl && key === 'a') pick({ r: 1, c: 1, b: g.b, d: g.d })
    else if (ctrl && (key === 'f' || key === 'h')) prompt('find')
    else if (ctrl && key === 'b') format({ bold: !style.bold })
    else if (ctrl && key === 'i') format({ italic: !style.italic })
    else if (ctrl && key === 'u') format({ underline: !style.underline })
    else if (ctrl && key === '5') format({ strike: !style.strike })
    else if (ctrl && key === '1') document.querySelector<HTMLButtonElement>('.sheet-format button')?.click()
    else if (ctrl && key === ';') entry(anchor, new Date().toISOString().slice(0, 10))
    else if (ctrl && key === 't') prompt('table')
    else if (ctrl && shift && key === 'l') prompt('filter')
    else if (ctrl && shift && ['$', '%', '!', '#', '~'].includes(key))
      format({ format: key === '$' ? 'money' : key === '%' ? 'percent' : key === '#' ? 'date' : key === '!' ? 'number' : 'general' })
    else if (ctrl && (key === 'd' || key === 'r'))
      run(series(g, key === 'd' ? { ...a, b: a.r } : { ...a, d: a.c }, a, key === 'd', false), 'Filled cells')
    else if (ctrl && (key === '+' || key === '-' || key === '='))
      run(
        structure(file.items, page, whole === 'column' ? 'c' : 'r', whole === 'column' ? c : r, key === '-' ? 'delete' : 'insert'),
        'Changed layout',
      )
    else if (ctrl && (key === 'pageup' || key === 'pagedown')) {
      const i = visible.indexOf(page) + (key === 'pageup' ? -1 : 1)
      if (visible[i]) openPart(visible[i].id)
    } else if (key === 'home') selectCell({ r: ctrl ? 1 : r, c: 1 }, shift)
    else if (key === 'end') selectCell({ r: ctrl ? g.b : r, c: g.d }, shift)
    else if (key === 'pageup' || key === 'pagedown')
      move((key === 'pageup' ? -1 : 1) * Math.max(1, Math.floor(grid.current!.clientHeight / 27) - 2), 0, shift)
    else if (key.startsWith('arrow'))
      move(key === 'arrowdown' ? 1 : key === 'arrowup' ? -1 : 0, key === 'arrowright' ? 1 : key === 'arrowleft' ? -1 : 0, shift, ctrl)
    else if (key === ' ' && (ctrl || shift)) {
      start({ r: ctrl ? 1 : r, c: ctrl ? c : 1 })
      finish({ r: ctrl ? g.b : r, c: ctrl ? c : g.d })
      setWhole(ctrl ? 'column' : 'row')
    } else if (key === 'enter' || key === 'tab') {
      if (cellMeta.type === 'checkbox' && key === 'enter') entry(anchor, String(!g.value(r, c)))
      else move(key === 'enter' ? (shift ? -1 : 1) : 0, key === 'tab' ? (shift ? -1 : 1) : 0)
    } else if (key === 'delete' || key === 'backspace') clear()
    else if (key === 'f2' && shift) prompt('comment')
    else if (key === 'f2') begin(value)
    else if (key === 'f4' && cell.f) begin(cell.f.replace(/\$?([A-Z]+)\$?(\d+)$/, (_, x, y) => '$' + x + '$' + y))
    else if (e.altKey && key === '=') autoSum()
    else if (key === 'escape') {
      selectCell(anchor)
      focus()
    } else if (key === ' ' && cellMeta.type === 'checkbox') entry(anchor, String(!g.value(r, c)))
    else if (key.length === 1 && !ctrl && !e.altKey) begin(e.key)
    else return
    e.preventDefault()
  }

  const sheetOptions: Choice[] = [
    { value: 'rename', label: 'Rename' },
    { value: 'duplicate', label: 'Duplicate' },
    { value: 'left', label: 'Move left', disabled: page === tabs[0] },
    { value: 'right', label: 'Move right', disabled: page === tabs.at(-1) },
    keepChoice,
    pieceChoice,
    { value: 'linked', label: 'Insert a table from a file…' },
    { value: 'hide sheet', label: 'Hide sheet', disabled: visible.length <= 1 },
    ...tabs.filter((t) => t.state).map((t) => ({ value: 'show:' + t.id, label: 'Show ' + t.name })),
    { value: protectedSheet ? 'unprotect' : 'protect', label: protectedSheet ? 'Unprotect sheet…' : 'Protect sheet' },
    { value: 'delete', label: 'Delete sheet', danger: true, disabled: visible.length <= 1 },
  ]
  function tabAction(action: string) {
    if (action === 'hide sheet' && visible.length > 1) {
      file.edit([edit(page, { state: 'hidden' })], 'Hid sheet')
      openPart(visible.find((t) => t.id !== page.id)!.id)
      return
    }
    if (action.startsWith('show:')) {
      const id = action.slice(5)
      file.edit([{ id, set: { state: null } }], 'Showed sheet')
      openPart(id)
      return
    }
    if (action === 'unprotect') return prompt('unprotect')
    if (action === 'protect') return setPage({ protection: { ...page.protection, sheet: true } }, 'Protected sheet')
    if (action === 'keep') return keep.open(file.about)
    if (action === 'linked') return partPicker.open({ file, done: openPart })
    if (action === 'pieces') return pieceInto(file, { after: sheet }, ([id]) => openPart(id))
    const i = tabs.indexOf(page)
    if (action === 'rename' || action === 'delete') return prompt(action)
    if (action === 'left' || action === 'right') {
      file.edit([edit(page, {
          at: slot(
            tabs.filter((t) => t !== page),
            action === 'left' ? i - 1 : i + 1,
          ),
        })], 'Reordered sheet')
      return
    }
    const copy = action === 'duplicate',
      id = newId()
    let n = copy ? 2 : tabs.length + 1
    const title = () => (copy ? page.name.slice(0, 23) + ' (' + n + ')' : 'Sheet ' + n)
    while (tabs.some((t) => t.name === title())) n++
    const edits: Edit[] = [
      { id, data: { ...(copy ? page : {}), id, type: 'sheet', at: slot(tabs, copy ? i + 1 : tabs.length), name: title() } },
    ]
    if (copy)
      for (const item of file.in(sheet)) {
        const next = newId()
        edits.push({
          id: next,
          data: {
            ...item,
            in: id,
            id: next,
            ...(['table', 'name'].includes(item.type) ? { name: String(item.name) + '_' + next.slice(0, 5) } : {}),
          },
        })
      }
    file.edit(edits, copy ? 'Duplicated sheet' : 'Added sheet')
    openPart(id)
  }
  function addChart() {
    const id = newId(),
      region = single ? { r: 1, c: 1, b: g.b, d: g.d } : a
    if (region.b === region.r || region.d === region.c) {
      toast.show('Select a header row, categories and at least one series.')
      return
    }
    const placeRight = grid.current!.clientWidth > left + g.d * 112 + 440
    const at = placeRight
      ? { c: Math.max(region.d, g.d) + 1, r: region.r }
      : { c: region.c, r: Math.max(region.b, Math.min(g.b, region.b + 4)) + 2 }
    run(
      [
        {
          id,
          data: {
            type: 'chart',
            at: 'a0',
            in: sheet,
            kind: 'column',
            range: ref(region),
            anchor: address(at),
            title: g.text(region.r, region.c + 1) + ' by ' + g.text(region.r, region.c),
          },
        },
      ],
      'Added chart',
    )
    choose(id)
    select([id])
    reveal({ r: at.r + 9, c: Math.min(MAXC, at.c + 3) })
  }
  function sort(descending: boolean) {
    const source = table && rect(table.range)
    if (source && table?.total && source.b > source.r) source.b--
    setPage({ sort: { column: k, descending, range: source ? ref(source) : single || whole ? undefined : ref(a) } }, 'Sorted rows')
  }
  const editing: Choice[] = [
    ...mentionChoice(),
    { value: 'insert row', label: 'Insert row above' },
    { value: 'insert column', label: 'Insert column left' },
    { value: 'move row', label: 'Move row…' },
    { value: 'move column', label: 'Move column…' },
    { value: 'hide row', label: 'Hide row' },
    { value: 'hide column', label: 'Hide column' },
    { value: 'show', label: 'Show hidden rows and columns' },
    { value: 'delete row', label: 'Delete row', danger: true },
    { value: 'delete column', label: 'Delete column', danger: true },
    '-',
    { value: 'table', label: 'Create table', hint: 'Ctrl T' },
    { value: 'name', label: 'Name range' },
    { value: 'choice', label: 'Dropdown list' },
    { value: 'rule', label: 'Conditional format' },
    { value: 'link', label: cell.link ? 'Edit link' : 'Insert link', hint: 'Ctrl K', icon: <Link2 /> },
    ...(cell.link ? [{ value: 'remove link', label: 'Remove link' }] : []),
    { value: 'note', label: cell.note ? 'Edit note' : 'Add note' },
    ...(cell.note ? [{ value: 'remove note', label: 'Delete note' }] : []),
    { value: 'comment', label: 'Add comment', hint: 'Shift F2' },
    { value: 'clear', label: 'Clear contents' },
    { value: 'style', label: 'Clear formatting' },
  ]
  function action(s: string) {
    if (s === 'mention') return mentionSelection()
    focus()
    if (s === 'remove note') saveNote()
    else if (s === 'remove link') saveLink()
    else if (s === 'show') setPage({ hiddenRows: [], hiddenColumns: [] }, 'Showed hidden rows and columns')
    else if (s === 'clear') clear()
    else if (s === 'style') each((p, patch) => patch.put(p, compact({ ...g.get(p.r, p.c), s: undefined })), 'Cleared formatting')
    else if (s === 'hide row') setPage({ hiddenRows: [...(page.hiddenRows ?? []), r] }, 'Hid row')
    else if (s === 'hide column') setPage({ hiddenColumns: [...(page.hiddenColumns ?? []), k] }, 'Hid column')
    else if (s.startsWith('insert') || s.startsWith('delete')) {
      const row = s.endsWith('row')
      run(
        structure(file.items, page, row ? 'r' : 'c', row ? r : c, s.startsWith('insert') ? 'insert' : 'delete'),
        s.startsWith('insert') ? 'Inserted ' + s.slice(7) : 'Deleted ' + s.slice(7),
      )
    } else prompt(s as Modal)
  }
  function find(all = false) {
    if (!query) return
    const patch = new Changes(g),
      styles = new Styles(g),
      hits: Point[] = []
    for (const b of g.blocks)
      for (const key in cellsOf(b)) {
        const p = point(key),
          cell = g.get(p.r, p.c),
          v = cell.f ?? String(cell.v ?? '')
        if (!v.toLowerCase().includes(query.toLowerCase())) continue
        hits.push(p)
        if (all) {
          const result = v.replace(new RegExp(query.replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'gi'), () => replace)
          patch.put(p, compact(entered(g, p, result, styles)))
        }
      }
    hits.sort((a, b) => a.r - b.r || a.c - b.c)
    if (!hits.length) return toast.show('No matches.')
    if (all) {
      run([...styles.edits, ...patch.edits()], 'Replaced text')
      show(undefined)
      return
    }
    selectCell(hits.find((p) => p.r > r || (p.r === r && p.c > c)) ?? hits[0])
  }
  function saveNote(text?: string) {
    const patch = new Changes(g)
    const note = text ? { ...cell.note, text } : undefined
    patch.put(anchor, compact({ ...cell, note }))
    run(patch.edits(), note ? 'Set note' : 'Deleted note')
  }
  function saveLink(link?: string) {
    if (file.readOnly) return
    const patch = new Changes(g)
    patch.put(anchor, compact({ ...cell, link }))
    run(patch.edits(), link ? 'Set link' : 'Removed link')
  }
  function submit() {
    const q = query.trim()
    if (modal === 'find') return find()
    if (modal === 'unprotect') {
      file.edit([edit(page, { protection: { ...page.protection, sheet: false } })], 'Unprotected sheet')
    } else if (modal === 'note') {
      if (!q) return toast.show('Enter a note.')
      saveNote(query)
    } else if (modal === 'link') {
      const href = safeLink(q),
        place = href && linkPlace(href)
      if (!href || (place && !tabs.some((t) => t.name.toLowerCase() === place.sheet.toLowerCase())))
        return setLinkError(true)
      saveLink(href)
    } else if (modal === 'rename') {
      if (!pageName.safeParse(q).success || tabs.some((t) => t !== page && t.name.toLowerCase() === q.toLowerCase()))
        return toast.show('Choose a unique sheet name up to 31 characters.')
      run(structure(file.items, page, 'r', 1, 'rename', 1, q), 'Renamed sheet')
    } else if (modal === 'filter')
      setPage({ filter: q ? { column: k, text: q, range: table?.range ?? (single ? undefined : ref(a)) } : null }, 'Filtered rows')
    else if (modal === 'delete') {
      run([{ id: sheet, drop: true }], 'Deleted sheet')
      openPart(visible.find((t) => t !== page)!.id)
    } else if (modal === 'comment' && q) {
      run(
        [make({ type: 'comment', on: sheet, quote: key, thread: [{ by: { name: 'Editor' }, at: Date.now(), text: q.slice(0, 4000) }] })],
        'Commented on ' + key,
      )
    } else if (modal === 'name' || modal === 'table') {
      if (
        !/^[A-Za-z_][A-Za-z0-9_.]{0,254}$/.test(q) ||
        /^[A-Za-z]{1,3}\d+$/.test(q) ||
        [...file.items.values()].some((i) => ['table', 'name'].includes(i.type) && i.name === q)
      )
        return toast.show('Use a unique name without spaces or cell addresses.')
      const region = single && modal === 'table' ? { r: 1, c: 1, b: g.b, d: g.d } : a
      const inferred = Object.fromEntries(
        Array.from({ length: region.d - region.c + 1 }, (_, i) => {
          const c = region.c + i,
            v = g.value(region.r + 1, c),
            format = g.style(region.r + 1, c).format
          return [
            col(c),
            format === 'percent' || format === 'money' || format === 'date'
              ? format
              : typeof v === 'number'
                ? 'number'
                : typeof v === 'boolean'
                  ? 'checkbox'
                  : 'text',
          ]
        }),
      )
      run(
        [make({ type: modal, in: sheet, name: q, range: ref(region), ...(modal === 'table' ? { types: inferred } : {}) })],
        modal === 'table' ? 'Created table' : 'Named range',
      )
    } else if (modal === 'choice' && q) {
      const choices = q
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((label, i) => ({ label, color: ['#dcf5ea', '#e3edff', '#ffecd6', '#f6e1f1'][i % 4] }))
      run([make({ type: 'rule', in: sheet, kind: 'validation', range: ref(a), op: 'list', choices })], 'Added dropdown')
    } else if (modal === 'rule' && q && Number.isFinite(+q)) {
      const styles = new Styles(g),
        s = styles.add({ fill: '#dcf5ea', color: '#175744' })
      run(
        [...styles.edits, make({ type: 'rule', in: sheet, kind: 'format', range: ref(a), op: 'greaterThan', value: +q, s })],
        'Highlighted values above ' + q,
      )
    } else if (modal?.startsWith('move')) {
      const row = modal === 'move row',
        to = row ? +q : num(q.toUpperCase())
      if (!Number.isInteger(to) || to < 1 || to > (row ? MAXR : MAXC)) return
      run(structure(file.items, page, row ? 'r' : 'c', row ? r : c, 'move', to), 'Moved ' + (row ? 'row' : 'column'))
      selectCell(row ? { r: to, c } : { r, c: to })
    }
    show(undefined)
  }
  async function exportFile(ext: string) {
    if (!commit()) return
    save(true)
    try {
      const { formats } = await import('./files')
      const format = formats.find((f) => f.ext === ext)!
      const { data, notes } = await format.write!(file.items, {
        name: file.about.name,
        tools: tools(() => undefined),
        picture: async () => undefined,
      })
      download(data, file.about.name + '.' + ext, format.mime)
      if (notes.length) toast.show(notes.join(' '))
    } catch (e) {
      toast.show(String(e))
    } finally {
      save(false)
    }
  }
  function accept(fn: string) {
    begin(text.slice(0, -partial!.length) + fn.split('(')[0] + '(')
  }
  function toggleChecks() {
    if (table) run([edit(table, { ['types/' + k]: 'checkbox' })], 'Added checkboxes')
    else
      run(
        [
          make({
            type: 'table',
            name: 'Checks_' + newId(),
            in: sheet,
            range: ref(a),
            header: false,
            types: Object.fromEntries(Array.from({ length: a.d - a.c + 1 }, (_, i) => [col(a.c + i), 'checkbox'])),
          }),
        ],
        'Added checkboxes',
      )
  }
  const modalTitles: Record<Modal, string> = {
    unprotect: 'Unprotect ' + page.name + '?',
    note: cell.note ? 'Edit note' : 'Add note',
    link: cell.link ? 'Edit link' : 'Insert link',
    find: 'Find and replace',
    filter: 'Filter column ' + k,
    rename: 'Rename sheet',
    comment: 'Comment on ' + key,
    table: 'Create table',
    name: 'Name range',
    choice: 'Dropdown choices',
    'move row': 'Move row to',
    'move column': 'Move column to',
    delete: 'Delete ' + page.name + '?',
    rule: 'Highlight numbers greater than',
  }
  return (
    <div className="sheet-editor">
      <Top>
        <Menu
          label="Download sheet"
          options={[
            { value: 'xlsx', label: 'Excel (.xlsx)' },
            { value: 'csv', label: 'CSV (.csv)' },
            { value: 'tsv', label: 'Tab-separated (.tsv)' },
          ]}
          pick={exportFile}
          button={(open) => (
            <Button tip="Download sheet" onClick={open} disabled={saving}>
              <Download />
            </Button>
          )}
        />
      </Top>
      {!file.readOnly && (
        <div
          className="sheet-toolbar w-block"
          role="toolbar"
          aria-label="Spreadsheet tools"
          onMouseDown={(e) => {
            if (!draft) e.preventDefault()
          }}
        >
          <Button tip="Undo" keys="Ctrl Z" disabled={!file.canUndo} onClick={() => file.undo()}>
            <Undo2 />
          </Button>
          <Button tip="Redo" keys="Ctrl Y" disabled={!file.canRedo} onClick={() => file.redo()}>
            <Redo2 />
          </Button>
          <i />
          <span className="sheet-format">
            <Select
              label="Number format"
              bare
              value={style.format ?? 'general'}
              options={options(formats)}
              set={(formatName) => format({ format: formatName as Style['format'], code: undefined })}
            />
          </span>
          <i />
          <Button tip="Bold" keys="Ctrl B" on={!!style.bold} onClick={() => format({ bold: !style.bold })}>
            <Bold />
          </Button>
          <Button tip="Italic" keys="Ctrl I" on={!!style.italic} onClick={() => format({ italic: !style.italic })}>
            <Italic />
          </Button>
          <Button tip="Underline" keys="Ctrl U" on={!!style.underline} onClick={() => format({ underline: !style.underline })}>
            <Underline />
          </Button>
          <label className="sheet-paint" title="Fill color">
            <PaintBucket />
            <input
              type="color"
              aria-label="Fill color"
              value={style.fill?.slice(0, 7) ?? '#dcf5ea'}
              onChange={(e) => format({ fill: e.target.value }, 'paint')}
            />
            <b style={{ background: style.fill ?? '#8ac6ad' }} />
          </label>
          <Button
            tip="All borders"
            on={!!style.borders}
            onClick={() =>
              format({ borders: style.borders ? undefined : { top: '#5c6570', bottom: '#5c6570', left: '#5c6570', right: '#5c6570' } })
            }
          >
            <Grid2x2 />
          </Button>
          <Button tip="Merge cells" on={!!merged} disabled={!merged && single} onClick={merge}>
            <Merge />
          </Button>
          <Button tip="Wrap text" on={!!style.wrap} onClick={() => format({ wrap: !style.wrap })}>
            <WrapText />
          </Button>
          <i />
          <Button tip="AutoSum" keys="Alt =" onClick={autoSum}>
            <Sigma />
          </Button>
          <Button tip="Sort ascending" on={page.sort?.column === k && !page.sort.descending} onClick={() => sort(false)}>
            <ArrowDownAZ />
          </Button>
          <Button tip="Sort descending" on={page.sort?.column === k && page.sort.descending} onClick={() => sort(true)}>
            <ArrowUpAZ />
          </Button>
          <Button tip="Filter" on={!!page.filter} onClick={() => prompt('filter')}>
            <Filter />
          </Button>
          <Button tip="Insert chart" onClick={addChart}>
            <ChartColumn />
          </Button>
          <Button tip="Insert checkboxes" onClick={toggleChecks}>
            <CheckSquare />
          </Button>
          <Button tip="Comment" onClick={() => prompt('comment')}>
            <MessageSquare />
          </Button>
          <Button tip="Find and replace" keys="Ctrl H" onClick={() => prompt('find')}>
            <Search />
          </Button>
          <Menu
            label="More actions"
            options={editing}
            pick={action}
            button={(open) => (
              <Button tip="More actions" onClick={open}>
                <MoreHorizontal />
              </Button>
            )}
          />
        </div>
      )}
      <div className="sheet-card w-block">
        <div className="sheet-bar">
          <input
            className="sheet-address"
            aria-label="Name box"
            value={jump ?? ref(a)}
            onFocus={(e) => e.target.select()}
            onChange={(e) => jumping(e.target.value)}
            onBlur={() => jumping(undefined)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') focus()
              if (e.key !== 'Enter') return
              const s = e.currentTarget.value.trim().toUpperCase(),
                target = [...g.names, ...g.tables].find((t) => t.name.toUpperCase() === s)?.range ?? s
              if (range.safeParse(target).success) {
                pick(rect(target))
                focus()
              } else toast.show('Use an address such as B3 or A1:C5.')
            }}
          />
          <span className="sheet-fx">ƒx</span>
          <div className="sheet-formula">
            <div aria-hidden className="sheet-coloured">
              {formula
                ? text.split(/(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)/gi).map((v, i) => (
                    <span key={i} style={{ color: i % 2 ? refColors[((i - 1) / 2) % 4] : undefined }}>
                      {v}
                    </span>
                  ))
                : text}
            </div>
            <input
              ref={bar}
              aria-label="Formula bar"
              spellCheck={false}
              readOnly={file.readOnly || locked}
              value={text}
              onScroll={(e) => {
                ;(e.currentTarget.previousElementSibling as HTMLElement).scrollLeft = e.currentTarget.scrollLeft
              }}
              onFocus={() => {
                if (!file.readOnly && !locked && draft === undefined) write(value)
              }}
              onChange={(e) => write(e.target.value)}
              onBlur={() => {
                if (!drag.current || drag.current.kind !== 'point') commit()
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  write(undefined)
                  requestAnimationFrame(focus)
                } else if (e.key === 'F4') {
                  e.preventDefault()
                  begin(
                    text.replace(
                      /(\$?)([A-Z]{1,3})(\$?)(\d+)$/i,
                      (_, x, l, y, n) => (x && y ? '' : y ? '$' : x ? '' : '$') + l + ((!x && !y) || (x && y) ? '$' : '') + n,
                    ),
                  )
                } else if (e.key === 'Tab' && matches.length) {
                  e.preventDefault()
                  accept(matches[0])
                } else if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !single) {
                    guard(() => {
                      each((p, patch, styles) => {
                        const v = entered(g, p, text, styles)
                        if (v.f) v.f = offset(v.f, p.r - r, p.c - c)
                        validate(g, p, v)
                        patch.put(p, compact(v))
                      }, 'Filled selection')
                      write(undefined)
                      requestAnimationFrame(focus)
                    })
                  } else if (commit()) {
                    move(e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : 0, e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0)
                    requestAnimationFrame(focus)
                  }
                }
              }}
            />
            {draft !== undefined && (matches.length > 0 || suggestion) && (
              <div className="sheet-help" role="listbox" aria-label="Formula suggestions">
                {matches.map((fn) => (
                  <button
                    key={fn}
                    role="option"
                    aria-selected={fn === matches[0]}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => accept(fn)}
                  >
                    {fn}
                  </button>
                ))}
                {suggestion && <span>{suggestion}</span>}
              </div>
            )}
          </div>
        </div>
        {(page.filter || page.sort) && (
          <div className="sheet-view">
            {page.sort && (
              <Button tip="Clear sort" onClick={() => setPage({ sort: null }, 'Cleared sort')}>
                Sorted by {page.sort.column} {page.sort.descending ? '↓' : '↑'} ×
              </Button>
            )}
            {page.filter && (
              <Button tip="Clear filter" onClick={() => setPage({ filter: null }, 'Cleared filter')}>
                {page.filter.column} contains {page.filter.text} ×
              </Button>
            )}
          </div>
        )}
        <div
          ref={grid}
          className="sheet-grid"
          tabIndex={0}
          role="grid"
          aria-label={page.name}
          aria-rowcount={view.y.count}
          aria-colcount={view.x.count}
          aria-activedescendant="sheet-active"
          onFocus={() => setGridFocused(true)}
          onBlur={() => setGridFocused(false)}
          onScroll={() => (draw(), note())}
          onKeyDown={(e) => guard(() => keyboard(e))}
          onCopy={(e) => clipboard(e, 'copy')}
          onCut={(e) => clipboard(e, 'cut')}
          onPaste={(e) => clipboard(e, 'paste')}
        >
          <div className="sheet-spacer" style={{ width: view.x.end, height: view.y.end }} />
          <canvas
            ref={canvas}
            aria-hidden
            onPointerDown={down}
            onPointerMove={motion}
            onPointerLeave={() => setHoverNote(undefined)}
            onPointerUp={up}
            onPointerCancel={() => {
              drag.current = null
              setPreview(undefined)
            }}
            onDoubleClick={(e) => {
              const { p } = locate(e)
              if (p.r && p.c) begin(value)
              else if (p.c) {
                let width = 64
                for (let r = 1; r <= Math.min(4000, g.b); r++) width = Math.max(width, g.text(r, p.c).length * 8 + 16)
                setPage({ ['widths/' + col(p.c)]: Math.min(800, width) }, 'Fitted column')
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              if (!file.readOnly) menu({ x: e.clientX, y: e.clientY })
            }}
          />
          <div className="sheet-float">
            <span
              className="sheet-touch"
              data-anchor={address(end)}
              aria-hidden
              style={{ marginLeft: g.width(end.c), marginTop: g.height(end.r) }}
              onPointerDown={(e) => {
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const { p } = locate(e)
                if (p.r && p.c) finish(p)
              }}
            />
            {draft !== undefined && (
              <span
                data-anchor={key}
                className="sheet-editing"
                style={{ minWidth: g.width(c), height: g.height(r), lineHeight: g.height(r) + 'px' }}
              >
                {draft}
              </span>
            )}
            {g.charts.map((t) => (
              <button
                type="button"
                key={t.id}
                data-id={t.id}
                data-anchor={t.anchor}
                className="sheet-chart"
                aria-label={t.title || 'Chart'}
                aria-pressed={chartId === t.id}
                onPointerDown={(e) => {
                  e.preventDefault()
                  choose(t.id)
                  select([t.id])
                  drag.current = { kind: 'chart', p: point(t.anchor), id: t.id, x: e.clientX, y: e.clientY }
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (drag.current?.id === t.id && !file.readOnly)
                    e.currentTarget.style.translate = e.clientX - drag.current.x + 'px ' + (e.clientY - drag.current.y) + 'px'
                }}
                onPointerUp={(e) => {
                  const d = drag.current
                  if (!d) return
                  e.currentTarget.style.translate = ''
                  const p = view.hit(
                    Math.max(left, view.x.pixel(d.p.c) + e.clientX - d.x),
                    Math.max(top, view.y.pixel(d.p.r) + e.clientY - d.y),
                  )
                  if (address(p) !== t.anchor) run([edit(t, { anchor: address(p) })], 'Moved chart')
                  drag.current = null
                }}
                onClick={() => choose(t.id)}
              >
                <img draggable={false} alt="" width={t.width ?? 440} height={t.height ?? 266} src={pictures.get(t.id)} />
              </button>
            ))}
          </div>
          <span className="sheet-sr" role="row">
            <span id="sheet-active" role="gridcell" aria-rowindex={r} aria-colindex={c} aria-selected="true" aria-live="polite">
              {key} {g.text(r, c)}{cell.note && (' Note: ' + cell.note.text)}
            </span>
          </span>
        </div>
        <footer className="sheet-bottom">
          {!file.readOnly && (
            <Button tip="Add sheet" onClick={() => tabAction('add')}>
              <Plus />
            </Button>
          )}
          <div className="sheet-tabs" role="tablist">
            {visible.map((t) => (
              <div
                key={t.id}
                className="sheet-tab"
                data-on={sheet === t.id}
                style={{ borderBottomColor: t.color ?? (sheet === t.id ? '#0c8a69' : 'transparent') }}
              >
                <button
                  role="tab"
                  aria-selected={sheet === t.id}
                  onClick={() => {
                    openPart(t.id)
                    focus()
                  }}
                  onDoubleClick={() => prompt('rename')}
                >
                  {t.name}
                </button>
                {sheet === t.id && !file.readOnly && (
                  <Menu
                    label="Sheet actions"
                    options={sheetOptions}
                    pick={tabAction}
                    button={(open) => (
                      <Button tip="Sheet actions" onClick={open}>
                        <ChevronDown />
                      </Button>
                    )}
                  />
                )}
              </div>
            ))}
          </div>
          {protectedSheet && <Button tip="Protected sheet" disabled={file.readOnly} onClick={() => prompt('unprotect')}><Lock /> Protected</Button>}
          {href && (linkPlace(href) ? (
            <Button tip="Open link" onClick={() => openLink(href)}>
              <Link2 />
              <span className="sheet-link-text">{href}</span>
            </Button>
          ) : (
            <a className="w-button sheet-link" aria-label="Open link" href={href} target="_blank" rel="noreferrer">
              <Link2 />
              <span className="sheet-link-text">{href}</span>
            </a>
          ))}
          <output aria-label="Selection summary">{summary}</output>
        </footer>
      </div>
      {!modal && !popup && (hoverNote || (gridFocused && cell.note)) && (
        <div role="tooltip" className={'sheet-note-tip' + (hoverNote ? '' : ' sheet-note-focus')}
          style={hoverNote && { left: hoverNote.x, top: hoverNote.y }}>
          <strong>Note</strong>
          {hoverNote?.text ?? ((cell.note?.author ? cell.note.author + ': ' : '') + cell.note?.text)}
        </div>
      )}
      {popup && (
        <Menu
          label={popup.choices ? 'Choose value' : 'Cell actions'}
          at={popup}
          options={
            popup.choices?.map((o) => ({
              value: o.label,
              label: o.label,
              icon: <i className="sheet-dot" style={{ background: o.color }} />,
            })) ?? editing
          }
          pick={(v) => (popup.p ? entry(popup.p, v) : action(v))}
          close={() => menu(undefined)}
        />
      )}
      {modal && (
        <Dialog title={modalTitles[modal]} close={() => show(undefined)}>
          <form
            className="sheet-dialog"
            onSubmit={(e) => {
              e.preventDefault()
              guard(submit)
            }}
          >
            {modal === 'unprotect' ? (
              <p>Locked cells will become editable. Hyperflow cannot verify an Excel sheet password.</p>
            ) : modal === 'note' ? (
              <textarea aria-label="Note text" value={query} maxLength={32767} onChange={(e) => search(e.target.value)} />
            ) : modal !== 'delete' && (
              <input
                aria-label={modal === 'link' ? 'Link address' : modalTitles[modal]}
                value={query}
                placeholder={
                  modal === 'link' ? 'https:// or Sheet 1!A1' : modal === 'choice' ? 'Open, Paid, Overdue' : modal === 'filter' ? 'Contains' : modal === 'find' ? 'Find' : undefined
                }
                aria-invalid={modal === 'link' && linkError ? true : undefined}
                aria-describedby={modal === 'link' && linkError ? 'sheet-link-error' : undefined}
                onChange={(e) => {
                  search(e.target.value)
                  if (linkError) setLinkError(false)
                }}
              />
            )}
            {modal === 'link' && linkError && <p className="sheet-link-error" id="sheet-link-error" role="alert">
              Enter a web address, a mailto link, or a cell such as Sheet 1!A1.
            </p>}
            {modal === 'find' && (
              <input aria-label="Replace with" placeholder="Replace with" value={replace} onChange={(e) => substitute(e.target.value)} />
            )}
            <div>
              {modal === 'find' && <Button onClick={() => guard(() => find(true))}>Replace all</Button>}
              {modal === 'link' && cell.link && <Button onClick={() => guard(() => {
                saveLink()
                show(undefined)
              })}>Remove link</Button>}
              <Button type="submit" className="w-main">
                {modal === 'find' ? 'Find next' : modal === 'delete' ? 'Delete' : modal === 'unprotect' ? 'Unprotect sheet' : 'Apply'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {!file.readOnly && (
        <Props>
          {chart ? (
            <Section title="Chart">
              <Text label="Title" value={chart.title} set={(title) => run([edit(chart, { title })], 'Changed chart title')} />
              <Select
                label="Chart type"
                options={options(charts)}
                value={chart.kind}
                set={(kind) => run([edit(chart, { kind })], 'Changed chart type')}
              />
              <Text
                label="Data"
                value={chart.range}
                set={(rangeText) => {
                  if (range.safeParse(rangeText.toUpperCase()).success)
                    run([edit(chart, { range: rangeText.toUpperCase() })], 'Changed chart data')
                }}
              />
              <Row>
                <Num
                  label="W"
                  value={chart.width ?? 440}
                  min={180}
                  max={2000}
                  set={(width, j) => run([edit(chart, { width })], 'Resized chart', j)}
                />
                <Num
                  label="H"
                  value={chart.height ?? 266}
                  min={120}
                  max={1600}
                  set={(height, j) => run([edit(chart, { height })], 'Resized chart', j)}
                />
              </Row>
              {['bar', 'column', 'combined'].includes(chart.kind) && <Select
                label="Grouping" options={[{ value: 'clustered', label: 'Clustered' }, { value: 'stacked', label: 'Stacked' },
                  { value: 'percentStacked', label: '100% stacked' }]}
                value={chart.grouping ?? groupings[0]} set={(grouping) => run([edit(chart, { grouping })], 'Changed chart grouping')} />}
              {chart.kind === 'combined' && <Num label="Column series" value={chart.columnSeries ?? 1} min={1} max={256}
                set={(columnSeries) => run([edit(chart, { columnSeries })], 'Changed column series')} />}
              <Select label="Legend" options={options(legends)} value={chart.legend ?? 'bottom'}
                set={(legend) => run([edit(chart, { legend })], 'Moved chart legend')} />
              {!['pie', 'donut'].includes(chart.kind) && <>
                <Text label="Category axis title" value={chart.axisTitles?.category ?? ''} set={(category) =>
                  run([edit(chart, { axisTitles: { ...chart.axisTitles, category } })], 'Changed chart axis title')} />
                <Text label="Value axis title" value={chart.axisTitles?.value ?? ''} set={(value) =>
                  run([edit(chart, { axisTitles: { ...chart.axisTitles, value } })], 'Changed chart axis title')} />
              </>}
              {([['showVal', 'Values'], ['showCatName', 'Categories'], ['showSerName', 'Series names'], ['showPercent', 'Percentages']] as const)
                .map(([key, name]) => <Switch key={key} label={name + ' in labels'} on={!!chart.labels?.[key]}
                  set={(v) => run([edit(chart, { labels: { ...chart.labels, [key]: v } })], 'Changed chart data labels')} />)}
              <Button onClick={() => run([{ id: chart.id, drop: true }], 'Deleted chart')}>Delete chart</Button>
            </Section>
          ) : (
            <>
              <Section title={single ? 'Cell ' + key : 'Range ' + ref(a)}>
                <Row>
                  <Font label="Font" value={style.font ?? 'Arial'} set={(font) => format({ font })} />
                  <Num label="Size" value={style.size ?? 13} min={5} max={200} set={(size, j) => format({ size }, j)} />
                </Row>
                <div className="sheet-align">
                  {(
                    [
                      ['left', AlignLeft],
                      ['center', AlignCenter],
                      ['right', AlignRight],
                    ] as const
                  ).map(([align, Icon]) => (
                    <Button tip={'Align ' + align} key={align} on={style.align === align} onClick={() => format({ align })}>
                      <Icon />
                    </Button>
                  ))}
                  <Button tip="Wrap" on={!!style.wrap} onClick={() => format({ wrap: !style.wrap })}>
                    <WrapText />
                  </Button>
                  <Button tip="Clear formatting" onClick={() => action('style')}>
                    Reset
                  </Button>
                </div>
                <Color label="Text" value={style.color ?? '#202931'} set={(color, j) => format({ color }, j)} />
                <Color label="Fill" value={style.fill} set={(fill, j) => format({ fill }, j)} clear={() => format({ fill: undefined })} />
                <Select
                  label="Format"
                  options={options(formats)}
                  value={style.format ?? 'general'}
                  set={(f) => format({ format: f as Style['format'], code: undefined })}
                />
                <Select
                  label="Borders"
                  value={style.borders ? 'all' : 'none'}
                  options={options(['none', 'all', 'top', 'right', 'bottom', 'left'])}
                  set={(b) =>
                    format({
                      borders:
                        b === 'none'
                          ? undefined
                          : Object.fromEntries((b === 'all' ? ['top', 'left', 'right', 'bottom'] : [b]).map((k) => [k, '#526273'])),
                    })
                  }
                />
              </Section>
              {table && (
                <Section title={table.name}>
                  <Select
                    label={'Column ' + k}
                    options={options(types)}
                    value={table.types?.[k] ?? 'text'}
                    set={(type) => run([edit(table, { ['types/' + k]: type })], 'Changed column type')}
                  />
                  <Switch
                    label="Header row"
                    on={table.header !== false}
                    set={(header) => run([edit(table, { header })], 'Changed table header')}
                  />
                  <Switch label="Total row" on={!!table.total} set={(total) => run([edit(table, { total })], 'Changed total row')} />
                  <Button onClick={() => run([{ id: table.id, drop: true }], 'Converted table to range')}>Convert to range</Button>
                </Section>
              )}
              <ConditionalRules g={g} selection={ref(a)} run={run} />
              <Section title="Protection" fold="shut">
                <Switch label="Lock selected cells" on={style.locked !== false}
                  set={(v) => format({ locked: v })} />
              </Section>
              <Section title="Page setup" fold="shut">
                <Select label="Orientation" options={options(['default', 'portrait', 'landscape'])}
                  value={page.print?.orientation ?? 'default'} set={(v) => setPrint('orientation', v)} />
                <Num label="Paper size (Excel code)" value={page.print?.paperSize ?? 1} min={1} max={65535}
                  set={(v) => setPrint('paperSize', v)} />
                <Switch label="Fit to pages" on={!!page.print?.fitToPage} set={(v) => setPrint('fitToPage', v)} />
                {page.print?.fitToPage && <Row>
                  <Num label="Pages wide" value={page.print.fitToWidth ?? 1} min={0} max={32767} set={(v) => setPrint('fitToWidth', v)} />
                  <Num label="Pages tall" value={page.print.fitToHeight ?? 1} min={0} max={32767} set={(v) => setPrint('fitToHeight', v)} />
                </Row>}
                {margins.map((key) => <Num key={key} label={key[0].toUpperCase() + key.slice(1) + ' margin'}
                  value={page.print?.margins?.[key] ?? (key === 'header' || key === 'footer' ? 0.3 : 0.75)} min={0} max={100} step={0.05} unit="in"
                  set={(v) => setPrint('margins', { ...page.print?.margins, [key]: v })} />)}
                <Text label="Rows to repeat" value={page.print?.repeatRows ?? ''} set={(v) => setPrint('repeatRows', v || undefined)} />
                <Text label="Print area" value={page.print?.area?.join(', ') ?? ''}
                  set={(v) => setPrint('area', v ? v.toUpperCase().split(/,\s*/) : undefined)} />
                <Switch label="Different first page" on={!!page.print?.differentFirst} set={(v) => setPrint('differentFirst', v)} />
                <Switch label="Different odd and even pages" on={!!page.print?.differentOddEven} set={(v) => setPrint('differentOddEven', v)} />
                {headers.filter((key) => key.startsWith('odd') || (key.startsWith('first')
                  ? page.print?.differentFirst : page.print?.differentOddEven)).map((key) => (
                  <Text key={key} label={key.replace('odd', '').replace('first', 'First ').replace('even', 'Even ')}
                    value={page.print?.[key] ?? ''} set={(v) => setPrint(key, v)} />
                ))}
              </Section>
              <Section title="Size">
                <Row>
                  <Num
                    label={k}
                    value={g.width(c)}
                    min={8}
                    max={2000}
                    set={(v, j) => setPage({ ['widths/' + k]: v }, 'Resized column', j)}
                    unit="px"
                  />
                  <Num
                    label={String(r)}
                    value={g.height(r)}
                    min={8}
                    max={600}
                    set={(v, j) => setPage({ ['heights/' + r]: v }, 'Resized row', j)}
                    unit="px"
                  />
                </Row>
              </Section>
              {markers.has(key) && (
                <Section title="Comments">
                  {comments
                    .filter((i) => i.quote === key)
                    .map((i) => (
                      <p key={i.id}>{(i.thread as { text: string }[]).at(-1)?.text}</p>
                    ))}
                </Section>
              )}
            </>
          )}
          <Section title="Sheet">
            <Switch label="Gridlines" on={page.gridlines !== false} set={(gridlines) => setPage({ gridlines }, 'Changed gridlines')} />
            <Select
              label="Locale"
              value={page.locale ?? 'en-US'}
              options={[
                { label: 'English (US)', value: 'en-US' },
                { label: 'Indonesia', value: 'id-ID' },
              ]}
              set={(locale) => setPage({ locale }, 'Changed locale')}
            />
            <Color
              label="Tab"
              value={page.color}
              set={(color, j) => setPage({ color }, 'Changed tab color', j)}
              clear={() => setPage({ color: null }, 'Cleared tab color')}
            />
          </Section>
          <Section title="Freeze panes">
            <Row>
              <Num
                label="Rows"
                value={page.frozenRows ?? 0}
                min={0}
                max={10000}
                set={(frozenRows, j) => setPage({ frozenRows }, 'Froze rows', j)}
              />
              <Num
                label="Cols"
                value={page.frozenColumns ?? 0}
                min={0}
                max={10000}
                set={(frozenColumns, j) => setPage({ frozenColumns }, 'Froze columns', j)}
              />
            </Row>
          </Section>
          {cellMeta.rules.length > 0 && (
            <Section title="Rules">
              {cellMeta.rules.map((t) => (
                <Button key={t.id} onClick={() => run([{ id: t.id, drop: true }], 'Removed rule')}>
                  Remove {t.kind} · {t.range}
                </Button>
              ))}
            </Section>
          )}
        </Props>
      )}
    </div>
  )
}
