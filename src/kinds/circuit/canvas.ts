import type { WorkFile } from '../../work/file'
import { newId, type Edit, type Item, type Items, type Problem } from '../../work/model'
import { typing } from '../../work/parts'
import { pinName } from './check'
import { addPart, beside, copies, flipped, jointOn, last, seatOf, turned } from './edits'
import { bench, isBoard, isJoint, split, type Bench, type Placed, type XY } from './net'
import { artFor, body, cable, colors, defsFor, dragWires, labels, lay, line, netOf, order, type Laid } from './render'
import type { Box } from './route'
import { Life } from './live'
import type { Play } from './play'
import type { Note } from './schema'
import { zoomBy } from '../../work/pinch'

const ns = 'http://www.w3.org/2000/svg'
// A place on a cable where another one starts or ends.
type Tap = { wire: string; at: XY }
type Gesture = { move(p: XY, e: PointerEvent): void; end(p: XY, e: PointerEvent): void }
type Actions = {
  select(ids: string[]): void
  pick(tool: string): void
  menu(at: { x: number; y: number }): void
  zoom(percent: number): void
  // The view stands still again.
  rest(): void
  // What the pointer is on, in words.
  tell(pin?: { x: number; y: number; name: string; does: string; net: string; ink?: string }): void
}
// One unit is a tenth of a millimeter. Shown at 100 percent it takes this many pixels.
export const natural = 0.36
const grid = 12.7
const snap = (n: number) => Math.round(n / grid) * grid
// The nearest place to p on the line from a to b.
const onto = (a: XY, b: XY, p: XY): XY => {
  const [w, h] = [b[0] - a[0], b[1] - a[1]],
    k = Math.max(0, Math.min(1, ((p[0] - a[0]) * w + (p[1] - a[1]) * h) / (w * w + h * h || 1)))
  return [a[0] + w * k, a[1] + h * k]
}
// The same value again would still be drawn again.
const change = (el: Element, name: string, value: string) => el.getAttribute(name) !== value && el.setAttribute(name, value)
const near = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

