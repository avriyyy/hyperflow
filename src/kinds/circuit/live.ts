import type { Shown } from './sim/types'

const svg = 'http://www.w3.org/2000/svg'
const attr = (el: Element, key: string, value: string | number | null) => {
  const next = value === null ? null : String(value)
  if (el.getAttribute(key) !== next) {
    if (next === null) el.removeAttribute(key)
    else el.setAttribute(key, next)
  }
}
function add(parent: Element, tag: string, attrs: Record<string, string | number> = {}) {
  const node = parent.ownerDocument.createElementNS(svg, tag)
  for (const [key, value] of Object.entries(attrs)) attr(node, key, value)
  parent.appendChild(node)
  return node
}
const remove = (el: Element) => el.parentNode?.removeChild(el)
const point = (el: Element) => (el.getAttribute('data-at') || '0 0').split(' ').map(Number)
const limit = (n: number) => Math.min(1, Math.max(0, n))
const move = (x: number, y: number) => 'translate(' + x + ' ' + y + ')'
const approach = (x: number, end: number, step: number) => x + Math.max(-step, Math.min(step, end - x))
const mix = (from: string, to: string, t: number) => {
  if (!/^#[\da-f]{6}$/i.test(from) || !/^#[\da-f]{6}$/i.test(to)) return to
  return '#' + [1, 3, 5].map((i) => {
    const a = parseInt(from.slice(i, i + 2), 16)
    return Math.round(a + (parseInt(to.slice(i, i + 2), 16) - a) * t).toString(16).padStart(2, '0')
  }).join('')
}

// Rows of five dots, high bit at the left. The eighth row takes the descenders.
const letters = [
  '0 0 0 0 0 0 0', '4 4 4 4 4 0 4', '10 10 10', '10 10 31 10 31 10 10',
  '4 15 20 14 5 30 4', '24 25 2 4 8 19 3', '12 18 20 8 21 18 13', '4 4 8',
  '2 4 8 8 8 4 2', '8 4 2 2 2 4 8', '0 4 21 14 21 4', '0 4 4 31 4 4',
  '0 0 0 0 0 6 4 8', '0 0 0 31', '0 0 0 0 0 6 6', '0 1 2 4 8 16',
  '14 17 19 21 25 17 14', '4 12 4 4 4 4 14', '14 17 1 6 8 16 31', '30 1 1 14 1 1 30',
  '2 6 10 18 31 2 2', '31 16 30 1 1 17 14', '6 8 16 30 17 17 14', '31 1 2 4 8 8 8',
  '14 17 17 14 17 17 14', '14 17 17 15 1 2 12', '0 6 6 0 6 6', '0 6 6 0 6 4 8',
  '2 4 8 16 8 4 2', '0 0 31 0 31', '8 4 2 1 2 4 8', '14 17 1 2 4 0 4',
  '14 17 23 21 23 16 14', '14 17 17 31 17 17 17', '30 17 17 30 17 17 30', '15 16 16 16 16 16 15',
  '28 18 17 17 17 18 28', '31 16 16 30 16 16 31', '31 16 16 30 16 16 16', '15 16 16 23 17 17 15',
  '17 17 17 31 17 17 17', '14 4 4 4 4 4 14', '7 2 2 2 2 18 12', '17 18 20 24 20 18 17',
  '16 16 16 16 16 16 31', '17 27 21 21 17 17 17', '17 25 25 21 19 19 17', '14 17 17 17 17 17 14',
  '30 17 17 30 16 16 16', '14 17 17 17 21 18 13', '30 17 17 30 20 18 17', '15 16 16 14 1 1 30',
  '31 4 4 4 4 4 4', '17 17 17 17 17 17 14', '17 17 17 17 17 10 4', '17 17 17 21 21 21 10',
  '17 17 10 4 10 17 17', '17 17 10 4 4 4 4', '31 1 2 4 8 16 31', '14 8 8 8 8 8 14',
  '0 16 8 4 2 1', '14 2 2 2 2 2 14', '4 10 17', '0 0 0 0 0 0 31',
  '8 4 2', '0 0 14 1 15 17 15', '16 16 30 17 17 17 30', '0 0 15 16 16 16 15',
  '1 1 15 17 17 17 15', '0 0 14 17 31 16 14', '6 9 8 30 8 8 8', '0 0 15 17 17 15 1 14',
  '16 16 30 17 17 17 17', '4 0 12 4 4 4 14', '2 0 6 2 2 2 18 12', '16 16 18 20 24 20 18',
  '12 4 4 4 4 4 14', '0 0 26 21 21 21 21', '0 0 30 17 17 17 17', '0 0 14 17 17 17 14',
  '0 0 30 17 17 30 16 16', '0 0 15 17 17 15 1 1', '0 0 22 25 16 16 16', '0 0 15 16 14 1 30',
  '8 8 30 8 8 9 6', '0 0 17 17 17 19 13', '0 0 17 17 17 10 4', '0 0 17 17 21 21 10',
  '0 0 17 10 4 10 17', '0 0 17 17 17 15 1 14', '0 0 31 2 4 8 31', '3 4 4 8 4 4 3',
  '4 4 4 4 4 4 4', '24 4 4 2 4 4 24', '0 0 8 21 2',
  '6 9 6', '0 4 8 31 8 4', '0 4 2 31 2 4', '31 31 31 31 31 31 31 31', '4 14 21 4 4 4 4', '4 4 4 4 21 14 4',
].map((s) => s.split(' ').map(Number))
type Screen = NonNullable<Shown['screen']>
const bytes = (v?: Uint8Array | string) => typeof v === 'string' ? Uint8Array.from(atob(v), (c) => c.charCodeAt(0)) : v
function display(canvas: HTMLCanvasElement, s: Screen, lit: boolean) {
  const { w, h, text } = s
  canvas.width = text ? w * 24 : w
  canvas.height = text ? h * 36 : h
  const c = canvas.getContext('2d')!
  if (text) {
    c.fillStyle = lit ? s.on || '#224ba1' : '#536359'
    c.fillRect(0, 0, canvas.width, canvas.height)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ch = text[y]?.[x] ?? ' ', code = ch.charCodeAt(0)
      const index = '°←→█↑↓'.indexOf(ch)
      const rows = code < 16 ? s.glyphs?.[code % 8] : letters[index >= 0 ? 95 + index : code === 223 ? 95 : code === 127 ? 96 : code === 255 ? 98 : code - 32]
      for (let j = 0; j < 8; j++) for (let i = 0; i < 5; i++) {
        const on = (rows?.[j] ?? 0) & (16 >> i)
        c.fillStyle = on ? lit ? s.ink || '#e4f6ff' : '#25362c' : '#091a3026'
        c.fillRect(x * 24 + i * 4 + 2, y * 36 + j * 4 + 2, 3, 3)
      }
    }
  } else {
    const rgb = bytes(s.rgb), mono = bytes(s.mono), image = c.createImageData(w, h)
    c.fillStyle = s.on || '#101b26'
    c.fillRect(0, 0, w, h)
    c.fillStyle = s.ink || '#caf5ff'
    c.fillRect(0, 0, 1, 1)
    const ink = c.getImageData(0, 0, 1, 1).data
    c.fillStyle = s.on || '#101b26'
    c.fillRect(0, 0, 1, 1)
    const paper = c.getImageData(0, 0, 1, 1).data
    for (let i = 0; i < w * h; i++) {
      const on = (mono?.[i] ?? 0) / 255
      for (let k = 0; k < 3; k++) image.data[i * 4 + k] = rgb ? rgb[i * 3 + k] : paper[k] + (ink[k] - paper[k]) * on
      image.data[i * 4 + 3] = 255
    }
    c.putImageData(image, 0, 0)
  }
  return canvas.toDataURL()
}

