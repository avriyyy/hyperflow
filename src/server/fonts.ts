import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type { Face } from '../studio/fonts'
import { root, storedFont } from './store'

// Google Fonts files, fetched once and kept next to the data. Google only ever
// learns which font this server uses, never who opens a design.
const folder = join(root, 'fonts')
const limit = 400e6
export type FontFile = {
  bytes: Buffer
  // A copy with a name of its own, so a font installed on this computer under
  // the same name can never take its place.
  file: string
  family: string
  up: number
  down: number
}
const slug = (f: Face) =>
  f.file ? 'uf-own-' + f.file : [
    'uf',
    f.family.toLowerCase().replace(/[^a-z\d]+/g, ''),
    f.weight,
    ...(f.optical ? [String(f.optical).replace('.', 'p')] : []),
    ...(f.italic ? ['italic'] : []),
  ].join('-')

type Table = { at: number; start: number; size: number }
function tables(font: Buffer) {
  const found = new Map<string, Table>()
  const count = font.readUInt16BE(4)
  for (let k = 0; k < count; k++) {
    const at = 12 + 16 * k
    found.set(font.toString('latin1', at, at + 4), {
      at,
      start: font.readUInt32BE(at + 8),
      size: font.readUInt32BE(at + 12),
    })
  }
  return found
}
// Ascent and descent in em, chosen the way browsers do.
function metrics(font: Buffer) {
  const t = tables(font)
  const hhea = t.get('hhea')!.start,
    os2 = t.get('OS/2')?.start
  const em = font.readUInt16BE(t.get('head')!.start + 18)
  const typo = os2 !== undefined && font.readUInt16BE(os2 + 62) & 128
  const up = typo ? font.readInt16BE(os2 + 68) : font.readInt16BE(hhea + 4)
  const down = typo ? font.readInt16BE(os2 + 70) : font.readInt16BE(hhea + 6)
  return { up: up / em, down: -down / em }
}
function rename(source: Buffer, family: string) {
  const values: [number, string][] = [
    [1, family],
    [2, 'Regular'],
    [4, family],
    [6, family],
  ]
  const text = values.map(([, v]) => Buffer.from(v, 'utf16le').swap16())
  const head = Buffer.alloc(6 + 12 * values.length)
  head.writeUInt16BE(values.length, 2)
  head.writeUInt16BE(head.length, 4)
  let offset = 0
  values.forEach(([key], k) => {
    const at = 6 + 12 * k
    // Windows, Unicode, US English.
    ;[3, 1, 0x409, key, text[k].length, offset].forEach((v, n) =>
      head.writeUInt16BE(v, at + 2 * n),
    )
    offset += text[k].length
  })
  const name = Buffer.concat([head, ...text])
  const padding = Buffer.alloc((4 - (source.length % 4)) % 4)
  const font = Buffer.concat([source, padding, name])
  const t = tables(font)
  const entry = t.get('name')!
  font.writeUInt32BE(source.length + padding.length, entry.at + 8)
  font.writeUInt32BE(name.length, entry.at + 12)
  // One file is one look, so it answers to the normal weight.
  const os2 = t.get('OS/2')
  if (os2) {
    font.writeUInt16BE(400, os2.start + 4)
    font.writeUInt16BE(
      (font.readUInt16BE(os2.start + 62) & ~0x21) | 0x40,
      os2.start + 62,
    )
  }
  font.writeUInt16BE(0, t.get('head')!.start + 44)
  return font
}
async function download(f: Face) {
  const axes =
    [f.italic && 'ital', f.optical && 'opsz', 'wght'].filter(Boolean).join() +
    '@' +
    [f.italic && 1, f.optical, f.weight].filter(Boolean).join()
  const wait = () => AbortSignal.timeout(12000)
  // Browsers get compressed parts per script. Other clients get one whole file.
  const css = await fetch(
    'https://fonts.googleapis.com/css2?family=' +
      f.family.replace(/ /g, '+') +
      ':' +
      axes,
    { headers: { 'user-agent': 'curl/8' }, signal: wait() },
  )
  const url = (await css.text()).match(
    /https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/,
  )?.[0]
  if (!css.ok || !url) throw Error('Font unavailable.')
  const file = await fetch(url, { signal: wait() })
  if (!file.ok) throw Error('Font unavailable.')
  const bytes = Buffer.from(await file.arrayBuffer())
  if (bytes.length > 20e6 || !tables(bytes).has('hhea'))
    throw Error('Font unavailable.')
  return bytes
}
function store(path: string, bytes: Buffer) {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const part = join(folder, randomUUID() + '.part')
  writeFileSync(part, bytes)
  renameSync(part, path)
}
// The oldest files leave first and come back when a design needs them.
function trim(keep: string) {
  const files = readdirSync(folder)
    .filter((f) => f.endsWith('.ttf') && !f.startsWith(keep))
    .map((name) => ({ name, info: statSync(join(folder, name)) }))
    .sort((a, b) => a.info.mtimeMs - b.info.mtimeMs)
  let total = files.reduce((n, f) => n + f.info.size, 0)
  for (const f of files) {
    if (total < limit) return
    rmSync(join(folder, f.name), { force: true })
    open.delete(f.name.replace(/\.own\.ttf$|\.ttf$/, ''))
    total -= f.info.size
  }
}
// The letters of its own name, for the list of fonts.
const samples = new Map<string, Promise<Buffer | undefined>>()
export function fontSample(name: string) {
  const running = samples.get(name)
  if (running) return running
  const load = (async () => {
    const path = join(folder, 'name-' + name.toLowerCase().replace(/[^a-z\d]+/g, '-') + '.woff2')
    try {
      if (existsSync(path)) return readFileSync(path)
      const css = await fetch('https://fonts.googleapis.com/css2?' + new URLSearchParams({ family: name, text: name }), {
        // A browser of today gets the compressed form.
        headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' },
        signal: AbortSignal.timeout(8000),
      })
      const url = (await css.text()).match(/https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/)?.[0]
      const file = url && (await fetch(url, { signal: AbortSignal.timeout(8000) }))
      const bytes = file && file.ok ? Buffer.from(await file.arrayBuffer()) : undefined
      if (!bytes || bytes.length > 200_000 || bytes.toString('latin1', 0, 4) !== 'wOF2') throw Error('Font unavailable.')
      store(path, bytes)
      return bytes
    } catch {
      setTimeout(() => samples.delete(name), 30000).unref()
      return
    }
  })()
  samples.set(name, load)
  if (samples.size > 400) samples.delete(samples.keys().next().value!)
  return load
}
export const ownFile = (file: string) => storedFont(file)
const open = new Map<string, Promise<FontFile | undefined>>()
// Undefined when Google cannot be reached: the text then uses another font.
export function fontFile(f: Face): Promise<FontFile | undefined> {
  const family = slug(f)
  const running = open.get(family)
  if (running) return running
  const load = (async () => {
    const path = join(folder, family + '.ttf'),
      file = join(folder, family + '.own.ttf')
    try {
      let bytes: Buffer
      if (f.file) {
        const own = storedFont(f.file)
        if (!own) return
        bytes = Buffer.from(own)
        mkdirSync(folder, { recursive: true, mode: 0o700 })
      } else if (existsSync(path)) bytes = readFileSync(path)
      else {
        bytes = await download(f)
        store(path, bytes)
        trim(family)
      }
      if (!existsSync(file)) store(file, rename(bytes, family))
      return { bytes, file, family, ...metrics(bytes) }
    } catch {
      setTimeout(() => open.delete(family), 30000).unref()
      return
    }
  })()
  open.set(family, load)
  return load
}
