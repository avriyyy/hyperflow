import type { Brand } from './kind'
import type { FileKind } from './model'
import { contrast, dark, legible, mix } from './legible'

// The brand of a project as each kind of file wears it. Files point to roles, such as
// the accent of a deck or a color of a diagram, so a new brand changes them all at once.

// Which version of the brand a file has. The logo is placed by hand, so it does not count.
// The format of documents is only about documents, where it replaces colors and fonts.
export function stamp(b: Brand, kind: FileKind) {
  const seen = b.doc && kind === 'doc' ? b.doc.findings : [b.colors.map((c) => [c.name, c.value.toLowerCase()]), b.heading ?? '', b.body ?? '']
  let n = 5381
  for (const c of JSON.stringify(seen)) n = (Math.imul(n, 33) ^ c.codePointAt(0)!) >>> 0
  return n.toString(36)
}
// Whether it says nothing about files of this kind.
export const plain = (b: Brand | undefined, kind: FileKind) => !b || (!b.colors.length && !b.heading && !b.body && !(b.doc && kind === 'doc'))

const vivid = (c: string) => {
  const list = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
  return Math.max(...list) - Math.min(...list) > 28
}
// Names say what a color is for: Background and Text. All others are accents, in their order.
export function palette(b: Brand) {
  const find = (names: RegExp) => b.colors.find((c) => names.test(c.name.trim()))?.value.toLowerCase()
  const background = find(/^(background|paper|page|latar( belakang)?)$/i),
    words = find(/^(text|ink|body|teks|tulisan)$/i)
  const rest = b.colors.map((c) => c.value.toLowerCase()).filter((c) => c !== background && c !== words)
  // White, black and greys are not what makes a brand, unless it has nothing else.
  const accents = rest.some(vivid) ? rest.filter(vivid) : rest
  return { background, text: words, accents }
}
// The same color, as light or dark as it has to be to be read there.
export const readable = (c: string, on: string, need = 4.5) => legible(c, [on], need) ?? (dark(on) ? '#ffffff' : '#000000')

export type Dressed = { background: string; surface: string; text: string; muted: string; accents: string[]; heading?: string; body?: string }
// For a page that has these colors now.
export function wear(b: Brand, now: { background: string; surface: string; text: string; muted: string }): Dressed {
  const { background, text, accents } = palette(b)
  const paper = background ?? now.background,
    ink = readable(text ?? now.text, paper, 7),
    other = paper !== now.background || ink !== now.text
  return {
    background: paper,
    surface: other ? mix(paper, ink, 0.07) : now.surface,
    text: ink,
    muted: other ? readable(mix(ink, paper, 0.35), paper) : now.muted,
    accents: accents.map((c) => readable(c, paper)),
    heading: b.heading,
    body: b.body,
  }
}
// The colors of a chart, which only have to stand out from the page.
export const marks = (b: Brand, paper = '#ffffff') => palette(b).accents.filter((c) => contrast(c, paper) > 1.4).slice(0, 16)
// The logo as a file, for the editors that take pictures.
export function logoFile(b?: Brand) {
  if (!b?.logo) return
  const [head, data] = b.logo.split(',')
  return new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'Logo', { type: head.includes('svg') ? 'image/svg+xml' : 'image/png' })
}

// Canvas variables for editable artwork. Keep the two inks legible on its paper.
export function artwork(tokens: import('../studio/model').Token[], brand: Brand) {
  const values = new Map(tokens.filter((t) => t.set === 'Artwork').map((t) => [t.name, t.value]))
  const background = values.get('Paper'), text = values.get('Ink'), mark = values.get('Mark')
  if (!background || !text || !mark || ![background, text, mark].every((c) => /^#[0-9a-f]{6}$/i.test(c))) return tokens
  const look = wear(brand, { background, text, muted: text, surface: background })
  values.set('Paper', look.background)
  values.set('Ink', look.text)
  values.set('Mark', readable(look.accents[0] ?? mark, look.background))
  values.set('Secondary', mix(look.background, look.text, 0.14))
  return tokens.map((t) => t.set === 'Artwork' && values.has(t.name) ? { ...t, value: values.get(t.name)! } : t)
}
