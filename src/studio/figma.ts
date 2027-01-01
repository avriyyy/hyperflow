import { inflateSync } from 'fflate'
import { decompress } from 'fzstd'
import { readMessage, readSchema, type Message } from './kiwi'
import { maxSize, minSize } from './model'
import type { Graphic, Paint, Placement, Shade, Sizing, Span, Token } from './model'
import { tidySpans } from './rich-text'
import { fields, type TokenField } from './tokens'
import { knownFamily } from './fonts'
import { blends } from './paint'

// Reads what Figma puts on the clipboard and turns it into layers. Nothing here
// touches the page or the network: pictures are only named, not fetched.

type XY = { x: number; y: number }
type Guid = { sessionID: number; localID: number }
type Matrix = {
  m00: number
  m01: number
  m02: number
  m10: number
  m11: number
  m12: number
}
type RGBA = { r: number; g: number; b: number; a: number }
type Alias = { guid?: Guid; assetRef?: { key: string } }
type Variable = { value?: { alias?: Alias; [k: string]: unknown } }
type FigmaPaint = {
  type: string
  color?: RGBA
  opacity?: number
  visible?: boolean
  stops?: { color: RGBA; position: number }[]
  transform?: Matrix
  image?: { hash?: Uint8Array }
  imageScaleMode?: string
  scale?: number
  rotation?: number
  colorVar?: Variable
}
type Geometry = { windingRule?: string; commandsBlob?: number; styleID?: number }
type Measure = { value: number; units: string }
type Font = { family: string; style: string }
type TextLook = {
  fontName?: Font
  fontSize?: number
  fillPaints?: FigmaPaint[]
  lineHeight?: Measure
  letterSpacing?: Measure
  textCase?: string
  textDecoration?: string
}
type Raw = TextLook & {
  guid: Guid
  overrideKey?: Guid
  parentIndex?: { guid: Guid; position: string }
  type: string
  name?: string
  visible?: boolean
  opacity?: number
  blendMode?: string
  size?: XY
  transform?: Matrix
  internalOnly?: boolean
  mask?: boolean
  strokePaints?: FigmaPaint[]
  strokeWeight?: number
  strokeAlign?: string
  strokeCap?: string
  strokeJoin?: string
  dashPattern?: number[]
  effects?: {
    type: string
    color?: RGBA
    offset?: XY
    radius?: number
    spread?: number
    visible?: boolean
  }[]
  cornerRadius?: number
  rectangleTopLeftCornerRadius?: number
  rectangleTopRightCornerRadius?: number
  rectangleBottomLeftCornerRadius?: number
  rectangleBottomRightCornerRadius?: number
  borderTopWeight?: number
  borderRightWeight?: number
  borderBottomWeight?: number
  borderLeftWeight?: number
  fillGeometry?: Geometry[]
  strokeGeometry?: Geometry[]
  frameMaskDisabled?: boolean
  resizeToFit?: boolean
  bordersTakeSpace?: boolean
  borderStrokeWeightsIndependent?: boolean
  stackMode?: string
  stackSpacing?: number
  stackCounterSpacing?: number
  stackWrap?: string
  stackPadding?: number
  stackHorizontalPadding?: number
  stackVerticalPadding?: number
  stackPaddingRight?: number
  stackPaddingBottom?: number
  stackPrimaryAlignItems?: string
  stackCounterAlignItems?: string
  stackPrimarySizing?: string
  stackCounterSizing?: string
  stackChildPrimaryGrow?: number
  stackChildAlignSelf?: string
  stackPositioning?: string
  minSize?: { value?: XY }
  maxSize?: { value?: XY }
  horizontalConstraint?: string
  verticalConstraint?: string
  textData?: {
    characters?: string
    characterStyleIDs?: number[]
    styleOverrideTable?: (TextLook & { styleID: number })[]
    lines?: { lineType?: string; indentationLevel?: number }[]
  }
  derivedTextData?: {
    fontMetaData?: { key: Font; fontLineHeight?: number; fontWeight?: number }[]
    truncationStartIndex?: number
    layoutSize?: XY
    baselines?: { lineY: number; lineHeight: number }[]
  }
  textAlignHorizontal?: string
  textAlignVertical?: string
  textAutoResize?: string
  textTruncation?: string
  autoRename?: boolean
  count?: number
  starInnerScale?: number
  arcData?: { startingAngle: number; endingAngle: number; innerRadius: number }
  booleanOperation?: string
  vectorData?: {
    vectorNetworkBlob?: number
    normalizedSize?: XY
    styleOverrideTable?: (TextLook & {
      styleID: number
      cornerRadius?: number
      strokeCap?: string
    })[]
  }
  symbolData?: {
    symbolID?: Guid
    symbolOverrides?: Override[]
    uniformScaleFactor?: number
  }
  overriddenSymbolID?: Guid
  derivedSymbolData?: Override[]
  componentPropDefs?: { id: Guid; parentPropDefId?: Guid }[]
  componentPropRefs?: { defID: Guid; componentPropNodeField: string }[]
  componentPropAssignments?: Assignment[]
  parameterConsumptionMap?: Uses
  variableConsumptionMap?: Uses
  key?: string
  variableResolvedType?: string
  variableDataValues?: { entries?: { variableData?: Variable }[] }
}
type Uses = { entries?: { variableField?: string; variableData?: Variable }[] }
type Assignment = {
  defID: Guid
  value?: { textValue?: Raw['textData']; boolValue?: boolean; guidValue?: Guid }
  varValue?: {
    value?: {
      textDataValue?: Raw['textData']
      boolValue?: boolean
      symbolIdValue?: { guid?: Guid }
    }
  }
}
type Override = Partial<Raw> & { guidPath?: { guids?: Guid[] } }
// Overrides for the layers inside one instance, by the first step of their path.
type Layer = { by: Map<string, { path: string[]; look: Override }[]>; final: boolean }
type Live = Raw & { kids: Live[]; symbol?: string; origin?: string }
type Change = { nodes: Raw[]; blobs: Uint8Array[]; roots: string[]; links: Record<string, string> }

const key = (g?: Guid) => (g ? g.sessionID + ':' + g.localID : '')
const bytesOf = (base64: string) =>
  Uint8Array.from(atob(base64.replace(/[^A-Za-z0-9+/=]/g, '')), (c) =>
    c.charCodeAt(0),
  )
export function openClipboard(html: string): Change {
  const data = /\(figma\)([\s\S]*?)\(\/figma\)/.exec(html)?.[1]
  if (!data) throw Error('This is not a Figma selection.')
  let links: Record<string, string> = {}
  try {
    const meta = /\(figmeta\)([\s\S]*?)\(\/figmeta\)/.exec(html)?.[1]
    if (meta)
      links =
        JSON.parse(new TextDecoder().decode(bytesOf(meta))).imageHashes || {}
  } catch {
    // Without links the pictures become placeholders.
  }
  return { ...openBinary(bytesOf(data)), links }
}
export function openBinary(bytes: Uint8Array): Change {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (new TextDecoder().decode(bytes.subarray(0, 8)) !== 'fig-kiwi')
    throw Error('This Figma selection cannot be read.')
  const parts: Uint8Array[] = []
  for (let at = 12; at + 4 <= bytes.length && parts.length < 2; ) {
    const size = view.getUint32(at, true)
    const part = bytes.subarray(at + 4, at + 4 + size)
    parts.push(
      size > 4 && view.getUint32(at + 4, true) === 0xfd2fb528
        ? decompress(part)
        : inflateSync(part),
    )
    at += 4 + size
  }
  const message: Message = readMessage(
    readSchema(parts[0]),
    'Message',
    parts[1],
  )
  const nodes = (message.nodeChanges || []) as Raw[]
  const regions = (message.clipboardSelectionRegions || []) as {
    nodes?: Guid[]
  }[]
  let roots = regions.flatMap((r) => (r.nodes || []).map(key))
  if (!roots.length) {
    const pages = new Set(
      nodes
        .filter((n) => n.type === 'CANVAS' && !n.internalOnly)
        .map((n) => key(n.guid)),
    )
    roots = nodes
      .filter((n) => pages.has(key(n.parentIndex?.guid)))
      .map((n) => key(n.guid))
  }
  return {
    nodes,
    roots,
    links: {},
    blobs: ((message.blobs || []) as { bytes: Uint8Array }[]).map(
      (b) => b.bytes,
    ),
  }
}

const unit: Matrix = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
const times = (a: Matrix, b: Matrix): Matrix => ({
  m00: a.m00 * b.m00 + a.m01 * b.m10,
  m01: a.m00 * b.m01 + a.m01 * b.m11,
  m02: a.m00 * b.m02 + a.m01 * b.m12 + a.m02,
  m10: a.m10 * b.m00 + a.m11 * b.m10,
  m11: a.m10 * b.m01 + a.m11 * b.m11,
  m12: a.m10 * b.m02 + a.m11 * b.m12 + a.m12,
})
function inverse(m: Matrix): Matrix | undefined {
  const d = m.m00 * m.m11 - m.m01 * m.m10
  if (Math.abs(d) < 1e-9) return
  return {
    m00: m.m11 / d,
    m01: -m.m01 / d,
    m02: (m.m01 * m.m12 - m.m11 * m.m02) / d,
    m10: -m.m10 / d,
    m11: m.m00 / d,
    m12: (m.m10 * m.m02 - m.m00 * m.m12) / d,
  }
}
const through = (m: Matrix, x: number, y: number): XY => ({
  x: m.m00 * x + m.m01 * y + m.m02,
  y: m.m10 * x + m.m11 * y + m.m12,
})
const turned = (m: Matrix) =>
  Math.abs(m.m01) > 1e-4 || Math.abs(m.m10) > 1e-4 || m.m00 < 0 || m.m11 < 0
const round = (n: number, digits = 2) => {
  const k = 10 ** digits
  return Math.round(n * k) / k || 0
}
const clamp = (n: number, low: number, high: number) =>
  Math.min(high, Math.max(low, n))
