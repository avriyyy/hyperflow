import { inflateSync, strFromU8 } from 'fflate'
import { exchangeXml } from './exchange-xml'
import { attr, kid, kids, nameOf, type Element } from '../../work/xml'
import { hexColor } from './html-label'
import type { Block } from './schema'

type Stencil = NonNullable<Exclude<Block, { type: 'ink' }>['stencil']>
type Stroke = Stencil['paths'][number]['stroke']
const number = (e: Element | undefined, key: string, fallback = 0) => {
  const n = Number(attr(e, key) ?? fallback)
  return Number.isFinite(n) ? Math.min(1e5, Math.max(-1e5, n)) : fallback
}
const paint = (e: Element) => {
  const value = attr(e, 'color')
  return value === 'none' ? 'none' : hexColor(value) ?? (value === 'stroke' || value === 'fill' ? value : undefined)
}

export function readStencil(shape: Element) {
  const path: Stencil['paths'] = []
  let partial = false
  const states: Omit<Stencil['paths'][number], 'd'>[] = [{ fill: 'fill', stroke: 'stroke' }]
  const args = (e: Element, keys: string) => keys.split(' ').map((k) => number(e, k)).join(' ')
  function outline(e: Element) {
    const x = number(e, 'x'), y = number(e, 'y'), w = number(e, 'w'), h = number(e, 'h')
    if (e.localName === 'ellipse') return `M${x} ${y + h / 2}A${w / 2} ${h / 2} 0 1 0 ${x + w} ${y + h / 2}A${w / 2} ${h / 2} 0 1 0 ${x} ${y + h / 2}Z`
    if (e.localName === 'rect') return `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`
    const r = e.localName === 'roundrect' ? Math.min(w, h) * number(e, 'arcsize', 15) / 100 : 0
    return `M${x + r} ${y}L${x + w - r} ${y}Q${x + w} ${y} ${x + w} ${y + r}L${x + w} ${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}L${x + r} ${y + h}Q${x} ${y + h} ${x} ${y + h - r}L${x} ${y + r}Q${x} ${y} ${x + r} ${y}Z`
  }
  let d = ''
  for (const e of [...kids(kid(shape, 'background')), ...kids(kid(shape, 'foreground'))]) {
    if (path.length >= 300) {
      partial = true
      break
    }
    const tag = nameOf(e), state = states.at(-1)!
    switch (tag) {
      case 'path':
        d = ''
        for (const cmd of kids(e)) {
          const op = nameOf(cmd)
          if (d.length > 18000) {
            partial = true
            break
          }
          if (op === 'move') d += 'M' + args(cmd, 'x y')
          else if (op === 'line') d += 'L' + args(cmd, 'x y')
          else if (op === 'quad') d += 'Q' + args(cmd, 'x1 y1 x2 y2')
          else if (op === 'curve') d += 'C' + args(cmd, 'x1 y1 x2 y2 x3 y3')
          else if (op === 'arc') d += 'A' + args(cmd, 'rx ry x-axis-rotation') + ' ' + (number(cmd, 'large-arc-flag') ? 1 : 0) + ' ' + (number(cmd, 'sweep-flag') ? 1 : 0) + ' ' + args(cmd, 'x y')
          else if (op === 'close') d += 'Z'
          else partial = true
        }
        break
      case 'rect': case 'roundrect': case 'ellipse':
        d = outline(e)
        break
      case 'fill': case 'stroke': case 'fillstroke':
        if (d.startsWith('M')) path.push({ ...state, d, fill: tag === 'stroke' ? 'none' : state.fill, stroke: tag === 'fill' ? 'none' : state.stroke })
        break
      case 'fillcolor':
        state.fill = paint(e) ?? state.fill
        break
      case 'strokecolor':
        state.stroke = paint(e) ?? state.stroke
        break
      case 'strokewidth':
        state.weight = Math.max(0, Math.min(100, number(e, 'width', 1)))
        break
      case 'linecap':
        state.cap = (['butt', 'round', 'square'] as const).find((v) => v === attr(e, 'cap'))
        break
      case 'linejoin':
        state.join = (['miter', 'round', 'bevel'] as const).find((v) => v === attr(e, 'join'))
        break
      case 'miterlimit':
        state.miter = Math.max(1, Math.min(100, number(e, 'limit', 10)))
        break
      case 'alpha':
        state.opacity = Math.max(0, Math.min(1, number(e, 'alpha', 1)))
        break
      case 'save':
        if (states.length < 64) states.push({ ...state })
        break
      case 'restore':
        if (states.length > 1) states.pop()
        break
      default: partial = true
    }
  }
  if (!path.length || path.reduce((total, p) => total + p.d.length, 0) > 200000) return
  const stroke = attr(shape, 'strokewidth')
  return {
    stencil: { w: Math.max(1, number(shape, 'w', 100)), h: Math.max(1, number(shape, 'h', 100)), fixed: attr(shape, 'aspect') === 'fixed', paths: path },
    partial,
    ...(stroke !== 'inherit' && stroke !== undefined ? { weight: Math.max(0, Math.min(100, number(shape, 'strokewidth', 1))) } : {}),
  }
}

export function embeddedStencil(encoded: string) {
  const content = encoded.slice('stencil('.length, -1)
  if (content.length > 250000) return
  try {
    const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
    const data = inflateSync(bytes, { out: new Uint8Array(250001) })
    if (data.length > 250000) return
    const text = strFromU8(data)
    const root = kid(exchangeXml(text.startsWith('<') ? text : decodeURIComponent(text), 24, 24000), 'shape')
    if (root) return readStencil(root)
  } catch {}
}

let library: Promise<Map<string, string>> | undefined
export async function namedStencil(name: string) {
  if (!/^mxgraph\.(basic|flowchart|arrows|bpmn)\./i.test(name)) return
  library ??= import('./stencil-data.json').then(({ default: data }) => new Map(Object.entries(data).map(([key, value]) => [normalize(key), value])))
  const xml = (await library).get(normalize(name))
  const shape = xml && kid(exchangeXml(xml), 'shape')
  return shape ? readStencil(shape) : undefined
}
const normalize = (name: string) => name.toLowerCase().replace(/[_ -]/g, '')
