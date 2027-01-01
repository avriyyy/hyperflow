import { fragment, tones, vertex, type Tone } from './shader'

// One WebGL canvas paints the texture for every place that shows it, one after
// the other, so a page with ten of them still asks for a single context.
export type Surface = {
  canvas: HTMLCanvasElement
  tone: Tone
  seed: number
  zoom: number
  // Cuts the texture into a shape. It is asked for on every frame.
  shape?: (ctx: CanvasRenderingContext2D, w: number, h: number, cloth: () => void) => void
  // What the shape depends on. It is cut again when this changes.
  pose?: () => unknown
  // Moves only while the pointer is on it.
  calm?: boolean
}
type Live = Surface & { cloth?: HTMLCanvasElement; ctx: CanvasRenderingContext2D; seen: boolean; was?: unknown; done?: boolean; clock?: number; touch: [number, number, number]; aim: [number, number, number] }

const rgb = (v: string) => [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255)
let gl: WebGLRenderingContext | null = null
let sheet: HTMLCanvasElement
let at: Record<string, WebGLUniformLocation | null>
let tried = false
// How fine the texture is and how often it is woven again. A slow computer
// goes down this list until the page moves freely, at the end it stands still.
const levels = [
  [1, 30],
  [0.8, 24],
  [0.62, 20],
  [0.5, 15],
  [0.7, 0],
]
let level = 0
let pace = 16
let since = 0
// The texture has its own clock, so it goes on where it rested.
let time = 0
const surfaces = new Set<Live>()
// A film comes first. Weaving takes the graphics card so long that the film
// would skip a picture every time, so the texture rests while one runs.
const films = typeof document === 'undefined' ? [] : document.getElementsByTagName('video')
const often = () => {
  return [...films].some((v) => !v.paused) ? 0 : levels[level][1]
}

function start() {
  if (tried) return !!gl
  tried = true
  sheet = document.createElement('canvas')
  gl = sheet.getContext('webgl', { antialias: false, depth: false, alpha: false, powerPreference: 'low-power' })
  if (!gl) return false
  const g = gl
  if (!g.getExtension('OES_standard_derivatives')) {
    gl = null
    return false
  }
  const program = g.createProgram()!
  for (const [type, code] of [
    [g.VERTEX_SHADER, vertex],
    [g.FRAGMENT_SHADER, fragment],
  ] as const) {
    const s = g.createShader(type)!
    g.shaderSource(s, code)
    g.compileShader(s)
    g.attachShader(program, s)
  }
  g.linkProgram(program)
  if (!g.getProgramParameter(program, g.LINK_STATUS)) {
    gl = null
    return false
  }
  g.useProgram(program)
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer())
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW)
  g.enableVertexAttribArray(0)
  g.vertexAttribPointer(g.getAttribLocation(program, 'p'), 2, g.FLOAT, false, 0, 0)
  at = Object.fromEntries(
    ['size', 'time', 'seed', 'zoom', 'a', 'b', 'c', 'd', 'touch'].map((n) => [n, g.getUniformLocation(program, n)]),
  )
  sheet.addEventListener('webglcontextlost', () => (gl = null))
  return true
}

// The still pictures of the same texture, for browsers without WebGL.
const stills: Partial<Record<Tone, HTMLImageElement>> = {}
function still(tone: Tone) {
  if (!stills[tone]) {
    const img = new Image()
    img.onload = () => surfaces.forEach((s) => s.tone === tone && paint(s, 0))
    img.src = '/flow/' + tone + '.webp'
    stills[tone] = img
  }
  return stills[tone]!
}