const hex = (c?: RGBA) =>
  '#' +
  [c?.r, c?.g, c?.b]
    .map((n) =>
      Math.round(clamp(n || 0, 0, 1) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
const shown = (list?: FigmaPaint[]) =>
  (list || []).filter(
    (p) => p.visible !== false && (p.opacity ?? 1) * (p.color?.a ?? 1) > 0.001,
  )
const pictured = (p: FigmaPaint) => p.type === 'IMAGE' || p.type === 'VIDEO'
const strength = (p: FigmaPaint) =>
  round((p.opacity ?? 1) * (p.type === 'SOLID' ? (p.color?.a ?? 1) : 1), 3)

// The same picture always gets the same id, so a second paste reuses it.
export function stableId(text: string) {
  const seeds = [0xdeadbeef, 0x41c6ce57, 0x9e3779b9, 0x7f4a7c15]
  const words = seeds.map((seed) => {
    let h = seed
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 2654435761)
      h = (h << 13) | (h >>> 19)
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0')
  })
  const s = words.join('')
  return [
    s.slice(0, 8),
    s.slice(8, 12),
    '8' + s.slice(13, 16),
    'a' + s.slice(17, 20),
    s.slice(20, 32),
  ].join('-')
}

const lengths = [
  'strokeWeight',
  'cornerRadius',
  'rectangleTopLeftCornerRadius',
  'rectangleTopRightCornerRadius',
  'rectangleBottomLeftCornerRadius',
  'rectangleBottomRightCornerRadius',
  'borderTopWeight',
  'borderRightWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'stackSpacing',
  'stackCounterSpacing',
  'stackPadding',
  'stackHorizontalPadding',
  'stackVerticalPadding',
  'stackPaddingRight',
  'stackPaddingBottom',
  'fontSize',
] as const
function scaled<T extends Partial<Raw>>(node: T, k: number): T {
  if (k === 1) return node
  const next = { ...node } as Record<string, unknown>
  for (const name of lengths)
    if (typeof next[name] === 'number') next[name] = (next[name] as number) * k
  if (node.size) next.size = { x: node.size.x * k, y: node.size.y * k }
  if (node.transform)
    next.transform = {
      ...node.transform,
      m02: node.transform.m02 * k,
      m12: node.transform.m12 * k,
    }
  for (const name of ['lineHeight', 'letterSpacing'] as const)
    if (node[name]?.units === 'PIXELS')
      next[name] = { ...node[name], value: node[name].value * k }
  if (node.effects)
    next.effects = node.effects.map((e) => ({
      ...e,
      radius: (e.radius || 0) * k,
      spread: (e.spread || 0) * k,
      offset: { x: (e.offset?.x || 0) * k, y: (e.offset?.y || 0) * k },
    }))
  return next as T
}

// What stays with an instance when another component takes its place.
const placed = [
  'guid',
  'overrideKey',
  'parentIndex',
  'name',
  'visible',
  'opacity',
  'transform',
  'symbolData',
  'overriddenSymbolID',
  'componentPropAssignments',
  'componentPropRefs',
  'parameterConsumptionMap',
  'horizontalConstraint',
  'verticalConstraint',
  'stackChildPrimaryGrow',
  'stackChildAlignSelf',
  'stackPositioning',
] as const

export type Picture = {
  // The id its asset gets.
  id: string
  title: string
  url: string
  w: number
  h: number
  mode: 'fill' | 'fit' | 'tile' | 'crop'
  // From the box to the picture, both from 0 to 1. Only for a crop.
  matrix?: Matrix
  scale: number
  turn: number
  radii: number[]
  ellipse: boolean
}
export type Art = { id: string; title: string; icon: boolean; svg: string }
export type Imported = {
  items: Placement[]
  arts: Art[]
  pictures: Picture[]
  tokens: Token[]
  // Pictures whose file is not on the clipboard.
  missing: number
  skipped: number
  fonts: string[]
}
type Around = {
  parent?: Placement
  // The auto layout frame these layers belong to.
  stack?: Live
  world: Matrix
  opacity: number
  flat: boolean
}
const boxes = new Set(['FRAME', 'SYMBOL', 'INSTANCE', 'SECTION', 'GROUP'])
const outlines = new Set([
  'VECTOR',
  'STAR',
  'REGULAR_POLYGON',
  'BOOLEAN_OPERATION',
  'LINE',
])
const shapes = new Set(['RECTANGLE', 'ROUNDED_RECTANGLE', 'ELLIPSE'])

// The height of the lines when they run past the bottom of their box.
const spill = (n: Live) => {
  if ((n.textAlignVertical || 'TOP') !== 'TOP' || n.textTruncation === 'ENDING')
    return 0
  const last = n.derivedTextData?.baselines?.at(-1)
  const full = last ? Math.ceil(last.lineY + last.lineHeight) : 0
  return full > (n.size?.y || 0) + 1 ? full : 0
}

export function importFigma(
  source: Change,
  existing: Token[] = [],
  limit = Infinity,
): Imported {
  const { blobs, links } = source
  const byId = new Map(source.nodes.map((n) => [key(n.guid), n]))
  const children = new Map<string, Raw[]>()
  const variables = new Map<string, Raw>()
  const props = new Map<string, string>()
  for (const n of source.nodes) {
    const parent = key(n.parentIndex?.guid)
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(n)
    if (n.type === 'VARIABLE') {
      variables.set(key(n.guid), n)
      if (n.key) variables.set(n.key, n)
    }
    for (const d of n.componentPropDefs || [])
      if (d.parentPropDefId) props.set(key(d.id), key(d.parentPropDefId))
  }
  for (const list of children.values())
    list.sort((a, b) => {
      const x = a.parentIndex?.position || '',
        y = b.parentIndex?.position || ''
      return x < y ? -1 : x > y ? 1 : 0
    })
  // A variant and its set name the same property differently.
  const prop = (g?: Guid) => {
    let id = key(g)
    for (let n = 0; n < 8 && props.has(id); n++) id = props.get(id)!
    return id
  }
  const layerOf = (list: Override[] = [], final = false): Layer => {
    const by: Layer['by'] = new Map()
    for (const look of list) {
      const path = (look.guidPath?.guids || []).map(key)
      if (!path.length) continue
      if (!by.has(path[0])) by.set(path[0], [])
      by.get(path[0])!.push({ path, look })
    }
    return { by, final }
  }

  let grown = 0
  function put(node: Raw, look: Override): Raw {
    const next = { ...node, ...look, guid: node.guid, type: node.type }
    delete (next as Override).guidPath
    if (look.componentPropAssignments)
      next.componentPropAssignments = [
        ...(node.componentPropAssignments || []),
        ...look.componentPropAssignments,
      ]
    if (look.textData && !look.derivedTextData) {
      next.textData = { ...look.textData }
      if (next.derivedTextData)
        next.derivedTextData = {
          ...next.derivedTextData,
          truncationStartIndex: -1,
        }
    }
    return next
  }
  // Builds the visible tree: instances are filled with the layers of their
  // component, changed by every override that reaches them.
  function grow(
    raw: Raw,
    layers: Layer[],
    given: Map<string, Assignment>,
    k: number,
    trail: string[],
  ): Live | undefined {
    if (++grown > 60000) throw Error('This Figma selection is too large.')
    let node = scaled(raw, k)
    const own = [...new Set([key(raw.guid), key(raw.overrideKey)])].filter(
      Boolean,
    )
    const hits = layers.map((l) => ({
      final: l.final,
      list: own.flatMap((id) => l.by.get(id) || []),
    }))
    const dress = (n: Raw) => {
      for (const { list, final } of hits)
        for (const { path, look } of list)
          if (path.length === 1) n = put(n, final ? look : scaled(look, k))
      return n
    }
    node = dress(node)
    const refs = [
      ...(raw.componentPropRefs || []).map((r) => ({
        id: prop(r.defID),
        field: r.componentPropNodeField,
      })),
      ...(raw.parameterConsumptionMap?.entries || []).flatMap((e) => {
        const ref = e.variableData?.value?.propRefValue as
          | { defId?: Guid }
          | undefined
        return ref?.defId ? [{ id: prop(ref.defId), field: e.variableField }] : []
      }),
    ]
    let swapped = node.overriddenSymbolID !== raw.overriddenSymbolID
    for (const { id, field } of refs) {
      const a = given.get(id)
      if (!a) continue
      const v = a.varValue?.value
      if (field === 'VISIBLE')
        node.visible = a.value?.boolValue ?? v?.boolValue ?? node.visible
      if (field === 'TEXT_DATA') {
        const text = a.value?.textValue ?? v?.textDataValue
        if (text?.characters !== undefined)
          node.textData = {
            ...text,
            styleOverrideTable: node.textData?.styleOverrideTable,
          }
      }
      if (field === 'OVERRIDDEN_SYMBOL_ID') {
        const target = a.value?.guidValue ?? v?.symbolIdValue?.guid
        if (target && byId.has(key(target))) {
          node.overriddenSymbolID = target
          swapped = true
        }
      }
    }
    if (node.visible === false) return
    const live = node as Live
    live.kids = []
    if (raw.type !== 'INSTANCE') {
      live.kids = (children.get(key(raw.guid)) || []).flatMap(
        (c) => grow(c, layers, given, k, trail) || [],
      )
      return live
    }
    const target = key(node.overriddenSymbolID) || key(node.symbolData?.symbolID)
    const symbol = byId.get(target)
    if (!symbol || trail.includes(target) || trail.length > 24) return live
    if (swapped) {
      const before = byId.get(key(raw.overriddenSymbolID || raw.symbolData?.symbolID))
      const base = scaled(symbol, k)
      const keep = { ...base, type: 'INSTANCE' } as Record<string, unknown>
      for (const name of placed) keep[name] = node[name]
      const size = raw.size,
        old = before?.size
      // Figma's own layout says when the swap changed the size.
      const exact = layers.some((l) => l.final && l.by.size)
      if (exact) keep.size = node.size
      else if (
        size &&
        old &&
        (Math.abs(size.x - old.x) > 0.5 || Math.abs(size.y - old.y) > 0.5)
      )
        keep.size = node.size
      const symbolID = node.overriddenSymbolID
      node = dress(keep as unknown as Raw)
      node.overriddenSymbolID = symbolID
    }
    const data = node.symbolData
    const derived = (node.derivedSymbolData || []).filter(
      (d) => d.guidPath?.guids?.length,
    )
    const inner: Layer[] = [
      layerOf(data?.symbolOverrides),
      layerOf(derived, true),
      ...hits.map(({ list, final }) => {
        const by: Layer['by'] = new Map()
        for (const { path, look } of list)
          if (path.length > 1) {
            const rest = path.slice(1)
            if (!by.has(rest[0])) by.set(rest[0], [])
            by.get(rest[0])!.push({ path: rest, look })
          }
        return { by, final }
      }),
    ]
    // A path that ends at the component means the instance itself.
    for (const l of inner.slice(2))
      for (const { path, look } of l.by.get(target) || [])
        if (path.length === 1) node = put(node, l.final ? look : scaled(look, k))
    const next = new Map<string, Assignment>()
    for (const a of node.componentPropAssignments || [])
      next.set(prop(a.defID), a)
    const factor = k * (data?.uniformScaleFactor || 1)
    const result = node as Live
    result.symbol = target
    result.kids = (children.get(target) || []).flatMap(
      (c) => grow(c, inner, next, factor, [...trail, target]) || [],
    )
    const known = [...derived, ...inner.slice(2).filter((l) => l.final && l.by.size)]
    if (!known.length && symbol.size && node.size)
      stretch(
        result,
        { x: symbol.size.x * factor, y: symbol.size.y * factor },
        node.size,
      )
    return result
  }
  // Older clipboards leave out the layout inside a resized instance.
  function stretch(node: Live, from: XY, to: XY) {
    if (Math.abs(from.x - to.x) < 0.01 && Math.abs(from.y - to.y) < 0.01) return
    const stacked = stackOf(node)
    for (const c of node.kids) {
      if (stacked && c.stackPositioning !== 'ABSOLUTE') continue
      if (!c.size || !c.transform) continue
      const size = { ...c.size },
        place = { x: c.transform.m02, y: c.transform.m12 }
      const group = node.resizeToFit || node.type === 'GROUP'
      for (const d of ['x', 'y'] as const) {
        const rule = group
          ? 'SCALE'
          : (d === 'x' ? c.horizontalConstraint : c.verticalConstraint) || 'MIN'
        const delta = to[d] - from[d],
          ratio = from[d] ? to[d] / from[d] : 1
        if (rule === 'SCALE') {
          size[d] *= ratio
          place[d] *= ratio
        } else if (rule === 'STRETCH') size[d] = Math.max(0, size[d] + delta)
        else if (rule === 'MAX') place[d] += delta
        else if (rule === 'CENTER') place[d] += delta / 2
      }
      const before = c.size
      c.size = size
      c.transform = { ...c.transform, m02: place.x, m12: place.y }
      stretch(c, before, size)
    }
  }

  const items: Placement[] = [],
    arts = new Map<string, Art>(),
    pictures = new Map<string, Picture>(),
    made = new Map<string, Token>(),
    fonts = new Set<string>()
  let missing = 0,
    skipped = 0
  const nameOf = (n: Live, fallback: string) =>
    (n.name || '').replace(/\s+/g, ' ').trim().slice(0, 100) || fallback

  // Variables become tokens with the value that this design shows.
  const names = new Map(existing.map((t) => [t.kind + '|' + t.name, t]))
  function tokenFor(
    v: Variable | undefined,
    kind: Token['kind'],
    value: string,
    depth = 0,
  ): Token | undefined {
    const alias = v?.value?.alias
    const id = alias?.assetRef?.key || key(alias?.guid)
    const node = id ? variables.get(id) : undefined
    if (!node) return
    const saved = made.get(id + kind)
    if (saved)
      return saved.value.toLowerCase() === value.toLowerCase()
        ? saved
        : undefined
    const base = nameOf(node as Live, 'variable').slice(0, 76)
    let name = base
    for (let n = 2; ; n++) {
      const other = names.get(kind + '|' + name)
      if (!other) break
      if (other.value.toLowerCase() === value.toLowerCase()) {
        made.set(id + kind, other)
        return other
      }
      name = base + ' ' + n
    }
    const token: Token = { id: crypto.randomUUID(), name, kind, value }
    made.set(id + kind, token)
    names.set(kind + '|' + name, token)
    // A variable that points to another one keeps doing so.
    if (depth < 8)
      for (const { variableData } of node.variableDataValues?.entries || []) {
        const target = tokenFor(variableData, kind, value, depth + 1)
        if (target && target !== token) {
          token.alias = target.id
          break
        }
      }
    return token
  }
  function connect(
    i: Placement,
    field: TokenField,
    v: Variable | undefined,
    value: string | number | undefined,
  ) {
    if (value === undefined || !v?.value?.alias) return
    const token = tokenFor(v, fields[field].kind, String(value))
    if (token) i.tokens = { ...i.tokens, [field]: token.id }
  }

  const stackOf = (n: Live) =>
    (n.stackMode === 'HORIZONTAL' || n.stackMode === 'VERTICAL') &&
    (n.stackSpacing || 0) > -0.01 &&
    (n.stackCounterSpacing || 0) > -0.01
  const radiiOf = (n: Live) => {
    const r = n.cornerRadius || 0
    return [
      n.rectangleTopLeftCornerRadius ?? r,
      n.rectangleTopRightCornerRadius ?? r,
      n.rectangleBottomRightCornerRadius ?? r,
      n.rectangleBottomLeftCornerRadius ?? r,
    ].map((v) => clamp(round(v), 0, 1500))
  }
  const sizeOf = (n: Live) => ({ x: n.size?.x || 0, y: n.size?.y || 0 })
  const arc = (n: Live) =>
    n.type === 'ELLIPSE' &&
    !!n.arcData &&
    (n.arcData.innerRadius > 0.001 ||
      Math.abs(
        Math.abs(n.arcData.endingAngle - n.arcData.startingAngle) - 2 * Math.PI,
      ) > 0.001)
  const dashed = (n: Live) =>
    !!n.dashPattern?.some((v) => v > 0) && shown(n.strokePaints).length > 0
  // A plain line is a thin box. Anything drawn differently needs a path.
  const plainLine = (n: Live) =>
    n.type === 'LINE' &&
    !dashed(n) &&
    ['NONE', 'SQUARE', undefined].includes(n.strokeCap)
  const hasPicture = (n: Live) => shown(n.fillPaints).some(pictured)
  const path = (n: Live) =>
    (outlines.has(n.type) && !plainLine(n)) ||
    arc(n) ||
    (shapes.has(n.type) && dashed(n))
  const plain = (n: Live) =>
    !shown(n.fillPaints).length &&
    !shown(n.strokePaints).length &&
    !(n.effects || []).some((e) => e.visible !== false)
  // Frames that only hold drawn shapes are one icon or illustration.
  function drawable(n: Live, root = true): boolean {
    if (hasPicture(n)) return false
    if (outlines.has(n.type) || shapes.has(n.type)) return true
    if (!boxes.has(n.type) || !plain(n) || !n.kids.length) return false
    if (!root && n.type !== 'FRAME' && n.type !== 'GROUP') return false
    if (n.stackMode && n.stackMode !== 'NONE' && n.kids.length > 1) return false
    return n.kids.every((c) => drawable(c, false))
  }
  const drawn = (n: Live): boolean => path(n) || n.kids.some(drawn)

  const blob = (n?: number) => (n === undefined ? undefined : blobs[n])
  const xy = (x: number, y: number) => round(x, 3) + ' ' + round(y, 3)
  function commands(list?: Geometry[]) {
    return (list || []).flatMap((g) => {
      const bytes = blob(g.commandsBlob)
      if (!bytes) return []
      const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      let d = '',
        at = 0
      while (at < bytes.length) {
        const code = bytes[at++]
        const points = [0, 1, 1, 2, 3][code]
        if (points === undefined || at + points * 8 > bytes.length) break
        d += 'ZMLQC'[code]
        for (let p = 0; p < points; p++, at += 8)
          d +=
            (p ? ' ' : '') + xy(v.getFloat32(at, true), v.getFloat32(at + 4, true))
      }
      return d
        ? [{ d, even: g.windingRule === 'ODD', style: g.styleID || 0 }]
        : []
    })
  }
  type Shape = { d: string; even: boolean; style: number }
  // Where an open line stops and the direction it points to.
  type End = { at: XY; way: XY; cap?: string }
  function network(n: Live): {
    fills: Shape[]
    strokes: string
    closed: boolean
    ends: End[]
  } {
    const none = { fills: [], strokes: '', closed: false, ends: [] }
    const bytes = blob(n.vectorData?.vectorNetworkBlob)
    if (!bytes || bytes.length < 12) return none
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const size = sizeOf(n),
      normal = n.vectorData?.normalizedSize
    const kx = normal?.x ? size.x / normal.x : 1,
      ky = normal?.y ? size.y / normal.y : 1
    const [vertexCount, segmentCount, regionCount] = [0, 4, 8].map((at) =>
      v.getUint32(at, true),
    )
    let at = 12
    if (at + vertexCount * 12 + segmentCount * 28 > bytes.length) return none
    const vertices: XY[] = [],
      styles: number[] = []
    for (let k = 0; k < vertexCount; k++, at += 12) {
      styles.push(v.getUint32(at, true))
      vertices.push({
        x: v.getFloat32(at + 4, true) * kx,
        y: v.getFloat32(at + 8, true) * ky,
      })
    }
    const segments: { a: number; b: number; p: XY; q: XY; bent: boolean }[] = []
    for (let k = 0; k < segmentCount; k++, at += 28) {
      const f = (o: number) => v.getFloat32(at + o, true)
      const a = v.getUint32(at + 4, true),
        b = v.getUint32(at + 16, true)
      if (a >= vertexCount || b >= vertexCount) return none
      const s = { x: f(8) * kx, y: f(12) * ky },
        e = { x: f(20) * kx, y: f(24) * ky }
      segments.push({
        a,
        b,
        p: { x: vertices[a].x + s.x, y: vertices[a].y + s.y },
        q: { x: vertices[b].x + e.x, y: vertices[b].y + e.y },
        bent: !!(s.x || s.y || e.x || e.y),
      })
    }
    const radius = (vertex: number) =>
      n.vectorData?.styleOverrideTable?.find((o) => o.styleID === styles[vertex])
        ?.cornerRadius ??
      (n.cornerRadius || 0)
    // Follows segments in their order and turns them around where needed.
    function trace(order: number[]) {
      type Step = { to: number; p: XY; q: XY; bent: boolean }
      const lines: { from: number; steps: Step[]; closed: boolean }[] = []
      let last = -1
      order.forEach((k, n) => {
        const s = segments[k]
        if (!s) return
        const after = segments[order[n + 1]]
        let flip = last === s.b && last !== s.a
        if (last !== s.a && last !== s.b) {
          flip =
            !!after &&
            (s.a === after.a || s.a === after.b) &&
            !(s.b === after.a || s.b === after.b)
          lines.push({ from: flip ? s.b : s.a, steps: [], closed: false })
        }
        const line = lines.at(-1)!
        line.steps.push(
          flip
            ? { to: s.a, p: s.q, q: s.p, bent: s.bent }
            : { to: s.b, p: s.p, q: s.q, bent: s.bent },
        )
        last = line.steps.at(-1)!.to
        if (last === line.from) {
          line.closed = true
          last = -1
        }
      })
      const d = lines
        .map(({ from, steps, closed }) => {
          const corner = (k: number) => {
            const here = steps[k],
              next = steps[k + 1] ?? (closed ? steps[0] : undefined)
            const v = vertices[here.to]
            if (!next || here.bent || next.bent) return xy(v.x, v.y)
            const before = k ? steps[k - 1].to : from
            return bend(vertices[before], v, vertices[next.to], radius(here.to))
          }
          // Start where the last corner ends, so a closed line meets itself.
          const end = closed ? corner(steps.length - 1) : ''
          const start = end.includes('A')
            ? end.slice(end.lastIndexOf(' ', end.lastIndexOf(' ') - 1) + 1)
            : xy(vertices[from].x, vertices[from].y)
          return (
            'M' +
            start +
            steps
              .map((s, k) =>
                s.bent
                  ? 'C' + xy(s.p.x, s.p.y) + ' ' + xy(s.q.x, s.q.y) + ' ' +
                    xy(vertices[s.to].x, vertices[s.to].y)
                  : 'L' + corner(k),
              )
              .join('') +
            (closed ? 'Z' : '')
          )
        })
        .join('')
      return { d, closed: lines.length > 0 && lines.every((l) => l.closed) }
    }
    const fills: Shape[] = []
    for (let k = 0; k < regionCount && at + 8 <= bytes.length; k++) {
      const head = v.getUint32(at, true),
        loops = v.getUint32(at + 4, true)
      at += 8
      let d = ''
      for (let l = 0; l < loops && at + 4 <= bytes.length; l++) {
        const count = v.getUint32(at, true)
        at += 4
        if (at + count * 4 > bytes.length) break
        d += trace(
          Array.from({ length: count }, (_, c) => v.getUint32(at + c * 4, true)),
        ).d
        at += count * 4
      }
      if (d) fills.push({ d, even: !(head & 1), style: head >>> 1 })
    }
    // Strokes run along whole lines, so joints keep their shape.
    const touching = vertices.map(() => [] as number[])
    segments.forEach((s, k) => {
      touching[s.a].push(k)
      touching[s.b].push(k)
    })
    const left = new Set(segments.keys()),
      order: number[] = []
    const walk = (from: number) => {
      for (let here = from; ; ) {
        const k = touching[here].find((c) => left.has(c))
        if (k === undefined) return
        left.delete(k)
        order.push(k)
        here = segments[k].a === here ? segments[k].b : segments[k].a
        if (here === from) return
      }
    }
    touching.forEach((list, k) => {
      if (list.length !== 2)
        for (let n = list.length; n > 0; n--) walk(k)
    })
    for (const k of left) if (left.has(k)) walk(segments[k].a)
    const lines = trace(order)
    // Closed lines without a stored region are filled as well.
    if (!regionCount) {
      const d = (lines.d.match(/M[^M]*Z/g) || []).join('')
      if (d) fills.push({ d, even: false, style: 0 })
    }
    const ends = touching.flatMap((list, k): End[] => {
      if (list.length !== 1) return []
      const s = segments[list[0]],
        v = vertices[k]
      const near = s.a === k ? s.p : s.q,
        far = vertices[s.a === k ? s.b : s.a]
      const from = Math.hypot(near.x - v.x, near.y - v.y) > 0.01 ? near : far
      const long = Math.hypot(v.x - from.x, v.y - from.y) || 1
      const style = n.vectorData?.styleOverrideTable?.find(
        (o) => o.styleID === styles[k],
      )
      return [
        {
          at: v,
          way: { x: (v.x - from.x) / long, y: (v.y - from.y) / long },
          cap: style?.strokeCap,
        },
      ]
    })
    return { fills, strokes: lines.d, closed: lines.closed, ends }
  }
  // A corner between two straight lines, cut short by its radius.
  function bend(p: XY, v: XY, q: XY, radius: number) {
    const a = Math.hypot(p.x - v.x, p.y - v.y),
      b = Math.hypot(q.x - v.x, q.y - v.y)
    if (!(radius > 0.01) || !a || !b) return xy(v.x, v.y)
    const ax = (p.x - v.x) / a,
      ay = (p.y - v.y) / a,
      bx = (q.x - v.x) / b,
      by = (q.y - v.y) / b
    const half = Math.acos(clamp(ax * bx + ay * by, -1, 1)) / 2
    const reach = Math.min(radius / Math.tan(half), a / 2, b / 2)
    const r = round(reach * Math.tan(half), 3)
    if (!(r > 0.01) || !Number.isFinite(r)) return xy(v.x, v.y)
    return (
      xy(v.x + ax * reach, v.y + ay * reach) +
      'A' +
      r +
      ' ' +
      r +
      ' 0 0 ' +
      (ax * by - ay * bx < 0 ? 1 : 0) +
      ' ' +
      xy(v.x + bx * reach, v.y + by * reach)
    )
  }
  // The outline of a shape in its own pixels.
  function outline(n: Live): string {
    const { x: w, y: h } = sizeOf(n)
    if (n.type === 'STAR' || n.type === 'REGULAR_POLYGON') {
      const count = Math.max(3, n.count || (n.type === 'STAR' ? 5 : 3))
      const total = n.type === 'STAR' ? count * 2 : count
      const points = Array.from({ length: total }, (_, k) => {
        const a = (k / total) * 2 * Math.PI - Math.PI / 2
        const r = n.type === 'STAR' && k % 2 ? (n.starInnerScale ?? 0.382) : 1
        return {
          x: (w / 2) * (1 + r * Math.cos(a)),
          y: (h / 2) * (1 + r * Math.sin(a)),
        }
      })
      return (
        points
          .map(
            (v, k) =>
              (k ? 'L' : 'M') +
              bend(
                points[(k + total - 1) % total],
                v,
                points[(k + 1) % total],
                n.cornerRadius || 0,
              ),
          )
          .join('') + 'Z'
      )
    }
    // Figma draws a line on top of its box, which has no height.
    if (n.type === 'LINE') {
      const y = round((n.strokeWeight ?? 1) / -2, 3)
      return 'M0 ' + y + 'L' + xy(w, y)
    }
    if (n.type === 'ELLIPSE') {
      const at = (a: number, r = 1) =>
        xy((w / 2) * (1 + r * Math.cos(a)), (h / 2) * (1 + r * Math.sin(a)))
      const sweep = (from: number, to: number, r: number) => {
        const half = (from + to) / 2,
          large = 0,
          way = to > from ? 1 : 0
        return [half, to]
          .map(
            (a) =>
              'A' +
              round((w / 2) * r, 3) +
              ' ' +
              round((h / 2) * r, 3) +
              ' 0 ' +
              large +
              ' ' +
              way +
              ' ' +
              at(a, r),
          )
          .join('')
      }
      const { startingAngle: a = 0, endingAngle: b = 2 * Math.PI, innerRadius = 0 } =
        n.arcData || {}
      const whole = Math.abs(Math.abs(b - a) - 2 * Math.PI) < 0.001
      let d = 'M' + at(a) + sweep(a, b, 1)
      if (whole)
        return (
          d +
          'Z' +
          (innerRadius > 0.001
            ? 'M' + at(b, innerRadius) + sweep(b, a, innerRadius) + 'Z'
            : '')
        )
      d +=
        innerRadius > 0.001
          ? 'L' + at(b, innerRadius) + sweep(b, a, innerRadius)
          : 'L' + xy(w / 2, h / 2)
      return d + 'Z'
    }
    const r = radiiOf(n)
    const k = Math.min(
      1,
      w / (r[0] + r[1] || 1),
      w / (r[2] + r[3] || 1),
      h / (r[0] + r[3] || 1),
      h / (r[1] + r[2] || 1),
    )
    const [tl, tr, br, bl] = r.map((v) => v * k)
    const corner = (v: number, x: number, y: number) =>
      v ? 'A' + round(v, 3) + ' ' + round(v, 3) + ' 0 0 1 ' + xy(x, y) : ''
    return (
      'M' + xy(tl, 0) +
      'L' + xy(w - tr, 0) + corner(tr, w, tr) +
      'L' + xy(w, h - br) + corner(br, w - br, h) +
      'L' + xy(bl, h) + corner(bl, 0, h - bl) +
      'L' + xy(0, tl) + corner(tl, tl, 0) +
      'Z'
    )
  }
  // Arrow heads and other ends, in the proportions Figma draws them.
  const heads = new Set([
    'ARROW_LINES',
    'ARROW_EQUILATERAL',
    'TRIANGLE_FILLED',
    'CIRCLE_FILLED',
    'DIAMOND_FILLED',
  ])
  function tips(n: Live) {
    const weight = n.strokeWeight ?? 1
    const ends: End[] =
      n.type === 'LINE'
        ? [
            { at: { x: 0, y: weight / -2 }, way: { x: -1, y: 0 } },
            { at: { x: sizeOf(n).x, y: weight / -2 }, way: { x: 1, y: 0 } },
          ]
        : n.type === 'VECTOR'
          ? network(n).ends
          : []
    return ends.flatMap(({ at, way, cap = n.strokeCap }) => {
      if (!cap || !heads.has(cap)) return []
      // Backwards along the line and sideways from it, in stroke widths.
      const spot = (back: number, side: number) =>
        xy(
          at.x - (way.x * back + way.y * side) * weight,
          at.y - (way.y * back - way.x * side) * weight,
        )
      if (cap === 'ARROW_LINES')
        return [
          {
            line: true,
            d: 'M' + spot(3.68, -3.18) + 'L' + spot(0.5, 0) + 'L' + spot(3.68, 3.18),
          },
        ]
      const k = 2.887
      const d =
        cap === 'ARROW_EQUILATERAL'
          ? 'M' + spot(0, 0) + 'L' + spot(5, k) + 'L' + spot(5, -k)
          : cap === 'TRIANGLE_FILLED'
            ? 'M' + spot(5, 0) + 'L' + spot(0, k) + 'L' + spot(0, -k)
            : cap === 'DIAMOND_FILLED'
              ? 'M' + spot(0.5 - k, 0) + 'L' + spot(0.5, k) + 'L' + spot(0.5 + k, 0) + 'L' + spot(0.5, -k)
              : ''
      if (d) return [{ line: false, d: d + 'Z' }]
      const r = round(2.667 * weight, 3)
      const half = 'A' + r + ' ' + r + ' 0 0 1 '
      return [
        {
          line: false,
          d: 'M' + spot(3.167, 0) + half + spot(-2.167, 0) + half + spot(3.167, 0) + 'Z',
        },
      ]
    })
  }
  const strokeStyle = (n: Live) => {
    const weight = (n.strokeWeight ?? 1) * (sided(n) ? 2 : 1),
      cap = n.strokeCap
    return (
      (weight === 1 ? '' : ' stroke-width="' + round(weight, 3) + '"') +
      (cap === 'ROUND' || cap === 'SQUARE'
        ? ' stroke-linecap="' + cap.toLowerCase() + '"'
        : '') +
      (n.strokeJoin === 'ROUND' || n.strokeJoin === 'BEVEL'
        ? ' stroke-linejoin="' + n.strokeJoin.toLowerCase() + '"'
        : '') +
      (dashed(n)
        ? ' stroke-dasharray="' +
          n.dashPattern!.map((v) => round(v)).join(' ') +
          '"'
        : '')
    )
  }
  // Strokes are drawn along the edge. One that belongs on a single side is twice
  // as wide and loses the other half here.
  function oneSide(n: Live, body: string, defs: string[]) {
    const side = n.strokeAlign
    if (side !== 'INSIDE' && side !== 'OUTSIDE') return body
    const own = shapesOf(n, defs)
    if (typeof own === 'string' || !own.length) return body
    const area = (extra: string) =>
      own
        .map(
          (s) =>
            '<path d="' +
            s.d +
            '"' +
            (s.even
              ? side === 'INSIDE'
                ? ' clip-rule="evenodd"'
                : ' fill-rule="evenodd"'
              : '') +
            extra +
            '/>',
        )
        .join('')
    const id = 's' + (defs.length + 1)
    const { x: w, y: h } = sizeOf(n),
      pad = (n.strokeWeight ?? 1) * 2 + 1
    defs.push(
      side === 'INSIDE'
        ? '<clipPath id="' + id + '">' + area('') + '</clipPath>'
        : '<mask id="' + id + '"><rect x="' + round(-pad) + '" y="' + round(-pad) +
            '" width="' + round(w + 2 * pad) + '" height="' + round(h + 2 * pad) +
            '" fill="#ffffff"/>' + area(' fill="#000000"') + '</mask>',
    )
    return (
      '<g ' + (side === 'INSIDE' ? 'clip-path' : 'mask') + '="url(#' + id + ')">' + body + '</g>'
    )
  }
  const sided = (n: Live) =>
    n.type !== 'LINE' &&
    (n.strokeAlign === 'INSIDE' || n.strokeAlign === 'OUTSIDE') &&
    (n.type !== 'VECTOR' || network(n).closed)
  // One part of a combined shape, with INK where its color goes. A part counts
  // with its lines only when nothing inside them is filled.
  function part(c: Live, defs: string[]): string {
    const lined = shown(c.strokePaints).length > 0 && (c.strokeWeight ?? 1) > 0
    let body = ''
    const filled =
      shown(c.fillPaints).length > 0 || !lined || c.type === 'BOOLEAN_OPERATION'
    if (filled) {
      const own = shapesOf(c, defs)
      body +=
        typeof own === 'string'
          ? own
          : own
              .map(
                (s) =>
                  '<path d="' +
                  s.d +
                  '"' +
                  (s.even ? ' fill-rule="evenodd"' : '') +
                  ' fill="INK"/>',
              )
              .join('')
    }
    if (!filled) {
      const cut = commands(c.strokeGeometry)
      const d = c.type === 'VECTOR' ? network(c).strokes : outline(c)
      const lines = cut.length
        ? cut.map((s) => '<path d="' + s.d + '" fill="INK"/>').join('')
        : d &&
          '<path d="' + d + '" fill="none" stroke="INK"' + strokeStyle(c) + '/>'
      if (lines) body = sided(c) ? oneSide(c, lines, defs) : lines
    }
    if (boxes.has(c.type)) body = c.kids.map((k) => part(k, defs)).join('')
    const place = matrixAttribute(c.transform)
    return body && place ? '<g' + place + '>' + body + '</g>' : body
  }
  function combine(n: Live, defs: string[]): string {
    const parts = n.kids.map((c) => part(c, defs)).filter(Boolean)
    if (!parts.length) return ''
    if (n.booleanOperation === 'UNION' || !n.booleanOperation)
      return parts.join('')
    const cut = n.booleanOperation === 'INTERSECT'
    const { x: w, y: h } = sizeOf(n)
    let [body] = parts
    const mask = (inner: string, base: string) => {
      const id = 'm' + (defs.length + 1)
      defs.push(
        '<mask id="' +
          id +
          '"><rect x="-1" y="-1" width="' +
          round(w + 2) +
          '" height="' +
          round(h + 2) +
          '" fill="' +
          base +
          '"/>' +
          inner +
          '</mask>',
      )
      return ' mask="url(#' + id + ')"'
    }
    for (const p of parts.slice(1)) {
      const inside = mask(
        p.replaceAll('"INK"', cut ? '"#ffffff"' : '"#000000"'),
        cut ? '#000000' : '#ffffff',
      )
      const outside =
        n.booleanOperation === 'XOR'
          ? '<g' + mask(body.replaceAll('"INK"', '"#000000"'), '#ffffff') + '>' + p + '</g>'
          : ''
      body = '<g' + inside + '>' + body + '</g>' + outside
    }
    return body
  }
  function shapesOf(n: Live, defs: string[]): Shape[] | string {
    const ready = commands(n.fillGeometry)
    if (ready.length) return ready
    if (n.type === 'BOOLEAN_OPERATION') return combine(n, defs)
    if (n.type === 'VECTOR') return network(n).fills
    return n.type === 'LINE' ? [] : [{ d: outline(n), even: false, style: 0 }]
  }
  const matrixAttribute = (m?: Matrix) =>
    !m || (!turned(m) && !m.m02 && !m.m12)
      ? ''
      : ' transform="' +
        (turned(m)
          ? 'matrix(' +
            [m.m00, m.m10, m.m01, m.m11, m.m02, m.m12]
              .map((v) => round(v, 4))
              .join(' ') +
            ')'
          : 'translate(' + xy(m.m02, m.m12) + ')') +
        '"'
  type Ink = { defs: string[]; colors: Set<string>; variable?: Variable }
  function ink(p: FigmaPaint, name: 'fill' | 'stroke', n: Live, use: Ink) {
    const faint = (o: number) =>
      o < 0.999 ? ' ' + name + '-opacity="' + round(o, 3) + '"' : ''
    if (p.type === 'SOLID' || !p.stops?.length) {
      const color = p.type === 'SOLID' ? hex(p.color) : hex(p.stops?.[0]?.color)
      use.colors.add(color)
      use.variable ??= p.colorVar
      return ' ' + name + '="' + color + '"' + faint(strength(p))
    }
    use.colors.add('gradient').add('')
    const id = 'p' + (use.defs.length + 1)
    const { x: w, y: h } = sizeOf(n)
    const box = { ...unit, m00: w || 1, m11: h || 1 }
    const m = times(box, inverse(p.transform || unit) || unit)
    const attributes =
      ' gradientUnits="userSpaceOnUse" gradientTransform="matrix(' +
      [m.m00, m.m10, m.m01, m.m11, m.m02, m.m12]
        .map((v) => round(v, 4))
        .join(' ') +
      ')"'
    const stops = p.stops
      .map(
        (s) =>
          '<stop offset="' +
          round(clamp(s.position, 0, 1), 4) +
          '" stop-color="' +
          hex(s.color) +
          '"' +
          (s.color.a < 0.999
            ? ' stop-opacity="' + round(s.color.a, 3) + '"'
            : '') +
          '/>',
      )
      .join('')
    use.defs.push(
      p.type === 'GRADIENT_LINEAR' || p.type === 'GRADIENT_ANGULAR'
        ? '<linearGradient id="' + id + '" x1="0" y1="0.5" x2="1" y2="0.5"' + attributes + '>' + stops + '</linearGradient>'
        : '<radialGradient id="' + id + '" cx="0.5" cy="0.5" r="0.5"' + attributes + '>' + stops + '</radialGradient>',
    )
    return ' ' + name + '="url(#' + id + ')"' + faint(p.opacity ?? 1)
  }
  function draw(n: Live, m: Matrix | undefined, use: Ink): string {
    const place = matrixAttribute(m)
    const see = n.opacity ?? 1
    const faint = see < 0.999 ? ' opacity="' + round(see, 3) + '"' : ''
    if (boxes.has(n.type)) {
      let body = '',
        open = 0
      for (const c of n.kids) {
        if (c.mask) {
          const list = shapesOf(c, use.defs)
          if (typeof list === 'string' || !list.length) continue
          const id = 'c' + (use.defs.length + 1)
          use.defs.push(
            '<clipPath id="' +
              id +
              '">' +
              list
                .map(
                  (s) =>
                    '<path d="' +
                    s.d +
                    '"' +
                    matrixAttribute(c.transform) +
                    (s.even ? ' clip-rule="evenodd"' : '') +
                    '/>',
                )
                .join('') +
              '</clipPath>',
          )
          if (open) {
            body += '</g>'
            open--
          }
          body += '<g clip-path="url(#' + id + ')">'
          open++
          continue
        }
        body += draw(c, c.transform, use)
      }
      if (open) body += '</g>'
      if (!body) return ''
      return place || faint ? '<g' + place + faint + '>' + body + '</g>' : body
    }
    const parts: string[] = []
    const fills = shown(n.fillPaints)
    const list = fills.length || n.vectorData?.styleOverrideTable ? shapesOf(n, use.defs) : []
    if (typeof list === 'string') {
      for (const p of list ? fills : [])
        parts.push(
          list
            .replaceAll(' fill="INK"', ink(p, 'fill', n, use))
            .replaceAll(' stroke="INK"', ink(p, 'stroke', n, use)),
        )
    } else
      for (const s of list) {
        const style = n.vectorData?.styleOverrideTable?.find(
          (o) => o.styleID === s.style,
        )
        for (const p of style?.fillPaints ? shown(style.fillPaints) : fills)
          parts.push(
            '<path d="' +
              s.d +
              '"' +
              (s.even ? ' fill-rule="evenodd"' : '') +
              ink(p, 'fill', n, use) +
              '/>',
          )
      }
    const strokes = shown(n.strokePaints)
    const weight = n.strokeWeight ?? 1
    if (strokes.length && weight > 0) {
      const lines = n.type === 'VECTOR' ? network(n) : undefined
      const d = lines
        ? lines.strokes
        : n.type === 'BOOLEAN_OPERATION'
          ? ''
          : outline(n)
      const cut = commands(n.strokeGeometry)
      const cap = n.strokeCap || 'NONE'
      const simple =
        d && (['NONE', 'ROUND', 'SQUARE'].includes(cap) || heads.has(cap))
      const edge = strokes
        .map((p) =>
          cut.length && !simple
            ? cut
                .map((s) => '<path d="' + s.d + '"' + ink(p, 'fill', n, use) + '/>')
                .join('')
            : d &&
              '<path d="' +
                d +
                '" fill="none"' +
                ink(p, 'stroke', n, use) +
                strokeStyle(n) +
                '/>' +
                tips(n)
                  .map((t) =>
                    t.line
                      ? '<path d="' + t.d + '" fill="none"' + ink(p, 'stroke', n, use) +
                        ' stroke-width="' + round(weight, 3) +
                        '" stroke-linecap="round" stroke-linejoin="round"/>'
                      : '<path d="' + t.d + '"' + ink(p, 'fill', n, use) + '/>',
                  )
                  .join(''),
        )
        .join('')
      if (edge) parts.push(sided(n) ? oneSide(n, edge, use.defs) : edge)
    }
    if (!parts.length) return ''
    if (!place && !faint) return parts.join('')
    // One plain path carries its own place, everything else gets a group.
    return parts.length === 1 && parts[0].startsWith('<path') && !parts[0].slice(5).includes('<')
      ? parts[0].replace('<path', '<path' + place + faint)
      : '<g' + place + faint + '>' + parts.join('') + '</g>'
  }
  // How far strokes reach outside the boxes of a drawing.
  function reach(n: Live): number {
    if (boxes.has(n.type)) return 0
    if (!shown(n.strokePaints).length) return 0
    const w = n.strokeWeight ?? 1
    if (tips(n).length) return w * 4
    return n.type === 'LINE' || n.strokeAlign === 'OUTSIDE'
      ? w
      : n.strokeAlign === 'INSIDE' && !network(n).strokes
        ? 0
        : w / 2
  }

  function sizing(n: Live, around: Around): Placement['presentation'] {
    const out: NonNullable<Placement['presentation']> = {}
    const stack = around.stack
    const own = stackOf(n) && boxes.has(n.type) && !around.flat
    const down = n.stackMode === 'VERTICAL'
    const free = !stack || n.stackPositioning === 'ABSOLUTE'
    for (const d of ['x', 'y'] as const) {
      let mode: Sizing['mode'] = 'Fixed'
      if (own && n.kids.some((c) => c.stackPositioning !== 'ABSOLUTE')) {
        const primary = (d === 'y') === down
        if (
          primary
            ? n.stackPrimarySizing !== 'FIXED'
            : (n.stackCounterSizing || 'FIXED') !== 'FIXED'
        )
          mode = 'Hug'
      }
      if (n.type === 'TEXT') {
        if (n.textAutoResize === 'WIDTH_AND_HEIGHT') mode = 'Hug'
        if (n.textAutoResize === 'HEIGHT' && d === 'y') mode = 'Hug'
        // Figma lets text run past a box that is too low for it.
        if (
          d === 'y' &&
          spill(n)
        )
          mode = 'Hug'
      }
      if (!free && !around.flat) {
        const primary = (d === 'y') === (stack.stackMode === 'VERTICAL')
        // Figma ignores a wish to fill on a side that follows its content.
        if (
          mode !== 'Hug' &&
          (primary ? n.stackChildPrimaryGrow : n.stackChildAlignSelf === 'STRETCH')
        )
          mode = 'Fill'
      }
      const s: Sizing = { mode }
      const min = n.minSize?.value?.[d],
        max = n.maxSize?.value?.[d]
      if (min) s.min = clamp(round(min), minSize, maxSize)
      if (max && Number.isFinite(max)) s.max = clamp(round(max), minSize, maxSize)
      if (mode !== 'Fixed' || s.min !== undefined || s.max !== undefined)
        out[d === 'x' ? 'width' : 'height'] = s
      if (free && around.parent) {
        const rule =
          (d === 'x' ? n.horizontalConstraint : n.verticalConstraint) || 'MIN'
        const anchor = rule === 'CENTER' ? 0.5 : rule === 'MAX' ? 1 : undefined
        if (anchor !== undefined) out[d === 'x' ? 'anchorX' : 'anchorY'] = anchor
        if (rule === 'STRETCH') out[d === 'x' ? 'horizontal' : 'vertical'] = 'both'
        if (rule === 'SCALE') out[d === 'x' ? 'horizontal' : 'vertical'] = 'scale'
      }
    }
    if (stack && n.stackPositioning === 'ABSOLUTE') out.absolute = true
    const blend = (n.blendMode || '').toLowerCase().replaceAll('_', '-')
    if (blend !== 'normal' && (blends as readonly string[]).includes(blend))
      out.blend = blend as (typeof blends)[number]
    return Object.keys(out).length ? out : undefined
  }
  function box(n: Live, world: Matrix) {
    const { x: w, y: h } = sizeOf(n)
    const c = through(world, w / 2, h / 2)
    const angle = turned(world)
      ? (Math.atan2(world.m10, world.m00) * 180) / Math.PI
      : 0
    const [bw, bh] = [w, h].map((v) => clamp(round(v), minSize, maxSize))
    return {
      x: round(c.x - bw / 2),
      y: round(c.y - bh / 2),
      w: bw,
      h: bh,
      angle: round(angle),
    }
  }
  function toPaint(p: FigmaPaint, { x: w, y: h }: XY): Paint | undefined {
    if (p.type === 'SOLID') {
      const o = strength(p)
      return { type: 'Solid', color: hex(p.color), ...(o < 0.999 ? { opacity: o } : {}) }
    }
    const list = [...(p.stops || [])].sort((a, b) => a.position - b.position)
    if (!list.length) return
    const m = p.transform || unit
    let type: Paint['type'] = 'Radial',
      angle: number | undefined
    // Moves a position of Figma's gradient to its place on ours.
    let from = 0,
      span = 1
    if (p.type === 'GRADIENT_LINEAR') {
      type = 'Linear'
      const gx = m.m00 / (w || 1),
        gy = m.m01 / (h || 1)
      const a = Math.atan2(gx, -gy)
      angle = round((a * 180) / Math.PI + (a < 0 ? 360 : 0))
      const half = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2
      const value = (side: number) =>
        m.m00 * (0.5 + (side * half * Math.sin(a)) / (w || 1)) +
        m.m01 * (0.5 - (side * half * Math.cos(a)) / (h || 1)) +
        m.m02
      from = value(-1)
      span = value(1) - from
    } else if (p.type === 'GRADIENT_ANGULAR') {
      type = 'Conic'
      const back = inverse(m) || unit
      const c = through(back, 0.5, 0.5),
        e = through(back, 1, 0.5)
      angle = round(
        (Math.atan2((e.x - c.x) * w, -(e.y - c.y) * h) * 180) / Math.PI,
      )
    } else {
      const k = (Math.hypot(m.m00, m.m10) + Math.hypot(m.m01, m.m11)) / 2
      span = k || 1
    }
    if (Math.abs(span) < 1e-6) span = 1
    const mix = (t: number) => {
      const at = from + t * span
      const next = list.findIndex((s) => s.position >= at)
      if (next < 0) return list.at(-1)!.color
      if (!next) return list[0].color
      const a = list[next - 1],
        b = list[next]
      const f = (at - a.position) / (b.position - a.position || 1)
      const blend = (x: number, y: number) => x + (y - x) * f
      return {
        r: blend(a.color.r, b.color.r),
        g: blend(a.color.g, b.color.g),
        b: blend(a.color.b, b.color.b),
        a: blend(a.color.a, b.color.a),
      }
    }
    const inside = list
      .map((s) => ({ color: s.color, at: (s.position - from) / span }))
      .sort((a, b) => a.at - b.at)
    const stops = inside.filter((s) => s.at >= -0.0005 && s.at <= 1.0005)
    if (inside[0].at < -0.0005) stops.unshift({ color: mix(0), at: 0 })
    if (inside.at(-1)!.at > 1.0005) stops.push({ color: mix(1), at: 1 })
    if (!stops.length) stops.push({ color: mix(0), at: 0 })
    if (stops.length < 2) stops.push({ color: stops[0].color, at: 1 })
    const o = p.opacity ?? 1
    return {
      type,
      color: hex(stops[0].color),
      ...(o < 0.999 ? { opacity: round(o, 3) } : {}),
      ...(angle === undefined ? {} : { angle }),
      stops: stops.slice(0, 12).map((s) => ({
        color: hex(s.color),
        at: clamp(round(s.at, 4), 0, 1),
        ...(s.color.a < 0.999 ? { opacity: round(s.color.a, 3) } : {}),
      })),
    }
  }
  function look(n: Live, paints: FigmaPaint[]): Partial<Graphic> {
    const out: Partial<Graphic> = {}
    const [base, ...rest] = paints
    const over = base?.type === 'SOLID' ? rest : paints
    if (base?.type === 'SOLID') {
      out.fill = hex(base.color)
      if (strength(base) < 0.999) out.fillOpacity = strength(base)
    } else out.noFill = true
    const fills = over
      .flatMap((p) => toPaint(p, sizeOf(n)) || [])
      .reverse()
      .slice(0, 8)
    if (fills.length) out.fills = fills
    return out
  }
  function edges(n: Live): Partial<Graphic> {
    const shades: Shade[] = []
    const effects: NonNullable<Graphic['effects']> = {}
    const stroke = shown(n.strokePaints).at(-1)
    const color = hex(
      stroke?.type === 'SOLID' ? stroke.color : stroke?.stops?.[0]?.color,
    )
    const o = stroke ? strength(stroke) : 1
    const sides = n.borderStrokeWeightsIndependent
      ? ([
          [0, 1, n.borderTopWeight],
          [-1, 0, n.borderRightWeight],
          [0, -1, n.borderBottomWeight],
          [1, 0, n.borderLeftWeight],
        ] as const)
      : undefined
    const even =
      !sides || sides.every(([, , w]) => (w || 0) === (sides[0][2] || 0))
    const weight = (sides && even ? sides[0][2] : n.strokeWeight) ?? 1
    if (stroke && n.type !== 'TEXT') {
      const outside = n.strokeAlign === 'OUTSIDE'
      if (!even)
        for (const [x, y, w] of sides!) {
          if (w)
            shades.push({
              color,
              amount: 0,
              x: x * w,
              y: y * w,
              ...(o < 0.999 ? { opacity: o } : { opacity: 1 }),
              inset: true,
            })
        }
      else if (weight > 0) {
        const amount = clamp(round(weight), 0, 80)
        if (o > 0.985) effects[outside ? 'Outline' : 'Border'] = { color, amount }
        else
          shades.push({
            color,
            amount: 0,
            x: 0,
            y: 0,
            spread: amount,
            opacity: o,
            ...(outside ? {} : { inset: true }),
          })
      }
    }
    const out: Partial<Graphic> = {}
    const drops: Shade[] = []
    for (const e of n.effects || []) {
      if (e.visible === false) continue
      const radius = e.radius || 0
      if (e.type === 'DROP_SHADOW' || e.type === 'INNER_SHADOW')
        drops.push({
          color: hex(e.color),
          amount: clamp(round(radius), 0, 80),
          x: clamp(round(e.offset?.x || 0), -500, 500),
          y: clamp(round(e.offset?.y || 0), -500, 500),
          ...(e.spread ? { spread: clamp(round(e.spread), -500, 500) } : {}),
          opacity: round(e.color?.a ?? 1, 3),
          ...(e.type === 'INNER_SHADOW' ? { inset: true } : {}),
        })
      // Figma writes twice the radius that CSS uses.
      if (e.type === 'FOREGROUND_BLUR' && radius)
        effects.Filters = {
          color: '#000000',
          amount: clamp(round(radius / 2), 0, 80),
        }
      if ((e.type === 'BACKGROUND_BLUR' || e.type === 'GLASS') && radius)
        out.backdropBlur = clamp(round(radius / 2), 0, 100)
    }
    if (drops.length) effects.Shadow = drops.shift()!
    const extra = [...drops, ...shades].slice(0, 7)
    if (extra.length) out.shadows = extra
    if (Object.keys(effects).length) out.effects = effects
    return out
  }
  function corners(n: Live): Partial<Graphic> {
    const [tl, tr, br, bl] = radiiOf(n)
    if (tl === tr && tr === br && br === bl) return { radius: tl }
    return { radius: 0, radiusTL: tl, radiusTR: tr, radiusBR: br, radiusBL: bl }
  }
  const usesOf = (n: Live) =>
    new Map(
      [
        ...(n.variableConsumptionMap?.entries || []),
        ...(n.parameterConsumptionMap?.entries || []),
      ].map((e) => [e.variableField, e.variableData] as const),
    )
  function bindBox(i: Placement, n: Live, base?: FigmaPaint) {
    const g = i.graphic!,
      p = i.presentation || {},
      uses = usesOf(n)
    if (base?.type === 'SOLID') connect(i, 'fill', base.colorVar, g.fill)
    const stroke = shown(n.strokePaints).at(-1)
    for (const part of ['Border', 'Outline'] as const) {
      const e = g.effects?.[part]
      if (!e) continue
      connect(i, (part + '.color') as TokenField, stroke?.colorVar, e.color)
      connect(i, (part + '.amount') as TokenField, uses.get('STROKE_WEIGHT') || uses.get('BORDER_TOP_WEIGHT'), e.amount)
    }
    const four = ['TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_RIGHT', 'BOTTOM_LEFT'].map(
      (c) => uses.get('RECTANGLE_' + c + '_CORNER_RADIUS'),
    )
    if (g.radiusTL === undefined)
      connect(i, 'radius', uses.get('CORNER_RADIUS') || (four.every(Boolean) ? four[0] : undefined), g.radius)
    else
      (['radiusTL', 'radiusTR', 'radiusBR', 'radiusBL'] as const).forEach(
        (f, k) => connect(i, f, four[k], g[f]),
      )
    const down = p.column
    connect(i, down ? 'rowGap' : 'gap', uses.get('STACK_SPACING'), down ? p.rowGap : p.gap)
    connect(i, down ? 'gap' : 'rowGap', uses.get('STACK_COUNTER_SPACING'), down ? p.gap : p.rowGap)
    connect(i, p.px === undefined ? 'pl' : 'px', uses.get('STACK_PADDING_LEFT'), p.px ?? p.pl)
    if (p.px === undefined) connect(i, 'pr', uses.get('STACK_PADDING_RIGHT'), p.pr)
    connect(i, p.py === undefined ? 'pt' : 'py', uses.get('STACK_PADDING_TOP'), p.py ?? p.pt)
    if (p.py === undefined) connect(i, 'pb', uses.get('STACK_PADDING_BOTTOM'), p.pb)
    if (i.w >= 2 && i.w <= 3000 && (p.width?.mode ?? 'Fixed') === 'Fixed')
      connect(i, 'w', uses.get('WIDTH'), i.w)
    if (i.h >= 2 && i.h <= 3000 && (p.height?.mode ?? 'Fixed') === 'Fixed')
      connect(i, 'h', uses.get('HEIGHT'), i.h)
  }
  function add(i: Placement, n: Live) {
    if (items.length >= limit)
      throw Error(
        'This selection has too many layers for one page. Copy a smaller part.',
      )
    i.id = crypto.randomUUID()
    if (i.graphic) i.asset = i.id
    if (i.graphic?.type === 'Frame' && i.parentFrame) i.hideLabel = true
    if (!i.presentation) delete i.presentation
    origins.set(i.id, n)
    items.push(i)
    return i
  }
  const origins = new Map<string, Live>()
  function make(
    type: Graphic['type'],
    n: Live,
    around: Around,
    world: Matrix,
    extra: Partial<Graphic>,
  ): Placement {
    const { angle, ...at } = box(n, world)
    return {
      id: '',
      asset: '',
      ...at,
      explicitParent: true,
      ...(around.parent ? { parentFrame: around.parent.id } : {}),
      presentation: sizing(n, around),
      graphic: {
        type,
        name: nameOf(n, type),
        fill: '#ffffff',
        content: '',
        size: 16,
        radius: 0,
        weight: 400,
        opacity: round(around.opacity * (n.opacity ?? 1), 3),
        rotation: angle,
        ...extra,
      },
    }
  }
  function picture(
    n: Live,
    p: FigmaPaint,
    around: Around,
    world: Matrix,
    fillsParent: boolean,
  ) {
    const hash = [...(p.image?.hash || [])]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    const { angle, ...at } = box(n, world)
    const m = p.transform || unit
    const mode =
      p.imageScaleMode === 'FIT'
        ? 'fit'
        : p.imageScaleMode === 'TILE'
          ? 'tile'
          : p.imageScaleMode === 'STRETCH'
            ? 'crop'
            : 'fill'
    const shape = {
      url: links[hash] || '',
      w: at.w,
      h: at.h,
      mode: mode as Picture['mode'],
      ...(mode === 'crop' ? { matrix: m } : {}),
      scale: p.scale || 1,
      turn: p.rotation || 0,
      radii: n.type === 'ELLIPSE' ? [0, 0, 0, 0] : radiiOf(n),
      ellipse: n.type === 'ELLIPSE',
    }
    const id = stableId(JSON.stringify([hash, { ...shape, url: '' }]))
    const see = round(around.opacity * (n.opacity ?? 1) * (p.opacity ?? 1), 3)
    if (!shape.url) missing++
    else if (!pictures.has(id))
      pictures.set(id, { id, title: nameOf(n, 'Image'), ...shape })
    const presentation = {
      ...(fillsParent
        ? { horizontal: 'both' as const, vertical: 'both' as const }
        : sizing(n, around)),
      ...(fillsParent && around.stack ? { absolute: true } : {}),
      ...(angle ? { angle } : {}),
      ...(see < 0.999 ? { alpha: see } : {}),
    }
    const i: Placement = {
      id: '',
      asset: id,
      ...at,
      explicitParent: true,
      ...(around.parent ? { parentFrame: around.parent.id } : {}),
      ...(Object.keys(presentation).length ? { presentation } : {}),
    }
    if (!shape.url) return add(placeholder(i, nameOf(n, 'Image'), shape), n)
    return add(i, n)
  }
  function art(n: Live, around: Around, world: Matrix): boolean {
    const use: Ink = { defs: [], colors: new Set() }
    const { x: w, y: h } = sizeOf(n)
    const pad = n.type === 'VECTOR' || !boxes.has(n.type) ? reach(n) : 0
    const spin = turned(world)
    const points = [
      [-pad, -pad],
      [w + pad, -pad],
      [w + pad, h + pad],
      [-pad, h + pad],
    ].map(([x, y]) => through(spin ? world : { ...unit, m02: world.m02, m12: world.m12 }, x, y))
    const left = Math.min(...points.map((p) => p.x)),
      top = Math.min(...points.map((p) => p.y))
    const size = {
      x: Math.max(...points.map((p) => p.x)) - left,
      y: Math.max(...points.map((p) => p.y)) - top,
    }
    const own = spin
      ? { ...world, m02: world.m02 - left, m12: world.m12 - top }
      : pad
        ? { ...unit, m02: pad, m12: pad }
        : undefined
    const body = draw({ ...n, opacity: 1 }, own, use)
    if (!body) return true
    let svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
      xy(Math.max(size.x, 0.01), Math.max(size.y, 0.01)) +
      '" fill="none">' +
      (use.defs.length ? '<defs>' + use.defs.join('') + '</defs>' : '') +
      body +
      '</svg>'
    if (svg.length > 480000) return false
    const single = use.colors.size === 1 ? [...use.colors][0] : undefined
    // Frames and free drawings are icons. A lone star is decoration.
    const icon =
      Math.max(size.x, size.y) <= 96 &&
      (boxes.has(n.type) || n.type === 'VECTOR' || n.type === 'BOOLEAN_OPERATION')
    const tint = icon ? single : undefined
    if (tint) svg = svg.replaceAll('"' + tint + '"', '"#000000"')
    const id = stableId(svg)
    let title = nameOf(n, 'Icon')
    if (/^(vector|union|subtract|group|frame|icon|shape|path)( ?\d+)?$/i.test(title))
      title =
        (around.parent?.graphic?.name || '').slice(0, 100) || title
    if (!arts.has(id)) arts.set(id, { id, title, icon, svg })
    const kept = sizing(n, around) || {}
    const see = round(around.opacity * (n.opacity ?? 1), 3)
    // Inside auto layout the box has to keep the size Figma arranged.
    const fixed = !!around.stack && !spin
    const bw = fixed ? w : size.x,
      bh = fixed ? h : size.y
    const i: Placement = {
      id: '',
      asset: id,
      x: round(fixed ? world.m02 : left),
      y: round(fixed ? world.m12 : top),
      w: clamp(round(bw), minSize, maxSize),
      h: clamp(round(bh), minSize, maxSize),
      explicitParent: true,
      ...(around.parent ? { parentFrame: around.parent.id } : {}),
      presentation: {
        ...kept,
        ...(tint ? { tint } : {}),
        ...(see < 0.999 ? { alpha: see } : {}),
      },
    }
    if (!Object.keys(i.presentation!).length) delete i.presentation
    if (tint) connect(i, 'tint', use.variable, tint)
    add(i, n)
    return true
  }
  function write(n: Live, around: Around, world: Matrix) {
    const data = n.textData
    let text = data?.characters || ''
    if (!text.trim()) return
    // The style that covers most letters is the one of the layer.
    const cut = n.derivedTextData?.truncationStartIndex ?? -1
    if (cut > 0 && cut < text.length) text = text.slice(0, cut).trimEnd() + '…'
    const ids = data?.characterStyleIDs || []
    let letters: { c: string; id: number }[] = []
    for (let at = 0; at < Math.min(text.length, 6000); ) {
      const c = String.fromCodePoint(text.codePointAt(at)!)
      letters.push({ c, id: ids[at] ?? 0 })
      at += c.length
    }
    const lists = data?.lines
    if (lists?.some((l) => l.lineType && l.lineType !== 'PLAIN')) {
      const numbers: number[] = []
      const lines: (typeof letters)[] = [[]]
      for (const v of letters) {
        lines.at(-1)!.push(v)
        if (v.c === '\n') lines.push([])
      }
      letters = lines.flatMap((line, k) => {
        const { lineType: t, indentationLevel: level = 1 } = lists[k] || {}
        if (t !== 'ORDERED_LIST') numbers.length = t === 'UNORDERED_LIST' ? level : 0
        if (t !== 'ORDERED_LIST' && t !== 'UNORDERED_LIST') return line
        let mark = '•  '
        if (t === 'ORDERED_LIST') {
          numbers.length = level
          numbers[level - 1] = (numbers[level - 1] || 0) + 1
          mark = numbers[level - 1] + '. '
        }
        return [
          ...[...('   '.repeat(Math.max(0, level - 1)) + mark)].map((c) => ({
            c,
            id: line[0]?.id ?? 0,
          })),
          ...line,
        ]
      })
    }
    const count = new Map<number, number>()
    for (const v of letters) if (v.c.trim()) count.set(v.id, (count.get(v.id) || 0) + 1)
    const [main] = [...count].sort((a, b) => b[1] - a[1])[0]
    const styleFor = (id: number) => {
      const own = id ? data?.styleOverrideTable?.find((s) => s.styleID === id) : undefined
      const style: TextLook = { ...n }
      for (const name of ['fontName', 'fontSize', 'fillPaints', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration'] as const)
        if (own?.[name] !== undefined) (style as Record<string, unknown>)[name] = own[name]
      const font = style.fontName || { family: 'Inter', style: 'Regular' }
      const family = knownFamily(font.family)
      if (!family) fonts.add(font.family)
      const meta = n.derivedTextData?.fontMetaData?.find(
        (f) => f.key.family === font.family && f.key.style === font.style,
      )
      const size = clamp(round(style.fontSize || 12), 6, 240)
      const natural = meta?.fontLineHeight || 1.21
      const line = style.lineHeight
      const leading =
        line?.units === 'PIXELS'
          ? line.value / size
          : line?.units === 'RAW'
            ? line.value
            : (natural * (line?.value ?? 100)) / 100
      const space = style.letterSpacing
      const tracking =
        space?.units === 'PIXELS'
          ? space.value
          : ((space?.value || 0) * size) / 100
      return {
        paints: shown(style.fillPaints).filter((p) => !pictured(p)),
        textCase: style.textCase,
        family: (family || font.family).slice(0, 100),
        weight: clamp(meta?.fontWeight || weightOf(font.style), 100, 900),
        italic: /italic|oblique/i.test(font.style),
        decoration:
          style.textDecoration === 'UNDERLINE'
            ? ('underline' as const)
            : style.textDecoration === 'STRIKETHROUGH'
              ? ('strike' as const)
              : undefined,
        size,
        leading: clamp(round(leading, 3), 0.5, 8),
        tracking: clamp(round(tracking, 3), -100, 500),
      }
    }
    const styles = new Map([...count.keys()].map((id) => [id, styleFor(id)]))
    const style = styles.get(main)!
    // Letters change with their case, one at a time, so ranges stay in place.
    text = ''
    const ranges: { start: number; end: number; id: number }[] = []
    letters.forEach(({ c, id }, k) => {
      const t = styles.get(id)?.textCase
      const next =
        t === 'UPPER' || (t === 'TITLE' && !letters[k - 1]?.c.trim())
          ? c.toUpperCase()
          : t === 'LOWER'
            ? c.toLowerCase()
            : c
      const last = ranges.at(-1)
      // Spaces between two styles go along with the first.
      const same = last && (last.id === id || !styles.has(id))
      if (same) last.end += next.length
      else ranges.push({ start: text.length, end: text.length + next.length, id })
      text += next
    })
    text = text.slice(0, 6000)
    const { paints, size } = style
    const colors = look(n, paints)
    if (!paints.length) return
    const align = (n.textAlignHorizontal || 'LEFT').toLowerCase()
    const vertical = n.textAlignVertical
    const { fillOpacity, ...rest } = colors
    const full = turned(world) ? 0 : spill(n)
    const i = make('Text', full ? { ...n, size: { x: sizeOf(n).x, y: full } } : n, around, world, {
      ...rest,
      ...edges(n),
      content: text,
      size,
      weight: style.weight,
      ...(style.family === 'Inter' ? {} : { family: style.family }),
      ...(style.italic ? { italic: true } : {}),
      ...(style.decoration ? { decoration: style.decoration } : {}),
      leading: style.leading,
      tracking: style.tracking,
      ...(align === 'left'
        ? {}
        : { textAlign: align === 'justified' ? 'justify' : (align as 'center' | 'right') }),
      ...(vertical === 'CENTER' ? { vertical: 'center' } : vertical === 'BOTTOM' ? { vertical: 'end' } : {}),
    })
    if (rest.noFill && !rest.fills) delete i.graphic!.noFill
    if (n.autoRename)
      i.graphic!.name =
        text.replace(/\s+/g, ' ').trim().slice(0, 60).trim() || 'Text'
    const plain = fillOpacity === undefined ? i.graphic! : { ...i.graphic!, fillOpacity }
    const spans = tidySpans(
      plain,
      ranges
        .filter((r) => r.id !== main && styles.has(r.id))
        .map(({ id, ...range }): Span => {
          const { paints: own, textCase: _, decoration, ...rest } = styles.get(id)!
          const paint = own[0]
          const fill = hex(paint?.type === 'SOLID' ? paint.color : paint?.stops?.[0]?.color)
          // Parts without paint of their own keep their place.
          const see = paint ? strength(paint) : 0
          const differs = JSON.stringify(own) !== JSON.stringify(paints)
          const token = differs && paint?.type === 'SOLID' && paint.colorVar?.value?.alias
            ? tokenFor(paint.colorVar, 'Colors', fill)
            : undefined
          return {
            ...range,
            ...rest,
            decoration: decoration ?? 'none',
            ...(differs ? { fill, ...(see < 0.999 ? { fillOpacity: see } : {}) } : {}),
            ...(token ? { tokens: { fill: token.id } } : {}),
          }
        }),
    )
    if (spans) i.graphic = { ...plain, spans }
    // One colour fades with its layer.
    else if (fillOpacity !== undefined)
      i.graphic!.opacity = round(i.graphic!.opacity * fillOpacity, 3)
    const uses = usesOf(n)
    if (paints[0].type === 'SOLID') connect(i, 'fill', paints[0].colorVar, i.graphic!.fill)
    connect(i, 'size', uses.get('FONT_SIZE'), i.graphic!.size)
    connect(i, 'family', uses.get('FONT_FAMILY'), i.graphic!.family)
    connect(i, 'weight', uses.get('FONT_STYLE'), i.graphic!.weight)
    add(i, n)
  }
  function flow(n: Live): Placement['presentation'] {
    const down = n.stackMode === 'VERTICAL'
    const wrap = n.stackWrap === 'WRAP'
    const spread = /^SPACE/.test(n.stackPrimaryAlignItems || '')
    // Automatic space has no minimum in Figma, whatever number is stored.
    const gap = spread ? 0 : round(clamp(n.stackSpacing || 0, 0, 3000))
    const cross = round(
      // Figma stores no number when both directions use the same space.
      clamp((Number.isFinite(n.stackCounterSpacing)
          ? n.stackCounterSpacing
          : n.stackSpacing) || 0, 0, 3000),
    )
    const all = n.stackPadding || 0
    const stroke =
      n.bordersTakeSpace && shown(n.strokePaints).length && n.strokeAlign !== 'OUTSIDE'
        ? n.strokeAlign === 'CENTER' ? 0.5 : 1
        : 0
    const edge = (own?: number) =>
      stroke * ((n.borderStrokeWeightsIndependent ? own : n.strokeWeight) ?? 0)
    const [pt, pr, pb, pl] = [
      (n.stackVerticalPadding ?? all) + edge(n.borderTopWeight),
      (n.stackPaddingRight ?? all) + edge(n.borderRightWeight),
      (n.stackPaddingBottom ?? all) + edge(n.borderBottomWeight),
      (n.stackHorizontalPadding ?? all) + edge(n.borderLeftWeight),
    ].map((v) => clamp(round(v), 0, 3000))
    const place = (v?: string) => (v === 'CENTER' ? 1 : v === 'MAX' ? 2 : 0)
    const main = spread ? 0 : place(n.stackPrimaryAlignItems)
    // Text baselines do not line up here, so the closest edge takes over.
    const baseline = () => {
      const list = n.kids.filter((c) => c.stackPositioning !== 'ABSOLUTE')
      const room = sizeOf(n).y - pt - pb
      const off = [0, 1, 2].map((side) =>
        list.reduce((sum, c) => {
          const at = pt + ((room - sizeOf(c).y) * side) / 2
          return sum + Math.abs((c.transform?.m12 ?? at) - at)
        }, 0),
      )
      return off.indexOf(Math.min(...off))
    }
    const side =
      n.stackCounterAlignItems === 'BASELINE'
        ? baseline()
        : place(n.stackCounterAlignItems)
    return {
      flow: 'Flex',
      ...(down ? { column: true, rowGap: gap } : { gap }),
      ...(wrap ? { wrap: true, [down ? 'gap' : 'rowGap']: cross } : {}),
      ...(spread ? { distribute: true } : {}),
      align: down ? main * 3 + side : side * 3 + main,
      ...(pl === pr ? (pl ? { px: pl } : {}) : { pl, pr }),
      ...(pt === pb ? (pt ? { py: pt } : {}) : { pt, pb }),
    }
  }
  function emit(n: Live, around: Around) {
    const world = times(around.world, n.transform || unit)
    const opacity = around.opacity * (n.opacity ?? 1)
    if (n.type === 'TEXT') return write(n, around, world)
    if (!boxes.has(n.type) && !outlines.has(n.type) && !shapes.has(n.type)) {
      if (n.type !== 'SLICE') skipped++
      return
    }
    if (drawn(n) && drawable(n) && art(n, around, world)) return
    if (outlines.has(n.type) && n.type !== 'LINE') {
      // A picture cut to a free shape keeps its box.
      if (!hasPicture(n)) return
    }
    if (n.type === 'LINE') {
      const stroke = shown(n.strokePaints).at(-1)
      if (!stroke) return
      const weight = n.strokeWeight ?? 1
      const thin = {
        ...n,
        size: { x: sizeOf(n).x, y: weight },
        fillPaints: n.strokePaints,
        strokePaints: [],
      }
      const lifted = times(world, { ...unit, m12: around.stack ? 0 : -weight })
      const i = make('Rectangle', thin, around, lifted, look(thin, shown(thin.fillPaints)))
      connect(i, 'fill', stroke.colorVar, i.graphic!.fill)
      add(i, n)
      return
    }
    const paints = shown(n.fillPaints)
    const first = paints.findIndex(pictured)
    const container = boxes.has(n.type)
    if (first === 0 && paints.length === 1 && !n.kids.length && isPlainEdge(n)) {
      picture(n, paints[0], around, world, false)
      return
    }
    const flat = around.flat || turned(world)
    const below = first < 0 ? paints : paints.slice(0, first)
    const nested = container || first >= 0
    const type = nested ? 'Frame' : n.type === 'ELLIPSE' ? 'Ellipse' : 'Rectangle'
    const i = make(type, n, around, world, {
      ...look(n, below),
      ...(n.type === 'ELLIPSE'
        ? nested
          ? { radius: 1500 }
          : {}
        : corners(n)),
      ...edges(n),
      ...(container && !n.frameMaskDisabled && !n.resizeToFit && n.type !== 'GROUP' && n.kids.length
        ? { clip: true }
        : {}),
    })
    if (i.graphic!.backdropBlur && i.graphic!.fillOpacity === undefined)
      i.graphic!.fillOpacity = 1
    const stacked = container && stackOf(n) && !flat && n.kids.length > 0
    if (stacked) i.presentation = { ...i.presentation, ...flow(n) }
    if (n.type === 'SYMBOL' && !around.parent) i.component = true
    bindBox(i, n, below[0])
    add(i, n)
    const inside: Around = {
      parent: i,
      stack: stacked ? n : undefined,
      world,
      opacity,
      flat,
    }
    if (first >= 0) {
      const cover = { ...n, transform: unit, opacity: 1, kids: [] }
      let plain: FigmaPaint[] = []
      const flush = () => {
        if (!plain.length) return
        const over = make('Rectangle', cover, inside, world, {
          ...look(n, plain),
          ...(n.type === 'ELLIPSE' ? { radius: 1500 } : corners(n)),
          name: 'Overlay',
        })
        over.presentation = {
          horizontal: 'both',
          vertical: 'both',
          ...(stacked ? { absolute: true } : {}),
        }
        add(over, n)
        plain = []
      }
      for (const p of paints.slice(first)) {
        if (pictured(p)) {
          flush()
          picture(cover, p, inside, world, true)
        } else plain.push(p)
      }
      flush()
      // The picture would cover a border that lies inside the box.
      const inner = i.graphic!.effects?.Border,
        lines = i.graphic!.shadows?.filter((s) => s.inset)
      if (inner || lines?.length) {
        const edge = make('Rectangle', cover, inside, world, {
          noFill: true,
          ...(n.type === 'ELLIPSE' ? { radius: 1500 } : corners(n)),
          ...(inner ? { effects: { Border: inner } } : {}),
          ...(lines?.length ? { shadows: lines } : {}),
          name: 'Border',
        })
        edge.presentation = {
          horizontal: 'both',
          vertical: 'both',
          ...(stacked ? { absolute: true } : {}),
        }
        add(edge, n)
        if (inner) delete i.graphic!.effects!.Border
        if (lines?.length)
          i.graphic!.shadows = i.graphic!.shadows!.filter((s) => !s.inset)
      }
    }
    let clipped: Around | undefined
    for (const c of n.kids) {
      if (c.mask) {
        const at = times(world, c.transform || unit)
        const holder = make('Frame', { ...c, name: nameOf(c, 'Mask') }, inside, at, {
          noFill: true,
          clip: true,
          ...(c.type === 'ELLIPSE' ? { radius: 1500 } : corners(c)),
        })
        add(holder, c)
        // Children keep their place in the group, not in the mask.
        clipped = { ...inside, parent: holder, stack: undefined }
        continue
      }
      emit(c, clipped || inside)
    }
  }
  const isPlainEdge = (n: Live) =>
    !shown(n.strokePaints).length &&
    !(n.effects || []).some((e) => e.visible !== false)

  const above = (n: Raw): Matrix => {
    let m = unit
    for (
      let p = byId.get(key(n.parentIndex?.guid)), depth = 0;
      p && p.type !== 'CANVAS' && p.type !== 'DOCUMENT' && depth < 60;
      p = byId.get(key(p.parentIndex?.guid)), depth++
    )
      m = times(p.transform || unit, m)
    return m
  }
  for (const id of source.roots) {
    const raw = byId.get(id)
    if (!raw) continue
    const live = grow({ ...raw, visible: true }, [], new Map(), 1, [])
    if (live)
      emit(live, { world: above(raw), opacity: 1, flat: false })
  }
  return {
    items,
    arts: [...arts.values()],
    pictures: [...pictures.values()],
    tokens: [...new Set(made.values())].filter((t) => !existing.includes(t)),
    missing,
    skipped,
    fonts: [...fonts],
  }
}
// A neutral box where a picture could not be loaded.
export function placeholder(
  i: Placement,
  name: string,
  shape: Pick<Picture, 'radii' | 'ellipse'>,
): Placement {
  const { angle, alpha, ...presentation } = i.presentation || {}
  const [tl, tr, br, bl] = shape.radii
  const even = tl === tr && tr === br && br === bl
  return {
    ...i,
    asset: i.id,
    presentation,
    graphic: {
      type: shape.ellipse ? 'Ellipse' : 'Rectangle',
      name,
      fill: '#d8d8de',
      content: '',
      size: 16,
      radius: even ? tl : 0,
      ...(even ? {} : { radiusTL: tl, radiusTR: tr, radiusBR: br, radiusBL: bl }),
      weight: 400,
      opacity: alpha ?? 1,
      rotation: angle ?? 0,
    },
  }
}
const weights: [RegExp, number][] = [
  [/thin|hairline/i, 100],
  [/(extra|ultra)[ -]?light/i, 200],
  [/light/i, 300],
  [/(semi|demi)[ -]?bold/i, 600],
  [/(extra|ultra)[ -]?bold/i, 800],
  [/black|heavy/i, 900],
  [/bold/i, 700],
  [/medium/i, 500],
]
const weightOf = (style: string) =>
  weights.find(([name]) => name.test(style))?.[1] ?? 400
