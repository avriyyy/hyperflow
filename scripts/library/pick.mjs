// Keeps what people really reach for and adds the logos and icons: pick.mjs <library> <raw>
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const [root, raw] = process.argv.slice(2)
const here = dirname(fileURLToPath(import.meta.url))
const read = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'))
const list = (s) => s.trim().split(/\s*[|\n]\s*/)

// Emoji by the shelf they stand on, the most used first.
const emoji = {
  Faces: list(`Grinning face|Grinning face with smiling eyes|Beaming face with smiling eyes|Face with tears of joy|Rolling on the floor laughing|Smiling face with smiling eyes|Smiling face with heart eyes|Star struck|Face blowing a kiss|Winking face|Face savoring food|Zany face|Hugging face|Thinking face|Shushing face|Saluting face|Neutral face|Smirking face|Face with rolling eyes|Relieved face|Sleeping face|Smiling face with sunglasses|Nerd face|Partying face|Melting face|Pleading face|Crying face|Loudly crying face|Face with steam from nose|Pouting face|Exploding head|Flushed face|Face screaming in fear|Face with medical mask|Clown face|Ghost|Skull|Robot|Pile of poo
    Red heart|Orange heart|Yellow heart|Green heart|Blue heart|Purple heart|Broken heart|Sparkling heart|Two hearts|Hundred points|Speech balloon|Thought balloon|Collision|Zzz`),
  People: list(`Thumbs up|Thumbs down|Waving hand|Clapping hands|Raising hands|Folded hands|Handshake|Ok hand|Victory hand|Crossed fingers|Backhand index pointing left|Backhand index pointing down|Backhand index pointing up|Index pointing up|Raised hand|Raised fist|Flexed biceps|Heart hands|Writing hand|Eyes|Brain|Speaking head|Bust in silhouette|Busts in silhouette|Student|Technologist|Office worker|Scientist|Health worker|Artist|Cook|Farmer|Construction worker|Police officer|Pilot|Astronaut|Judge|Singer|Person raising hand|Person shrugging|Person running|Man student|Woman student|Man technologist|Woman technologist|Man office worker|Woman office worker|Man teacher|Woman teacher`),
  Objects: list(`Light bulb|Rocket|Bullseye|Trophy|1st place medal|2nd place medal|3rd place medal|Party popper|Confetti ball|Wrapped gift|Balloon|Laptop|Desktop computer|Mobile phone|Keyboard|Computer mouse|Printer|Camera|Video camera|Movie camera|Clapper board|Television|Headphone|Microphone|Studio microphone|Musical notes|Guitar|Video game|Joystick|Game die|Puzzle piece|Artist palette|Paintbrush|Pencil|Pen|Memo|Books|Open book|Notebook|Bookmark|Clipboard|Pushpin|Paperclip|Scissors|Straight ruler|File folder|Calendar|Spiral notepad|Newspaper|Envelope|E mail|Megaphone|Bell|Magnifying glass tilted left|Key|Locked|Unlocked|Shield|Gear|Hammer and wrench|Link|Magnet|Battery|Electric plug|Briefcase|Backpack|Graduation cap|Glasses|Crown|Gem stone|Money bag|Credit card|Coin|Dollar banknote|Receipt|Shopping cart|Shopping bags|Package|Label|Chart increasing|Chart decreasing|Bar chart|Balance scale|Telescope|Microscope|Test tube|Dna|Stethoscope|Syringe|Pill|T shirt|Running shoe|Alarm clock|Stopwatch|Hourglass done|Soccer ball|Basketball|Badminton|Tennis|Volleyball`),
  'Animals and nature': list(`Dog face|Cat face|Mouse face|Rabbit face|Fox|Bear|Panda|Koala|Tiger face|Lion|Cow face|Pig face|Frog|Monkey face|Chicken|Penguin|Bird|Duck|Owl|Unicorn|Honeybee|Butterfly|Turtle|Snake|Fish|Dolphin|Whale|Octopus|Elephant|Horse|Paw prints|Cactus|Evergreen tree|Deciduous tree|Palm tree|Seedling|Potted plant|Four leaf clover|Fallen leaf|Mushroom|Sunflower|Tulip|Rose|Cherry blossom|Bouquet
    Sun|Sun behind cloud|Cloud|Cloud with rain|Cloud with lightning|Snowflake|Rainbow|Crescent moon|Full moon|Star|Glowing star|Sparkles|Fire|Droplet|Water wave|High voltage|Umbrella with rain drops`),
  'Food and drink': list(`Red apple|Banana|Orange|Tangerine|Lemon|Watermelon|Grapes|Strawberry|Pineapple|Mango|Coconut|Avocado|Tomato|Carrot|Hot pepper|Ear of corn|Broccoli|Bread|Croissant|Cheese wedge|Egg|Hamburger|French fries|Pizza|Hot dog|Sandwich|Taco|Cooked rice|Curry rice|Steaming bowl|Spaghetti|Sushi|Fried shrimp|Green salad|Doughnut|Cookie|Birthday cake|Cupcake|Ice cream|Chocolate bar|Hot beverage|Teapot|Bubble tea|Cup with straw|Glass of milk|Fork and knife with plate`),
  'Travel and places': list(`Automobile|Taxi|Bus|Delivery truck|Ambulance|Fire engine|Motor scooter|Motorcycle|Bicycle|Train|High speed train|Metro|Airplane|Helicopter|Ship|Sailboat|Fuel pump|Vertical traffic light|Construction|House|House with garden|Office building|Hospital|Bank|School|Hotel|Convenience store|Factory|Mosque|Church|Stadium|Cityscape|Tent|Beach with umbrella|Desert island|Mountain|Volcano|Snow capped mountain|Globe showing asia australia|World map|Compass|Luggage|Satellite|Ringed planet`),
  Symbols: list(`Check mark button|Check mark|Cross mark|Cross mark button|Plus|Minus|Multiply|Divide|Heavy equals sign|Infinity|Warning|Prohibited|No entry|Information|Red question mark|Red exclamation mark|Right arrow|Left arrow|Up arrow|Down arrow|Counterclockwise arrows button|Play button|Pause button|Stop button|Recycling symbol|Peace symbol|Red circle|Orange circle|Yellow circle|Green circle|Blue circle|Purple circle|Black circle|White circle|Keycap 1|Keycap 2|Keycap 3|Keycap 4|Keycap 5|Keycap 6|Keycap 7|Keycap 8|Keycap 9|Keycap 10|New button|Copyright|Antenna bars|Wireless`),
}
const flags = list(`Indonesia|Malaysia|Singapore|Thailand|Vietnam|Philippines|Brunei Darussalam|Brunei|Cambodia|Laos|Myanmar|Timor-Leste|Japan|South Korea|North Korea|China|Taiwan|Hong Kong|India|Pakistan|Bangladesh|Sri Lanka|Nepal|Australia|New Zealand|Saudi Arabia|United Arab Emirates|Qatar|Kuwait|Turkey|Türkiye|Iran|Iraq|Israel|Palestine|State of Palestine|Jordan|Lebanon|Egypt|Morocco|Algeria|Tunisia|Nigeria|Kenya|Ethiopia|Ghana|South Africa|United Kingdom|England|Scotland|Wales|Ireland|France|Germany|Netherlands|Belgium|Luxembourg|Switzerland|Austria|Italy|Spain|Portugal|Greece|Poland|Czech Republic|Czechia|Hungary|Romania|Ukraine|Russia|Denmark|Sweden|Norway|Finland|Iceland|United States of America|United States|Canada|Mexico|Brazil|Argentina|Chile|Colombia|Peru|Europe|European Union|United Nations`)
const stand = new Map(Object.entries(emoji).flatMap(([group, titles]) => titles.map((t, i) => [t, [group, i]])))

