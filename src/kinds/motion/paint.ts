import { gradientOf, type Paint, type Part } from './shapes'

export type Ctx = CanvasRenderingContext2D
const known = new Map<string, Path2D>()
export function pathOf(d: string) {
  let p = known.get(d)
  if (!p) {
    if (known.size > 400) known.clear()
    known.set(d, (p = new Path2D(d)))
  }
  return p
}
function styles(ctx: Ctx, p: Paint): (string | CanvasGradient)[] {
  if (typeof p === 'string') return [p]
  const { base, line, spots } = gradientOf(p)
  const fill = (g: CanvasGradient, stops: [number, string][]) => {
    for (const [at, c] of stops) g.addColorStop(at, c)
    return g
  }
  return [
    ...(base ? [base] : []),
    ...(line ? [fill(ctx.createLinearGradient(line.from[0], line.from[1], line.to[0], line.to[1]), line.stops)] : []),
    ...spots.map((s) => fill(ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r), s.stops)),
  ]
}
const away = 16000
export function paint(ctx: Ctx, p: Part) {
  const { w, h, x, y } = p
  ctx.save()
  ctx.globalAlpha *= p.alpha ?? 1
  if (p.m) ctx.transform(p.m[0], p.m[1], p.m[2], p.m[3], p.m[4], p.m[5])
  if (p.clip) {
    ctx.beginPath()
    ctx.rect(p.clip[0], p.clip[1], p.clip[2], p.clip[3])
    ctx.clip()
  }
  let fills = p.color === 'none' ? [] : styles(ctx, p.color)
  if (p.blur) {
    // The shadow of something far outside is a blur that every browser has.
    const t = ctx.getTransform(),
      scale = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c))
    ctx.shadowColor = typeof p.color === 'string' ? p.color : p.color.colors[0].color
    ctx.shadowBlur = p.blur * scale
    ctx.shadowOffsetX = away
    ctx.setTransform(t.a, t.b, t.c, t.d, t.e - away, t.f)
    fills = ['#000000']
  }
  if (p.text) ctx.font = (p.italic ? 'italic ' : '') + p.weight + ' ' + p.size + 'px ' + p.font
  const stroke = () => {
    const s = p.stroke
    if (!s || p.blur) return
    ctx.lineWidth = s.width * (p.text ? 2 : 1)
    ctx.lineJoin = s.round || p.text ? 'round' : 'miter'
    ctx.lineCap = s.round ? 'round' : 'butt'
    if (s.dash) {
      ctx.setLineDash(s.dash)
      ctx.lineDashOffset = s.shift ?? 0
    }
    for (const style of styles(ctx, s.paint)) {
      ctx.strokeStyle = style
      if (p.text) ctx.strokeText(p.text, x, y)
      else if (p.d) ctx.stroke(pathOf(p.d))
    }
  }
  if (p.text) stroke()
  for (const style of fills) {
    ctx.fillStyle = style
    if (p.text) {
      ctx.fillText(p.text, x, y)
      if (p.underline || p.strike) ctx.fillRect(x, y + h * (p.strike ? -0.3 : 0.08), w, h * 0.05)
    } else if (p.d) ctx.fill(pathOf(p.d))
    else {
      ctx.beginPath()
      if (p.ellipse) ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, ((p.rotate ?? 0) * Math.PI) / 180, 0, Math.PI * 2)
      else ctx.roundRect(x, y, w, h, p.radius ?? 0)
      ctx.fill()
    }
  }
  if (!p.text) stroke()
  ctx.restore()
}
