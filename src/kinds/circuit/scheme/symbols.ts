import { escapeXml } from '../../../work/xml'
import { places } from '../art/index'
import type { Part, Pin } from '../kit'
import type { Dir } from '../net'

type Leg = { x: number; y: number; side: Dir; label?: string }
export type Sym = { w: number; h: number; body: string; pins: Record<string, Leg>; letter: string; kind: 'symbol' | 'box' }
type Options = Record<string, string | number | Set<string> | Map<string, Dir> | undefined> & { used?: Set<string>; sides?: Map<string, Dir> }

type Form = Omit<Sym, 'letter' | 'kind'>
const path = (d: string) => `<path d="${d}"/>`
const circle = (x: number, y: number, r: number) => `<circle cx="${x}" cy="${y}" r="${r}"/>`
const rect = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`
const text = (x: number, y: number, s: string, anchor = 'middle', size = 11, weight = 400) =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Inter, sans-serif" font-size="${size}" font-weight="${weight}" stroke="none" fill="currentColor">${escapeXml(s)}</text>`
const ink = (s: string) => `<g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${s}</g>`
const leg = (x: number, y: number, side: Dir, label?: string): Leg => ({ x, y, side, ...(label && { label }) })
const grid = (v: number) => Math.ceil(v / 10) * 10
const pinName = (s: string) => s.replace(/\.(?:\d+|l|r)$/, '')

function pairs(left: string, right: string, body: string, h = 40, y = 20): Form {
  return { w: 80, h, body, pins: { [left]: leg(0, y, 'left'), [right]: leg(80, y, 'right') } }
}

const zigzag = 'M0 20H18l4 -7 7 14 7 -14 7 14 7 -14 7 14 5 -7H80'
const arrow = (x: number, y: number) => path(`M${x} ${y}l8 -8m-6 0h6v6`)
const diode = (x: number, y: number, shape = '') => `<g transform="translate(${x} ${y})">${path('M-11 -8L5 0l-16 8ZM5 0h10' + (shape || 'M5 -9V9'))}</g>`
const contacts = (x: number, y: number) => `<g transform="translate(${x} ${y})">${path('M0 0H17m3 -2 26 -12M53 0H80')}${circle(20, 0, 2.5)}${circle(50, 0, 2.5)}</g>`

function transistor(mos: boolean, p: boolean): Form {
  const body = mos
    ? path('M0 30H28m0 -13v26M34 16v6m0 5v6m0 5v6M34 19H53V0M34 41H53V60M34 30H46v11h7' + (p ? 'M39 27l5 3-5 3' : 'M41 27l-5 3 5 3'))
    : path('M0 30H28m0 -13v26M28 25l22 -14V0M28 35l22 14V60' + (p ? 'M36 46l-4 -9 10 1' : 'M43 38l5 10-11 -1'))
  return { w: 60, h: 60, body, pins: { [mos ? 'G' : 'B']: leg(0, 30, 'left'), [mos ? 'D' : 'C']: leg(50, 0, 'up'), [mos ? 'S' : 'E']: leg(50, 60, 'down') } }
}

function switches(left: string, top: string, bottom: string, button = false): Form {
  return { w: 80, h: 60,
    body: path('M0 30H18m5 -2 26 -17M54 10H80M54 50H80' + (button ? 'M34 6V15m-8 -9h16' : '')) + circle(20, 30, 2.5) + circle(51, 10, 2.5) + circle(51, 50, 2.5),
    pins: { [left]: leg(0, 30, 'left'), [top]: leg(80, 10, 'right'), [bottom]: leg(80, 50, 'right') },
  }
}

