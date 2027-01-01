import { places } from './art/index'
import type { XY } from './net'
import { partOf } from './parts/index'

// Parts that stand in a breadboard, seen from above. Their legs are in the same holes, but they no longer lie over the holes behind
// them. What lies flat, such as a resistor, a chip or a board, looks the same from both sides and is not here.
export type Top = { w: number; h: number; pins: Record<string, XY>; svg: string }
const flat = /^(resistor-axial|pin-header|diode|schottky|zener|reed)/
// What stands out on the front of a module: how far, how wide, its color, and whether its end is a dome or has a cap on it.
type Front = [depth: number, width: number, color: string, end?: 'dome' | 'cap']
const fronts: Record<string, Front> = {
  'mq2-module': [100, 165, '#c3cacb'], 'mq135-module': [100, 165, '#c3cacb'], 'joystick-ky023': [130, 190, '#30373a', 'cap'], 'rotary-encoder-ky040': [130, 120, '#aeb7ba', 'cap'],
  'buzzer-active': [85, 120, '#23292c'], 'buzzer-module': [85, 120, '#23292c'], 'dht11-module': [55, 120, '#3f8fcb'], 'rgb-module-ky016': [70, 50, '#c6d5d9', 'dome'],
  'traffic-light-module': [70, 50, '#c8322b', 'dome'], 'sound-sensor-ky037': [62, 95, '#c3cacb'], 'laser-ky008': [90, 60, '#c79a4a'], 'button-module-ky004': [50, 60, '#30373a', 'cap'],
  'tm1637-4digit': [70, 300, '#2a2224'], 'led-bar-10': [60, 260, '#e9ebe8'], 'flame-sensor-module': [70, 50, '#1c2023', 'dome'], 'ir-obstacle-fc51': [70, 50, '#1c2023', 'dome'],
  'vibration-sw420': [50, 60, '#2c74b4'], 'water-level-sensor': [2, 0, ''], 'touch-ttp223': [2, 0, ''],
}
// Round and other parts of their own: width, depth, and how they are drawn around the middle.
const metal = '#c3cacb',
  dark = '#23292c',
  edge = '#11171a'
