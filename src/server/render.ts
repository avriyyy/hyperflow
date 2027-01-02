import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import font from './fonts/inter-latin.ttf?inline'
import type { Asset, Graphic, Placement } from '../studio/model'
import { related } from '../studio/gestures'
import { picturePDF } from '../studio/pdf'
import { measureLines } from '../studio/layout'
import type { Look } from '../studio/rich-text'
import { escapeXML, layersToSVG, rotatedBounds, type Media } from '../studio/svg'
import { textLayout, type Type } from '../studio/text-layout'
import { faceOf, facesOf, familyOf } from '../studio/fonts'
import { fontFile, type FontFile } from './fonts'
import { paint } from './painter'
import { Issue, root, storedFile } from './store'
import { nestVector } from './vector'

// The browser loads this exact Inter file. It has its own family name here, so
// another version of Inter on this computer cannot change the line breaks.
const inter = 'Uniflow Inter'
const interFile = join(root, 'inter-latin.ttf')
// Fonts this process can draw with, by the name texts are measured with.
const files = new Map<string, FontFile>()
const missing = new Map<string, string>()
const face = (font: string) =>
  font === 'Inter'
    ? inter
    : (files.get(font)?.family ?? missing.get(font) ?? font)
const drawn = (g: Look | Graphic) => {
  const file = faceOf(g)
  const own = files.get(file?.name ?? '')
  // Without letters drawn for italics the upright ones lean over.
  const slant = !!g.italic && !(own && file!.italic)
  return own
    ? { family: own.family, weight: 400, slant }
    : { family: "'" + face(familyOf(g)).replace(/'/g, '') + "'", weight: g.weight, slant }
}
// Fetches the fonts of these layers. One that cannot be fetched is replaced by
// a font of this computer, so a design can always be drawn.
async function gather(items: Placement[]) {
  await Promise.all(
    facesOf(items).map(async (f) => {
      const file = await fontFile(f)
      if (files.has(f.name)) return
      if (!file) return void missing.set(f.name, face(f.family))
      await register(file.family, file.file)
      files.set(f.name, file)
    }),
  )
}
const register = (family: string, file: string) =>
  sharp({ text: { text: 'a', font: family, fontfile: file } }).metadata()
const em = 400
let loaded: Promise<unknown> | undefined
const markup = (text: string, family: string, weight: number) =>
  '<span font_family="' +
  escapeXML(face(family)) +
  ', sans-serif" weight="' +
  (Math.round(weight) || 400) +
  '" size="' +
  em * 1024 +
  '">' +
  escapeXML(text) +
  '</span>'
const size = async (text: string, family: string, weight: number) =>
  (
    await sharp({
      text: { text: markup(text, family, weight), dpi: 72 },
    }).metadata()
  ).width
function ready() {
  loaded ??= (async () => {
    // The font has to stay on disk while pictures are drawn.
    writeFileSync(
      interFile,
      Buffer.from(font.slice(font.indexOf(',') + 1), 'base64'),
    )
    // Registers the font for every later measurement of this process.
    await register(inter, interFile)
  })()
  return loaded
}
const widths = new Map<string, number>()
const keyOf = (text: string, family: string, weight: number) =>
  family + '\n' + weight + '\n' + text
// Ascent and descent of the fonts the inspector offers, in em.
const ascents: Record<string, [number, number]> = {
  Inter: [0.96875, 0.2412],
  Arial: [0.905, 0.212],
  Georgia: [0.917, 0.219],
  Verdana: [1.005, 0.21],
  monospace: [0.928, 0.236],
}
async function learn(wanted: Map<string, [string, string, number]>) {
  // Bars on both sides keep spaces and side bearings in the measurement.
  const bars = new Map<string, Promise<number>>()
  const list = [...wanted]
  for (let k = 0; k < list.length; k += 32)
    await Promise.all(
      list.slice(k, k + 32).map(async ([key, [text, family, weight]]) => {
        if (!text) return void widths.set(key, 0)
        const bar = keyOf('', family, weight)
        if (!bars.has(bar)) bars.set(bar, size('||', family, weight))
        // At 400 px/em, a long URL or a row of leaders can exceed Cairo's
        // surface limit. Measure bounded spans, keeping both side bearings.
        let advance = 0
        for (const [part] of text.matchAll(/[\s\S]{1,48}/gu)) {
          const [full, empty] = await Promise.all([size('|' + part + '|', family, weight), bars.get(bar)!])
          advance += Math.max(0, full - empty)
        }
        widths.set(key, advance / em)
      }),
    )
}
async function typeFor(items: Placement[]): Promise<Type> {
  await ready()
  await gather(items)
  if (widths.size > 20000) widths.clear()
  const texts = items.filter((i) => i.graphic?.type === 'Text' && !i.hidden)
  const ascent: Type['ascent'] = (family) => {
    const own = files.get(family)
    if (own) return own
    const [up, down] = ascents[family] ?? [0.93, 0.24]
    return { up, down }
  }
  // Laying out a text asks for the widths it needs. Known widths can break a
  // line at another word, which may ask for a few more.
  for (let round = 0; round < 6; round++) {
    const wanted = new Map<string, [string, string, number]>()
    const asking: Type = {
      width: (text, family, own) => {
        const weight = files.has(family) ? 400 : own
        const key = keyOf(text, family, weight)
        const width = widths.get(key)
        if (width === undefined) wanted.set(key, [text, family, weight])
        return width ?? 0
      },
      ascent,
    }
    for (const i of texts) textLayout(i, asking)
    if (!wanted.size) break
    await learn(wanted)
  }
  return {
    width: (text, family, weight) =>
      widths.get(keyOf(text, family, files.has(family) ? 400 : weight)) ?? 0,
    ascent,
  }
}
// Measures text for the layout, which cannot wait for a font. Texts it has never
// seen are collected, and learn() makes them known for another try.
export function textRuler() {
  const unknown = new Set<Placement>()
  let complete = true
  const type: Type = {
    width: (text, family, weight) => {
      const width = widths.get(
        keyOf(text, family, files.has(family) ? 400 : weight),
      )
      if (width === undefined) complete = false
      return width ?? 0
    },
    ascent: (family) => {
      const own = files.get(family)
      const [up, down] = ascents[family] ?? [0.93, 0.24]
      return own ?? { up, down }
    },
  }
  return {
    unknown,
    learn: async () => {
      await typeFor([...unknown])
      unknown.clear()
    },
    measure: (i: Placement) => {
      complete = true
      const size = measureLines(i, type)
      if (complete) return size
      unknown.add({ ...i, hidden: false })
    },
  }
}
// Widths for drawings that are not made of layers. Like textRuler() it collects
// what it does not know, and after learn() the drawing is made once more.
export type Face = { family: string; weight: number; size: number; italic?: boolean }
export function lineRuler() {
  const unknown = new Map<string, [string, string, number]>()
  const fonts = new Map<string, Face>()
  const nameOf = (f: Face) => faceOf(f)?.name ?? familyOf(f)
  return {
    measure(text: string, f: Face & { tracking?: number }) {
      const name = nameOf(f),
        weight = files.has(name) ? 400 : f.weight
      const width = widths.get(keyOf(text, name, weight))
      if (width === undefined) {
        unknown.set(keyOf(text, name, weight), [text, name, weight])
        fonts.set(name, f)
      }
      return (width ?? 0) * f.size + (f.tracking ?? 0) * text.length
    },
    // Whether something was new, so that the drawing has to be made again.
    async learn() {
      if (!unknown.size) return false
      await ready()
      await fetchFaces([...fonts.values()])
      const wanted = new Map<string, [string, string, number]>()
      for (const [text, name, own] of unknown.values()) {
        const weight = files.has(name) ? 400 : own
        wanted.set(keyOf(text, name, weight), [text, name, weight])
      }
      if (widths.size > 20000) widths.clear()
      await learn(wanted)
      unknown.clear()
      return true
    },
    // The family a drawing has to name so that the picture uses these letters.
    family: (f: Face) => {
      const own = files.get(nameOf(f))
      return own ? { family: own.family, weight: 400 } : { family: face(familyOf(f)), weight: f.weight }
    },
    // Puts the letters on the picture.
    paint: async (svg: string, format: 'png' | 'jpeg' | 'webp') => {
      await ready()
      return paint(svg, format, [{ family: inter, file: interFile }, ...files.values()])
    },
  }
}
async function fetchFaces(list: Face[]) {
  await Promise.all(
    list.map(async (look) => {
      const f = faceOf(look)
      if (!f || files.has(f.name)) return
      const file = await fontFile(f)
      if (!file) return void missing.set(f.name, face(f.family))
      await register(file.family, file.file)
      files.set(f.name, file)
    }),
  )
}
export type Access = {
  owner: string
  project: string
  assets: Asset[]
  // Whether the reader may see the file behind a layer.
  sees: (asset: Asset, revision: string) => boolean
}
function mediaFor(items: Placement[], access: Access) {
  const media = new Map<string, Media>()
  let hidden = 0
  items.forEach((i, k) => {
    if (i.graphic || i.hidden) return
    const asset = access.assets.find((a) => a.id === i.asset && !a.deleted)
    if (!asset) return
    const revision =
      asset.versions.find((v) => v.id === i.pin) ?? asset.versions.at(-1)!
    const bytes =
      revision.file && access.sees(asset, revision.id)
        ? storedFile(access.owner, revision.file, access.project)
        : undefined
    if (!bytes) {
      hidden++
      return void media.set(i.id, { hidden: true })
    }
    media.set(
      i.id,
      bytes[0] === 60
        ? {
            svg: nestVector(
              Buffer.from(bytes).toString(),
              i.presentation,
              'i' + k + '-',
            ),
          }
        : {
            href:
              'data:image/png;base64,' + Buffer.from(bytes).toString('base64'),
          },
    )
  })
  return { media, hidden }
}
export const formats = ['png', 'jpeg', 'webp', 'pdf', 'svg'] as const
export type Format = (typeof formats)[number]
export const mimes: Record<Format, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
  svg: 'image/svg+xml',
}
export async function render(
  page: Placement[],
  root: Placement | undefined,
  access: Access,
  options: {
    format: Format
    scale?: number
    width?: number
    // Longest side of a preview. Never enlarges the design.
    fit?: number
    background?: string
    // Extra room on every side, for shadows.
    margin?: number
  },
) {
  const items = root ? related(page, [root.id]) : page
  const shown = items.filter((i) => !i.hidden)
  if (!shown.length) throw new Issue('Nothing visible to draw here.')
  const tight = rotatedBounds(root ? [root] : shown),
    m = options.margin ?? 0
  const area = m
    ? { ...tight, x: tight.x - m, y: tight.y - m, w: tight.w + 2 * m, h: tight.h + 2 * m }
    : tight
  const { format, background } = options
  const type = await typeFor(items)
  const { media, hidden } = mediaFor(items, access)
  if (format === 'svg')
    return {
      bytes: Buffer.from(layersToSVG(items, area, type, media, { background })),
      width: Math.round(area.w),
      height: Math.round(area.h),
      hidden,
    }
  const scale = options.width
    ? options.width / area.w
    : options.fit
      ? Math.min(1, options.fit / Math.max(area.w, area.h))
      : (options.scale ?? (format === 'pdf' ? 2 : 1))
  const wide = Math.max(1, Math.round(area.w * scale)),
    high = Math.max(1, Math.round(area.h * scale))
  if (wide > 16384 || high > 16384 || wide * high > 80e6)
    throw new Issue(
      'This picture would be ' +
        wide +
        ' × ' +
        high +
        ' pixels. Use a smaller scale, at most 80 megapixels.',
    )
  const flat = format === 'jpeg' || format === 'pdf'
  const svg = layersToSVG(items, area, type, media, {
    scale,
    background: background ?? (flat ? '#ffffff' : undefined),
    font: drawn,
    rounds: true,
  })
  const bytes = await paint(svg, format === 'pdf' ? 'jpeg' : format, [
    { family: inter, file: interFile },
    ...files.values(),
  ])
  return {
    bytes:
      format === 'pdf'
        ? Buffer.from(picturePDF(bytes, area.w, area.h, wide, high))
        : bytes,
    width: wide,
    height: high,
    hidden,
  }
}
