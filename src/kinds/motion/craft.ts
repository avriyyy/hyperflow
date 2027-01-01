import type { pathTools } from './paths'

// What code layers can use besides div, span and img.
export const craftTags = ['Box', 'Row', 'Column', 'Text', 'Path', 'Canvas', 'Shader'] as const
export const craftTools = [
  'gradient',
  'noise',
  'springAt',
  'mix',
  'clamp',
  'loop',
  'pingpong',
  'measureText',
  'pathLength',
  'pathPoint',
  'pathPart',
  'morphPath',
] as const
export const craftNames: readonly string[] = [...craftTags, ...craftTools]
export const plainTags = ['Fill', 'Sequence', 'Series', 'div', 'span', 'img']

type Style = Record<string, any>
type Node = { tag: any; props: Record<string, any> }
type Ctx = OffscreenCanvasRenderingContext2D
type Host = {
  ctx: Ctx
  w: number
  h: number
  images: Map<string, ImageBitmap>
  film: { fps: number }
  frame: number
  tags: { Fragment: unknown; Sequence: unknown; Series: unknown }
  draw(v: unknown, W: number, H: number, style: Style): void
  // Everything is drawn here until the next call.
  into(ctx: Ctx): void
  plain: boolean
}
type Piece = { text: string; style: Style; w: number; up: number; down: number }
type Line = { pieces: Piece[]; w: number; h: number; up: number; down: number }

