import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import type { Format, Reading, Writing } from '../../work/files'
import { between, childrenOf, itemId, limits, type Item, type Items } from '../../work/model'
import { kid, kids, attr, every, nameOf, escapeXml as xml, type Element } from '../../work/xml'
import { schema, paint, dimensions, pages, words, ref, type Block, type End, type Link, type Page, type Point, type Side } from './schema'
import { scene, rotate, minus, plus, pointsBox } from './geometry'
import { parseMermaid, mermaid } from './mermaid'
import { hexColor as color, readLabel, writeLabel } from './html-label'
import { exchangeXml } from './exchange-xml'
import { embeddedStencil, namedStencil } from './stencil'
import { Notes } from './notes'

function binary(bytes: Uint8Array) {
  let result = ''
  for (let i = 0; i < bytes.length; i += 32768) result += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(result)
}
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const coordinate = (v: unknown, fallback = 0) => {
  const n = typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN
  return Number.isFinite(n) ? Math.max(-1e7, Math.min(1e7, n)) : fallback
}
const clamp = (v: unknown, lo: number, hi: number, fallback: number) => Math.min(hi, Math.max(lo, coordinate(v, fallback)))
const opacity = (v: unknown) => v == null ? undefined : clamp(v, 0, 100, 100) / 100
const boundedSize = (v: unknown, fallback: number) => clamp(v, 0.01, 1e6, fallback)
const units = (v: unknown) => clamp(v, 1, 500, 15)
const oneOf = <T extends string>(v: unknown, choices: readonly T[]) => choices.find((c) => c === v)
const palette: Record<string, string> = {
  rectangle: 'rectangle',
  rounded: 'rectangle',
  ellipse: 'ellipse',
  diamond: 'rhombus',
  parallelogram: 'parallelogram',
  cylinder: 'cylinder',
  document: 'document',
  cloud: 'cloud',
  actor: 'umlActor',
  hexagon: 'hexagon',
  triangle: 'triangle',
  note: 'note',
  text: 'text',
  picture: 'image',
}
const arrows: Record<string, string> = {
  none: 'none',
  open: 'open',
  arrow: 'block',
  circle: 'oval',
  one: 'ERone',
  many: 'ERmany',
  zeroMany: 'ERzeroToMany',
  oneMany: 'ERoneToMany',
  zeroOne: 'ERzeroToOne',
  inheritance: 'block',
  composition: 'diamond',
  aggregation: 'diamond',
}
const mxSide: Record<Side, string> = { left: '0,0.5', right: '1,0.5', top: '0.5,0', bottom: '0.5,1' }
function connection(p: End, dir: string, items: Items) {
  if (!('id' in p)) return {}
  const table = items.get(p.id) as Block | undefined
  const row = table?.type === 'table' && p.row !== undefined ? table.rows[p.row] : undefined
  if (row) return { [dir + 'X']: p.side === 'left' ? 0 : 1, [dir + 'Y']: 0.5 }
  const side = p.side && mxSide[p.side].split(',').map(Number)
  const x = p.anchor?.x ?? side?.[0], y = p.anchor?.y ?? side?.[1]
  if (x === undefined || y === undefined) return {}
  return { [dir + 'X']: x, [dir + 'Y']: y, [dir + 'Dx']: p.offset?.x, [dir + 'Dy']: p.offset?.y }
}
const point = (p: Point, as = '') => `<mxPoint x="${p.x}" y="${p.y}"${as ? ' as="' + as + '"' : ''}/>`
const waypoints = (ps?: Point[]) => (ps?.length ? '<Array as="points">' + ps.map((p) => point(p)).join('') + '</Array>' : '')
async function dataURL(id: string, w: Writing) {
  const pic = await w.picture(id)
  return pic ? 'data:' + pic.type + ';base64,' + binary(pic.bytes) : ''
}
async function picture(url: unknown, r: Reading, notes: Notes) {
  if (typeof url === 'string') {
    const m = url.match(/^data:image\/(?:png|jpeg|gif|webp|svg\+xml)(?:;base64)?,([a-z0-9+/=\s]+)$/i)
    try {
      if (m) return await r.keep(decode(m[1]))
      if (url.startsWith('data:image/svg+xml,')) return await r.keep(strToU8(decodeURIComponent(url.slice('data:image/svg+xml,'.length))))
    } catch {}
  }
  notes.add('A missing, external or unreadable image was skipped.')
}

type MxStyle = Record<string, string | number | undefined>
function mxStyle(raw: string) {
  const style: MxStyle = Object.create(null)
  let name = ''
  for (const entry of raw.replace(/(image=data:image\/[^;,]+);base64,/gi, '$1,').split(';')) {
    const i = entry.indexOf('=')
    if (i < 0) {
      if (entry) name = entry
    } else if (/^[a-z][\w-]*$/i.test(entry.slice(0, i))) style[entry.slice(0, i)] = entry.slice(i + 1)
  }
  return { style, name }
}
const styleText = (style: MxStyle, name = '') => (name ? name + ';' : '') +
  Object.entries(style).filter(([, v]) => v !== undefined).map(([k, v]) => k + '=' + String(v).replaceAll(';', '') + ';').join('')
const mxColor = (c?: string) => c?.length === 9 && c.endsWith('00') ? 'none' : c?.slice(0, 7)
const mxId = (id: string) => 'hf_' + id
const mxValue = (value: string) => xml(value).replaceAll('\n', '&#10;')
const gradientSide = { north: 'top', south: 'bottom', east: 'right', west: 'left' } as const

