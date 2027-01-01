import { unzlibSync } from 'fflate'
import { cleanFont, kindOf, readFont, type Axis } from './sfnt'

// Font files from this computer, made ready here: unpacked, and a variable font split
// into its weights. The server only has to check and keep the result.
export type Cut = { family: string; weight: number; italic: boolean; bytes: Uint8Array }

// WOFF is the same font with its tables pressed one by one.
function unpack(b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const count = v.getUint16(12),
    size = v.getUint32(16)
  if (count > 80 || size > 40e6) throw new Error('This font file is damaged.')
  const parts = Array.from({ length: count }, (_, k) => {
    const at = 44 + k * 20,
      from = v.getUint32(at + 4),
      small = v.getUint32(at + 8),
      full = v.getUint32(at + 12),
      raw = b.subarray(from, from + small)
    return { tag: b.subarray(at, at + 4), sum: v.getUint32(at + 16), bytes: small < full ? unzlibSync(raw, { out: new Uint8Array(full) }) : raw }
  })
  const round = (n: number) => (n + 3) & ~3
  const out = new Uint8Array(parts.reduce((n, p) => n + round(p.bytes.length), 12 + count * 16)),
    w = new DataView(out.buffer)
  const top = 2 ** Math.floor(Math.log2(count))
  w.setUint32(0, v.getUint32(4))
  ;[count, top * 16, Math.log2(top), count * 16 - top * 16].forEach((n, k) => w.setUint16(4 + k * 2, n))
  let start = 12 + count * 16
  parts.forEach((p, k) => {
    out.set(p.tag, 12 + k * 16)
    ;[p.sum, start, p.bytes.length].forEach((n, i) => w.setUint32(16 + k * 16 + i * 4, n))
    out.set(p.bytes, start)
    start += round(p.bytes.length)
  })
  return out
}
// The unpacker is a script from before modules, and a bundler breaks it. A worker takes
// it as it is, and ends with its memory when the font is out.
async function unpack2(b: Uint8Array) {
  const { default: url } = await import('wawoff2/build/decompress_binding.js?url')
  const code = `var Module={onRuntimeInitialized(){postMessage(0)}};importScripts(${JSON.stringify(new URL(url, location.href).href)});onmessage=(e)=>{const out=Module.decompress(e.data);postMessage(out?new Uint8Array(out):false)}`
  const home = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })),
    worker = new Worker(home)
  try {
    return await new Promise<Uint8Array<ArrayBuffer>>((done, fail) => {
      const damaged = () => fail(new Error('This font file is damaged.'))
      const late = setTimeout(damaged, 20000)
      worker.onerror = damaged
      worker.onmessage = ({ data }) => {
        if (data === 0) return worker.postMessage(b)
        clearTimeout(late)
        data ? done(data) : damaged()
      }
    })
  } finally {
    worker.terminate()
    URL.revokeObjectURL(home)
  }
}

// The part of HarfBuzz that cuts fonts. Loaded when a variable font comes along.
type Cutter = Record<string, (...n: number[]) => number> & { memory: WebAssembly.Memory }
let cutter: Promise<Cutter> | undefined
const load = () =>
  (cutter ??= (async () => {
    const { default: url } = await import('harfbuzzjs/dist/harfbuzz-subset.wasm?url')
    const { instance } = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer())
    const hb = instance.exports as unknown as Cutter
    hb._initialize()
    return hb
  })().catch((e) => {
    cutter = undefined
    throw e
  }))
const tag = (s: string) => [...s].reduce((n, c) => (n << 8) + c.charCodeAt(0), 0)
async function split(b: Uint8Array, axes: Axis[], at: Record<string, number>) {
  const hb = await load()
  const memory = () => new Uint8Array(hb.memory.buffer)
  const room = hb.malloc(b.length)
  memory().set(b, room)
  const blob = hb.hb_blob_create(room, b.length, 2, 0, 0),
    face = hb.hb_face_create(blob, 0),
    input = hb.hb_subset_input_create_or_fail()
  hb.hb_blob_destroy(blob)
  let made = 0
  try {
    // Every letter, every feature and the names stay. Only the axes go.
    hb.hb_subset_input_keep_everything(input)
    for (const a of axes) if (!hb.hb_subset_input_pin_axis_location(input, face, tag(a.tag), at[a.tag] ?? a.normal)) throw new Error('This variable font cannot be split.')
    made = hb.hb_subset_or_fail(face, input)
    if (!made) throw new Error('This variable font cannot be split.')
    const result = hb.hb_face_reference_blob(made),
      from = hb.hb_blob_get_data(result, 0),
      out = memory().slice(from, from + hb.hb_blob_get_length(result))
    hb.hb_blob_destroy(result)
    return out
  } finally {
    if (made) hb.hb_face_destroy(made)
    if (input) hb.hb_subset_input_destroy(input)
    hb.hb_face_destroy(face)
    hb.free(room)
  }
}

export const accepted = '.ttf,.otf,.woff,.woff2'
export async function cutsOf(file: File): Promise<Cut[]> {
  const fail = (text: string) => new Error(file.name + ': ' + text)
  if (file.size > 20e6) throw fail('this file is too large for a font.')
  try {
    let b = new Uint8Array(await file.arrayBuffer())
    const kind = kindOf(b)
    if (kind === 'collection') throw new Error('this file holds several fonts. Save them as single files first.')
    if (!kind) throw new Error('this is not a font. Choose a TTF, OTF, WOFF or WOFF2 file.')
    if (kind === 'woff') b = unpack(b)
    if (kind === 'woff2') b = await unpack2(b)
    const info = readFont(b)
    if (info.closed) throw new Error('its maker does not allow this font to be used in other files.')
    // Characters a font name cannot have in a style.
    const family = (info.family || file.name.replace(/\.[^.]+$/, '')).replace(/["\\<>;{}\p{Cc}]/gu, ' ').trim()
    if (!info.axes.length) return [{ family, weight: info.weight, italic: info.italic, bytes: cleanFont(b) }]
    const weight = info.axes.find((a) => a.tag === 'wght'),
      steps = weight ? [100, 200, 300, 400, 500, 600, 700, 800, 900].filter((n) => n >= weight.min && n <= weight.max) : [info.weight]
    const out: Cut[] = []
    for (const n of steps.length ? steps : [info.weight]) out.push({ family, weight: n, italic: info.italic, bytes: cleanFont(await split(b, info.axes, { wght: n })) })
    return out
  } catch (e) {
    throw fail(e instanceof RangeError || !(e instanceof Error) ? 'this font file is damaged.' : e.message.replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase()))
  }
}
