import { list } from './google-fonts'
import type { Graphic, Placement } from './model'
import { looksOf } from './rich-text'

// Every family of Google Fonts works by name. One file holds one weight at one
// optical size, and the canvas, the pictures agents see and every export draw
// with that same file, so lines break at the same words everywhere.
export type Family = {
  name: string
  weights: number[]
  // Any weight works, not only the listed ones.
  variable: boolean
  // Range of the optical size axis: finer shapes for larger text.
  optical?: [number, number]
  // Weights with letters drawn for italics. Others are slanted.
  italics?: number[]
  group: 'Sans' | 'Serif' | 'Display' | 'Hand' | 'Mono'
}
// The computer's own fonts. They can look different on another computer.
export const systemFonts = [
  'Arial',
  'Georgia',
  'Verdana',
  'monospace',
  'system-ui',
]
const generic = /^(monospace|serif|sans-serif|cursive|system-ui|ui-[a-z-]+)$/
const groups: Record<string, Family['group']> = { e: 'Serif', d: 'Display', h: 'Hand', m: 'Mono' }
let known: Map<string, Family> | undefined
const all = () =>
  (known ??= new Map(
    list.map((row) => {
      const [name, weights, optical, italics, group] = row.split('|')
      const hundreds = (list: string) =>
        [...list.replace('v', '')].map((n) => Number(n) * 100)
      return [
        name.toLowerCase(),
        {
          name,
          weights: hundreds(weights),
          variable: weights.endsWith('v'),
          optical: optical
            ? (optical.split('-').map(Number) as Family['optical'])
            : undefined,
          italics: italics ? hundreds(italics === '=' ? weights : italics) : undefined,
          group: groups[group] ?? 'Sans',
        } as Family,
      ]
    }),
  ))
// Most used first.
export const families = () => [...all().values()]
export const googleFont = (name: string) => all().get(name.trim().toLowerCase())
// Fonts people add themselves. Each file is one weight and has an address nobody
// can guess, so whoever may open a design sees it in the right letters.
export type OwnFont = { name: string; faces: { id: string; weight: number; italic?: boolean }[] }
// Here they come with the account, and with a file somebody else shares. The server
// answers for whoever a request is about.
const lists = new Map<'account' | 'file', OwnFont[]>()
let owned = (): OwnFont[] => [...(lists.get('file') ?? []), ...(lists.get('account') ?? [])]
export const ownFonts = () => owned()
export const keepFonts = (from: 'account' | 'file', list?: OwnFont[]) => void lists.set(from, list ?? [])
let base = () => (typeof location === 'undefined' ? '' : location.origin)
export function askFonts(fn: typeof owned, home: string) {
  owned = fn
  base = () => home
}
const ownFont = (name: string) => {
  const key = name.trim().toLowerCase()
  return owned().find((f) => f.name.toLowerCase() === key)
}
// Whether a new font can have this name. A name means one thing in every file.
export const takenName = (name: string) => googleFont(name)?.name ?? systemFonts.find((f) => f.toLowerCase() === name.trim().toLowerCase())
export const familyOf = (g: Pick<Graphic, 'family'>) => g.family || 'Inter'
// The exact name of a family people or agents typed, if it exists.
export const knownFamily = (name: string) => {
  const key = name.trim().toLowerCase()
  return (
    googleFont(key)?.name ??
    ownFont(key)?.name ??
    systemFonts.find((f) => f.toLowerCase() === key) ??
    (generic.test(key) ? key : undefined)
  )
}
// Names to suggest when a family does not exist.
export function similarFonts(name: string) {
  const words = name.toLowerCase().split(/[^a-z\d]+/).filter((w) => w.length > 2)
  const scored = [...ownFonts(), ...families()]
    .map((f, k) => {
      const n = f.name.toLowerCase()
      return {
        name: f.name,
        score: words.filter((w) => n.includes(w)).length,
        k,
      }
    })
    .filter((f) => f.score)
    .sort((a, b) => b.score - a.score || a.k - b.k)
  return scored.slice(0, 5).map((f) => f.name)
}

