import { deflateSync } from 'fflate'
import { familyOf, googleFont } from './fonts'
import type { LetterFont } from './glyphs'
import { writeMessage, writeSchema, type Message } from './kiwi'
import { parentOf } from './gestures'
import { schema, schemaVersion, thinStyles } from './figma-schema'
import type { Graphic, Paint, Placement, Shade, Token } from './model'
import {
  corners,
  glassy,
  insets,
  linearLine,
  oneLine,
  shadowsOf,
} from './paint'
import { isRich, lookOf, segments, type Look } from './rich-text'
import { fontOf, strokeOf, textLayout, type Type } from './text-layout'
import { curveBounds, type Curve, type DrawingPart, type Ink } from './svg-shapes'

// Writes layers the way Figma puts its own on the clipboard, so a paste there
// gives frames, auto layout, text and vectors instead of a flat picture.

export type Drawing =
  | { shapes: DrawingPart[] }
  | { bytes: Uint8Array; hash: Uint8Array; w: number; h: number }
export type CopySource = {
  // The copied layers with everything inside them, in page order.
  items: Placement[]
  tokens: Token[]
  title: (i: Placement) => string
  drawing: (i: Placement) => Drawing | undefined
  type: Type
  letters: (g: Look) => LetterFont | undefined
}
type XY = { x: number; y: number }
type Matrix = [number, number, number, number, number, number]
const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]
function inverse([a, b, c, d, e, f]: Matrix): Matrix {
  const k = a * d - b * c || 1
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]
}
const matrix = ([a, b, c, d, e, f]: Matrix) => ({
  m00: a, m01: c, m02: e, m10: b, m11: d, m12: f,
})
const guid = (localID: number, sessionID = 1) => ({ sessionID, localID })
type Guid = ReturnType<typeof guid>
const color = (hex: string) => {
  const part = (k: number) => parseInt(hex.slice(k, k + 2), 16) / 255 || 0
  return { r: part(1), g: part(3), b: part(5), a: hex.length > 7 ? part(7) : 1 }
}
// Positions sort as text. Every one here has the same length.
const digits = 94
const position = (k: number, count: number) => {
  let out = ''
  for (let room = count; ; room = Math.ceil(room / digits)) {
    out = String.fromCharCode(33 + (k % digits)) + out
    k = Math.floor(k / digits)
    if (room <= digits) return out
  }
}
const styles = [
  'Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold',
  'ExtraBold', 'Black',
]
// The name Figma has for this family and weight.
export function fontName(g: Pick<Graphic, 'family' | 'weight' | 'italic'>) {
  const own = familyOf(g)
  const family =
    { 'system-ui': 'Inter', 'sans-serif': 'Inter', monospace: 'Roboto Mono' }[
      own
    ] ?? own
  const lacks = thinStyles[family] || ''
  const found = googleFont(family)
  // Figma does not slant a font that has no italics.
  const italic = !!g.italic && (!found || !!found.italics)
  const weights = (
    (italic ? found?.italics : found?.weights)?.filter((w) => w >= 100 && w <= 900) || [400, 700]
  ).filter((w) => !lacks.includes(String(w / 100)))
  const weight = (weights.length ? weights : [400]).reduce((a, b) =>
    Math.abs(b - g.weight) < Math.abs(a - g.weight) ? b : a,
  )
  const name = styles[Math.round(weight / 100) - 1] || 'Regular'
  const style = family === 'Inter' ? name.replace(/(?<=[a-z])B|(?<=[a-z])L/, ' $&') : name
  return {
    family,
    style: !italic ? style : style === 'Regular' ? 'Italic' : style + ' Italic',
    postscript: '',
  }
}
function network(curves: Curve[], at: XY, filled: boolean, even: boolean) {
  const points: number[][] = [],
    lines: number[][] = [],
    loops: number[][] = []
  for (const c of curves) {
    const first = points.length
    points.push([...c.from])
    const loop: number[] = []
    let here = first
    const closed = c.closed || filled
    c.steps.forEach((s, k) => {
      const back =
        closed &&
        k === c.steps.length - 1 &&
        Math.hypot(s.to[0] - c.from[0], s.to[1] - c.from[1]) < 1e-3
      const next = back ? first : points.push([...s.to]) - 1
      const from = points[here]
      const bend = s.bend
      loop.push(lines.length)
      lines.push([
        here,
        bend ? bend[0] - from[0] : 0,
        bend ? bend[1] - from[1] : 0,
        next,
        bend ? bend[2] - s.to[0] : 0,
        bend ? bend[3] - s.to[1] : 0,
      ])
      here = next
    })
    if (closed && here !== first) {
      loop.push(lines.length)
      lines.push([here, 0, 0, first, 0, 0])
    }
    if (closed) loops.push(loop)
  }
  const regions = filled && loops.length ? 1 : 0
  const size =
    12 +
    points.length * 12 +
    lines.length * 28 +
    (regions ? 8 + loops.reduce((n, l) => n + 4 + 4 * l.length, 0) : 0)
  const v = new DataView(new ArrayBuffer(size))
  let o = 0
  const whole = (n: number) => {
    v.setUint32(o, n, true)
    o += 4
  }
  const real = (n: number) => {
    v.setFloat32(o, n, true)
    o += 4
  }
  whole(points.length)
  whole(lines.length)
  whole(regions)
  for (const [x, y] of points) {
    whole(0)
    real(x - at.x)
    real(y - at.y)
  }
  for (const [a, sx, sy, b, ex, ey] of lines) {
    whole(0)
    whole(a)
    real(sx)
    real(sy)
    whole(b)
    real(ex)
    real(ey)
  }
  if (regions) {
    whole(even ? 0 : 1)
    whole(loops.length)
    for (const l of loops) {
      whole(l.length)
      l.forEach(whole)
    }
  }
  return new Uint8Array(v.buffer)
}
function letterBlob(path: (string | number)[]) {
  const names = 'ZMLQC'
  const size = path.reduce<number>(
    (n, p) => n + (typeof p === 'string' ? 1 : 4),
    0,
  )
  const v = new DataView(new ArrayBuffer(size))
  let o = 0
  for (const p of path)
    if (typeof p === 'string') v.setUint8(o++, names.indexOf(p))
    else {
      v.setFloat32(o, p, true)
      o += 4
    }
  return new Uint8Array(v.buffer)
}
// 40 characters that are always the same for the same variable, so a second
// paste finds the first one again.
function assetKey(text: string) {
  let out = ''
  for (let n = 0; n < 5; n++) {
    let a = 0x811c9dc5 ^ (n * 0x9e3779b1)
    for (let k = 0; k < text.length; k++) {
      a = Math.imul(a ^ text.charCodeAt(k), 0x01000193)
      a ^= a >>> 13
    }
    a = Math.imul(a ^ (a >>> 16), 0x85ebca6b)
    a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35)
    out += ((a ^ (a >>> 16)) >>> 0).toString(16).padStart(8, '0')
  }
  return out
}

