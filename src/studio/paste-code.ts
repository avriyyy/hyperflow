import theme from 'tailwindcss/theme.css?raw'
import { rebuild, sameDrawing, type Rebuilt } from './code-import'
import { loadFonts } from './fonts'
import type { Markup } from './jsx'
import { fileUrl, type Asset, type Token } from './model'

// What reading pasted code needs from the browser: its HTML parser, the files
// of this project and the pictures behind an address.
export type Loaded = { bytes: string; w: number; h: number }

const markupOf = (node: Node): Markup | string | undefined => {
  if (node.nodeType === 3) return node.textContent || ''
  if (!(node instanceof Element)) return
  return {
    tag: node.namespaceURI === 'http://www.w3.org/1999/xhtml' ? node.localName : node.tagName,
    attrs: Object.fromEntries([...node.attributes].map((a) => [a.name, a.value])),
    children: childrenOf(node),
  }
}
const childrenOf = (node: Node) =>
  [...node.childNodes].flatMap((n) => markupOf(n) ?? [])
// Parsing alone runs no scripts and loads nothing.
const readHTML = (html: string) => {
  const page = new DOMParser().parseFromString(html, 'text/html')
  // The parser puts a page around everything, also around a single piece.
  return /<(!doctype|html|body)\b/i.test(html)
    ? childrenOf(page)
    : [...childrenOf(page.head), ...childrenOf(page.body)]
}

async function library(names: string[]) {
  const response = await fetch('/api/icons?names=' + encodeURIComponent(names.slice(0, 200).join(',')))
  return new Map(Object.entries(response.ok ? ((await response.json()) as Record<string, string>) : {}))
}

const largest = 4000000
const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(Error('An image could not be read.'))
    reader.readAsDataURL(blob)
  })
async function load(url: string): Promise<Loaded> {
  const at = new URL(url, location.href)
  const response = await fetch(at, {
    credentials: at.origin === location.origin ? 'same-origin' : 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000),
  })
  const blob = await response.blob()
  if (!response.ok || !blob.type.startsWith('image/') || blob.size > 40000000) throw Error('No picture')
  const local = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = local
    await image.decode()
    const w = image.naturalWidth || 300,
      h = image.naturalHeight || 150
    if (/^image\/(png|jpeg|webp)$/.test(blob.type) && blob.size <= largest && w * h < 16000000)
      return { bytes: await base64(blob), w, h }
    // Other formats and very large files are drawn again.
    const vector = blob.type.includes('svg')
    const k = Math.min(vector ? 2 : 1, 2400 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * k))
    canvas.height = Math.max(1, Math.round(h * k))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    const next = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, vector ? 'image/png' : 'image/webp', 0.9),
    )
    if (!next || next.size > largest * 2) throw Error('Too large')
    return { bytes: await base64(next), w, h }
  } finally {
    URL.revokeObjectURL(local)
  }
}

export { photoShape } from './code-import'
const plainName = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
export async function readCode(
  source: string,
  { tokens, assets, room, busy }: { tokens?: Token[]; assets: Asset[]; room: number; busy: (what: string) => void },
): Promise<Rebuilt & { loaded: Map<string, Loaded> }> {
  const loaded = new Map<string, Loaded>()
  const seen = new Map<string, Promise<string | undefined>>()
  // The drawing of an icon that is already in this file.
  const drawn = (a: Asset) => {
    const file = a.versions.at(-1)?.file
    if (!seen.has(a.id))
      seen.set(
        a.id,
        (async () => {
          const response = file && (await fetch(fileUrl(file)))
          if (!response || !response.ok) return
          const svg = readHTML(await response.text()).find((v) => typeof v !== 'string' && v.tag === 'svg')
          return svg && sameDrawing(svg as Markup)
        })().catch(() => undefined),
      )
    return seen.get(a.id)!
  }
  const found = await rebuild(source, {
    tokens,
    assets,
    room,
    theme,
    readHTML,
    library: (names) => library(names).catch(() => new Map()),
    fonts: loadFonts,
    async icon(title, svg) {
      const name = plainName(title)
      const alike = assets.filter((a) => !a.deleted && a.versions.at(-1)?.vector && plainName(a.title) === name)
      for (const a of alike.slice(0, 5)) if ((await drawn(a)) === svg) return a.id
    },
    async photos(urls) {
      busy('Loading images…')
      const queue = urls.slice(0, 100)
      await Promise.all(
        [0, 1, 2, 3].map(async () => {
          for (let url = queue.shift(); url; url = queue.shift())
            await load(url).then(
              (v) => loaded.set(url!, v),
              () => undefined,
            )
        }),
      )
      return loaded
    },
  })
  return { ...found, loaded }
}
