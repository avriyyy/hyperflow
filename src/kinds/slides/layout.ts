import type { z } from 'zod'
import type { Item } from '../../work/model'
import type { schema, Theme } from './schema'
import type { layouts, roles } from './choices'
export { layouts, shapes, chartTypes, presets, roles } from './choices'
export type { Theme } from './schema'
function palette(
  heading: string,
  body: string,
  background: string,
  surface: string,
  text: string,
  muted: string,
  accent: string,
  accent2: string,
  accent3: string,
): Theme {
  return {
    heading,
    body,
    background,
    surface,
    text,
    muted,
    accent,
    accent2,
    accent3,
    accent4: '#B27D32',
    accent5: '#768FA6',
    accent6: '#B16571',
    accent7: '#508B7C',
  }
}
export const themes: Record<string, Theme> = {
  Studio: palette('Arial', 'Arial', '#FFFFFF', '#F0F2F3', '#141A20', '#515C68', '#004CC1', '#BA462B', '#18745C'),
  Folio: palette('Times New Roman', 'Arial', '#FAF6ED', '#ECE5D6', '#27241D', '#675B49', '#9D3421', '#496550', '#235B86'),
  Canopy: palette('DM Sans', 'DM Sans', '#102B25', '#214339', '#F8F7ED', '#BBCDC3', '#D3EF85', '#F2AB7C', '#91CCDA'),
  Signal: palette('Space Grotesk', 'Inter', '#171719', '#292A2C', '#FAF9F6', '#BCBDC4', '#FF875D', '#86C5EF', '#DECE6B'),
  Press: palette('Georgia', 'Verdana', '#F9F1F3', '#EFDFE3', '#341927', '#745161', '#9D1650', '#355D63', '#5B4DA0'),
  Tide: palette('Manrope', 'Arial', '#EFF6F7', '#DCEBEE', '#0A3040', '#43606A', '#006F67', '#984F27', '#5245A3'),
}
type Fields<K extends keyof typeof schema> = z.infer<(typeof schema)[K]>
export type Page = Item & Fields<'slide'>
export type Settings = Item & Fields<'deck'>
export type Deck = Settings & { w: number; h: number; theme: Theme; margin: number }
export type Rect = { x: number; y: number; w: number; h: number }
type FieldsAll = Fields<'shape'> & Fields<'image'> & Fields<'chart'> & Fields<'table'> & Fields<'group'> & Omit<Fields<'icon'>, 'path'>
export type Layer = Item & Partial<FieldsAll>
export type Box = Layer & Rect & { size: number; font: string; color: string; children: Box[] }
export const config = (s?: Item): Deck => {
  const d = s as Settings | undefined
  return {
    ...d,
    id: d?.id ?? 'deck',
    type: 'deck',
    at: d?.at ?? 'Zz',
    w: d?.w ?? 1920,
    h: d?.h ?? 1080,
    margin: d?.margin ?? 0.067,
    theme: { ...themes.Studio, ...d?.theme } as Theme,
  }
}
export function color(d: Deck, c?: string) {
  if (c?.startsWith('#') && /^#[\da-f]{6}([\da-f]{2})?$/i.test(c)) return c
  return c && Object.hasOwn(d.theme, c) && d.theme[c as keyof Theme].startsWith('#') ? d.theme[c as keyof Theme] : d.theme.text
}
export type Role = (typeof roles)[number]
export type Layout = (typeof layouts)[number]
type Slot = Rect & {
  role: Role
  size: number
  bold?: boolean
  color?: string
  align?: 'center' | 'right'
  italic?: boolean
  vertical?: 'middle' | 'bottom'
}
function cell(role: Role, x: number, y: number, w: number, h: number, size = 38, more: Partial<Slot> = {}): Slot {
  return { role, x, y, w, h, size, ...more }
}
// A twelve-column grid within the margins. Coordinates are thousandths of the live area.
const title = cell('title', 0, 0, 1000, 192, 76)
const caption = cell('caption', 0, 941, 1000, 59, 26, { color: 'muted' })
const columns = (n: number, f: (x: number, w: number) => Slot[]) => Array.from({ length: n }, (_, i) => f((i * 1030) / n, 1030 / n - 30)).flat()
export const grids: Record<Layout, Slot[]> = {
  title: [
    cell('caption', 0, 22, 1000, 65, 30, { color: 'accent', bold: true }),
    cell('title', 0, 209, 994, 466, 124, { vertical: 'bottom' }),
    cell('subtitle', 2, 726, 840, 230, 46, { color: 'muted' }),
  ],
  section: [cell('number', 0, 38, 980, 254, 164, { color: 'accent' }), cell('title', 0, 387, 980, 390, 116), cell('body', 0, 815, 900, 175, 40)],
  statement: [
    cell('title', 35, 100, 930, 670, 102, { align: 'center', vertical: 'middle' }),
    cell('caption', 35, 812, 930, 105, 31, { align: 'center', color: 'muted' }),
  ],
  'two columns': [
    title,
    ...columns(2, (x, w) => [cell('heading', x, 266, w, 143, 50, { color: 'accent' }), cell('body', x, 433, w, 477, 38)]),
    caption,
  ],
  'picture and text': [
    cell('title', 0, 93, 440, 330, 72, { vertical: 'bottom' }),
    cell('body', 0, 485, 440, 432, 36),
    cell('picture', 490, 0, 510, 890),
    cell('caption', 490, 918, 510, 78, 24, { color: 'muted' }),
  ],
  'three points': [
    title,
    ...columns(3, (x, w) => [
      cell('number', x, 266, w, 160, 90, { color: 'accent' }),
      cell('heading', x, 451, w, 145, 44),
      cell('body', x, 619, w, 294, 34),
    ]),
    caption,
  ],
  quote: [
    cell('title', 60, 88, 882, 627, 86, { italic: true, bold: false, vertical: 'middle' }),
    cell('caption', 60, 788, 850, 152, 36, { color: 'accent', bold: true }),
  ],
  'big number': [
    cell('title', 0, 0, 1000, 185, 68),
    cell('number', 0, 196, 1000, 438, 266, { color: 'accent', vertical: 'middle' }),
    cell('body', 0, 689, 878, 190, 43),
    caption,
  ],
  'chart with finding': [title, cell('chart', 0, 241, 661, 631), cell('body', 713, 284, 287, 551, 36), caption],
  table: [title, cell('table', 0, 234, 1000, 641, 32), caption],
  timeline: [
    title,
    ...columns(3, (x, w) => [cell('heading', x, 340, w, 158, 60, { color: 'accent' }), cell('body', x, 526, w, 360, 37)]),
    caption,
  ],
  team: [
    title,
    ...columns(3, (x, w) => [
      cell('picture', x, 220, w, 465),
      cell('heading', x, 722, w, 86, 40),
      cell('body', x, 821, w, 158, 31, { color: 'muted' }),
    ]),
  ],
  closing: [
    cell('title', 0, 0, 975, 535, 118, { vertical: 'bottom' }),
    cell('body', 0, 595, 870, 205, 47),
    cell('caption', 0, 885, 980, 97, 32, { color: 'accent' }),
  ],
  blank: [],
}
export const heading = (role?: string) => role === 'title' || role === 'heading' || role === 'number'
export function place(d: Deck, s: Page, layers: Layer[], inside: (id: string) => Item[] = () => [], depth = 0): Box[] {
  const count = new Map<string, number>(),
    grid = grids[s.layout ?? 'blank']
  return layers.map((layer) => {
    const role =
      layer.role ?? (layer.type === 'image' ? 'picture' : layer.type === 'chart' ? 'chart' : layer.type === 'table' ? 'table' : 'body')
    let n = layer.slot !== undefined ? layer.slot - 1 : (count.get(role) ?? 0)
    if (layer.slot === undefined && (layer.role || layer.x === undefined)) {
      while (layers.some((other) => other.role === role && other.slot === n + 1)) n++
      count.set(role, n + 1)
    }
    const slot = grid.filter((a) => a.role === role)[n] ?? (role === 'body' && s.layout === 'title' ? grid[2] : undefined)
    const fallback =
      role === 'title'
        ? title
        : role === 'caption'
          ? caption
          : role === 'logo'
            ? cell(role, 850, 0, 150, 100)
            : cell(role, 0, 220 + n * 160, layer.type === 'text' ? 980 : 500, layer.type === 'text' ? 150 : 510, role === 'heading' ? 50 : 38)
    const a = slot ?? fallback
    const margin = d.margin,
      dx = d.w * margin,
      dy = d.h * 0.088
    const key = role === 'title' ? 'title' : role === 'caption' ? 'caption' : 'body'
    const size = Math.max(
      1,
      Math.round(
        (a.size * Math.min(d.w / 1920, d.h / 1080) * (d.scale?.[key] ?? (key === 'title' ? 76 : key === 'caption' ? 26 : 38))) /
          (key === 'title' ? 76 : key === 'caption' ? 26 : 38),
      ),
    )
    const { role: _, ...style } = a
    if (!layer.role && layer.x !== undefined) {
      delete style.vertical
      delete style.align
      delete style.italic
      delete style.bold
      delete style.color
    }
    const box: Box = {
      ...style,
      x: dx + (a.x * (d.w - 2 * dx)) / 1000,
      y: dy + (a.y * d.h * 0.808) / 1000,
      w: (a.w * (d.w - 2 * dx)) / 1000,
      h: (a.h * d.h * 0.808) / 1000,
      bold: style.bold ?? heading(role),
      size,
      font: heading(role) ? d.theme.heading : d.theme.body,
      color: style.color ?? 'text',
      ...layer,
      children: [],
    }
    if (layer.type === 'group' && depth < 60) box.children = place(d, { ...s, layout: 'blank' }, inside(layer.id), inside, depth + 1)
    return box
  })
}
export function foot(d: Deck, s: Page, index: number) {
  const size = Math.max(1, Math.round(23 * Math.min(d.w / 1920, d.h / 1080)))
  const y = d.h * (d.footerY ?? 0.938)
  return place(d, s, [
    ...(d.footer
      ? [
          {
            id: 'footer-' + s.id,
            type: 'text',
            at: 'a0',
            x: d.margin * d.w,
            y,
            w: d.w * 0.72,
            h: size * 1.5,
            size,
            color: 'muted',
            runs: [{ text: d.footer }],
          },
        ]
      : []),
    ...(d.numbers
      ? [
          {
            id: 'page-' + s.id,
            type: 'text',
            at: 'a1',
            x: d.w * (0.9 - d.margin),
            y,
            w: d.w * 0.1,
            h: size * 1.5,
            size,
            color: 'muted',
            align: 'right' as const,
            runs: [{ text: String(index + 1) }],
          },
        ]
      : []),
  ])
}
export const rect = ({ x, y, w, h }: Rect) => ({ x, y, w, h })
export function bounds(list: Rect[]): Rect {
  const x = Math.min(...list.map((a) => a.x)),
    y = Math.min(...list.map((a) => a.y))
  return { x, y, w: Math.max(...list.map((a) => a.x + a.w)) - x, h: Math.max(...list.map((a) => a.y + a.h)) - y }
}
