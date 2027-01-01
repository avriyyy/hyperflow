import { escapeXml } from '../../../work/xml'
import type { XY } from '../net'
import type { Scheme, SchemeHop, SchemeSymbol, SchemeText } from './lay'

type DrawOptions = { ink?: string; paper?: string; only?: Iterable<string> }

const pt = (point: XY) => point.join(' ')
const tag = (value: string) => escapeXml(value)
const text = (p: SchemeText, weight = 500) =>
  `<text x="${p.x}" y="${p.y}" stroke="none" fill="currentColor" font-size="12" font-weight="${weight}">${tag(p.text)}</text>`
const path = (d: string) => `<path d="${d}"/>`

function line(points: XY[], hops: SchemeHop[], net: string) {
  let d = 'M' + pt(points[0])
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    if (a[1] === b[1]) {
      const dir = b[0] > a[0] ? 1 : -1
      const on = hops.filter(h => h.net === net && h.at[1] === a[1] && h.at[0] > Math.min(a[0], b[0]) && h.at[0] < Math.max(a[0], b[0]))
        .sort((p, q) => (p.at[0] - q.at[0]) * dir)
      for (const [j, h] of on.entries()) {
        const [x, y] = h.at
        const r = Math.min(h.radius, Math.abs(x - a[0]), Math.abs(x - b[0]),
          Math.abs(x - (on[j - 1]?.at[0] ?? Infinity)) / 2, Math.abs(x - (on[j + 1]?.at[0] ?? Infinity)) / 2)
        d += `L${x - dir * r} ${y}Q${x} ${y - 2 * r} ${x + dir * r} ${y}`
      }
    } else {
      const dir = b[1] > a[1] ? 1 : -1
      const under = hops.filter(h => h.net !== net && h.at[0] === a[0] && h.at[1] > Math.min(a[1], b[1]) && h.at[1] < Math.max(a[1], b[1]))
        .sort((p, q) => (p.at[1] - q.at[1]) * dir)
      for (const h of under) {
        const x = h.at[0], y = h.at[1] - h.radius
        d += `L${x} ${y - dir * 2}M${x} ${y + dir * 2}`
      }
    }
    d += 'L' + pt(b)
  }
  return d
}

function glyph(p: SchemeSymbol) {
  const { w, h } = p.symbol
  const turn = p.turn === 90 ? `translate(${h} 0) rotate(90)` : p.turn === 180 ? `translate(${w} ${h}) rotate(180)` :
    p.turn === 270 ? `translate(0 ${w}) rotate(270)` : ''
  const flip = p.mirrored ? `translate(${w} 0) scale(-1 1)` : ''
  const body = p.symbol.kind === 'symbol' && (p.turn || p.mirrored)
    ? p.symbol.body.replace(/<text x="([^"]+)" y="([^"]+)"/g, (_, x: string, y: string) =>
      `<text x="${x}" y="${y}" transform="${p.mirrored ? `translate(${2 * Number(x)} 0) scale(-1 1) ` : ''}rotate(${-p.turn} ${x} ${Number(y) - 4})"`)
    : p.symbol.body
  const pins = Object.entries(p.pins).map(([name, pin]) =>
    `<circle data-pin="${tag(name)}" cx="${pin.at[0]}" cy="${pin.at[1]}" r="0"/>`).join('')
  return `<g data-id="${tag(p.id)}" data-ref="${tag(p.ref)}"><g transform="translate(${p.x} ${p.y}) ${turn} ${flip}">${body}</g>${pins}${text(p.text, 600)}</g>`
}

export function drawScheme(s: Scheme, options: DrawOptions = {}): { w: number; h: number; svg: string } {
  const ids = options.only && new Set(options.only)
  const symbols = ids ? s.symbols.filter(p => ids.has(p.id)) : s.symbols
  const pins = new Set(symbols.flatMap(p => Object.values(p.pins).map(pin => pin.at.join(','))))
  const wires = ids ? s.wires.filter(w => pins.has(w.points[0].join(',')) || pins.has(w.points.at(-1)!.join(','))) : s.wires
  const labels = ids ? s.labels.filter(p => ids.has(p.owner)) : s.labels
  const supplies = ids ? s.supplies.filter(p => ids.has(p.owner)) : s.supplies
  const crosses = (p: { at: XY; net: string }, onNet: boolean) => wires.filter(w => (w.net === p.net) === onNet &&
    w.points.slice(1).some(([x, y], i) => {
      const [a, b] = w.points[i], [u, v] = p.at
      return u >= Math.min(a, x) && u <= Math.max(a, x) && v >= Math.min(b, y) && v <= Math.max(b, y)
    })).length
  const dots = ids ? s.dots.filter(p => crosses(p, true) > 1) : s.dots
  const hops = ids ? s.hops.filter(p => crosses(p, true) && crosses(p, false)) : s.hops
  const boxes = ids ? [...symbols.flatMap(p => [p.box, p.text.box]), ...wires.flatMap(p => p.points.map(([x, y]) => [x, y, x, y])),
    ...[...labels, ...supplies].map(p => p.text.box)] : [s.bounds]
  const pad = 18
  const x = boxes.length ? Math.min(...boxes.map(b => b[0])) - pad : 0
  const y = boxes.length ? Math.min(...boxes.map(b => b[1])) - pad : 0
  const w = boxes.length ? Math.max(...boxes.map(b => b[2])) + pad - x : 160
  const h = boxes.length ? Math.max(...boxes.map(b => b[3])) + pad - y : 100
  const groups = new Map<string, string>()
  const put = (net: string, body: string) => groups.set(net, (groups.get(net) ?? '') + body)
  for (const wire of wires) {
    const d = line(wire.points, hops, wire.net)
    put(wire.net, `<path data-wire="${tag(wire.id)}" data-points="${wire.points.join(' ')}" d="${d}"/>`)
  }
  for (const dot of dots) put(dot.net, `<circle data-junction="" cx="${dot.at[0]}" cy="${dot.at[1]}" r="3" stroke="none" fill="currentColor"/>`)
  for (const label of labels) {
    const [x, y] = label.at, side = label.side === 'right' ? 1 : -1
    const edge = side > 0 ? label.text.box[2] + 4 : label.text.box[0] - 4
    put(label.net, `<g data-label="${tag(label.text.text)}" data-at="${pt(label.at)}">${path(`M${x} ${y}l${5 * side} -15H${edge}V${y + 1}H${x + 5 * side}Z`)}${text(label.text)}</g>`)
  }
  for (const supply of supplies) {
    const [x, y] = supply.at
    const mark = supply.kind === 'ground'
      ? path(`M${x} ${y}v5m-8 0h16m-13 4h10m-7 4h4`)
      : path(`M${x} ${y}v-13m-5 5 5 -5 5 5`)
    put(supply.net, `<g data-${supply.kind}="${tag(supply.text.text)}" data-at="${pt(supply.at)}">${mark}${text(supply.text)}</g>`)
  }
  const paper = options.paper ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${tag(options.paper)}"/>` : ''
  const color = options.ink ? ` color="${tag(options.ink)}"` : ''
  return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}"${color}>${paper}<g font-family="Inter, sans-serif" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${[...groups].map(([net, body]) => `<g data-net="${tag(net)}">${body}</g>`).join('')}${symbols.map(glyph).join('')}</g></svg>` }
}
