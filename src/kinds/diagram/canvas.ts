import type { WorkFile } from '../../work/file'
import { tools } from '../../work/draw'
import { toast, typing } from '../../work/parts'
import { compactFlow } from './compact'
import { newId, withInside, type Edit } from '../../work/model'
import { dimensions, sides, words, type Block, type Point, type Box, type End, type Side, type Page, type Link, type Placed } from './schema'
import { center, dist, hits, minus, nearest, normals, plus, pointsBox, port, rotate, route, scene, type Entry, type Scene } from './geometry'
import { bounds, overlaps, arrange, type Layout } from './layout'
import { render, wire, along } from './render'
import { blockData, insertion, erase, connected, clone, group, nextShape, editLabel } from './commands'
import { zoomBy } from '../../work/pinch'
import { over } from '../../work/legible'

const ns = 'http://www.w3.org/2000/svg'
const origin = { x: 0, y: 0 }
const path = (ps: Point[]) => 'M' + ps.map((p) => p.x + ' ' + p.y).join('L')
const outline = (b: Box) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none"/>`
const closest = (e: Event, key: string) => (e.target as Element).closest<SVGElement>('[data-' + key + ']')?.dataset[key]
type Gesture = { move(p: Point, e: PointerEvent): void; end(p: Point, e: PointerEvent): void }
export type Prompt = { x: number; y: number; from: End; p: Point }
// What can be put on the page: a shape, or a line with a look of its own.
export type Piece = { tool: string; data?: Record<string, unknown> }
type Actions = {
  select(ids: string[]): void
  pick(tool: string): void
  offer(p?: Prompt): void
  menu(at: { x: number; y: number }): void
  image(): void
  zoom(z: number): void
  empty(v: boolean): void
  paste(e: ClipboardEvent): void
}

// The letters are those of the canvas, the numbers those of Excalidraw.
const keys: Record<string, string> = {
  move: 'v1', hand: 'h', rectangle: 'r2', diamond: 'd3', ellipse: 'o4', link: 'a5', line: 'l6', pencil: 'p7', text: 't8', picture: '9', eraser: 'e0',
}

