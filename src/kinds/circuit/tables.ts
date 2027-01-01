import type { Drawing, DrawTools, Part, Table } from '../../work/kind'
import { dark } from '../../work/legible'
import { inOrder, type Item, type Items } from '../../work/model'
import { escapeXml } from '../../work/xml'
import { nameOf } from './check'
import { bench, isBoard, isJoint, split, type Bench } from './net'
import { colors, netOf } from './render'
import type { Code } from './schema'
import { pattern, program, shades, tidy } from '../../work/program'

// What a circuit says in rows: its wires, its parts, the pins of a board. Other files show them as a picture or take them as a table.
export const colorWords: [string, string][] = [['#2b2b33', 'Black'], ['#d22f27', 'Red'], ['#ee5a3c', 'Orange red'], ['#3b7dd8', 'Blue'], ['#d9a900', 'Yellow'], ['#2f9e6b', 'Green'], ['#8a5cd6', 'Purple'], ['#e2761b', 'Orange'], ['#1c9bb0', 'Teal'], ['#c2417f', 'Pink'], ['#7a8a1f', 'Olive'], ['#5566dd', 'Indigo'], ['#a0522d', 'Brown'], ['#ffffff', 'White'], ['#8b8b8f', 'Gray']]
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
export function colorWord(c: string) {
  const at = rgb(c)
  return colorWords.map(([v, w]) => [rgb(v).reduce((s, n, i) => s + (n - at[i]) ** 2, 0), w] as const).sort((a, b) => a[0] - b[0])[0][1]
}
export const ohmText = (n: number) => (n >= 1e6 ? +(n / 1e6).toFixed(2) + ' MΩ' : n >= 1000 ? +(n / 1000).toFixed(2) + ' kΩ' : n + ' Ω')
export function valueOf(b: Bench, id: string) {
  const p = b.parts.get(id)!
  // How a part is set up is not something to look for in a shop.
  return Object.entries(p.part.set ?? {})
    .filter(([k]) => k !== 'on' && k !== 'address')
    .map(([k, s]) => {
      const v = p.item.set?.[k] ?? s.start
      return s.kind === 'choice' ? (s.choices.find(([c]) => c === v)?.[1] ?? String(v)) : s.unit === 'Ω' ? ohmText(Number(v)) : v + ' ' + s.unit
    })
    .join(', ')
}
const plain = (pin: string) => pin.replace(/\.(?:\d+|l|r)$/, '')
const inHole = (b: Bench, end: string) => isJoint(b.parts.get(split(end)[0])?.part) ? '' : (isBoard(b.parts.get(split(end)[0])?.part) ? split(end)[1].replace(/^(top|bot)([+-])(\d+)$/, (_, side: string, sign: string, n: string) => `${side === 'top' ? 'top' : 'bottom'} rail ${sign === '+' ? '+' : '−'}, hole ${n}`).replace(/^[a-j]\d+$/, 'hole $&') : plain(split(end)[1]))

