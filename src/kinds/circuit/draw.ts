import type { Item, Items } from '../../work/model'
import type { Drawing, DrawTools } from '../../work/kind'
import { dark } from '../../work/legible'
import { escapeXml } from '../../work/xml'
import { bench } from './net'
import { artFor, body, cable, colors, defsFor, labels, lay, netOf, order } from './render'
import type { Code, Note } from './schema'
import { drawCode, drawTable, table } from './tables'

export const prepare = (items: Items) => artFor([...items.values()].flatMap((i: Item) => (i.type === 'part' ? [String(i.part)] : [])))
export function draw(items: Items, part: string | undefined, tools: DrawTools): Drawing {
  const rows = part && part !== 'wiring' && part !== 'above' && items.get(part)?.type !== 'code' ? table(items, part) : undefined
  if (rows) return drawTable(rows, tools)
  const code = part ? items.get(part) : undefined
  if (code?.type === 'code') return drawCode(code as unknown as Code, tools)
  const b = bench(items, part === 'above'),
    // The cables lie in the same places from both sides.
    { ways } = lay(part === 'above' ? bench(items) : b),
    paint = colors(b),
    notes = [...items.values()].filter((i): i is Note => i.type === 'note'),
    look = { family: 'Inter', size: 26, weight: 500 },
    { family, weight } = tools.font(look),
    ink = tools.on && dark(tools.on[0]) ? '#f1f0f5' : '#3b3b45',
    write = (x: number, y: number, t: string, size: number) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${escapeXml(family)}" font-size="${size}" font-weight="${weight}" fill="${ink}">${escapeXml(t)}</text>`
  const xs: number[] = [],
    ys: number[] = []
  const take = (x: number, y: number) => (xs.push(x), ys.push(y))
  for (const p of b.parts.values()) (take(p.box[0], p.box[1]), take(p.box[2], p.box[3]))
  const names = labels(b)
  for (const l of names) (take(l.box[0], l.box[1]), take(l.box[2], l.box[3]))
  for (const w of ways.values()) for (const [x, y] of w.points) take(x, y)
  for (const n of notes) (take(n.x, n.y - 26), take(n.x + (n.w ?? 400), n.y + 34 * n.text.split('\n').length))
  if (!xs.length) return { svg: '<svg viewBox="0 0 400 250" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="250" fill="#fafafc"/></svg>', w: 400, h: 250 }
  const pad = tools.on ? 8 : 60,
    x = Math.min(...xs) - pad,
    y = Math.min(...ys) - pad,
    w = Math.max(...xs) + pad - x,
    h = Math.max(...ys) + pad - y
  const svg =
    `<svg viewBox="${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs>${defsFor([...b.parts.values()].map((p) => p.item.part))}</defs>` +
    (tools.on ? '' : `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="#fafafc"/>`) +
    [...b.parts.values()].sort(order).map((p) => `<g transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})">${body(p)}</g>`).join('') +
    b.wires.map((i) => (ways.has(i.id) ? cable(ways.get(i.id)!, i.color ?? paint.get(netOf(b, i)?.id ?? '') ?? '#2f9e6b', tools.on?.[0]) : '')).join('') +
    names.map((l) => write(l.x, l.y, l.text, 24)).join('') +
    notes.map((n) => n.text.split('\n').map((t, i) => write(n.x, n.y + i * 34, t, 26)).join('')).join('') +
    '</svg>'
  // The app shows a tenth of a millimeter as a little less than half a pixel.
  return { svg, w: w * 0.45, h: h * 0.45, letters: { text: 9, small: 10.8 } }
}
