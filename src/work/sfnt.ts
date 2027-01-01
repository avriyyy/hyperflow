// Reading and cleaning font files, on both sides. The browser reads what a file is
// called. The server keeps only the tables that draw letters, each where it says it is.
export type Axis = { tag: string; min: number; normal: number; max: number }
export type FontInfo = { family: string; weight: number; italic: boolean; axes: Axis[]; closed: boolean }
type Table = { start: number; size: number }

const latin = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)
export const kindOf = (b: Uint8Array) => {
  const tag = b.length > 12 ? latin(b, 0, 4) : ''
  return tag === 'wOFF' ? 'woff' : tag === 'wOF2' ? 'woff2' : tag === 'ttcf' ? 'collection' : tag === 'OTTO' || tag === 'true' || tag === '\0\x01\0\0' ? 'sfnt' : undefined
}
const broken = () => new Error('This font file is damaged.')
function tablesOf(b: Uint8Array) {
  if (kindOf(b) !== 'sfnt') throw new Error('This is not a font file.')
  const v = view(b),
    count = v.getUint16(4),
    found = new Map<string, Table>()
  if (!count || count > 80 || 12 + count * 16 > b.length) throw broken()
  for (let k = 0; k < count; k++) {
    const at = 12 + k * 16,
      tag = latin(b, at, 4),
      start = v.getUint32(at + 8),
      size = v.getUint32(at + 12)
    if (start < 12 + count * 16 || start + size > b.length || found.has(tag)) throw broken()
    found.set(tag, { start, size })
  }
  return found
}
// Names of the font. The ones for typographers win: "Acme" and not "Acme SemiBold".
function names(b: Uint8Array, t: Table) {
  const v = view(b.subarray(t.start, t.start + t.size)),
    bytes = b.subarray(t.start, t.start + t.size),
    out = new Map<number, string>()
  const count = v.getUint16(2),
    text = v.getUint16(4)
  for (let k = 0; k < count; k++) {
    const at = 6 + k * 12,
      platform = v.getUint16(at),
      language = v.getUint16(at + 4),
      id = v.getUint16(at + 6),
      part = bytes.subarray(text + v.getUint16(at + 10), text + v.getUint16(at + 10) + v.getUint16(at + 8))
    if (![1, 2, 16, 17].includes(id)) continue
    const said = platform === 1 ? latin(part, 0, part.length) : new TextDecoder('utf-16be').decode(part)
    // English of Windows is the one every font has.
    if (!out.has(id) || (platform === 3 && language === 0x409)) out.set(id, said.replace(/\0/g, '').trim())
  }
  return out
}
const words: [RegExp, number][] = [
  [/thin|hairline/i, 100],
  [/(extra|ultra)[ -]?light/i, 200],
  [/(semi|demi)[ -]?bold/i, 600],
  [/(extra|ultra)[ -]?bold/i, 800],
  [/light/i, 300],
  [/medium/i, 500],
  [/black|heavy/i, 900],
  [/bold/i, 700],
]
export function readFont(b: Uint8Array): FontInfo {
  try {
    const t = tablesOf(b),
      v = view(b)
    const said = t.has('name') ? names(b, t.get('name')!) : new Map<number, string>()
    const family = said.get(16) || said.get(1) || '',
      style = said.get(17) || said.get(2) || ''
    const os2 = t.get('OS/2')
    let weight = os2 ? v.getUint16(os2.start + 4) : 0
    // Some files say 400, or 1 to 9, whatever their weight is.
    if (weight < 50 || weight > 1000 || weight === 400) weight = words.find(([w]) => w.test(style))?.[1] ?? 400
    const rules = os2 ? v.getUint16(os2.start + 8) : 0,
      looks = os2 ? v.getUint16(os2.start + 62) : 0
    const axes: Axis[] = []
    const fvar = t.get('fvar')
    if (fvar) {
      const at = fvar.start + v.getUint16(fvar.start + 4),
        count = v.getUint16(fvar.start + 8),
        size = v.getUint16(fvar.start + 10)
      for (let k = 0; k < Math.min(count, 32); k++) {
        const a = at + k * size
        axes.push({ tag: latin(b, a, 4), min: v.getInt32(a + 4) / 65536, normal: v.getInt32(a + 8) / 65536, max: v.getInt32(a + 12) / 65536 })
      }
    }
    return {
      family: family.slice(0, 80),
      weight: Math.max(100, Math.min(900, Math.round(weight / 100) * 100)),
      italic: !!(looks & 1) || /italic|oblique/i.test(style),
      axes,
      // Its maker forbids putting it into anything, and allows no other way.
      closed: (rules & 0xf) === 2,
    }
  } catch (e) {
    throw e instanceof RangeError ? broken() : e
  }
}

const wanted = ['CFF ', 'GDEF', 'GPOS', 'GSUB', 'OS/2', 'VORG', 'cmap', 'cvt ', 'fpgm', 'gasp', 'glyf', 'head', 'hhea', 'hmtx', 'kern', 'loca', 'maxp', 'name', 'post', 'prep', 'vhea', 'vmtx']
// The same font with nothing in it but letters: no colour pictures, no scripts, no
// tables this app does not know.
export function cleanFont(b: Uint8Array): Uint8Array {
  const t = tablesOf(b)
  if (t.has('fvar')) throw new Error('A variable font has to be split into its weights first. The app does this when you add it there.')
  for (const need of ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2']) if (!t.has(need)) throw broken()
  if (!t.has('CFF ') && !(t.has('glyf') && t.has('loca'))) throw new Error('This font has no outlines.')
  const v = view(b),
    head = t.get('head')!,
    em = head.size >= 54 ? v.getUint16(head.start + 18) : 0
  if (em < 16 || em > 16384 || v.getUint32(head.start + 12) !== 0x5f0f3cf5) throw broken()
  if (t.get('hhea')!.size < 36 || t.get('maxp')!.size < 6 || t.get('OS/2')!.size < 68) throw broken()
  const keep = wanted.filter((tag) => t.has(tag)),
    round = (n: number) => (n + 3) & ~3
  const out = new Uint8Array(keep.reduce((n, tag) => n + round(t.get(tag)!.size), 12 + keep.length * 16)),
    w = view(out)
  const top = 2 ** Math.floor(Math.log2(keep.length))
  w.setUint32(0, t.has('CFF ') ? 0x4f54544f : 0x10000)
  ;[keep.length, top * 16, Math.log2(top), keep.length * 16 - top * 16].forEach((n, k) => w.setUint16(4 + k * 2, n))
  const sum = (from: number, size: number) => {
    let n = 0
    for (let k = from; k < from + size; k += 4) n = (n + w.getUint32(k)) >>> 0
    return n
  }
  let start = 12 + keep.length * 16
  keep.forEach((tag, k) => {
    const { start: from, size } = t.get(tag)!,
      at = 12 + k * 16
    out.set(b.subarray(from, from + size), start)
    if (tag === 'head') w.setUint32(start + 8, 0)
    for (let c = 0; c < 4; c++) out[at + c] = tag.charCodeAt(c)
    w.setUint32(at + 4, sum(start, round(size)))
    w.setUint32(at + 8, start)
    w.setUint32(at + 12, size)
    start += round(size)
  })
  w.setUint32(w.getUint32(12 + keep.indexOf('head') * 16 + 8) + 8, (0xb1b0afba - sum(0, out.length)) >>> 0)
  return out
}
