import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus,
  Play,
  ChevronDown,
  Type,
  Image,
  Shapes,
  Table2,
  ChartColumn,
  Minus,
  Download,
  Ellipsis,
  LayoutGrid,
  GalleryHorizontalEnd,
  NotebookText,
  Code2,
  Link2,
  X,
} from 'lucide-react'
import type { EditorProps } from '../../work/editor'
import { useInside, useItem } from '../../work/file'
import { accepts } from '../../work/files'
import { pastedBlock } from '../../work/clipboard-block'
import { Button, Menu, Top, download, toast, typing, type Choice } from '../../work/parts'
import { many, newId, slot, type Item } from '../../work/model'
import { config, grids, shapes, type Layout, type Page, type Box, type Role, type Layer } from './layout'
import { addItem, arrange, copies, group, snapshot, ungroup } from './operations'
import { Grid, options, typeOf } from './inspector'
import { TableEditor } from './table-editor'
import { Filmstrip, Present, Thumb, layers, speakerWindow, useScene } from './view'
import { render } from './draw'
import { contents } from './model'
import { saveDeck, importDeck } from './transfer'
import { Stage } from './stage'
import { libraryFile } from '../../library/assets'
import type { Asset } from '../../library/model'
import { PanelView, carried, passing, rail as tabs, takeHeld, type Insert, type Panel, type Target } from './panels'
import { Near, Toolbar } from './toolbar'
import { logoFile } from '../../work/brand'
import { useHand } from '../../work/crew/hand'
import { mentionChoice, mentionSelection } from '../../work/mention'
import { slidesHand } from './crew'
import { intoFile, keep, keepChoice, pieceChoice, pieces } from '../../library/keep'
import { partPicker } from '../../work/part-picker'
import { ProgramDialog } from '../../work/program-dialog'
import { adopt } from './host'
import './slides.css'
import { keepView, viewOf } from '../../work/spot'
import { Undo } from '../../work/undo'

