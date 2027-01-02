import PDFDocument from 'pdfkit'
import paint from 'svg-to-pdfkit'
import inter from '../server/fonts/inter-latin.ttf?url'
import { faceOf, faceURL, shapeFace, type Face } from '../studio/fonts'
import { fontsHere, tools } from './draw'
import type { WorkFile } from './file'
import type { Drawing, DrawTools } from './kind'
import { download } from './parts'

async function picture(url: string) {
  const response = await fetch(url)
  if (response.status === 404) return ''
  if (!response.ok) throw Error('Could not load a picture.')
  const blob = await response.blob()
  if (blob.type.startsWith('image/svg')) {
    // A PDF takes no SVG inside it, so this one becomes pixels.
    const image = new Image()
    image.src = URL.createObjectURL(blob)
    try {
      await image.decode()
      const canvas = document.createElement('canvas')
      const scale = Math.min(4, 4096 / Math.max(image.width, image.height))
      canvas.width = Math.max(1, image.width * scale)
      canvas.height = Math.max(1, image.height * scale)
      canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL()
    } finally {
      URL.revokeObjectURL(image.src)
    }
  }
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

// Where letters come from that the font of a text does not have.
const japanese: [RegExp, string] = [/[\p{sc=Hira}\p{sc=Kana}\p{sc=Han}\u3000-\u303f\uff00-\uffef]/u, 'Noto Sans JP']
const chinese: [RegExp, string] = [/[\p{sc=Han}\u3000-\u303f\uff00-\uffef]/u, 'Noto Sans SC']
const others: [RegExp, string][] = [
  [/\p{sc=Hang}/u, 'Noto Sans KR'],
  [/\p{sc=Arab}/u, 'Noto Sans Arabic'],
  [/\p{sc=Hebr}/u, 'Noto Sans Hebrew'],
  [/\p{sc=Thai}/u, 'Noto Sans Thai'],
  [/\p{sc=Deva}/u, 'Noto Sans Devanagari'],
  [/\p{sc=Beng}/u, 'Noto Sans Bengali'],
  [/\p{sc=Taml}/u, 'Noto Sans Tamil'],
  [/./u, 'Noto Sans'],
  [/./u, 'Noto Sans Symbols 2'],
]
const emoji = /\p{Emoji_Presentation}|\ufe0f/u
const letters = (text: string) => Array.from(new Intl.Segmenter().segment(text), (s) => s.segment)
const plain = (text: string) => /^[ -~]*$/.test(text)
// A look can stand on the group around the text.
const look = (el: Element, name: string) => el.closest('[' + name + ']')?.getAttribute(name) ?? ''

// One page per drawing. `draw` runs twice, because the first time asks for the fonts.
export async function savePDF(file: WorkFile, draw: (tools: DrawTools) => Drawing[]) {
  const doc = new PDFDocument({ autoFirstPage: false, font: null, displayTitle: true, info: { Title: file.about.name } })
  const chunks: BlobPart[] = []
  const done = new Promise<void>((resolve, reject) => {
    doc.on('data', (data) => chunks.push(data as BlobPart))
    doc.on('end', () => resolve())
    doc.on('error', reject)
  })
  const images = new Map<string, string>()
  const faces = new Map<string, { face: Face; family: string; weight: number }>()
  const brush = tools((id) => {
    images.set(id, '')
    return id
  })
  draw(brush)
  await fontsHere()
  const pages = draw({
    ...brush,
    links: true,
    font(look) {
      const face = shapeFace(look)
      faces.set(face.name, { face, ...brush.font(look) })
      return { family: face.name, weight: look.weight }
    },
  }).map(({ w, h, svg, navigation }) => ({ w, h, navigation, svg: new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement }))

  const ready = new Set<string>()
  async function add(face: Face) {
    const res = await fetch(faceURL(face)).catch(() => undefined)
    if (!res?.ok) return
    doc.registerFont(face.name, await res.arrayBuffer())
    ready.add(face.name)
    // A list of features, even an empty one, lays out the whole line at once. Else Arabic words
    // stand in the wrong order. Many scripts have dots and accents as glyphs of their own: the
    // painter leaves out those without a width, and moves them down where the font says up.
    const { _font: font } = doc.font(face.name)
    // The file has a name of ours. In the PDF it says which font this is, and how bold.
    const bold = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: '', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' }[face.weight] ?? ''
    Object.defineProperty(font.font, 'postscriptName', { value: face.family.replace(/ /g, '') + '-' + (bold + (face.italic ? 'Italic' : '') || 'Regular') })
    const encode = font.encode.bind(font)
    font.encode = (text) => {
      if (plain(text)) return encode(text)
      const [glyphs, places] = encode(text, [])
      return [glyphs, places.map((p) => ({ ...p, advanceWidth: p.advanceWidth || 0.001, yOffset: -p.yOffset }))]
    }
  }
  await Promise.all([
    fetch(inter).then(async (res) => doc.registerFont('fallback', await res.arrayBuffer())),
    ...Array.from(images.keys(), async (id) => images.set(id, await picture(file.picture(id)))),
    ...Array.from(faces.values(), ({ face }) => add(face)),
  ])

  const has = (font: string, text: string) => {
    const { font: shapes } = doc.font(font)._font
    return [...text].every((c) => shapes.hasGlyphForCodePoint(c.codePointAt(0)!))
  }
  const own = (el: Element) => (ready.has(look(el, 'font-family')) ? look(el, 'font-family') : 'fallback')
  const texts = pages.flatMap((p) => [...p.svg.querySelectorAll('text')])
  const missing = new Set<string>()
  for (const el of texts)
    if (!plain(el.textContent)) for (const c of letters(el.textContent)) if (c.trim() && !emoji.test(c) && !has(own(el), c)) missing.add(c)
  const spare = new Map<string, string>()
  const kana = /[\p{sc=Hira}\p{sc=Kana}]/u.test([...missing].join(''))
  for (const [script, family] of [...(kana ? [japanese, chinese] : [chinese, japanese]), ...others]) {
    const left = [...missing].filter((c) => !spare.has(c) && script.test(c))
    if (!left.length) continue
    const face = faceOf({ family, weight: 400, size: 16 })!
    if (!ready.has(face.name)) await add(face)
    if (ready.has(face.name)) for (const c of left) if (has(face.name, c)) spare.set(c, face.name)
  }

  const canvas = document.createElement('canvas'),
    pen = canvas.getContext('2d')!
  for (const el of texts) {
    // The painter knows one line per element.
    if (el.getAttribute('text-decoration') === 'underline line-through') {
      const inner = document.createElementNS(el.namespaceURI, 'tspan')
      inner.setAttribute('text-decoration', 'line-through')
      inner.append(...el.childNodes)
      el.append(inner)
      el.setAttribute('text-decoration', 'underline')
    }
    if (plain(el.textContent)) continue
    // Pieces of one font each. A piece without a font, such as an emoji, becomes a picture.
    const parts: { font: string; text: string }[] = []
    const list = letters(el.textContent)
    const fonts = list.map((c) => (!c.trim() ? undefined : emoji.test(c) ? '' : has(own(el), c) ? own(el) : (spare.get(c) ?? '')))
    list.forEach((c, i) => {
      const last = parts.at(-1)
      // A space joins two words of one font, so that Arabic words keep their order.
      const font = fonts[i] ?? (last?.font && last.font === fonts.find((f, j) => j > i && f !== undefined) ? last.font : own(el))
      if (font && last?.font === font) last.text += c
      else parts.push({ font, text: c })
    })
    if (parts.every((p) => p.font === own(el))) continue
    const size = +look(el, 'font-size'),
      gap = +look(el, 'word-spacing'),
      anchor = look(el, 'text-anchor'),
      css = faces.get(look(el, 'font-family')) ?? { family: look(el, 'font-family'), weight: look(el, 'font-weight') || 400 },
      font = `${look(el, 'font-style')} ${css.weight} ${size}px ${css.family}`
    const width = (text: string) => {
      pen.font = font
      return pen.measureText(text).width + gap * (text.split(' ').length - 1)
    }
    const all = width(el.textContent)
    let x = +el.getAttribute('x')! - (anchor === 'middle' ? all / 2 : anchor === 'end' ? all : 0)
    for (const part of parts) {
      const w = width(part.text)
      const piece = part.font ? (el.cloneNode() as Element) : document.createElementNS(el.namespaceURI, 'image')
      piece.setAttribute('x', String(x))
      if (part.font) {
        piece.setAttribute('font-family', part.font)
        piece.setAttribute('text-anchor', 'start')
        piece.textContent = part.text
      } else {
        canvas.width = Math.max(1, Math.ceil(w * 4))
        canvas.height = Math.ceil(size * 6)
        pen.scale(4, 4)
        pen.font = font
        pen.fillStyle = look(el, 'fill')
        pen.fillText(part.text, 0, size * 1.1)
        piece.setAttribute('y', String(+el.getAttribute('y')! - size * 1.1))
        piece.setAttribute('width', String(canvas.width / 4))
        piece.setAttribute('height', String(canvas.height / 4))
        piece.setAttribute('href', canvas.toDataURL())
      }
      el.before(piece)
      x += w
    }
    el.remove()
  }

  const destinations = new Set(pages.flatMap((p) => p.navigation?.anchors.map((a) => a.id) ?? []))
  const outlines = [{ depth: 0, item: doc.outline }]
  const written = new Set<string>()
  for (const { w, h, svg, navigation } of pages) {
    doc.addPage({ size: [w * 0.75, h * 0.75], margin: 0 })
    paint(doc, svg, 0, 0, {
      imageCallback: (id) => images.get(id) ?? id,
      colorCallback(color, raw = '') {
        const alpha = !color && raw.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)
        if (!alpha) return color
        const [r, g, b, a] = alpha.slice(1).map((v) => parseInt(v, 16))
        return [[r, g, b], a / 255]
      },
      fontCallback(name, bold, italic, style) {
        const loaded = ready.has(name)
        style.fauxBold = bold && !(loaded && faces.has(name))
        style.fauxItalic = italic && !(loaded && faces.get(name)?.face.italic)
        return loaded ? name : 'fallback'
      },
    })
    for (const a of navigation?.anchors ?? []) {
      if (written.has(a.id)) continue
      written.add(a.id)
      doc.addNamedDestination(a.id, 'XYZ', null, Math.max(0, a.y * 0.75 - 16), null)
      if (a.title && a.depth) {
        while (outlines.at(-1)!.depth >= a.depth) outlines.pop()
        const item = outlines.at(-1)!.item.addItem(a.title, { expanded: true })
        outlines.push({ depth: a.depth, item })
      }
    }
    for (const l of navigation?.links ?? []) {
      if (!(l.w > 0 && l.h > 0)) continue
      if (l.url && /^https?:\/\//i.test(l.url)) doc.link(l.x * 0.75, l.y * 0.75, l.w * 0.75, l.h * 0.75, l.url)
      else if (destinations.has(l.id)) doc.goTo(l.x * 0.75, l.y * 0.75, l.w * 0.75, l.h * 0.75, l.id)
    }
    // Long documents take a while. The page stays alive meanwhile.
    await new Promise((next) => setTimeout(next))
  }
  doc.end()
  await done
  download(new Blob(chunks, { type: 'application/pdf' }), file.about.name + '.pdf')
}
