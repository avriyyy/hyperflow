import { fileName as safeName } from '../work/filename'
import interFont from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { layersToCSS, layersToModule } from './code'
import {
  faceOf,
  facesOf,
  faceURL,
  familyOf,
  fontFiles,
  loadFonts,
  quoted,
  shapeFace,
  type Face,
} from './fonts'
import type { Drawing } from './figma-copy'
import { frameLookup, related } from './gestures'
import type { LetterFont } from './glyphs'
import { fileUrl, type Asset, type Placement, type Token } from './model'
import { nestVector } from './nest'
import { picturePDF } from './pdf'
import { looksOf, segments } from './rich-text'
import { layersToSVG, rotatedBounds, type Media } from './svg'
import { browserType } from './text-layout'

export type Work = {
  // Every layer of the page, and the outermost ones to export.
  items: Placement[]
  roots: Placement[]
  library: Placement[][]
  assets: Asset[]
  tokens: Token[]
  title: string
}
const pixels = { PNG: 'image/png', JPG: 'image/jpeg', WebP: 'image/webp' }
type Pixels = keyof typeof pixels
export const formats = ['PNG', 'JPG', 'WebP', 'PDF', 'SVG', 'Code'] as const
export const languages = ['Tailwind', 'CSS'] as const
// A multiple of the design, a height such as 1080p, or one fixed side.
export const sizes = [
  '0.5x',
  '1x',
  '2x',
  '3x',
  '4x',
  '720p',
  '1080p',
  '1440p',
  '2160p',
  '512w',
  '512h',
] as const
export type Size = (typeof sizes)[number]
export type Language = (typeof languages)[number]
export type Choice = {
  format: (typeof formats)[number]
  size: Size
  language: Language
  fonts: boolean
}
// Layers that are not inside another selected layer.
export function outermost(items: Placement[], picked: Placement[]) {
  const ids = new Set(picked.map((i) => i.id))
  const parent = frameLookup(items)
  return picked.filter((i) => {
    const seen = new Set<string>()
    for (
      let f = parent(i);
      f && !seen.has(f.id);
      f = parent(f)
    ) {
      if (ids.has(f.id)) return false
      seen.add(f.id)
    }
    return true
  })
}
const fileOf = (i: Placement, assets: Asset[]) => {
  const asset = assets.find((a) => a.id === i.asset && !a.deleted)
  return (
    asset &&
    (asset.versions.find((v) => v.id === i.pin) ?? asset.versions.at(-1))
  )
}
const documentCard = (i: Placement, body: string): Placement => ({
  ...i,
  graphic: {
    type: 'Text',
    name: 'Document',
    content: body,
    fill: '#18181c',
    background: '#ffffff',
    size: 16,
    weight: 400,
    leading: 1.12,
    tracking: 0,
    radius: 12,
    opacity: i.presentation?.alpha ?? 1,
    rotation: i.presentation?.angle ?? 0,
  },
  presentation: { ...i.presentation, px: 16, py: 16 },
})
async function fetchFile(file: string) {
  const response = await fetch(fileUrl(file))
  if (!response.ok) throw Error('An image could not be loaded.')
  return response.blob()
}
export const dataURL = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('An image could not be read.'))
    reader.readAsDataURL(blob)
  })
const layersOf = (work: Work, roots = work.roots) =>
  related(
    work.items,
    roots.map((i) => i.id),
  )