export function figmaNodes(source: CopySource) {
  const { items } = source
  const blobs: { bytes: Uint8Array }[] = []
  const nodes: Message[] = []
  const page = guid(1, 0),
    hidden = guid(2, 0)
  let ids = 9
  const next = () => guid(++ids)
  const blob = (bytes: Uint8Array) => blobs.push({ bytes }) - 1
  // Texts whose letters could not be read stay blank until someone edits them.
  let blank = 0

  const kinds = {
    Colors: 'COLOR',
    Dimensions: 'FLOAT',
    Numbers: 'FLOAT',
    'Font family': 'STRING',
    'Font weight': 'FLOAT',
  } as const
  const byId = new Map(source.tokens.map((t) => [t.id, t]))
  const used = new Map<string, Token>()
  const version = '1:1'
  const alias = (id: string | undefined) => {
    const token = id ? byId.get(id) : undefined
    if (!token) return
    for (let t: Token | undefined = token; t && !used.has(t.id); )
      t = (used.set(t.id, t), t.alias ? byId.get(t.alias) : undefined)
    return {
      value: { alias: { assetRef: { key: assetKey(token.id), version } } },
      dataType: 'ALIAS',
      resolvedDataType: kinds[token.kind],
    }
  }
  const solid = (hex: string, opacity = 1, token?: string) => {
    const { a, ...rgb } = color(hex)
    const variable = alias(token)
    return {
      type: 'SOLID',
      color: { ...rgb, a: 1 },
      opacity: opacity * a,
      visible: true,
      blendMode: 'NORMAL',
      ...(variable ? { colorVar: variable } : {}),
    }
  }
  function gradient(p: Paint, w: number, h: number, dim: number) {
    const stops = [...(p.stops || [])]
      .sort((a, b) => a.at - b.at)
      .map((s) => ({
        color: { ...color(s.color), a: s.opacity ?? 1 },
        position: s.at,
      }))
    let m: Matrix = [1, 0, 0, 1, 0, 0]
    if (p.type === 'Linear') {
      const l = linearLine(p, { w, h })
      const dx = l.x2 - l.x1,
        dy = l.y2 - l.y1,
        d = dx * dx + dy * dy || 1
      m = [
        (w * dx) / d,
        (-w * dy) / d,
        (h * dy) / d,
        (h * dx) / d,
        -(l.x1 * dx + l.y1 * dy) / d,
        0.5 + (l.x1 * dy - l.y1 * dx) / d,
      ]
    } else if (p.type === 'Conic') {
      const a = ((p.angle ?? 0) * Math.PI) / 180,
        r = Math.min(w, h)
      const sin = r * Math.sin(a),
        cos = r * Math.cos(a)
      m = inverse(
        times(
          [sin / w, -cos / h, cos / w, sin / h, 0.5, 0.5],
          [1, 0, 0, 1, -0.5, -0.5],
        ),
      )
    }
    return {
      type: {
        Linear: 'GRADIENT_LINEAR',
        Radial: 'GRADIENT_RADIAL',
        Conic: 'GRADIENT_ANGULAR',
      }[p.type as 'Linear'],
      opacity: (p.opacity ?? 1) * dim,
      visible: true,
      blendMode: 'NORMAL',
      stops,
      transform: matrix(m),
    }
  }
  // From the bottom up, as Figma keeps them.
  function fills(g: Graphic, w: number, h: number, dim: number, token?: string) {
    if (g.type === 'Shader')
      return [
        {
          type: 'GRADIENT_RADIAL',
          opacity: dim,
          visible: true,
          blendMode: 'NORMAL',
          stops: ['#fff7dd', g.fill, '#2a1960'].map((c, k) => ({
            color: color(c),
            position: [0, 0.44, 1][k],
          })),
          transform: matrix(
            inverse([2.0364, 0, 0, 2.2062, 0.28 - 1.0182, 0.22 - 1.1031]),
          ),
        },
      ]
    return [
      ...(g.noFill
        ? []
        : [solid(g.fill, (g.fillOpacity ?? (glassy(g) ? 0.18 : 1)) * dim, token)]),
      ...[...(g.fills || [])]
        .reverse()
        .map((p) =>
          p.type === 'Solid'
            ? solid(p.color, (p.opacity ?? 1) * dim)
            : gradient(p, w, h, dim),
        ),
    ]
  }
  function look(i: Placement, dim: number): Message {
    const g = i.graphic!,
      { Border, Outline, Filters } = g.effects || {}
    const shade = (s: Shade, token?: string) => {
      const variable = alias(token)
      return {
        type: s.inset ? 'INNER_SHADOW' : 'DROP_SHADOW',
        offset: { x: s.x ?? 0, y: s.y ?? 4 },
        radius: s.amount,
        spread: s.spread ?? 0,
        color: { ...color(s.color), a: (s.opacity ?? 1 / 3) * dim },
        visible: true,
        blendMode: 'NORMAL',
        ...(s.inset ? {} : { showShadowBehindNode: false }),
        ...(variable ? { colorVar: variable } : {}),
      }
    }
    const blur = (type: string, radius: number) => ({
      type,
      // Figma counts twice the radius of CSS.
      radius: radius * 2,
      visible: true,
    })
    const edge = Border?.amount ? Border : Outline?.amount ? Outline : undefined
    const inner = edge === Border
    const effects = [
      ...shadowsOf(g)
        .map((s, k) =>
          shade(s, !k && g.effects?.Shadow ? i.tokens?.['Shadow.color'] : undefined),
        )
        .reverse(),
      // One layer has one stroke, so a second line becomes a sharp shadow.
      ...(Outline?.amount && inner
        ? [shade({ ...Outline, amount: 0, spread: Outline.amount, x: 0, y: 0, opacity: 1, inset: false })]
        : []),
      ...(Filters?.amount ? [blur('FOREGROUND_BLUR', Filters.amount)] : []),
      ...(glassy(g) && g.backdropBlur ? [blur('BACKGROUND_BLUR', g.backdropBlur)] : []),
    ]
    return {
      strokeWeight: edge?.amount ?? 1,
      strokeAlign: !edge || inner ? 'INSIDE' : 'OUTSIDE',
      strokeJoin: 'MITER',
      ...(edge
        ? {
            strokePaints: [
              solid(
                edge.color,
                dim,
                i.tokens?.[inner ? 'Border.color' : 'Outline.color'],
              ),
            ],
          }
        : {}),
      ...(effects.length ? { effects } : {}),
    }
  }
  function rounded(g: Graphic, w: number, h: number): Message {
    const most = Math.min(w, h) / 2
    const [tl, tr, br, bl] =
      g.mask === 'circle' ? [most, most, most, most] : corners(g)
    if (!tl && !tr && !br && !bl) return {}
    return {
      ...(tl === tr && tr === br && br === bl ? { cornerRadius: tl } : {}),
      rectangleCornerRadiiIndependent: !(tl === tr && tr === br && br === bl),
      rectangleTopLeftCornerRadius: tl,
      rectangleTopRightCornerRadius: tr,
      rectangleBottomRightCornerRadius: br,
      rectangleBottomLeftCornerRadius: bl,
    }
  }
  const turnOf = (i: Placement) =>
    i.graphic?.rotation ?? i.presentation?.angle ?? 0
  function world(i: Placement): Matrix {
    const t = (turnOf(i) * Math.PI) / 180,
      cos = Math.cos(t),
      sin = Math.sin(t)
    const fx = i.presentation?.flipX ? -1 : 1,
      fy = i.presentation?.flipY ? -1 : 1
    return times(
      [cos * fx, sin * fx, -sin * fy, cos * fy, i.x + i.w / 2, i.y + i.h / 2],
      [1, 0, 0, 1, -i.w / 2, -i.h / 2],
    )
  }

  const frames = items.filter((i) => i.graphic?.type === 'Frame')
  const inside = new Map<string, Placement[]>()
  for (const i of items) {
    const key = parentOf(i, frames)?.id || ''
    if (!inside.has(key)) inside.set(key, [])
    inside.get(key)!.push(i)
  }
  const kidsOf = (i: Placement) => inside.get(i.id) || []
  const modeOf = (i: Placement, d: 'width' | 'height') =>
    i.presentation?.[d]?.mode ?? 'Fixed'
  const hugs = (i: Placement, d: 'width' | 'height') =>
    ['Hug', 'Auto'].includes(modeOf(i, d))
  // Auto layout, where Figma can arrange the layers in the same way.
  function stackOf(i: Placement): 'HORIZONTAL' | 'VERTICAL' | undefined {
    const p = i.presentation
    if (p?.flow !== 'Flex' && p?.flow !== 'Block') return
    const list = kidsOf(i).filter((c) => !c.hidden && !c.presentation?.absolute)
    if (!list.length || turnOf(i)) return
    const down = p.flow === 'Block' || !!p.column
    if (p.wrap && down) return
    if (
      list.some(
        (c) =>
          c.presentation?.mx ||
          c.presentation?.my ||
          turnOf(c) ||
          c.locked,
      )
    )
      return
    return down ? 'VERTICAL' : 'HORIZONTAL'
  }
  const variables = (rows: [string, string | undefined][]): Message => {
    const entries = rows.flatMap(([variableField, id]) => {
      const variableData = alias(id)
      return variableData ? [{ variableField, variableData }] : []
    })
    return entries.length ? { variableConsumptionMap: { entries } } : {}
  }
  const cornersBound = (i: Placement): [string, string | undefined][] =>
    (
      [
        ['TOP_LEFT', 'radiusTL'],
        ['TOP_RIGHT', 'radiusTR'],
        ['BOTTOM_LEFT', 'radiusBL'],
        ['BOTTOM_RIGHT', 'radiusBR'],
      ] as const
    ).map(([side, key]) => [
      'RECTANGLE_' + side + '_CORNER_RADIUS',
      i.graphic?.[key] === undefined ? i.tokens?.radius : i.tokens?.[key],
    ])
  const paddingBound = (i: Placement): [string, string | undefined][] => [
    ['STACK_PADDING_LEFT', i.tokens?.pl ?? i.tokens?.px],
    ['STACK_PADDING_RIGHT', i.tokens?.pr ?? i.tokens?.px],
    ['STACK_PADDING_TOP', i.tokens?.pt ?? i.tokens?.py],
    ['STACK_PADDING_BOTTOM', i.tokens?.pb ?? i.tokens?.py],
  ]
  const padding = (i: Placement): Message => {
    const { t, r, b, l } = insets(i.presentation)
    return {
      stackHorizontalPadding: l,
      stackVerticalPadding: t,
      stackPaddingRight: r,
      stackPaddingBottom: b,
    }
  }
  const sized = (hug: boolean) =>
    hug ? 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE' : 'FIXED'
  const side = ['MIN', 'CENTER', 'MAX']

  type Around = { id: Guid; parent?: Placement; stack?: 'HORIZONTAL' | 'VERTICAL' }
  // How a layer sits in its parent.
  function placed(i: Placement, around: Around): Message {
    const p = i.presentation || {},
      out: Message = {}
    const free = !around.stack || p.absolute
    if (around.stack && p.absolute) out.stackPositioning = 'ABSOLUTE'
    for (const d of ['width', 'height'] as const) {
      const across = d === 'width'
      const mode = modeOf(i, d)
      if (free) {
        if (!around.parent) continue
        const anchor = across ? p.anchorX : p.anchorY,
          rule = across ? p.horizontal : p.vertical
        out[across ? 'horizontalConstraint' : 'verticalConstraint'] =
          rule === 'both' || mode === 'Fill'
            ? 'STRETCH'
            : rule === 'scale'
              ? 'SCALE'
              : anchor
                ? anchor < 0.75 ? 'CENTER' : 'MAX'
                : 'MIN'
        continue
      }
      const main = across === (around.stack === 'HORIZONTAL')
      if (main && mode === 'Fill') out.stackChildPrimaryGrow = 1
      if (
        !main &&
        (mode === 'Fill' || (mode === 'Auto' && i.graphic?.type !== 'Text'))
      )
        out.stackChildAlignSelf = 'STRETCH'
    }
    const limit = (key: 'min' | 'max') => {
      const x = p.width?.[key],
        y = p.height?.[key]
      return x === undefined && y === undefined
        ? undefined
        : { value: { x: x ?? (key === 'min' ? 0 : Infinity), y: y ?? (key === 'min' ? 0 : Infinity) } }
    }
    const min = limit('min'),
      max = limit('max')
    if (min) out.minSize = min
    if (max) out.maxSize = max
    return out
  }
  function node(
    id: Guid,
    parent: Guid,
    order: string,
    type: string,
    name: string,
    size: XY,
    transform: Matrix,
    more: Message,
  ) {
    nodes.push({
      guid: id,
      phase: 'CREATED',
      parentIndex: { guid: parent, position: order },
      type,
      name: name.slice(0, 200) || type,
      visible: true,
      opacity: 1,
      size,
      transform: matrix(transform),
      ...more,
    })
  }
  const blendOf = (i: Placement): Message =>
    i.presentation?.blend && i.presentation.blend !== 'normal'
      ? { blendMode: i.presentation.blend.toUpperCase().replaceAll('-', '_') }
      : {}

  function text(
    i: Placement,
    id: Guid,
    parent: Guid,
    order: string,
    transform: Matrix,
    size: XY,
    boxed: boolean,
    more: Message,
  ) {
    const g = i.graphic!
    const content = g.content.replace(/\t/g, '  ')
    const t = textLayout(i, source.type)
    const pad = boxed ? { x: t.box.x, y: t.box.y } : { x: 0, y: 0 }
    // Figma keeps the style of the layer and lists what parts of it change.
    const parts = segments(g)
    const table = parts.filter((s) => s.span)
    const styleIds = parts.flatMap((s) =>
      Array<number>(s.text.replace(/\t/g, '  ').length).fill(table.indexOf(s) + 1),
    )
    const idOf = (l: Look) => table.findIndex((s) => s.look === l) + 1
    const letters = new Map<string, number>()
    const glyphs: Message[] = [],
      baselines: Message[] = [],
      decorations: Message[] = [],
      offsets: number[] = Array(content.length).fill(0)
    let at = 0
    for (const line of t.lines) {
      const first = at
      const y = line.y - pad.y
      for (const run of line.runs) {
        const { look } = run
        const font = source.letters(look)
        const family = fontOf(look)
        const style = idOf(look) ? { styleID: idOf(look) } : {}
        let before = ''
        for (const c of run.text) {
          const place =
            run.x -
            pad.x +
            (before
              ? source.type.width(before, family, look.weight, look.italic) * look.size +
                [...before].length * look.tracking
              : 0)
          offsets.fill(place, at, at + c.length)
          const letter = font?.(c.codePointAt(0)!)
          if (letter?.path.length) {
            const key = c + family + look.weight
            if (!letters.has(key)) letters.set(key, blob(letterBlob(letter.path)))
            glyphs.push({
              commandsBlob: letters.get(key)!,
              position: { x: place, y },
              fontSize: look.size,
              firstCharacter: at,
              advance: letter.advance,
              rotation: 0,
              ...style,
            })
          }
          before += c
          at += c.length
        }
        if (look.decoration) {
          const s = strokeOf(look, source.type)
          decorations.push({
            rects: [{ x: run.x - pad.x, y: y + s.y, w: run.width, h: s.h }],
            ...style,
          })
        }
      }
      while (content[at] === ' ') at++
      if (line.last && content[at] === '\n') at++
      baselines.push({
        position: { x: line.x - pad.x, y },
        width: line.width,
        lineY: line.top - pad.y,
        lineHeight: line.height,
        lineAscent: line.above,
        firstCharacter: first,
        endCharacter: at,
      })
    }
    if (content.trim() && !glyphs.length) blank++
    const styleOf = (l: Look): Message => ({
      fontSize: l.size,
      fontName: fontName(l),
      lineHeight: { value: l.leading, units: 'RAW' },
      letterSpacing: { value: (l.tracking / l.size) * 100, units: 'PERCENT' },
      ...(l.decoration
        ? { textDecoration: l.decoration === 'strike' ? 'STRIKETHROUGH' : 'UNDERLINE' }
        : {}),
    })
    const base = styleOf(lookOf(g))
    const overrides = table.map((s, k): Message => {
      const style = Object.fromEntries(
        Object.entries(styleOf(s.look)).filter(
          ([key, v]) => JSON.stringify(v) !== JSON.stringify(base[key]),
        ),
      )
      return {
        styleID: k + 1,
        ...style,
        ...(base.textDecoration && !s.look.decoration ? { textDecoration: 'NONE' } : {}),
        ...('fontName' in style ? { fontVersion: '', fontVariations: [] } : {}),
        ...(s.look.color
          ? {
              fillPaints: [
                solid(
                  s.look.color.slice(0, 7),
                  color(s.look.color).a,
                  s.span!.tokens?.fill,
                ),
              ],
            }
          : {}),
      }
    })
    const names = new Map(
      [lookOf(g), ...parts.map((s) => s.look)].map((l) => [JSON.stringify(fontName(l)), l]),
    )
    const clean = content.replace(/\s+/g, ' ').trim()
    const { strokeWeight, strokeAlign, strokePaints, ...plain } = look(i, 1)
    node(
      id,
      parent,
      order,
      'TEXT',
      boxed ? clean || 'Text' : g.name || clean,
      size,
      transform,
      {
        ...(boxed ? {} : { ...plain, opacity: g.opacity, ...blendOf(i) }),
        strokeWeight: 1,
        strokeAlign: 'OUTSIDE',
        strokeJoin: 'MITER',
        fillPaints: fills(g, size.x, size.y, 1, i.tokens?.fill),
        ...base,
        textData: {
          characters: content,
          ...(isRich(g) ? { characterStyleIDs: styleIds, styleOverrideTable: overrides } : {}),
          lines: content.split('\n').map(() => ({
            lineType: 'PLAIN',
            styleId: 0,
            indentationLevel: 0,
            sourceDirectionality: 'AUTO',
            listStartOffset: 0,
            isFirstLineOfList: false,
          })),
        },
        derivedTextData: {
          layoutSize: size,
          baselines,
          glyphs,
          ...(decorations.length ? { decorations } : {}),
          fontMetaData: [...names.values()].map((l) => ({
            key: fontName(l),
            fontLineHeight: 1.21,
            fontStyle: / ?Italic$/.test(fontName(l).style) ? 'ITALIC' : 'NORMAL',
            fontWeight: l.weight,
          })),
          truncationStartIndex: -1,
          truncatedHeight: -1,
          logicalIndexToCharacterOffsetMap: offsets,
          derivedLines: content.split('\n').map(() => ({ directionality: 'LTR' })),
        },
        // Without these two Figma calls the font mixed.
        fontVersion: '',
        fontVariations: [],
        textUserLayoutVersion: 5,
        textExplicitLayoutVersion: 1,
        textBidiVersion: 1,
        textAlignHorizontal: {
          left: 'LEFT',
          center: 'CENTER',
          right: 'RIGHT',
          justify: 'JUSTIFIED',
        }[g.textAlign || 'left'],
        textAlignVertical: boxed
          ? 'TOP'
          : { start: 'TOP', center: 'CENTER', end: 'BOTTOM' }[g.vertical || 'start'],
        textAutoResize: oneLine(i)
          ? 'WIDTH_AND_HEIGHT'
          : boxed || hugs(i, 'height')
            ? 'HEIGHT'
            : 'NONE',
        autoRename: boxed || g.name.trim() === clean.slice(0, g.name.trim().length),
        ...variables([
          ['FONT_SIZE', i.tokens?.size],
          ['FONT_FAMILY', i.tokens?.family],
        ]),
        ...more,
      },
    )
  }
  type Box = { x: number; y: number; w: number; h: number }
  const paintOf = (ink: Ink, i: Placement, b: Box): Message => {
    const g = ink.gradient
    if (!g)
      return solid(
        ink.color,
        ink.opacity,
        ink.color.toLowerCase() === i.presentation?.tint?.toLowerCase()
          ? i.tokens?.tint
          : undefined,
      )
    const w = Math.max(b.w, 0.01),
      h = Math.max(b.h, 0.01)
    return {
      type: g.round ? 'GRADIENT_RADIAL' : 'GRADIENT_LINEAR',
      opacity: ink.opacity,
      visible: true,
      blendMode: 'NORMAL',
      stops: g.stops.map((s) => ({
        color: { ...color(s.color), a: s.opacity },
        position: s.at,
      })),
      transform: matrix(
        inverse(times([1 / w, 0, 0, 1 / h, -b.x / w, -b.y / h], g.m)),
      ),
    }
  }
  function vectors(i: Placement, id: Guid, shapes: DrawingPart[]) {
    const parts = shapes.flatMap((s): DrawingPart[] =>
      // An open line is filled as if it were closed, but its stroke stays open.
      !('clip' in s) && s.fill && s.stroke && s.curves.some((c) => !c.closed)
        ? [{ ...s, stroke: undefined }, { ...s, fill: undefined }]
        : [s],
    )
    parts.forEach((s, k) => {
      if ('clip' in s) {
        // The first layer of the frame hides whatever lies outside it.
        const group = next(),
          b = curveBounds(s.clip),
          size = { x: b.w, y: b.h }
        node(
          group,
          id,
          '"' + position(k, parts.length),
          'FRAME',
          'Clipped',
          { x: i.w, y: i.h },
          [1, 0, 0, 1, 0, 0],
          {
            fillPaints: [],
            frameMaskDisabled: true,
            horizontalConstraint: 'SCALE',
            verticalConstraint: 'SCALE',
          },
        )
        node(next(), group, '!', 'VECTOR', 'Mask', size, [1, 0, 0, 1, b.x, b.y], {
          mask: true,
          fillPaints: [solid('#d9d9d9')],
          horizontalConstraint: 'SCALE',
          verticalConstraint: 'SCALE',
          vectorData: {
            vectorNetworkBlob: blob(network(s.clip, b, true, s.even)),
            normalizedSize: size,
          },
        })
        return vectors(i, group, s.inside)
      }
      const b = curveBounds(s.curves)
      const size = { x: b.w, y: b.h }
      node(
        next(),
        id,
        // Every layer comes after the mask of its frame.
        '"' + position(k, parts.length),
        'VECTOR',
        'Vector',
        size,
        [1, 0, 0, 1, b.x, b.y],
        {
          opacity: s.opacity,
          fillPaints: s.fill ? [paintOf(s.fill, i, b)] : [],
          ...(s.stroke ? { strokePaints: [paintOf(s.stroke, i, b)] } : {}),
          strokeWeight: s.stroke?.width ?? 1,
          strokeAlign: 'CENTER',
          strokeCap:
            { round: 'ROUND', square: 'SQUARE' }[s.stroke?.cap || ''] ?? 'NONE',
          strokeJoin:
            { round: 'ROUND', bevel: 'BEVEL' }[s.stroke?.join || ''] ?? 'MITER',
          ...(s.stroke?.dash.length ? { dashPattern: s.stroke.dash } : {}),
          horizontalConstraint: 'SCALE',
          verticalConstraint: 'SCALE',
          vectorData: {
            vectorNetworkBlob: blob(network(s.curves, b, !!s.fill, s.even)),
            normalizedSize: size,
          },
        },
      )
    })
  }
  function emit(i: Placement, around: Around, order: string) {
    const id = next()
    const g = i.graphic,
      p = i.presentation || {}
    const here = world(i)
    const transform = around.parent
      ? times(inverse(world(around.parent)), here)
      : here
    const size = { x: i.w, y: i.h }
    const common: Message = {
      ...placed(i, around),
      ...(i.hidden ? { visible: false } : {}),
      ...(i.locked ? { locked: true } : {}),
    }
    const put = (type: string, name: string, more: Message) =>
      node(id, around.id, order, type, name, size, transform, {
        ...blendOf(i),
        ...common,
        ...more,
      })
    if (!g) {
      const drawing = source.drawing(i)
      const opacity = p.alpha ?? 1
      const title = source.title(i)
      if (drawing && 'shapes' in drawing) {
        put('FRAME', title, {
          opacity,
          fillPaints: [],
          strokeWeight: 1,
          strokeAlign: 'INSIDE',
          frameMaskDisabled: true,
        })
        return vectors(i, id, drawing.shapes)
      }
      if (!drawing)
        return put('ROUNDED_RECTANGLE', title, {
          opacity,
          fillPaints: [solid('#e2e2e9')],
        })
      const same =
        Math.abs(drawing.w / drawing.h / (i.w / i.h) - 1) < 0.01
      return put('ROUNDED_RECTANGLE', title, {
        opacity,
        fillPaints: [
          {
            type: 'IMAGE',
            opacity: 1,
            visible: true,
            blendMode: 'NORMAL',
            transform: matrix([1, 0, 0, 1, 0, 0]),
            image: {
              hash: drawing.hash,
              name: title,
              dataBlob: pictureBlob(drawing.hash, drawing.bytes),
            },
            imageScaleMode: same ? 'FILL' : 'FIT',
            rotation: 0,
            scale: 1,
            originalImageWidth: drawing.w,
            originalImageHeight: drawing.h,
          },
        ],
      })
    }
    if (g.type === 'Text') {
      const pad = insets(p)
      const boxed =
        !!g.background ||
        !!g.effects?.Border?.amount ||
        !!g.effects?.Outline?.amount ||
        !!(pad.t || pad.r || pad.b || pad.l)
      if (!boxed)
        return text(i, id, around.id, order, transform, size, false, common)
      const t = textLayout(i, source.type)
      const wide = oneLine(i)
      put('FRAME', g.name, {
        ...look(i, 1),
        opacity: g.opacity,
        fillPaints: g.background
          ? [solid(g.background, 1, i.tokens?.background)]
          : [],
        ...rounded(g, i.w, i.h),
        frameMaskDisabled: true,
        stackMode: 'HORIZONTAL',
        stackSpacing: 0,
        ...padding(i),
        stackPrimaryAlignItems: 'MIN',
        stackCounterAlignItems: side[['start', 'center', 'end'].indexOf(g.vertical || 'start')],
        stackPrimarySizing: sized(wide),
        stackCounterSizing: sized(hugs(i, 'height')),
        ...variables([...cornersBound(i), ...paddingBound(i)]),
      })
      return text(
        i,
        next(),
        id,
        position(0, 1),
        [1, 0, 0, 1, t.box.x, t.box.y],
        { x: t.box.w, y: t.box.h },
        true,
        wide ? {} : { stackChildPrimaryGrow: 1 },
      )
    }
    const kids = kidsOf(i)
    const container = g.type === 'Frame'
    // Here a layer never fades the ones inside it, in Figma it does.
    const dim = kids.length ? g.opacity : 1
    const stack = container ? stackOf(i) : undefined
    const down = stack === 'VERTICAL'
    const align = p.align || 0
    const [main, cross] = down
      ? [Math.floor(align / 3), align % 3]
      : [align % 3, Math.floor(align / 3)]
    put(
      container ? 'FRAME' : g.type === 'Ellipse' ? 'ELLIPSE' : 'ROUNDED_RECTANGLE',
      g.name,
      {
        opacity: kids.length ? 1 : g.opacity,
        ...look(i, dim),
        fillPaints: fills(g, i.w, i.h, dim, i.tokens?.fill),
        ...(g.type === 'Ellipse' ? {} : rounded(g, i.w, i.h)),
        ...(container ? { frameMaskDisabled: !g.clip } : {}),
        ...(stack
          ? {
              stackMode: stack,
              stackSpacing: (down ? p.rowGap : p.gap) ?? 8,
              ...(p.wrap
                ? {
                    stackWrap: 'WRAP',
                    stackCounterSpacing: (down ? p.gap : p.rowGap) ?? 8,
                  }
                : {}),
              ...padding(i),
              stackPrimaryAlignItems: p.distribute ? 'SPACE_BETWEEN' : side[main],
              stackCounterAlignItems: side[cross],
              stackPrimarySizing: sized(hugs(i, down ? 'height' : 'width')),
              stackCounterSizing: sized(hugs(i, down ? 'width' : 'height')),
            }
          : {}),
        ...variables([
          ...(g.type === 'Ellipse' ? [] : cornersBound(i)),
          ...(stack
            ? ([
                ['STACK_SPACING', i.tokens?.[down ? 'rowGap' : 'gap']],
                ...(p.wrap
                  ? [['STACK_COUNTER_SPACING', i.tokens?.[down ? 'gap' : 'rowGap']]]
                  : []),
                ...paddingBound(i),
              ] as [string, string | undefined][])
            : []),
          ...(modeOf(i, 'width') === 'Fixed'
            ? ([['WIDTH', i.tokens?.w]] as [string, string | undefined][])
            : []),
          ...(modeOf(i, 'height') === 'Fixed'
            ? ([['HEIGHT', i.tokens?.h]] as [string, string | undefined][])
            : []),
        ]),
      },
    )
    kids.forEach((c, k) =>
      emit(c, { id, parent: i, stack }, position(k, kids.length)),
    )
  }
  const pictures = new Map<string, number>()
  function pictureBlob(hash: Uint8Array, bytes: Uint8Array) {
    const key = hash.join()
    if (!pictures.has(key)) pictures.set(key, blob(bytes))
    return pictures.get(key)!
  }

  const plain = { visible: true, opacity: 1, transform: matrix([1, 0, 0, 1, 0, 0]) }
  nodes.push(
    { guid: guid(0, 0), phase: 'CREATED', type: 'DOCUMENT', name: 'Document', ...plain },
    {
      guid: page,
      phase: 'CREATED',
      parentIndex: { guid: guid(0, 0), position: '!' },
      type: 'CANVAS',
      name: 'Page 1',
      ...plain,
      backgroundOpacity: 1,
      backgroundEnabled: true,
    },
  )
  const roots = inside.get('') || []
  const first = ids + 1
  const starts: Guid[] = []
  roots.forEach((i, k) => {
    starts.push(guid(ids + 1))
    emit(i, { id: page }, position(k, roots.length))
  })
  if (used.size) {
    const set = next(),
      mode = guid(1),
      key = assetKey('uniflow')
    const internal = {
      phase: 'CREATED',
      visible: false,
      opacity: 1,
      isPublishable: false,
      version,
      userFacingVersion: version,
    }
    nodes.push(
      {
        guid: hidden,
        phase: 'CREATED',
        parentIndex: { guid: guid(0, 0), position: '~' },
        type: 'CANVAS',
        name: 'Internal Only Canvas',
        ...plain,
        visible: false,
        internalOnly: true,
      },
      {
        ...internal,
        guid: set,
        parentIndex: { guid: hidden, position: '!' },
        type: 'VARIABLE_SET',
        name: 'Hyperflow',
        key,
        variableSetModes: [{ id: mode, name: 'Mode 1', sortPosition: '!' }],
      },
    )
    const list = [...used.values()]
    list.forEach((t, k) => {
      const kind = kinds[t.kind]
      const parent = t.alias ? alias(t.alias) : undefined
      nodes.push({
        ...internal,
        guid: next(),
        parentIndex: { guid: hidden, position: '"' + position(k, list.length) },
        type: 'VARIABLE',
        name: t.name.replaceAll('.', '-'),
        key: assetKey(t.id),
        sortPosition: position(k, list.length),
        variableSetID: { assetRef: { key, version } },
        variableResolvedType: kind,
        variableDataValues: {
          entries: [
            {
              modeID: mode,
              variableData: parent ?? {
                value:
                  kind === 'COLOR'
                    ? { colorValue: color(t.value) }
                    : kind === 'FLOAT'
                      ? { floatValue: Number(t.value) || 0 }
                      : { textValue: t.value },
                dataType: kind,
                resolvedDataType: kind,
              },
            },
          ],
        },
      })
    })
  }
  return { nodes, blobs, starts, page, blank, count: ids - first + 1 }
}
const base64 = (bytes: Uint8Array) => {
  let text = ''
  for (let k = 0; k < bytes.length; k += 0x8000)
    text += String.fromCharCode(...bytes.subarray(k, k + 0x8000))
  return btoa(text)
}
export function figmaClipboard(source: CopySource) {
  const { nodes, blobs, starts, page, blank } = figmaNodes(source)
  if (!starts.length) throw Error('Select a layer to copy.')
  const pasteID = 1 + Math.floor(Math.random() * 2e9)
  const message: Message = {
    type: 'NODE_CHANGES',
    sessionID: 0,
    ackID: 0,
    pasteID,
    pasteFileKey: 'uniflow',
    pasteIsPartiallyOutsideEnclosingFrame: false,
    pastePageId: page,
    isCut: false,
    pasteEditorType: 'DESIGN',
    publishedAssetGuids: [],
    clipboardSelectionRegions: [
      {
        parent: page,
        nodes: starts,
        pasteIsPartiallyOutsideEnclosingFrame: false,
        focusType: 'NONE',
      },
    ],
    nodeChanges: nodes,
    blobs,
  }
  const parts = [writeSchema(schema), writeMessage(schema, 'Message', message)].map(
    (part) => deflateSync(part),
  )
  const out = new Uint8Array(12 + parts.reduce((n, p) => n + 4 + p.length, 0))
  out.set(new TextEncoder().encode('fig-kiwi'))
  const view = new DataView(out.buffer)
  view.setUint32(8, schemaVersion, true)
  let at = 12
  for (const part of parts) {
    view.setUint32(at, part.length, true)
    out.set(part, at + 4)
    at += 4 + part.length
  }
  const meta = btoa(
    JSON.stringify({ fileKey: 'uniflow', pasteID, dataType: 'scene' }),
  )
  return {
    html:
      '<meta charset="utf-8"><span data-metadata="<!--(figmeta)' +
      meta +
      '(/figmeta)-->"></span><span data-buffer="<!--(figma)' +
      base64(out) +
      '(/figma)-->"></span>',
    blank,
  }
}