export class Canvas {
  host: HTMLElement
  world: HTMLElement
  // Lies over the drawing and has the shape of the pointer.
  hand: HTMLElement
  file: WorkFile
  actions: Actions
  b!: Bench
  laid!: Laid
  // What is on the page, by id.
  shown = new Map<string, { g: SVGGElement; key: string }>()
  layers: Record<'defs' | 'boards' | 'parts' | 'words' | 'wires' | 'ink' | 'helper', SVGElement>
  // What moves while the circuit runs.
  life: Life
  play?: Play
  get locked() {
    return this.file.readOnly || this.play?.busy || this.play?.on
  }
  selection: string[] = []
  tool = 'move'
  z = natural
  pos: XY = [0, 0]
  space = false
  gesture?: Gesture
  private late?: Parameters<Gesture['move']>
  private moving = 0
  // A wire that hangs on the pointer after a click on its first pin.
  open?: { from: string; wire?: string; key: 'a' | 'b'; tap?: Tap }
  pin?: string
  // What a press would take.
  over = ''
  trouble = new Map<string, string>()
  touches = new Map<number, XY>()
  closed = false
  // Seen from above.
  above = false
  frame = 0
  gliding = 0
  resting = 0
  field?: HTMLTextAreaElement
  stop: (() => void)[] = []
  constructor(host: HTMLElement, file: WorkFile, actions: Actions) {
    this.host = host
    this.file = file
    this.actions = actions
    this.world = host.querySelector('.circuit-world')!
    this.hand = host.querySelector('.circuit-hand')!
    this.layers = Object.fromEntries([...this.world.querySelectorAll('svg > *')].map((g) => [(g as SVGElement).dataset.layer, g])) as never
    this.life = new Life((id) => this.shown.get(id)?.g, this.layers.ink as SVGGElement)
    const abort = new AbortController(),
      { signal } = abort,
      on = (name: string, f: (e: never) => void, target: EventTarget = host, more = {}) => target.addEventListener(name, f as EventListener, { signal, ...more })
    this.stop.push(
      () => abort.abort(),
      file.on('*', () => this.later()),
    )
    on('wheel', this.wheel, host, { passive: false })
    on('pointerdown', this.down)
    on('pointermove', this.move)
    on('pointerup', this.up)
    on('pointercancel', (e: PointerEvent) => (this.touches.delete(e.pointerId), this.cancel()))
    on('pointerleave', () => !this.gesture && !this.open && this.point_at())
    on('dblclick', (e: MouseEvent) => {
      if (this.locked || typing(e)) return
      const id = this.idAt(e)
      if (id && file.get(id)?.type === 'note') this.write(id)
      else if (id && file.get(id)?.via) file.edit([{ id, set: { via: null } }], 'Let a wire find its way')
    })
    on('contextmenu', (e: MouseEvent) => {
      if (typing(e)) return
      e.preventDefault()
      if (this.locked) return
      const id = this.idAt(e)
      if (!id) this.select([])
      else if (!this.selection.includes(id)) this.select([id])
      actions.menu({ x: e.clientX, y: e.clientY })
    })
    on('keydown', this.key, window)
    on('keyup', (e: KeyboardEvent) => e.code === 'Space' && ((this.space = false), this.cursor()), window)
    on('blur', () => ((this.space = false), this.cursor()), window)
    this.build()
    this.fit(false, true)
    // Pictures of parts come one by one, the first time.
    void artFor([...this.b.parts.values()].map((p) => p.item.part))?.then(() => !this.closed && this.build(true))
  }
  destroy() {
    this.closed = true
    this.stop.forEach((f) => f())
    this.shape('')
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.moving)
    cancelAnimationFrame(this.gliding)
    clearTimeout(this.resting)
    this.life.destroy()
    this.field?.remove()
    for (const l of Object.values(this.layers)) l.replaceChildren()
  }
  later() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      if (this.closed) return
      this.build()
      void artFor([...this.b.parts.values()].map((p) => p.item.part))?.then(() => !this.closed && this.build(true))
    })
  }
  // Everything that is on the page. `items` is what it would be after the drag that is going on.
  build(force = false, items: Items = this.file.items, light: boolean | Laid = false) {
    this.b = bench(items, this.above)
    // The cables lie in the same places from both sides.
    const flat = this.above ? bench(items) : this.b
    this.laid = typeof light === 'object' ? dragWires(flat, light) : lay(flat, light ? this.laid : undefined)
    const paint = colors(this.b),
      seen = new Set<string>()
    if (force) this.shown.forEach(({ g }) => g.remove()), this.shown.clear()
    const next = Object.fromEntries(['boards', 'parts', 'words', 'wires'].map((l) => [l, this.layers[l as 'boards'].firstChild]))
    const put = (id: string, layer: 'boards' | 'parts' | 'words' | 'wires', key: string, html: () => string, before?: (g: SVGGElement) => void) => {
      seen.add(id)
      let v = this.shown.get(id)
      if (!v || v.g.parentNode !== this.layers[layer]) {
        v?.g.remove()
        const g = document.createElementNS(ns, 'g')
        g.dataset.id = id.replace(/^~/, '')
        this.shown.set(id, (v = { g, key: '' }))
      }
      if (v.key !== key) ((v.g.innerHTML = html()), (v.key = key))
      before?.(v.g)
      // The order on the page is the order of the list. What is at its place already is not touched.
      if (next[layer] === v.g) next[layer] = v.g.nextSibling
      else this.layers[layer].insertBefore(v.g, next[layer])
      if (layer === 'parts' && this.play?.on) this.life.redraw(id)
    }
    const kinds = [...new Set([...this.b.parts.values()].map((p) => p.item.part))].sort().join(' ')
    if (force || this.layers.defs.dataset.for !== kinds) ((this.layers.defs.innerHTML = defsFor(kinds.split(' '))), (this.layers.defs.dataset.for = kinds))
    for (const p of [...this.b.parts.values()].sort(order))
      put(
        p.id,
        isBoard(p.part) ? 'boards' : 'parts',
        p.item.part + p.turn + (p.item.flip ? '|' : '') + (p.top ? '^' : '') + JSON.stringify(p.item.set ?? 0),
        () => `<rect width="${p.w}" height="${p.h}" fill="transparent"/>` + body(p),
        (g) => {
          change(g, 'transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`)
          change(g, 'aria-label', String(p.item.name ?? p.part.name))
        },
      )
    for (const l of labels(this.b))
      put('~' + l.id, 'words', l.text, () => `<text class="circuit-name" font-size="24"></text>`, (g) => {
        const t = g.firstElementChild!
        if (t.textContent !== l.text) t.textContent = l.text
        change(t, 'x', l.x.toFixed(1))
        change(t, 'y', l.y.toFixed(1))
      })
    for (const i of items.values())
      if (i.type === 'note') {
        const n = i as Note,
          lines = n.text.split('\n')
        put(n.id, 'words', '', () => '', (g) => {
          change(g, 'transform', `translate(${n.x} ${n.y})`)
          if (g.dataset.text === n.text) return
          g.dataset.text = n.text
          g.innerHTML = `<rect x="-8" y="-30" width="${Math.max(...lines.map((s) => s.length), 3) * 15 + 16}" height="${lines.length * 34 + 12}" fill="transparent"/>`
          lines.forEach((s, k) => {
            const t = document.createElementNS(ns, 'text')
            t.textContent = s
            t.setAttribute('font-size', '26')
            t.setAttribute('y', String(k * 34))
            g.append(t)
          })
        })
      }
    for (const w of this.b.wires) {
      const way = this.laid.ways.get(w.id)
      if (!way) continue
      const net = netOf(this.b, w),
        color = w.color ?? paint.get(net?.id ?? '') ?? '#2f9e6b'
      put(
        w.id,
        'wires',
        color + line(way.points),
        () => cable(way, color) + `<path d="${line(way.points)}" fill="none" stroke="transparent" stroke-width="20"/>`,
        (g) => {
          change(g, 'data-net', net?.id ?? '')
          if (g.dataset.color !== color) g.style.color = g.dataset.color = color
        },
      )
    }
    for (const [id, { g }] of this.shown) if (!seen.has(id)) (g.remove(), this.shown.delete(id))
    this.marks()
  }
  // Parts with something wrong carry a small sign.
  warn(list: Problem[]) {
    this.trouble = new Map(list.flatMap((p) => (p.id ? [[p.id, p.level]] : [])).reverse() as [string, string][])
    this.marks()
  }
  // The net of a pin that the program names.
  shine(end?: string) {
    this.marks(end && this.b.netOf.get(end)?.id)
  }
  // Frames around what is chosen, and the net under the pointer.
  marks(over?: string) {
    const net = over ?? (this.selection.length === 1 && this.file.get(this.selection[0])?.type === 'wire' ? this.shown.get(this.selection[0])?.g.dataset.net : undefined)
    let html = ''
    for (const [id, { g }] of this.shown) {
      g.toggleAttribute('data-on', this.selection.includes(id))
      if (g.dataset.net !== undefined) g.toggleAttribute('data-lit', !!net && g.dataset.net === net)
    }
    if (!this.locked)
      for (const id of this.selection) {
        const v = this.box(id)
        if (!v || this.file.get(id)?.type === 'wire') continue
        const r = 5 / this.z
        html += `<rect class="circuit-frame" x="${v[0] - r}" y="${v[1] - r}" width="${v[2] - v[0] + 2 * r}" height="${v[3] - v[1] + 2 * r}" rx="${r}" stroke-width="${1.6 / this.z}"/>`
      }
    if (!this.locked)
      for (const [id, level] of this.trouble) {
        const p = this.b.parts.get(id)
        if (!p || isBoard(p.part)) continue
        html += `<g class="circuit-warn" data-level="${level}" transform="translate(${p.box[2]} ${p.box[1]}) scale(${1 / this.z})"><circle r="8"/><path d="M0 -3.6V.6M0 3.4V3.5"/></g>`
      }
    const front = this.inFront()
    for (const id of this.b.parts.keys()) this.shown.get(id)?.g.toggleAttribute('data-faint', front.has(id))
    const one = this.selection.length === 1 && this.laid.ways.get(this.selection[0])
    if (one && !this.locked && !this.gesture)
      for (const [key, [x, y]] of [['a', one.points[0]], ['b', one.points.at(-1)!]] as const) html += `<circle data-end="${key}" cx="${x}" cy="${y}" r="${6.5 / this.z}" stroke-width="${2 / this.z}"/>`
    if (net)
      for (const [end, n] of this.b.netOf) {
        if (n.id !== net) continue
        const [id, name] = split(end),
          p = this.b.parts.get(id)
        // Not every hole of a rail, only the legs.
        if (!p || isBoard(p.part)) continue
        const [x, y] = p.pins.get(name)!
        html += `<circle class="circuit-ring" cx="${x}" cy="${y}" r="12" stroke-width="${2.2 / this.z}"/>`
      }
    this.layers.helper.innerHTML = html
  }
  // What lies over the parts that are chosen, or over an end of a chosen wire. It is drawn faintly, and what is under it can be reached.
  inFront() {
    const all = [...this.b.parts.values()].filter((p) => !isBoard(p.part)).sort(order),
      out = new Set<string>()
    all.forEach((p, i) => {
      if (!this.selection.includes(p.id)) return
      for (const q of all.slice(i + 1)) if (!this.selection.includes(q.id) && p.box[0] < q.box[2] && q.box[0] < p.box[2] && p.box[1] < q.box[3] && q.box[1] < p.box[3]) out.add(q.id)
    })
    const ends = this.b.wires.flatMap((w) => (this.selection.includes(w.id) || w.id === '~new' ? [w.a, w.b] : []))
    if (this.open) ends.push(this.open.from)
    for (const e of ends) {
      const [id, pin] = split(e),
        at = this.b.parts.get(id)?.pins.get(pin)
      // A leg is covered by what is drawn after its part, a hole by everything over it.
      if (at) for (const q of all.slice(all.findIndex((p) => p.id === id) + 1)) if (at[0] > q.box[0] && at[0] < q.box[2] && at[1] > q.box[1] && at[1] < q.box[3]) out.add(q.id)
    }
    return out
  }
  box(id: string): Box | undefined {
    const p = this.b.parts.get(id)
    if (p) return p.box
    const way = this.laid.ways.get(id)
    if (way) {
      const xs = way.points.map((v) => v[0]),
        ys = way.points.map((v) => v[1])
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }
    const i = this.file.get(id)
    if (i?.type !== 'note') return
    const n = i as Note,
      lines = n.text.split('\n')
    return [n.x - 8, n.y - 30, n.x + Math.max(...lines.map((s) => s.length), 3) * 15 + 8, n.y + (lines.length - 1) * 34 + 14]
  }
  all(ids?: string[]): Box | undefined {
    const list = (ids ?? [...this.shown.keys()].filter((k) => k[0] !== '~')).map((id) => this.box(id)).filter((v) => !!v)
    return list.length ? [Math.min(...list.map((v) => v[0])), Math.min(...list.map((v) => v[1])), Math.max(...list.map((v) => v[2])), Math.max(...list.map((v) => v[3]))] : undefined
  }
  select(ids: string[]) {
    this.selection = ids
    this.actions.select(ids)
    this.marks()
  }
  pick(tool: string) {
    this.cancel()
    this.marks()
    this.tool = tool
    this.actions.pick(tool)
    this.cursor()
  }
  cursor() {
    this.shape(this.space || this.tool === 'hand' || this.locked ? 'grab' : this.pin || this.open || this.tool === 'wire' ? 'crosshair' : this.tool === 'note' ? 'text' : this.over)
  }
  shape(cursor: string) {
    if (this.hand.style.cursor !== cursor) this.hand.style.cursor = cursor
  }

  lookFrom(above: boolean) {
    if (this.above === above) return
    this.above = above
    this.point_at()
    this.build()
  }
  room() {
    const look = getComputedStyle(this.host),
      side = (name: string) => parseFloat(look.getPropertyValue(name)) || 0,
      code = this.host.parentElement?.querySelector<HTMLElement>('.circuit-program'),
      // Beside the program, unless that takes the whole width.
      x = code && code.offsetWidth < this.host.clientWidth * 0.7 ? code.offsetLeft + code.offsetWidth : side('--w-left')
    return { x, y: 0, w: Math.max(120, this.host.clientWidth - x - side('--w-right')), h: this.host.clientHeight - 44 - (parseFloat(look.getPropertyValue('--circuit-low')) || 0) }
  }
  local(e: MouseEvent): XY {
    const b = this.host.getBoundingClientRect()
    return [e.clientX - b.left, e.clientY - b.top]
  }
  at([x, y]: XY): XY {
    return [(x - this.pos[0]) / this.z, (y - this.pos[1]) / this.z]
  }
  screen([x, y]: XY): XY {
    return [this.pos[0] + x * this.z, this.pos[1] + y * this.z]
  }
  middle(): XY {
    const r = this.room()
    return this.at([r.x + r.w / 2, r.y + r.h / 2])
  }
  fit(chosen = false, opening = false) {
    const r = this.room(),
      v = this.all(chosen ? this.selection : undefined)
    if (!v) {
      if (opening) this.look({ x: 0, y: 0, z: natural })
      return
    }
    const z = Math.min(opening ? natural * 1.15 : natural * 1.6, (r.w - 90) / (v[2] - v[0]), (r.h - 150) / (v[3] - v[1]))
    this.look({ x: (v[0] + v[2]) / 2, y: (v[1] + v[3]) / 2, z })
  }
  // Everything can be seen, with nothing in front of it.
  whole() {
    const v = this.all(),
      r = this.room()
    if (!v) return false
    const [a, b] = this.screen([v[0], v[1]]),
      [c, d] = this.screen([v[2], v[3]])
    return a >= r.x && b >= r.y && c <= r.x + r.w && d <= r.y + r.h + 44
  }
  get view() {
    const [x, y] = this.middle()
    return { x, y, z: this.z }
  }
  look({ x, y, z }: { x: number; y: number; z: number }) {
    if (![x, y, z].every(Number.isFinite)) return
    this.z = Math.min(4, Math.max(0.03, z))
    const r = this.room()
    this.pos = [r.x + r.w / 2 - x * this.z, r.y + r.h / 2 - y * this.z]
    this.camera()
  }
  zoom(z: number) {
    const r = this.room()
    this.zoomAt(z, [r.x + r.w / 2, r.y + r.h / 2])
    this.camera()
  }
  zoomAt(z: number, at: XY) {
    const [x, y] = this.at(at)
    this.z = Math.min(4, Math.max(0.03, z))
    this.pos = [at[0] - x * this.z, at[1] - y * this.z]
  }
  camera() {
    this.field?.blur()
    this.draw()
    this.rest()
  }
  // While a hand moves the view, it is drawn once a frame. What is dear waits until the hand rests.
  glide() {
    if (this.pin) this.point_at()
    this.field?.blur()
    this.gliding ||= requestAnimationFrame(() => this.draw())
    clearTimeout(this.resting)
    this.resting = window.setTimeout(() => this.rest(), 120)
  }
  draw() {
    cancelAnimationFrame(this.gliding)
    this.gliding = 0
    this.world.style.transform = `translate3d(${this.pos[0]}px,${this.pos[1]}px,0) scale(${this.z})`
    this.host.style.backgroundPosition = `${this.pos[0]}px ${this.pos[1]}px`
    this.actions.zoom(Math.round((this.z / natural) * 100))
  }
  rest() {
    clearTimeout(this.resting)
    if (this.selection.length || this.trouble.size) this.marks()
    this.actions.rest()
  }
  reveal(id: string) {
    const v = this.box(id),
      r = this.room()
    if (!v) return
    const c: XY = [(v[0] + v[2]) / 2, (v[1] + v[3]) / 2],
      [x, y] = this.screen(c)
    if (x < r.x + 80 || x > r.x + r.w - 80 || y < 80 || y > r.h - 80) this.look({ x: c[0], y: c[1], z: this.z })
  }
  wheel = (e: WheelEvent) => {
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) return this.zoomAt(this.z * zoomBy(e, 0.005), this.local(e)), this.glide()
    const by = e.deltaMode ? 16 : 1
    this.pos = [this.pos[0] - by * (e.shiftKey ? e.deltaX || e.deltaY : e.deltaX), this.pos[1] - by * (e.shiftKey ? 0 : e.deltaY)]
    this.glide()
  }

  under(e: MouseEvent) {
    return document.elementsFromPoint(e.clientX, e.clientY).find((el) => el !== this.hand)
  }
  idAt(e: MouseEvent) {
    return this.under(e)?.closest<SVGElement>('.circuit-world [data-id]')?.dataset.id
  }
  // The pin or hole under the pointer. A hole that a part lies over cannot be reached, as on the table.
  pinAt(p: XY): string | undefined {
    const reach = Math.min(12.6, 11 / this.z)
    let best: string | undefined,
      far = reach
    const list = [...this.b.parts.values()]
    const front = this.inFront(),
      over = list.some((v) => !isBoard(v.part) && !front.has(v.id) && p[0] > v.box[0] && p[0] < v.box[2] && p[1] > v.box[1] && p[1] < v.box[3])
    for (const v of list) {
      if (isBoard(v.part) && over) continue
      if (p[0] < v.box[0] - reach || p[0] > v.box[2] + reach || p[1] < v.box[1] - reach || p[1] > v.box[3] + reach) continue
      for (const [name, at] of v.pins) {
        // The leg wins over the hole it is in.
        const d = near(at, p) - (isBoard(v.part) ? 0 : 2)
        if (d < far) ((far = d), (best = v.id + '.' + name))
      }
    }
    return best
  }
  // The cable under the pointer, for one that is to meet it. A hole right here is nearer.
  tapAt(p: XY, but?: string): Tap | undefined {
    const pin = this.pinAt(p),
      hole = pin && this.b.parts.get(split(pin)[0])!.pins.get(split(pin)[1])!
    if (hole && near(hole, p) < 7) return
    let best: Tap | undefined,
      far = hole ? 5 : Math.max(10, 8 / this.z)
    for (const [wire, way] of this.laid.ways) {
      if (wire === but || wire === '~new') continue
      way.points.forEach((a, i) => {
        const at = onto(a, way.points[i + 1] ?? a, p),
          d = near(at, p)
        if (d < far) ((far = d), (best = { wire, at }))
      })
    }
    return best
  }
  // While a cable or a part is on its way to a hole, the cables around the pointer are faint, so what is under them can be seen.
  thin(p?: XY, but?: string) {
    for (const [id, way] of this.laid.ways) this.shown.get(id)?.g.toggleAttribute('data-faint', !!p && id !== but && id !== '~new' && way.points.some((a, i) => near(onto(a, way.points[i + 1] ?? a, p), p) < 34))
  }
  // The pin that a press here means. A cable that lies over the holes of a breadboard is in the way, except at its own ends.
  pinFor(e: MouseEvent, p: XY) {
    const pin = this.pinAt(p),
      way = pin && this.tool !== 'wire' && isBoard(this.b.parts.get(split(pin)[0])?.part) && this.laid.ways.get(this.idAt(e) ?? '')
    if (!way || near(way.points[0], p) < 13 || near(way.points.at(-1)!, p) < 13) return pin
    return way.points.some((a, i) => near(onto(a, way.points[i + 1] ?? a, p), p) < 6) ? undefined : pin
  }
  point_at(end?: string) {
    if (end === this.pin) return
    this.pin = end
    this.cursor()
    if (!end) return this.actions.tell(), this.marks()
    const [id, pin] = split(end),
      p = this.b.parts.get(id)!,
      net = this.b.netOf.get(end),
      data = p.part.pins[pin],
      at = this.screen(p.pins.get(pin)!)
    this.marks(net && (net.pins.length > 1 || isBoard(p.part)) ? net.id : undefined)
    const [x, y] = p.pins.get(pin)!
    this.layers.helper.insertAdjacentHTML('beforeend', `<circle class="circuit-pin" cx="${x}" cy="${y}" r="13" stroke-width="${2.4 / this.z}"/>`)
    const words: Record<string, string> = { pwm: 'PWM', adc: 'analog', dac: 'analog out', touch: 'touch', sda: 'SDA', scl: 'SCL', sck: 'SCK', mosi: 'MOSI', miso: 'MISO', cs: 'CS', tx: 'TX', rx: 'RX' }
    const does = isBoard(p.part)
      ? ''
      : data?.ground
        ? 'Ground'
        : data?.gives
          ? 'Gives ' + data.gives + ' V'
          : data?.needs
            ? 'Needs ' + (data.needs[0] === data.needs[1] ? data.needs[0] : data.needs.join(' to ')) + ' V'
            : data?.free
              ? 'Not connected inside'
              : data?.can
                ? (data.can.includes('out') ? '' : 'Input only. ') + data.can.flatMap((c) => words[c] ?? []).join(', ')
                : data?.wants
                  ? 'Goes to ' + ({ in: 'any pin', out: 'an output', pwm: 'a PWM pin', adc: 'an analog pin', sda: 'SDA', scl: 'SCL' }[data.wants as 'in'] ?? data.wants)
                  : ''
    const name = pinName(this.b, end)
    this.actions.tell({ x: at[0], y: at[1] - 13 * this.z, name: isBoard(p.part) ? pin : pin.replace(/\.(\d+|l|r)$/, '') + (name.startsWith('GPIO') ? ' · ' + name : ''), does, net: net && net.pins.length > 1 ? net.name : '', ink: net && net.pins.length > 1 ? colors(this.b).get(net.id) : undefined })
  }

  // A ring where the cable will meet the one under the pointer.
  meet(p: XY, but?: string) {
    const tap = this.tapAt(p, but)
    this.thin(p, tap?.wire)
    this.layers.helper.querySelector('.circuit-meet')?.remove()
    if (tap) this.layers.helper.insertAdjacentHTML('beforeend', `<circle class="circuit-pin circuit-meet" cx="${tap.at[0]}" cy="${tap.at[1]}" r="13" stroke-width="${2.4 / this.z}"/>`)
    return tap
  }
  cancel() {
    this.late = undefined
    const was = this.gesture || this.open
    this.gesture = undefined
    this.open = undefined
    if (was) this.build()
    this.thin()
    this.cursor()
  }
  up = (e: PointerEvent) => {
    this.touches.delete(e.pointerId)
    this.follow()
    const g = this.gesture
    this.gesture = undefined
    g?.end(this.at(this.local(e)), e)
    if (!this.open) this.thin()
    if (!this.open) this.marks()
    this.cursor()
  }
  private follow() {
    cancelAnimationFrame(this.moving)
    const last = this.late
    this.moving = 0
    this.late = undefined
    if (last) this.gesture?.move(...last)
  }
  move = (e: PointerEvent) => {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, this.local(e))
    const p = this.at(this.local(e))
    if (this.gesture) {
      // A mouse can report more often than the screen shows.
      this.late = [p, e]
      this.moving ||= requestAnimationFrame(() => this.follow())
      return
    }
    if (this.open) return this.stretch(p)
    const under = this.under(e),
      broken = under?.closest('.circuit-broken')
    this.over = broken ? 'help' : under?.closest('[data-end]') ? 'move' : under?.closest('.circuit-world [data-id]') ? 'pointer' : ''
    this.hand.title = broken?.querySelector('title')?.textContent ?? ''
    this.cursor()
    if (e.pointerType !== 'touch' && !this.locked) this.point_at(typing(e) || this.tool === 'hand' ? undefined : this.pinFor(e, p))
    if (this.tool === 'wire' && !this.locked) this.meet(p)
  }
  // A button, a switch or a knob of a circuit that runs.
  private handle(e: PointerEvent, start: XY) {
    const { play } = this,
      el = play?.on && this.under(e)?.closest<SVGElement>('[data-live="press"],[data-live="slide"],[data-live="turn"],[data-live="stick"]'),
      id = el && el.closest<SVGElement>('[data-id]')?.dataset.id,
      p = id && this.b.parts.get(id)
    if (!play || !el || !p || e.shiftKey) return false
    const { feels } = p.part,
      how = el.dataset.live!
    // A knob that is only clicked is pushed in.
    let moved = false
    const push = () => {
      if (moved || !p.part.pins.SW) return
      play.press(id, el.dataset.name ?? '0', true)
      setTimeout(() => play.press(id, el.dataset.name ?? '0', false), 150)
    }
    if ((how === 'turn' || how === 'slide') && feels?.turn?.kind === 'number') {
      const { min, max } = feels.turn,
        was = Number(play.feels.get(id + '.turn') ?? feels.turn.start)
      this.select([id])
      this.gesture = {
        move: ([x, y]) => ((moved = true), play.feel(id, 'turn', Math.round(Math.max(min, Math.min(max, was + ((x - start[0] - (y - start[1])) * this.z * (max - min)) / 160))))),
        end: push,
      }
      return true
    }
    if (how === 'stick' && feels?.x) {
      this.select([id])
      const to = (x: number, y: number) => {
        play.feel(id, 'x', Math.round(x))
        play.feel(id, 'y', Math.round(y))
      }
      const go = (d: number) => Math.max(-100, Math.min(100, (d * this.z * 100) / 40))
      this.gesture = { move: ([x, y]) => ((moved = true), to(go(x - start[0]), go(start[1] - y))), end: () => (moved ? to(0, 0) : push()) }
      return true
    }
    if (how === 'turn' && p.part.group !== 'Input') return false
    const all = [...el.closest('[data-id]')!.querySelectorAll(`[data-live="${how}"]`)],
      name = el.dataset.name ?? String(all.indexOf(el))
    play.press(id, name, true)
    const up = () => play.press(id, name, false)
    this.gesture = { move: () => {}, end: up }
    return true
  }
  down = (e: PointerEvent) => {
    if (e.button > 1 || typing(e)) return
    e.preventDefault()
    this.field?.blur()
    this.host.focus({ preventScroll: true })
    this.host.setPointerCapture(e.pointerId)
    const local = this.local(e),
      start = this.at(local),
      pos = this.pos
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, local)
      if (this.touches.size === 2) {
        this.cancel()
        const [a, b] = [...this.touches.values()],
          z = this.z,
          anchor = this.at([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
        this.gesture = {
          move: () => {
            const [p, q] = [...this.touches.values()]
            if (!q) return
            this.z = Math.max(0.03, Math.min(4, (z * near(p, q)) / Math.max(1, near(a, b))))
            this.pos = [(p[0] + q[0]) / 2 - anchor[0] * this.z, (p[1] + q[1]) / 2 - anchor[1] * this.z]
            this.glide()
          },
          end: () => {},
        }
        return
      }
    }
    if (this.tool === 'move' && !this.space && e.button === 0 && this.handle(e, start)) return
    if (this.locked && !this.file.readOnly && !this.space && e.button === 0) {
      const id = this.idAt(e)
      if (id && this.b.parts.has(id)) {
        this.select([id])
        return
      }
    }
    const over = this.locked ? undefined : this.pinFor(e, start),
      // A joint is moved by hand. With the wire tool a cable starts at it, as at any pin.
      joint = over && !this.open && this.tool === 'move' && isJoint(this.b.parts.get(split(over)[0])?.part),
      id = joint ? split(over)[0] : this.idAt(e),
      pin = joint ? undefined : over
    if (this.open) return this.finish(start)
    const pan = this.space || e.button === 1 || this.locked || this.tool === 'hand' || (e.pointerType === 'touch' && !id && !pin && this.tool === 'move')
    if (pan) {
      this.shape('grabbing')
      this.gesture = {
        move: (_, ev) => {
          const now = this.local(ev)
          this.pos = [pos[0] + now[0] - local[0], pos[1] + now[1] - local[1]]
          this.glide()
        },
        end: (_, ev) => near(this.local(ev), local) < 3 && !this.space && this.select([]),
      }
      return
    }
    if (this.tool === 'note') {
      const note = newId()
      this.file.edit([{ id: note, data: { type: 'note', x: Math.round(start[0]), y: Math.round(start[1]), text: 'Note', at: last(this.file.items) } }], 'Added a note')
      this.pick('move')
      this.select([note])
      requestAnimationFrame(() => this.write(note))
      return
    }
    const end = this.under(e)?.closest<SVGElement>('[data-end]')?.dataset.end as 'a' | 'b' | undefined,
      wire = end && this.file.get(this.selection[0])
    // Pulling an end of a chosen wire to another pin, or a new wire out of a pin or out of another wire.
    const tap = this.tool === 'wire' && !wire ? this.tapAt(start) : undefined
    if (wire || tap || (pin && !e.shiftKey)) {
      this.open = wire ? { from: String(wire[end === 'a' ? 'b' : 'a']), wire: wire.id, key: end! } : tap ? { from: '', key: 'b', tap } : { from: pin!, key: 'b' }
      if (!wire) this.select([])
      this.actions.tell()
      this.gesture = {
        move: (p) => this.stretch(p),
        end: (p, ev) => {
          // A click leaves the wire on the pointer, a drag ends it here.
          if (near(this.local(ev), local) > 5) this.finish(p)
          else if (!wire) this.stretch(p)
          else this.cancel()
        },
      }
      return
    }
    if (!id || (this.tool === 'wire' && !pin)) {
      const before = e.shiftKey ? this.selection : []
      this.select(before)
      this.gesture = {
        move: (p) => {
          const [x, y, x2, y2] = [Math.min(p[0], start[0]), Math.min(p[1], start[1]), Math.max(p[0], start[0]), Math.max(p[1], start[1])]
          const inside = [...this.shown.keys()].filter((k) => {
            const v = k[0] !== '~' && this.file.get(k)?.type !== 'wire' && this.box(k)
            return v && v[0] < x2 && v[2] > x && v[1] < y2 && v[3] > y
          })
          // A breadboard is only meant when all of it is.
          this.selection = [...new Set([...before, ...inside.filter((k) => !isBoard(this.b.parts.get(k)?.part) || (this.box(k)![0] >= x && this.box(k)![2] <= x2))])]
          this.marks()
          this.layers.helper.insertAdjacentHTML('beforeend', `<rect class="circuit-lasso" x="${x}" y="${y}" width="${x2 - x}" height="${y2 - y}" stroke-width="${1 / this.z}"/>`)
        },
        end: () => this.select(this.selection),
      }
      return
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey) return this.select(this.selection.includes(id) ? this.selection.filter((v) => v !== id) : [...this.selection, id])
    if (!this.selection.includes(id)) this.select([id])
    const item = this.file.get(id)
    if (!item || item.locked) return
    if (item.type === 'wire') this.bend(id, start)
    else this.drag(start, e.altKey)
  }
  // Everything that is chosen moves, and what stands in a breadboard goes with it.
  drag(start: XY, copy: boolean) {
    const chosen = this.selection.map((id) => this.file.get(id)).filter((i): i is Item => !!i && !i.locked && (i.type === 'part' || i.type === 'note')),
      own = new Set(chosen.map((i) => i.id)),
      flat = bench(this.file.items),
      list = chosen.filter((i) => !i.on || !own.has(String(i.on))),
      from = new Map(list.map((i) => [i.id, flat.parts.get(i.id) ?? { x: Number(i.x), y: Number(i.y) }])),
      routes = this.laid,
      alone = list.length === 1
    let edits: Edit[] = [],
      far = false
    this.gesture = {
      move: (p) => {
        const dx = p[0] - start[0],
          dy = p[1] - start[1]
        if (!far && Math.hypot(dx, dy) * this.z < 4) return
        far = true
        this.shape('grabbing')
        const items = new Map(this.file.items)
        for (const i of list) {
          const { on, hole, ...rest } = i,
            at = from.get(i.id)!
          items.set(i.id, { ...rest, x: at.x + dx, y: at.y + dy } as Item)
        }
        let holes: XY[] = []
        const trial = bench(items)
        edits = list.map((i): Edit => {
          const q = trial.parts.get(i.id),
            seat = q && seatOf(trial, q)
          if (seat) {
            holes = [...holes, ...seat.holes.map((h) => trial.parts.get(seat.on)!.pins.get(h)!)]
            items.set(i.id, { ...items.get(i.id)!, on: seat.on, hole: seat.hole })
            return { id: i.id, set: { on: seat.on, hole: seat.hole, x: null, y: null } }
          }
          const at = from.get(i.id)!,
            x = alone ? Math.round(snap(at.x + dx)) : Math.round(at.x + snap(dx)),
            y = alone ? Math.round(snap(at.y + dy)) : Math.round(at.y + snap(dy))
          items.set(i.id, { ...items.get(i.id)!, x, y })
          return { id: i.id, set: { x, y, ...(i.on ? { on: null, hole: null } : {}) } }
        })
        this.build(false, items, routes)
        this.thin(p)
        this.layers.helper.insertAdjacentHTML('beforeend', holes.map(([x, y]) => `<circle class="circuit-ring" cx="${x}" cy="${y}" r="12" stroke-width="${2.4 / this.z}"/>`).join(''))
      },
      end: () => {
        if (!far) return
        if (copy) {
          const made = copies(this.file.items, [...own], 0),
            moved = new Map(edits.map((e) => [e.id, e]))
          // The copy goes where the hand is, the first one stays.
          const old = [...own]
          this.file.edit(
            made.edits.map((e): Edit => {
              const k = made.ids.indexOf(e.id),
                set = moved.get(old[k])
              if (k < 0 || !set || !('set' in set) || !('data' in e)) return e
              const data = { ...e.data, ...set.set } as Record<string, unknown>
              for (const key in data) if (data[key] === null) delete data[key]
              return { id: e.id, data: data as never }
            }),
            'Copied parts',
          )
          this.select(made.ids)
        } else this.file.edit(edits, list.length > 1 ? 'Moved parts' : 'Moved ' + (this.b.parts.get(list[0].id)?.item.name ?? 'a part'))
        this.build()
      },
    }
  }
  // A wire that is pulled goes through this place from then on.
  bend(id: string, start: XY) {
    let via: XY | undefined
    this.gesture = {
      move: (p) => {
        if (!via && near(p, start) * this.z < 5) return
        via = [snap(p[0]), snap(p[1])]
        this.build(false, new Map(this.file.items).set(id, { ...this.file.get(id)!, via: [via] }), true)
      },
      end: () => {
        if (via) this.file.edit([{ id, set: { via: [via.map((n) => Math.round(n * 10) / 10)] } }], 'Moved a wire')
      },
    }
  }
  // The wire that is being laid, from its first pin to the pointer.
  stretch(p: XY) {
    const o = this.open!,
      tap = this.tapAt(p, o.wire),
      found = tap ? undefined : this.pinAt(p),
      to = found && found !== o.from ? beside(this.b, found) : undefined,
      items = new Map(this.file.items)
    if (o.wire) items.delete(o.wire)
    const start = beside(this.b, o.from) ?? o.from
    if (to && !o.tap) items.set('~new', { id: '~new', type: 'wire', at: 'z', a: start, b: to } as Item)
    this.build(false, items, true)
    const [id, pin] = split(start),
      a = o.tap?.at ?? this.b.parts.get(id)?.pins.get(pin)
    if (!a) return this.cancel()
    if (this.pin !== found) {
      this.pin = undefined
      this.point_at(found)
      if (!found) this.actions.tell()
    }
    if (!to || o.tap) this.layers.helper.insertAdjacentHTML('beforeend', `<path class="circuit-loose" d="M${a[0]} ${a[1]}L${p[0]} ${p[1]}" stroke-width="7"/><circle class="circuit-pin" cx="${a[0]}" cy="${a[1]}" r="13" stroke-width="${2.4 / this.z}"/>`)
    this.meet(p, o.wire)
  }
  finish(p: XY) {
    const o = this.open!,
      tap = this.tapAt(p, o.wire),
      found = tap ? undefined : this.pinAt(p)
    this.open = undefined
    // A cable that meets itself, or the one it came out of, says nothing new.
    if (tap && tap.wire === o.tap?.wire) return this.cancel()
    const items = this.file.items,
      first = o.tap && jointOn(items, o.tap.wire, o.tap.at),
      second = tap && jointOn(items, tap.wire, tap.at)
    const a = first?.end ?? beside(this.b, o.from) ?? o.from,
      b = second?.end ?? (found && found !== o.from ? beside(this.b, found) : undefined)
    if (!b || a === b) return this.cancel()
    const same = [...items.values()].some((i) => i.type === 'wire' && i.id !== o.wire && ((i.a === a && i.b === b) || (i.a === b && i.b === a)))
    if (!same) {
      const id = o.wire ?? newId(),
        joints = [...(first?.edits ?? []), ...(second?.edits ?? [])]
      if (o.wire) this.file.edit([...joints, { id, set: { [o.key]: b, via: null } }], 'Moved the end of a wire')
      else this.file.edit([...joints, { id, data: { type: 'wire', a, b, at: last(items) } }], joints.length ? 'Joined wires' : 'Added a wire')
      // The handles of a chosen cable would lie over the new joint.
      this.select(joints.length ? [] : [id])
    }
    this.build()
    this.thin()
    this.point_at()
    this.cursor()
  }

  add(part: string, at?: XY) {
    const edit = addPart(this.file.items, part, at, this.middle())
    if (!edit) return
    this.file.edit([edit], 'Added a part')
    this.build()
    this.select([edit.id])
    // Pressed in the shelf: everything stays in sight.
    const all = this.all(),
      r = this.room()
    if (at || !all) return this.reveal(edit.id)
    const [a, b] = [this.screen([all[0], all[1]]), this.screen([all[2], all[3]])]
    if (a[0] < r.x + 20 || a[1] < 56 || b[0] > r.x + r.w - 20 || b[1] > r.h - 60) this.fit()
  }
  remove() {
    const ids = this.selection.filter((id) => !this.file.get(id)?.locked)
    if (!ids.length) return
    this.select([])
    this.file.edit(ids.map((id) => ({ id, drop: true as const })), ids.length > 1 ? 'Removed parts' : 'Removed ' + (this.file.get(ids[0])?.type === 'wire' ? 'a wire' : 'a part'))
  }
  turn(back = false) {
    const edits = turned(this.file.items, this.selection, back)
    if (edits.length) this.file.edit(edits, 'Turned a part')
  }
  flip() {
    const edits = flipped(this.file.items, this.selection)
    if (edits.length) this.file.edit(edits, 'Mirrored a part')
  }
  copy() {
    const made = copies(this.file.items, this.selection)
    if (!made.edits.length) return
    this.file.edit(made.edits, 'Copied parts')
    this.build()
    this.select(made.ids)
  }
  write(id: string) {
    const n = this.file.get(id) as unknown as Note | undefined
    if (!n || this.locked || this.closed) return
    const input = document.createElement('textarea'),
      [x, y] = this.screen([n.x - 8, n.y - 30])
    this.field = input
    input.className = 'circuit-write'
    input.value = n.text
    input.maxLength = 2000
    input.setAttribute('aria-label', 'Edit note')
    input.style.cssText = `left:${x}px;top:${y}px;font-size:${Math.max(12, 26 * this.z)}px`
    this.host.append(input)
    input.onkeydown = (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') ((input.value = n.text), input.blur())
      else if (e.key === 'Enter' && !e.shiftKey) (e.preventDefault(), input.blur())
    }
    input.onblur = () => {
      if (this.field !== input) return
      this.field = undefined
      input.remove()
      const text = input.value.trimEnd()
      if (this.locked || !this.file.get(id) || text === n.text) return
      this.file.edit(text ? [{ id, set: { text } }] : [{ id, drop: true }], 'Changed a note')
    }
    input.focus({ preventScroll: true })
    input.select()
  }
  key = (e: KeyboardEvent) => {
    if (typing(e) || e.defaultPrevented || e.altKey || document.querySelector('dialog[open], [role=menu]:popover-open') || !this.host.isConnected || !this.host.offsetParent) return
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey,
      button = e.target instanceof HTMLButtonElement
    if (k === 'escape') {
      if (this.open || this.gesture) this.cancel()
      else (this.pick('move'), this.select([]))
    } else if (k === ' ' && !button) ((this.space = true), this.cursor())
    else if (k === '+' || k === '=' || k === '-') this.zoom(this.z * (k === '-' ? 0.8 : 1.25))
    else if (mod && k === '0') this.zoom(natural)
    else if (e.shiftKey && ['Digit1', 'Digit2'].includes(e.code)) this.fit(e.code === 'Digit2')
    else if (this.locked) return
    else if (mod && k === 'a') this.select([...this.shown.keys()].filter((id) => id[0] !== '~' && this.file.get(id)?.type !== 'wire'))
    else if (mod && k === 'd') this.copy()
    else if (mod) return
    else if (k === 'delete' || k === 'backspace') this.remove()
    else if (k === 'r') this.turn(e.shiftKey)
    else if (k === 'x') this.flip()
    else if (k === 'v' || k === '1') this.pick('move')
    else if (k === 'h') this.pick('hand')
    else if (k === 'w') this.pick('wire')
    else if (k === 't') this.pick('note')
    else if ((k === 'enter' || k === 'f2') && !button && this.selection.length === 1 && this.file.get(this.selection[0])?.type === 'note') this.write(this.selection[0])
    else if (k === '[' || k === ']') {
      const list = [...this.shown.keys()].filter((id) => id[0] !== '~')
      if (!list.length) return
      const i = list.indexOf(this.selection[0]),
        id = list[(i + (k === '[' ? -1 : 1) + list.length) % list.length]
      this.select([id])
      this.reveal(id)
    } else if (k.startsWith('arrow') && this.selection.length) {
      const by = (e.shiftKey ? 4 : 1) * grid * (k === 'arrowleft' || k === 'arrowup' ? -1 : 1),
        side = k === 'arrowleft' || k === 'arrowright' ? 'x' : 'y'
      const edits = this.selection.flatMap((id): Edit[] => {
        const i = this.file.get(id)
        return i && !i.locked && !i.on && i.type !== 'wire' ? [{ id, set: { [side]: Math.round((Number(i[side] ?? 0) + by) * 10) / 10 } }] : []
      })
      if (edits.length) this.file.edit(edits, 'Moved parts', 'nudge')
    } else return
    e.preventDefault()
  }
}
export type { Placed }
