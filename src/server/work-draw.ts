import sharp from 'sharp'
import type { Drawing, Kind } from '../work/kind'
import type { Items } from '../work/model'
import type { Project } from '../studio/model'
import { Issue, storedFile, transaction } from './store'
import { itemsOf, keepPicture, kindOf } from './work'
import { lineRuler } from './render'
import { split } from '../kinds/doc/data'
import { Layout } from '../kinds/doc/layout'
import { prepareEquations } from '../kinds/doc/equations'

// A layout caches word widths per tools object. Give each pass fresh tools
// so that the first, unmeasured pass cannot determine the final page breaks.
export async function documentLayout(items: Items) {
  await prepareEquations(items.values())
  const book = split(items), ruler = lineRuler()
  const measure = () => new Layout(book, { measure: ruler.measure, font: ruler.family, picture: () => undefined })
  let layout = measure()
  for (let i = 0; i < 6 && (await ruler.learn()); i++) layout = measure()
  return layout
}

// Pictures as they are inside a drawing.
export const picturesOf = (owner: string, file: string) => (id: string) => {
  const bytes = storedFile(owner, id, file)
  return bytes && 'data:' + (bytes[0] === 60 ? 'image/svg+xml' : 'image/png') + ';base64,' + Buffer.from(bytes).toString('base64')
}
// Copies them to another file, for a logo that moves along with a format.
export const movePictures = (owner: string, from: string, to: string) => (id: string) => {
  const bytes = storedFile(owner, id, from)
  return bytes ? transaction(() => keepPicture(owner, to, bytes)) : id
}
// Draws with the right letters and gives the drawing back before it is painted, for
// those who want to put something around it.
export async function drawing(kind: Kind, items: Items, part: string | undefined, pictures: (id: string) => string | undefined, on?: string[]) {
  if (!kind.draw) throw new Issue('There is no picture of this kind of file.')
  await kind.prepareDrawing?.(items)
  const ruler = lineRuler()
  const make = () => kind.draw!(items, part, { measure: ruler.measure, font: ruler.family, picture: pictures, on })
  let drawing = make()
  // Better widths can break a line at another word, which asks for a few more.
  for (let i = 0; i < 6 && (await ruler.learn()); i++) drawing = make()
  return {
    drawing,
    paint(d: Drawing, width: number, format: 'png' | 'webp' = 'png') {
      // The size it is needed in, so no pixel is made in vain.
      const scale = Math.min(width / d.w, 8000 / d.h)
      return ruler.paint(d.svg.replace(/^<svg /, `<svg width="${Math.round(d.w * scale)}" height="${Math.round(d.h * scale)}" `), format)
    },
  }
}
export async function picture(
  kind: Kind,
  items: Items,
  part: string | undefined,
  pictures: (id: string) => string | undefined,
  width: number,
  format: 'png' | 'webp' = 'png',
) {
  const made = await drawing(kind, items, part, pictures)
  return made.paint(made.drawing, width, format)
}
// What the card of the file shows, in the shape every card has.
export async function workCover(owner: string, p: Project, shape: { w: number; h: number }) {
  const kind = kindOf(p)
  if (!kind.draw) return
  const bytes = await picture(kind, itemsOf(p), undefined, picturesOf(owner, p.id), shape.w)
  // Pages and tables go on below. A slide, a scene or a diagram is only itself as a whole, on more of its own background.
  const whole = p.kind === 'slides' || p.kind === 'motion' || p.kind === 'diagram' || p.kind === 'circuit'
  const flat = await sharp(bytes).flatten({ background: '#ffffff' }).toBuffer()
  const [r, g, b] = whole ? await sharp(flat).extract({ left: 2, top: 2, width: 1, height: 1 }).removeAlpha().raw().toBuffer() : [255, 255, 255]
  const card = await sharp(flat).resize(shape.w, shape.h, { fit: whole ? 'contain' : 'cover', position: whole ? 'centre' : 'left top', background: { r, g, b } }).toBuffer()
  // An empty first page says nothing. No bytes, and the card shows the sign of the kind.
  const { channels } = await sharp(card).stats()
  if (channels.every((c) => c.stdev < 0.5)) return Buffer.alloc(0)
  return sharp(card).webp({ quality: 84 }).toBuffer()
}