const logic = /^(?:74hc(00|02|04|08|32|86)|lm(358|393|741))-/
function gates(part: Part, id: string): Form {
  const amp = part.id.startsWith('lm'), single = id === '741', count = single ? 1 : amp ? 2 : id === '04' ? 6 : 4
  const w = 100, h = 40 + 50 * count
  const pins: Record<string, Leg> = {}
  let body = ''
  for (let i = 0; i < count; i++) {
    const y = 40 + 50 * i, prefix = single ? '' : String(i + 1), invert = ['00', '02', '04'].includes(id)
    const plus = prefix + (amp ? 'IN+' : 'A'), minus = prefix + (amp ? 'IN-' : 'B'), out = prefix + (amp ? 'OUT' : 'Y')
    const input = id === '04' ? 'M0 0H32' : id === '86' ? 'M0 -10H32M0 10H32' : id === '02' || id === '32' ? 'M0 -10H37M0 10H37' : `M0 -10H${amp ? 32 : 34}M0 10H${amp ? 32 : 34}`
    const shape = amp || id === '04' ? 'M32 -18L74 0 32 18Z'
      : id === '00' || id === '08' ? 'M34 -17H53a17 17 0 0 1 0 34H34Z'
      : 'M32 -17Q59 -19 73 0Q59 19 32 17Q44 0 32 -17Z' + (id === '86' ? 'M26 -17Q38 0 26 17' : '')
    body += `<g transform="translate(0 ${y})">${path(input + shape + `M${invert ? id === '00' ? 76 : 80 : amp || id === '04' ? 74 : id === '08' ? 70 : 73} 0H100` + (amp ? 'M36 -10h6m-3 -3v6M36 10h6' : ''))}${invert ? circle(id === '00' ? 73 : 77, 0, 3) : ''}${single ? '' : text(10, id === '04' ? -5 : -15, plus, 'start', 9) + (id === '04' ? '' : text(10, 24, minus, 'start', 9)) + text(94, -5, out, 'end', 9)}</g>`
    pins[plus] = leg(0, y - (id === '04' ? 0 : 10), 'left')
    if (id !== '04') pins[minus] = leg(0, y + 10, 'left')
    pins[out] = leg(w, y, 'right')
  }
  const pos = single ? 'V+' : 'VCC', neg = single ? 'V-' : 'GND'
  pins[pos] = leg(50, 0, 'up')
  pins[neg] = leg(50, h, 'down')
  if (single) {
    pins.OFFSET_N1 = leg(20, h, 'down')
    pins.OFFSET_N2 = leg(80, h, 'down')
    pins.NC = leg(w, 70, 'right')
    body += path('M50 0V30m0 20v40M20 90V68l19 -13M80 90V64L57 48M94 70h6') +
      text(56, 19, pos, 'start', 10) + text(55, 76, neg, 'start', 10) +
      text(15, 82, '1', 'end', 10) + text(85, 84, '5', 'start', 10) + text(94, 66, 'NC', 'end', 9)
  } else {
    body += path(`M50 0V9M50 ${h}v-9`) + text(50, 20, pos) + text(50, h - 11, neg)
  }
  return { w, h, body, pins }
}