async function writeMx(items: Items, w: Writing, compressed: boolean) {
  const notes = new Notes(), diagrams: string[] = [], inside = childrenOf(items.values())
  for (const p of pages(items)) {
    const cells = ['<mxCell id="0"/>']
    if (p.look === 'sketch') notes.add('Hand-drawn lines became clean strokes.')
    const entries = scene(items, p, inside, true).entries
    if (!entries.size || [...entries.values()].some(({ item }) => item.in === p.id && !item.mx?.layer))
      cells.push('<mxCell id="1" parent="0"/>')
    const reserved = new Set(entries.keys())
    const spare = (base: string) => {
      let id = base, suffix = 0
      while (reserved.has(id)) id = base + '_' + ++suffix
      reserved.add(id)
      return mxId(id)
    }
    const rows = new Map<string, string[]>()
    for (const { item: n } of entries.values()) {
      if (n.type === 'table') rows.set(n.id, n.rows.map((_, i) => spare(n.id + '_row_' + i)))
    }
    for (const { item: entry } of entries.values()) {
      const n = items.get(entry.id) as Block | Link
      const id = mxId(n.id), mx = n.mx
      const parent = mx?.layer ? '0' : mx?.edgeParent && entries.has(mx.edgeParent) ? mxId(mx.edgeParent) : n.in === p.id ? '1' : mxId(n.in!)
      const { style, name } = mxStyle(mx?.style ?? '')
      const { stroke, fill } = paint(n, p)
      Object.assign(style, {
        strokeColor: mxColor(stroke), strokeWidth: n.weight ?? 1.6,
        dashed: n.dash === 'dashed' || n.dash === 'dotted' ? 1 : undefined,
        dashPattern: n.dashPattern?.join(' ') ?? (n.dash === 'dotted' ? '1 5' : undefined),
        opacity: n.opacity === undefined ? undefined : n.opacity * 100,
        strokeOpacity: n.strokeOpacity === undefined ? undefined : n.strokeOpacity * 100,
        fillOpacity: n.fillOpacity === undefined ? undefined : n.fillOpacity * 100,
        shadow: n.shadow === undefined ? undefined : Number(n.shadow), locked: n.locked === undefined ? undefined : Number(n.locked),
      })
      const base = `id="${id}" parent="${parent}"${n.hidden ? ' visible="0"' : ''}${mx?.collapsed || (n.type === 'group' && n.collapsed) ? ' collapsed="1"' : ''}`
      const labelRuns = n.type === 'link' ? n.text && n.label === n.text.map((run) => run.text).join('') ? n.text : undefined : n.type === 'ink' ? undefined : n.text
      const rich = !!labelRuns?.some(({ text, ...style }) => Object.values(style).some((v) => v !== undefined))
      const label = n.type === 'link' ? n.label ?? '' : n.type === 'ink' ? '' : labelRuns?.map((run) => run.text).join('') ?? ''
      const value = ` value="${mxValue(rich ? writeLabel(labelRuns!) : label)}"`
      style.html = rich ? 1 : undefined
      if (mx?.layer) {
        cells.push(`<mxCell ${base}${value} style="${xml(styleText(style, name))}"/>`)
        continue
      }
      if (n.type === 'link' || n.type === 'ink') {
        if (n.excal?.fill && n.excal.fill !== '#ffffff00') notes.add('A freeform fill was omitted.')
        const pts = n.type === 'ink' ? n.points.map((pt) => plus(pt, dimensions(n))) : undefined
        const l = n.type === 'link' ? n : undefined
        const a = pts?.[0] ?? l!.from, b = pts?.at(-1) ?? l!.to
        const endpoint = (e: End, key: string, fallback?: string) => {
          if ('id' in e) {
            if (!entries.has(e.id)) return ''
            const row = rows.get(e.id)?.[e.row ?? -1]
            return ' ' + key + '="' + (row ?? mxId(e.id)) + '"'
          }
          return fallback && entries.has(fallback) ? ' ' + key + '="' + mxId(fallback) + '"' : ''
        }
        const start = l?.start ?? 'none', end = l ? l.end ?? 'arrow' : 'none'
        const nativeHead = (key: string, head: string) => mx && mxHead(style, key) === head ? style[key + 'Arrow'] : arrows[head]
        const marker = (key: string, head: string) => head === 'inheritance' || head === 'aggregation' ? 0 : style[key + 'Fill']
        const labelAt = l?.labelAt
        Object.assign(style, {
          startArrow: nativeHead('start', start), endArrow: nativeHead('end', end),
          startFill: marker('start', start), endFill: marker('end', end),
          curved: l?.line === 'curved' ? 1 : undefined,
          edgeStyle: l?.line === 'elbow' ? style.edgeStyle ?? 'orthogonalEdgeStyle' : undefined,
          fontColor: l?.labelStyle?.color, fontSize: l?.labelStyle?.size,
          fontFamily: l?.labelStyle?.font, labelBackgroundColor: l?.labelStyle?.background,
          ...connection(a, 'exit', items), ...connection(b, 'entry', items),
        })
        if (pts) notes.add('Pencil strokes became polylines.')
        const original = mx?.originalPosition
        const x = original?.x ?? (labelAt ? labelAt.fraction * 2 - 1 : 0), y = labelAt?.distance ?? original?.y ?? 0
        const offset = labelAt?.offset ?? mx?.offset
        const sourcePoint = 'x' in a ? a : mx?.sourcePoint, targetPoint = 'x' in b ? b : mx?.targetPoint
        cells.push(`<mxCell ${base}${value} edge="1"${endpoint(a, 'source', mx?.source)}${endpoint(b, 'target', mx?.target)} style="${xml(styleText(style, name))}"><mxGeometry x="${x}" y="${y}"${!mx || mx.relative ? ' relative="1"' : ''} as="geometry">${sourcePoint ? point(sourcePoint, 'sourcePoint') : ''}${targetPoint ? point(targetPoint, 'targetPoint') : ''}${waypoints(pts?.slice(1, -1) ?? l?.via)}${offset ? point(offset, 'offset') : ''}</mxGeometry></mxCell>`)
        for (const [text, x] of [[l?.startLabel, -0.68], [l?.endLabel, 0.68]] as const) if (text)
          cells.push(`<mxCell id="${spare(n.id + '_label')}" parent="${id}" vertex="1" value="${mxValue(text)}" style="edgeLabel;align=center;verticalAlign=middle;"><mxGeometry x="${x}" y="13" width="1" height="1" relative="1" as="geometry"/></mxCell>`)
        continue
      }
      const { x, y, w: width, h: height } = dimensions(n)
      let shape = n.type === 'table' ? 'table' : n.type === 'group'
        ? n.kind === 'swimlane' ? 'swimlane' : n.kind === 'container' || n.kind === 'frame' ? 'rectangle' : 'group'
        : palette[n.shape ?? 'rounded'] ?? 'rectangle'
      if (n.type === 'shape' && n.shape === 'icon') notes.add('An icon became a box.')
      if (n.type === 'shape' && n.lifeline) notes.add('Sequence lifelines and activations were omitted.')
      if (!mx && n.type === 'shape' && n.symbol) shape = n.symbol
      if (mx?.initial === shape) shape = String(style.shape ?? name ?? shape) || shape
      const labelBox = n.labelBox
      Object.assign(style, {
        shape, fillColor: mxColor(fill), rotation: n.rotation ?? 0,
        flipH: n.flipX === undefined ? undefined : Number(n.flipX), flipV: n.flipY === undefined ? undefined : Number(n.flipY),
        gradientColor: n.gradient ? mxColor(n.gradient.color) : undefined,
        gradientDirection: Object.entries(gradientSide).find(([, dir]) => dir === n.gradient?.direction)?.[0],
        fontSize: n.size ?? 15, fontColor: mxColor(n.color ?? '#202b41'), fontFamily: n.font,
        align: n.align ?? 'center', verticalAlign: labelBox?.vertical,
        whiteSpace: labelBox?.wrap === false ? undefined : 'wrap',
        horizontal: labelBox?.horizontal === undefined ? undefined : Number(labelBox.horizontal),
        rounded: n.radius || (n.type === 'shape' && (n.shape ?? 'rounded') === 'rounded') ? 1 : 0,
        absoluteArcSize: !mx && n.radius !== undefined ? 1 : style.absoluteArcSize,
        arcSize: !mx && n.radius !== undefined ? n.radius * 2 : style.arcSize,
        startSize: n.type === 'table' ? 36 : n.type === 'group' && n.header !== undefined ? n.header : style.startSize,
        childLayout: n.type === 'table' ? 'tableLayout' : style.childLayout,
        container: n.type === 'table' ? 1 : style.container,
        rowLines: n.type === 'table' ? 0 : style.rowLines,
        swimlaneFillColor: n.type === 'group' ? mxColor(n.bodyFill) : undefined,
        direction: !mx && shape === 'triangle' ? 'north' : style.direction,
        fontStyle: undefined,
      })
      if (!mx && labelBox?.padding) {
        const [top, right, bottom, left] = labelBox.padding
        Object.assign(style, { spacingTop: top, spacingRight: right, spacingBottom: bottom, spacingLeft: left })
      }
      if (n.type === 'shape' && n.picture) {
        const url = await dataURL(n.picture, w)
        if (url) style.image = url.replace(';base64', '')
        else notes.add('A missing picture was omitted.')
      }
      const position = mx?.relative && mx.originalPosition ? mx.originalPosition : labelBox?.offset && !mx ? minus({ x, y }, labelBox.offset) : { x, y }
      const offset = mx?.offset ?? (!mx ? labelBox?.offset : undefined)
      const alternate = mx?.alternate
      if (shape === 'group') {
        delete style.shape
        delete style.strokeColor
        delete style.fillColor
      }
      cells.push(`<mxCell ${base}${value} vertex="1" style="${xml(styleText(style, shape === 'group' ? 'group' : ''))}"><mxGeometry x="${position.x}" y="${position.y}" width="${width}" height="${height}"${mx?.relative ? ' relative="1"' : ''} as="geometry">${offset ? point(offset, 'offset') : ''}${alternate ? `<mxRectangle as="alternateBounds" x="${alternate.x}" y="${alternate.y}" width="${alternate.w}" height="${alternate.h}"/>` : ''}</mxGeometry></mxCell>`)
      if (n.type === 'table') {
        const step = Math.max(1, (height - 36) / Math.max(1, n.rows.length))
        const rowStyle = 'shape=tableRow;horizontal=0;startSize=0;swimlaneHead=0;swimlaneBody=0;fillColor=none;top=1;right=0;bottom=0;left=0;portConstraint=eastwest;'
        const colStyle = 'shape=partialRectangle;connectable=0;fillColor=none;top=0;right=0;bottom=0;left=0;verticalAlign=middle;overflow=hidden;fontSize=13;'
        for (const [i, row] of n.rows.entries()) {
          const rowId = rows.get(n.id)![i], column = row.type ? width * 0.65 : width
          cells.push(`<mxCell id="${rowId}" parent="${id}" vertex="1" style="${rowStyle}"><mxGeometry x="0" y="${36 + step * i}" width="${width}" height="${step}" as="geometry"/></mxCell>`)
          const align = (right: boolean) => right ? 'align=right;spacingRight=8;' : 'align=left;spacingLeft=8;'
          const cell = (text: string, x: number, w: number, right: boolean) =>
            `<mxCell id="${spare(n.id + '_cell')}" parent="${rowId}" vertex="1" value="${mxValue(text)}" style="${colStyle}${align(right)}"><mxGeometry x="${x}" width="${w}" height="${step}" as="geometry"/></mxCell>`
          cells.push(cell([row.key, row.name].filter(Boolean).join('  '), 0, column, false))
          if (row.type) cells.push(cell(row.type, column, width - column, true))
        }
      }
    }
    const model = `<mxGraphModel${p.background ? ' background="' + p.background + '"' : ''}${p.width ? ' pageWidth="' + p.width + '"' : ''}${p.height ? ' pageHeight="' + p.height + '"' : ''}><root>` + cells.join('') + '</root></mxGraphModel>'
    diagrams.push(`<diagram id="${p.id}" name="${xml(p.name)}">${compressed ? binary(deflateSync(strToU8(encodeURIComponent(model)))) : model}</diagram>`)
  }
  return { data: '<mxfile>' + diagrams.join('') + '</mxfile>', notes: notes.list() }
}
class Importer {
  items: Item[] = []
  notes = new Notes()
  keys = new Set<string>()
  used = new Set<string>()
  nextId = 0
  at = 'a0'
  fresh(key: string) {
    let id = key.replace(/^hf_/, '')
    if (this.keys.has(key) || !itemId.test(id) || this.used.has(id)) {
      do id = 'item' + this.nextId++
      while (this.used.has(id))
    }
    this.keys.add(key)
    this.used.add(id)
    return id
  }
  add(id: string, type: string, data: Record<string, unknown>) {
    if (this.items.length >= limits.items) throw Error('This diagram has too many items.')
    this.items.push({ id, at: this.at, type, ...data })
    this.at = between(this.at)
  }
  result() {
    if (!this.items.length) throw Error('No diagram found.')
    return { items: this.items, notes: this.notes.list() }
  }
}
const mxPoint = (e?: Element): Point => ({ x: coordinate(attr(e, 'x')), y: coordinate(attr(e, 'y')) })
const mxFlag = (value: unknown) => value === '1' ? true : value === '0' ? false : undefined
function mxHead(style: MxStyle, k: string) {
  const h = style[k + 'Arrow']
  if (String(style[k + 'Fill']) === '0' && ['block', 'blockThin', 'diamond', 'diamondThin'].includes(String(h))) return String(h).startsWith('block') ? 'inheritance' : 'aggregation'
  if (h === 'diamond' || h === 'diamondThin') return 'composition'
  if (h === 'classic' || h === 'classicThin' || h === 'blockThin') return 'arrow'
  if (h === 'openThin') return 'open'
  return Object.keys(arrows).find((t) => arrows[t] === h) ?? (h && h !== 'none' ? 'open' : k === 'end' && h === undefined ? 'arrow' : 'none')
}
const aliases: Record<string, string> = {
  rect: 'rectangle', label: 'rectangle', cylinder3: 'cylinder', edgeLabel: 'text', waypoint: 'ellipse',
  startState: 'ellipse', endState: 'ellipse', table: 'rectangle', tableRow: 'rectangle',
  umlClass: 'rectangle', umlInterface: 'rectangle', umlObject: 'rectangle', umlLifeline: 'rectangle',
  umlFrame: 'rectangle', line: 'rectangle', partialRectangle: 'rectangle', process: 'rectangle',
  cube: 'rectangle', step: 'rectangle', trapezoid: 'rectangle', singleArrow: 'rectangle',
  doubleArrow: 'rectangle', card: 'note', folder: 'rectangle', message: 'rectangle',
}
const logoShape = /(?:^|\.)(?:aws\w*|azure|gcp\w*|google\w*|cisco\w*|salesforce|atlassian|ibm|office|mscae|vmware|kubernetes|alibaba|oracle|sap|citrix|dell|huawei|veeam)(?:\.|$)/i
function simpleStencil(name: string, s: MxStyle, dims: { w: number; h: number }) {
  const stroke = (d: string) => ({ d, fill: 'none' as const, stroke: 'stroke' as const })
  const face = (d: string, border = true) => ({ d, fill: 'fill' as const, stroke: (border ? 'stroke' : 'none') as 'stroke' | 'none' })
  const rect = 'M0 0L100 0L100 100L0 100Z'
  let paths: (ReturnType<typeof stroke> | ReturnType<typeof face>)[] | undefined
  switch (name) {
    case 'tableRow': case 'partialRectangle': {
      const sides = [['top', 'M0 0L100 0'], ['right', 'M100 0L100 100'], ['bottom', 'M0 100L100 100'], ['left', 'M0 0L0 100']]
      paths = [face(rect, false), ...sides.filter(([side]) => s[side] !== '0').map(([, d]) => stroke(d))]
      break
    }
    case 'line':
      paths = [stroke(s.direction === 'north' || s.direction === 'south' ? 'M50 0L50 100' : 'M0 50L100 50')]
      break
    case 'process':
      paths = [face(rect), stroke('M12 0L12 100M88 0L88 100')]
      break
    case 'umlLifeline': {
      paths = [stroke('M50 25L50 100'), face('M0 0L100 0L100 25L0 25Z')]
      break
    }
    case 'umlFrame': {
      const width = clamp(coordinate(s.width, 70) / dims.w * 100, 10, 100, 40)
      const height = clamp(coordinate(s.height, 30) / dims.h * 100, 3, 100, 20)
      paths = [stroke(rect), face(`M0 0L${width} 0L${width} ${height * 0.6}L${width * 0.9} ${height}L0 ${height}Z`)]
      break
    }
    case 'umlClass':
    case 'umlInterface':
    case 'umlObject':
      paths = [face(rect), stroke('M0 30L100 30')]
      break
    case 'endState':
      paths = [face('M0 50A50 50 0 1 0 100 50A50 50 0 1 0 0 50Z'), stroke('M15 50A35 35 0 1 0 85 50A35 35 0 1 0 15 50Z')]
      break
    case 'step':
      paths = [face('M0 0L80 0L100 50L80 100L0 100L20 50Z')]
      break
    case 'trapezoid':
      paths = [face('M20 0L80 0L100 100L0 100Z')]
      break
    case 'mxgraph.arrows2.arrow':
    case 'singleArrow':
      paths = [face('M0 25L65 25L65 0L100 50L65 100L65 75L0 75Z')]
      break
    case 'doubleArrow':
      paths = [face('M0 50L30 0L30 25L70 25L70 0L100 50L70 100L70 75L30 75L30 100Z')]
      break
    case 'mxgraph.basic.pie': case 'mxgraph.basic.arc': case 'mxgraph.basic.partConcEllipse': {
      const start = coordinate(s.startAngle), end = coordinate(s.endAngle, 0.25)
      const span = ((end - start) % 1 + 1) % 1 || 1, large = span > 0.5 ? 1 : 0
      const at = (turn: number, radius: number) => {
        const angle = (turn - 0.25) * Math.PI * 2
        return (50 + radius * Math.cos(angle)) + ' ' + (50 + radius * Math.sin(angle))
      }
      const arc = (r: number) => span === 1
        ? 'A' + r + ' ' + r + ' 0 0 1 ' + at(start + 0.5, r) + 'A' + r + ' ' + r + ' 0 0 1 ' + at(start, r)
        : 'A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + at(end, r)
      const segment = 'M' + at(start, 50) + arc(50)
      if (name === 'mxgraph.basic.arc') paths = [stroke(segment)]
      else if (name === 'mxgraph.basic.pie') paths = [face(segment + (span === 1 ? 'Z' : 'L50 50Z'))]
      else {
        const inner = clamp(s.arcWidth, 0, 0.5, 0.2) * 100, radius = 50 - inner
        paths = [face(segment + 'L' + at(end, radius) + 'A' + radius + ' ' + radius + ' 0 ' + large + ' 0 ' + at(start, radius) + 'Z')]
      }
      break
    }
    case 'mxgraph.mockup.markup.curlyBrace':
      paths = [stroke('M100 0C15 0 75 50 0 50C75 50 15 100 100 100')]
      break
    case 'switch':
      paths = [stroke('M0 70L25 70M75 70L100 70M30 65L72 30'), face('M25 70A5 5 0 1 0 35 70A5 5 0 1 0 25 70Z'), face('M65 70A5 5 0 1 0 75 70A5 5 0 1 0 65 70Z')]
      break
    case 'mxgraph.mockup.forms.rrect': case 'mxgraph.mockup.containers.rrect': case 'mxgraph.bootstrap.rrect':
      paths = [face('M6 0L94 0Q100 0 100 6L100 94Q100 100 94 100L6 100Q0 100 0 94L0 6Q0 0 6 0Z')]
      break
    case 'mxgraph.mockup.forms.anchor': case 'mxgraph.mockup.containers.anchor':
      paths = [face('M0 50A50 50 0 1 0 100 50A50 50 0 1 0 0 50Z')]
      break
    case 'cube':
      paths = [face('M0 20L20 0L100 0L100 80L80 100L0 100Z'), stroke('M0 20L80 20L100 0M80 20L80 100')]
      break
    case 'folder':
      paths = [face('M0 0L40 0L48 16L100 16L100 100L0 100Z')]
      break
    case 'message':
      paths = [face(rect), stroke('M0 0L50 55L100 0')]
      break
    case 'mxgraph.bpmn.task':
      paths = [face('M10 0L90 0Q100 0 100 10L100 90Q100 100 90 100L10 100Q0 100 0 90L0 10Q0 0 10 0Z')]
      break
    case 'mxgraph.bpmn.gateway2': {
      paths = [face('M50 0L100 50L50 100L0 50Z')]
      if (s.symbol === 'exclusiveGw') paths.push(stroke('M36 36L64 64M36 64L64 36'))
      if (s.symbol === 'parallelGw') paths.push(stroke('M50 31L50 69M31 50L69 50'))
      break
    }
    case 'mxgraph.bpmn.event': {
      paths = [face('M0 50A50 50 0 1 0 100 50A50 50 0 1 0 0 50Z')]
      if (s.outline === 'intermediate') paths.push(stroke('M7 50A43 43 0 1 0 93 50A43 43 0 1 0 7 50Z'))
      if (s.symbol === 'message') paths.push(stroke('M25 35L75 35L75 65L25 65ZM25 35L50 51L75 35'))
      if (s.symbol === 'timer') paths.push(stroke('M27 50A23 23 0 1 0 73 50A23 23 0 1 0 27 50ZM50 34L50 50L61 56'))
      break
    }
  }
  return paths ? { w: 100, h: 100, paths } : undefined
}