// Colors can be changed, so one of each drawing is enough.
const own = [
  [/^(Bold|Fine|Dashed|Painted) (right|curved|looping|zigzag|diagonal) arrow$|^Bold (up|left|down) arrow$|^(Pencil|Marker) /, 'Arrows and marks'],
  [/^(Solid|Outline) (triangle|diamond|pentagon|hexagon|octagon)$|^(Flat|Open) (pebble|jelly|splash|cloud|arch|teardrop|scalloped seal)$/, 'Shapes'],
  [/^(White|Open) .*bubble$/, 'Bubbles'],
  [/^(Paper|Ink) (phone|tablet|browser|landscape screen|photo frame|window)$/, 'Frames'],
  [/^Blue (.* chart)$/, 'Charts'],
  [/^(Solid|Dotted) .*divider$/, 'Dividers'],
  [/^Ink (.*pattern)$/, 'Patterns'],
  [/^(Morning|Midnight) .*background$/, 'Backgrounds'],
  [/^Blue (.*) tile$/, 'Objects'],
  [/avatar with/, 'People'],
]
const plain = { Charts: 1, Patterns: 1, Objects: 1 }
const capital = (s) => s[0].toUpperCase() + s.slice(1)

function graphic(a) {
  if (a.source === 'flag-icons') {
    const at = flags.indexOf(a.title.replace(/ flag$/, ''))
    return at < 0 ? [] : [{ ...a, at }]
  }
  if (a.source === 'fluent-emoji') {
    const [group, at] = stand.get(a.title) ?? []
    return group ? [{ ...a, group, at }] : []
  }
  const found = own.find(([test]) => test.test(a.title))
  if (!found) return []
  const [test, group] = found
  return [{ ...a, group, at: 900, title: plain[group] ? capital(a.title.match(test)[1]) : a.title }]
}