export type Rows = Table & { swatch?: string[]; ids?: string[] }
export function table(items: Items, part = 'wires'): Rows | undefined {
  const code = items.get(part)
  if (code?.type === 'code') return program(String(code.name), String(code.text))
  const b = bench(items)
  if (part === 'wires') {
    if (!b.wires.length) return
    const paint = colors(b),
      list = b.wires.filter((w) => !b.missing.some((m) => m.wire.id === w.id)),
      rank = (net?: { ground?: true; volts?: number }) => (net?.ground ? 0 : net?.volts ? 1 : 2)
    // The board first, and from there the power before the signals, the order in which people plug.
    const rows = list
      .map((w) => {
        const net = netOf(b, w),
          swap = !b.parts.get(split(w.a)[0])!.part.chip && !!b.parts.get(split(w.b)[0])!.part.chip,
          [from, to] = swap ? [w.b, w.a] : [w.a, w.b],
          color = w.color ?? paint.get(net?.id ?? '') ?? '#2f9e6b'
        return { id: w.id, from, to, net, color, chip: Number(!b.parts.get(split(from)[0])!.part.chip) }
      })
      .sort((x, y) => rank(x.net) - rank(y.net) || x.chip - y.chip)
    return {
      title: 'Wiring',
      head: ['No.', 'From', 'Pin', 'To', 'Pin', 'Signal', 'Color'],
      rows: rows.map((r, i) => [String(i + 1), nameOf(b, split(r.from)[0]), inHole(b, r.from), nameOf(b, split(r.to)[0]), inHole(b, r.to), r.net?.name ?? '', colorWord(r.color)]),
      swatch: rows.map((r) => r.color),
      ids: rows.map((r) => r.id),
    }
  }
  if (part === 'list') {
    if (!b.parts.size) return
    const groups = new Map<string, { name: string; value: string; names: string[] }>()
    for (const p of b.parts.values()) {
      const value = valueOf(b, p.id),
        key = p.part.id + value,
        g = groups.get(key) ?? { name: p.part.name, value, names: [] }
      g.names.push(nameOf(b, p.id))
      groups.set(key, g)
    }
    return { title: 'Parts', head: ['No.', 'Part', 'Value', 'Name', 'Count'], rows: [...groups.values()].map((g, i) => [String(i + 1), g.name, g.value, g.names.join(', '), String(g.names.length)]) }
  }
  const board = b.parts.get(part.replace(/!pins$/, ''))
  if (!board?.part.chip) return
  const rows: string[][] = []
  for (const pin of board.pins.keys()) {
    const end = board.id + '.' + pin,
      direct = b.wires.filter((w) => w.a === end || w.b === end)
    if (!direct.length && !b.seat.has(end)) continue
    const net = b.netOf.get(end)
    const others = [...new Set((net?.pins ?? []).filter((e) => split(e)[0] !== board.id && !isJoint(b.parts.get(split(e)[0])?.part)).map((e) => nameOf(b, split(e)[0]) + ' ' + plain(split(e)[1])))]
    if (others.length) rows.push([plain(pin), board.part.pins[pin]?.io ?? '', others.join(', '), net!.name])
  }
  return rows.length ? { title: 'Pins of ' + nameOf(b, board.id), head: ['Pin', 'In code', 'Goes to', 'Signal'], rows } : undefined
}
export function partsOf(items: Items): Part[] {
  const b = bench(items)
  if (!b.parts.size) return []
  const boards = [...b.parts.values()].filter((p) => p.part.chip && table(items, p.id + '!pins'))
  return [
    { id: 'wiring', name: 'Wiring', hint: 'The parts and their wires' },
    ...([...bench(items, true).parts.values()].some((p) => p.top) ? [{ id: 'above', name: 'Wiring from above', hint: 'Shows the holes behind what stands in the breadboard' }] : []),
    ...(b.wires.length ? [{ id: 'wires', name: 'Wiring table', hint: 'Every wire, from pin to pin', table: true as const }] : []),
    { id: 'list', name: 'Parts list', hint: 'What to buy, with values', table: true },
    ...boards.map((p) => ({ id: p.id + '!pins', name: 'Pins of ' + nameOf(b, p.id), hint: 'What is on each pin', table: true as const })),
    ...[...items.values()].filter((i): i is Item & Code => i.type === 'code').sort(inOrder).map((c) => ({ id: c.id, name: c.name, hint: 'Program of ' + nameOf(b, c.for), table: true as const, code: true as const })),
  ]
}