function weave(s: Live, w: number, h: number, now: number) {
  const g = gl!
  const k = s.shape ? Math.min(1, 1200 / w) * levels[level][0] : 1
  const x = Math.max(2, Math.round(w * k)),
    y = Math.max(2, Math.round(h * k))
  if (sheet.width !== x || sheet.height !== y) {
    sheet.width = x
    sheet.height = y
  }
  g.viewport(0, 0, x, y)
  g.uniform2f(at.size, x, y)
  g.uniform1f(at.time, now / 1000 + 12)
  g.uniform1f(at.seed, s.seed)
  g.uniform1f(at.zoom, s.zoom)
  g.uniform3f(at.touch, ...s.touch)
  tones[s.tone].forEach((v, i) => g.uniform3f(at['abcd'[i]], ...(rgb(v) as [number, number, number])))
  g.drawArrays(g.TRIANGLES, 0, 3)
}
function paint(s: Live, now: number, fresh = true) {
  const { canvas, ctx } = s
  // A shape needs its sharp edge, a full field does not.
  const dpr = s.shape ? Math.min(devicePixelRatio || 1, 2, 2200 / canvas.clientWidth) : Math.min(devicePixelRatio || 1, 1.25)
  // A full field is woven at its own size and stretched by the page.
  const k = s.shape ? dpr : Math.min(dpr, 1200 / canvas.clientWidth) * levels[level][0]
  const w = Math.round(canvas.clientWidth * k),
    h = Math.round(canvas.clientHeight * k)
  if (!w || !h) return
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const cloth = () => {
    if (gl && s.shape) {
      // A shape moves on every frame, its texture only when it is due.
      if (!s.cloth || fresh) {
        s.cloth ??= document.createElement('canvas')
        weave(s, w, h, now)
        if (s.cloth.width !== sheet.width) s.cloth.width = sheet.width
        if (s.cloth.height !== sheet.height) s.cloth.height = sheet.height
        s.cloth.getContext('2d')!.drawImage(sheet, 0, 0)
      }
      ctx.drawImage(s.cloth, 0, 0, w, h)
      return
    }
    if (gl) {
      weave(s, w, h, now)
      ctx.drawImage(sheet, 0, 0, w, h)
      return
    }
    const img = still(s.tone)
    if (!img.complete || !img.naturalWidth) return
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight)
    ctx.drawImage(img, (w - img.naturalWidth * k) / 2, (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k)
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  if (s.shape) {
    ctx.clearRect(0, 0, w, h)
    s.shape(ctx, w, h, cloth)
  } else cloth()
  canvas.dataset.ready = 'true'
}

let ticking = 0
let last = 0
let woven = 0
function tick(now: number) {
  ticking = 0
  const gap = now - last
  last = now
  const rate = often()
  const due = rate > 0 && now - woven >= 1000 / rate - 4
  if (due) {
    time += Math.min(now - woven, 100)
    woven = now
  }
  for (const s of surfaces) {
    if (!s.seen) continue
    const pose = s.pose?.()
    const moved = pose !== s.was
    s.was = pose
    if (due) for (const i of [0, 1, 2] as const) s.touch[i] += (s.aim[i] - s.touch[i]) * (i === 2 ? 0.06 : 0.12)
    // One that is calm keeps its own clock, so it goes on where it stopped.
    const rests = s.calm && s.touch[2] < 0.02 && s.done
    if (s.calm && !rests) s.clock = (s.clock ?? 0) + (due ? 1000 / rate : 0)
    if ((due && !rests) || moved || !s.done) paint(s, s.clock ?? time, due && !rests)
    s.done = true
  }
  // A tab that was away does not count as slow.
  if (rate && gap < 400) {
    pace += (gap - pace) * 0.06
    since = pace > (level > 2 ? 40 : 21) ? since + 1 : 0
    if (since > 24) {
      since = 0
      pace = 16
      level++
      // The frame it stops at should be a good one.
      if (!levels[level][1]) for (const s of surfaces) if (s.seen) paint(s, time)
    }
  }
  run()
}
function run() {
  if (ticking || document.hidden) return

  // Standing still, only shapes that move have to be painted again.
  if ([...surfaces].some((s) => s.seen && (levels[level][1] || s.shape))) ticking = requestAnimationFrame(tick)
}

let watching = false
function watch() {
  if (watching) return
  watching = true
  document.addEventListener('visibilitychange', run)
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return
      for (const s of surfaces) {
        if (!s.seen) continue
        const r = s.canvas.getBoundingClientRect()
        const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom
        if (inside) {
          s.aim[0] = (e.clientX - r.left) / r.width
          s.aim[1] = 1 - (e.clientY - r.top) / r.height
        }
        s.aim[2] = inside ? 1 : 0
      }
    },
    { passive: true },
  )
}

export function addSurface(surface: Surface) {
  const ctx = surface.canvas.getContext('2d')
  if (!ctx) return () => {}
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  // Without WebGL the picture behind the canvas is the texture already.
  if (!start() && !surface.shape) return () => {}
  const s: Live = Object.assign(surface, {
    ctx,
    seen: false,
    touch: [0.5, 0.5, 0] as [number, number, number],
    aim: [0.5, 0.5, 0] as [number, number, number],
  })
  surfaces.add(s)
  const once = () => paint(s, time)
  const resize = new ResizeObserver(() => (calm || !often()) && once())
  resize.observe(s.canvas)
  if (calm) {
    once()
    return () => {
      resize.disconnect()
      surfaces.delete(s)
    }
  }
  watch()
  const look = new IntersectionObserver(
    ([e]) => {
      s.seen = e.isIntersecting
      if (s.seen && !often()) once()
      run()
    },
    { rootMargin: '80px' },
  )
  look.observe(s.canvas)
  return () => {
    look.disconnect()
    resize.disconnect()
    surfaces.delete(s)
  }
}