// One closed function without anything from outside. Its text runs in the worker of a
// code layer, never in the page.
export function craft(paths: ReturnType<typeof pathTools>) {
  let host: Host
  const names = ['Box', 'Row', 'Column', 'Text', 'Path', 'Canvas', 'Shader']
  const [Box, Row, Column, Text, Path, Canvas, Shader] = names.map((craft) => Object.freeze({ craft }))
  const units = (v: unknown, n: number) => (String(v).endsWith('%') ? (parseFloat(String(v)) * n) / 100 : Number(v))
  const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v))
  const some = (v: unknown) => v !== null && v !== undefined && typeof v !== 'boolean'
  const fail = (text: string): never => {
    throw Error(text)
  }

  // Helpers

  const loop = (frame: number, length: number) => ((frame % length) + length) % length
  const pingpong = (frame: number, length: number) => {
    const at = loop(frame, 2 * length)
    return at > length ? 2 * length - at : at
  }
  const channels = (c: string) => {
    const m = /^#([\da-f]{3,8})$/i.exec(c)
    if (!m) return
    const s = m[1].length < 5 ? [...m[1]].map((x) => x + x).join('') : m[1]
    return s.length === 6 || s.length === 8 ? [0, 2, 4, 6].map((i) => (i < s.length ? parseInt(s.slice(i, i + 2), 16) : 255)) : undefined
  }
  function mix(a: any, b: any, t: number): any {
    if (Array.isArray(a)) return a.map((n, i) => mix(n, b[i], t))
    if (typeof a === 'number') return a + (b - a) * t
    const x = channels(a),
      y = channels(b)
    if (!x || !y) return fail('mix takes numbers, lists or colors such as #ee542e.')
    return (
      '#' +
      x
        .map((n, i) =>
          Math.round(clamp(n + (y[i] - n) * t, 0, 255))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    )
  }
  const hash = (x: number, y: number, z: number, seed: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(seed, 1274126177)
    h = Math.imul(h ^ (h >>> 13), 1103515245)
    return (h ^ (h >>> 16)) >>> 0
  }
  // Smooth, from -1 to 1. The same place always has the same value.
  function noise(x: number, y = 0, z = 0, seed = 0) {
    const [X, Y, Z] = [Math.floor(x), Math.floor(y), Math.floor(z)],
      [u, v, w] = [x - X, y - Y, z - Z]
    const soft = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
    let sum = 0
    for (let i = 0; i < 8; i++) {
      const [a, b, c] = [i & 1, (i >> 1) & 1, i >> 2],
        h = hash(X + a, Y + b, Z + c, seed) % 12
      const [dx, dy, dz] = [u - a, v - b, w - c]
      const p = h < 8 ? dx : dy,
        q = h < 4 ? dy : dz
      sum += ((h & 1 ? -p : p) + (h & 2 ? -q : q)) * (a ? soft(u) : 1 - soft(u)) * (b ? soft(v) : 1 - soft(v)) * (c ? soft(w) : 1 - soft(w))
    }
    return clamp(sum, -1, 1)
  }
  function springAt(frame: number, { stiffness = 170, damping = 26, mass = 1, velocity = 0, from = 0, to = 1 } = {}) {
    if (frame <= 0) return from
    const t = frame / host.film.fps,
      own = Math.sqrt(stiffness / mass),
      rate = damping / (2 * Math.sqrt(stiffness * mass)),
      gap = from - to
    if (rate < 1) {
      const swing = own * Math.sqrt(1 - rate * rate)
      return to + Math.exp(-rate * own * t) * (gap * Math.cos(swing * t) + ((velocity + rate * own * gap) / swing) * Math.sin(swing * t))
    }
    if (rate === 1) return to + Math.exp(-own * t) * (gap + (velocity + own * gap) * t)
    const root = own * Math.sqrt(rate * rate - 1),
      a = -rate * own + root,
      b = -rate * own - root,
      k = (velocity - b * gap) / (a - b)
    return to + k * Math.exp(a * t) + (gap - k) * Math.exp(b * t)
  }
  const gradient = (kind: string, colors: unknown[], angle = 0) =>
    (kind === 'linear' || kind === 'radial') && Array.isArray(colors) && colors.length > 1
      ? { gradient: kind, colors, angle }
      : fail("Write gradient('linear' or 'radial', ['#…', '#…'], angle).")

  // Paint, type and boxes

  function paint(v: any, w: number, h: number) {
    if (!v || !v.gradient) return v
    const a = (v.angle * Math.PI) / 180,
      half = (Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))) / 2,
      dx = Math.cos(a) * half,
      dy = Math.sin(a) * half
    const { ctx } = host
    const g =
      v.gradient === 'radial'
        ? ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2)
        : ctx.createLinearGradient(w / 2 - dx, h / 2 - dy, w / 2 + dx, h / 2 + dy)
    v.colors.forEach((c: any, i: number) => {
      const own = typeof c === 'object'
      g.addColorStop(clamp((own ? c.at : undefined) ?? i / (v.colors.length - 1)), own ? c.color : c)
    })
    return g
  }
  const density = () => {
    const m = host.ctx.getTransform()
    return Math.max(0.01, Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)))
  }
  function shadow(s: Style) {
    if (!s.shadow) return
    const k = density(),
      { ctx } = host
    ctx.shadowColor = s.shadow.color ?? '#00000055'
    ctx.shadowBlur = (s.shadow.blur ?? 0) * k
    ctx.shadowOffsetX = (s.shadow.x ?? 0) * k
    ctx.shadowOffsetY = (s.shadow.y ?? 0) * k
  }
  const calm = () => {
    host.ctx.shadowColor = 'transparent'
  }
  function font(s: Style, k = 1) {
    const { ctx } = host
    ctx.font =
      (s.fontStyle ? s.fontStyle + ' ' : '') + (s.fontWeight || 400) + ' ' + (Number(s.fontSize) || 64) * k + 'px ' + (s.fontFamily || 'Inter, sans-serif')
    ctx.letterSpacing = (Number(s.letterSpacing) || 0) * k + 'px'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
  }
  const plain = (v: unknown) => typeof v === 'string' || typeof v === 'number'
  // The words inside <Text>, with the style of the span they stand in.
  function spans(v: any, style: Style): { text: string; style: Style }[] {
    if (!some(v)) return []
    if (Array.isArray(v)) return v.flatMap((c) => spans(c, style))
    if (typeof v !== 'object') return [{ text: String(v), style }]
    const { tag, props } = v as Node
    if (typeof tag === 'function') return spans(tag(props), style)
    if (tag === host.tags.Fragment || tag === 'span' || tag === Text) return spans(props.children, { ...style, ...props.style })
    return fail('Put only words and span inside Text.')
  }
  function wrap(list: { text: string; style: Style }[], width: number, k = 1): { lines: Line[]; w: number; h: number } {
    const { ctx } = host,
      lines: Line[] = []
    const piece = (text: string, style: Style): Piece => {
      font(style, k)
      const m = ctx.measureText(text)
      return { text, style, w: m.width, up: m.fontBoundingBoxAscent, down: m.fontBoundingBoxDescent }
    }
    const room = width + 0.01
    let row: Piece[] = [],
      used = 0,
      last = list[0]?.style ?? {}
    const end = () => {
      while (row.length && !row.at(-1)!.text.trim()) used -= row.pop()!.w
      const real = row.length ? row : [piece('', last)]
      const h = Math.max(...real.map((p) => (Number(p.style.fontSize) || 64) * k * (Number(p.style.lineHeight) || 1.2)))
      lines.push({ pieces: row, w: used, h, up: Math.max(...real.map((p) => p.up)), down: Math.max(...real.map((p) => p.down)) })
      row = []
      used = 0
    }
    const put = (word: Piece[]) => {
      const w = word.reduce((n, p) => n + p.w, 0)
      if (used && used + w > room) end()
      if (w <= room) {
        row.push(...word)
        used += w
        return
      }
      // A word that is wider than the box breaks between letters.
      for (const p of word) {
        let part = ''
        for (const c of p.text) {
          if (part && used + piece(part + c, p.style).w > room) {
            const done = piece(part, p.style)
            row.push(done)
            used += done.w
            end()
            part = ''
          }
          part += c
        }
        const rest = piece(part, p.style)
        row.push(rest)
        used += rest.w
      }
    }
    let word: Piece[] = []
    const flush = () => {
      if (word.length) put(word)
      word = []
    }
    for (const { text, style } of list) {
      last = style
      for (const bit of text.split(/(\n|[^\S\n]+)/)) {
        if (!bit) continue
        if (bit === '\n') {
          flush()
          end()
        } else if (!bit.trim()) {
          flush()
          if (row.length) {
            const gap = piece(bit, style)
            row.push(gap)
            used += gap.w
          }
        } else word.push(piece(bit, style))
      }
    }
    flush()
    end()
    return { lines, w: Math.max(...lines.map((l) => l.w)), h: lines.reduce((n, l) => n + l.h, 0) }
  }
  function layout(children: unknown, style: Style, w: number, h: number, fit?: boolean) {
    const list = spans(children, style)
    if (!fit) return { ...wrap(list, w), k: 1 }
    let low = 0.02,
      high = 20
    for (let i = 0; i < 14; i++) {
      const k = Math.sqrt(low * high),
        t = wrap(list, w, k)
      // Without a broken word, so the longest word sets the limit.
      const whole = list.every((s) => s.text.split(/\s+/).every((word) => (font(s.style, k), host.ctx.measureText(word).width <= w)))
      if (whole && t.h <= h) low = k
      else high = k
    }
    return { ...wrap(list, w, low), k: low }
  }
  function words(p: Record<string, any>, w: number, h: number, style: Style) {
    const { ctx } = host,
      t = layout(p.children, style, w, h, p.fit)
    let y = style.verticalAlign === 'middle' ? (h - t.h) / 2 : style.verticalAlign === 'bottom' ? h - t.h : 0
    for (const line of t.lines) {
      let x = style.textAlign === 'center' ? (w - line.w) / 2 : style.textAlign === 'right' ? w - line.w : 0
      const base = y + (line.h - line.up - line.down) / 2 + line.up
      for (const { text, style: s, w: wide } of line.pieces) {
        font(s, t.k)
        if (s.background && s !== style) {
          ctx.fillStyle = paint(s.background, w, h)
          ctx.fillRect(x, base - line.up, wide, line.up + line.down)
        }
        if (s.strokeWidth) {
          ctx.lineWidth = s.strokeWidth
          ctx.lineJoin = 'round'
          ctx.strokeStyle = paint(s.stroke ?? '#161616', w, h)
          ctx.strokeText(text, x, base)
        }
        ctx.fillStyle = paint(s.color ?? '#161616', w, h)
        ctx.fillText(text, x, base)
        x += wide
      }
      y += line.h
    }
  }
  const inset = (s: Style) => {
    const p = s.padding ?? 0
    return Array.isArray(p) ? { x: Number(p[1] ?? p[0]), y: Number(p[0]) } : { x: Number(p), y: Number(p) }
  }
  // Rows, columns, fragments and components give their parts one after the other.
  function flat(v: any): any[] {
    if (!some(v)) return []
    if (Array.isArray(v)) return v.flatMap(flat)
    if (typeof v !== 'object') return [v]
    if (v.tag === host.tags.Fragment) return flat(v.props.children)
    return typeof v.tag === 'function' ? flat(v.tag(v.props)) : [v]
  }
  // The size something takes in this room when nobody gives it one.
  function size(v: any, W: number, H: number, style: Style): { w: number; h: number } {
    const most = (list: any[]) =>
      list.map((c) => size(c, W, H, style)).reduce((a, b) => ({ w: Math.max(a.w, b.w), h: Math.max(a.h, b.h) }), { w: 0, h: 0 })
    if (plain(v)) return layout(v, style, W, H)
    const list = flat(v)
    if (list.length !== 1 || list[0] !== v) return most(list)
    const { tag, props: p } = v as Node
    if (tag === host.tags.Sequence || tag === host.tags.Series) return most(flat(p.children))
    const s: Style = p.style ?? {},
      all = { ...style, ...s },
      pad = inset(s)
    const w = s.width === undefined ? undefined : units(s.width, W),
      h = s.height === undefined ? undefined : units(s.height, H)
    if (w !== undefined && h !== undefined) return { w, h }
    const inner = [(w ?? W) - 2 * pad.x, (h ?? H) - 2 * pad.y] as const
    let own = { w: 0, h: 0 }
    if (tag === Text) own = layout(p.children, all, inner[0], inner[1])
    else if (tag === Row || tag === Column) own = arrange(v, inner[0], inner[1], all).size
    else if (tag === Path) own = p.view ? { w: p.view[0], h: p.view[1] } : (({ x, y, w, h }) => ({ w: x + w, h: y + h }))(paths.bounds(p.d ?? ''))
    else if (tag === 'img') {
      const i = host.images.get(p.src),
        ratio = i ? i.width / i.height : 1
      own = { w: w ?? (h !== undefined ? h * ratio : Math.min(W, i?.width ?? 0)), h: 0 }
      own.h = own.w / ratio
    } else
      own = flat(p.children).reduce((a, c) => (({ w, h }) => ({ w: Math.max(a.w, w), h: Math.max(a.h, h) }))(size(c, inner[0], inner[1], all)), own)
    return { w: w ?? own.w + 2 * pad.x, h: h ?? own.h + 2 * pad.y }
  }
  function arrange({ tag, props: p }: Node, W: number, H: number, style: Style) {
    const across = tag === Row,
      s: Style = p.style ?? {},
      gap = Number(p.gap ?? s.gap ?? 0),
      align = p.align ?? s.align ?? 'stretch',
      justify = p.justify ?? s.justify ?? 'start'
    const main = across ? 'w' : 'h',
      cross = across ? 'h' : 'w',
      room = across ? W : H,
      side = across ? H : W
    const items = flat(p.children).map((v) => {
      const own: Style = v.props?.style ?? {},
        { w, h } = size(v, W, H, style)
      const set = { w: own.width !== undefined, h: own.height !== undefined }
      const box = { v, w, h, x: 0, y: 0, set, grow: Number(own.grow ?? (box0(v) && !set[main] && !(across ? w : h) ? 1 : 0)) }
      return box
    })
    const gaps = gap * Math.max(0, items.length - 1)
    let free = room - gaps - items.reduce((n, i) => n + i[main], 0)
    const grow = items.reduce((n, i) => n + i.grow, 0)
    if (free > 0 && grow) {
      for (const i of items) i[main] += (free * i.grow) / grow
      free = 0
    } else if (free < 0) {
      const soft = items.filter((i) => !i.set[main]),
        sum = soft.reduce((n, i) => n + i[main], 0)
      if (sum) for (const i of soft) i[main] = Math.max(0, i[main] * (1 + Math.max(-1, free / sum)))
      free = Math.min(0, room - gaps - items.reduce((n, i) => n + i[main], 0))
    }
    // Words that got less width take more lines.
    if (across) for (const i of items) if (!i.set.h) i.h = size(i.v, i.w, H, style).h
    const length = items.reduce((n, i) => n + i[main], gaps),
      deep = items.reduce((n, i) => Math.max(n, i[cross]), 0)
    let at = justify === 'center' ? (room - length) / 2 : justify === 'end' ? room - length : 0
    const apart = justify === 'between' && items.length > 1 ? Math.max(0, room - length) / (items.length - 1) : 0
    for (const i of items) {
      if (align === 'stretch' && !i.set[cross]) i[cross] = side
      const off = align === 'center' ? (side - i[cross]) / 2 : align === 'end' ? side - i[cross] : 0
      i.x = across ? at : off
      i.y = across ? off : at
      at += i[main] + gap + apart
    }
    return { items, size: across ? { w: length, h: deep } : { w: deep, h: length } }
  }
  const box0 = (v: any) => typeof v === 'object' && (v.tag === Box || v.tag === Canvas || v.tag === Shader || v.tag === 'div')

  // Something that has its place already, from a row or a column.
  function place(v: any, w: number, h: number, style: Style): void {
    if (plain(v)) return words({ children: v }, w, h, style)
    const { tag, props: p } = v as Node
    if (tag?.craft) return draw(v, w, h, style, true)
    if (tag === host.tags.Sequence) {
      const before = host.frame
      host.frame -= p.from || 0
      if (host.frame >= 0 && host.frame < (p.length ?? Infinity)) for (const c of flat(p.children)) place(c, w, h, style)
      host.frame = before
      return
    }
    host.draw(typeof tag === 'string' ? { tag, props: { ...p, style: { ...p.style, width: w, height: h } } } : v, w, h, style)
  }
  // Draws apart and gives the picture back.
  const spare: OffscreenCanvas[] = []
  function apart(w: number, h: number, set: (c: Ctx) => void, inner: () => void) {
    const wide = Math.max(1, Math.min(4096, Math.ceil(w))),
      high = Math.max(1, Math.min(4096, Math.ceil(h))),
      i = spare.findIndex((c) => c.width === wide && c.height === high)
    const canvas = i < 0 ? new OffscreenCanvas(wide, high) : spare.splice(i, 1)[0],
      next = canvas.getContext('2d') as Ctx,
      before = host.ctx
    next.reset()
    set(next)
    host.into(next)
    try {
      inner()
    } finally {
      host.into(before)
    }
    return canvas
  }
  const done = (c: OffscreenCanvas) => {
    if (spare.length < 6) spare.push(c)
  }
  function draw({ tag, props: p }: Node, W: number, H: number, style: Style, placed = false) {
    const s: Style = p.style ?? {},
      w = placed ? W : units(s.width ?? W, W),
      h = placed ? H : units(s.height ?? H, H)
    if (!(w > 0) || !(h > 0)) return
    const outer = host.ctx
    outer.save()
    const [ox, oy] = [(s.origin?.[0] ?? 0.5) * w, (s.origin?.[1] ?? 0.5) * h],
      turn = Math.PI / 180
    outer.translate(units(s.left ?? 0, W) + ox, units(s.top ?? 0, H) + oy)
    outer.rotate((s.rotate || 0) * turn)
    if (s.skewX || s.skewY) outer.transform(1, Math.tan((s.skewY || 0) * turn), Math.tan((s.skewX || 0) * turn), 1, 0, 0)
    outer.scale((s.scale ?? 1) * (s.scaleX ?? 1), (s.scale ?? 1) * (s.scaleY ?? 1))
    outer.translate(-ox, -oy)
    const alone = s.filter || s.blend
    if (typeof s.filter === 'string' && /url/i.test(s.filter)) fail('A filter cannot load anything.')
    if (!alone) outer.globalAlpha *= s.opacity ?? 1
    const inner = () => {
      const { ctx } = host,
        round = () => {
          ctx.beginPath()
          ctx.roundRect(0, 0, w, h, s.borderRadius || 0)
        }
      if (s.background && tag !== Path) {
        shadow(s)
        round()
        ctx.fillStyle = paint(s.background, w, h)
        ctx.fill()
        calm()
      }
      ctx.save()
      if (s.clipPath) ctx.clip(new Path2D(s.clipPath))
      if (s.overflow === 'hidden') {
        round()
        ctx.clip()
      }
      if (s.shadow && !s.background) shadow(s)
      const pad = inset(s),
        all = { ...style, ...s }
      ctx.translate(pad.x, pad.y)
      const iw = w - 2 * pad.x,
        ih = h - 2 * pad.y
      if (iw > 0 && ih > 0) content(tag, p, iw, ih, all)
      ctx.restore()
      if (s.borderWidth) {
        ctx.beginPath()
        ctx.roundRect(
          s.borderWidth / 2,
          s.borderWidth / 2,
          w - s.borderWidth,
          h - s.borderWidth,
          Math.max(0, (Number(s.borderRadius) || 0) - s.borderWidth / 2),
        )
        ctx.lineWidth = s.borderWidth
        ctx.strokeStyle = paint(s.borderColor ?? '#161616', w, h)
        ctx.stroke()
      }
    }
    try {
      if (!alone) return inner()
      const now = outer.getTransform(),
        layer = apart(host.w, host.h, (c) => c.setTransform(now), inner)
      outer.resetTransform()
      outer.globalAlpha *= s.opacity ?? 1
      if (s.filter) outer.filter = s.filter
      if (s.blend) outer.globalCompositeOperation = s.blend === 'add' ? 'lighter' : s.blend
      outer.drawImage(layer, 0, 0)
      done(layer)
    } finally {
      outer.restore()
    }
  }
  function content(tag: any, p: Record<string, any>, w: number, h: number, style: Style) {
    const { ctx } = host
    // Its own looks do not pass on to what is inside.
    const { background, borderWidth, padding, opacity, filter, blend, left, top, width, height, rotate, scale, shadow: _s, grow, ...on } = style
    if (tag === Text) return words(p, w, h, style)
    if (tag === Path) return drawn(p, w, h, style)
    if (tag === Canvas) {
      if (typeof p.draw !== 'function') fail('Canvas needs draw={(ctx, { w, h, frame }) => …}.')
      const k = Math.min(density(), 4096 / w, 4096 / h)
      const c = apart(
        w * k,
        h * k,
        (c) => c.scale(k, k),
        () => p.draw(host.ctx, { w, h, frame: host.frame, fps: host.film.fps, image: (id: string) => host.images.get(id) }),
      )
      ctx.drawImage(c, 0, 0, w, h)
      return done(c)
    }
    if (tag === Shader) return shader(p, w, h, on)
    if (tag === Row || tag === Column) {
      for (const i of arrange({ tag, props: p }, w, h, on).items) {
        ctx.save()
        ctx.translate(i.x, i.y)
        place(i.v, i.w, i.h, on)
        ctx.restore()
      }
      return
    }
    host.draw(p.children, w, h, on)
  }
  function drawn(p: Record<string, any>, w: number, h: number, style: Style) {
    const { ctx } = host,
      from = clamp(p.from ?? 0),
      to = clamp(p.to ?? 1)
    if (typeof p.d !== 'string') fail('Path needs d="M…".')
    ctx.save()
    if (p.view) ctx.scale(w / p.view[0], h / p.view[1])
    const [vw, vh] = p.view ?? [w, h]
    const whole = new Path2D(p.d),
      fill = p.fill ?? (p.stroke ? undefined : (style.color ?? '#161616'))
    if (fill && fill !== 'none') {
      ctx.fillStyle = paint(fill, vw, vh)
      ctx.fill(whole, p.rule ?? 'nonzero')
    }
    if (p.stroke && to > from) {
      ctx.lineWidth = p.strokeWidth ?? 4
      ctx.lineCap = p.cap ?? 'round'
      ctx.lineJoin = p.join ?? 'round'
      ctx.strokeStyle = paint(p.stroke, vw, vh)
      if (p.dash) {
        ctx.setLineDash([p.dash].flat())
        ctx.lineDashOffset = p.dashShift ?? 0
      }
      ctx.stroke(from > 0 || to < 1 ? new Path2D(paths.write(paths.cut(p.d, from, to))) : whole)
    }
    ctx.restore()
  }

  // Shaders

  let glass: { gl: WebGL2RenderingContext; canvas: OffscreenCanvas; programs: Map<string, WebGLProgram> } | null | undefined
  function start() {
    if (glass !== undefined) return glass
    const canvas = new OffscreenCanvas(1, 1),
      gl = canvas.getContext('webgl2', { antialias: false, depth: false })
    if (!gl) return (glass = null)
    const corner = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, corner)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    return (glass = { gl, canvas, programs: new Map() })
  }
  function program(gl: WebGL2RenderingContext, head: string, code: string) {
    const make = (kind: number, text: string) => {
      const s = gl.createShader(kind)!
      gl.shaderSource(s, text)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const log = gl.getShaderInfoLog(s) ?? '',
          m = /ERROR: \d+:(\d+): (.*)/.exec(log),
          line = m ? Number(m[1]) - head.split('\n').length + 1 : 0
        fail(m && line > 0 ? 'Shader line ' + line + ': ' + m[2] : 'The shader does not compile. ' + (m?.[2] ?? log).slice(0, 200))
      }
      return s
    }
    const made = gl.createProgram()!
    gl.attachShader(
      made,
      make(
        gl.VERTEX_SHADER,
        '#version 300 es\nlayout(location=0) in vec2 at;out vec2 spot;void main(){spot=vec2(at.x*.5+.5,.5-at.y*.5);gl_Position=vec4(at,0.,1.);}',
      ),
    )
    gl.attachShader(made, make(gl.FRAGMENT_SHADER, head + code + '\nvoid main(){vec4 c=clamp(image(spot),0.,1.);result=vec4(c.rgb*c.a,c.a);}'))
    gl.linkProgram(made)
    for (const s of gl.getAttachedShaders(made) ?? []) {
      gl.detachShader(made, s)
      gl.deleteShader(s)
    }
    if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) {
      const error = gl.getProgramInfoLog(made) ?? ''
      gl.deleteProgram(made)
      fail('The shader does not link. ' + error.slice(0, 200))
    }
    return made
  }
  function shader(p: Record<string, any>, w: number, h: number, style: Style) {
    if (typeof p.code !== 'string' || !/\bvec4\s+image\s*\(\s*(in\s+)?vec2\b/.test(p.code)) fail('Shader needs code with vec4 image(vec2 uv).')
    const at = start()
    if (!at) {
      host.plain = true
      return host.draw(p.children, w, h, style)
    }
    const { gl, canvas, programs } = at,
      { ctx } = host
    if (gl.isContextLost()) {
      glass = undefined
      fail('The graphics card stopped this shader. Make it do less work.')
    }
    const k = Math.min(density(), 4096 / w, 4096 / h),
      wide = Math.max(1, Math.round(w * k)),
      high = Math.max(1, Math.round(h * k))
    const given = Object.entries((p.uniforms ?? {}) as Record<string, any>)
    if (given.length > 64) fail('A shader takes 64 uniforms.')
    const values: [string, string, any][] = given.map(([name, v]) => {
      if (!/^[a-zA-Z]\w{0,39}$/.test(name) || /^gl_|__/.test(name)) fail('Use another name than ' + name.slice(0, 40) + ' for this uniform.')
      if (typeof v === 'boolean') return [name, 'bool', v ? 1 : 0]
      if (typeof v === 'number') return [name, 'float', v]
      if (typeof v === 'string' && host.images.has(v)) return [name, 'sampler2D', host.images.get(v)]
      const c = typeof v === 'string' && channels(v)
      if (c) return [name, v.length > 7 ? 'vec4' : 'vec3', c.slice(0, v.length > 7 ? 4 : 3).map((n) => n / 255)]
      if (Array.isArray(v) && v.length > 1 && v.length <= 256 && v.every((n) => typeof n === 'number'))
        return [name, v.length < 5 ? 'vec' + v.length : 'float', v]
      return fail('The uniform ' + name + ' takes a number, a color, a list of numbers or a picture input.')
    })
    if (some(p.children)) {
      const inner = apart(
        w * k,
        h * k,
        (c) => c.scale(k, k),
        () => host.draw(p.children, w, h, style),
      )
      values.push(['source', 'sampler2D', inner])
    }
    const head =
      '#version 300 es\nprecision highp float;precision highp int;in vec2 spot;out vec4 result;uniform vec2 size;uniform float frame,time;\n' +
      values.map(([n, kind, v]) => 'uniform ' + kind + ' ' + n + (kind === 'float' && Array.isArray(v) ? '[' + v.length + ']' : '') + ';').join('') +
      '\n'
    const key = head + p.code
    let made = programs.get(key)
    if (!made) {
      if (programs.size > 11) {
        const [old, gone] = programs.entries().next().value!
        gl.deleteProgram(gone)
        programs.delete(old)
      }
      programs.set(key, (made = program(gl, head, p.code)))
    }
    if (canvas.width !== wide) canvas.width = wide
    if (canvas.height !== high) canvas.height = high
    gl.viewport(0, 0, wide, high)
    gl.useProgram(made)
    const spot = (n: string) => gl.getUniformLocation(made!, n)
    gl.uniform2f(spot('size'), w, h)
    gl.uniform1f(spot('frame'), host.frame)
    gl.uniform1f(spot('time'), host.frame / host.film.fps)
    const held: WebGLTexture[] = []
    for (const [name, kind, v] of values) {
      const u = spot(name)
      if (kind === 'sampler2D') {
        // Through a canvas, so the colors arrive without their opacity in them.
        let from = v as OffscreenCanvas
        if (!(v instanceof OffscreenCanvas))
          from = apart(
            v.width,
            v.height,
            () => {},
            () => host.ctx.drawImage(v, 0, 0),
          )
        const t = gl.createTexture()!
        gl.activeTexture(gl.TEXTURE0 + held.length)
        gl.bindTexture(gl.TEXTURE_2D, t)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from)
        for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, q, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.uniform1i(u, held.length)
        held.push(t)
        done(from)
      } else if (kind === 'bool') gl.uniform1i(u, v)
      else if (kind === 'float') Array.isArray(v) ? gl.uniform1fv(u, v) : gl.uniform1f(u, v)
      else if (kind === 'vec2') gl.uniform2fv(u, v)
      else if (kind === 'vec3') gl.uniform3fv(u, v)
      else gl.uniform4fv(u, v)
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    held.forEach((t) => gl.deleteTexture(t))
    ctx.drawImage(canvas, 0, 0, w, h)
  }

  return {
    names: {
      Box,
      Row,
      Column,
      Text,
      Path,
      Canvas,
      Shader,
      gradient,
      noise,
      springAt,
      mix,
      clamp,
      loop,
      pingpong,
      measureText: (text: string, style: Style = {}, width = Infinity) => {
        host.ctx.save()
        const { lines, w, h } = wrap([{ text: String(text), style }], width)
        host.ctx.restore()
        return { w, h, lines: lines.length }
      },
      pathLength: (d: string) => paths.length(d),
      pathPoint: (d: string, t: number) => paths.pointAt(d, clamp(t)),
      pathPart: (d: string, from: number, to: number) => paths.write(paths.cut(d, clamp(from), clamp(to))),
      morphPath: (a: string, b: string, t: number) => paths.morph(a, b, clamp(t)),
    },
    begin(h: Host) {
      host = h
    },
    draw,
  }
}
