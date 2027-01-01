import { inOrder, type Items } from '../../../work/model'
import { bench, isBoard, isJoint, split, type Dir, type Net, type Placed, type XY } from '../net'
import type { Box } from '../route'
import { valueOf } from '../tables'
import { symbolOf, type Sym } from './symbols'

type Turn = 0 | 90 | 180 | 270
type Plan = { x: number; y: number; turn?: Turn; mirrored?: boolean }
export type SchemePin = { at: XY; side: Dir; net?: string }
export type SchemeText = { text: string; x: number; y: number; box: Box }
export type SchemeSymbol = {
  id: string; x: number; y: number; turn: Turn; mirrored: boolean; symbol: Sym
  box: Box; pins: Record<string, SchemePin>; ref: string; value: string; text: SchemeText
}
export type SchemeWire = { id: string; net: string; points: XY[] }
export type SchemeDot = { net: string; at: XY }
export type SchemeHop = SchemeDot & { horizontal: boolean; radius: number }
export type SchemeLabel = { net: string; at: XY; text: SchemeText; side: 'left' | 'right'; owner: string }
export type SchemeSupply = { net: string; at: XY; kind: 'ground' | 'supply'; text: SchemeText; owner: string }
export type Scheme = {
  symbols: SchemeSymbol[]; wires: SchemeWire[]; dots: SchemeDot[]; hops: SchemeHop[]
  labels: SchemeLabel[]; supplies: SchemeSupply[]; nets: Net[]; bounds: Box
  unrouted: { net: string; pins: string[] }[]
}

type Terminal = { id: string; pin: string; at: XY; side: Dir }
type PartInfo = { part: Placed; wiredTo: Set<string>; sym: Sym; ref: string; value: string; caption: string; plan?: Plan; used: Set<string>; links: Map<string, Net> }
type Segment = { a: XY; b: XY; box: Box; net: string; wire?: string }
type Pair = { a: Terminal; b: Terminal }