const insertList: Choice[] = [
  { label: 'Text box', value: 'text', icon: <Type /> },
  { label: 'Picture', value: 'picture', icon: <Image /> },
  { label: 'Table', value: 'table', icon: <Table2 /> },
  { label: 'Chart', value: 'chart', icon: <ChartColumn /> },
  { label: 'Code…', value: 'code', icon: <Code2 />, about: 'With its name, line numbers and colors' },
  { label: 'From a file…', value: 'linked', icon: <Link2 />, about: 'A diagram, a chart, a design' },
  pieceChoice,
  '-',
  ...options(shapes.filter((v) => v !== 'path')).map((o) => ({ ...o, ...(o.value === 'rect' ? { label: 'Rectangle', icon: <Shapes /> } : {}) })),
]
const natural = new Map<string, [number, number]>()
async function measure(url: string | undefined, id: string) {
  if (!url || natural.has(id)) return
  const img = document.createElement('img')
  img.src = url
  await img.decode().catch(() => {})
  if (img.naturalWidth) natural.set(id, [img.naturalWidth, img.naturalHeight])
}
let clipboard: { list: Item[]; file: string } | undefined
export default function SlidesEditor(props: EditorProps) {
  const { file: f, openPart, select, selected } = props
  const roots = useInside(f),
    ids = useMemo(() => roots.filter((id) => f.get(id)?.type === 'slide'), [roots, f])
  const settings = useItem(f, roots.find((id) => f.get(id)?.type === 'deck') ?? 'deck')
  const d = useMemo(() => config(settings), [settings])
  const id = props.part && ids.includes(props.part) ? props.part : ids[0],
    index = ids.indexOf(id)
  const s = useItem<Page>(f, id ?? '')
  const [seen] = useState(() => viewOf<{ zoom: number; strip: boolean }>(f.id))
  const [zoom, setZoom] = useState(seen?.zoom ?? 1),
    [panel, turn] = useState<Panel>(() => (innerWidth > 900 && !f.readOnly && (document.querySelector('.w-card')?.clientWidth ?? innerWidth) >= (ids.length < 2 ? 900 : 1000) ? 'design' : '')),
    [target, aim] = useState<Target>('background'),
    [strip, toggleStrip] = useState(seen?.strip ?? true),
    [wide, spread] = useState(false),
    [editing, edit] = useState(''),
    [grid, editGrid] = useState(''),
    [context, menu] = useState<{ x: number; y: number; slide?: boolean }>(),
    [show, present] = useState<{ ids: string[]; popup: Window | null; preview?: boolean }>()
  const [marked, mark] = useState<string[]>([]),
    [rail, focusRail] = useState(false)
  const [busy, working] = useState(false)
  const pptx = useRef<HTMLInputElement>(null),
    picker = useRef<HTMLInputElement>(null),
    wanted = useRef<{ bg?: boolean; replace?: string; more?: Insert }>({}),
    // The panel to go back to, and a text box nobody has written in yet.
    before = useRef<Panel>(panel),
    fresh = useRef('')
  const root = useRef<HTMLDivElement>(null)
  useHand(f, slidesHand(f, () => root.current, id ?? ''))
  const rev = useScene(f, id ?? '')
  const boxes = useMemo(() => (s ? layers(d, s, f) : []), [d, s, f, rev])
  const chosen = boxes.filter((b) => selected.includes(b.id))
  const pages = useMemo(() => (marked.includes(id) ? ids.filter((i) => marked.includes(i)) : [id]), [marked, id, ids])
  const locked = chosen.some((b) => b.locked)
  const reveal = (next: Panel, to: Target = 'background') => {
    const same = next === panel && (next !== 'color' || to === target)
    if (!passing(panel, target)) before.current = panel
    aim(to)
    turn(same ? (passing(next, to) ? before.current : '') : next)
  }
  // Settings of what was chosen make room when nothing is chosen any more.
  useEffect(() => {
    if (!chosen.length && passing(panel, target)) turn(innerWidth > 900 ? before.current : '')
  }, [chosen.length > 0, panel, target])
  // From the check of the file: the settings of the deck.
  useEffect(() => {
    if (selected.includes(d.id)) turn('design')
  }, [selected])
  function choose(list: string[]) {
    select(list)
    focusRail(false)
    mark([])
  }
  function open(id: string, list = [id]) {
    edit('')
    editGrid('')
    mark(list)
    select([])
    focusRail(true)
    openPart(id)
  }

  function add() {
    const next = newId(),
      at = slot(f.in(), s ? f.in().findIndex((i) => i.id === id) + 1 : f.in().length)
    f.edit([{ id: next, data: { type: 'slide', at, layout: 'two columns' } }], 'Added slide')
    open(next)
  }
  function layout(value: string) {
    if (!s) return
    const slots = grids[value as Layout].map((a) => a.role)
    const assigned = new Map<string, Role>()
    for (const b of boxes) {
      const role = b.role ?? (b.type === 'image' ? 'picture' : b.type === 'chart' ? 'chart' : b.type === 'table' ? 'table' : undefined)
      if (role && slots.includes(role)) {
        assigned.set(b.id, role)
        slots.splice(slots.indexOf(role), 1)
      }
    }
    for (const b of boxes) {
      if (b.type !== 'text' || assigned.has(b.id)) continue
      const role =
        (!b.role && slots.includes('title') ? 'title' : undefined) ??
        (['body', 'subtitle', 'heading', 'caption', 'title'] as const).find((k) => slots.includes(k))
      if (role) {
        assigned.set(b.id, role)
        slots.splice(slots.indexOf(role), 1)
      }
    }
    f.edit(
      [
        { id, set: { layout: value } },
        ...boxes.map((b) => ({
          id: b.id,
          set: assigned.has(b.id)
            ? { role: assigned.get(b.id), slot: null, x: null, y: null, w: null, h: null }
            : { x: b.x, y: b.y, w: b.w, h: b.h },
        })),
      ],
      'Applied ' + value + ' layout',
    )
  }
  function picture(bg = false, replace?: string, more?: Insert) {
    wanted.current = { bg, replace, more }
    picker.current?.click()
  }
  async function upload(blob: Blob, options: typeof wanted.current = {}) {
    try {
      const picture = await f.upload(blob)
      await measure(f.picture(picture), picture)
      if (options.bg) f.edit([{ id, set: { picture, gradient: null } }], 'Changed background')
      else if (options.replace) f.edit([{ id: options.replace, set: { picture, source: null } }], 'Replaced picture')
      else insert('image', { ...options.more, picture })
    } catch {
      toast.show('Could not add this picture.')
    }
  }
  async function graphic(blob: File, asset: Asset, at?: { x: number; y: number }) {
    const picture = await f.upload(blob)
    if (asset.width && asset.height) natural.set(picture, [asset.width, asset.height])
    insert('image', { picture, at, fields: { alt: asset.title, fit: 'contain' } })
  }
  // How large a picture is by itself, so it comes in without being cut.
  useEffect(() => {
    for (const i of f.items.values()) if (typeof i.picture === 'string') void measure(f.picture(i.picture), i.picture)
  }, [f])
  const kept = intoFile(f, { part: id }, (ids) => (f.get(ids[0])?.type === 'slide' ? open(ids[0], ids) : choose(ids)))
  const offered: Choice[] = props.brand?.logo ? [...insertList.slice(0, 6), { label: 'Logo', value: 'logo', icon: <Image />, about: 'From the brand of this project' }, ...insertList.slice(6)] : insertList
  const [coding, writeCode] = useState(false)
  function insert(kind: string, more: Insert = {}) {
    const { role, slot, plain, picture: pictureId, at } = more
    if (kind === 'logo') {
      const file = logoFile(props.brand)
      if (file) void upload(file, { more: { ...more, role: 'logo' } })
      return
    }
    if (kind === 'pieces') return pieces.open(kept)
    if (kind === 'code') return writeCode(true)
    if (kind === 'linked') return partPicker.open({ file: f, where: { part: id }, done: (made) => choose([made]) })
    if (kind === 'picture') return picture(false, undefined, more)
    const shape = shapes.find((a) => a === kind)
    const type = shape ? 'shape' : kind,
      unit = Math.min(d.w, d.h),
      size = Number(more.fields?.size ?? Math.round(d.w / 48))
    let width = type === 'text' ? d.w * 0.5 : type === 'icon' ? unit * 0.16 : shape === 'line' ? d.w * 0.3 : shape ? unit * 0.3 : d.w * 0.5
    let height = type === 'text' ? (plain ? d.h * 0.4 : size * 1.4) : type === 'icon' ? width : shape === 'line' ? 2 : shape === 'rect' ? unit * 0.22 : shape ? width : d.h * 0.5
    if (type === 'image' && pictureId) {
      const [w, h] = natural.get(pictureId) ?? [16, 9],
        part = role === 'logo' ? 0.2 : 0.5
      width = Math.min(d.w * part, (d.h * part * w) / h)
      height = (width * h) / w
    }
    const x = at ? at.x - width / 2 : (d.w - width) / 2,
      y = at ? at.y - height / 2 : (d.h - height) / 2
    const place = role && role !== 'logo' ? { role, slot } : { ...(role ? { role } : {}), x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) }
    const fields: Record<string, unknown> = { type, ...place }
    if (type === 'text') Object.assign(fields, { runs: plain ? [{ text: plain }] : [], ...(!role ? { size } : {}) })
    if (shape) fields.shape = shape
    if (type === 'image') Object.assign(fields, { picture: pictureId }, role === 'logo' ? { alt: 'Logo', fit: 'contain' } : {})
    if (type === 'table') fields.cells = Array.from({ length: 4 }, () => ['', '', ''])
    if (type === 'chart')
      Object.assign(fields, {
        chart: 'column',
        data: [
          ['', ''],
          ['', 0],
          ['', 0],
        ],
      })
    for (const [k, v] of Object.entries(more.fields ?? {})) if (v !== undefined) fields[k] = v
    const e = addItem(f, id, fields)
    f.edit([e], 'Added ' + type)
    if (innerWidth <= 900) turn('')
    spread(false)
    choose([e.id])
    if (type === 'text' && !plain) {
      fresh.current = e.id
      edit(e.id)
    }
    if (type === 'table' || type === 'chart') editGrid(e.id)
  }
  // A new text box that stays empty would be there without anyone seeing it.
  function editText(next: string) {
    const was = fresh.current
    fresh.current = ''
    edit(next)
    const b = was && !next ? f.get(was) as Layer | undefined : undefined
    if (b && !b.role && !b.runs?.some((r) => r.text.trim())) {
      f.edit([{ id: was, drop: true }], 'Removed an empty text box')
      select([])
    }
  }
  function paint(to: Target, value: string, join?: string) {
    if (to === 'background') f.edit([{ id, set: { background: value, gradient: null, picture: null } }], 'Changed background', join)
    else if (to === 'color') typeOf(f, chosen)('color', value, join)
    else set(to, value, join)
  }
  function drop(data: DataTransfer, x: number, y: number) {
    const from = takeHeld(),
      file = [...data.files].find((v) => v.type.startsWith('image/'))
    if (from && data.getData(carried) === from.kind) {
      if (from.asset && from.version) void libraryFile(from.asset, from.version).then(
        (blob) => graphic(blob, from.asset!, { x, y }),
      ).catch(() => toast.show('Could not add this graphic.'))
      else insert(from.kind, { ...from.more, at: { x, y } })
    }
    else if (file) void upload(file, { more: { at: { x, y } } })
  }
  function activate(b: Box) {
    if (b.locked) return
    choose([b.id])
    if (b.type === 'text' || b.type === 'shape') edit(b.id)
    if (b.type === 'table' || b.type === 'chart') editGrid(b.id)
    if (b.type === 'image') picture(false, b.id)
  }
  function paste(list: Item[], duplicate = false) {
    if (!list.length) return
    const to = copies(f, list, id, boxes)
    f.edit(to.edits, duplicate ? 'Duplicated selection' : 'Pasted selection')
    if (to.slides) open(to.ids[0], to.ids)
    else choose(to.ids)
  }
  const selectedIds = chosen.map((b) => b.id)
  function action(cmd: string, list = chosen, slides = false) {
    if (cmd === 'mention') return mentionSelection()
    if (cmd === 'keep') return keep.open(f.about)
    const targets = slides ? pages : list.map((b) => b.id)
    if (cmd === 'new') {
      add()
      return
    }
    if (cmd === 'hide') {
      f.edit(
        pages.map((id) => ({ id, set: { hidden: !s?.hidden } })),
        s?.hidden ? 'Showed slides' : 'Hid slides',
      )
      return
    }
    if (cmd === 'copy') {
      clipboard = { list: snapshot(f, targets), file: f.id }
      return
    }
    if (cmd === 'paste') {
      if (clipboard?.file === f.id) paste(clipboard.list)
      return
    }
    if (cmd === 'duplicate') {
      paste(snapshot(f, targets), true)
      return
    }
    if (cmd === 'delete') {
      if (slides && targets.length === ids.length) {
        toast.show('Keep at least one slide.')
        return
      }
      const left = ids.filter((i) => !targets.includes(i))
      f.edit(
        targets.filter((i) => !f.get(i)?.locked).map((id) => ({ id, drop: true })),
        slides ? 'Removed slides' : 'Removed objects',
      )
      if (slides) open(left[Math.min(index, left.length - 1)])
      else choose([])
      return
    }
    if (!list.length) return
    if (cmd === 'lock') {
      f.edit(
        list.map((b) => ({ id: b.id, set: { locked: !list[0].locked } })),
        'Changed lock',
      )
      return
    }
    if (list.some((b) => b.locked)) return
    if (cmd === 'data') {
      editGrid(list[0].id)
      return
    }
    if (cmd === 'group' || cmd === 'ungroup') {
      if ((cmd === 'group' && list.length < 2) || (cmd === 'ungroup' && list[0].type !== 'group')) return
      const result = cmd === 'group' ? group(list, id) : ungroup(list[0], f.in(id))
      f.edit(result.edits, cmd === 'group' ? 'Grouped objects' : 'Ungrouped objects')
      choose(result.ids)
      return
    }
    f.edit(arrange(list, cmd, d, f.in(id)), 'Arranged objects')
  }
  function set(key: string, value: unknown, join?: string) {
    f.edit(
      chosen.filter((b) => !b.locked).map((b) => ({ id: b.id, set: { [key]: value } })),
      'Changed ' + key,
      join,
    )
  }
  function moveSlides(target: number, dragged: string[]) {
    const left = ids.filter((i) => !dragged.includes(i))
    const at = ids.slice(0, target).filter((i) => !dragged.includes(i)).length
    const keys = many(dragged.length, f.get(left[at - 1])?.at ?? settings?.at, f.get(left[at])?.at)
    f.edit(
      dragged.map((id, i) => ({ id, set: { at: keys[i] } })),
      'Moved slides',
    )
    open(dragged[0], dragged)
  }
  function play(speaker = false) {
    const visible = ids.filter((i) => !f.get(i)?.hidden)
    if (!visible.length) {
      toast.show('Show a slide before presenting.')
      return
    }
    present({ ids: visible, popup: speaker ? speakerWindow() : null })
  }
  async function transfer(file?: File, ext = 'pptx') {
    working(true)
    try {
      if (file) open(await importDeck(f, file))
      else if (ext === 'pdf') {
        const { savePDF } = await import('../../work/pdf')
        const { d, pages, boxes } = contents(f.items)
        await savePDF(f, (t) => pages.map((s, i) => render(d, s, boxes(s), i, t)))
      } else if (ext === 'png') {
        const { png, snapshot: drawSlide } = await import('../diagram/snapshot')
        const image = await png(await drawSlide(f, id))
        download(image, f.about.name + ' - slide ' + (index + 1) + '.png', 'image/png')
      } else await saveDeck(f)
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Could not process this file.')
    } finally {
      working(false)
    }
  }
  useEffect(() => {
    if (show || !s) return
    function key(e: KeyboardEvent) {
      if (
        typing(e) ||
        e.defaultPrevented ||
        document.querySelector('dialog[open]') ||
        (e.target instanceof HTMLElement && e.target.closest('[role="menu"]'))
      )
        return
      const mod = e.ctrlKey || e.metaKey,
        k = e.key.toLowerCase()
      const slideSelection = rail && !chosen.length
      if (e.key === 'Escape') {
        choose([])
        menu(undefined)
        return
      }
      if (e.key === 'F5') play(e.shiftKey)
      else if (f.readOnly) {
        if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key))
          open(ids[Math.max(0, Math.min(ids.length - 1, index + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1)))])
        else return
      } else if (mod && k === 'm') add()
      else if (mod && k === 'a') {
        if (slideSelection) mark(ids)
        else choose(boxes.map((b) => b.id))
      } else if (mod && k === 'd') action('duplicate', chosen, slideSelection)
      else if (mod && k === 'g') action(e.shiftKey ? 'ungroup' : 'group')
      else if (mod && (k === ']' || k === '[')) action(k === ']' ? 'front' : 'back')
      else if (mod && ['b', 'i', 'u'].includes(k) && chosen.length && chosen.every((b) => b.type === 'text' || b.type === 'shape')) {
        const key = k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline'
        set(key, !chosen[0][key])
      } else if (e.key === 'Delete' || e.key === 'Backspace') action('delete', chosen, slideSelection)
      else if (e.key.startsWith('Arrow')) {
        const amount = e.shiftKey ? 10 : 1,
          sign = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1
        if (!chosen.length) {
          if (mod && rail) moveSlides(index + (sign === 1 ? 2 : -1), pages)
          else open(ids[Math.max(0, Math.min(ids.length - 1, index + sign))])
        } else {
          const axis = ['ArrowLeft', 'ArrowRight'].includes(e.key) ? 'x' : 'y'
          f.edit(
            chosen.filter((b) => !b.locked).map((b) => ({ id: b.id, set: { [axis]: b[axis] + amount * sign } })),
            'Nudged objects',
            'nudge' + selectedIds.join(),
          )
        }
      } else if (e.key === 'Enter' && chosen.length === 1 && !(e.target instanceof HTMLButtonElement)) activate(chosen[0])
      else return
      e.preventDefault()
    }
    function copy(e: ClipboardEvent) {
      if (typing(e) || !e.clipboardData || (!chosen.length && !rail)) return
      e.preventDefault()
      action('copy', chosen, rail)
      e.clipboardData.setData('application/x-hyperflow-slides', f.id)
      e.clipboardData.setData(
        'text/plain',
        clipboard!.list
          .map((b) => (b as Layer).runs?.map((r) => r.text).join(''))
          .filter(Boolean)
          .join('\n'),
      )
      if (e.type === 'cut' && !f.readOnly) action('delete', chosen, rail)
    }
    function pasted(e: ClipboardEvent) {
      if (!e.clipboardData || f.readOnly) return
      const inText = e.target instanceof Element && e.target.closest('.slides-edit')
      if (typing(e) && !inText) return
      const data = e.clipboardData,
        plain = data.getData('text/plain')
      const block = pastedBlock(data, 'slides')
      if (block) {
        e.preventDefault()
        e.stopPropagation()
        if (inText) editText('')
        const made = adopt!(f.items, block, { part: id })
        f.edit(made.edits, block.code ? 'Pasted code' : 'Pasted table')
        choose([made.id])
        return
      }
      if (inText) return
      const img = [...data.files].find((f) => f.type.startsWith('image/'))
      if (clipboard?.file === f.id && data.getData('application/x-hyperflow-slides') === f.id) paste(clipboard.list)
      else if (img) void upload(img)
      else if (plain) insert('text', { plain: plain.slice(0, 100000) })
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('copy', copy)
    window.addEventListener('cut', copy)
    window.addEventListener('paste', pasted, true)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('copy', copy)
      window.removeEventListener('cut', copy)
      window.removeEventListener('paste', pasted, true)
    }
  })
  const thumbnails = useMemo(
    () =>
      ids.map((p, i) => (
        <button
          className="slides-page"
          data-page={p}
          key={p}
          aria-current={p === id}
          aria-pressed={pages.includes(p)}
          aria-label={'Slide ' + (i + 1)}
          draggable={!f.readOnly}
          onClick={(e) => {
            const range = e.shiftKey
              ? ids.slice(Math.min(index, i), Math.max(index, i) + 1)
              : e.ctrlKey || e.metaKey
                ? pages.includes(p) && pages.length > 1
                  ? pages.filter((a) => a !== p)
                  : [...new Set([...pages, p])]
                : [p]
            open(range.includes(p) ? p : range[0], range)
          }}
          onDragStart={(e) => {
            e.dataTransfer.setData('application/x-slides-order', JSON.stringify(pages.includes(p) ? pages : [p]))
            e.dataTransfer.effectAllowed = 'move'
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/x-slides-order')) {
              e.preventDefault()
              e.currentTarget.dataset.drop =
                e.clientX > e.currentTarget.getBoundingClientRect().left + e.currentTarget.clientWidth / 2 ? 'after' : 'before'
            }
          }}
          onDragLeave={(e) => delete e.currentTarget.dataset.drop}
          onDrop={(e) => {
            e.preventDefault()
            const target = i + Number(e.currentTarget.dataset.drop === 'after')
            delete e.currentTarget.dataset.drop
            const data = e.dataTransfer.getData('application/x-slides-order')
            if (data) {
              const list = JSON.parse(data)
              moveSlides(
                target,
                ids.filter((a) => Array.isArray(list) && list.includes(a)),
              )
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            if (f.readOnly) return
            open(p, pages.includes(p) ? pages : [p])
            menu({ slide: true, x: e.clientX, y: e.clientY })
          }}
          onDoubleClick={() => spread(false)}
        >
          <Thumb d={d} f={f} id={p} index={i} />
        </button>
      )),
    [f, d, ids, id, pages, settings, openPart, select],
  )
  if (!s)
    return (
      <Button onClick={add}>
        <Plus />
        Add slide
      </Button>
    )
  const gridBox = boxes.find((b) => b.id === grid)
  const slideActions: Choice[] = [
    { label: 'New slide', value: 'new', hint: 'Ctrl M' },
    { label: 'Duplicate slide', value: 'duplicate', hint: 'Ctrl D' },
    { label: s.hidden ? 'Show slide' : 'Hide slide', value: 'hide' },
    keepChoice,
    { label: 'Delete slide', value: 'delete', danger: true, disabled: pages.length === ids.length },
  ]
  const actions: Choice[] = [
    { value: 'copy', label: 'Copy', disabled: !chosen.length },
    { value: 'paste', label: 'Paste', disabled: clipboard?.file !== f.id },
    { value: 'duplicate', label: 'Duplicate', disabled: !chosen.length },
    '-',
    { value: 'front', label: 'Bring to front', disabled: locked },
    { value: 'back', label: 'Send to back', disabled: locked },
    { value: 'lock', label: locked ? 'Unlock' : 'Lock' },
    chosen[0]?.type === 'group' ? { value: 'ungroup', label: 'Ungroup' } : { value: 'group', label: 'Group', disabled: chosen.length < 2 },
    '-',
    { label: 'Delete', value: 'delete', danger: true, disabled: locked },
  ]
  const use = { f, d, s, boxes, chosen, brand: props.brand, target, insert, layout, action, set, paint, choose }
  useEffect(() => keepView(f.id, { zoom, strip }), [f, zoom, strip])
  const slide = Math.log10(zoom / 0.4)
  const magnify = useCallback((by: number) => setZoom((z) => Math.max(0.4, Math.min(4, z * by))), [])
  const zoomTo = (v: number) => setZoom(Math.max(0.4, Math.min(4, Math.round(v * 10) / 10)))
  return (
    <div className="slides-root" ref={root} data-panel={panel || undefined} data-chosen={chosen.length > 0 || undefined}>
      <Top>
        <div className="slides-top">
          <Menu
            label="Download"
            options={[
              { label: 'PDF (.pdf)', value: 'pdf' },
              { label: 'Current slide (.png)', value: 'png' },
              { label: 'PowerPoint (.pptx)', value: 'pptx' },
            ]}
            button={(open) => (
              <Button tip="Download" disabled={busy} onClick={open}>
                <Download />
              </Button>
            )}
            pick={(ext) => transfer(undefined, ext)}
          />
          <Button tip="Present" onClick={() => play()}>
            <Play />
            <span>Present</span>
          </Button>
          <Menu
            label="Presentation options"
            options={[{ value: 'speaker', label: 'Presenter view' }]}
            pick={() => play(true)}
            button={(open) => (
              <Button tip="Presentation options" onClick={open}>
                <ChevronDown />
              </Button>
            )}
          />
        </div>
      </Top>
      {!f.readOnly && (
        <aside className="slides-side w-block" aria-label="Add and change">
          <nav aria-label="Panels">
            {tabs.map(([key, name, Icon]) => (
              <button key={key} type="button" aria-pressed={panel === key} onClick={() => reveal(key)}>
                <Icon />
                {name}
              </button>
            ))}
          </nav>
          {panel && (
            <PanelView
              panel={panel}
              {...use}
              picture={(bg) => picture(bg, bg ? undefined : chosen[0]?.id)}
              upload={() => picture()}
              graphic={graphic}
              kept={kept}
              pptx={() => pptx.current?.click()}
              play={() => present({ ids: [id], popup: null, preview: true })}
              close={() => turn(passing(panel, target) && innerWidth > 900 ? before.current : '')}
            />
          )}
        </aside>
      )}
      <section className="slides-main">
        {!f.readOnly && (
          <div className="slides-bar w-block" role="toolbar" aria-label="Settings">
            <div>
              <Toolbar {...{ f, d, s, chosen, panel, target, action, set }} open={reveal} picture={() => picture(false, chosen[0]?.id)} />
            </div>
            {chosen.length > 0 && (
              <Button className="slides-done" tip="Done" onClick={() => choose([])}>
                <X />
              </Button>
            )}
          </div>
        )}
        {wide ? (
          <div className="slides-all" aria-label="All slides">
            {thumbnails}
          </div>
        ) : (
          <Stage
            {...{ f, d, s, boxes, chosen, index, zoom, magnify, editing, activate, drop }}
            animate={panel === 'animate'}
            edit={editText}
            insert={(kind, role, slot) => insert(kind, { role, slot })}
            select={choose}
            near={(factor) => !f.readOnly && !editing && panel !== 'animate' && chosen.length > 0 && <Near {...{ d, chosen, factor, action }} more={actions} />}
            context={(x, y, b) => {
              if (b && !selected.includes(b)) choose([b])
              if (!f.readOnly) menu({ x, y })
            }}
          />
        )}
        <footer className="slides-foot w-block">
          {strip && !wide && (
            <Filmstrip
              d={d}
              index={index}
              end={
                !f.readOnly && (
                  <button type="button" className="slides-add" aria-label="Add slide" title="Add slide (Ctrl M)" onClick={add}>
                    <Plus />
                  </button>
                )
              }
            >
              {thumbnails}
            </Filmstrip>
          )}
          <div className="slides-status">
            <Undo file={f} />
            {!f.readOnly && (
              <Button on={panel === 'notes'} onClick={() => reveal('notes')}>
                <NotebookText />
                Notes
              </Button>
            )}
            {!f.readOnly && (
              <Menu
                label="Slide options"
                options={slideActions}
                pick={(v) => action(v, [], true)}
                button={(open) => (
                  <Button tip="Slide options" onClick={open}>
                    <Ellipsis />
                  </Button>
                )}
              />
            )}
            <i />
            <Button tip="Zoom out" disabled={zoom <= 0.4} onClick={() => zoomTo(zoom - 0.2)}>
              <Minus />
            </Button>
            <input type="range" aria-label="Zoom" min={0} max={1} step={0.01} value={slide} aria-valuetext={Math.round(zoom * 100) + '%'} style={{ '--at': slide } as React.CSSProperties} onChange={(e) => zoomTo(0.4 * 10 ** +e.target.value)} />
            <Button tip="Zoom in" disabled={zoom >= 4} onClick={() => zoomTo(zoom + 0.2)}>
              <Plus />
            </Button>
            <Button tip="Fit slide" className="slides-fit" onClick={() => setZoom(1)}>
              {zoom === 1 ? 'Fit' : Math.round(zoom * 100) + '%'}
            </Button>
            <Button tip={strip ? 'Hide the slides' : 'Show the slides'} on={strip && !wide} onClick={() => (wide ? spread(false) : toggleStrip(!strip))}>
              <GalleryHorizontalEnd />
              {index + 1} / {ids.length}
            </Button>
            <Button tip="Grid view" on={wide} onClick={() => spread(!wide)}>
              <LayoutGrid />
            </Button>
          </div>
        </footer>
      </section>
      {!f.readOnly && (
        <>
          <input
            hidden
            type="file"
            aria-label="Import PowerPoint"
            accept={accepts('slides')}
            ref={pptx}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void transfer(file)
              e.target.value = ''
            }}
          />
          <input
            hidden
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
            ref={picker}
            onChange={(e) => {
              const img = e.target.files?.[0]
              if (img) void upload(img, wanted.current)
              e.target.value = ''
            }}
          />
          {context && (
            <Menu
              label="Actions"
              options={
                context.slide
                  ? slideActions
                  : chosen.length
                    ? [...mentionChoice(), ...actions, keepChoice]
                    : [{ label: 'Paste', value: 'paste', disabled: clipboard?.file !== f.id }, ...offered]
              }
              at={context}
              close={() => menu(undefined)}
              pick={(v) => (context.slide || chosen.length || v === 'paste' ? action(v, chosen, context.slide) : insert(v))}
            />
          )}
          {coding && (
            <ProgramDialog
              close={() => writeCode(false)}
              add={(table) => {
                const made = adopt!(f.items, table, { part: id })
                f.edit(made.edits, 'Added code')
                choose([made.id])
              }}
            />
          )}
          {gridBox?.type === 'table' && <TableEditor key={gridBox.id} b={gridBox} d={d} f={f} close={() => editGrid('')} />}
          {gridBox?.type === 'chart' && <Grid b={gridBox} close={() => editGrid('')} set={set} />}
        </>
      )}
      {show && <Present f={f} d={d} {...show} start={id} close={() => present(undefined)} />}
    </div>
  )
}