function form(part: Part): Form | undefined {
  const id = part.id, match = logic.exec(id)
  if (match) return gates(part, match[1] ?? match[2])
  if (id === 'resistor-axial') return pairs('1', '2', path(zigzag))
  if (id.startsWith('potentiometer-') && id !== 'potentiometer-digital-x9c' || id === 'trimmer-3296') {
    const knob = id === 'potentiometer-10k'
    const f = pairs(knob ? 'GND' : '1', knob ? 'VCC' : '3', path(zigzag + 'M40 40V28l-4 5m4 -5 4 5' + (id === 'trimmer-3296' ? 'M35 25h10' : '')))
    f.pins[knob ? 'SIG' : '2'] = leg(40, 40, 'down')
    return f
  }
  if (id === 'photoresistor-5mm') return pairs('1', '2', path(zigzag + 'M13 0l9 8m-5 -1 5 1-1 -5M24 0l8 7m-5 -1 5 1-1 -5') + circle(40, 24, 19), 50)
  if (id.startsWith('ntc-thermistor') || id === 'varistor') return pairs('1', '2', path(zigzag + 'M21 33H30L55 6') + text(60, 36, id === 'varistor' ? 'V' : '−t°'))
  if (part.ref === 'C' && (part.pins['1'] || part.pins['+'])) {
    const polar = !!part.pins['+']
    return pairs(polar ? '+' : '1', polar ? '-' : '2', path('M0 20H35m0 -12v24M45 20H80' + (polar ? 'M47 8Q41 20 47 32M23 9h8m-4 -4v8' : 'M45 8v24')))
  }
  if (id === 'inductor') return pairs('1', '2', path('M0 20H20a5 8 0 0 1 10 0a5 8 0 0 1 10 0a5 8 0 0 1 10 0a5 8 0 0 1 10 0H80'))
  if (id.startsWith('crystal-')) return pairs('1', '2', path('M0 20H28m0 -12v24M52 20H80M52 8v24') + rect(34, 10, 12, 20))
  if (id === 'led-rgb-5mm') {
    const pins = { R: leg(0, 20, 'left'), G: leg(0, 50, 'left'), B: leg(0, 80, 'left'), K: leg(80, 50, 'right') }
    return { w: 80, h: 100, pins, body: path('M61 20v60m0 -30h19') + Object.entries(pins).slice(0, 3).map(([name, { y }]) =>
      path(`M0 ${y}H27M53 ${y}h8`) + diode(38, y) + arrow(42, y - 8) + text(12, y - 5, name)).join('') }
  }
  if (/^(diode-|zener-|schottky-|led-(?:3mm|5mm|power))/.test(id)) {
    const shape = id.startsWith('zener-') ? 'M1 -13l4 4V9l4 4' : id.startsWith('schottky-') ? 'M1 -5v-4h4V9h4V5' : ''
    return pairs(part.pins.A ? 'A' : '+', part.pins.K ? 'K' : '-', path('M0 20H29M55 20H80') + diode(40, 20, shape)
      + (id.startsWith('led-') ? arrow(43, 10) + arrow(54, 11) : ''))
  }
  if (id.startsWith('transistor-') || id === 'darlington-tip120' || id.startsWith('mosfet-')) return transistor(id.startsWith('mosfet-'), /-pnp-|-p-/.test(id))
  if (id.startsWith('battery-') || id === 'power-adapter-12v') return {
    w: 40, h: 80, pins: { '+': leg(20, 0, 'up'), '-': leg(20, 80, 'down') },
    body: path('M20 0V26m-13 0h26M13 33h14M7 41h26m-20 7h14M20 48v32M28 13h8m-4 -4v8'),
  }
  if (id.startsWith('fuse-')) return pairs('1', '2', path('M0 20H80') + rect(24, 13, 32, 14))
  if (['button-6mm', 'button-12mm-cap', 'rocker-switch', 'reed-switch', 'tilt-sw520d'].includes(id)) {
    const pins = id === 'button-6mm' ? ['1.l', '2.l'] : id === 'button-12mm-cap' ? ['1', '3'] : ['1', '2']
    return pairs(pins[0], pins[1], contacts(0, 20) + (id.startsWith('button') ? path('M34 2v8m-8 -8h16') : id === 'reed-switch' ? rect(12, 3, 46, 25) : ''))
  }
  if (['slide-switch-spdt', 'toggle-switch', 'button-arcade', 'limit-switch'].includes(id)) {
    return part.pins.NC ? switches('COM', 'NC', 'NO', id === 'button-arcade') : switches('COM', 'A', 'B')
  }
  if (id === 'dip-switch-4') {
    const pins: Record<string, Leg> = {}
    let body = ''
    for (let i = 1; i <= 4; i++) {
      pins[i] = leg(0, i * 30, 'left')
      pins[i + '.2'] = leg(80, i * 30, 'right')
      body += contacts(0, i * 30)
    }
    return { w: 80, h: 140, body, pins }
  }
  if (id === 'relay-1ch-5v') {
    return { w: 120, h: 100, pins: { VCC: leg(30, 0, 'up'), GND: leg(30, 100, 'down'), IN: leg(0, 50, 'left'), NC: leg(120, 30, 'right'), NO: leg(120, 60, 'right'), COM: leg(120, 80, 'right') },
      body: rect(15, 29, 30, 42) + path('M30 0V29m0 42v29M0 50H15M75 72l19 -40m6 -2h20m-20 30h20M75 76v4h45') + '<path d="M45 50H82" stroke-dasharray="3 3"/>' + circle(75, 74, 2.5) + circle(97, 30, 2.5) + circle(97, 60, 2.5) + text(112, 25, 'NC') + text(112, 55, 'NO') + text(106, 94, 'COM') }
  }
  if (id.startsWith('solenoid-')) return pairs('+', '-', path('M0 20H22m36 0h22M29 14l22 12') + rect(22, 9, 36, 22))
  if (part.ref === 'M' && part.pins['+'] && part.pins['-']) return pairs('+', '-', path('M0 20h25m30 0h25') + circle(40, 20, 15) + text(40, 25, 'M', 'middle', 14))
  if (part.ref === 'LS' && part.pins['+'] && part.pins['-'] && !part.pins.S) {
    return pairs('+', '-', id.startsWith('buzzer')
      ? path('M0 20H22m36 0h22M22 20Q40 -4 58 20ZM31 25q9 7 18 0')
      : path('M0 20H25m28 0h27M25 12h11L53 4v32l-17 -8H25Z'))
  }
}