const turns = [0, 90, 180, 270] as const
const dirs = ['right', 'down', 'left', 'up'] as const
const grid = (v: number) => Math.round(v / 10) * 10
const dist = (a: XY, b: XY) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])
const key = (at: XY) => at.join(',')
const eq = (a: XY, b: XY) => a[0] === b[0] && a[1] === b[1]
const width = (s: string) => Math.ceil([...s].reduce((w, c) => w + (/[ilI1 .,:|']/u.test(c) ? 4 : /[MW@%Ω]/u.test(c) ? 10 : 7.3), 0))
const overlap = (a: Box, b: Box, pad = 0) => a[0] - pad < b[2] && a[2] + pad > b[0] && a[1] - pad < b[3] && a[3] + pad > b[1]
const bounds = (a: XY, b: XY): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
const on = (p: XY, b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]
const step = ([x, y]: XY, d: Dir, n: number): XY => d === 'left' ? [x - n, y] : d === 'right' ? [x + n, y] : d === 'up' ? [x, y - n] : [x, y + n]
const opposite = (d: Dir) => dirs[(dirs.indexOf(d) + 2) % 4]
const walk = (a: XY, b: XY): Dir => a[0] === b[0] ? a[1] < b[1] ? 'down' : 'up' : a[0] < b[0] ? 'right' : 'left'
const makeText = (text: string, x: number, y: number): SchemeText => ({ text, x, y, box: [x, y - 12, x + width(text), y + 3] })
const power = (net: Net) => net.ground || net.volts !== undefined

function place(info: PartInfo, x: number, y: number, turn: Turn, mirrored = false): SchemeSymbol {
  const { sym, part, ref, value, caption } = info
  const [w, h] = turn % 180 ? [sym.h, sym.w] : [sym.w, sym.h]
  const pins = Object.fromEntries(Object.entries(sym.pins).map(([name, p]) => {
    const u = mirrored ? sym.w - p.x : p.x, v = p.y
    const point = turn === 90 ? [sym.h - v, u] : turn === 180 ? [sym.w - u, sym.h - v] : turn === 270 ? [v, sym.w - u] : [u, v]
    const side = mirrored && p.side === 'left' ? 'right' : mirrored && p.side === 'right' ? 'left' : p.side
    return [name, { at: [x + point[0], y + point[1]] as XY, side: dirs[(dirs.indexOf(side) + turn / 90) % 4], net: info.links.get(name)?.id }]
  }))
  const above = !Object.values(pins).some(p => p.side === 'up')
  const text = sym.kind === 'box' && !turn && !mirrored ? makeText(caption, x + Math.floor((w - width(caption)) / 2), y + 62) : above ? makeText(caption, x + Math.min(Math.floor((w - width(caption)) / 2), 8), y - 5)
    : makeText(caption, x + w + 7, y + 9)
  return { id: part.id, x, y, turn, mirrored, symbol: sym, box: [x, y, x + w, y + h], pins, ref, value, text }
}

function partInfo(items: Items) {
  const b = bench(items)
  const parts = [...b.parts.values()].filter(p => !isBoard(p.part) && !isJoint(p.part)).sort((a, b) => inOrder(a.item, b.item))
  const byId = new Map(parts.map(p => [p.id, p]))
  const wired = new Set([...b.wires.flatMap(w => [w.a, w.b]), ...b.seat.keys()])
  const ends = new Map<string, Map<string, Net>>()
  for (const net of b.nets) {
    const visible = net.pins.filter(end => byId.has(split(end)[0]))
    const used = visible.some(end => wired.has(end)) || visible.length > 1 && new Set(visible.map(end => split(end)[0])).size > 1
    if (!used) continue
    for (const end of visible) {
      const [id, pin] = split(end)
      const pins = ends.get(id) ?? new Map<string, Net>()
      pins.set(pin, net)
      ends.set(id, pins)
    }
  }
  const counts = new Map<string, number>()
  const info = parts.map((part): PartInfo => {
    const links = ends.get(part.id) ?? new Map<string, Net>()
    const used = new Set([...links.keys()].filter(pin => wired.has(part.id + '.' + pin) ||
      links.get(pin)?.pins.some(end => split(end)[0] !== part.id)))
    const sides = new Map<string, Dir>()
    if (part.part.group === 'Boards') for (const [pin, net] of links) {
      const votes = net.pins.reduce((sum, end) => {
        const [id, name] = split(end), peer = byId.get(id)?.part
        if (!peer || id === part.id) return sum
        const wants = peer.pins[name]?.wants
        if (wants === 'adc' || wants === 'in' || wants === 'miso' || peer.group === 'Input' || peer.group === 'Sensors') return sum - 1
        if (peer.group === 'Outputs' || peer.group === 'Displays' || wants === 'pwm' || wants === 'out') return sum + 1
        return sum
      }, 0)
      const io = part.part.pins[pin]
      if (io?.io !== undefined && power(net)) sides.set(pin, net.ground ? 'down' : 'up')
      else if (io && (io.can?.includes('in') && !io.can.includes('out') || /^A\d+$|^RX\d*$/i.test(pin))) sides.set(pin, 'left')
      else if (votes) sides.set(pin, votes < 0 ? 'left' : 'right')
      else if (io?.io !== undefined) sides.set(pin, 'right')
    }
    const clusters = { left: 0, right: 0 }
    for (const [pin, side] of sides) {
      if (!used.has(pin) || side !== 'left' && side !== 'right') continue
      const net = links.get(pin)
      if (net?.pins.some(end => {
        const [id, name] = split(end), peer = byId.get(id)?.part
        return id !== part.id && peer && Object.keys(peer.pins).length === 2 && !peer.pins[name]?.ground
      })) clusters[side]++
    }
    if (part.part.group !== 'Boards') for (const [pin, net] of links) {
      if (/^(SRCLR|OE|MR|RESET|EN)$/.test(pin) && power(net)) sides.set(pin, net.ground ? 'down' : 'up')
    }
    const rowStep = Math.max(clusters.left, clusters.right) >= 6 ? 60 : Math.max(clusters.left, clusters.right) >= 3 ? 40 : 20
    const settings = { ...part.item.set, sides, rowStep, ...(part.part.group === 'Boards' && used.size ? { used } : {}) }
    let sym = symbolOf(part.part, settings)
    const n = (counts.get(sym.letter) ?? 0) + 1
    counts.set(sym.letter, n)
    const ref = sym.letter + n
    const value = valueOf(b, part.id)
    const model = sym.kind === 'symbol' && /^(?:74hc|lm3[59]|lm741)/.test(part.part.id) ? part.part.id.split('-')[0].toUpperCase() :
      /^(?:mosfet|darlington)-/.test(part.part.id) ? part.part.id.split('-').at(-1)?.toUpperCase() :
      part.part.id.startsWith('transistor-') ? part.part.name.match(/\b(?:2N|BC|S)[A-Z0-9]+\b/)?.[0] : ''
    const caption = [ref, part.item.name || model, value].filter(Boolean).join('  ')
    if (sym.kind === 'box' && width(caption) + 32 > sym.w) sym = symbolOf(part.part, { ...settings, captionWidth: width(caption) })
    const wiredTo = new Set(b.wires.flatMap(w => {
      const [a, c] = [split(w.a)[0], split(w.b)[0]]
      return a === part.id ? [c] : c === part.id ? [a] : []
    }))
    return { part, wiredTo, sym, ref, value, caption, plan: part.item.plan as Plan | undefined, used, links }
  })
  return { b, info }
}

function positions(info: PartInfo[], was?: Scheme) {
  const placed = new Map<string, SchemeSymbol>()
  const former = new Map(was?.symbols.map(p => [p.id, p]))
  const byId = new Map(info.map(p => [p.part.id, p]))
  const occupied = new Map<string, Box>()
  const areas = new Map<string, Box[]>()
  const cover = (p: SchemeSymbol) => {
    const regions: Box[] = [p.box]
    if (p.text.box[0] < p.box[0] || p.text.box[1] < p.box[1] || p.text.box[2] > p.box[2] || p.text.box[3] > p.box[3]) regions.push(p.text.box)
    const links = byId.get(p.id)!.links
    const done = new Set<string>()
    for (const [name, net] of links) {
      const pin = p.pins[name]
      if (!pin || !power(net) || pin.side !== (net.ground ? 'down' : 'up')) continue
      const [x, y] = pin.at, k = key(pin.at)
      if (done.has(k)) continue
      done.add(k)
      regions.push(net.ground ? [x - 15, y, x + 15, y + 35] : [x - 15, y - 39, x + 15, y])
    }
    return regions
  }
  const save = (p: SchemeSymbol) => {
    placed.set(p.id, p)
    const regions = cover(p)
    areas.set(p.id, regions)
    occupied.set(p.id, [Math.min(...regions.map(b => b[0])), Math.min(...regions.map(b => b[1])),
      Math.max(...regions.map(b => b[2])), Math.max(...regions.map(b => b[3]))])
  }
  const free = (p: SchemeSymbol) => {
    const regions = cover(p)
    for (const [id, box] of occupied) {
      if (regions.some(r => overlap(r, box, 16) && areas.get(id)!.some(other => overlap(r, other, 16)))) return false
    }
    return true
  }
  for (const p of info) if (p.plan && Number.isFinite(p.plan.x) && Number.isFinite(p.plan.y))
    save(place(p, p.plan.x, p.plan.y, turns.find(t => t === p.plan?.turn) ?? 0, !!p.plan.mirrored))
  for (const p of info) {
    const old = former.get(p.part.id)
    if (old && !placed.has(old.id)) {
      const next = place(p, old.x, old.y, old.turn, old.mirrored)
      if (free(next)) save(next)
    }
  }
  const boards = info.filter(p => p.part.part.group === 'Boards')
  const main = boards[0] ?? info.find(p => p.sym.kind === 'box' && p.used.size >= 2) ?? info[0]
  const anchor = (p: PartInfo, x: number, y: number) => {
    if (placed.has(p.part.id)) return
    let next = place(p, x, y, 0)
    while (!free(next)) next = place(p, next.x + 30, y, 0)
    save(next)
  }
  if (main) anchor(main, 0, 0)
  for (const board of boards.slice(1)) {
    const previous = [...placed.values()].filter(p => byId.get(p.id)?.part.part.group === 'Boards')
    anchor(board, grid(Math.max(0, ...previous.map(p => p.box[2])) + (main && main.used.size >= 8 ? 410 : 160)), 0)
  }
  const useful = (p: PartInfo, signalOnly: boolean) => [...p.links].flatMap(([pin, net]) =>
    signalOnly && power(net) ? [] : net.pins.flatMap(end => {
      const [id, name] = split(end), peer = id !== p.part.id && placed.get(id)
      const to = peer ? peer.pins[name] : undefined
      return to && p.sym.pins[pin] ? [{ pin, peer: peer as SchemeSymbol, to, net }] : []
    }))
  let col = 0
  const decoupled = new Set<string>()
  while (placed.size < info.length) {
    const pending = info.filter(p => !placed.has(p.part.id))
    const ranked = pending.map(p => ({ p, ties: useful(p, true) })).sort((a, b) => b.ties.length - a.ties.length || Number(b.p.sym.kind === 'box') - Number(a.p.sym.kind === 'box'))
    const { p, ties } = ranked[0], rail = ties.length ? [] : useful(p, false)
    const connected = ties.length ? ties : rail
    if (!connected.length) {
      const occupiedBottom = Math.max(0, ...[...occupied.values()].map(b => b[3]))
      anchor(p, col * 160, grid(occupiedBottom + 35))
      col = (col + 1) % 3
      continue
    }
    const two = new Set(Object.values(p.sym.pins)).size === 2
    const pot = p.sym.letter === 'RV' && p.sym.kind === 'symbol'
    const rails = [...p.links.values()]
    const cap = two && p.sym.letter === 'C' && !ties.length && rails.some(net => net.ground) &&
      rails.some(net => !net.ground && net.volts !== undefined)
    if (cap) {
      const rankedChips = [...new Set(rail.map(t => t.peer))].filter(peer => {
        const chip = byId.get(peer.id)
        return chip && ['Boards', 'Chips'].includes(chip.part.part.group) &&
          rail.some(t => t.peer === peer && t.net.ground) && rail.some(t => t.peer === peer && !t.net.ground)
      }).sort((a, b) => Number(p.wiredTo.has(b.id)) - Number(p.wiredTo.has(a.id)) +
        Number(decoupled.has(a.id)) - Number(decoupled.has(b.id)))
      const ground = [...p.links].find(([, net]) => net.ground)![0]
      const turn = p.sym.pins[ground].side === 'right' ? 90 : 270
      for (const chip of rankedChips) {
        for (const [x, y] of [[chip.box[2] - 20, chip.y - 160], [chip.box[2] + 24, chip.y - 110],
          [chip.x - 54, chip.y - 130], [chip.box[2] + 24, chip.y - 180], [chip.x - 54, chip.y - 200]]) {
          const next = place(p, grid(x), grid(y), turn)
          if (free(next)) { save(next); decoupled.add(chip.id); break }
        }
        if (placed.has(p.part.id)) break
      }
      if (placed.has(p.part.id)) continue
    }
    const pull = p.part.part.id === 'resistor-axial' && ties.length > 0 && [...p.links.values()].find(power)
    if (pull) {
      const powerPin = [...p.links].find(([, net]) => net === pull)![0]
      const from = p.sym.pins[powerPin]
      const dir = pull.ground ? 'down' : 'up'
      const turn = turns[(dirs.indexOf(dir) - dirs.indexOf(from.side) + 4) % 4]
      const across = ties.map(t => t.to.at[0])
      const y = pull.ground ? Math.max(...ties.map(t => t.to.at[1])) : Math.min(...ties.map(t => t.to.at[1]))
      const center = grid((Math.min(...across) + Math.max(...across)) / 2)
      for (const distance of [30, 50, 80, 110, 150]) {
        for (const lane of [0, -20, 20, -40, 40, -70, 70]) {
          const next = place(p, center - 20 + lane, grid(pull.ground ? y + distance : y - distance - p.sym.w), turn)
          if (free(next)) { save(next); break }
        }
        if (placed.has(p.part.id)) break
      }
      if (placed.has(p.part.id)) continue
    }
    const orientations = two || pot ? turns : [0] as const
    let best: SchemeSymbol | undefined, cost = Infinity
    const base = orientations.map(turn => place(p, 0, 0, turn))
    for (const { pin, peer, to, net } of connected.slice(0, 12)) {
      const supply = power(net)
      const first = supply ? 'right' : pull ? pull.ground ? 'down' : 'up' : to.side
      const sides: Dir[] = supply ? ['right', 'left', 'up', 'down'] : [first, to.side, 'right', 'left', 'up', 'down']
      for (const oriented of base) {
        const from = oriented.pins[pin]
        const badRail = [...p.links].reduce((n, [name, link]) => {
          const dir = oriented.pins[name]?.side
          return n + (!dir || !power(link) ? 0 : dir === (link.ground ? 'down' : 'up') ? -15 : dir === (link.ground ? 'up' : 'down') ? 36 : 14)
        }, 0)
        const railForm = pot ? badRail * 3 : badRail
        const motor = p.sym.letter === 'M' && two && ties.length === 2 && ties[0].peer === ties[1].peer && oriented.turn % 180 === 0 ? 30 : 0
        for (const side of new Set(sides)) {
          const axis = side === 'left' || side === 'right' ? 0 : 1
          const other = 1 - axis
          const facing = from.side === opposite(side)
          const relative = [...to.at] as XY
          if (supply) relative[1] = peer.y + Math.round((peer.box[3] - peer.y) / 2 / 10) * 10
          const out = occupied.get(peer.id)!
          const edge = side === 'left' || side === 'up' ? out[axis] : out[axis + 2]
          relative[axis] = edge
          const gap = supply ? 46 : axis === 0 ? (two && facing ? 40 : 60) : pull ? 35 : 48
          const target = step(relative, side, gap)
          const origin: XY = [target[0] - from.at[0], target[1] - from.at[1]]
          if (side === 'right' || side === 'down') origin[axis] = target[axis]
          else origin[axis] = target[axis] - oriented.box[axis + 2]
          const [ox, oy] = origin.map(grid)
          for (const lane of [0, 30, -30, 60, -60, 90, -90, 130, -130, 180, -180, 240, -240]) {
            const x = ox + (other === 0 ? lane : 0), y = oy + (other === 1 ? lane : 0)
            let nearby = 0
            for (const t of ties) {
              const [a, b] = oriented.pins[t.pin].at
              nearby += Math.min(400, Math.abs(x + a - t.to.at[0]) + Math.abs(y + b - t.to.at[1]))
            }
            nearby /= ties.length || 1
            const score = Math.abs(lane) * 0.55 + 0.63 * nearby + (facing || supply ? 0 : 33) +
              (side === first ? 0 : pull ? 65 : 40) + railForm + motor + (oriented.turn ? 2 : 0)
            if (score >= cost) continue
            const moved = place(p, x, y, oriented.turn)
            if (free(moved)) { best = moved; cost = score }
          }
        }
      }
    }
    if (best) save(best)
    else anchor(p, 0, grid(Math.max(0, ...[...occupied.values()].map(b => b[3])) + 40))
  }
  return info.map(p => placed.get(p.part.id)!)
}

function compact(path: XY[]) {
  const points: XY[] = []
  for (const p of path) {
    if (points.length && eq(points.at(-1)!, p)) continue
    if (points.length > 1 && walk(points.at(-2)!, points.at(-1)!) === walk(points.at(-1)!, p)) points.pop()
    points.push(p)
  }
  return points
}

const segments = (points: XY[], net: string): Segment[] => points.slice(1).map((b, i) => ({ a: points[i], b, box: bounds(points[i], b), net }))
function meeting(a: Segment, b: Segment): 'overlap' | XY | undefined {
  const x = a.box, y = b.box
  const l = Math.max(x[0], y[0]), t = Math.max(x[1], y[1]), r = Math.min(x[2], y[2]), d = Math.min(x[3], y[3])
  if (l > r || t > d) return
  return l < r || t < d ? 'overlap' : [l, t]
}

class Page {
  walls: Box[]
  pins: Terminal[]
  wires: SchemeWire[] = []
  labels: SchemeLabel[] = []
  supplies: SchemeSupply[] = []
  spans: Segment[] = []
  crossed = new Map<string, Set<string>>()

  constructor(symbols: SchemeSymbol[], pins: Terminal[]) {
    this.walls = symbols.flatMap(p => [p.box, p.text.box])
    this.pins = pins
  }

  check(points: XY[], net: string, max = 2, near = this.spans) {
    let crosses = 0
    let seen: Set<string> | undefined, additions: Map<string, Set<string>> | undefined
    for (const s of segments(points, net)) {
      const b = s.box
      if (this.walls.some(w => overlap(b, w) || (
        (b[0] === b[2] && (b[0] === w[0] || b[0] === w[2]) && b[1] < w[3] && b[3] > w[1]) ||
        (b[1] === b[3] && (b[1] === w[1] || b[1] === w[3]) && b[0] < w[2] && b[2] > w[0])
      ))) return
      if (this.pins.some(p => on(p.at, b) && !eq(p.at, points[0]) && !eq(p.at, points.at(-1)!))) return
      for (const other of near) {
        if (other.net === net) continue
        const hit = meeting(s, other)
        if (!hit) continue
        if (hit === 'overlap' || [s.a, s.b, other.a, other.b].some(p => dist(p, hit) < 6)) return
        const k = key(hit)
        if (other.wire) {
          const crossed = this.crossed.get(other.wire)
          if (!crossed?.has(k)) {
            additions ??= new Map()
            const newPoints = additions.get(other.wire) ?? new Set()
            newPoints.add(k)
            if ((crossed?.size ?? 0) + newPoints.size > 2) return
            additions.set(other.wire, newPoints)
          }
        }
        if (seen?.has(k)) continue
        if (crosses >= max) return
        crosses++
        seen ??= new Set()
        seen.add(k)
      }
    }
    for (let i = 1; i < points.length - 1; i++) if (walk(points[i - 1], points[i]) === opposite(walk(points[i], points[i + 1]))) return
    return { crosses }
  }

  fits(box: Box) {
    return !this.walls.some(b => overlap(b, box, 1)) && !this.pins.some(p => on(p.at, box)) &&
      !this.spans.some(s => overlap(s.box, box, 1))
  }

  wire(id: string, net: string, points: XY[]) {
    if (points.length < 2) return
    this.wires.push({ id, net, points })
    const added = segments(points, net)
    const crossed = new Set<string>()
    this.crossed.set(id, crossed)
    for (const s of added) {
      s.wire = id
      for (const other of this.spans) {
        if (other.net === net || !other.wire) continue
        const point = meeting(s, other)
        if (!point || point === 'overlap') continue
        const k = key(point)
        crossed.add(k)
        this.crossed.get(other.wire)!.add(k)
      }
    }
    this.spans.push(...added)
  }

  path(a: Terminal, b: Terminal, net: string, limit = 400, crossings = 2): XY[] | undefined {
    if (dist(a.at, b.at) > limit) return
    const [s, t] = [step(a.at, a.side, 10), step(b.at, b.side, 10)]
    const near = this.spans.filter(line => line.net !== net)
    let best: XY[] | undefined, score = Infinity
    const tryPath = (mid: XY[]) => {
      const p = compact([a.at, s, ...mid, t, b.at])
      const d = p.slice(1).reduce((n, q, i) => n + dist(p[i], q), 0)
      const base = d + (p.length - 2) * 13
      if (d > limit || base >= score) return
      const tested = this.check(p, net, crossings, near)
      if (!tested) return
      const cost = base + tested.crosses * 37
      if (cost < score) { best = p; score = cost }
    }
    const [x, y] = s, [u, v] = t
    tryPath([[u, y]])
    tryPath([[x, v]])
    if (score === dist(a.at, b.at)) return best
    const xs = new Set<number>([grid((x + u) / 2), x, u]), ys = new Set<number>([grid((y + v) / 2), y, v])
    for (const d of [10, 20, 30, 50, 70]) {
      xs.add(grid(Math.min(x, u) - d)).add(grid(Math.max(x, u) + d))
      ys.add(grid(Math.min(y, v) - d)).add(grid(Math.max(y, v) + d))
    }
    for (const q of xs) tryPath([[q, y], [q, v]])
    for (const q of ys) tryPath([[x, q], [u, q]])
    if (best) return best
    for (const q of xs) for (const r of ys) {
      tryPath([[q, y], [q, r], [u, r]])
      tryPath([[x, r], [q, r], [q, v]])
    }
    return best
  }

  mark(p: Terminal, net: Net, name: string) {
    const kind = net.ground ? 'ground' : net.volts !== undefined ? 'supply' : undefined
    const dir = kind === 'ground' ? 'down' : 'up'
    const bestSide = p.side === 'left' ? 'left' : 'right'
    const id = 'mark:' + p.id + '.' + p.pin
    const tryAt = (at: XY, approach?: XY[]) => {
      const choices = kind ? [dir] as const : [bestSide, opposite(bestSide)] as const
      for (const side of choices) {
        const right = side === 'right'
        const text = kind ? makeText(name, at[0] - Math.floor(width(name) / 2), at[1] + (kind === 'ground' ? 26 : -19)) :
          makeText(name, right ? at[0] + 7 : at[0] - width(name) - 7, at[1] - 3)
        const actual: Box = kind ? [at[0] - 9, at[1] + (kind === 'ground' ? 0 : -16), at[0] + 9, at[1] + (kind === 'ground' ? 14 : 0)] :
          [right ? at[0] : text.box[0] - 4, text.box[1], right ? text.box[2] + 4 : at[0], at[1] + 2]
        const walls = kind ? [actual, text.box] : [actual]
        if (!walls.every(box => this.fits(box))) continue
        let points = approach
        if (!points) {
          this.walls.push(...walls.slice(1))
          points = this.path(p, { id, pin: '', at, side: opposite(side) }, net.id, 290)
          this.walls.length -= walls.length - 1
        }
        if (!points || segments(points, net.id).some(s => walls.some(box => overlap(s.box, box)))) continue
        this.wire(id, net.id, points)
        if (kind) this.supplies.push({ net: net.id, at, kind, text, owner: p.id })
        else this.labels.push({ net: net.id, at, text, side: right ? 'right' : 'left', owner: p.id })
        this.walls.push(...walls)
        return true
      }
      return false
    }
    for (const length of [10, 4, 20, 30, 40, 50, 60, 80, 100, 120, 160, 200, 260]) {
      const lead = step(p.at, p.side, length)
      const offsets = kind && p.side === dir ? [0, 10, -10, 20, -20] : [0, 10, -10, 20, -20, 30, -30, 40, -40]
      for (const offset of offsets) {
        const join = step(lead, p.side === 'left' || p.side === 'right' ? 'down' : 'right', offset)
        const at = kind && p.side !== dir ? step(join, dir, 10) : join
        const points = compact([p.at, lead, join, at])
        if (this.check(points, net.id) && tryAt(at, points)) return true
      }
    }
    for (const n of [30, 60, 90, 120]) for (const side of [p.side, 'up', 'down', 'left', 'right'] as const) {
      const middle = step(p.at, side, n)
      for (const offset of [0, -20, 20, -50, 50, -80, 80]) {
        const at = step(middle, side === 'left' || side === 'right' ? 'down' : 'right', offset)
        if (tryAt(at)) return true
      }
    }
    return false
  }

}

function tree(ends: Terminal[]): Pair[] {
  const choices = ends.flatMap((a, i) => ends.slice(i + 1).map((b, j) => ({
    a, b, i, j: i + j + 1, cost: dist(a.at, b.at) + (a.side === opposite(b.side) ? 0 : 18),
  }))).sort((a, b) => a.cost - b.cost)
  const group = ends.map((_, i) => i), out: Pair[] = []
  for (const e of choices) {
    const from = group[e.i], into = group[e.j]
    if (from === into) continue
    out.push(e)
    group.forEach((v, i) => { if (v === from) group[i] = into })
    if (out.length === ends.length - 1) break
  }
  return out
}

function marks(spans: Segment[]) {
  const joins = new Map<string, SchemeDot>()
  const hops = new Map<string, SchemeHop>()
  const directions = new Map<string, Set<Dir>>()
  function visit(point: XY, s: Segment) {
    const id = s.net + '/' + key(point)
    let sides = directions.get(id)
    if (!sides) { sides = new Set(); directions.set(id, sides) }
    if (!eq(point, s.a)) sides.add(walk(point, s.a))
    if (!eq(point, s.b)) sides.add(walk(point, s.b))
    if (sides.size >= 3) joins.set(id, { net: s.net, at: point })
  }
  for (let i = 0; i < spans.length; i++) for (let j = 0; j < i; j++) {
    const a = spans[i], b = spans[j], hit = meeting(a, b)
    if (!hit) continue
    if (a.net !== b.net) {
      if (hit === 'overlap') continue
      const over = a.a[1] === a.b[1] ? a : b
      hops.set(over.net + '/' + key(hit), { net: over.net, at: hit, horizontal: true, radius: 4 })
    } else if (hit === 'overlap') {
      for (const p of [a.a, a.b, b.a, b.b]) if (on(p, a.box) && on(p, b.box)) {
        visit(p, a)
        visit(p, b)
      }
    } else {
      visit(hit, a)
      visit(hit, b)
    }
  }
  return { dots: [...joins.values()], hops: [...hops.values()] }
}

export function scheme(items: Items, was?: Scheme): Scheme {
  const { b, info } = partInfo(items)
  const symbols = positions(info, was)
  const byNet = new Map<string, Terminal[]>()
  const all: Terminal[] = []
  const order = new Map([...b.wires.flatMap(w => [w.a, w.b]), ...b.seat.keys()].map((e, i) => [e, i]))
  for (const symbol of symbols) {
    const listed = new Set<string>()
    const pins = Object.entries(symbol.pins).sort(([a], [b]) => (order.get(symbol.id + '.' + a) ?? Infinity) - (order.get(symbol.id + '.' + b) ?? Infinity))
    for (const [pin, p] of pins) {
      const k = key(p.at)
      if (listed.has(k)) continue
      listed.add(k)
      const terminal = { id: symbol.id, pin, at: p.at, side: p.side }
      all.push(terminal)
      if (!p.net) continue
      let ends = byNet.get(p.net)
      if (!ends) { ends = []; byNet.set(p.net, ends) }
      ends.push(terminal)
    }
  }
  const nets = b.nets.filter(n => byNet.has(n.id))
  const name = (net: Net) => {
    if (net.ground) return net.name
    if (net.volts !== undefined) {
      const voltage = '+' + String(net.volts).replace('.', 'V') + (Number.isInteger(net.volts) ? 'V' : '')
      const suffix = net.name.split(' ').slice(2).join(' ')
      return suffix ? voltage + ' ' + suffix : voltage
    }
    if (/^(SDA|SCL)( \d+)?$/.test(net.name)) return net.name
    for (const p of byNet.get(net.id) ?? []) {
      const part = b.parts.get(p.id)!.part
      if (part.group !== 'Boards' || !part.pins[p.pin]?.io) continue
      const name = /^\d+$/.test(p.pin) ? 'D' + p.pin : p.pin
      return net.name.endsWith(' ' + name) || !/ \d+$/.test(net.name) ? name : name + net.name.slice(net.name.lastIndexOf(' '))
    }
    return net.name
  }
  const names = new Map<string, string>(), taken = new Set<string>()
  for (const net of nets) {
    const first = name(net)
    let used = first, i = 2
    while (taken.has(used)) used = first + ' · ' + i++
    taken.add(used)
    names.set(net.id, used)
  }
  const oldById = new Map(was?.wires.map(w => [w.id, w]))
  const id = ({ a, b }: Pair) => a.id + '.' + a.pin + '/' + b.id + '.' + b.pin
  const tasks = nets.filter(n => !power(n)).flatMap(net => tree(byNet.get(net.id)!).map(edge => ({ edge, net, id: id(edge) })))
    .sort((a, b) => dist(a.edge.a.at, a.edge.b.at) - dist(b.edge.a.at, b.edge.b.at))
  const early = new Set<Terminal>()
  const pinId = (p: Terminal) => p.id + '.' + p.pin
  let unrouted: Scheme['unrouted'] = []
  let page = new Page(symbols, all)
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt) page = new Page(symbols, all)
    const marked = new Set<Terminal>()
    unrouted = []
    const mark = (p: Terminal, net: Net) => {
      if (marked.has(p)) return true
      if (!page.mark(p, net, names.get(net.id)!)) return false
      marked.add(p)
      return true
    }
    for (const net of nets.filter(power)) for (const p of byNet.get(net.id)!) {
      if (!mark(p, net)) unrouted.push({ net: net.id, pins: [pinId(p)] })
    }
    const kept = new Set<string>()
    for (const { edge, net, id } of tasks) {
      const old = oldById.get(id)
      if (old && old.net === net.id && eq(old.points[0], edge.a.at) && eq(old.points.at(-1)!, edge.b.at) &&
        walk(old.points[0], old.points[1]) === edge.a.side && walk(old.points.at(-1)!, old.points.at(-2)!) === edge.b.side &&
        page.check(old.points, net.id)) {
        kept.add(id)
        page.wire(id, net.id, old.points)
      }
    }
    const connected = new Map<Terminal, Set<Terminal>>()
    const join = ({ a, b }: Pair) => {
      const group = new Set([...(connected.get(a) ?? [a]), ...(connected.get(b) ?? [b])])
      for (const p of group) connected.set(p, group)
    }
    for (const task of tasks) {
      if (kept.has(task.id)) { join(task.edge); continue }
      if (dist(task.edge.a.at, task.edge.b.at) > 95) continue
      const points = page.path(task.edge.a, task.edge.b, task.net.id)
      if (points) {
        join(task.edge)
        kept.add(task.id)
        page.wire(task.id, task.net.id, points)
      }
    }
    const markGroup = (p: Terminal, net: Net) => {
      const group = [...(connected.get(p) ?? [p])]
      return group.some(t => marked.has(t)) || [p, ...group.filter(t => t !== p)].some(t => mark(t, net))
    }
    for (const net of nets) for (const p of byNet.get(net.id)!) if (early.has(p)) markGroup(p, net)
    const pending: typeof tasks = []
    for (const task of tasks) {
      const { edge, net, id } = task
      if (kept.has(id) || connected.get(edge.a)?.has(edge.b) || marked.has(edge.a) && marked.has(edge.b)) continue
      if (early.has(edge.a) || early.has(edge.b) || dist(edge.a.at, edge.b.at) > 400) { pending.push(task); continue }
      const points = page.path(edge.a, edge.b, net.id)
      if (points) { join(edge); page.wire(id, net.id, points) }
      else pending.push(task)
    }
    const size = early.size
    for (const { edge, net, id } of pending) {
      const a = markGroup(edge.a, net), b = markGroup(edge.b, net)
      if (a && b) continue
      const points = page.path(edge.a, edge.b, net.id)
      if (points) { join(edge); page.wire(id, net.id, points) }
      else {
        early.add(edge.a)
        early.add(edge.b)
        unrouted.push({ net: net.id, pins: [pinId(edge.a), pinId(edge.b)] })
      }
    }
    if (early.size === size) break
  }
  const { dots, hops } = marks(page.spans)
  const boxes = [...page.walls, ...page.spans.map(s => s.box)]
  const boundsOf: Box = boxes.length ? [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])),
    Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))] : [0, 0, 160, 100]
  return { symbols, wires: page.wires, labels: page.labels, supplies: page.supplies, dots, hops, nets, bounds: boundsOf, unrouted }
}