// Icons as markup. Components can live on other pages, so those count too.
async function icons(work: Work) {
  const vectors = new Map<string, string>()
  const all = [...layersOf(work), ...work.library.flat()]
  const files = new Set(
    all.flatMap((i) => {
      const v = i.graphic ? undefined : fileOf(i, work.assets)
      return v?.vector && v.file ? [v.file] : []
    }),
  )
  await Promise.all(
    [...files].map(async (file) =>
      vectors.set(file, await (await fetchFile(file)).text()),
    ),
  )
  return (i: Placement) => {
    const v = fileOf(i, work.assets)
    const source = v?.vector && v.file ? vectors.get(v.file) : undefined
    return (
      source && nestVector(source, i.presentation, 'i' + i.id.slice(0, 8) + '-')
    )
  }
}
// What an export covers: the chosen layers, turned ones by their outer edge.
const areaOf = (work: Work) => {
  const shown = work.roots.filter((i) => !i.hidden)
  return shown.length ? rotatedBounds(shown) : undefined
}
export function pictureSize(work: Work, size: Size) {
  const area = areaOf(work)
  if (!area) return
  const amount = parseFloat(size)
  const scale = size.endsWith('x')
    ? amount
    : amount / (size.endsWith('w') ? area.w : area.h)
  // Browsers refuse larger canvases, some of them silently.
  const k = Math.min(
    scale,
    8192 / Math.max(area.w, area.h),
    Math.sqrt(32e6 / (area.w * area.h)),
  )
  return {
    w: Math.max(1, Math.round(area.w * k)),
    h: Math.max(1, Math.round(area.h * k)),
    k,
  }
}
export async function svgCode(work: Work, embedFont: boolean, scale = 1) {
  const area = areaOf(work)
  if (!area) throw Error('Add a visible layer to export.')
  const items = layersOf(work).map((i) => {
    const v = i.graphic ? undefined : fileOf(i, work.assets)
    // Text documents are drawn as a card.
    return v && !v.file && v.body ? documentCard(i, v.body) : i
  })
  const iconOf = await icons({ ...work, library: [] })
  const media = new Map<string, Media>()
  await Promise.all(
    items.map(async (i) => {
      const file = i.graphic ? undefined : fileOf(i, work.assets)?.file
      if (!file) return
      const svg = iconOf(i)
      media.set(
        i.id,
        svg ? { svg } : { href: await dataURL(await fetchFile(file)) },
      )
    }),
  )
  await loadFonts(items)
  const svg = layersToSVG(items, area, browserType(), media, {
    scale,
    font: embedFont
      ? (g) => {
          const face = faceOf(g)
          const family = quoted(familyOf(g))
          return face
            ? { family: quoted(face.name) + ', ' + family, weight: 400 }
            : { family, weight: g.weight }
        }
      : undefined,
  })
  if (!embedFont) return svg
  // A saved file should look the same on a computer without these fonts.
  const rules = await Promise.all([
    ...(items.some(
      (i) =>
        i.graphic?.type === 'Text' &&
        looksOf(i.graphic).some((l) => familyOf(l) === 'Inter' && !faceOf(l)),
    )
      ? [interRule()]
      : []),
    ...facesOf(items).map(faceRule),
  ])
  return rules.some(Boolean)
    ? svg.replace('>', () => '><style>' + rules.join('') + '</style>')
    : svg
}
const rule = async (
  name: string,
  weight: string,
  url: string,
  type: string,
  italic?: boolean,
) =>
  '@font-face{font-family:' +
  quoted(name).replace(/"/g, "'") +
  ';font-weight:' +
  weight +
  (italic ? ';font-style:italic' : '') +
  ';src:url(' +
  (await dataURL(await fetchFont(url))).replace(
    /^data:[^;,]*/,
    'data:font/' + type,
  ) +
  ') format("' +
  (type === 'ttf' ? 'truetype' : type) +
  '")}'
export const interRule = () => rule('Inter', '100 900', interFont, 'woff2')
// Without its file the plain family name still applies.
export const faceRule = (f: Face) =>
  rule(f.name, '1 1000', faceURL(f), 'ttf', f.italic).catch(() => '')
async function fetchFont(url: string) {
  const r = await fetch(url)
  if (!r.ok) throw Error('Font unavailable.')
  return r.blob()
}
async function picture(work: Work, format: Pixels, size: Size) {
  const area = pictureSize(work, size)
  if (!area) throw Error('Add a visible layer to export.')
  const image = new Image()
  image.src = URL.createObjectURL(
    new Blob([await svgCode(work, true, area.k)], { type: 'image/svg+xml' }),
  )
  try {
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = area.w
    canvas.height = area.h
    const ctx = canvas.getContext('2d')!
    if (format === 'JPG') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, area.w, area.h)
    }
    ctx.drawImage(image, 0, 0, area.w, area.h)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, pixels[format], 0.92),
    )
    if (blob?.type !== pixels[format])
      throw Error('This browser cannot make a ' + format + ' of this size.')
    return blob
  } finally {
    URL.revokeObjectURL(image.src)
  }
}
export async function copyPicture(work: Work) {
  await navigator.clipboard.write([
    new ClipboardItem({ 'image/png': await picture(work, 'PNG', '1x') }),
  ])
}
// The largest side Figma keeps for a picture.
const figmaSide = 4096
async function pixelsOf(blob: Blob, w: number, h: number, vector: boolean) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    // Drawings are sharp at three times their size on the page.
    const own = vector
      ? { w: w * 3, h: h * 3 }
      : { w: image.naturalWidth, h: image.naturalHeight }
    const k = Math.min(1, figmaSide / Math.max(own.w, own.h))
    const width = Math.max(1, Math.round(own.w * k)),
      height = Math.max(1, Math.round(own.h * k))
    if (!vector && k === 1 && /^image\/(png|jpeg)$/.test(blob.type))
      return { bytes: await bytesOf(blob), w: width, h: height }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.drawImage(image, 0, 0, width, height)
    const out = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, 'image/png'),
    )
    if (!out) throw Error('An image could not be read.')
    return { bytes: await bytesOf(out), w: width, h: height }
  } finally {
    URL.revokeObjectURL(url)
  }
}
// Puts the layers on the clipboard as Figma layers. Returns what to tell.
export async function copyToFigma(work: Work) {
  const [{ figmaClipboard }, { readShapes }, { readFont }] = await Promise.all([
    import('./figma-copy'),
    import('./svg-shapes'),
    import('./glyphs'),
  ])
  const items = layersOf(work).map((i) => {
    const v = i.graphic ? undefined : fileOf(i, work.assets)
    return v && !v.file && v.body ? documentCard(i, v.body) : i
  })
  if (!items.length) throw Error('Select a layer to copy.')
  const iconOf = await icons({ ...work, library: [] })
  const drawings = new Map<string, Drawing>()
  const letters = new Map<string, LetterFont>()
  const faces = new Map(
    items.flatMap((i) => {
      if (i.graphic?.type !== 'Text') return []
      return segments(i.graphic).map((s) => {
        const face = shapeFace(s.look)
        return [face.name, face] as const
      })
    }),
  )
  await Promise.all([
    loadFonts(items),
    ...items.map(async (i) => {
      const file = i.graphic ? undefined : fileOf(i, work.assets)?.file
      if (!file) return
      const svg = iconOf(i)
      const shapes = svg && readShapes(svg, i.w, i.h)
      if (shapes) return void drawings.set(i.id, { shapes })
      const blob = svg
        ? new Blob(
            [
              svg.replace(
                /<svg\b/,
                '<svg width="' + 3 * i.w + '" height="' + 3 * i.h + '"',
              ),
            ],
            { type: 'image/svg+xml' },
          )
        : await fetchFile(file)
      const picture = await pixelsOf(blob, i.w, i.h, !!svg)
      const hash = new Uint8Array(
        await crypto.subtle.digest('SHA-1', picture.bytes as BufferSource),
      )
      drawings.set(i.id, { ...picture, hash })
    }),
    ...[...faces].map(async ([name, face]) => {
      try {
        const blob = await fetchFont(faceURL(face))
        letters.set(name, readFont(await blob.arrayBuffer()))
      } catch {
        // Figma draws this text as soon as someone edits it.
      }
    }),
  ])
  const names = new Map(work.assets.map((a) => [a.id, a.title]))
  const { html, blank } = figmaClipboard({
    items,
    tokens: work.tokens,
    title: (i) => names.get(i.asset) || 'Image',
    drawing: (i) => drawings.get(i.id),
    type: browserType(),
    letters: (g) => letters.get(shapeFace(g).name),
  })
  await writeHTML(html)
  return blank
    ? 'Copied for Figma. Some text appears after you click it there'
    : 'Copied. Press Ctrl+V in Figma'
}
async function writeHTML(html: string) {
  // This way the markup arrives untouched. It needs a recent click, so after a
  // slow download the clipboard of the browser takes over.
  let done = false
  const put = (e: ClipboardEvent) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    e.clipboardData?.setData('text/html', html)
    done = !!e.clipboardData
  }
  window.addEventListener('copy', put, true)
  try {
    document.execCommand('copy')
  } finally {
    window.removeEventListener('copy', put, true)
  }
  if (!done)
    await navigator.clipboard.write([
      new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }) }),
    ])
}
async function codeParts(
  work: Work,
  language: Language,
  image: (i: Placement, asset: Asset) => string | undefined,
  font?: string,
) {
  const context = {
    items: work.items,
    assets: work.assets,
    tokens: work.tokens,
    library: work.library,
    icon: await icons(work),
    image,
    font,
  }
  if (language === 'Tailwind')
    return { code: layersToModule(work.roots, context, work.title) }
  const { body, css, link } = layersToCSS(work.roots, context, work.title)
  return {
    code:
      (link ? '<link rel="stylesheet" href="' + link + '">\n' : '') +
      '<style>\n' +
      css +
      '\n</style>\n\n' +
      body +
      '\n',
  }
}
export async function codeText(work: Work, language: Language) {
  const { code } = await codeParts(work, language, (i) => {
    const file = fileOf(i, work.assets)?.file
    return file && location.origin + fileUrl(file)
  })
  return code
}
const fileName = (title: string) =>
  title
    .normalize('NFKD')
    .replace(/[^\w .()-]+/g, '-')
    .replace(/^[-. ]+|[-. ]+$/g, '')
    .slice(0, 100) || 'design'