let serial = 0
const note = 'M0 4V-12C1-8 10-8 6 1Q6-4 2-5V5C2 11-9 12-8 7Q-7 3 0 4Z'
const pair = 'M-4 4V-9L8-12V3C8 8-1 10 0 5Q1 2 6 2V-7L-2-5V5C-2 10-11 12-10 7Q-9 4-4 4Z'
type Trace = { el: Element; age: number; duration: number; draw: (t: number) => void }
type Voice = { oscillator: OscillatorNode; gain: GainNode }
class Picture {
  g: SVGGElement
  base: ChildNode | null
  top: Element
  parts: Record<string, Element[]> = {}
  original = new Map<Element, Map<string, string | null>>()
  extras = new Map<Element, Element>()
  traces: Trace[] = []
  caption?: Element
  canvas?: HTMLCanvasElement
  angle = 0
  phase = 0
  sinceNote = 500
  nextNote = 0
  nextAir = 0
  count = 0
  w: number
  h: number
  constructor(g: SVGGElement, ink: SVGGElement) {
    this.g = g
    this.base = g.firstChild
    this.top = add(ink, 'g', { transform: g.getAttribute('transform') || '', 'pointer-events': 'none' })
    const box = g.firstElementChild ?? g.getElementsByTagName('rect')[0]
    this.w = Number(box?.getAttribute('width'))
    this.h = Number(box?.getAttribute('height'))
    for (const el of Array.from(g.getElementsByTagName('*'))) {
      const kind = el.getAttribute('data-live')
      if (kind) (this.parts[kind] ??= []).push(el)
    }
  }
  set(el: Element, key: string, value: string | number | null) {
    let old = this.original.get(el)
    if (!old) this.original.set(el, old = new Map())
    if (!old.has(key)) old.set(key, el.getAttribute(key))
    attr(el, key, value ?? old.get(key) ?? null)
  }
  clear() {
    for (const [el, values] of this.original) for (const [key, value] of values) attr(el, key, value)
    for (const el of this.extras.values()) remove(el)
    remove(this.top)
  }
  local(el: Element) {
    const group = add(this.top, 'g')
    if (el === this.g) return group
    const turns = []
    for (let p = el.parentNode as Element; p && p !== this.g; p = p.parentNode as Element) {
      const transform = p.getAttribute('transform')
      if (transform) turns.unshift(transform)
    }
    if (turns.length) attr(group, 'transform', turns.join(' '))
    return group
  }
  lamp(el: Element, on: number, color?: string) {
    const off = this.original.get(el)?.get('color') || el.getAttribute('color') || '#752f2c'
    const power = Math.pow(limit(on), 0.5)
    const hue = color || mix(off, '#ffefcf', 0.38)
    this.set(el, 'color', power ? mix(off, mix(hue, '#ffffff', 0.23 * power), power) : null)
    const r = Number(el.getAttribute('data-r'))
    if (!r || this.parts.light?.length > 4 || !power && !this.extras.has(el)) return
    let halo = this.extras.get(el)
    if (!halo) {
      const [cx, cy] = point(el), id = 'circuit-glow-' + ++serial
      halo = this.local(el)
      // Recolor the same gradient even if the RGB lamp changes every frame.
      const light = add(halo, 'radialGradient', { id })
      for (const [offset, opacity] of [[0, 0.94], [0.25, 0.65], [0.48, 0.32], [1, 0]]) {
        add(light, 'stop', { offset, 'stop-color': offset ? 'currentColor' : '#fffdf1', 'stop-opacity': opacity })
      }
      add(halo, 'circle', { cx, cy, r: 2.65 * r, fill: 'url(#' + id + ')' })
      this.extras.set(el, halo)
    }
    attr(halo, 'color', hue)
    attr(halo, 'opacity', power)
  }
  rotate(kind: string, angle: number) {
    for (const el of this.parts[kind] ?? []) this.set(el, 'transform', 'rotate(' + angle.toFixed(2) + ' ' + el.getAttribute('data-at') + ')')
  }
  disc(speed: number) {
    for (const el of this.parts.spin ?? []) {
      const fast = Math.abs(speed) > 2
      const blades = el.getElementsByTagName('use')
      if (blades.length) {
        for (const blade of Array.from(blades)) this.set(blade, 'opacity', fast ? 0.075 : null)
      } else this.set(el, 'opacity', fast ? 0.09 : null)
      let disc = this.extras.get(el)
      if (fast && !disc) {
        const [cx, cy] = point(el)
        const r = Number(el.getAttribute('data-r')) || (el as SVGGraphicsElement).getBBox?.().width / 2 || 20
        disc = add(el.parentNode as Element, 'circle', { cx, cy, r: r * 0.68, fill: 'none', stroke: '#68747a', 'stroke-width': r * 0.62, 'pointer-events': 'none' })
        el.parentNode!.insertBefore(disc, el)
        this.extras.set(el, disc)
      }
      if (disc) attr(disc, 'opacity', fast ? 0.32 + 0.57 * limit(Math.abs(speed) / 32) : 0)
    }
  }
  showLabel(value: string | undefined, scale: number) {
    if (!value) {
      if (this.caption) remove(this.caption)
      this.caption = undefined
      return
    }
    if (!this.caption) {
      this.caption = add(this.top, 'g', { class: 'circuit-value' })
      add(this.caption, 'rect', { y: 5, height: 19, rx: 9.5, fill: '#253039', stroke: '#ffffff80' })
      add(this.caption, 'text', { y: 18, 'font-size': 11, 'font-family': 'system-ui', 'text-anchor': 'middle', fill: '#fff' })
    }
    const w = 14 + 6.7 * value.length
    attr(this.caption, 'transform', move(this.w / 2, this.h) + ' scale(' + scale + ')')
    attr(this.caption.firstChild as Element, 'width', w)
    attr(this.caption.firstChild as Element, 'x', -w / 2)
    if (this.caption.lastChild!.textContent !== value) this.caption.lastChild!.textContent = value
  }
  trace(el: Element, duration: number, draw: (t: number) => void) {
    draw(0)
    this.traces.push({ el, age: 0, duration, draw })
  }
  sing(hz: number) {
    const hole = this.parts.sound?.[0]
    if (!hole || this.traces.length >= 6) return
    const [x, y] = point(hole), high = limit(Math.log2(hz / 150) / 4)
    const size = Math.max(1, this.w / 145) * (1.4 - high * 0.6)
    const n = ++this.count, group = this.local(hole)
    const path = add(group, 'path', { d: n % 3 ? note : pair, fill: '#354f60', stroke: '#f4f9fa', 'stroke-width': 1.5, 'paint-order': 'stroke' })
    this.trace(group, 1160 - high * 560, (t) => {
      attr(path, 'transform', move(x + (Math.sin(n * 4 + t * 5) * 13 + (n % 2 ? 13 : -13)) * t * size, y - (12 + t * 94) * size) + ' scale(' + size + ')')
      attr(path, 'opacity', Math.min(1, (1 - t) * 3, 0.3 + t * 6))
    })
  }
  wave(el: Element, distance: number, inward: boolean, ring = false) {
    const group = this.local(el), [x, y] = el === this.g ? [this.w / 2, this.h / 2] : point(el)
    const r = Number(el.getAttribute('data-r')) || Math.min(this.w, this.h) / 2
    const path = add(group, ring ? 'circle' : 'path', { fill: 'none', stroke: '#499fb0', 'stroke-width': 2, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' })
    if (ring) attr(path, 'r', 1)
    else attr(path, 'd', 'M-.43 -.903Q0 -1.097 .43 -.903')
    this.trace(group, ring ? 390 : 680, (t) => {
      attr(path, 'transform', move(x, y) + ' scale(' + (r + (inward ? 1 - t : t) * distance) + ')')
      attr(path, 'opacity', Math.min(0.85, (1 - t) * 3))
    })
  }
  fault(why: string, quiet: boolean, scale: number) {
    this.set(this.g, 'opacity', 0.42)
    this.set(this.g, 'style', (this.g.getAttribute('style') || '') + ';filter:grayscale(1) brightness(.55)')
    const mark = add(this.top, 'g', { class: 'circuit-broken', 'data-id': this.g.getAttribute('data-id') || '', 'pointer-events': 'all', transform: move(this.w, 0) + ' scale(' + scale + ')' })
    add(mark, 'title').textContent = why
    add(mark, 'circle', { r: 8, fill: '#bc3936', stroke: 'white' })
    add(mark, 'path', { d: 'M0 -4V1M0 4v.1', stroke: 'white', 'stroke-width': 2, 'stroke-linecap': 'round' })
    if (quiet) return
    const smoke = add(this.top, 'path', { d: 'M0 0c-14-24 18-27 2-54s8-34 5-56', stroke: '#899093', fill: 'none', 'stroke-width': 2.6 })
    this.trace(smoke, 1000, (t) => {
      attr(smoke, 'transform', move(this.w / 2, this.h / 3 - t * 70) + ' scale(1 ' + (0.1 + t) + ')')
      attr(smoke, 'opacity', 1 - t)
    })
  }
  contact(el: Element, on: boolean) {
    const id = el.getAttribute('id') || ''
    const [x] = point(el)
    const d = id.startsWith('relay-1ch') ? 'M59.5 85v' + (on ? -50.8 : 50.8)
      : moveContact(x, this.h, on)
    let line = this.extras.get(el)
    if (!line) {
      line = this.local(el)
      add(line, 'path', { stroke: '#203536', 'stroke-width': 8, 'stroke-linecap': 'round' })
      add(line, 'path', { stroke: '#b6f2c0', 'stroke-width': 4, 'stroke-linecap': 'round' })
      this.extras.set(el, line)
    }
    for (const path of Array.from(line.childNodes)) attr(path as Element, 'd', d)
  }
  paint(s: Shown, prev: Shown, quiet: boolean) {
    const p = this.parts
    if (s.light) each(p.light, s.light, (el, v) => this.lamp(el, v.on, v.color))
    if (s.closed || s.press) {
      const switches = s.closed ?? s.press
      each(p.closed, switches, (el, on) => this.set(el, 'opacity', on ? 1 : 0.25))
      each(p.slide, switches, (el, on) => {
        const name = el.getAttribute('data-name') || ''
        this.set(el, 'transform', !on ? null : name === 'bolt' ? move(0, 55) : move(name.startsWith('slider-') ? -26 : 25.4, 0))
      })
      for (const kind of ['press', 'stick', 'flow']) each(p[kind], s.press ?? s.closed, (el, on) => {
        this.set(el, 'transform', on ? move(0, 1.7) : null)
        this.set(el, 'stroke', on ? '#171c2180' : null)
        this.set(el, 'opacity', on ? 0.82 : null)
      })
      const lamps = p.light?.filter((el) => /^relay-/.test(el.getAttribute('id') || '') && el.getAttribute('data-name') !== 'power')
      each(lamps, s.closed, (el, on) => {
        if (!s.light?.signal && !s.light?.[el.getAttribute('data-name') || '']) this.lamp(el, +on, '#48d58c')
        this.contact(el, on)
      })
      if (!p.press && !p.slide && !lamps?.length && !p.closed && !p.flow && !p.stick) {
        each(p.light, switches, (el, on) => this.lamp(el, +on))
        each(p.turn, switches, (el, on) => this.set(el, 'transform', on ? 'rotate(24 ' + el.getAttribute('data-at') + ')' : null))
      }
    }
    if (s.spin !== undefined && s.spin !== prev.spin) this.disc(s.spin)
    if (s.sense !== undefined) {
      const pir = p.light?.find((el) => el.getAttribute('data-name') === 'motion')
      if (pir) {
        let cone = this.extras.get(pir)
        if (!cone) {
          cone = this.local(pir)
          add(cone, 'path', { d: 'M160 120L-16 -125Q160 -215 336 -125Z', fill: '#65bfa8', opacity: 0.2 })
          this.extras.set(pir, cone)
        }
        attr(cone, 'opacity', s.sense ? 1 : 0)
      } else if (!quiet && this.nextAir <= 0) {
        if (p.sense) {
          for (const el of p.sense) this.wave(el, 38 + limit(s.sense) * 260, false)
          this.nextAir = 335
        } else if (prev.sense !== s.sense) this.wave(this.g, 30, false, true)
      }
    }
    if (s.air && !quiet && this.nextAir <= 0) {
      for (const el of p.air ?? []) this.wave(el, 85, s.air === 'hears')
      this.nextAir = 335
    }
    if (s.screen && (s.screen !== prev.screen || s.light?.backlight?.on !== prev.light?.backlight?.on)) for (const el of p.screen ?? []) {
      let image = this.extras.get(el)
      if (!image) {
        image = add(el.parentNode as Element, 'image', { preserveAspectRatio: 'none', style: 'image-rendering:pixelated', 'pointer-events': 'none' })
        for (const k of ['x', 'y', 'width', 'height']) attr(image, k, el.getAttribute(k))
        // A mirrored part shows its picture the right way around.
        if (el.closest('[data-flip]')) attr(image, 'transform', `translate(${2 * Number(el.getAttribute('x')) + Number(el.getAttribute('width'))} 0) scale(-1 1)`)
        this.extras.set(el, image)
      }
      this.canvas ??= document.createElement('canvas')
      attr(image, 'href', display(this.canvas, s.screen, s.light?.backlight?.on !== 0))
    }
    if (s.sound && (s.sound.hz !== prev.sound?.hz || !prev.sound?.level)) this.nextNote = 200 - this.sinceNote
  }
  tick(s: Shown, dt: number, quiet: boolean) {
    this.nextAir -= dt
    this.nextNote -= dt
    this.sinceNote += dt
    if (quiet) {
      for (const t of this.traces) remove(t.el)
      this.traces.length = 0
      if (s.turn !== undefined) this.rotate('turn', this.angle = s.turn)
      return false
    }
    const spin = s.spin || 0, turning = s.turn !== undefined && this.angle !== s.turn
    const spinning = !!spin && Math.abs(spin) <= 2 && !!this.parts.spin
    if (turning) this.rotate('turn', this.angle = approach(this.angle, s.turn!, dt * 0.6))
    if (spinning) this.rotate('spin', this.phase = (this.phase + spin * Math.min(dt, 30) * 0.36) % 360)
    for (let i = this.traces.length - 1; i >= 0; i--) {
      const t = this.traces[i]
      t.age += dt
      if (t.age >= t.duration) {
        remove(t.el)
        this.traces.splice(i, 1)
      } else if (dt) t.draw(t.age / t.duration)
    }
    const singing = !!this.parts.sound && !!s.sound?.level && !!s.sound.hz
    if (singing && this.nextNote <= 0) {
      this.sing(s.sound!.hz)
      this.sinceNote = 0
      this.nextNote = 440
    }
    return spinning || turning || singing || !!this.traces.length
  }
}

function moveContact(x: number, height: number, on: boolean) {
  const small = height === 316
  return 'M' + (x + 15) + ' ' + (height - (small ? 24 : 48)) + 'h' + (small ? 25.4 : 50.8) * (on ? 1 : -1)
}
function each<T>(list: Element[] | undefined, values: Record<string, T> | undefined, apply: (el: Element, v: T) => void) {
  if (!list || !values) return
  const names = new Map(list.map((el) => [el.getAttribute('data-name'), el]))
  Object.entries(values).forEach(([key, value], i) => {
    const el = names.get(key) ?? list[i]
    if (el) apply(el, value)
  })
}

export class Life {
  private at: (id: string) => SVGGElement | undefined
  private ink: SVGGElement
  private seen: (id: string) => boolean
  private states = new Map<string, Shown>()
  private pictures = new Map<string, Picture>()
  private active = new Set<string>()
  private waiting = new Set<string>()
  private selected = new Set<string>()
  private all = false
  private paused = false
  private clock = 0
  private last = 0
  private stopping = -1
  private media = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
  private observer?: MutationObserver
  private audio?: AudioContext
  private audible = false
  private voices = new Map<string, Voice>()
  private scale = 1
  constructor(at: (id: string) => SVGGElement | undefined, ink: SVGGElement, seen = (_id: string) => true) {
    this.at = at
    this.ink = ink
    this.seen = seen
    this.media?.addEventListener('change', this.refresh)
    globalThis.document?.addEventListener?.('visibilitychange', this.visibility)
    if (globalThis.MutationObserver && ink.parentElement) {
      this.observer = new MutationObserver(this.zoom)
      this.observer.observe(ink.closest?.('.circuit-world') ?? ink.ownerSVGElement ?? ink.parentElement, { attributes: true, attributeFilter: ['style', 'transform', 'viewBox'] })
    }
    this.zoom()
  }
  private zoom = () => {
    if (globalThis.document?.hidden) return
    const m = this.ink.getScreenCTM?.()
    const scale = m ? 1 / (Math.hypot(m.a, m.b) || 1) : 1
    // Moving the canvas changes nothing here.
    if (Math.abs(scale - this.scale) < 1e-6) return
    this.scale = scale
    for (const [id, pic] of this.pictures) {
      if (pic.caption) this.caption(id)
      const mark = pic.top.querySelector?.('.circuit-broken')
      if (mark) attr(mark, 'transform', move(pic.w, 0) + ' scale(' + this.scale + ')')
    }
    this.flush()
  }
  private visibility = () => {
    this.pause(this.paused)
    this.zoom()
  }
  private refresh = () => {
    if (globalThis.document?.hidden) return
    for (const id of this.states.keys()) this.replace(id)
  }
  private caption(id: string) {
    const value = this.all || this.selected.has(id) || this.media?.matches ? this.states.get(id)?.label : undefined
    this.pictures.get(id)?.showLabel(value, this.scale)
  }
  labels(on: boolean) {
    this.all = on
    for (const id of this.pictures.keys()) this.caption(id)
  }
  label(ids: string[]) {
    const old = this.selected
    this.selected = new Set(ids)
    for (const id of new Set([...old, ...ids])) this.caption(id)
  }
  frame(shown: [string, Shown][]) {
    if (this.stopping >= 0) this.clear()
    for (const [id, s] of shown) {
      const prev = this.states.get(id)
      if (prev?.broken) continue
      this.states.set(id, s)
      if (this.paused || globalThis.document?.hidden) {
        this.waiting.add(id)
        continue
      }
      this.tone(id, s)
      this.draw(id, s, prev)
    }
    this.wake()
  }
  private draw(id: string, s: Shown, prev?: Shown) {
    if (!this.seen(id)) {
      this.waiting.add(id)
      return
    }
    const g = this.at(id)
    if (!g) return
    this.waiting.delete(id)
    let pic = this.pictures.get(id)
    const quiet = !!this.media?.matches
    if (!pic || pic.g !== g || s.broken) {
      pic?.clear()
      this.pictures.set(id, pic = new Picture(g, this.ink))
      prev = undefined
    }
    if (s.broken) pic.fault(s.broken, quiet, this.scale)
    else pic.paint(s, prev ?? {}, quiet)
    if (s.label !== prev?.label) this.caption(id)
    if (pic.tick(s.broken ? {} : s, 0, quiet)) this.active.add(id)
    else this.active.delete(id)
  }
  redraw(id: string) {
    const pic = this.pictures.get(id), g = this.at(id)
    if (pic && g && pic.g === g && g.firstChild === pic.base && pic.top.parentNode === this.ink) {
      attr(pic.top, 'transform', g.getAttribute('transform') || '')
      this.flush()
    } else this.replace(id)
  }
  private replace(id: string) {
    const s = this.states.get(id), old = this.pictures.get(id)
    old?.clear()
    this.pictures.delete(id)
    if (!s || this.stopping >= 0) return
    if (globalThis.document?.hidden) return void this.waiting.add(id)
    this.draw(id, s)
    const pic = this.pictures.get(id)
    if (pic && old && !s.broken && !this.media?.matches) {
      if (s.turn !== undefined) pic.rotate('turn', pic.angle = old.angle)
      if (s.spin !== undefined) pic.rotate('spin', pic.phase = old.phase)
      if (s.turn !== undefined && s.turn !== pic.angle) this.active.add(id)
    }
    this.wake()
  }
  private flush() {
    if (this.paused || globalThis.document?.hidden) return
    for (const id of this.waiting) if (this.seen(id)) this.draw(id, this.states.get(id)!)
    this.wake()
  }
  private wake() {
    if (this.clock || this.paused || globalThis.document?.hidden || (!this.active.size && this.stopping < 0)) return
    this.last = performance.now()
    this.clock = requestAnimationFrame(this.tick)
  }
  private tick = (now: number) => {
    this.clock = 0
    if (this.paused || globalThis.document?.hidden) return
    const dt = Math.max(0, now - this.last)
    this.last = now
    if (this.stopping >= 0) {
      this.stopping += dt
      if (this.stopping >= 160) return this.clear()
      const left = 1 - this.stopping / 160
      for (const [id, pic] of this.pictures) {
        if (!this.seen(id)) continue
        attr(pic.top, 'opacity', left)
        const s = this.states.get(id)!
        if (s.broken) continue
        if (s.turn !== undefined) pic.rotate('turn', pic.angle * left)
        if (s.spin !== undefined) pic.rotate('spin', (pic.phase % 360 - Math.round(pic.phase / 360) * 360) * left)
        each(pic.parts.light, s.light, (el, v) => pic.lamp(el, v.on * left ** 3, v.color))
      }
    } else for (const id of this.active) {
      const pic = this.pictures.get(id), s = this.states.get(id)!
      if (!this.seen(id)) {
        this.active.delete(id)
        this.waiting.add(id)
      } else if (!pic?.tick(s.broken ? {} : s, dt, !!this.media?.matches)) this.active.delete(id)
    }
    if (this.active.size || this.stopping >= 0) this.clock = requestAnimationFrame(this.tick)
  }
  private tone(id: string, s?: Shown) {
    const ctx = this.audio
    if (!ctx) return
    let voice = this.voices.get(id)
    const sound = s?.sound, now = ctx.currentTime
    if (!this.audible || this.paused || globalThis.document?.hidden || s?.broken || !sound?.level || !sound.hz) {
      if (voice) {
        voice.gain.gain.setTargetAtTime(0, now, 0.006)
        voice.oscillator.stop(now + 0.05)
        this.voices.delete(id)
      }
      return
    }
    if (!voice) {
      const oscillator = ctx.createOscillator(), gain = ctx.createGain()
      oscillator.type = 'square'
      oscillator.frequency.value = sound.hz
      gain.gain.value = 0
      oscillator.connect(gain).connect(ctx.destination)
      oscillator.start()
      this.voices.set(id, voice = { oscillator, gain })
    }
    voice.oscillator.frequency.setTargetAtTime(sound.hz, now, 0.003)
    voice.gain.gain.setTargetAtTime(limit(sound.level) * 0.035, now, 0.008)
  }
  sound(on: boolean) {
    this.audible = on
    if (on && globalThis.AudioContext) {
      this.audio ??= new AudioContext()
      void this.audio.resume()
    }
    for (const [id, s] of this.states) this.tone(id, s)
  }
  pause(on: boolean) {
    this.paused = on
    if (this.clock) cancelAnimationFrame(this.clock)
    this.clock = 0
    for (const [id, s] of this.states) this.tone(id, this.stopping < 0 ? s : undefined)
    this.flush()
  }
  rest() {
    for (const id of this.voices.keys()) this.tone(id)
    this.paused = false
    if (this.media?.matches || globalThis.document?.hidden || !this.pictures.size) return this.clear()
    this.stopping = 0
    this.last = performance.now()
    this.wake()
  }
  private clear() {
    if (this.clock) cancelAnimationFrame(this.clock)
    this.clock = 0
    this.stopping = -1
    for (const pic of this.pictures.values()) pic.clear()
    this.pictures.clear()
    this.active.clear()
    this.waiting.clear()
    this.states.clear()
  }
  destroy() {
    this.clear()
    this.observer?.disconnect()
    this.media?.removeEventListener('change', this.refresh)
    globalThis.document?.removeEventListener?.('visibilitychange', this.visibility)
    this.voices.clear()
    void this.audio?.close()
  }
}