const steps = [
  6, 8, 9, 10, 12, 14, 16, 18, 20, 24, 28, 36, 48, 60, 72, 96, 120, 144,
]
export type Face = {
  family: string
  weight: number
  optical?: number
  italic?: boolean
  // The name this one file has in styles.
  name: string
  // Which file it is, when people added it themselves.
  file?: string
}
type Look = Pick<Graphic, 'family' | 'weight' | 'size' | 'italic'>
// Fonts of Word that are not free have a free one whose letters are exactly as wide. Lines break at the
// same words on every computer, in the pictures for agents and in a PDF.
export const sameWidths: Record<string, string> = {
  'times new roman': 'Tinos', times: 'Tinos', 'liberation serif': 'Tinos',
  'courier new': 'Cousine', courier: 'Cousine', 'liberation mono': 'Cousine',
  calibri: 'Carlito', cambria: 'Caladea', 'liberation sans': 'Arimo',
}
// The file a text needs. Inter ships with the app, apart from its italics, and
// system fonts have none.
export function faceOf(g: Look): Face | undefined {
  const own = familyOf(g)
  if (own === 'Inter' && !g.italic) return
  const f = googleFont(own) ?? (ownFont(own) ? undefined : googleFont(sameWidths[own.toLowerCase()] ?? ''))
  if (!f) {
    const mine = ownFont(own)
    if (!mine) return
    const slanted = mine.faces.filter((v) => v.italic)
    const upright = mine.faces.filter((v) => !v.italic)
    const list = (g.italic && slanted.length) || !upright.length ? slanted : upright
    const best = list.reduce((a, b) => (Math.abs(b.weight - g.weight) < Math.abs(a.weight - g.weight) ? b : a))
    return {
      family: mine.name,
      weight: best.weight,
      ...(best.italic ? { italic: true } : {}),
      // Two people can have different fonts of the same name.
      name: [mine.name, best.weight, best.italic && 'italic', best.id.slice(0, 8)].filter(Boolean).join(' '),
      file: best.id,
    }
  }
  const italic = !!(g.italic && f.italics)
  const weight = (italic ? f.italics! : f.weights).reduce((a, b) =>
    Math.abs(b - g.weight) < Math.abs(a - g.weight) ? b : a,
  )
  let optical: number | undefined
  // The Inter of this app has the shapes for small text at every size.
  if (own === 'Inter') optical = 14
  else if (f.optical) {
    const [low, high] = f.optical
    const want = Math.max(low, Math.min(high, g.size))
    optical = [low, high, ...steps.filter((n) => n > low && n < high)].reduce(
      (a, b) =>
        Math.abs(Math.log(b / want)) < Math.abs(Math.log(a / want)) ? b : a,
    )
  }
  return {
    family: f.name,
    weight,
    optical,
    ...(italic ? { italic } : {}),
    name: [f.name, weight, optical && optical + 'pt', italic && 'italic']
      .filter(Boolean)
      .join(' '),
  }
}
// Inter as one file per weight. Only needed where its letter shapes are read.
export const interFace = (weight: number): Face => ({
  family: 'Inter',
  weight: Math.min(900, Math.max(100, Math.round(weight / 100) * 100)),
  optical: 14,
  name: 'Inter ' + weight,
})
// A free family with the same letters, or nearly, for fonts without a file.
const twins: Record<string, string> = {
  Arial: 'Arimo',
  Georgia: 'Gelasio',
  Verdana: 'Open Sans',
  monospace: 'Roboto Mono',
}
export function shapeFace(g: Look): Face {
  const own = familyOf(g)
  return (
    faceOf({ ...g, family: twins[own] ?? own }) ?? interFace(g.weight)
  )
}
export function facesOf(items: Placement[]) {
  const faces = new Map<string, Face>()
  for (const i of items)
    if (i.graphic?.type === 'Text' && !i.hidden) {
      for (const look of looksOf(i.graphic)) {
        const face = faceOf(look)
        if (face) faces.set(face.name, face)
      }
    }
  return [...faces.values()]
}
export const faceURL = (f: Face) =>
  '/api/font?' +
  new URLSearchParams(f.file ? { file: f.file } : {
    family: f.family,
    weight: String(f.weight),
    ...(f.optical ? { size: String(f.optical) } : {}),
    ...(f.italic ? { italic: '1' } : {}),
  })