const circle = (d: number, fill: string, more = '') => `<circle r="${d / 2}" fill="${fill}" stroke="${edge}" stroke-opacity=".45" stroke-width="1.5"/>${more}`
const block = (w: number, h: number, fill: string, r = 3, y = -h / 2) => `<rect x="${-w / 2}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${edge}" stroke-opacity=".5" stroke-width="1.5"/>`
const glint = (r: number) => `<ellipse cx="${-r * 0.36}" cy="${-r * 0.4}" rx="${r * 0.3}" ry="${r * 0.17}" transform="rotate(-42 ${-r * 0.36} ${-r * 0.4})" fill="#fff" opacity=".7"/>`
// The rim is flat beside the cathode, as on the part.
const lamp = (id: string, d: number, color: string) => {
  const r = d / 2 + 4.5,
    k = d / 2 + 1,
    y = Math.sqrt(r * r - k * k)
  return `<g data-live="light" data-at="0 0" data-name="led" data-r="${d / 2}" color="${color}"><path d="M${k} ${-y}A${r} ${r} 0 1 0 ${k} ${y}Z" fill="currentColor" stroke="${edge}" stroke-opacity=".5" stroke-width="1.5"/><circle r="${d / 2 - 1.5}" fill="#fff" fill-opacity=".14" stroke="#fff" stroke-opacity=".4" stroke-width="1.4"/>${id === 'led-rgb-5mm' ? '<path d="M-9 0h4M-2 0h4M5 0h4" stroke="#53636b" stroke-width="5"/>' : '<circle r="4.5" fill="#fff" opacity=".45"/>'}${glint(d / 2)}</g>`
}
const half = (w: number, h: number) => `<path d="M${-w / 2} ${h * 0.42}V${-h * 0.05}A${w / 2} ${h * 0.53} 0 0 1 ${w / 2} ${-h * 0.05}V${h * 0.42}Q${w / 2} ${h / 2} ${w / 2 - 3} ${h / 2}H${3 - w / 2}Q${-w / 2} ${h / 2} ${-w / 2} ${h * 0.42}Z" fill="${dark}" stroke="${edge}" stroke-width="1.5"/>`
const power = block(104, 13, metal, 1, -28) + block(104, 32, dark, 2, -15)
const own: Record<string, [w: number, h: number, svg: string]> = {
  'led-5mm': [59, 59, lamp('led-5mm', 50, '#d82436')],
  'led-3mm': [39, 39, lamp('led-3mm', 30, '#d82436')],
  'led-rgb-5mm': [86, 59, '<path d="M-38.1 0H38.1" stroke="#737f85" stroke-width="5" stroke-linecap="round"/><path d="M-38.1 0H38.1" stroke="#d8dcda" stroke-width="3" stroke-linecap="round"/>' + lamp('led-rgb-5mm', 50, '#c6d5d9')],
  'photoresistor-5mm': [52, 46, `<ellipse rx="25" ry="22" fill="#ecd9b0" stroke="#8b7445" stroke-width="1.5"/><path d="M-15 -11H13Q17 -8 13 -5H-13Q-17 -2 -13 1H13Q17 4 13 7H-13" fill="none" stroke="#c0502f" stroke-width="2.6"/>`],
  'ntc-thermistor-10k': [36, 24, `<ellipse rx="17" ry="11" fill="${dark}" stroke="${edge}" stroke-width="1.5"/>${glint(12)}`],
  'capacitor-electrolytic': [102, 102, circle(100, '#24303f', '<path d="M36 -34A50 50 0 0 1 36 34L30 28A41 41 0 0 0 30 -28Z" fill="#d4dbe0"/><circle r="40" fill="#c3cacb"/><path d="M-22 -22L22 22M22 -22L-22 22" stroke="#8f999d" stroke-width="2.4"/>')],
  'buzzer-passive': [122, 122, circle(120, dark, `<circle r="46" fill="none" stroke="#3c4448" stroke-width="2"/><circle r="11" fill="#0a0d0f"/><path d="M-46 0h12M-40 -6v12" stroke="#d4dbe0" stroke-width="2.6"/>`)],
  'potentiometer-10k': [166, 120, block(166, 72, '#2d3437', 6, -60) + block(110, 16, metal, 2, 12) + block(60, 32, '#b8c0c2', 4, 28)],
  'trimmer-3296': [98, 50, block(95, 47, '#2c74b4', 3) + `<circle cx="-34" cy="-10" r="9" fill="#d9b95c" stroke="#7d6320" stroke-width="1.4"/><path d="M-41 -10h14" stroke="#7d6320" stroke-width="2.4"/>`],
  dht22: [151, 78, block(151, 75, '#f1f2ee', 6) + '<path d="M-58 14h116M-58 22h116" stroke="#b9bfbd" stroke-width="3"/>'],
  'ir-receiver-vs1838b': [64, 54, half(60, 42) + `<circle cy="14" r="12" fill="#3a2227" stroke="${edge}" stroke-width="1.4"/>`],
  'resistor-network-8': [230, 27, block(229, 25, '#e4ab35', 5) + '<circle cx="-104" r="4" fill="#3a2a0a"/>'],
}
const bump = (x: number, y: number, [d, w, color, end]: Front) => {
  if (!w) return ''
  const look = `fill="${color}" stroke="${edge}" stroke-opacity=".55" stroke-width="1.5"`,
    shine = (h: number) => `<rect x="${x - w * 0.36}" y="${y + 6}" width="${w * 0.12}" height="${h - 14}" rx="3" fill="#fff" opacity=".22"/>`
  if (end === 'dome') return `<path d="M${x - w / 2} ${y}V${y + d - w / 2}A${w / 2} ${w / 2} 0 0 0 ${x + w / 2} ${y + d - w / 2}V${y}Z" ${look}/>${shine(d - w * 0.3)}`
  if (end === 'cap') return `<rect x="${x - w / 2}" y="${y}" width="${w}" height="${d * 0.55}" rx="4" ${look}/><rect x="${x - w * 0.17}" y="${y + d * 0.55}" width="${w * 0.34}" height="${d * 0.2}" ${look}/><rect x="${x - w * 0.32}" y="${y + d * 0.72}" width="${w * 0.64}" height="${d * 0.28}" rx="6" ${look}/>${shine(d * 0.55)}`
  return `<rect x="${x - w / 2}" y="${y}" width="${w}" height="${d}" rx="4" ${look}/><path d="M${x - w / 2 + 3} ${y + d - 11}H${x + w / 2 - 3}" stroke="#000" stroke-opacity=".28" stroke-width="2"/>${shine(d - 10)}`
}
const line = (pins: XY[]) => {
  const spread = (k: 0 | 1) => Math.max(...pins.map((p) => p[k])) - Math.min(...pins.map((p) => p[k]))
  return spread(1) < 4 ? 'across' : spread(0) < 4 ? 'down' : undefined
}
const made = new Map<string, Top | undefined>()
export function topOf(id: string): Top | undefined {
  if (!made.has(id)) made.set(id, make(id))
  return made.get(id)
}
function make(id: string): Top | undefined {
  const at = places[id],
    part = partOf.get(id),
    list = Object.entries(at?.pins ?? {}),
    way = part?.plugs && !flat.test(id) && list.length > 1 && line(list.map(([, p]) => p))
  if (!way) return
  const middle = list.reduce<XY>((s, [, p]) => [s[0] + p[0] / list.length, s[1] + p[1] / list.length], [0, 0]),
    seat = (x: number, y: number) => Object.fromEntries(list.map(([k, p]) => [k, [x + p[0] - middle[0], y + p[1] - middle[1]] as XY]))
  const shape = own[id] ?? (/-to92$|^hall-a3144|^mosfet-2n7000/.test(id) ? [60, 46, half(57, 43)] : /-to220$/.test(id) ? [106, 58, power] : undefined)
  if (shape) {
    const [w, h, svg] = shape
    return { w, h, pins: seat(w / 2, h / 2), svg: `<g transform="translate(${w / 2} ${h / 2})">${svg}</g>` }
  }
  // A module on its header: the edge of its board, and what is on the front of it.
  const long = way === 'across' ? at.w : at.h,
    offset = way === 'across' ? middle[0] : middle[1],
    more = fronts[id],
    front = id === 'hc-sr04' ? 120 : (more?.[0] ?? 14),
    back = 13,
    h = back * 2 + front,
    n = list.length * 25.4
  const tint = at.tint ?? '#235481'
  const parts =
    id === 'hc-sr04'
      ? [-131, 131].map((x) => `<rect x="${long / 2 + x - 80}" y="${back * 2}" width="160" height="${front - 1}" rx="5" fill="#d3d9da" stroke="${edge}" stroke-opacity=".5" stroke-width="1.5"/><rect x="${long / 2 + x - 70}" y="${back * 2 + front - 14}" width="140" height="9" rx="3" fill="#454e52"/>`).join('')
      : more
        ? bump(long / 2, back * 2 - 3, more)
        : `<rect x="${long * 0.14}" y="${back * 2}" width="${long * 0.3}" height="9" rx="1.5" fill="${dark}"/><rect x="${long * 0.6}" y="${back * 2}" width="${long * 0.18}" height="12" rx="1.5" fill="${metal}"/>`
  const bar =
    parts +
    `<rect x=".8" y="3" width="${long - 1.6}" height="${back * 2 - 6}" rx="2.5" fill="${tint}" stroke="${edge}" stroke-opacity=".55" stroke-width="1.5"/>` +
    `<rect x="${offset - n / 2}" y="1" width="${n}" height="${back * 2 - 2}" rx="3" fill="${dark}"/>` +
    list.map(([, p]) => `<rect x="${(way === 'across' ? p[0] : p[1]) - 3.6}" y="${back - 3.6}" width="7.2" height="7.2" rx="1" fill="#d9b95c"/>`).join('')
  if (way === 'across') return { w: long, h, pins: Object.fromEntries(list.map(([k, p]) => [k, [p[0], back] as XY])), svg: bar }
  // Pins on the left edge of a module look to the left when it lies, so its front is to the right.
  return { w: h, h: long, pins: Object.fromEntries(list.map(([k, p]) => [k, [back, p[1]] as XY])), svg: `<g transform="matrix(0 1 1 0 0 0)">${bar}</g>` }
}
export const hasTop = (id: string) => !!topOf(id)