async function readMx(bytes: Uint8Array, r: Reading) {
  const doc = exchangeXml(strFromU8(bytes)), result = new Importer()
  let left = limits.file
  const load = (text: string) => {
    const input = text.trim()
    if (!input) return undefined
    const body = input.startsWith('<') ? input : decodeURIComponent(strFromU8(inflateSync(decode(input), { out: new Uint8Array(left + 1) })))
    left -= body.length
    if (left < 0) throw Error('This diagram is too large.')
    return kid(exchangeXml(body), 'mxGraphModel')
  }
  const root = kids(doc)[0]
  if (!root) throw Error('No diagram found.')
  const source: { d?: Element; model?: Element; title?: string; image?: string }[] = []
  const library = nameOf(root) === 'mxlibrary'
  if (library) {
    const entries = JSON.parse(root.textContent ?? '[]')
    if (!Array.isArray(entries)) throw Error('No diagram found.')
    for (const entry of entries) if (entry && typeof entry === 'object') {
      const title = typeof entry.title === 'string' ? entry.title : undefined
      if (typeof entry.xml === 'string') source.push({ title, model: load(entry.xml) })
      else if (typeof entry.data === 'string') source.push({ title, image: entry.data })
    }
  } else if (nameOf(root) === 'mxGraphModel') source.push({ model: root })
  else {
    const content = nameOf(root) === 'svg' ? attr(root, 'content') : undefined
    const d = content && !every(root, 'diagram').length ? exchangeXml(content) : doc
    for (const e of every(d, 'diagram')) source.push({ d: e })
  }
  const images = new Map<string, Promise<string | undefined>>()
  const keep = (image: string) => {
    if (!images.has(image)) images.set(image, picture(image, r, result.notes))
    return images.get(image)
  }
  for (const [index, { d, model: direct, title, image }] of source.entries()) {
    result.keys.clear()
    const page = result.fresh(attr(d, 'id') ?? 'page' + (index ? index + 1 : ''))
    const m = direct ?? kid(d, 'mxGraphModel') ?? load(d?.textContent ?? '')
    const cells = kids(kid(m, 'root')).flatMap((e) => nameOf(e) === 'mxCell' ? [e] : kids(e, 'mxCell'))
    result.add(page, 'page', {
      name: (title ?? attr(d, 'name') ?? 'Page ' + (index + 1)).slice(0, 200),
      background: color(attr(m, 'background')),
      width: attr(m, 'pageWidth') ? boundedSize(attr(m, 'pageWidth'), 850) : undefined,
      height: attr(m, 'pageHeight') ? boundedSize(attr(m, 'pageHeight'), 1100) : undefined,
      exchange: library ? 'drawio-library' : 'drawio',
    })
    if (image) result.add(result.fresh('image'), 'shape', { in: page, shape: 'picture', picture: await keep(image), text: [{ text: title?.slice(0, 100000) ?? '' }] })
    type Cell = { e: Element; g?: Element; key: string; id: string; parent: string; edge: boolean; vertex: boolean; layer: boolean }
    const keyOf = (c?: Element) => attr(c, 'id') ?? attr(c?.parentNode as Element | undefined, 'id')
    const rootId = keyOf(cells.find((c) => !attr(c, 'parent') && !attr(c, 'vertex') && !attr(c, 'edge')) ?? cells[0]!) ?? '0'
    const byKey = new Map<string, Cell>()
    const imported: Cell[] = []
    const hasLayers = cells.filter((c) => attr(c, 'parent') === rootId && !attr(c, 'vertex') && !attr(c, 'edge')).length > 1
    for (const [i, e] of cells.entries()) {
      const key = keyOf(e) ?? 'cell' + i, parent = attr(e, 'parent') ?? ''
      const edge = attr(e, 'edge') === '1', vertex = attr(e, 'vertex') === '1'
      const layer = !edge && !vertex && parent === rootId && (hasLayers || attr(e, 'visible') === '0' || !!attr(e, 'value'))
      if (!edge && !vertex && !layer) continue
      const c = { e, key, parent, g: kid(e, 'mxGeometry'), id: result.fresh(key), edge, vertex, layer }
      if (!byKey.has(key)) byKey.set(key, c)
      imported.push(c)
    }
    const containers = new Set(imported.map((c) => byKey.get(c.parent)).filter((c) => c && !c.edge))
    function parentFor(c: Cell): Cell | undefined {
      const p = byKey.get(c.parent)
      const seen = new Set([c])
      for (let up = p, depth = 0; up; up = byKey.get(up.parent), depth++) {
        if (seen.has(up) || depth >= 57) {
          result.notes.add('An invalid group was moved to the page.')
          return undefined
        }
        seen.add(up)
      }
      return p?.edge ? parentFor(p) : p
    }
    for (const c of imported) {
      const { e, g, id, edge, layer } = c
      const parent = parentFor(c), parentEdge = byKey.get(c.parent)
      const raw = attr(e, 'style') ?? '', { style, name } = mxStyle(raw)
      const s = String(style.shape ?? name) || 'rectangle'
      const image = typeof style.image === 'string' ? style.image : undefined
      delete style.image
      for (const key in style) if (key !== 'shape' && /(?:url\s*\(|https?:|data:|javascript:)/i.test(String(style[key]))) delete style[key]
      const label = attr(e, 'value') ?? attr(e.parentNode as Element, 'label') ?? ''
      const fontStyle = coordinate(style.fontStyle)
      const base = { bold: !!(fontStyle & 1) || undefined, italic: !!(fontStyle & 2) || undefined, underline: !!(fontStyle & 4) || undefined, strike: !!(fontStyle & 8) || undefined }
      const text = style.html === '1' ? readLabel(label, base) : label ? [{ ...base, text: label.slice(0, 100000) }] : []
      const value = text.map((r) => r.text).join('').slice(0, 100000)
      if (style.html === '1') {
        if (/<(?:img|svg|hr|iframe)\b/i.test(label)) result.notes.add('Some drawings inside a label were skipped.')
        if (/<table\b/i.test(label)) result.notes.add('A table inside a label became text.')
      }
      const offsetOf = (key: string) => kids(g, 'mxPoint').find((pt) => attr(pt, 'as') === key)
      const offset = offsetOf('offset'), relative = mxFlag(attr(g, 'relative')), original = mxPoint(g)
      const alt = kids(g, 'mxRectangle').find((rect) => attr(rect, 'as') === 'alternateBounds')
      const altBox = alt ? { ...mxPoint(alt), w: boundedSize(attr(alt, 'width'), 1), h: boundedSize(attr(alt, 'height'), 1) } : undefined
      const dashPattern = String(style.dashPattern ?? '').split(/\s+/).filter(Boolean).map(Number).filter((v) => v > 0 && v <= 1e4).slice(0, 32)
      const gradient = color(style.gradientColor as string | undefined)
      const common = {
        in: parent?.id ?? page,
        stroke: color(style.strokeColor as string | undefined) ?? '#000000',
        weight: clamp(style.strokeWidth, 0, 100, 1),
        dash: style.dashed === '1' ? 'dashed' : 'solid',
        dashPattern: dashPattern.length ? dashPattern : undefined,
        opacity: opacity(style.opacity), strokeOpacity: opacity(style.strokeOpacity), fillOpacity: opacity(style.fillOpacity),
        hidden: mxFlag(attr(e, 'visible')) === false ? true : undefined,
        roughness: style.sketch === '1' || style.comic === '1' ? 1 : undefined,
        locked: mxFlag(style.locked), shadow: mxFlag(style.shadow),
        gradient: gradient && gradient !== '#ffffff00' ? { color: gradient, direction: gradientSide[style.gradientDirection as keyof typeof gradientSide] ?? 'bottom' } : undefined,
      }
      const mx = {
        style: '', relative, layer: layer || undefined,
        edgeParent: !edge && parentEdge?.edge ? parentEdge.id : undefined,
        originalPosition: relative || edge ? original : undefined,
        offset: offset ? mxPoint(offset) : undefined, alternate: altBox,
        collapsed: mxFlag(attr(e, 'collapsed')),
      }
      const font = typeof style.fontFamily === 'string' ? style.fontFamily.slice(0, 200) : 'Helvetica'
      const size = units(style.fontSize ?? 12), fontColor = color(style.fontColor as string | undefined) ?? '#000000'
      if (edge) {
        function endpoint(key: string, dir: string) {
          const other = byKey.get(attr(e, key) ?? '')
          if (!other || other.edge) return mxPoint(offsetOf(key + 'Point'))
          const x = style[dir + 'X'], y = style[dir + 'Y']
          return {
            id: other.id,
            ...(x == null || y == null ? {} : {
              anchor: { x: coordinate(x), y: coordinate(y) },
              offset: { x: coordinate(style[dir + 'Dx']), y: coordinate(style[dir + 'Dy']) },
            }),
          }
        }
        const sourcePoint = offsetOf('sourcePoint'), targetPoint = offsetOf('targetPoint')
        const via = kids(kids(g, 'Array').find((a) => !attr(a, 'as') || attr(a, 'as') === 'points'), 'mxPoint').map(mxPoint)
        const fallback = (key: string) => {
          const other = byKey.get(attr(e, key) ?? '')
          return other?.edge ? other.id : undefined
        }
        result.add(id, 'link', {
          ...common,
          mx: { ...mx, style: styleText(style, name).slice(0, 200000), source: fallback('source'), target: fallback('target'),
            sourcePoint: sourcePoint ? mxPoint(sourcePoint) : undefined, targetPoint: targetPoint ? mxPoint(targetPoint) : undefined },
          from: endpoint('source', 'exit'), to: endpoint('target', 'entry'),
          line: style.curved === '1' ? 'curved' : style.edgeStyle && style.edgeStyle !== 'none' ? 'elbow' : 'straight',
          exact: style.noEdgeStyle === '1' || (via.length > 0 && (!style.edgeStyle || style.curved === '1')) || undefined,
          start: mxHead(style, 'start'), end: mxHead(style, 'end'),
          label: value, text,
          labelStyle: { font, color: fontColor, size, background: color(style.labelBackgroundColor as string | undefined) },
          labelAt: relative ? { fraction: clamp((original.x + 1) / 2, 0, 1, 0.5), distance: original.y, offset: mx.offset ?? { x: 0, y: 0 } } : undefined,
          ...(via.length ? { via: via.slice(0, 8000) } : {}),
        })
        continue
      }
      const isGroup = layer || containers.has(c) || ['swimlane', 'group', 'table', 'tableRow'].includes(s) || style.container === '1'
      const kind = layer ? 'layer' : s === 'swimlane' ? 'swimlane' : s === 'group' ? 'group' : 'container'
      const initial = isGroup ? kind === 'swimlane' ? 'swimlane' : kind === 'container' ? 'rectangle' : 'group' : undefined
      const dims = { w: boundedSize(attr(g, 'width'), layer ? 1 : 160), h: boundedSize(attr(g, 'height'), layer ? 1 : 68) }
      const p = relative && parent && !parentEdge?.edge
        ? plus({ x: original.x * boundedSize(attr(parent.g, 'width'), 160), y: original.y * boundedSize(attr(parent.g, 'height'), 68) }, mx.offset ?? { x: 0, y: 0 })
        : original
      const shape = image ? 'picture' : style.rounded === '1' && ['rectangle', 'rect'].includes(s) ? 'rounded'
        : Object.keys(palette).find((k) => palette[k] === s) ?? (Object.hasOwn(aliases, s) ? aliases[s] : 'rectangle')
      const named = s.startsWith('stencil(') && s.endsWith(')') ? embeddedStencil(s) : await namedStencil(s)
      const stencil = named?.stencil ?? simpleStencil(s, style, dims)
      const unknown = !stencil && !isGroup && !image && !Object.hasOwn(aliases, s) && !Object.values(palette).includes(s)
      const logo = logoShape.test(s)
      if (logo) result.notes.add('Brand symbols became boxes.')
      else if (unknown) result.notes.add('Unsupported symbols became boxes.')
      else if (named?.partial || (s === 'mxgraph.bpmn.task' && (style.symbol || style.taskMarker))) result.notes.add('Some symbol details were skipped.')
      if (logo || unknown || !/^(?:[\w.-]+|stencil\([a-z0-9+/=]+\))$/i.test(s)) style.shape = 'rectangle'
      else style.shape = s
      const spacing = coordinate(style.spacing, 2)
      const labelPosition = {
        x: style.labelPosition === 'left' ? -dims.w : style.labelPosition === 'right' ? dims.w : 0,
        y: style.verticalLabelPosition === 'top' ? -dims.h : style.verticalLabelPosition === 'bottom' ? dims.h : 0,
      }
      if (!relative && mx.offset) Object.assign(labelPosition, plus(labelPosition, mx.offset))
      const angle = coordinate(style.rotation), direction = style.direction
      const shapeAngle = (direction === 'north' ? -90 : direction === 'south' ? 90 : direction === 'west' ? 180 : 0) + (s === 'triangle' ? 90 : 0)
      const arc = coordinate(style.arcSize, 15)
      const keepImage = !logo && image
      result.add(id, isGroup ? 'group' : 'shape', {
        ...common, ...dims, x: coordinate(p.x), y: coordinate(p.y),
        ...(logo ? { stroke: '#747b87', strokeOpacity: 1, fillOpacity: 1, gradient: undefined, dash: 'solid', dashPattern: undefined, weight: 1 } : {}),
        mx: { ...mx, style: styleText(style).slice(0, 200000), initial: initial ?? palette[shape] ?? 'rectangle' },
        rotation: angle, flipX: mxFlag(style.flipH), flipY: mxFlag(style.flipV),
        ...(shapeAngle ? { shapeAngle } : {}),
        ...(!logo && named?.weight !== undefined ? { weight: named.weight } : {}),
        stencil: logo ? undefined : stencil,
        fill: logo ? '#ffffff' : color(style.fillColor as string | undefined) ??
          (style.lineShape === '1' ? common.stroke : shape === 'text' || layer ? '#ffffff00' : '#ffffff'),
        radius: !logo && style.rounded === '1' ? clamp(style.absoluteArcSize === '1' ? arc / 2 : Math.min(dims.w, dims.h) * arc / 100, 0, 10000, 0) : 0,
        color: fontColor, size, font, align: oneOf(style.align, ['left', 'right', 'center']) ?? 'center',
        labelBox: {
          wrap: style.whiteSpace === 'wrap', horizontal: mxFlag(style.horizontal),
          vertical: oneOf(style.verticalAlign, ['top', 'middle', 'bottom']) ?? 'middle',
          padding: ['Top', 'Right', 'Bottom', 'Left'].map((key) => coordinate(spacing + coordinate(style['spacing' + key]) +
            (s === 'umlFrame' && key === 'Right' ? Math.max(0, dims.w - coordinate(style.width, 70)) : 0))),
          offset: labelPosition,
        },
        text,
        ...(isGroup ? { kind, ...(kind === 'swimlane' ? { header: boundedSize(style.startSize, 23), bodyFill: color(style.swimlaneFillColor as string | undefined) ?? '#ffffff00' }
          : s === 'table' ? { header: boundedSize(style.startSize, 30) } : s === 'umlFrame' ? { header: boundedSize(style.height, 30) } : {}), collapsed: mx.collapsed }
          : { shape: logo ? 'rectangle' : shape, ...(keepImage ? { picture: await keep(keepImage) } : {}) }),
      })
    }
  }
  return result.result()
}
type Excal = {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  angle?: number
  strokeColor?: string
  backgroundColor?: string
  strokeWidth?: number
  strokeStyle?: string
  roughness?: number
  locked?: boolean
  text?: string
  fontSize?: number
  textAlign?: string
  containerId?: string | null
  roundness?: unknown
  points?: number[][]
  startBinding?: { elementId: string; focus?: number; gap?: number; fixedPoint?: number[] } | null
  endBinding?: Excal['startBinding']
  startArrowhead?: string | null
  endArrowhead?: string | null
  isDeleted?: boolean
  fileId?: string
  groupIds?: string[]
  boundElements?: { id: string; type: string }[]
  [key: string]: unknown
}
async function writeExcal(items: Items, w: Writing) {
  const all = pages(items), first = all[0], notes = new Notes(), inside = childrenOf(items.values())
  if (first?.exchange === 'excalidraw-library') {
    const libraryItems = []
    const files: Record<string, unknown> = {}
    for (const page of all) {
      const data = await excalPage(items, w, page, notes, inside)
      Object.assign(files, data.files)
      libraryItems.push({ id: page.id, name: page.name, status: 'published', created: 0, elements: data.elements })
    }
    return { data: JSON.stringify({ type: 'excalidrawlib', version: 2, source: 'Hyperflow', libraryItems, files, appState: { viewBackgroundColor: first.background } }), notes: notes.list() }
  }
  if (all.length > 1) notes.add('Only the first page is exported.')
  const data = await excalPage(items, w, first, notes, inside)
  return {
    data: JSON.stringify({ type: 'excalidraw', version: 2, source: 'Hyperflow', ...data, appState: { viewBackgroundColor: first.background ?? '#ffffff' } }),
    notes: notes.list(),
  }
}
const excalHeads: Record<string, string | null> = {
  none: null, circle: 'dot', arrow: 'triangle', open: 'arrow',
  inheritance: 'triangle_outline', aggregation: 'diamond_outline', composition: 'diamond',
  one: 'crowfoot_one', many: 'crowfoot_many', oneMany: 'crowfoot_one_or_many',
}
async function excalPage(items: Items, w: Writing, first: Page, notes: Notes, inside: Map<string, Item[]>) {
  const s = scene(items, first, inside),
    elements: Excal[] = [],
    used = new Set(s.entries.keys()),
    files: Record<string, unknown> = {}
  for (const { item: n, points } of s.entries.values()) {
    if (n.hidden) continue
    if (n.gradient) notes.add('A gradient became a solid color.')
    if (n.type !== 'ink' && n.type !== 'link' && n.text?.some((r) => r.bold || r.italic || r.underline || r.strike || r.mark || r.up)) notes.add('Some label formatting was simplified.')
    const { stroke, fill } = paint(n, first)
    const groupIds: string[] = []
    let frameId: string | null = null
    let parent = items.get(n.in!)
    while (parent?.type === 'group') {
      if (parent.kind === 'frame') frameId = parent.id
      else if (parent.kind !== 'layer') groupIds.push(parent.id)
      parent = items.get(parent.in!)
    }
    if (n.type === 'group' && (!n.kind || n.kind === 'group' || n.kind === 'layer')) continue
    const b = n.type === 'link' ? pointsBox(points!) : n
    const native = n.excal
    const e: Excal = {
      id: n.id,
      x: b.x,
      y: b.y,
      width: b.w,
      height: b.h,
      angle: n.type === 'link' ? 0 : ((n.rotation ?? 0) * Math.PI) / 180,
      type: 'rectangle',
      strokeColor: stroke.endsWith('00') && stroke.length === 9 ? 'transparent' : stroke,
      backgroundColor: fill === 'none' || (fill.length === 9 && fill.endsWith('00')) ? 'transparent' : fill,
      fillStyle: native?.fillStyle ?? 'solid',
      strokeStyle: n.dash ?? 'solid',
      strokeWidth: n.weight ?? 1.6,
      locked: n.locked,
      roughness: n.roughness ?? (first.look === 'sketch' ? 1 : 0),
      opacity: (n.opacity ?? 1) * 100,
      groupIds, frameId,
      seed: native?.seed ?? elements.length + 1,
      version: 1,
      versionNonce: 1,
      updated: 0,
      link: null,
      isDeleted: false,
      boundElements: [],
      roundness: native?.roundness ?? null,
    }
    const label = n.type === 'link' ? [n.startLabel, n.label, n.endLabel].filter(Boolean).join(' ') : words(n)
    if (n.type === 'link' && (n.startLabel || n.endLabel)) notes.add('Separate edge labels were combined.')
    if (n.type === 'link' || n.type === 'ink') {
      e.type = n.type === 'ink' ? 'freedraw' : native?.type === 'line' ? 'line' : 'arrow'
      if (n.type === 'link') {
        const line = native?.line, origin = line ? plus(points![0], line.delta) : points![0]
        e.x = origin.x
        e.y = origin.y
        if (line) {
          e.angle = line.angle * Math.PI / 180
          e.width = line.w
          e.height = line.h
        }
        const pivot = { ...plus(origin, line?.center ?? { x: 0, y: 0 }), w: 0, h: 0 }
        e.points = points!.map((p) => {
          const local = minus(rotate(p, pivot, -(line?.angle ?? 0)), origin)
          return [local.x, local.y]
        })
        e.lastCommittedPoint = null
        for (const [k, end, h] of [
          ['start', n.from, n.start ?? 'none'],
          ['end', n.to, n.end ?? 'arrow'],
        ] as const) {
          const id = ref(end), target = id && s.entries.get(id)?.item
          const binding = native?.[k === 'start' ? 'startBinding' : 'endBinding']
          const marker = native?.[k === 'start' ? 'startArrowhead' : 'endArrowhead']
          e[k === 'start' ? 'startBinding' : 'endBinding'] = id && target && !target.hidden
            ? { elementId: id, focus: binding?.focus ?? 0, gap: binding?.gap ?? 1, ...(binding?.fixedPoint ? { fixedPoint: [binding.fixedPoint.x, binding.fixedPoint.y] } : {}) } : null
          e[k + 'Arrowhead'] = marker !== undefined && excalHead(marker) === h ? marker : Object.hasOwn(excalHeads, h) ? excalHeads[h] : 'arrow'
          if (marker === undefined && !Object.hasOwn(excalHeads, h)) notes.add('A database marker became an arrow.')
        }
        if (n.line === 'curved') e.roundness ??= { type: 2 }
        if (native?.elbowed) e.elbowed = true
      } else {
        e.points = n.points.map((p) => [p.x, p.y])
        e.lastCommittedPoint = null
        e.pressures = native?.pressures ?? []
        e.simulatePressure = native?.simulatePressure ?? true
      }
    } else if (n.type === 'group' && n.kind === 'frame') {
      e.type = native?.type === 'magicframe' ? 'magicframe' : 'frame'
      e.name = label
    } else if (n.type === 'shape') {
      if (n.stencil) notes.add('A custom symbol became a box.')
      if (native?.type === 'embeddable' || native?.type === 'iframe') e.type = 'rectangle'
      else if (n.shape === 'ellipse' || n.shape === 'diamond' || n.shape === 'text') e.type = n.shape
      else if (n.shape === 'rounded' || !n.shape) e.roundness ??= { type: 3 }
      else if (n.shape === 'picture' && n.picture) {
        const data = await dataURL(n.picture, w)
        if (data) {
          e.type = 'image'
          e.fileId = n.picture
          e.scale = [n.flipX ? -1 : 1, n.flipY ? -1 : 1]
          e.status = 'saved'
          e.crop = native?.crop ?? null
          files[n.picture] = { id: n.picture, mimeType: data.split(';')[0].slice(5), dataURL: data, created: 0 }
        } else notes.add('A missing picture became a box.')
      } else if (n.shape !== 'rectangle') notes.add('Unsupported symbols became rectangles.')
    }
    if (e.type !== 'text') elements.push(e)
    if ((label && e.type !== 'frame' && e.type !== 'magicframe') || e.type === 'text') {
      const standalone = e.type === 'text',
        size = n.type === 'link' ? n.labelStyle?.size ?? 14 : n.type === 'ink' ? 15 : (n.size ?? 15)
      let id = standalone ? n.id : (native?.text?.id ?? 'text_' + n.id).slice(0, 64)
      if (!standalone) {
        for (let i = used.size; used.has(id); i++) id = 'label' + i
        used.add(id)
      }
      if (!standalone) e.boundElements!.push({ id, type: 'text' })
      const stored = native?.text, rows = label.split('\n')
      const width = stored?.w ?? rows.reduce((max, row) => Math.max(max, row.length * size * 0.56), 10),
        height = stored?.h ?? rows.length * size * 1.25
      const origin = n.type === 'link' ? points![0] : b
      elements.push({
        ...e,
        id,
        type: 'text',
        points: undefined,
        startBinding: undefined,
        endBinding: undefined,
        strokeColor: n.type === 'link' ? n.labelStyle?.color ?? '#202b41' : n.type !== 'ink' ? n.color ?? '#202b41' : '#202b41',
        backgroundColor: 'transparent',
        x: stored ? origin.x + stored.x : b.x + (b.w - width) / 2,
        y: stored ? origin.y + stored.y : b.y + (b.h - height) / 2,
        width,
        height,
        text: label,
        originalText: stored?.original?.replace(/\s/g, '') === label.replace(/\s/g, '') ? stored.original : label,
        angle: stored?.angle === undefined ? e.angle : stored.angle * Math.PI / 180,
        fontSize: size,
        fontFamily: stored?.fontFamily ?? 2,
        lineHeight: stored?.lineHeight ?? 1.25,
        textAlign: n.type === 'link' || n.type === 'ink' ? 'center' : n.align ?? 'center',
        verticalAlign: stored?.verticalAlign ?? 'middle',
        boundElements: [],
        containerId: standalone ? null : n.id,
      })
    }
  }
  const exported = new Map(elements.map((e) => [e.id, e]))
  for (const e of elements) for (const id of new Set([e.startBinding?.elementId, e.endBinding?.elementId])) {
    if (id) exported.get(id)?.boundElements?.push({ type: 'arrow', id: e.id })
  }
  return { elements, files }
}
function excalHead(head?: string | null) {
  if (!head) return 'none'
  return ({
    dot: 'circle', circle: 'circle', circle_outline: 'circle', triangle: 'arrow',
    triangle_outline: 'inheritance', diamond: 'composition', diamond_outline: 'aggregation',
    crowfoot_one: 'one', crowfoot_many: 'many', crowfoot_one_or_many: 'oneMany',
  } as Record<string, string>)[head] ?? 'open'
}
function excalBinding(binding: Excal['startBinding']) {
  if (!binding) return
  const fixed = binding.fixedPoint
  return {
    focus: binding.focus == null ? undefined : coordinate(binding.focus),
    gap: binding.gap == null ? undefined : coordinate(binding.gap),
    fixedPoint: Array.isArray(fixed) && fixed.length === 2 ? { x: coordinate(fixed[0]), y: coordinate(fixed[1]) } : undefined,
  }
}
const excalTypes = ['rectangle', 'diamond', 'ellipse', 'line', 'arrow', 'freedraw', 'text', 'image', 'frame', 'magicframe', 'embeddable', 'iframe'] as const
const verticalAlign = ['top', 'middle', 'bottom'] as const
const alignments = ['left', 'center', 'right'] as const
const frameType = (e: Excal) => e.type === 'frame' || e.type === 'magicframe'
function excalBox(e: Excal) {
  return { x: coordinate(e.x), y: coordinate(e.y), w: boundedSize(e.width, 160), h: boundedSize(e.height, 68) }
}
function excalCrop(value: unknown) {
  if (!value || typeof value !== 'object') return
  const c = value as Record<string, unknown>
  if (![c.x, c.y, c.width, c.height, c.naturalWidth, c.naturalHeight].every((v) => typeof v === 'number' && Number.isFinite(v))) return
  return { x: coordinate(c.x), y: coordinate(c.y), width: boundedSize(c.width, 1), height: boundedSize(c.height, 1),
    naturalWidth: boundedSize(c.naturalWidth, 1), naturalHeight: boundedSize(c.naturalHeight, 1) }
}
function excalColor(value: unknown) {
  const hex = typeof value === 'string' ? color(value) : undefined
  return hex?.length === 9 && hex.endsWith('00') ? '#ffffff00' : hex
}
function excalFont(id?: number) {
  const fonts: Record<number, string> = {
    1: 'Virgil, cursive', 2: 'Helvetica, sans-serif', 3: 'Cascadia, monospace',
    5: 'Excalifont, cursive', 6: 'Nunito, sans-serif', 7: 'Lilita One, cursive',
    8: 'Comic Shanns, monospace', 9: 'Liberation Sans, sans-serif',
  }
  return id ? fonts[id] ?? 'sans-serif' : undefined
}
function excalAngle(e: Excal) {
  return coordinate(((e.angle ?? 0) * 180) / Math.PI)
}
async function readExcal(bytes: Uint8Array, r: Reading) {
  const doc = JSON.parse(strFromU8(bytes))
  if (!doc || typeof doc !== 'object') throw Error('No Excalidraw elements found.')
  const library = doc.libraryItems ?? doc.library
  const sources = Array.isArray(doc.elements) ? [{ elements: doc.elements }] : library
  if (!Array.isArray(sources)) throw Error('No Excalidraw elements found.')
  const result = new Importer()
  const pictures = new Map<string, Promise<string | undefined>>()

  for (const [index, source] of sources.entries()) {
    result.keys.clear()
    const list = Array.isArray(source) ? source : source?.elements
    if (!Array.isArray(list)) continue
    if (list.length > limits.items) throw Error('This diagram has too many items.')
    const els: Excal[] = list.filter((e: Excal) => e && typeof e === 'object' && !e.isDeleted)
    const page = result.fresh(typeof source?.id === 'string' ? source.id : 'page' + (index ? index + 1 : ''))
    result.add(page, 'page', {
      name: (typeof source?.name === 'string' ? source.name : 'Page ' + (index + 1)).slice(0, 200),
      look: els.some((e) => e.roughness) ? 'sketch' : 'clean',
      background: color(doc.appState?.viewBackgroundColor) ?? '#ffffff',
      exchange: Array.isArray(doc.elements) ? 'excalidraw' : 'excalidraw-library',
    })
    const byId = new Map<string, Excal>(), keys = new Map<Excal, string>()
    for (const e of els) {
      const raw = typeof e.id === 'string' ? e.id : ''
      const key = result.fresh(raw)
      keys.set(e, key)
      if (!byId.has(raw)) byId.set(raw, e)
    }
    const labels = new Map<Excal, Excal>()
    for (const e of els) {
      const owner = e.type === 'text' && e.containerId ? byId.get(e.containerId) : undefined
      if (owner && owner !== e && owner.type !== 'text' && !labels.has(owner)) labels.set(owner, e)
    }
    for (const e of els) if (!labels.has(e) && e.type !== 'text' && Array.isArray(e.boundElements)) {
      const id = e.boundElements.find((entry) => entry?.type === 'text')?.id
      const text = typeof id === 'string' ? byId.get(id) : undefined
      if (text?.type === 'text' && !text.containerId) labels.set(e, text)
    }
    const bound = new Set(labels.values())
    type Group = { id: string; parent: string; box: ReturnType<typeof excalBox> }
    const groups = new Map<string, Group>(), parents = new Map<Excal, string>(), groupBoxes = new Map<string, ReturnType<typeof excalBox>>()
    for (const e of els) {
      const frame = typeof e.frameId === 'string' ? byId.get(e.frameId) : undefined
      let parent = frame && frame !== e && frameType(frame) && !frameType(e) ? keys.get(frame)! : page
      if (parent !== page) groupBoxes.set(parent, excalBox(frame!))
      const path = Array.isArray(e.groupIds) ? [...new Set(e.groupIds.slice(0, 256).filter((g) => typeof g === 'string'))] : []
      const box = excalBox(e)
      for (const name of path.slice(0, 56).reverse()) {
        const key = JSON.stringify([parent, name])
        let g = groups.get(key)
        if (!g) {
          if (groups.size + els.length - bound.size + result.items.length >= limits.items) break
          g = { parent, id: result.fresh(name.startsWith('group_') ? name : 'group_' + name), box: { ...box } }
          groups.set(key, g)
          groupBoxes.set(g.id, g.box)
        } else {
          const x = Math.min(box.x, g.box.x), y = Math.min(box.y, g.box.y)
          Object.assign(g.box, {
            x, y, w: boundedSize(Math.max(box.x + box.w, g.box.x + g.box.w) - x, 1),
            h: boundedSize(Math.max(box.y + box.h, g.box.y + g.box.h) - y, 1),
          })
        }
        parent = g.id
      }
      parents.set(e, parent)
    }
    const origin = (id: string) => groupBoxes.get(id) ?? { x: 0, y: 0 }
    for (const g of groups.values()) {
      const p = minus(g.box, origin(g.parent))
      result.add(g.id, 'group', { in: g.parent, ...g.box, x: coordinate(p.x), y: coordinate(p.y), kind: 'group' })
    }
    for (const e of els) {
      if (bound.has(e)) continue
      const label = e.type === 'text' ? e : labels.get(e), id = keys.get(e)!, parent = parents.get(e)!
      const dims = excalBox(e), p = minus(dims, origin(parent)), angle = excalAngle(e)
      const fontFamily = typeof label?.fontFamily === 'number' ? Math.round(clamp(label.fontFamily, 1, 100, 2)) : undefined
      const value = typeof label?.text === 'string' ? label.text.slice(0, 100000) : ''
      const type = oneOf(e.type, excalTypes)
      const left = label && excalBox(label)
      const excal = type && {
        type, seed: Number.isSafeInteger(e.seed) ? e.seed : undefined,
        fillStyle: oneOf(e.fillStyle, ['solid', 'hachure', 'cross-hatch', 'zigzag', 'dots']),
        roundness: e.roundness && typeof e.roundness === 'object' && 'type' in e.roundness
          ? { type: clamp(e.roundness.type, 0, 20, 2), value: 'value' in e.roundness ? coordinate(e.roundness.value) : undefined }
          : undefined,
        elbowed: e.elbowed === true ? true : undefined,
        startArrowhead: typeof e.startArrowhead === 'string' ? e.startArrowhead.slice(0, 200) : e.startArrowhead === null ? null : undefined,
        endArrowhead: typeof e.endArrowhead === 'string' ? e.endArrowhead.slice(0, 200) : e.endArrowhead === null ? null : undefined,
        startBinding: excalBinding(e.startBinding), endBinding: excalBinding(e.endBinding),
        text: left && label ? {
          id: keys.get(label)!, x: coordinate(left.x - dims.x), y: coordinate(left.y - dims.y), w: left.w, h: left.h, fontFamily,
          lineHeight: typeof label.lineHeight === 'number' ? clamp(label.lineHeight, 0.01, 20, 1.25) : undefined,
          verticalAlign: oneOf(label.verticalAlign, verticalAlign),
          original: typeof label.originalText === 'string' ? label.originalText.slice(0, 100000) : undefined,
          angle: excalAngle(label),
        } : undefined,
        pressures: Array.isArray(e.pressures) ? e.pressures.slice(0, 8000).map((v) => clamp(v, 0, 1, 0.5)) : undefined,
        simulatePressure: typeof e.simulatePressure === 'boolean' ? e.simulatePressure : undefined,
        crop: excalCrop(e.crop),
      }
      const common = {
        in: parent, excal,
        stroke: excalColor(e.strokeColor) ?? '#1e1e1e',
        weight: clamp(e.strokeWidth, 0, 100, 1),
        dash: oneOf(e.strokeStyle, ['solid', 'dashed', 'dotted']),
        locked: typeof e.locked === 'boolean' ? e.locked : undefined,
        roughness: clamp(e.roughness, 0, 10, 0),
        opacity: opacity(e.opacity),
      }
      const points = Array.isArray(e.points) ? e.points.slice(0, 8000).filter(Array.isArray).map(([x, y]) => ({ x: coordinate(x), y: coordinate(y) })) : []
      if ((e.type === 'arrow' || e.type === 'line') && points.length >= 2) {
        const world = points.map((v) => plus(v, dims))
        const box = pointsBox(world)
        const rotated = world.map((v) => rotate(v, box, angle))
        const inParent = (v: Point) => ({ x: coordinate(v.x - origin(parent).x), y: coordinate(v.y - origin(parent).y) })
        function endpoint(binding: Excal['startBinding'], at: Point) {
          const other = binding && byId.get(binding.elementId)
          if (!other || bound.has(other)) return inParent(at)
          const b = excalBox(other), unrotated = rotate(at, b, -excalAngle(other))
          return { id: keys.get(other), anchor: { x: coordinate((unrotated.x - b.x) / b.w), y: coordinate((unrotated.y - b.y) / b.h) }, fallback: inParent(at) }
        }
        result.add(id, 'link', {
          ...common,
          excal: excal && {
            ...excal,
            fill: e.type === 'line' ? excalColor(e.backgroundColor) : undefined,
            line: { delta: { x: coordinate(dims.x - rotated[0].x), y: coordinate(dims.y - rotated[0].y) }, center: { x: coordinate(box.x + box.w / 2 - dims.x), y: coordinate(box.y + box.h / 2 - dims.y) }, angle, w: coordinate(e.width), h: coordinate(e.height) },
            text: excal.text && left ? { ...excal.text, x: coordinate(left.x - rotated[0].x), y: coordinate(left.y - rotated[0].y) } : undefined,
          },
          from: endpoint(e.startBinding, rotated[0]), to: endpoint(e.endBinding, rotated.at(-1)!),
          line: e.roundness ? 'curved' : e.elbowed ? 'elbow' : 'straight',
          exact: true, via: rotated.slice(1, -1).map(inParent),
          start: excalHead(e.startArrowhead), end: excalHead(e.endArrowhead), label: value,
          labelStyle: label ? { color: color(label.strokeColor), size: units(label.fontSize), font: excalFont(fontFamily) } : undefined,
        })
      } else {
        const box = { ...common, ...dims, x: coordinate(p.x), y: coordinate(p.y), rotation: angle }
        if (e.type === 'freedraw' && points.length >= 2) result.add(id, 'ink', { ...box, excal: excal && { ...excal, fill: excalColor(e.backgroundColor) }, points })
        else if (frameType(e)) {
          result.add(id, 'group', { ...box, kind: 'frame', text: [{ text: typeof e.name === 'string' ? e.name.slice(0, 100000) : '' }] })
        } else {
          if (!type) result.notes.add('An unknown element became a box.')
          if (type === 'embeddable' || type === 'iframe') result.notes.add('An external embed became a box.')
          const shape = e.type === 'image' ? 'picture' : oneOf(e.type, ['diamond', 'ellipse', 'text']) ?? (e.roundness ? 'rounded' : 'rectangle')
          const fileId = typeof e.fileId === 'string' ? e.fileId : ''
          if (shape === 'picture' && !pictures.has(fileId)) {
            const file = doc.files && Object.hasOwn(doc.files, fileId) ? doc.files[fileId] : source?.files?.[fileId]
            pictures.set(fileId, picture(file?.dataURL, r, result.notes))
          }
          const scale = Array.isArray(e.scale) ? e.scale : []
          result.add(id, 'shape', {
            ...box, shape, fill: shape === 'text' ? '#ffffff00' : excalColor(e.backgroundColor) ?? '#ffffff00', color: label ? excalColor(label.strokeColor) ?? '#1e1e1e' : undefined,
            text: value ? [{ text: value }] : [], size: label ? units(label.fontSize) : undefined,
            align: oneOf(label?.textAlign, alignments),
            font: excalFont(fontFamily),
            radius: e.roundness ? Math.min(32, dims.w / 4, dims.h / 4) : undefined,
            ...(label ? { labelBox: { wrap: false, vertical: oneOf(label.verticalAlign, verticalAlign), padding: [0, 0, 0, 0] } } : {}),
            ...(shape === 'picture' ? { picture: await pictures.get(fileId), flipX: scale[0] === -1, flipY: scale[1] === -1 } : {}),
          })
        }
      }
    }
  }
  return result.result()
}
// The same guard protects paste, file uploads and the Mermaid editor.
export function validate(list: Item[]) {
  const known = new Map(list.map((i) => [i.id, i]))
  if (known.size !== list.length || list.length > limits.items) throw Error('Too many items or duplicate ids.')
  for (const i of list) {
    const { id, type, in: parent, at, ...fields } = i
    if (!itemId.test(id) || !Object.hasOwn(schema, type) || !schema[type as keyof typeof schema].safeParse(fields).success)
      throw Error('Invalid ' + type + ' in ' + id + '.')
    let up = parent
    for (let depth = 0; up; depth++) {
      const p = known.get(up)
      if (!p || !['page', 'group'].includes(p.type) || depth >= 60) throw Error('Invalid group for ' + id + '.')
      up = p.in
    }
  }
  return list
}
const readers: Format[] = [
  ...['drawio', 'xml'].map((ext): Format => ({
    ext,
    title: ext === 'drawio' ? 'draw.io' : 'draw.io XML',
    mime: 'application/xml',
    read: readMx,
    write: (items, w) => writeMx(items, w, ext === 'drawio'),
  })),
  { ext: 'excalidraw', title: 'Excalidraw', mime: 'application/json', write: writeExcal, read: readExcal },
  ...['mmd', 'mermaid'].map((ext): Format => ({
    ext,
    title: 'Mermaid',
    mime: 'text/plain',
    write: ext === 'mmd' ? async (items) => mermaid(items) : undefined,
    read: async (bytes) => parseMermaid(strFromU8(bytes)),
  })),
]
export const formats: Format[] = readers.map((f) => ({
  ...f,
  async read(bytes, r) {
    if (bytes.length > limits.file) throw Error('File too large.')
    const result = await f.read!(bytes, r)
    validate(result.items)
    return result
  },
}))