export const csv = (t: Table) => '\ufeff' + [t.head, ...t.rows].map((r) => r.map((c) => (/[",\n;]/.test(c) ? '"' + c.replaceAll('"', '""') + '"' : c)).join(',')).join('\r\n')
const ink = (tools: DrawTools) => {
  const night = !!tools.on && dark(tools.on[0])
  return night ? { text: '#f4f3f7', quiet: '#bdbac8', line: '#ffffff33', head: '#ffffff14' } : { text: '#25232c', quiet: '#65626f', line: '#1d1a2622', head: '#1d1a260a' }
}
export function drawTable(t: Rows, tools: DrawTools): Drawing {
  const c = ink(tools),
    size = 14,
    pad = 12,
    high = 32,
    most = 300
  const look = (weight: number) => ({ family: 'Inter', size, weight }),
    fonts = [tools.font(look(400)), tools.font(look(600))],
    wide = (s: string, weight = 400) => tools.measure(s, look(weight))
  // Long names go on in the next line.
  const wrap = (s: string) => {
    const out: string[] = []
    let line = ''
    for (const w of s.split(' ')) {
      if (line && wide(line + ' ' + w) > most) (out.push(line), (line = w))
      else line = line ? line + ' ' + w : w
    }
    return [...out, line]
  }
  const rows = t.rows.map((r) => r.map(wrap)),
    tag = (k: number) => (t.swatch && k === t.head.length - 1 ? 20 : 0)
  const widths = t.head.map((h, k) => Math.ceil(Math.max(wide(h, 600), ...rows.map((r) => Math.max(...r[k].map((s) => wide(s))) + tag(k))) + pad * 2))
  const heights = rows.map((r) => high + (Math.max(...r.map((v) => v.length)) - 1) * 19),
    w = widths.reduce((a, v) => a + v, 0),
    h = high + heights.reduce((a, v) => a + v, 0)
  const text = (x: number, y: number, s: string, bold = false, color = c.text) =>
    s && `<text x="${x}" y="${y}" font-family="${escapeXml(fonts[+bold].family)}" font-size="${size}" font-weight="${fonts[+bold].weight}" fill="${color}">${escapeXml(s)}</text>`
  let out = (tools.on ? '' : `<rect width="${w}" height="${h}" fill="#fff"/>`) + `<rect width="${w}" height="${high}" fill="${c.head}"/>`,
    x = 0
  t.head.forEach((s, k) => ((out += text(x + pad, 21, s, true)), (x += widths[k])))
  let y = high
  rows.forEach((r, i) => {
    out += `<path d="M0 ${y}H${w}" stroke="${c.line}"/>`
    x = 0
    r.forEach((lines, k) => {
      if (tag(k)) out += `<rect x="${x + pad}" y="${y + 10}" width="12" height="12" rx="3" fill="${t.swatch![i]}" stroke="${c.line}"/>`
      lines.forEach((s, n) => (out += text(x + pad + tag(k), y + 21 + n * 19, s, false, k === 0 && t.head[0] === 'No.' ? c.quiet : c.text)))
      x += widths[k]
    })
    y += heights[i]
  })
  return { svg: `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${out}<path d="M0 ${h - 0.5}H${w}" stroke="${c.line}"/></svg>`, w, h }
}
export function drawCode(c: Code, tools: DrawTools): Drawing {
  const night = !!tools.on && dark(tools.on[0]),
    shade = night ? ['#a5a1b3', '#8fd3a6', '#e0a4d8', '#8db8f5', '#e9b07c'] : shades,
    { text, quiet } = ink(tools),
    lines = tidy(c.text).split('\n').slice(0, 400),
    size = 13,
    look = { family: 'JetBrains Mono', size, weight: 400 },
    { family, weight } = tools.font(look),
    left = 20 + String(lines.length).length * 8,
    w = Math.ceil(left + 28 + Math.max(...lines.map((l) => tools.measure(l, look)), 200)),
    h = lines.length * 20 + 28
  const paint = (l: string) => {
    let out = '',
      at = 0
    for (const m of l.matchAll(pattern(c.name))) {
      const k = m.slice(1).findIndex((v) => v !== undefined)
      out += escapeXml(l.slice(at, m.index)) + `<tspan fill="${shade[k]}">${escapeXml(m[0])}</tspan>`
      at = m.index + m[0].length
    }
    return out + escapeXml(l.slice(at))
  }
  const body = lines.map((l, i) => `<text x="${left - 8}" y="${i * 20 + 28}" text-anchor="end" fill="${quiet}">${i + 1}</text><text x="${left + 8}" y="${i * 20 + 28}" xml:space="preserve">${paint(l)}</text>`).join('')
  return { svg: `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${tools.on ? '' : `<rect width="${w}" height="${h}" fill="#fbfafc"/>`}<g font-family="${escapeXml(family)}" font-size="${size}" font-weight="${weight}" fill="${text}">${body}</g></svg>`, w, h }
}
