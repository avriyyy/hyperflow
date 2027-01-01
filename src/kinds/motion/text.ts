import { readable } from '../../work/brand'
import type { DrawTools } from '../../work/kind'
import { clamp, easing, number, type View } from './timeline'
import { paths } from './paths'
import { fillOf, ink, type Part } from './shapes'
import type { Property } from './schema'
import { enterPack, loopMotion, textPack, type TextMotion } from './text-pack'

export function hash(...seed: (string | number)[]) {
  let h = 2166136261
  for (const c of seed.join('/')) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
const singles = ['typewriter', 'scramble', 'tracking']
// What a line, word or letter is counted by when the layer does not say it.
export const unitOf = (l: View['l']) =>
  l.by ??
  ([l.enter, l.leave].some((a) => singles.includes(a ?? '')) || ['wave', 'hop', 'shimmer', 'shake'].includes(l.loop ?? '')
    ? 'letter'
    : [l.enter, l.leave].includes('count')
      ? 'word'
      : 'line')
export const delayOf = (l: View['l'], fps: number) =>
  l.stagger ?? (l.enter === 'tracking' || l.enter === 'count' ? 0 : l.enter === 'typewriter' || l.enter === 'scramble' ? 2 : Math.round(0.06 * fps))
export const enterOf = (l: View['l'], fps: number) => l.enterLength ?? fps * (l.enter === 'count' ? 1.5 : 0.45)
export const leaveOf = (l: View['l'], fps: number) => l.leaveLength ?? fps * 0.25

type Letter = Part & { index: number; mark?: string; line: number; word: number }
type Row = { width: number; height: number; size: number; items: Letter[] }
// A letter changes into others that are about as wide, so words keep their shape.
const glyphs = ['ijlft1I', 'abcdeghknopqsuvxyz', 'ABCDEFGHKLNPRSTUVXYZ', '0123456789']
const wild = (c: string, seed: number) => {
  const set = glyphs.find((g) => g.includes(c)) ?? glyphs[1]
  return set[Math.floor(seed * set.length)]
}
// A number on its way up from zero, written the way it was typed.
function counted(text: string, t: number) {
  return text.replace(/\d[\d.,]*\d|\d/g, (s) => {
    const mark = s.match(/[.,](?=\d{1,2}$)/)?.[0],
      decimals = mark ? s.length - s.lastIndexOf(mark) - 1 : 0,
      goal = Number(mark ? s.slice(0, s.lastIndexOf(mark)).replace(/[.,]/g, '') + '.' + s.slice(-decimals) : s.replace(/[.,]/g, ''))
    const [whole, rest] = (goal * t).toFixed(decimals).split('.')
    const group = s.replace(mark ? /[.,]\d{1,2}$/ : /$^/, '').match(/[.,]/)?.[0]
    return (group ? whole.replace(/\B(?=(\d{3})+$)/g, group) : whole) + (rest ? mark + rest : '')
  })
}
export function textParts(v: View, film: { fps: number; background?: string }, tools: DrawTools): Part[] {
  const { l, w, h, frame, remaining } = v,
    { fps } = film,
    get = (name: Property) => number(l, name, frame),
    by = unitOf(l),
    tracking = get('tracking'),
    high = get('lineHeight') / 1.15,
    loop = l.loop && l.loop !== 'none' && (l.loopSpeed ?? 1) > 0 ? l.loop : undefined
  const own = get('size'),
    keyed = !!l.keys?.size?.length
  const loose = by === 'letter' || !!tracking || !!l.textPath || loop === 'shimmer'
  function lay(zoom: number) {
    const lines: Row[] = []
    const newline = () => {
      const row: Row = { width: 0, height: 0, size: 0, items: [] }
      lines.push(row)
      return row
    }
    let row = newline(),
      index = 0, wordIndex = 0, rowWords = 0
    for (const r of l.runs!) {
      const size = (keyed ? own : (r.size ?? own)) * zoom
      const look = {
        family: r.font ?? l.font ?? 'Arial',
        size,
        weight: (r.bold ?? l.bold) ? 700 : 400,
        italic: r.italic,
        tracking: tracking * zoom || undefined,
      }
      const font = tools.font(look)
      for (const word of r.text.split(/(\n|[^\S\n]+)/u)) {
        if (!word) continue
        if (word === '\n') {
          row = newline()
          rowWords = 0
          continue
        }
        const width = tools.measure(word, look)
        if (row.width && word.trim() && !l.textPath && (row.width + width > w || (l.maxWords && rowWords >= l.maxWords))) {
          row = newline()
          rowWords = 0
        }
        if (row.width === 0 && !word.trim()) continue
        const letters = loose ? [...word] : [word]
        for (const text of letters) {
          const width = tools.measure(text, look)
          if (text.trim())
            row.items.push({
              text,
              x: row.width,
              y: 0,
              w: width,
              h: size,
              color: r.color ?? '',
              mark: r.mark,
              font: font.family,
              weight: font.weight,
              size,
              italic: r.italic,
              underline: r.underline,
              strike: r.strike,
              line: lines.length - 1,
              word: wordIndex,
              index: by === 'line' ? lines.length - 1 : by === 'letter' ? index++ : index,
            })
          row.width += width
        }
        if (word.trim()) {
          if (by === 'word') index++
          wordIndex++
          rowWords++
        }
        row.height = Math.max(row.height, size * 1.15 * high)
        row.size = Math.max(row.size, size)
      }
    }
    const empty = (l.size || 64) * zoom * high
    for (const line of lines) line.height ||= empty
    return {
      lines,
      wordCount: wordIndex,
      count: by === 'line' ? lines.length : index,
      width: Math.max(...lines.map((r) => r.width)),
      height: lines.reduce((n, r) => n + r.height, 0),
    }
  }
  let made = lay(1)
  if (made.width && (l.fitText || (l.maxWords && (made.width > w || made.height > h)))) {
    let low = 0.02,
      top = l.fitText ? Math.max(0.03, Math.min(40, 2000 / own)) : 1
    for (let i = 0; i < 14; i++) {
      const middle = (low + top) / 2,
        now = lay(middle)
      if (now.width <= w + 0.01 && now.height <= h + 0.01) low = middle
      else top = middle
    }
    made = lay(low)
  }
  const { lines, count } = made
  const spoken = l.karaoke ? Math.min(made.wordCount - 1, Math.floor(frame * made.wordCount / Math.max(1, frame + remaining + 1))) : -1
  const top = l.valign === 'middle' ? (h - made.height) / 2 : l.valign === 'bottom' ? h - made.height : 0
  const side = (width: number) => (l.align === 'center' ? (w - width) / 2 : l.align === 'right' ? w - width : 0)
  const block = { x: side(made.width), y: top, w: made.width, h: made.height }
  const enter = l.enter === 'none' ? undefined : l.enter,
    leave = l.leave === 'none' ? undefined : l.leave,
    delay = delayOf(l, fps),
    moving = !!(enter || leave || loop),
    fill = fillOf(l, get, block.x, block.y, block.w, block.h),
    strokeWidth = get('strokeWidth')
  const seconds = (frame / fps) * (l.loopSpeed ?? 1)
  let y = top
  for (const line of lines) {
    const x = side(line.width)
    for (const p of line.items) {
      p.x += x
      // Old films keep their baseline: 0.8 of a line of 1.15.
      p.y = y + line.height * 0.8 - (line.height - line.height / high) * 0.3
    }
    y += line.height
  }
  type Unit = { x: number; right: number; y: number; h: number; line: number }
  const units = new Map<number, Unit>()
  for (const line of lines)
    for (const p of line.items) {
      const u = units.get(p.index)
      if (u) {
        u.x = Math.min(u.x, p.x)
        u.right = Math.max(u.right, p.x + p.w)
        u.h = Math.max(u.h, p.h)
      } else units.set(p.index, { x: p.x, right: p.x + p.w, y: p.y, h: p.h, line: p.line })
    }
  const rank = new Map<number, number>()
  if (l.staggerOrder && l.staggerOrder !== 'start') {
    const sort = (i: number) => l.staggerOrder === 'center' ? Math.abs(i - (count - 1) / 2) : l.staggerOrder === 'random' ? hash(l.seed ?? 0, i) : -i
    ;[...units.keys()].sort((a,b) => sort(a) - sort(b)).forEach((index, order) => rank.set(index, order))
  }
  const result: Part[] = []
  const shade = () => {
    let a = 1
    if (enter && enter !== 'highlight') a *= easing(clamp(frame / enterOf(l, fps)), 'out')
    if (leave && leave !== 'highlight') a *= easing(clamp(remaining / leaveOf(l, fps)), 'out')
    return a
  }
  const pad = get('padding')
  if (l.background && made.width && !l.textPath)
    result.push({
      x: block.x - pad,
      y: block.y - pad,
      w: block.w + 2 * pad,
      h: block.h + 2 * pad,
      color: l.background,
      radius: Math.min(get('radius'), block.h / 2 + pad, block.w / 2 + pad),
      alpha: shade(),
    })
  const states = new Map<number, ReturnType<typeof state>>()
  function state(u: Unit, index: number) {
    const s: TextMotion = { cropX: 1, cropY: 1, alpha: 1, dx: 0, dy: 0, sx: 1, sy: 1, turn: 0, blur: 0, wild: 1, count: 1, sweep: 1, clip: false }
    const middle = block.x + block.w / 2,
      size = u.h
    const order = rank.get(index) ?? index
    for (const [a, t, length, out] of [
      [enter, frame - delay * order, enterOf(l, fps), false],
      [leave, remaining - delay * (count - 1 - order), leaveOf(l, fps), true],
    ] as const) {
      if (!a) continue
      const q = length ? clamp(t / length) : t >= 0 ? 1 : 0,
        e = easing(q, 'out')
      if (a === 'typewriter') s.alpha *= t >= 0 ? 1 : 0
      else if (a === 'count') s.count = Math.min(s.count, out ? 1 : e)
      else if (a === 'highlight') s.sweep = Math.min(s.sweep, e)
      else if (a === 'scramble') {
        s.alpha *= t > -4 * delay || !delay ? 1 : 0
        s.wild = Math.min(s.wild, q)
      } else if (a === 'mask') {
        s.clip = true
        s.dy += size * 1.15 * (1 - e) * (out ? -1 : 1)
        s.alpha *= q > 0 ? 1 : 0
      } else if (Object.hasOwn(textPack, a)) {
        enterPack(s, a as keyof typeof textPack, q, e, size, (u.x + u.right) / 2 - middle, out, hash(l.seed ?? 0, frame, index))
      } else {
        s.alpha *= a === 'pop' || a === 'bounce' || a === 'flip' ? clamp(q * 4) : e
        if (a === 'rise') s.dy += size * 0.4 * (1 - e)
        if (a === 'drop') s.dy -= size * 0.6 * (1 - e)
        if (a === 'slide') s.dx -= size * 0.5 * (1 - e)
        if (a === 'zoom') s.sx = s.sy = s.sx * (1.6 - 0.6 * e)
        if (a === 'pop') s.sx = s.sy = s.sx * Math.max(0.001, easing(q, 'back'))
        if (a === 'bounce') s.dy -= size * 1.1 * (1 - easing(q, 'bounce'))
        if (a === 'blur') s.blur += size * 0.35 * (1 - e)
        if (a === 'flip') s.sy *= Math.max(0.001, Math.sin((e * Math.PI) / 2))
        if (a === 'tracking') s.dx += ((u.x + u.right) / 2 - middle) * 0.7 * (1 - e)
      }
    }
    if (loop) {
      loopMotion(s, loop, seconds * .8 - index * .08, size, (u.x + u.right) / 2 - middle)
      const wave = (speed: number, step: number) => Math.sin(2 * Math.PI * (seconds * speed - index * step))
      if (loop === 'wave') s.dy += wave(0.8, 0.09) * size * 0.1
      if (loop === 'hop') s.dy -= Math.abs(wave(0.6, 0.06)) * size * 0.2
      if (loop === 'pulse') s.sx = s.sy = s.sx * (1 + 0.04 * wave(0.8, 0.05))
      if (loop === 'swing') s.turn += 4 * wave(0.5, 0.08)
      if (loop === 'shake') {
        const step = Math.floor(seconds * 15)
        s.dx += (hash('x', step, index) - 0.5) * size * 0.07
        s.dy += (hash('y', step, index) - 0.5) * size * 0.07
      }
    }
    return s
  }
  const bright = l.highlight ?? (loop === 'shimmer' ? '#ffffff' : '#ffe45c')
  const decoration = [enter, leave].find((a) => a === 'underlineDraw' || a === 'circleDraw')
  if (decoration)
    for (const [index, u] of units) {
      const s = state(u, index)
      states.set(index, s)
      if (s.sweep <= 0) continue
      const x = u.x, y = u.y, w = u.right - x, h = u.h
      const d = decoration === 'underlineDraw'
        ? `M${x} ${y + h * .12}q${w * .47} ${h * .21} ${w} ${h * .03}`
        : `M${x + w * .78} ${y - h * .89}C${x - w * .23} ${y - h * 1.2} ${x - w * .17} ${y + h * .39} ${x + w * .55} ${y + h * .24}S${x + w * 1.3} ${y - h} ${x + w * .5} ${y - h * .94}`
      result.push({ x: 0, y: 0, w: 0, h: 0, d: paths.write(paths.cut(d, 0, s.sweep)), color: 'none', stroke: { paint: bright, width: Math.max(1, h * .045), round: true } })
    }
  if (enter === 'highlight' || leave === 'highlight')
    for (const [index, u] of units) {
      const s = state(u, index)
      states.set(index, s)
      if (s.sweep > 0)
        result.push({
          x: u.x - u.h * 0.08,
          y: u.y - u.h * 0.88,
          w: (u.right - u.x + u.h * 0.16) * s.sweep,
          h: u.h * 1.14,
          color: bright,
          radius: u.h * 0.06,
        })
    }
  const marked = new Map<number, number>()
  if (l.emphasis && !l.textPath) {
    const word = (l.emphasisWord ?? 1) - 1
    for (const [lineIndex, line] of lines.entries()) {
      const selected = line.items.filter((p) => p.word === word)
      if (!selected.length) continue
      const x = selected[0].x, y = selected[0].y, h = Math.max(...selected.map((p) => p.h))
      const last = selected.at(-1)!, width = last.x + last.w - x
      const progress = easing(clamp(frame / (fps * .42)), 'out')
      if (!progress) continue
      if (l.emphasis === 'mark') {
        const left = x - h * .08, span = (width + h * .16) * progress
        result.push({ x: left, y: y - h * .83, w: span, h, color: bright, radius: h * .06 })
        marked.set(lineIndex, left + span)
        continue
      }
      const d = l.emphasis === 'underline'
        ? `M${x} ${y + h * .12}q${width * .45} ${h * .17} ${width} ${h * .02}`
        : `M${x+width*.8} ${y-h*.9}C${x-width*.4} ${y-h*1.14} ${x-width*.3} ${y+h*.35} ${x+width*.58} ${y+h*.22}S${x+width*1.3} ${y-h} ${x+width*.48} ${y-h*.95}`
      result.push({ x: 0, y: 0, w: 0, h: 0, d: paths.write(paths.cut(d, 0, progress)), color: 'none', stroke: { paint: readable(bright, l.background ?? film.background ?? '#ffffff', 3), width: Math.max(1, h * .05), round: true } })
    }
  }
  const along = l.textPath && { d: l.textPath, length: paths.length(l.textPath) }
  for (const line of lines)
    for (const { index, mark, word, line: lineIndex, ...p } of line.items) {
      const u = units.get(index)!
      const markEdge = marked.get(lineIndex)
      if (word === spoken) p.color = bright
      else if (markEdge !== undefined && word === (l.emphasisWord ?? 1) - 1 && p.x + p.w / 2 < markEdge)
        p.color = readable((typeof p.color === 'string' && p.color) || l.color || ink, bright)
      else if (!p.color) p.color = fill
      p.alpha = 1
      const list: Part[] = [p]
      if (strokeWidth) p.stroke = { paint: l.strokeColor ?? ink, width: strokeWidth, round: true }
      if (mark) list.unshift({ x: p.x, y: p.y - p.h * 0.86, w: p.w, h: p.h, color: mark })
      let m: number[] | undefined
      if (moving) {
        let s = states.get(index)
        if (!s) states.set(index, (s = state(u, index)))
        if (s.alpha <= 0) continue
        for (const q of list) q.alpha = s.alpha
        if (s.blur > 0.2) p.blur = s.blur
        if (s.count !== 1 || s.wild < 1) {
          const before = p.text!
          p.text =
            s.count !== 1
              ? counted(before, s.count)
              : [...before]
                  .map((c, i) => (hash(c, i, index, Math.floor(frame / 2)) > s.wild ? wild(c, hash(index, i, Math.floor(frame / 2))) : c))
                  .join('')
          p.x += (p.w - tools.measure(p.text, { family: p.font!, size: p.size!, weight: p.weight!, italic: p.italic })) / 2
        }
        const plain = s.sx === 1 && s.sy === 1 && !s.turn
        if (s.clip) for (const q of list) q.clip = [u.x - u.h, u.y - u.h * 0.95, u.right - u.x + 2 * u.h, u.h * 1.25]
        if (s.cropX < 1 || s.cropY < 1) {
          const width = u.right - u.x + u.h * .18
          for (const q of list) q.clip = [u.x - u.h * .09 + width * (1 - s.cropX) / 2, u.y - u.h * (.33 + .66 * s.cropY), width * s.cropX, u.h * 1.32 * s.cropY]
        }
        if (plain) {
          for (const q of list) {
            q.x += s.dx
            q.y += s.dy
          }
        } else {
          const a = (s.turn * Math.PI) / 180,
            cx = (u.x + u.right) / 2,
            cy = u.y - u.h * 0.35
          const [ma, mb, mc, md] = [Math.cos(a) * s.sx, Math.sin(a) * s.sx, -Math.sin(a) * s.sy, Math.cos(a) * s.sy]
          m = [ma, mb, mc, md, cx + s.dx - ma * cx - mc * cy, cy + s.dy - mb * cx - md * cy]
        }
        if (loop === 'shimmer') {
          const place = ((seconds * 0.6) % 1) * 1.8 - 0.4,
            near = clamp(1 - Math.abs((p.x + p.w / 2 - block.x) / Math.max(1, block.w) - place) / 0.18)
          if (near > 0) list.push({ ...p, stroke: undefined, color: bright, alpha: p.alpha! * near })
        }
      }
      if (along) {
        const middle =
          p.x +
          p.w / 2 +
          (l.align === 'center' ? (along.length - w) / 2 : l.align === 'right' ? along.length - w : 0) +
          get('pathShift') * along.length
        if (middle < 0 || middle > along.length) continue
        const spot = paths.pointAt(along.d, middle / along.length),
          a = (spot.angle * Math.PI) / 180,
          cos = Math.cos(a),
          sin = Math.sin(a),
          cx = p.x + p.w / 2,
          base = u.y
        const place = [cos, sin, -sin, cos, spot.x - cos * cx + sin * base, spot.y - sin * cx - cos * base]
        m = m
          ? [
              place[0] * m[0] + place[2] * m[1],
              place[1] * m[0] + place[3] * m[1],
              place[0] * m[2] + place[2] * m[3],
              place[1] * m[2] + place[3] * m[3],
              place[0] * m[4] + place[2] * m[5] + place[4],
              place[1] * m[4] + place[3] * m[5] + place[5],
            ]
          : place
      }
      if (m) for (const q of list) q.m = m
      result.push(...list)
    }
  return result
}
