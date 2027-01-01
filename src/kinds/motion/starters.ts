import type { Brand } from '../../work/kind'
import { many, newId, type Item } from '../../work/model'
import { counter, headline } from './guide'
import { hex, type Film, type Layer } from './schema'
import { ink } from './layout'

export const templates = ['Title', 'Quote', 'Counting number', 'List', 'Product shot', 'Before and after', 'End card', 'Blank']
export function starter(name: string, film: Film, at: string, brand?: Brand) {
  const id = newId(),
    { w, h, fps } = film,
    length = fps * (name === 'List' ? 9 : 5)
  const scene: Item = { id, type: 'scene', at, name, length }
  const accent = brand?.colors.find((c) => hex.safeParse(c.value).success)?.value ?? '#ee542e'
  const list: Partial<Layer>[] = []
  const scale = Math.min(w / 1920, h / 1080),
    portrait = w < h
  const add = (type: string, x: number, y: number, width: number, height: number, p: Partial<Layer>) =>
    list.push({ type, x: Math.round(w * x), y: Math.round(h * y), w: Math.round(w * width), h: Math.round(h * height), ...p })
  const label = (text: string, x: number, y: number, width: number, size: number, p: Partial<Layer> = {}) =>
    add('text', x, y, width, Math.min(1 - y - 0.08, ((size * 1.3 * scale) / h) * text.split('\n').length), {
      size: Math.max(1, Math.round(size * scale)),
      font: brand?.heading ?? 'Arial',
      runs: [{ text }],
      ...p,
    })
  const sun = (x: number, y: number, d: number) =>
    add('shape', x, y, d, (d * w) / h, {
      name: 'Sun',
      shape: 'orbit',
      color: accent,
      keys: {
        rotate: [
          { frame: 0, value: -25, ease: 'out' },
          { frame: length - 1, value: 18 },
        ],
      },
    })
  if (name === 'Title') {
    const d = portrait ? 0.64 : 0.415
    sun(portrait ? 0.18 : 0.525, portrait ? 0.51 : (1 - (d * w) / h) / 2, d)
    label('FIELD NOTES     /     01', 0.08, 0.11, 0.8, 34, { bold: true })
    label('After\nhours', 0.08, portrait ? 0.18 : 0.26, 0.45, 223, { bold: true, enter: 'rise' })
    label('A walk through the city at dusk', 0.08, portrait ? 0.45 : 0.845, 0.84, 42, { font: brand?.body ?? 'Arial' })
  } else if (name === 'Quote') {
    label('“', 0.09, 0.12, 0.4, 255, { color: accent, font: 'Georgia' })
    label('The night is more alive\nthan the day.', 0.1, 0.36, 0.8, 112, { font: brand?.heading ?? 'Georgia', enter: 'rise' })
    label('Vincent van Gogh', 0.1, 0.79, 0.78, 44)
  } else if (name === 'Counting number') {
    add('code', 0.1, 0.22, 0.8, 0.5, {
      name: 'Count',
      tsx: counter,
      inputs: { end: { type: 'number', default: 75, min: 0, max: 100 }, ink: { type: 'color', default: ink } },
    })
    label('of the way there', 0.1, 0.71, 0.8, 64, { align: 'center', enter: 'fade' })
  } else if (name === 'List') {
    ;['Choose a route', 'Pack a camera', 'Wait for dusk'].forEach((s, i) => {
      const y = 0.18 + i * 0.245
      label('0' + (i + 1), 0.09, y, 0.12, 85, { color: accent, bold: true })
      label(s, 0.24, y, 0.68, 99, { bold: true, enter: 'rise', start: i * fps })
    })
  } else if (name === 'Product shot') {
    add('shape', 0.15, 0.12, 0.7, 0.76, { radius: 40 * scale, color: ink })
    if (brand?.logo) add('picture', 0.32, 0.25, 0.36, 0.5, { picture: brand.logo })
    else {
      add('shape', 0.17, 0.155, 0.66, 0.69, { radius: 20 * scale, color: '#ffffff' })
      sun(0.395, 0.5 - (0.105 * w) / h, 0.21)
    }
  } else if (name === 'Before and after') {
    add('shape', 0.5, 0, 0.5, 1, {
      color: ink,
      keys: {
        x: [
          { frame: 0, value: w, ease: 'out' },
          { frame: Math.round(fps * 0.6), value: w / 2 },
        ],
      },
    })
    label('Before', 0.09, 0.44, 0.36, 110, { bold: true })
    label('After', 0.59, 0.44, 0.32, 110, { bold: true, color: '#ffffff', enter: 'fade', start: Math.round(fps * 0.45) })
  } else if (name === 'End card') {
    sun(0.46, 0.21, 0.08)
    label('See you at dusk.', 0.08, 0.48, 0.84, 140, { align: 'center', bold: true, enter: 'rise', by: 'word' })
  }
  const keys = many(list.length)
  return [scene, ...list.map((l, i) => ({ id: newId(), at: keys[i], in: id, ...l }) as Item)]
}
export const codeLayer = { tsx: headline, inputs: { title: { type: 'text', default: 'After hours' }, ink: { type: 'color', default: ink } } }
