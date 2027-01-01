// Writes the list of Google Fonts families the font picker and the server use.
// Run it again to pick up new families: node scripts/google-fonts.mjs
import { writeFileSync } from 'node:fs'

const HEAD =
  '// Made by scripts/google-fonts.mjs, most used first.\n' +
  '// name | weights in hundreds, v when any weight works | optical sizes | italic weights, = for the same | group, none for sans\n' +
  'export const list = [\n'
const text = await (await fetch('https://fonts.google.com/metadata/fonts')).text()
const { familyMetadataList } = JSON.parse(text.slice(text.indexOf('{')))
const list = familyMetadataList
  .filter(
    (f) =>
      f.isOpenSource !== false &&
      !f.colorCapabilities?.length &&
      f.subsets.includes('latin') &&
      !/^(Material (Icons|Symbols)|Libre Barcode|Noto (Color )?Emoji)/.test(f.family),
  )
  .sort((a, b) => a.popularity - b.popularity)
  .map((f) => {
    const weights = Object.keys(f.fonts)
      .filter((k) => /^\d+$/.test(k) && Number(k) <= 900)
      .map((k) => Number(k) / 100)
    const slanted = Object.keys(f.fonts)
      .filter((k) => /^\d+i$/.test(k) && parseInt(k) <= 900)
      .map((k) => parseInt(k) / 100)
      .join('')
    const axis = (tag) => f.axes.find((a) => a.tag === tag)
    const size = axis('opsz')
    const group = { Serif: 'e', Display: 'd', Handwriting: 'h', Monospace: 'm' }[f.category]
    return [
      f.family,
      weights.join('') + (axis('wght') ? 'v' : ''),
      ...(size || slanted || group ? [size ? size.min + '-' + size.max : ''] : []),
      ...(slanted || group ? [!slanted ? '' : slanted === weights.join('') ? '=' : slanted] : []),
      ...(group ? [group] : []),
    ].join('|')
  })
writeFileSync(
  new URL('../src/studio/google-fonts.ts', import.meta.url),
  HEAD + list.map((f) => '  ' + JSON.stringify(f) + ',\n').join('') + ']\n',
)
console.log(list.length, 'families')