export class Canvas {
  host: HTMLElement
  world: HTMLElement
  layer: SVGGElement
  handles: SVGGElement
  helper: SVGGElement
  file: WorkFile
  s: Scene
  tools: ReturnType<typeof tools>
  actions: Actions
  selection: string[] = []
  tool = 'move'
  // The look of the next line, and the shape just put there: typing names it.
  wire: Record<string, unknown> = {}
  fresh = ''
  z = 1
  pos = origin
  space = false
  hover = ''
  gesture?: Gesture
  touches = new Map<number, Point>()
  visible = new Map<string, SVGGElement>()
  paper = '#ffffff'
  unlisten: (() => void)[] = []
  frame = 0
  refresh = 0
  animate = false
  closed = false
  field?: HTMLTextAreaElement
  constructor(host: HTMLElement, file: WorkFile, page: Page, actions: Actions) {
    this.host = host
    this.file = file
    this.actions = actions
    this.tools = tools((id) => file.picture(id))
    this.world = host.querySelector('.diagram-world')!
    const [layer, handles, helper] = this.world.firstElementChild!.children
    this.layer = layer as SVGGElement
    this.handles = handles as SVGGElement
    this.helper = helper as SVGGElement
    this.s = scene(file.items, page, { get: (id) => file.in(id) }, file.items.size > 800)
    this.updatePaper()
    const theme = new MutationObserver(() => {
      this.updatePaper()
      for (const [id, g] of this.visible) this.content(g, this.s.entries.get(id)!)
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-studio-theme'] })
    this.unlisten.push(() => theme.disconnect())
    this.fit(false, true)
    this.watch()
    const abort = new AbortController(),
      signal = abort.signal
    const resize = new ResizeObserver(() => {
      this.paint()
    })
    resize.observe(host)
    this.unlisten.push(
      () => abort.abort(),
      () => resize.disconnect(),
    )
    host.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        if (e.ctrlKey || e.metaKey) this.zoom(this.z * zoomBy(e, 0.005), this.local(e))
        else {
          const mult = e.deltaMode ? 16 : 1
          this.pos = minus(this.pos, { x: mult * (e.shiftKey ? e.deltaX || e.deltaY : e.deltaX), y: mult * (e.shiftKey ? 0 : e.deltaY) })
          this.camera()
        }
      },
      { signal, passive: false },
    )
    host.addEventListener('pointerdown', this.down, { signal })
    host.addEventListener('pointermove', this.move, { signal })
    host.addEventListener('pointerup', this.up, { signal })
    host.addEventListener(
      'pointercancel',
      (e) => {
        this.touches.delete(e.pointerId)
        this.cancel()
      },
      { signal },
    )
    host.addEventListener(
      'dblclick',
      (e) => {
        if (file.readOnly || typing(e)) return
        const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGElement>('[data-id]')?.dataset.id
        if (id) this.write(id)
        else if (this.tool === 'move') this.add('text', this.point(e))
      },
      { signal },
    )
    host.addEventListener(
      'contextmenu',
      (e) => {
        if (typing(e)) return
        e.preventDefault()
        if (file.readOnly) return
        const id = this.outer(closest(e, 'owner') ?? closest(e, 'id') ?? '')
        if (!id) this.select([])
        else if (!this.selection.includes(id)) this.select([id])
        this.pick('move')
        actions.menu({ x: e.clientX, y: e.clientY })
      },
      { signal },
    )
    window.addEventListener('keydown', this.key, { signal })
    window.addEventListener(
      'keyup',
      (e) => {
        if (e.code === 'Space') {
          this.space = false
          this.cursor()
        }
      },
      { signal },
    )
    window.addEventListener(
      'blur',
      () => {
        this.space = false
        this.cursor()
      },
      { signal },
    )
    window.addEventListener('copy', this.copy, { signal })
    window.addEventListener('cut', this.copy, { signal })
    window.addEventListener(
      'paste',
      (e) => {
        if (!typing(e) && !file.readOnly && !document.querySelector('dialog[open]')) actions.paste(e)
      },
      { signal },
    )
  }
  subscribed = new Map<string, string>()
  subscriptions: (() => void)[] = []
  watch() {
    const update = () => {
      if (!this.refresh)
        this.refresh = requestAnimationFrame(() => {
          this.refresh = 0
          this.rebuild()
        })
    }
    if (
      this.subscriptions.length &&
      this.subscribed.size === this.s.entries.size &&
      this.s.index.all.every((e) => this.subscribed.get(e.item.id) === e.item.type)
    )
      return
    this.subscribed.clear()
    this.subscriptions.forEach((f) => f())
    this.subscriptions = [this.file.on(this.s.page.id, update), this.file.on('in:' + this.s.page.id, update)]
    for (const [id, e] of this.s.entries) {
      this.subscribed.set(id, e.item.type)
      this.subscriptions.push(this.file.on(id, update))
      if (e.item.type === 'group') this.subscriptions.push(this.file.on('in:' + id, update))
    }
    this.actions.empty(!this.s.entries.size)
  }
  updatePaper() {
    const theme = getComputedStyle(this.host).getPropertyValue('--diagram-paper').trim() || '#ffffff'
    const bg = this.s.page.background
    this.paper = bg && bg.toLowerCase() !== '#ffffff' ? over(bg, theme) : theme
    this.host.style.backgroundColor = this.paper
  }
  rebuild(force = false) {
    const p = this.file.get(this.s.page.id) as Page
    if (!p || this.closed) return
    const old = this.s
    this.s = scene(this.file.items, p, { get: (id) => this.file.in(id) }, this.file.items.size > 800)
    if (old.page.background !== p.background) this.updatePaper()
    this.watch()
    for (const [id, g] of this.visible) {
      const before = old.entries.get(id),
        after = this.s.entries.get(id)
      if (!force && old.page === p && before && after && JSON.stringify(before) === JSON.stringify(after)) continue
      if (this.animate && before && after && after.item.type !== 'link') {
        const delta = minus(before.box, after.box)
        g.animate([{ transform: 'translate(' + delta.x + 'px,' + delta.y + 'px)' }, { transform: 'none' }], {
          duration: 200,
          easing: 'ease-out',
        })
        this.content(g, after)
      } else {
        g.remove()
        this.visible.delete(id)
      }
    }
    this.animate = false
    this.paint()
  }
  destroy() {
    this.closed = true
    this.unlisten.forEach((f) => f())
    this.subscriptions.forEach((f) => f())
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.refresh)
    this.layer.replaceChildren()
    this.handles.replaceChildren()
    this.helper.replaceChildren()
    this.field?.remove()
  }
  room() {
    const look = getComputedStyle(this.host),
      side = (name: string) => parseFloat(look.getPropertyValue(name)) || 0,
      x = side('--w-left')
    return {
      x,
      y: 0,
      w: Math.max(120, this.host.clientWidth - x - side('--w-right')),
      h: this.host.clientHeight - 44,
    }
  }
  local(e: MouseEvent) {
    const b = this.host.getBoundingClientRect()
    return { x: e.clientX - b.left, y: e.clientY - b.top }
  }
  screen(p: Point) {
    return { x: this.pos.x + p.x * this.z, y: this.pos.y + p.y * this.z }
  }
  unscale(p: Point) {
    return { x: (p.x - this.pos.x) / this.z, y: (p.y - this.pos.y) / this.z }
  }
  point(e: MouseEvent) {
    return this.unscale(this.local(e))
  }
  middle() {
    return this.unscale(center(this.room()))
  }
  fit(selected = false, opening = false) {
    const room = this.room(),
      b = selected ? bounds(this.selection.map((id) => this.s.entries.get(id)?.box).filter((v) => !!v)) : this.s.box
    if (selected && !b.w) return
    const z = b.w ? Math.max(0.008, Math.min(1.25, (room.w - 72) / b.w, (room.h - 100) / b.h)) : 1
    const large = opening && this.s.entries.size > 800
    this.z = large ? 1 : opening ? Math.min(1, z) : z
    this.pos = large ? { x: room.x + 32 - b.x, y: 44 - b.y } : minus(center(room), { x: center(b).x * this.z, y: center(b).y * this.z })
    this.camera(true)
  }
  // The middle of what is shown, which stays right in a window of another size.
  get view() {
    return { ...this.middle(), z: this.z }
  }
  look({ x, y, z }: Partial<{ x: number; y: number; z: number }>) {
    if (![x, y, z].every(Number.isFinite)) return
    this.z = Math.min(6, Math.max(0.008, z!))
    this.pos = minus(center(this.room()), { x: x! * this.z, y: y! * this.z })
    this.camera(true)
  }
  zoom(z: number, p = center(this.room())) {
    const anchor = this.unscale(p)
    this.z = Math.min(6, Math.max(0.008, z))
    this.pos = minus(p, { x: anchor.x * this.z, y: anchor.y * this.z })
    this.camera()
  }
  camera(now = false) {
    this.world.style.transform = `translate3d(${this.pos.x}px,${this.pos.y}px,0) scale(${this.z})`
    this.actions.zoom(Math.round(this.z * 100))
    if (this.field) this.field.blur()
    if (now) this.paint()
    else if (!this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0
        this.paint(true)
      })
  }
  content(g: SVGGElement, e: Entry) {
    const n = e.item
    const hit = e.points
      ? `<path d="${path(e.points)}" fill="none" stroke="transparent" stroke-width="14" vector-effect="non-scaling-stroke" pointer-events="stroke"/>`
      : n.type !== 'link'
        ? `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" fill="transparent" transform="rotate(${n.rotation ?? 0} ${center(n).x} ${center(n).y})"/>`
        : ''
    g.innerHTML = hit + render(e, this.s.page, this.tools, undefined, this.paper)
    g.setAttribute('aria-label', words(n) || n.type)
  }
  lastWindow?: Box
  lastZoom = 0
  paint(cameraOnly = false) {
    const corner = this.unscale(origin),
      last = this.lastWindow
    if (
      cameraOnly &&
      last &&
      corner.x >= last.x &&
      corner.y >= last.y &&
      corner.x + this.host.clientWidth / this.z <= last.x + last.w &&
      corner.y + this.host.clientHeight / this.z <= last.y + last.h
    ) {
      if (this.lastZoom !== this.z && this.selection.length) this.overlay()
      this.lastZoom = this.z
      return
    }
    const area = { ...this.unscale({ x: -96, y: -96 }), w: (this.host.clientWidth + 192) / this.z, h: (this.host.clientHeight + 192) / this.z }
    this.lastWindow = area
    this.lastZoom = this.z
    const list = [...this.s.index.near(area)].filter((e) => !e.item.hidden && !(e.item.type === 'group' && e.item.kind === 'layer') && overlaps(area, e.box)).sort((a, b) => a.index - b.index)
    const ids = new Set(list.map((e) => e.item.id))
    for (const [id, g] of this.visible)
      if (!ids.has(id)) {
        g.remove()
        this.visible.delete(id)
      }
    let before: SVGGElement | null = null
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i],
        id = e.item.id
      let g = this.visible.get(id)
      if (!g) {
        g = document.createElementNS(ns, 'g')
        g.dataset.id = id
        g.setAttribute('role', 'img')
        this.content(g, e)
        this.visible.set(id, g)
      }
      if (g.parentNode !== this.layer || g.nextSibling !== before) this.layer.insertBefore(g, before)
      before = g
    }
    this.overlay()
  }
  select(ids: string[]) {
    this.selection = ids
    if (ids[0] !== this.fresh) this.fresh = ''
    this.actions.select(ids)
    this.overlay()
  }
  pick(tool: string, wire: Record<string, unknown> = tool === 'line' ? { line: 'straight', end: 'none' } : {}) {
    this.tool = tool
    this.wire = wire
    this.actions.pick(tool)
    this.cursor()
  }
  cursor() {
    this.host.style.cursor = this.space || this.tool === 'hand' || this.file.readOnly ? 'grab' : this.tool === 'move' ? 'default' : this.tool === 'text' ? 'text' : 'crosshair'
  }
  overlay(delta = origin) {
    if (this.file.readOnly) return
    const size = 5 / this.z,
      one = this.selection.length === 1
    const circle = (p: Point, key: string, id: string, style = '') =>
      `<circle data-handle="${key}" data-owner="${id}" cx="${p.x}" cy="${p.y}" r="${size}" class="${style}"/>`
    const handles: string[] = []
    for (const id of this.selection) {
      const e = this.s.entries.get(id)
      if (!e || !this.visible.has(id)) continue
      const n = e.item
      if (n.type === 'link') {
        const ps = e.points!
        handles.push(`<path d="${path(ps)}" fill="none"/>`)
        if (one && !n.locked) {
          handles.push(circle(ps[0], 'from', id), circle(ps.at(-1)!, 'to', id))
          if (!n.message && n.line !== 'straight')
            for (let i = 1; i < ps.length; i++)
              if (dist(ps[i - 1], ps[i]) * this.z > 24) handles.push(circle(along([ps[i - 1], ps[i]], 0.5), 'via' + i, id, 'diagram-segment'))
        }
      } else {
        const b = { ...n, ...plus(n, delta) },
          c = center(b)
        handles.push(`<g transform="rotate(${n.rotation ?? 0} ${c.x} ${c.y})">`, outline(b))
        if (one && !n.locked) {
          for (const [i, p] of [
            { x: b.x, y: b.y },
            { x: b.x + b.w, y: b.y },
            { x: b.x + b.w, y: b.y + b.h },
            { x: b.x, y: b.y + b.h },
          ].entries())
            handles.push(circle(p, 'size' + i, id))
          if (n.type !== 'group') handles.push(circle({ x: b.x + b.w + 18 / this.z, y: b.y - 18 / this.z }, 'rotate', id))
        }
        handles.push('</g>')
      }
    }
    for (const id of new Set([this.hover, ...(one ? this.selection : [])])) {
      const n = this.s.nodes.get(id)
      if (n && !n.locked && n.type !== 'ink' && !this.gesture && this.tool === 'move' && this.visible.has(id)) {
        // An arrow at every side: a click adds the next step there, a drag connects.
        const turn = { top: 0, right: 90, bottom: 180, left: 270 }
        if (n.w * this.z > 26 && n.h * this.z > 18)
          for (const side of sides) {
            const p = port(n, side)
            handles.push(
              `<g data-handle="${side}" data-owner="${id}" class="diagram-next" transform="translate(${p.x} ${p.y}) rotate(${turn[side] + (n.rotation ?? 0)}) scale(${1 / this.z})"><rect x="-15" y="-36" width="30" height="35"/><path d="M0 -32L10 -20H4V-11H-4V-20H-10Z"/></g>`,
            )
          }
        if (n.type === 'table')
          n.rows.forEach((_, row) => {
            for (const side of ['left', 'right'] as const) handles.push(circle(port(n, side, row), side + '-' + row, id, 'diagram-port'))
          })
      }
    }
    this.handles.setAttribute('stroke-width', String(1.5 / this.z))
    this.helper.setAttribute('stroke-width', String(1.5 / this.z))
    this.handles.innerHTML = handles.join('')
  }
  // The outermost group around it, which is what a click takes.
  outer(id: string) {
    let parent = this.s.nodes.get(this.file.get(id)?.in ?? '')
    while (parent && parent.type === 'group' && (!parent.kind || parent.kind === 'group')) {
      id = parent.id
      parent = this.s.nodes.get(parent.in!)
    }
    return id
  }
  // From the shelf: where it was let go, or in the middle where nothing is yet.
  place({ tool, data = {} }: Piece, at?: Point) {
    if (tool === 'link' || tool === 'line') {
      if (!at) return this.pick(tool, data)
      const edit = insertion(this.file, this.s.page.id, { type: 'link', ...data, from: { x: at.x - 70, y: at.y }, to: { x: at.x + 70, y: at.y } })
      this.file.edit([edit], 'Added a line')
      this.select([edit.id])
      return this.pick('move')
    }
    let p = at ?? this.middle()
    const b = dimensions({ ...blockData(tool, p, this.s.page), ...data } as Block)
    if (!at)
      for (let i = 0; i < 80; i++) {
        // Round and round, further out each time.
        const ring = Math.ceil((Math.sqrt(i + 1) - 1) / 2),
          turn = i * 2.4,
          q = plus(this.middle(), { x: Math.cos(turn) * ring * (b.w + 24), y: Math.sin(turn) * ring * (b.h + 24) }),
          area = { x: q.x - b.w / 2 - 12, y: q.y - b.h / 2 - 12, w: b.w + 24, h: b.h + 24 }
        if ([...this.s.obstacles.near(area)].some((n) => overlaps(area, n))) continue
        p = q
        break
      }
    const id = this.add(tool, p, undefined, data, at ? this.linkAt(at) : undefined)
    this.reveal(id)
  }
  linkAt(p: Point) {
    const r = 9 / this.z,
      near = { x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r }
    return [...this.s.index.near(near)].find((e) => {
      const l = e.item
      return l.type === 'link' && !l.locked && 'id' in l.from && 'id' in l.to && e.points?.some((q, i, ps) => i > 0 && hits(ps[i - 1], q, near))
    })?.item as Link | undefined
  }
  add(tool: string, p: Point, from?: End, extra: Record<string, unknown> = {}, between?: Link) {
    const parent = [...this.s.obstacles.near({ ...p, w: 1, h: 1 })]
      .reverse()
      .find((n) => n.type === 'group' && n.kind && n.kind !== 'group' && !n.locked && overlaps(n, { ...p, w: 1, h: 1 }))
    const data = { ...blockData(tool, origin, this.s.page), ...extra },
      size = dimensions(data as Block),
      q = minus(p, parent ?? origin)
    const edit = insertion(this.file, parent?.id ?? this.s.page.id, { ...data, x: Math.round(q.x - size.w / 2), y: Math.round(q.y - size.h / 2) })
    const edits = [edit]
    if (from)
      edits.push(
        insertion(this.file, this.s.page.id, {
          type: 'link',
          from,
          to: { id: edit.id },
          at: 'data' in edit ? String(edit.data.at) + 'V' : undefined,
        }),
      )
    // Let go on a line, it goes in between.
    if (between) {
      const { id: _, start, startLabel, ...rest } = between
      edits.push({ id: between.id, set: { to: { id: edit.id }, via: null, end: 'none', label: null, endLabel: null } })
      edits.push(insertion(this.file, between.in!, { ...rest, from: { id: edit.id }, to: between.to, via: undefined, at: 'data' in edit ? String(edit.data.at) + 'V' : undefined }))
    }
    this.file.edit(edits, from ? 'Connected a new shape' : 'Added ' + (tool === 'text' ? 'text' : 'a shape'))
    this.select([edit.id])
    if (tool !== 'picture') this.fresh = edit.id
    this.pick('move')
    if (tool === 'text') requestAnimationFrame(() => this.write(edit.id))
    return edit.id
  }
  write(id: string, typed?: string) {
    const entry = this.s.entries.get(id)
    if (!entry || entry.item.locked || this.file.readOnly || this.closed) return
    const n = entry.item
    if (n.type === 'ink' || (n.type === 'group' && !n.kind)) return
    this.field?.blur()
    this.fresh = ''
    const input = document.createElement('textarea')
    this.field = input
    const b = entry.box,
      c = this.screen(
        n.type === 'link' ? along(entry.points!, 0.5) : n.type === 'table' || n.type === 'group' ? { x: n.x + n.w / 2, y: n.y + 18 } : center(n),
      )
    input.className = 'diagram-write'
    const old = n.type === 'link' ? (n.label ?? '') : (n.text?.map((r) => r.text).join('') ?? '')
    input.value = old
    input.maxLength = n.type === 'link' ? 200 : 100000
    input.setAttribute('aria-label', 'Edit label')
    input.style.cssText = `left:${c.x}px;top:${c.y}px;width:${Math.max(120, Math.min(this.host.clientWidth - 32, n.type === 'link' ? 180 : b.w * this.z))}px;height:${Math.max(40, Math.min(160, n.type === 'shape' ? n.h * this.z : 40))}px;font-size:${Math.max(14, Math.min(80, (n.type === 'link' ? 13 : (n.size ?? 15)) * this.z))}px`
    this.host.appendChild(input)
    input.onkeydown = (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') {
        input.value = old
        input.blur()
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        input.blur()
      }
    }
    input.onblur = () => {
      this.field = undefined
      input.remove()
      if (input.value !== old && this.file.get(id))
        this.file.edit(
          [{ id, set: n.type === 'link' ? { label: input.value } : { text: editLabel(n.text, input.value) } }],
          'Changed a label',
        )
    }
    input.focus({ preventScroll: true })
    input.select()
    if (typed) input.setRangeText(typed, 0, input.value.length, 'end')
  }
  async tidy(mode: Layout, keep = false, compact = false) {
    if (this.s.page.syntax === 'sequenceDiagram') {
      let x = 0
      const edits: Edit[] = []
      for (const n of this.s.nodes.values())
        if (n.type === 'shape' && n.lifeline) {
          if (!keep && !n.pinned && !n.locked) edits.push({ id: n.id, set: { x, y: 0 } })
          x += n.w + (this.s.page.gap ?? 68)
        }
      this.file.edit(edits, 'Aligned lifelines')
      requestAnimationFrame(() => this.fit())
      return
    }
    const dagre = await import('@dagrejs/dagre')
    if (this.closed) return
    if (compact) {
      try {
        const list = compactFlow(this.file.items, this.s.page, mode, dagre.default)
        this.file.edit(list, 'Compacted flowchart')
        requestAnimationFrame(() => this.fit())
      } catch (error) {
        toast.show((error as Error).message)
      }
      return
    }
    const set = this.selection.length ? new Set(this.selection) : undefined
    const edits = arrange(this.file.items, this.s.page, mode, set, keep, dagre.default)
    if (!set) edits.push({ id: this.s.page.id, set: { direction: mode === 'LR' || mode === 'mindmap' ? 'LR' : 'TB' } })
    this.animate = !matchMedia('(prefers-reduced-motion: reduce)').matches
    this.file.edit(edits, 'Tidied diagram')
    requestAnimationFrame(() => this.fit(!!set))
  }
  copyList() {
    const all = connected(this.file, this.s, this.selection)
    return [...all]
      .map((id) => this.file.get(id))
      .filter((i) => !!i)
      .map((i) => {
        const n = this.s.nodes.get(i.id)
        return n && !all.has(i.in!) ? { ...i, x: n.x, y: n.y } : i
      })
  }
  copy = (e: ClipboardEvent) => {
    if (typing(e) || !this.selection.length || !e.clipboardData || document.querySelector('dialog[open]')) return
    const list = this.copyList()
    e.preventDefault()
    e.clipboardData.setData('application/x-hyperflow-diagram', JSON.stringify(list))
    e.clipboardData.setData('text/plain', list.map(words).filter(Boolean).join('\n'))
    if (e.type === 'cut' && !this.file.readOnly) {
      erase(this.file, this.s, this.selection)
      this.select([])
    }
  }
  duplicate(list = this.copyList()) {
    const { selection, edits } = clone(this.file, list, this.s.page.id, { x: 24, y: 24 })
    this.file.edit(edits, 'Copied selection')
    this.select(selection)
  }
  key = (e: KeyboardEvent) => {
    if (typing(e) || e.defaultPrevented || e.altKey || document.querySelector('dialog[open], [role=menu]:popover-open')) return
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey,
      sel = this.selection
    if (sel.length === 1 && sel[0] === this.fresh && !mod && e.key.length === 1 && e.key !== ' ' && this.tool === 'move') this.write(sel[0], e.key)
    else if (k === 'escape') {
      this.cancel()
      this.pick('move')
      this.select([])
      this.actions.offer()
    } else if (k === ' ' && !(e.target instanceof HTMLButtonElement)) {
      this.space = true
      this.cursor()
    } else if (k === '+' || k === '=' || k === '-') this.zoom(this.z * (k === '-' ? 0.8 : 1.25))
    else if (mod && k === '0') this.zoom(1)
    else if (e.shiftKey && ['Digit1', 'Digit2'].includes(e.code)) this.fit(e.code === 'Digit2')
    else if (this.file.readOnly) return
    else if (mod && k === 'a') this.select([...this.s.nodes.values()].filter((n) => n.in === this.s.page.id).map((n) => n.id))
    else if (mod && k === 'd') this.duplicate()
    else if (mod && k === 'g') this.select(group(this.file, this.s, sel))
    else if (mod && e.shiftKey && k === 'k') this.actions.image()
    else if (mod) return
    else if (k === 'delete' || k === 'backspace') {
      erase(this.file, this.s, sel)
      this.select([])
    } else if (k === 'f2' && sel[0]) this.write(sel[0])
    else if (k === 'enter' && !(e.target instanceof HTMLButtonElement) && !['hand', 'move', 'pencil', 'link', 'line', 'eraser', 'picture'].includes(this.tool))
      this.add(this.tool, this.middle())
    else if ((k === '[' || k === ']') && this.s.entries.size) {
      const list = this.s.index.all,
        i = this.s.entries.get(sel[0])?.index ?? (k === '[' ? 0 : -1)
      const id = list[(i + (k === '[' ? -1 : 1) + list.length) % list.length].item.id
      this.select([id])
      this.reveal(id)
    } else if (k === 'l' && sel.length === 2 && sel.every((id) => this.s.nodes.has(id))) {
      const edit = insertion(this.file, this.s.page.id, { type: 'link', from: { id: sel[0] }, to: { id: sel[1] } })
      this.file.edit([edit], 'Connected shapes')
      this.select([edit.id])
    } else if ((k === 'tab' || k === 'enter') && sel.length === 1 && !e.shiftKey && !(e.target instanceof HTMLButtonElement)) {
      const id = nextShape(this.file, this.s, sel[0], k === 'enter')
      if (id) {
        this.select([id])
        requestAnimationFrame(() => {
          this.reveal(id)
          this.write(id)
        })
      }
    } else if (k.startsWith('arrow')) {
      const by = (e.shiftKey ? 10 : 1) * (['arrowleft', 'arrowup'].includes(k) ? -1 : 1)
      const field = ['arrowleft', 'arrowright'].includes(k) ? 'x' : 'y'
      const edits: Edit[] = []
      for (const id of sel) {
        const n = this.file.get(id)
        if (n && n.type !== 'link' && !n.locked) edits.push({ id, set: { [field]: Number(n[field] ?? 0) + by } })
      }
      this.file.edit(edits, 'Nudged selection', 'nudge')
    } else {
      const tool = k.length === 1 ? Object.keys(keys).find((name) => keys[name].includes(k)) : undefined
      if (!tool) return
      if (tool === 'picture') this.actions.image()
      else this.pick(tool)
    }
    e.preventDefault()
  }
  reveal(id: string) {
    const b = this.s.entries.get(id)?.box,
      room = this.room()
    if (!b) return
    const p = this.screen(center(b))
    if (p.x < 90 || p.x > room.w - 90 || p.y < 80 || p.y > room.h - 80) {
      this.pos = plus(this.pos, minus(center(room), p))
      this.camera(true)
    }
  }

  cancel() {
    if (this.gesture) {
      this.gesture = undefined
      this.visible.clear()
      this.layer.replaceChildren()
      this.helper.replaceChildren()
      this.paint()
    }
  }
  move = (e: PointerEvent) => {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, this.local(e))
    if (this.gesture) {
      this.gesture.move(this.point(e), e)
      return
    }
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGElement>('[data-id]')?.dataset.id ?? closest(e, 'owner') ?? ''
    if (this.hover !== id) {
      this.hover = id
      this.overlay()
    }
    const side = (e.target as Element).closest?.<SVGElement>('.diagram-next')?.dataset.handle as Side | undefined
    if ((side ?? '') !== this.ahead) {
      this.ahead = side ?? ''
      this.helper.innerHTML = side ? this.preview(id, side) : ''
    }
  }
  ahead = ''
  // Where a click on this arrow puts the next step.
  preview(id: string, side: Side) {
    const n = this.s.nodes.get(id)
    if (!n || n.type === 'group') return ''
    const d = normals[side],
      gap = this.s.page.gap ?? 96,
      b = { ...n, x: n.x + d.x * (n.w + gap), y: n.y + d.y * (n.h + gap) },
      a = port(n, side)
    return outline(b) + `<path d="${path([a, plus(a, { x: d.x * gap, y: d.y * gap })])}"/>`
  }
  up = (e: PointerEvent) => {
    this.touches.delete(e.pointerId)
    const g = this.gesture
    this.gesture = undefined
    g?.end(this.point(e), e)
    this.helper.replaceChildren()
    this.overlay()
    this.cursor()
  }
  down = (e: PointerEvent) => {
    if (e.button > 1 || typing(e)) return
    e.preventDefault()
    this.field?.blur()
    this.host.focus({ preventScroll: true })
    this.host.setPointerCapture(e.pointerId)
    const start = this.point(e),
      local = this.local(e),
      pos = this.pos
    const handle = closest(e, 'handle'),
      owner = closest(e, 'owner')
    let id = owner ?? closest(e, 'id')
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, local)
      if (this.touches.size === 2) {
        this.cancel()
        const [a, b] = [...this.touches.values()],
          z = this.z,
          anchor = this.unscale(along([a, b], 0.5))
        this.gesture = {
          move: () => {
            const [p, q] = [...this.touches.values()]
            if (!q) return
            this.z = Math.max(0.008, Math.min(6, (z * dist(p, q)) / Math.max(1, dist(a, b))))
            this.pos = minus(along([p, q], 0.5), { x: anchor.x * this.z, y: anchor.y * this.z })
            this.camera()
          },
          end: () => {},
        }
        return
      }
    }
    if (
      this.space ||
      e.button === 1 ||
      this.file.readOnly ||
      this.tool === 'hand' ||
      (e.pointerType === 'touch' && !id && this.tool === 'move')
    ) {
      this.host.style.cursor = 'grabbing'
      this.gesture = {
        move: (_, ev) => {
          this.pos = plus(pos, minus(this.local(ev), local))
          this.camera()
        },
        end: () => {},
      }
      return
    }
    if (owner && handle) {
      const [side, row] = handle.split('-')
      if (sides.includes(side as Side)) {
        this.connect({ id: owner, side: side as Side, ...(row ? { row: +row } : {}) }, undefined, 'to', row ? undefined : local)
        return
      }
      const n = this.s.entries.get(owner)!
      if (n.item.type === 'link') {
        if (handle === 'to' || handle === 'from') this.connect(n.item[handle === 'to' ? 'from' : 'to'], n.item, handle)
        else this.segment(n.item, n.points!, +handle.slice(3))
      } else this.resize(n.item, handle, start)
      return
    }
    if (this.tool === 'link' || this.tool === 'line') {
      this.connect(this.endpoint(start))
      return
    }
    if (this.tool === 'eraser') {
      const gone = new Set<string>()
      const wipe = (ev: PointerEvent) => {
        const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<SVGElement>('[data-id]')?.dataset.id
        const id = hit && this.outer(hit)
        if (!id || this.file.get(id)?.locked) return
        gone.add(id)
        for (const part of withInside(this.file.items.values(), [id])) this.visible.get(part)?.setAttribute('opacity', '.25')
      }
      wipe(e)
      this.gesture = { move: (_, ev) => wipe(ev), end: () => gone.size && erase(this.file, this.s, [...gone]) }
      return
    }
    if (this.tool === 'pencil') {
      const points = [start]
      this.gesture = {
        move: (p) => {
          if (points.length >= 7800 || dist(p, points.at(-1)!) * this.z < 1.5) return
          points.push({ x: +p.x.toFixed(2), y: +p.y.toFixed(2) })
          this.helper.innerHTML = `<path d="${path(points)}" stroke="#38455e"/>`
        },
        end: () => {
          if (points.length < 2) return
          const box = pointsBox(points, 1),
            edit = insertion(this.file, this.s.page.id, { type: 'ink', ...box, points: points.map((p) => minus(p, box)) })
          this.file.edit([edit], 'Drew a stroke')
          this.select([edit.id])
        },
      }
      return
    }
    if (this.tool !== 'move') {
      const tool = this.tool
      this.gesture = {
        move: (p) => {
          this.helper.innerHTML = outline(pointsBox([start, p]))
        },
        end: (p) => {
          const b = pointsBox([p, start])
          if (b.w * this.z > 10 && b.h * this.z > 10) this.add(tool, center(b), undefined, { w: b.w, h: b.h })
          else this.add(tool, p, undefined, {}, this.linkAt(p))
        },
      }
      return
    }
    if (id && !e.altKey) id = this.outer(id)
    if (!id) {
      const prior = e.shiftKey ? this.selection : []
      this.select(prior)
      this.gesture = {
        move: (p) => {
          this.helper.innerHTML = outline(pointsBox([p, start]))
        },
        end: (p) => {
          const b = pointsBox([p, start])
          if (b.w * this.z < 3 && b.h * this.z < 3) return
          this.select([
            ...new Set([
              ...prior,
              ...[...this.s.index.near(b)]
                .filter((v) => v.item.in === this.s.page.id && v.item.type !== 'link' && overlaps(v.box, b))
                .map((v) => v.item.id),
            ]),
          ])
        },
      }
      return
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      this.select(this.selection.includes(id) ? this.selection.filter((v) => v !== id) : [...this.selection, id])
      return
    }
    if (!this.selection.includes(id)) this.select([id])
    const node = this.s.nodes.get(id)
    if (!node || node.locked) return
    this.drag(start, node)
  }
  endpoint(p: Point): End {
    const r = 12 / this.z,
      b = { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 }
    for (const n of [...this.s.obstacles.near(b)].reverse()) {
      if (n.locked || n.type === 'ink' || !overlaps(n, b)) continue
      const side = nearest(n, rotate(p, n, -(n.rotation ?? 0)))
      if (n.type === 'table' && p.y > n.y + 36 && n.rows.length)
        return {
          id: n.id,
          side: p.x < center(n).x ? 'left' : 'right',
          row: Math.max(0, Math.min(n.rows.length - 1, Math.floor(((p.y - n.y - 36) * n.rows.length) / (n.h - 36)))),
        }
      return { id: n.id, side }
    }
    return p
  }
  connect(from: End, link?: Link, key: 'from' | 'to' = 'to', click?: Point) {
    const id = link?.id ?? newId(),
      fixed = key === 'to' ? 'from' : 'to',
      look = this.wire
    this.gesture = {
      move: (p) => {
        const to = this.endpoint(p)
        const l: Link = { id, type: 'link', at: 'a0', from, to, ...look, ...link, [fixed]: from, [key]: to }
        const target = 'id' in to ? this.s.nodes.get(to.id) : undefined
        this.helper.innerHTML = wire(l, route(l, this.s.nodes, this.s.obstacles), this.s.page, this.tools) + (target ? outline(target) : '')
      },
      end: (p, e) => {
        const to = this.endpoint(p)
        if (click && 'id' in from && from.side && dist(this.local(e), click) < 4) {
          const next = nextShape(this.file, this.s, from.id, false, from.side)
          if (next) {
            this.select([next])
            this.fresh = next
            requestAnimationFrame(() => this.reveal(next))
          }
        } else if (link) {
          const adjusted = 'id' in to ? to : minus(to, this.s.nodes.get(link.in!) ?? origin)
          this.file.edit([{ id, set: { [key]: adjusted } }], 'Reconnected a link')
        } else if ('id' in to || !('id' in from)) {
          if ('id' in to && 'id' in from && to.id === from.id && to.side === from.side) return
          this.file.edit([insertion(this.file, this.s.page.id, { type: 'link', from, to, ...look }, id)], 'Connected shapes')
          this.select([id])
        } else this.actions.offer({ from, p, x: e.clientX, y: e.clientY })
        this.pick('move')
      },
    }
  }
  segment(link: Link, ps: Point[], i: number) {
    const a = ps[i - 1],
      b = ps[i],
      k = a.x === b.x ? 'x' : 'y'
    let via: Point[] | undefined
    this.gesture = {
      move: (p) => {
        const next = ps.map((v) => ({ ...v }))
        next[i - 1][k] = p[k]
        next[i][k] = p[k]
        if (i === 1) next.unshift(a)
        if (i === ps.length - 1) next.push(b)
        via = next.slice(1, -1).map((v) => minus(v, this.s.nodes.get(link.in!) ?? origin))
        this.helper.innerHTML = `<path d="${path(next)}"/>`
      },
      end: () => {
        if (via) this.file.edit([{ id: link.id, set: { via } }], 'Moved a connector segment')
      },
    }
  }
  resize(n: Placed, handle: string, start: Point) {
    const c = center(n),
      old = dimensions(this.file.get(n.id) as Block),
      angle = (p: Point) => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI
    let set: Record<string, unknown> | undefined
    this.gesture = {
      move: (p, e) => {
        if (handle === 'rotate') {
          const step = e.shiftKey ? 15 : 1
          set = { rotation: Math.round(((n.rotation ?? 0) + angle(p) - angle(start)) / step) * step }
        } else {
          const corner = +handle.at(-1)!,
            left = corner === 0 || corner === 3,
            top = corner < 2
          const q = rotate(p, n, -(n.rotation ?? 0)),
            fixed = { x: n.x + (left ? n.w : 0), y: n.y + (top ? n.h : 0) }
          const b = pointsBox([q, fixed]),
            mid = rotate(center(b), n, n.rotation)
          set = {
            x: old.x + mid.x - n.x - b.w / 2,
            y: old.y + mid.y - n.y - b.h / 2,
            w: Math.max(12, b.w),
            h: Math.max(n.type === 'table' ? 36 + n.rows.length * 20 : 12, b.h),
          }
          if (n.type === 'ink') set.points = n.points.map((pt) => ({ x: (pt.x * b.w) / n.w, y: (pt.y * b.h) / n.h }))
        }
        const entry = this.s.entries.get(n.id)!
        const item = { ...n, ...set, x: n.x + Number(set.x ?? old.x) - old.x, y: n.y + Number(set.y ?? old.y) - old.y }
        this.helper.innerHTML = render({ ...entry, item }, this.s.page, this.tools, undefined, this.paper)
      },
      end: () => {
        if (set) this.file.edit([{ id: n.id, set }], handle === 'rotate' ? 'Rotated shape' : 'Resized shape')
      },
    }
  }
  drag(start: Point, node: Placed) {
    const ids = this.selection.filter((id) => this.s.nodes.has(id) && !this.file.get(id)?.locked)
    const moved = new Set(ids)
    if (ids.some((id) => this.file.get(id)?.type === 'group')) for (const id of withInside(this.file.items.values(), ids)) moved.add(id)
    const links = new Set<Link>()
    for (const id of moved) for (const l of this.s.attached.get(id) ?? []) links.add(l)
    const grid = this.s.obstacles
    let d = origin
    this.gesture = {
      move: (p, e) => {
        if (d === origin && dist(p, start) * this.z < 2) return
        d = minus(p, start)
        const guides: string[] = [],
          r = 5 / this.z,
          area = { x: node.x + d.x - 420, y: node.y + d.y - 320, w: node.w + 840, h: node.h + 640 }
        const nearby = [...grid.near(area)].filter((n) => !moved.has(n.id) && n.in === node.in && overlaps(area, n))
        if (!e.altKey)
          for (const k of ['x', 'y'] as const) {
            const size = k === 'x' ? 'w' : 'h',
              other = k === 'x' ? 'y' : 'x',
              height = k === 'x' ? 'h' : 'w'
            let best = r,
              adjust = 0,
              guide = ''
            const pos = node[k] + d[k]
            let before: Placed | undefined, after: Placed | undefined
            for (const n of nearby) {
              for (const f of [0, 0.5, 1]) {
                const line = n[k] + n[size] * f,
                  diff = line - (pos + node[size] * f)
                if (Math.abs(diff) < best) {
                  best = Math.abs(diff)
                  adjust = diff
                  const lo = Math.min(n[other], node[other] + d[other]) - 16,
                    hi = Math.max(n[other] + n[height], node[other] + d[other] + node[height]) + 16
                  guide = k === 'x' ? `M${line} ${lo}V${hi}` : `M${lo} ${line}H${hi}`
                }
              }
              if (Math.abs(n[other] - node[other] - d[other]) < node[height]) {
                if (n[k] + n[size] <= pos && (!before || n[k] + n[size] > before[k] + before[size])) before = n
                if (n[k] >= pos + node[size] && (!after || n[k] < after[k])) after = n
              }
            }
            if (before && after) {
              const lo = before[k] + before[size],
                hi = after[k],
                gap = (hi - lo - node[size]) / 2,
                diff = lo + gap - pos,
                c = node[other] + d[other] + node[height] / 2
              if (Math.abs(diff) < r) {
                adjust = diff
                guide = k === 'x' ? `M${lo} ${c}h${gap}M${hi} ${c}h${-gap}` : `M${c} ${lo}v${gap}M${c} ${hi}v${-gap}`
              }
            }
            d[k] += adjust
            if (guide) guides.push(guide)
          }
        this.helper.innerHTML = guides.length ? `<path d="${guides.join('')}"/>` : ''
        const old: Placed[] = []
        for (const id of moved) {
          const n = this.s.nodes.get(id)
          if (n) {
            old.push(n)
            this.s.nodes.set(id, { ...n, ...plus(n, d) })
          }
          this.visible.get(id)?.setAttribute('transform', `translate(${d.x} ${d.y})`)
        }
        for (const l of links) {
          const g = this.visible.get(l.id)
          if (g) g.innerHTML = wire(l, route(l, this.s.nodes, grid), this.s.page, this.tools)
        }
        for (const n of old) this.s.nodes.set(n.id, n)
        this.overlay(d)
      },
      end: () => {
        if (d === origin) return
        const edits: Edit[] = []
        for (const id of ids) {
          const n = this.file.get(id) as Block
          if (n && !moved.has(n.in!)) edits.push({ id, set: plus(dimensions(n), d) })
        }
        for (const l of links) {
          const g = this.visible.get(l.id)
          if (g) this.content(g, this.s.entries.get(l.id)!)
        }
        for (const id of moved) this.visible.get(id)?.removeAttribute('transform')
        this.file.edit(edits, 'Moved selection')
      },
    }
  }
}