// Which takes of a sound stay. One take needs no "medium" in its name.
const takes = { Whooshes: ['short', 'medium', 'long'], Impacts: ['medium', 'long'], Risers: ['medium', 'very long'], Glitch: ['short', 'long'], Nature: ['very long'], Rooms: ['very long'] }
const retro = list(`Retro button press 1|Retro menu move 1|Retro menu selection 1|Retro coin pickup 1|Retro damage alert 1|Retro error 1|Retro failure 1|Retro success 1|Retro jump 1|Retro footstep 1|Retro portal 1|Retro pause 1`)
function sound(a) {
  if (a.type === 'music') return [{ ...a, mood: a.group.replace(/ music$/, ''), group: 'Music' }]
  if (a.source !== 'hyperflow') return retro.includes(a.title) ? [{ ...a, title: a.title.replace(/ 1$/, '') }] : []
  const [title, take] = a.title.split(', ')
  const kept = takes[a.group] ?? ['medium']
  return kept.includes(take) ? [{ ...a, title: kept.length > 1 ? a.title : title }] : []
}

// Lines of "Title = name | words" under a [Group].
function lines(file) {
  let group = ''
  return readFileSync(join(here, file), 'utf8').split('\n').flatMap((l) => {
    if (!l || l[0] === '#') return []
    if (l[0] === '[') return (group = l.slice(1, -1), [])
    const [, title, name, words] = l.match(/^(.+?) = (\S+)\s*\|\s*(.*)$/)
    return [{ group, title, name, tags: words.split(' ').filter(Boolean) }]
  })
}
const slug = (s) => s.toLowerCase().replace('c++', 'c-plus-plus').replace('c#', 'c-sharp').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const ink = '#27334a'
const added = []
function put(asset, svg) {
  const file = 'graphics/' + asset.id + '.svg'
  if (added.some((a) => a.id === asset.id)) throw Error('Twice: ' + asset.id)
  writeFileSync(join(root, file), svg)
  added.push({ ...asset, type: 'graphic', file, at: 0 })
}
const sets = {}
for (const s of ['logos', 'devicon', 'simple-icons']) sets[s] = JSON.parse(readFileSync(join(raw, s + '.json'), 'utf8'))
const shapes = /^(svg|g|path|circle|ellipse|rect|line|polygon|polyline|defs|clipPath|linearGradient|radialGradient|stop|use)$/
for (const { group, title, name, tags } of lines('logos.txt')) {
  const [, from = 'logos', key, paint] = name.match(/^(?:(devicon|simple):)?([^#]+)(#.+)?$/)
  const source = from === 'simple' ? 'simple-icons' : from
  const set = sets[source]
  const icon = set.icons[key]
  if (!icon) throw Error('No logo ' + name)
  const id = 'logo-' + slug(title)
  // Filters and masks only soften an edge, and other programs do not read them.
  let body = icon.body.replace(/<(filter|mask)\b[\s\S]*?<\/\1>/g, '').replace(/ (filter|mask)="[^"]*"/g, '').replaceAll('currentColor', paint ?? ink)
  for (const [, was] of body.matchAll(/ id="([^"]+)"/g))
    body = body.replaceAll(`"${was}"`, `"${id}-${was}"`).replaceAll(`#${was})`, `#${id}-${was})`).replaceAll(`"#${was}"`, `"#${id}-${was}"`)
  const odd = [...body.matchAll(/<(\w+)/g)].map((m) => m[1]).find((t) => !shapes.test(t))
  if (odd || /style=|<!|\son\w+=/.test(body)) throw Error(`${title} has ${odd ?? 'a style'}`)
  const width = icon.width ?? set.width ?? 16
  const height = icon.height ?? set.height ?? 16
  if (!/fill="#/.test(body) && !/url\(#/.test(body)) body = `<g fill="${paint ?? ink}">${body}</g>`
  const colors = [...new Set([...body.matchAll(/(?:fill|stroke)="(#[\da-f]{3,6})"/gi)].map((m) => m[1].toLowerCase()))]
  put({ id, title, group, tags: ['logo', ...tags], source, width, height, ...(colors.length === 1 && !body.includes('Gradient') && { colors }) },
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.left ?? 0} ${icon.top ?? 0} ${width} ${height}">${body}</svg>`)
}
const icons = join(here, '../../node_modules/lucide-react/dist/esm/icons')
for (const { group, title, name, tags } of lines('icons.txt')) {
  // An old name points to the file with the new one.
  const other = readFileSync(join(icons, name + '.mjs'), 'utf8').match(/^export \{ default \} from '\.\/([\w-]+)\.mjs'/)?.[1]
  const { __iconData } = await import(pathToFileURL(join(icons, (other ?? name) + '.mjs')).href)
  const body = __iconData.node.map(([tag, { key, ...rest }]) => `<${tag} ${Object.entries(rest).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('')
  put({ id: 'icon-' + slug(title), title, group, tags: ['ikon', 'icon', name, ...tags], source: 'lucide', width: 24, height: 24, colors: [ink] },
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`)
}
const basic = {
  Circle: '<circle cx="60" cy="60" r="48" X/>',
  Square: '<rect x="14" y="14" width="92" height="92" X/>',
  'Rounded square': '<rect x="14" y="14" width="92" height="92" rx="20" X/>',
  Star: '<path d="M60 10L75 43L111 47L84 71L92 107L60 88L28 107L36 71L9 47L45 43Z" X/>',
  Heart: '<path d="M60 105C24 80 10 62 10 42C10 25 22 14 36 14C47 14 55 20 60 29C65 20 73 14 84 14C98 14 110 25 110 42C110 62 96 80 60 105Z" X/>',
}
for (const [title, shape] of Object.entries(basic))
  for (const [style, look, colors] of [['Solid', 'fill="#4375ef"', ['#4375ef']], ['Outline', `fill="none" stroke="${ink}" stroke-width="4" stroke-linejoin="round"`, [ink]]])
    put({ id: slug(style + ' ' + title), title: style + ' ' + title.toLowerCase(), group: 'Shapes', tags: ['bentuk', { Circle: 'lingkaran', Star: 'bintang', Heart: 'hati' }[title] ?? 'kotak'], source: 'hyperflow', width: 120, height: 120, colors },
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">${shape.replace('X', look)}</svg>`)

const order = ['Databases', 'Cloud and servers', 'Languages', 'Frameworks and tools', 'Apps and AI', 'System icons', 'Everyday icons', 'Arrows and marks', 'Shapes', 'Bubbles', 'Frames', 'Charts', 'Dividers', 'Patterns', 'Backgrounds', 'People', 'Faces', 'Objects', 'Animals and nature', 'Food and drink', 'Travel and places', 'Symbols', 'Flags',
  'Music', 'Whooshes', 'Transitions', 'Impacts', 'Risers', 'Interface', 'Notifications', 'Typing and devices', 'Musical hits', 'Glitch', 'Games', 'Nature', 'Rooms']
for (const [shelf, keep] of [['graphics', graphic], ['sounds', sound]]) {
  const was = read(shelf + '.json').filter((a) => !added.some((b) => b.id === a.id))
  const all = [...(shelf === 'graphics' ? added : []), ...was.flatMap(keep)]
  const next = all.map((a, i) => [a, i]).sort(([a, i], [b, j]) => order.indexOf(a.group) - order.indexOf(b.group) || (a.at ?? 0) - (b.at ?? 0) || i - j).map(([{ at, ...a }]) => a)
  if (next.some((a) => !order.includes(a.group))) throw Error('A group without a place')
  writeFileSync(join(root, shelf + '.json'), JSON.stringify(next))
  const files = new Set(next.map((a) => a.file.split('/')[1]))
  for (const f of readdirSync(join(root, shelf))) if (!files.has(f)) rmSync(join(root, shelf, f))
  if (shelf === 'graphics') for (const [t, [g]] of stand) if (!next.some((a) => a.title === t && a.source === 'fluent-emoji')) console.log('not there:', g, t)
  console.log(shelf, next.length)
}