// Only the letters of its name, a few KB, to show what a family looks like in a list.
export async function loadSample(family: string) {
  const name = 'Sample ' + family
  if (typeof document === 'undefined' || loads.has(name)) return loads.get(name)
  const face = new FontFace(name, 'url("/api/font?' + new URLSearchParams({ family, sample: '1' }) + '")')
  document.fonts.add(face)
  const load = face.load().then(() => true, () => false)
  loads.set(name, load)
  return load
}
export const quoted = (family: string) =>
  /^[a-z][a-z-]*$/i.test(family)
    ? family
    : '"' + family.replace(/["\\]/g, '') + '"'
// What a style needs. The plain family is the way out when a file is missing.
export function fontCSS(g: Look) {
  const face = faceOf(g)
  const family = familyOf(g)
  return {
    fontFamily:
      (face ? quoted(face.name) + ', ' : '') + quoted(family) + ', sans-serif',
    fontWeight: face ? 400 : g.weight,
    ...(g.italic ? { fontStyle: 'italic' } : {}),
  }
}
// A Google Fonts stylesheet for code that runs somewhere else.
export function fontLink(items: Placement[]) {
  const used = new Map<string, { plain: Set<number>; italic: Set<number> }>()
  for (const i of items)
    if (i.graphic?.type === 'Text' && !i.hidden)
      for (const look of looksOf(i.graphic)) {
        const f = googleFont(familyOf(look))
        if (!f) continue
        const face = faceOf(look)
        if (!used.has(f.name))
          used.set(f.name, { plain: new Set(), italic: new Set() })
        used.get(f.name)![face?.italic ? 'italic' : 'plain'].add(
          face?.weight ?? look.weight,
        )
      }
  if (!used.size) return ''
  return (
    'https://fonts.googleapis.com/css2?' +
    [...used]
      .map(([name, { plain, italic }]) => {
        const f = googleFont(name)!
        const weights = (list: Set<number>, all: number[]) =>
          !list.size
            ? []
            : f.variable && all.length > 1
              ? [all[0] + '..' + all.at(-1)]
              : [...list].sort((a, b) => a - b)
        // Inter is drawn without its optical sizes.
        const size = name === 'Inter' ? undefined : f.optical
        // Google sorts the names of the axes, and the values follow them.
        const axes = [italic.size && 'ital', size && 'opsz', 'wght'].filter(Boolean)
        const row = (w: number | string, slanted: number) =>
          [italic.size && String(slanted), size?.join('..'), w]
            .filter(Boolean)
            .join(',')
        return (
          'family=' +
          name.replace(/ /g, '+') +
          ':' +
          axes.join(',') +
          '@' +
          [
            ...weights(plain, f.weights).map((w) => row(w, 0)),
            ...weights(italic, f.italics || []).map((w) => row(w, 1)),
          ].join(';')
        )
      })
      .join('&') +
    '&display=swap'
  )
}

// Rules for the fonts people added themselves, for the same kind of code.
export const ownFontCSS = (items: Placement[]) =>
  facesOf(items)
    .filter((f) => f.file)
    .map((f) => `@font-face {\n  font-family: ${quoted(f.family)};\n  font-weight: ${f.weight};${f.italic ? '\n  font-style: italic;' : ''}\n  src: url("${base()}${faceURL(f)}") format("truetype");\n}`)

// Font files that go along with exported code: one per family and weight, cut
// for its largest text.
export function fontFiles(items: Placement[]) {
  const best = new Map<string, Face & { file: string }>()
  for (const f of facesOf(items)) {
    const file =
      f.family.toLowerCase().replace(/[^a-z\d]+/g, '-') +
      '-' +
      f.weight +
      (f.italic ? '-italic' : '') +
      '.ttf'
    if ((best.get(file)?.optical ?? -1) < (f.optical ?? 0))
      best.set(file, { ...f, file })
  }
  return [...best.values()]
}

// Files the browser has asked for, by face name.
const loads = new Map<string, Promise<boolean>>()
const ready = new Set<string>()
export const fontsReady = (items: Placement[]) =>
  facesOf(items).every((f) => ready.has(f.name))
// Resolves once every font of these layers can be measured and drawn.
export async function loadFonts(items: Placement[]) {
  if (typeof document === 'undefined') return
  await Promise.all(facesOf(items).map(loadFace))
}
export const faceReady = (f: Face) => ready.has(f.name)
export function loadFace(f: Face): Promise<boolean> {
  const running = loads.get(f.name)
  if (running) return running
  const load = (async () => {
    try {
      const face = new FontFace(f.name, 'url("' + faceURL(f) + '")', {
        weight: '1 1000',
        style: f.italic ? 'italic' : 'normal',
      })
      document.fonts.add(face)
      await face.load()
      return true
    } catch {
      // Try again later, for example after the connection returns.
      setTimeout(() => loads.delete(f.name), 30000)
      return false
    } finally {
      ready.add(f.name)
    }
  })()
  loads.set(f.name, load)
  return load
}
