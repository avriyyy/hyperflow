import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
const put = (file, text) => writeFileSync(join(root, file), text + '\n')
const sources = [
  { id: 'hyperflow', name: 'Original graphics and audio', by: 'Hyperflow', url: 'https://github.com/avriyyy/hyperflow', licence: 'Original', licenceUrl: 'https://github.com/avriyyy/hyperflow' },
  { id: 'fluent-emoji', name: 'Fluent Emoji', by: 'Microsoft Corporation', url: 'https://github.com/microsoft/fluentui-emoji', licence: 'MIT', licenceUrl: 'https://github.com/microsoft/fluentui-emoji/blob/main/LICENSE' },
  { id: 'flag-icons', name: 'flag-icons', by: 'Panayiotis Lipiridis', url: 'https://github.com/lipis/flag-icons', licence: 'MIT', licenceUrl: 'https://github.com/lipis/flag-icons/blob/main/LICENSE' },
  { id: 'logos', name: 'SVG Logos', by: 'Gil Barbara', url: 'https://github.com/gilbarbara/logos', licence: 'CC0-1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  { id: 'devicon', name: 'Devicon', by: 'konpa', url: 'https://github.com/devicons/devicon', licence: 'MIT', licenceUrl: 'https://github.com/devicons/devicon/blob/master/LICENSE' },
  { id: 'simple-icons', name: 'Simple Icons', by: 'Simple Icons Collaborators', url: 'https://github.com/simple-icons/simple-icons', licence: 'CC0-1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  { id: 'lucide', name: 'Lucide', by: 'Lucide Icons and Contributors', url: 'https://github.com/lucide-icons/lucide', licence: 'ISC', licenceUrl: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE' },
  { id: 'subspaceaudio', name: '512 Sound Effects (8-bit style)', by: 'Juhani Junkala (SubspaceAudio)', url: 'https://opengameart.org/content/512-sound-effects-8-bit-style', licence: 'CC0-1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  { id: 'freesound', name: 'Recordings of keys, a mouse and paper', by: 'Contributors of Freesound', url: 'https://freesound.org', licence: 'CC0-1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  { id: 'versilian', name: 'VCSL and VSCO 2 Community Edition', by: 'Versilian Studios', url: 'https://github.com/sgossner', licence: 'CC0-1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
]
const hash = createHash('sha256')
const shelves = {}
const used = new Set()
const ids = new Set()
const variants = { short: 'pendek', medium: 'sedang', long: 'panjang', 'very long': 'sangat panjang', low: 'rendah', high: 'tinggi', light: 'ringan', strong: 'kuat' }
const directions = { right: 'kanan', left: 'kiri', up: 'atas', down: 'bawah', diagonal: 'diagonal', curved: 'melengkung', looping: 'melingkar', zigzag: 'zigzag' }
for (const shelf of ['graphics', 'sounds']) {
  const file = shelf + '.json'
  const assets = JSON.parse(readFileSync(join(root, file), 'utf8'))
  const counts = new Map()
  for (const asset of assets) {
    if (ids.has(asset.id)) throw Error('Duplicate library ID: ' + asset.id)
    ids.add(asset.id)
    if (asset.source === 'hyperflow') {
      const variant = asset.title.split(', ').at(1)
      const direction = asset.title.toLowerCase().match(/ (\w+) arrow$/)?.[1]
      const label = variants[variant] ?? directions[direction]
      if (label) asset.tags = [...new Set([...asset.tags, ...label.split(' ')])]
    }
    used.add(asset.source)
    counts.set(asset.group, (counts.get(asset.group) ?? 0) + 1)
    hash.update(readFileSync(join(root, asset.file)))
  }
  const text = JSON.stringify(assets)
  hash.update(text)
  put(file, text)
  shelves[shelf] = { file, groups: [...counts].map(([name, count]) => ({ name, count })) }
}
const included = sources.filter((s) => used.has(s.id))
put('index.json', JSON.stringify({ version: hash.digest('hex').slice(0, 16), sources: included, shelves }))
put('NOTICE', included.map((s) => `${s.name}\n${s.by}\n${s.url}\n${s.licence}: ${s.licenceUrl}` +
  (existsSync(join(root, s.id + '.license')) ? '\n\n' + readFileSync(join(root, s.id + '.license'), 'utf8').trim() : '')).join('\n\n') +
  '\n\nThe logos are trademarks of their owners. They are here to name those products in a diagram or a deck, and do not mean that anybody endorses Hyperflow.')