function save(data: BlobPart, type: string, name: string) {
  const link = document.createElement('a')
  link.download = safeName(name)
  link.href = URL.createObjectURL(new Blob([data], { type }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())
// Pictures only open for a signed-in person, so a download brings them along.
async function downloadCode(
  work: Work,
  language: Language,
  name: string,
  fonts: boolean,
) {
  const pictures = new Map<string, string>()
  const react = language === 'Tailwind'
  const { code } = await codeParts(
    work,
    language,
    (i, asset) => {
      const file = fileOf(i, work.assets)?.file
      if (!file) return
      if (!pictures.has(file)) {
        const base = fileName(asset.title).toLowerCase().replace(/ /g, '-')
        const names = new Set(pictures.values())
        let next = base + '.png'
        for (let n = 2; names.has(next); n++) next = base + '-' + n + '.png'
        pictures.set(file, next)
      }
      return (react ? '/images/' : 'images/') + pictures.get(file)
    },
    fonts ? (react ? '/fonts/' : 'fonts/') : undefined,
  )
  const text = react
    ? code
    : '<!doctype html>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n<title>' +
      work.title.replace(/[&<]/g, (c) => (c === '&' ? '&amp;' : '&lt;')) +
      '</title>\n' +
      code.replace('p {\n', 'body {\n  margin: 0;\n}\n\np {\n')
  const main = name + (react ? '.tsx' : '.html')
  const inter = fonts && code.includes('inter.woff2')
  const files = fonts
    ? fontFiles(layersOf(work)).filter((f) => code.includes(f.file))
    : []
  if (!pictures.size && !inter && !files.length) return save(text, 'text/plain', main)
  const entries: Zippable = { [main]: strToU8(text) }
  // React projects serve these from their public folder.
  const folder = react ? 'public/' : ''
  await Promise.all([
    ...[...pictures].map(async ([file, picture]) => {
      entries[folder + 'images/' + picture] = [
        await bytesOf(await fetchFile(file)),
        { level: 0 },
      ]
    }),
    inter &&
      fetch(interFont).then(async (font) => {
        entries[folder + 'fonts/inter.woff2'] = [
          await bytesOf(await font.blob()),
          { level: 0 },
        ]
      }),
    ...files.map(async (f) => {
      entries[folder + 'fonts/' + f.file] = await bytesOf(
        await fetchFont(faceURL(f)),
      )
    }),
  ])
  save(zipSync(entries) as BlobPart, 'application/zip', name + '.zip')
}
export async function download(work: Work, choice: Choice, name: string) {
  const { format, size, language, fonts } = choice
  const stem = safeName(name, 'design')
  if (format === 'Code') return downloadCode(work, language, stem, fonts)
  if (format === 'SVG')
    return save(await svgCode(work, true), 'image/svg+xml', stem + '.svg')
  if (format === 'PDF') {
    const { w, h, k } = pictureSize(work, size)!
    const page = picturePDF(
      await bytesOf(await picture(work, 'JPG', size)),
      w / k,
      h / k,
      w,
      h,
    )
    return save(page, 'application/pdf', stem + '.pdf')
  }
  save(
    await picture(work, format, size),
    pixels[format],
    stem + '.' + format.toLowerCase(),
  )
}