function pinGroups(part: Part, names: string[]) {
  const byName = new Map(names.map(name => [name, [name]]))
  for (const join of part.joins ?? []) {
    const group = [...new Set(join.flatMap(name => byName.get(name) ?? []))]
    for (const name of group) byName.set(name, group)
  }
  return [...new Set(byName.values())]
}

function sideOf(part: Part, name: string, p: Pin, index: number): Dir {
  if (p.ground || /^(GND|VSS|VEE|-V[OS]?)$/i.test(name)) return 'down'
  if (p.needs || p.gives !== undefined || /^(VCC|VDD|AVCC|VIN|VBAT|VBUS|V\+|\+V[OS]?|\d+V\d*)$/i.test(name)) return 'up'
  if (['sda', 'scl', 'sck', 'mosi', 'cs', 'rx'].some(v => v === p.wants) || /^(SDA|SCL|SCK|MOSI|CS|RX\d*|[ASR]?CLK|RESET|EN[A-B]?)$/i.test(name)) return 'left'
  if (p.wants === 'in' || p.wants === 'adc' || /^(?:[A-Z]?OUT\d*|TX\d*|Q[A-H\d](?:_N|')?|M[1-4][AB]|(?:NO|NC|COM)\.?\d*)$/i.test(name)) return 'right'
  if (p.wants || /^(?:IN\d*|[AB]IN\d*|D?IN|SIG|SER|PWM|ADDR|TRIG|RESET|SRCLR|OE)$/i.test(name)) return 'left'
  if (part.group === 'Boards') {
    if (/^A\d+$/.test(name) || p.can?.includes('in') && !p.can.includes('out')) return 'left'
    return index % 2 ? 'left' : 'right'
  }
  return index % 2 ? 'right' : 'left'
}

function box(part: Part, groups: string[][], options: Options): Form {
  const sides: Record<Dir, { names: string[]; label: string }[]> = { left: [], right: [], up: [], down: [] }
  const used = options.used
  const hide = part.group === 'Boards' && !!used
  let hidden = 0
  groups.forEach((names, index) => {
    const shown = used ? names.filter(name => used.has(name)) : []
    if (hide && !shown.length) {
      hidden += names.length
      return
    }
    const preferred = (shown.length ? shown : names).find(name => /^\d+V\d*(?:\.\d+)?$/.test(name)) ?? (shown[0] ?? names[0])
    const label = [...new Set((shown.length ? shown : names).map(pinName))].join('/')
    const clean = /^(?:\d+V\d*)(?:\/IOREF)?$|^IOREF\/\d+V\d*$/.test(label) ? pinName(preferred) : label
    const pin = part.pins[preferred] ?? {}
    let side = sideOf(part, pinName(preferred), pin, index)
    if (side !== 'up' && side !== 'down') side = names.map(name => options.sides?.get(name)).find(Boolean) ?? side
    sides[side].push({ names, label: clean })
  })
  const layout = part.id === '74hc595-dip16' ? { left: ['SRCLK', 'RCLK', 'SER'], right: ["QH'", 'QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'] } :
    part.id === 'l298n-module' ? { left: ['ENA', 'ENB', 'IN1', 'IN2', 'IN3', 'IN4'] } : undefined
  if (layout) for (const side of ['left', 'right'] as const) {
    const order = layout[side]
    if (order) sides[side].sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label))
  }
  const width = (entries: { label: string }[]) => Math.max(0, ...entries.map(({ label }) => label.length * 7))
  const spacing = (entries: { label: string }[]) => Math.max(30, grid(width(entries) + 10))
  const title = part.group === 'Chips' ? part.name.split(' ')[0] : part.name
  const w = grid(Math.max(110, Number(options.captionWidth ?? 0) + 36, title.length * 7.7 + 36, width(sides.left) + width(sides.right) + 58,
    spacing(sides.up) * sides.up.length + 36, spacing(sides.down) * sides.down.length + 36))
  const titleY = 44
  const start = 80, step = Number(options.rowStep ?? 20)
  const rightOffset = part.id === '74hc595-dip16' ? 2 : 0
  const tail = start + (Math.max(1, sides.left.length, sides.right.length + rightOffset) - 1) * step
  const h = grid(tail + (hidden ? 22 : 0) + (sides.down.length ? 38 : 22))
  const pins: Record<string, Leg> = {}
  let body = rect(10, 10, w - 20, h - 20) + text(w / 2, titleY, title, 'middle', 13, 600)
  if (hidden) body += text(w / 2, tail + 21, `+${hidden} unused pins`, 'middle', 10)
  for (const side of ['left', 'right', 'up', 'down'] as const) {
    const across = side === 'up' || side === 'down', near = side === 'left' || side === 'up'
    const column = spacing(sides[side]), first = Math.round((w - column * (sides[side].length - 1)) / 20) * 10
    sides[side].forEach(({ names, label }, i) => {
      const x = across ? first + i * column : near ? 0 : w
      const y = across ? near ? 0 : h : start + (i + (side === 'right' ? rightOffset : 0)) * step
      const d = near ? 1 : -1
      const p = leg(x, y, side, label)
      for (const name of names) pins[name] = p
      body += path(`M${x} ${y}${across ? 'v' : 'h'}${d * 10}`)
      body += across ? text(x, near ? 27 : h - 19, label) : text(x + d * 16, y + 4, label, near ? 'start' : 'end')
    })
  }
  return { w, h, pins, body }
}

export function symbolOf(part: Part, options: Options = {}): Sym {
  const names = [...new Set([...Object.keys(part.pins), ...Object.keys(places[part.id]?.pins ?? {})])]
  const groups = pinGroups(part, names)
  const letter = part.ref === 'S' ? 'SW' : part.id.startsWith('relay-') ? 'K' : part.id.startsWith('solenoid-') ? 'Y' : part.ref || 'U'
  const f = form(part)
  if (f && groups.every(group => group.some(name => f.pins[name]))) {
    for (const group of groups) {
      const pin = f.pins[group.find(name => f.pins[name])!]
      for (const name of group) f.pins[name] = pin
    }
    return { ...f, letter, kind: 'symbol', body: ink(f.body) }
  }
  const block = box(part, groups, options)
  return { ...block, letter, kind: 'box', body: ink(block.body) }
}
