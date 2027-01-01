import { contrast, readable, toHex, toLCH, type LCH } from './color'
import type { Graphic, Placement, Token, TokenKind } from './model'
import { cornerKeys } from './paint'
import { bind, type TokenField } from './tokens'

// Decides how a design should look before anyone draws it, so the result does
// not depend on how well a model can design by itself. The motion and detail
// rules build on the skills of Emil Kowalski (MIT), see NOTICE.
export const lookIds = [
  'quiet', 'editorial', 'playful', 'technical', 'warm', 'bold', 'luxe', 'tactile',
] as const
export type LookId = (typeof lookIds)[number]
export const densities = ['airy', 'balanced', 'compact'] as const
export const cornerIds = ['sharp', 'soft', 'round'] as const
export const grounds = ['light', 'dark'] as const
// What the first plan of a file settled on, so later screens match it.
export type Settled = { look: LookId; ground: (typeof grounds)[number] }
export const screenKinds = [
  'landing', 'dashboard', 'mobile', 'form', 'pricing', 'article', 'store', 'portfolio', 'screen',
] as const
export type ScreenKind = (typeof screenKinds)[number]

type Tone = [l: number, c: number, h: number]
type Scene = { name: string; ground: Tone; accent: Tone; second: Tone; dark?: boolean }
type Look = {
  name: string
  feel: string
  fits: RegExp
  fonts: [display: string, body: string][]
  scenes: Scene[]
  density: (typeof densities)[number]
  corners: (typeof cornerIds)[number]
  // How much each step of the type scale grows, and how headings are set.
  ratio: number
  weight: number
  tracking: number
  surface: string
  signature: string[]
  avoid: string
}
export const looks: Record<LookId, Look> = {
  quiet: {
    name: 'Quiet',
    feel: 'Precise and calm. The content does the talking.',
    fits: /dashboard|dasbor|admin|saas|crm|setting|pengaturan|analytic|tool|manage|kelola|invoice|bank|finan|keuangan|kesehatan|health|clinic|klinik|legal|insur/i,
    fonts: [['Instrument Sans', 'Instrument Sans'], ['Hanken Grotesk', 'Hanken Grotesk'], ['Figtree', 'Figtree']],
    scenes: [
      { name: 'porcelain and evergreen', ground: [0.992, 0.002, 160], accent: [0.42, 0.09, 160], second: [0.74, 0.12, 75] },
      { name: 'fog and cobalt', ground: [0.985, 0.004, 250], accent: [0.47, 0.19, 262], second: [0.72, 0.13, 40] },
      { name: 'chalk and brick', ground: [0.99, 0.003, 60], accent: [0.5, 0.15, 32], second: [0.6, 0.08, 220] },
    ],
    density: 'compact', corners: 'soft', ratio: 1.2, weight: 600, tracking: -0.02,
    surface: 'Flat panels with one 1px line in the line colour. No shadow, except on things that float.',
    signature: ['The one figure that decides something, set much larger than the rest', 'The state of each item written out in words, with the late ones in the accent colour', 'Figures in aligned columns that can be compared at a glance'],
    avoid: 'coloured cards, icons in tinted circles, a row of four equal figures, a shadow on every panel',
  },
  editorial: {
    name: 'Editorial',
    feel: 'A well set page. Strong type, hairlines and room to read.',
    fits: /blog|article|artikel|magazine|majalah|news|berita|journal|jurnal|book|buku|museum|galer|essay|studio|architect|arsitek|agency|agensi|writer|penulis/i,
    fonts: [['Newsreader', 'Instrument Sans'], ['Fraunces', 'Work Sans'], ['Instrument Serif', 'DM Sans']],
    scenes: [
      { name: 'newsprint and vermilion', ground: [0.975, 0.006, 95], accent: [0.56, 0.21, 30], second: [0.45, 0.05, 250] },
      { name: 'white paper and ink blue', ground: [1, 0, 0], accent: [0.4, 0.15, 265], second: [0.7, 0.13, 65] },
      { name: 'pale stone and moss', ground: [0.965, 0.008, 120], accent: [0.43, 0.08, 130], second: [0.6, 0.14, 45] },
    ],
    density: 'airy', corners: 'sharp', ratio: 1.38, weight: 500, tracking: -0.025,
    surface: 'No boxes. Sections part by 1px lines and by space.',
    signature: ['A headline that runs over two thirds of the width', 'A narrow side column with dates or notes', 'One large opening figure or letter'],
    avoid: 'rounded cards, centred stacks, buttons with icons',
  },
  playful: {
    name: 'Playful',
    feel: 'Friendly and loud. Chunky shapes and colours that clash well.',
    fits: /kid|anak|game|toy|mainan|snack|camilan|food|makan|pet|hewan|party|pesta|quiz|learn|belajar|sekolah|school|creator|event|acara|ice cream|es krim/i,
    fonts: [['Bricolage Grotesque', 'Nunito Sans'], ['Baloo 2', 'Nunito'], ['Fredoka', 'Nunito Sans']],
    scenes: [
      { name: 'butter and cherry', ground: [0.965, 0.045, 95], accent: [0.58, 0.22, 25], second: [0.72, 0.13, 235] },
      { name: 'mint and grape', ground: [0.955, 0.04, 165], accent: [0.45, 0.2, 300], second: [0.8, 0.16, 75] },
      { name: 'sky and tangerine', ground: [0.95, 0.03, 230], accent: [0.62, 0.2, 42], second: [0.5, 0.16, 280] },
    ],
    density: 'balanced', corners: 'round', ratio: 1.32, weight: 800, tracking: -0.03,
    surface: 'Solid blocks of colour with a 2px border in the text colour and a hard shadow, x 4 y 4 with no blur.',
    signature: ['One sticker turned 6 to 10 degrees', 'Sections that change ground colour', 'Oversized rounded shapes cut off by the edge'],
    avoid: 'soft grey shadows, thin type, pastel gradients',
  },
  technical: {
    name: 'Technical',
    feel: 'An instrument panel. Exact, dense and confident.',
    fits: /develop|api|code|kode|infra|cloud|server|data|security|keamanan|devops|terminal|robot|engineer|crypto|trading|monitor|iot|hardware/i,
    fonts: [['Chivo', 'IBM Plex Sans'], ['Schibsted Grotesk', 'Hanken Grotesk'], ['Archivo', 'Instrument Sans']],
    scenes: [
      { name: 'white enamel and safety blue', ground: [0.985, 0.003, 240], accent: [0.45, 0.13, 245], second: [0.72, 0.15, 60] },
      { name: 'drafting paper and signal orange', ground: [0.965, 0.004, 240], accent: [0.6, 0.2, 40], second: [0.45, 0.07, 240] },
      { name: 'asphalt and chrome yellow', ground: [0.19, 0.006, 260], accent: [0.88, 0.17, 98], second: [0.7, 0.1, 230], dark: true },
    ],
    density: 'compact', corners: 'sharp', ratio: 1.24, weight: 500, tracking: -0.03,
    surface: 'Panels that share 1px lines, without a gap between them. No shadow, and no lines or dots drawn behind the content.',
    signature: ['One reading of the product, very large, with its unit and time', 'The real screen, request or part of the product, large and close up', 'A drawing of how the parts connect, with their names on it'],
    avoid: 'headings in monospace, neon on black, fake terminal windows, soft gradients',
  },
  warm: {
    name: 'Warm',
    feel: 'Made by hand. Soft light, natural colours, easy pace.',
    fits: /gunung|pendaki|hiking|camping|kemah|coffee|kopi|cafe|kafe|bakery|roti|restaurant|restoran|warung|home|rumah|wellness|yoga|spa|plant|tanaman|craft|kerajinan|travel|wisata|hotel|wedding|nikah|batik/i,
    fonts: [['Young Serif', 'Figtree'], ['Gloock', 'DM Sans'], ['Fraunces', 'Figtree']],
    scenes: [
      { name: 'oat and olive', ground: [0.965, 0.014, 90], accent: [0.44, 0.08, 115], second: [0.66, 0.13, 50] },
      { name: 'clay cup and indigo', ground: [0.95, 0.018, 60], accent: [0.36, 0.11, 275], second: [0.62, 0.13, 40] },
      { name: 'linen and beetroot', ground: [0.97, 0.01, 40], accent: [0.42, 0.15, 5], second: [0.72, 0.12, 80] },
    ],
    density: 'airy', corners: 'soft', ratio: 1.33, weight: 500, tracking: -0.02,
    surface: 'Tinted blocks one step darker than the ground. A soft shadow only below pictures.',
    signature: ['A large picture that bleeds off one side', 'One full width band in the second colour', 'Short handwritten sounding captions'],
    avoid: 'pure white cards on beige, neon colours, dense tables',
  },
  bold: {
    name: 'Bold',
    feel: 'A poster. One idea, set as large as it goes.',
    fits: /pendaki|hiking|climb|panjat|adventure|petualang|music|musik|festival|sport|olahraga|gym|fashion|streetwear|campaign|kampanye|launch|film|agency|energy|energi|motor|bike|sepeda/i,
    fonts: [['Archivo Black', 'Archivo'], ['Anton', 'Hanken Grotesk'], ['Unbounded', 'Sora']],
    scenes: [
      { name: 'white wall and cadmium red', ground: [1, 0, 0], accent: [0.58, 0.23, 28], second: [0.2, 0.01, 30] },
      { name: 'road paint', ground: [0.9, 0.18, 100], accent: [0.2, 0.01, 100], second: [0.55, 0.22, 27] },
      { name: 'black room and hot pink', ground: [0.15, 0.005, 340], accent: [0.7, 0.24, 350], second: [0.93, 0.16, 110], dark: true },
    ],
    density: 'balanced', corners: 'sharp', ratio: 1.5, weight: 800, tracking: -0.04,
    surface: 'Full width blocks of flat colour that touch each other. No borders, no shadows.',
    signature: ['A word so large that it meets both edges', 'One block that turns the colours around', 'Numbers and dates at headline size'],
    avoid: 'small centred headlines, grey text, cards in rows of three',
  },
  luxe: {
    name: 'Luxe',
    feel: 'Slow and certain. Few things, each with a lot of room.',
    fits: /luxury|mewah|jewel|perhiasan|perfume|parfum|skincare|cosmetic|kosmetik|watch|jam tangan|villa|resort|wine|gallery|real estate|properti|premium|couture/i,
    fonts: [['Cormorant Garamond', 'Jost'], ['Bodoni Moda', 'Jost'], ['Marcellus', 'Mulish']],
    scenes: [
      { name: 'night green and brass', ground: [0.2, 0.025, 165], accent: [0.79, 0.09, 85], second: [0.93, 0.015, 90], dark: true },
      { name: 'alabaster and oxblood', ground: [0.97, 0.005, 70], accent: [0.34, 0.11, 20], second: [0.68, 0.07, 80] },
      { name: 'ink and pearl', ground: [0.17, 0.012, 270], accent: [0.9, 0.02, 80], second: [0.6, 0.08, 40], dark: true },
    ],
    density: 'airy', corners: 'sharp', ratio: 1.45, weight: 400, tracking: -0.015,
    surface: 'No boxes. Pictures and space carry the page, with a rare 1px line.',
    signature: ['A tall picture beside two lines of text', 'Wide margins, at least 120px on desktop', 'A single small mark repeated as a motif'],
    avoid: 'badges, bright buttons, more than two type sizes in one section',
  },
  tactile: {
    name: 'Tactile',
    feel: 'Objects you could pick up. Soft light from above, real depth.',
    fits: /app|aplikasi|mobile|music player|camera|kamera|weather|cuaca|smart|habit|fitness|wallet|dompet|payment|bayar|calendar|kalender|note|catatan/i,
    fonts: [['Plus Jakarta Sans', 'Plus Jakarta Sans'], ['Onest', 'Onest'], ['Outfit', 'Figtree']],
    scenes: [
      { name: 'cool plaster and coral', ground: [0.955, 0.005, 260], accent: [0.6, 0.19, 28], second: [0.62, 0.13, 220] },
      { name: 'slate room and lime', ground: [0.22, 0.012, 250], accent: [0.87, 0.19, 125], second: [0.72, 0.12, 300], dark: true },
      { name: 'cloud and teal', ground: [0.965, 0.006, 210], accent: [0.47, 0.09, 200], second: [0.74, 0.15, 60] },
    ],
    density: 'balanced', corners: 'round', ratio: 1.26, weight: 700, tracking: -0.025,
    surface: 'Panels on color/surface with one tight shadow (y 1, blur 2, 10%). Only the single thing that floats above the others gets a wide one as well (y 12, blur 32, 10%). No borders.',
    signature: ['One control that looks real enough to press', 'A panel that overlaps the edge of another', 'A thin light line along the top edge of raised things'],
    avoid: 'flat grey boxes, hard borders, glass over busy pictures',
  },
}
const pick = <T>(list: readonly T[], seed: number) => list[Math.abs(seed) % list.length]
export function seedOf(text: string) {
  let h = 2166136261
  for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 16777619)
  return (h ^ (h >>> 15)) >>> 1
}
const kindWords: [ScreenKind, RegExp][] = [
  ['pricing', /pricing|harga|paket langganan|plans page/i],
  ['dashboard', /dashboard|dasbor|admin|analytic|backoffice|panel|crm|inbox/i],
  ['form', /log ?in|sign ?(in|up)|register|daftar akun|masuk|checkout|onboarding|form/i],
  ['article', /article|artikel|blog|docs|documentation|changelog/i],
  ['store', /product page|halaman produk|shop|store|toko|catalog|katalog|e-?commerce/i],
  ['portfolio', /portfolio|portofolio|resume|\bcv\b/i],
  ['landing', /landing|homepage|home page|beranda|website|situs|marketing|one page|halaman utama/i],
  ['mobile', /mobile app|aplikasi|\bapp\b|ios|android|phone screen/i],
]
export const kindOf = (brief: string): ScreenKind =>
  kindWords.find(([, words]) => words.test(brief))?.[0] ?? 'screen'

export const roles = ['ground', 'surface', 'line', 'text', 'muted', 'accent', 'on-accent', 'accent-soft', 'second'] as const
export type Role = (typeof roles)[number]
export type Palette = Record<Role, string>
const tone = ([l, c, h]: Tone): LCH => ({ l, c, h })
export function paletteFrom(scene: Scene, accent?: string): Palette {
  const g = tone(scene.ground)
  const dark = g.l < 0.5
  const ground = toHex(g)
  const away = (by: number, c = g.c) => toHex({ l: Math.min(1, Math.max(0, g.l + (dark ? by : -by))), c, h: g.h })
  // On a coloured ground a lighter surface stands out, on white a darker one.
  const surface = dark ? away(0.045) : g.l > 0.985 ? away(0.025, Math.max(g.c, 0.003)) : toHex({ ...g, l: Math.min(1, g.l + 0.025), c: g.c * 0.45 })
  const both = [ground, surface]
  const strength = Math.min(0.03, g.c + 0.008)
  const text = readable(toHex({ l: dark ? 0.96 : 0.2, c: strength, h: g.h }), both, 12)
  const muted = readable(toHex({ l: dark ? 0.76 : 0.46, c: strength, h: g.h }), both, 5)
  const main = readable(accent ?? toHex(tone(scene.accent)), both, 3)
  const mine = toLCH(main)
  const light = '#ffffff',
    ink = toHex({ l: 0.17, c: Math.min(0.03, mine.c), h: mine.h })
  let on = contrast(light, main) >= 4.5 ? light : contrast(ink, main) >= 4.5 ? ink : ''
  let accentFill = main
  // A middle tone reads badly both ways, so it steps back until white works.
  for (let l = mine.l; !on && l > 0; l -= 0.01) {
    accentFill = toHex({ ...mine, l })
    if (contrast(light, accentFill) >= 4.5) on = light
  }
  return {
    ground, surface, text, muted,
    line: away(dark ? 0.12 : 0.1, Math.min(0.02, g.c + 0.004)),
    accent: accentFill,
    'on-accent': on || light,
    'accent-soft': toHex({ l: dark ? g.l + 0.1 : Math.min(0.95, g.l - 0.02), c: Math.min(0.06, mine.c * 0.35), h: mine.h }),
    second: toHex(tone(scene.second)),
  }
}
export type TypeStep = { size: number; weight: number; leading: number; tracking: number; font: 'display' | 'body' }
export const steps = ['display', 'title', 'heading', 'lead', 'body', 'label'] as const
type Scale = Record<(typeof steps)[number], TypeStep>
function scaleFor(look: Look, kind: ScreenKind, mobile: boolean, density: string): Scale {
  const app = /dashboard|mobile|form|screen/.test(kind)
  const body = app ? (density === 'compact' && !mobile ? 14 : 16) : mobile ? 16 : 18
  const grow = app || mobile ? 1 + (look.ratio - 1) * 0.72 : look.ratio
  const even = (n: number) => Math.round(n / 2) * 2
  const set = (size: number, font: TypeStep['font'], weight: number, leading: number, em: number): TypeStep => ({
    size, font, weight, leading, tracking: Math.round(size * em * 10) / 10,
  })
  const most = mobile ? 56 : app ? 48 : 128
  const display = Math.min(most, even(body * grow ** (app ? 4.4 : 5)))
  return {
    display: set(display, 'display', look.weight, display > 64 ? 1 : 1.1, look.tracking),
    title: set(Math.min(display - 4, even(body * grow ** (app ? 3 : 3.4))), 'display', look.weight, 1.15, look.tracking * 0.8),
    heading: set(Math.max(body + 2, even(body * grow ** 1.3)), look.weight > 700 ? 'display' : 'body', Math.min(700, Math.max(600, look.weight)), 1.3, -0.01),
    lead: set(app ? body : even(body * 1.15), 'body', 400, 1.5, -0.005),
    body: set(body, 'body', 400, 1.55, 0),
    label: set(app ? Math.max(12, body - 2) : 16, 'body', 500, 1.35, 0),
  }
}
const spaces = {
  airy: { edge: 120, section: 144, gap: 32, card: 32, row: 72 },
  balanced: { edge: 96, section: 104, gap: 24, card: 24, row: 64 },
  compact: { edge: 32, section: 48, gap: 16, card: 16, row: 48 },
}
const radii = { sharp: { control: 2, card: 0 }, soft: { control: 8, card: 14 }, round: { control: 22, card: 28 } }

// Pages, tools and phones need other sizes, so each has its own variables.
const families = ['page', 'app', 'mobile'] as const
const familyOf = (p: { kind: ScreenKind; mobile: boolean }): (typeof families)[number] =>
  p.mobile ? 'mobile' : /dashboard|form|screen/.test(p.kind) ? 'app' : 'page'
const spaceParts = ['edge', 'section', 'gap', 'card'] as const
export const sizeToken = (p: { kind: ScreenKind; mobile: boolean }, step: (typeof steps)[number]) =>
  'size/' + familyOf(p) + '/' + step
export const spaceToken = (p: { kind: ScreenKind; mobile: boolean }, part: (typeof spaceParts)[number]) =>
  'space/' + familyOf(p) + '/' + part

export type Plan = {
  look: LookId
  scene: string
  kind: ScreenKind
  mobile: boolean
  ground: 'light' | 'dark'
  density: (typeof densities)[number]
  palette: Palette
  fonts: { display: string; body: string }
  type: Scale
  space: (typeof spaces)['airy']
  radius: { control: number; card: number }
  signature: string
  layout: string[]
  asked: Wish[]
  // What the example picture shows.
  subject: Subject
}
type Ask = {
  brief: string
  // What earlier briefs of the file asked for.
  asked?: Wish[]
  kind?: ScreenKind
  mobile?: boolean
  settled?: Settled
  // Keeps the answer the same for one file and different between files.
  seed?: string
  // Variables of an earlier plan win over anything new.
  tokens?: Token[]
}
export const roleToken = (role: Role) => 'color/' + role
export function plan({ brief, kind = kindOf(brief), mobile = kind === 'mobile', settled: was, seed = '', tokens = [], asked = [] }: Ask): Plan {
  // A later screen of the same file must not get a new look of its own.
  const n = seedOf(seed)
  const matched = lookIds.filter((id) => looks[id].fits.test(brief))
  const usual: LookId[] =
    kind === 'dashboard' || kind === 'form'
      ? ['quiet', 'technical', 'tactile']
      : kind === 'mobile'
        ? ['tactile', 'playful', 'warm']
        : ['editorial', 'bold', 'warm', 'tactile', 'playful']
  const named = lookIds.find((id) => new RegExp('\\b' + id + '\\b', 'i').test(brief))
  const id = was?.look ?? named ?? (matched.length ? pick(matched, n) : pick(usual, n))
  const look = looks[id]
  const wantsDark = was?.ground ?? (/dark mode|dark theme|mode gelap|tema gelap/i.test(brief) ? 'dark' : /light mode|light theme|mode terang|tema terang/i.test(brief) ? 'light' : undefined)
  const fitting = look.scenes.filter((s) => !wantsDark || !!s.dark === (wantsDark === 'dark'))
  let scene = pick(fitting.length ? fitting : look.scenes, n >> 3)
  if (wantsDark && !!scene.dark !== (wantsDark === 'dark')) {
    // The same colours, seen at night or by day.
    const [, c, h] = scene.ground
    const [al, ac, ah] = scene.accent
    scene = {
      ...scene,
      dark: wantsDark === 'dark',
      ground: wantsDark === 'dark' ? [0.18, Math.min(0.015, c + 0.004), h] : [0.98, Math.min(0.01, c), h],
      accent: wantsDark === 'dark' ? [Math.max(al, 0.72), ac, ah] : [Math.min(al, 0.55), ac, ah],
    }
  }
  const density = kind === 'dashboard' ? 'compact' : /mobile|form/.test(kind) ? 'balanced' : look.density
  // A brand colour in the brief is the accent.
  const palette = paletteFrom(scene, /#[\da-f]{6}\b/i.exec(brief)?.[0].toLowerCase())
  const [display, body] = pick(look.fonts, n >> 5)
  const fonts = { display, body }
  const byName = new Map(tokens.map((t) => [t.name.toLowerCase(), t.value]))
  for (const role of roles) palette[role] = byName.get(roleToken(role)) ?? palette[role]
  for (const f of ['display', 'body'] as const) fonts[f] = byName.get('font/' + f) ?? fonts[f]
  const radius = { ...radii[look.corners] }
  for (const r of ['control', 'card'] as const) {
    const kept = Number(byName.get('radius/' + r))
    if (Number.isFinite(kept) && byName.has('radius/' + r)) radius[r] = kept
  }
  const space = { ...spaces[density] }
  // A page people visit once needs more room than a tool they work in.
  if (density === 'compact' && !/dashboard|form|screen/.test(kind)) Object.assign(space, { edge: 64, section: 88, gap: 24, card: 20 })
  if (mobile) Object.assign(space, { edge: 20, section: density === 'compact' ? 32 : 56, gap: 16, card: 16, row: 56 })
  const type = scaleFor(look, kind, mobile, density)
  const kept = (name: string) => (byName.has(name) ? Number(byName.get(name)) : undefined)
  for (const step of steps) {
    const size = kept(sizeToken({ kind, mobile }, step)),
      t = type[step]
    // Letter spacing belongs to the size.
    if (size) type[step] = { ...t, size, tracking: Math.round(((t.tracking * size) / t.size) * 10) / 10 }
  }
  for (const part of spaceParts) space[part] = kept(spaceToken({ kind, mobile }, part)) ?? space[part]
  return {
    look: id, scene: scene.name, kind, mobile, density, palette, fonts, radius, space,
    ground: toLCH(palette.ground).l < 0.5 ? 'dark' : 'light',
    type,
    signature: pick(look.signature, n >> 7),
    layout: layoutFor(kind, mobile, n),
    asked: [...new Set([...asked, ...wishesOf(brief)])],
    subject: subjectOf(brief, kind, id),
  }
}
const head = 'Header, 72 high: name on the left, only links to parts that exist, one button on the right.'
const foot = 'Footer with the links and facts this product has, in one row or two named groups.'
const proof = 'Only when the brief names a customer, a figure or a quote: one band with it at title size. Otherwise go on to the next part.'
const layouts: Record<ScreenKind, string[][]> = {
  landing: [
    [
      head,
      'Hero as a split of about 5 to 7: headline, one sentence and one main button on the left, one large picture or product view on the right that runs to the edge.',
      'The main offer as one wide block with a picture, and the rest beside it as a plain list with lines between.',
      proof,
      'A picture or product view on the left with the facts people ask about first on the right, as many as there are.',
      'Closing band in the accent colour with one line that answers the last doubt, and the same button.',
      foot,
    ],
    [
      head,
      'Hero with a headline over nearly the full width, set in the display step. Below it a row: one sentence on the left, the button on the right, then a picture across the full width.',
      'What it is, as one paragraph at title size over eight of twelve columns, left aligned.',
      'Two rows that trade places: picture left and text right, then the other way round with another width.',
      proof,
      'Practical facts as a list of pairs, such as opening hours, delivery or price, with the button at its end.',
      foot,
    ],
    [
      head,
      'Hero as one picture across the full width, 620 high, with the headline over its calm lower left part and the button below the headline.',
      'The thing itself as the heart of the page: the menu, the schedule, the rooms or the price list as real rows, name on the left and figures on the right.',
      'One detail very close up: a tall picture over five columns, beside it how it is made or how it works, in as many steps as it really takes.',
      proof,
      'Where, when and how to reach them, in one band on the surface colour with the same button. The footer is its last row.',
    ],
    [
      head,
      'Hero with the headline on the left over seven columns. On the right a narrow column with the facts that decide: price, date, place or time.',
      'What is offered, as a numbered index over the full width: large names, one line each, a small picture on the one that matters most.',
      'That one in depth: a product view over two thirds of the width, with short notes beside the parts they explain.',
      'The two to four questions this product really raises, answered in one sentence each.',
      foot,
    ],
  ],
  dashboard: [
    [
      'First name the one decision a person makes on this screen. What it needs is the largest part.',
      'Sidebar, 232 wide, on the surface colour: name, the links this tool has, the person at the bottom.',
      'Top row: page title on the left, one filter and one main button on the right.',
      'The items that need attention now, over two thirds of the width: what it is, why it is here, since when, and the button that solves it. The most urgent first.',
      'Beside it the one figure that tells whether things go well, large, with the period it covers, and a small chart of the same figure below.',
      'A table over the full width with eight rows. Its columns are the fields people decide by, the deciding one second. Text on the left, figures on the right.',
    ],
    [
      'First name the one question this screen answers, and write it as the title of the chart, such as "Orders per hour, today".',
      'Top bar over the full width: name, the links this tool has, the person on the right. No sidebar.',
      'That chart over the full width, 360 high, values on the axis, one series in the accent colour and the others in muted. The figure it is about stands above it at display size.',
      'Below it two parts of 7 to 5: what causes the figure as a ranked list with a bar in each row, and what to do next with one button.',
      'Other figures only when someone acts on them, in one line without boxes, each with the period it is compared with.',
    ],
    [
      'First name what a person works through here. It is a list on the left and one item on the right.',
      'Narrow bar with icons and labels, 88 wide, for the links this tool has.',
      'List over 400: search on top, then rows of 72 with a name, the state in words and the date. The current row on color/accent-soft.',
      'The chosen item over the rest: its name at title size, the facts that decide in a list of pairs, its history below, the main button at the top right.',
    ],
  ],
  mobile: [
    [
      'Status bar, 54 high: time on the left, signal and battery on the right.',
      'Header row: title in the title step on the left, one round button of 44 on the right.',
      'One main card with the single most important thing of this screen, across the full width.',
      'A row of small choices or days that runs off the right edge, so it reads as scrollable.',
      'A list of four or five rows, 64 high each: picture or icon, two lines of text, one value on the right.',
      'Tab bar pinned to the bottom, 84 high: four icons with labels, the icon of the current one filled and in the accent colour, its label bold in color/text.',
    ],
  ],
  form: [
    [
      'Two halves on desktop: the form on the left in a column of 400, a picture or a single strong statement on the right.',
      'Title, then one sentence that says what happens next.',
      'Fields in one column, 48 high, with the label above each and 16 between them. Never a label inside the field alone.',
      'One button over the full width of the form, then one quiet link below.',
    ],
  ],
  pricing: [
    [
      'Header, then a title and one sentence, left aligned.',
      'A switch for monthly or yearly, only when both exist.',
      'As many plans as the product has, two as well as five, with the same structure: name, for whom, price at title size, button, then only what this plan adds. One may turn the colours around when the brief says which and why, without a badge.',
      'A table that compares the plans, with lines between the groups only.',
      'The questions people have before they pay, as many as there are.',
    ],
    [
      'Header, then on the left the title and one sentence that says how the price is worked out.',
      'The plans as full width rows: name and for whom on the left, what is in it in the middle, price at title size and button on the right, lines between them.',
      'An example of a real bill, line by line, with its total.',
      'The questions people have before they pay, as many as there are.',
    ],
  ],
  article: [
    [
      'Header in one thin row.',
      'Title in the display step over eight of twelve columns, then the writer, the date and the reading time in one line.',
      'A picture across the full width.',
      'Text in one column of 680, with a narrow column of notes beside it.',
      'One pulled quote at title size.',
      'Two further reads, each with a title and one line.',
    ],
  ],
  store: [
    [
      'Header with the name, three groups and the bag.',
      'Split: one large picture and two small ones on the left, the name, price, choices and one button on the right.',
      'What it is made of, its size and its care, as a list of pairs.',
      'One wide picture of the product in use with a caption.',
      'Four related products in one row with equal pictures, name and price.',
    ],
  ],
  portfolio: [
    [
      'Name and role as one large sentence. No portrait in a circle.',
      'Selected work: one project over the full width, then two of different widths side by side, each with name, year and one line.',
      'A plain list of further work: year, client, task. Parted by lines.',
      'A short text about the person beside the ways to get in touch.',
    ],
  ],
  screen: [
    [
      'One clear title at the top left.',
      'One dominant element that holds the reason for this screen, at least half of the area.',
      'Supporting parts beside or below it in one shared rhythm.',
      'One main button. Everything else stays quiet.',
    ],
  ],
}
const layoutFor = (kind: ScreenKind, mobile: boolean, n: number) =>
  [
    ...(mobile && kind !== 'mobile'
      ? ['On a phone, whatever is named beside each other below goes under each other, text first, and the links go behind a menu button.']
      : []),
    ...pick(layouts[kind], n >> 9),
  ]

export type NewToken = { name: string; kind: TokenKind; value: string }
export const planTokens = (p: Plan): NewToken[] => [
  ...roles.map((r) => ({ name: roleToken(r), kind: 'Colors' as const, value: p.palette[r] })),
  { name: 'font/display', kind: 'Font family', value: p.fonts.display },
  { name: 'font/body', kind: 'Font family', value: p.fonts.body },
  { name: 'radius/control', kind: 'Dimensions', value: String(p.radius.control) },
  { name: 'radius/card', kind: 'Dimensions', value: String(p.radius.card) },
  ...steps.map((s) => ({ name: sizeToken(p, s), kind: 'Dimensions' as const, value: String(p.type[s].size) })),
  ...spaceParts.map((s) => ({ name: spaceToken(p, s), kind: 'Dimensions' as const, value: String(p.space[s]) })),
]
export const hasPlan = (tokens: Token[] = []) => {
  const mine = new Set(tokens.map((t) => t.name.toLowerCase()))
  return roles.every((r) => mine.has(roleToken(r)))
}
// Connects a new layer to the plan when it uses one of its values, or left a
// value out. So the design still follows the plan when an agent forgets to.
export function dress(layer: Placement, given: Partial<Graphic> = {}, tokens: Token[] = [], parent?: Placement, mobile = false) {
  const g = layer.graphic
  if (!g || !hasPlan(tokens)) return layer
  const named = (name: string) => tokens.find((t) => t.name.toLowerCase() === name)
  const same = (names: string[], value: unknown) =>
    names.map(named).find((t) => t && t.value.toLowerCase() === String(value).toLowerCase())
  const colour = (list: Role[]) => same(list.map(roleToken), g.fill)
  let next = layer
  // The same number can mean two things. Then it is left alone.
  const only = (group: 'size' | 'space', parts: readonly string[], value: number) => {
    const found = families
      .filter((f) => (f === 'mobile') === mobile)
      .map((f) => same(parts.map((v) => group + '/' + f + '/' + v), value))
      .filter((t) => !!t)
    return found.length === 1 ? found[0] : undefined
  }
  const connect = (key: TokenField, token?: Token) => {
    if (token) next = bind(next, key, token)
  }
  if (g.type === 'Text') {
    const on = parent?.tokens?.fill === named(roleToken('accent'))?.id ? 'on-accent' : 'text'
    if (!given.noFill) connect('fill', given.fill ? colour(['text', 'muted', 'on-accent', 'accent', 'second']) : named(roleToken(on)))
    connect('family', given.family ? same(['font/body', 'font/display'], g.family) : named(g.size >= 28 ? 'font/display' : 'font/body'))
    if (given.size) connect('size', only('size', ['body', ...steps], g.size))
  } else {
    if (!given.noFill && g.opacity) connect('fill', colour(['ground', 'surface', 'accent', 'accent-soft', 'second', 'line', 'text']))
    if (given.radius && !cornerKeys.some((k) => given[k] !== undefined)) connect('radius', same(['radius/card', 'radius/control'], g.radius))
    const s = layer.presentation ?? {}
    const sides = { gap: ['gap', 'section'], rowGap: ['gap', 'section'], px: ['edge', 'card'], pl: ['edge', 'card'], pr: ['edge', 'card'], py: ['section', 'card'], pt: ['section', 'card'], pb: ['section', 'card'] } as const
    for (const [key, parts] of Object.entries(sides) as [keyof typeof sides, readonly string[]][]) {
      // A side of its own replaces the pair, and connecting the pair would drop it.
      if ((key === 'px' && (s.pl ?? s.pr) !== undefined) || (key === 'py' && (s.pt ?? s.pb) !== undefined)) continue
      if (s[key]) connect(key, only('space', parts, s[key]))
    }
  }
  return next
}
const text = (p: Plan, step: (typeof steps)[number], content: string, role: Role, bound: boolean) => {
  const t = p.type[step]
  return {
    graphic: {
      type: 'Text' as const, name: content.slice(0, 30), content, size: t.size, weight: t.weight,
      leading: t.leading, tracking: t.tracking,
      ...(bound ? {} : { fill: p.palette[role], family: p.fonts[t.font] }),
    },
    ...(bound ? { variables: { fill: roleToken(role), family: 'font/' + t.font, size: sizeToken(p, step) } } : {}),
  }
}
// One finished part, to copy the structure from.
export function example(p: Plan, bound = true) {
  const width = p.mobile ? 350 : 560
  const hug = { mode: 'Hug' as const },
    fill = { mode: 'Fill' as const }
  return [
    {
      ref: 'intro', x: 0, y: 0, w: width, h: 300,
      graphic: { type: 'Frame' as const, name: 'Intro', noFill: true },
      ...(bound ? { variables: { rowGap: spaceToken(p, 'gap') } } : {}),
      presentation: { flow: 'Flex' as const, column: true, rowGap: p.space.gap, width: { mode: 'Fixed' as const }, height: hug },
    },
    { ref: 'headline', parentRef: 'intro', x: 0, y: 0, w: width, h: 80, ...text(p, 'title', 'Beans roasted on Monday, at your door by Thursday', 'text', bound), presentation: { width: fill, height: hug } },
    { ref: 'lead', parentRef: 'intro', x: 0, y: 0, w: width, h: 50, ...text(p, 'lead', 'Pick a roast, set how often you drink it, and pause whenever you like.', 'muted', bound), presentation: { width: fill, height: hug } },
    {
      ref: 'button', parentRef: 'intro', x: 0, y: 0, w: 160, h: 48, selectAsUnit: true,
      graphic: { type: 'Frame' as const, name: 'Button', ...(bound ? {} : { fill: p.palette.accent, radius: p.radius.control }) },
      ...(bound ? { variables: { fill: roleToken('accent'), radius: 'radius/control' } } : {}),
      presentation: { flow: 'Flex' as const, align: 4, px: 20, py: 0, width: hug, height: { mode: 'Fixed' as const } },
    },
    { parentRef: 'button', x: 0, y: 0, w: 100, h: 20, ...text(p, 'label', 'Choose a roast', 'on-accent', bound), presentation: { width: hug, height: hug } },
  ]
}
// How a raised or framed part looks here, ready to send.
export function panel(p: Plan) {
  const line = { color: p.palette.line, amount: 1 }
  if (p.asked.includes('glass'))
    return {
      graphic: { type: 'Frame' as const, name: 'Glass panel', fillOpacity: p.ground === 'dark' ? 0.55 : 0.65, backdropBlur: 24, shadows: [{ color: '#ffffff', amount: 0, x: 0, y: 0, spread: 1, inset: true, opacity: p.ground === 'dark' ? 0.16 : 0.6 }] },
      variables: { fill: roleToken('surface'), radius: 'radius/card' },
    }
  const looksLike =
    p.look === 'playful'
      ? { effects: { Border: { color: p.palette.text, amount: 2 } }, shadows: [{ color: p.palette.text, amount: 0, x: 4, y: 4 }] }
      : p.look === 'tactile'
        ? { shadows: [{ color: '#000000', amount: 2, x: 0, y: 1, opacity: 0.1 }] }
        : /bold|warm/.test(p.look)
          ? {}
          : { effects: { Border: line } }
  return {
    graphic: { type: 'Frame' as const, name: 'Panel', ...looksLike },
    variables: { fill: roleToken('surface'), radius: 'radius/card', ...('effects' in looksLike && p.look !== 'playful' ? { 'Border.color': roleToken('line') } : {}) },
  }
}
const subjects = {
  peaks: /gunung|pendaki|hiking|\btrek|\btrail|mountain|climb|panjat|camping|kemah|outdoor|petualang|adventure|hutan|forest|national park/i,
  sea: /pantai|\blaut|beach|ocean|\bsea\b|surf|selam|diving|snorkel|pulau|island|resort|nelayan|kapal|boat|sailing/i,
  cup: /kopi|coffee|cafe|kafe|espresso|\bteh\b|\btea\b|matcha|cokelat panas/i,
  record: /musik|music|podcast|\blagu|\bsong|festival|konser|concert|\bband\b|vinyl|radio|playlist/i,
  plant: /tanaman|\bplants?\b|bunga|flower|florist|kebun|garden|petani|farm|organik|organic|skincare|herbal|\bjamu/i,
  plate: /makan|\bfood|restoran|restaurant|warung|catering|katering|bakery|\broti|\bkue\b|snack|camilan|resep|recipe|dapur|kitchen|chef|menu/i,
  house: /rumah|\bhome\b|\bhouse|villa|hotel|properti|property|real estate|apartemen|apartment|\bkost?\b|arsitek|architect|interior|penginapan|homestay|sekolah|school/i,
  phone: /aplikasi|\bapps?\b|mobile|dompet|wallet|pembayaran|payment/i,
} as const
export type Subject = keyof typeof subjects | 'product'
// A tool shows itself, anything else shows its object or its place.
const subjectOf = (brief: string, kind: ScreenKind, look: LookId): Subject =>
  kind === 'dashboard'
    ? 'product'
    : ((Object.keys(subjects) as (keyof typeof subjects)[]).find((k) => subjects[k].test(brief.replace(/home ?page|landing page/gi, ''))) ??
      (/quiet|technical|tactile/.test(look) ? 'product' : 'house'))
// What lies behind glass: the colours of the plan, kept close enough to the
// ground that text on the glass stays readable everywhere.
export function backdrop(p: Plan) {
  const deep = p.ground === 'dark'
  const ground = toLCH(p.palette.ground)
  const at = (h: number, c: number, by: number) =>
    toHex({ l: deep ? ground.l + by : Math.max(0.78, ground.l - by), c: Math.min(deep ? 0.1 : 0.11, c), h })
  const [main, second] = [toLCH(p.palette.accent), toLCH(p.palette.second)]
  // Yellow and green turn to mud in the dark, so another hue of the plan leads.
  const clean = (v: LCH) => v.c > 0.05 && (v.h < 35 || v.h > 145)
  const lead = !deep || clean(main) ? main : clean(second) ? second : { l: 0, c: 0.07, h: 235 }
  // The neighbour of a blue is a green blue, never the usual purple.
  const beside = !deep ? second : { ...lead, h: (lead.h + (lead.h > 215 && lead.h < 305 ? 320 : 40)) % 360 }
  const next = deep && !clean(beside) ? { ...beside, h: (lead.h + 320) % 360 } : beside
  const stops = [
    { color: at(lead.h, lead.c, 0.2), at: 0 },
    { color: deep ? at(lead.h, lead.c * 0.4, 0.05) : p.palette['accent-soft'], at: 0.5 },
    { color: at(next.h, next.c, deep ? 0.15 : 0.18), at: 1 },
  ]
  return { graphic: { fills: [{ type: 'Linear' as const, color: stops[0].color, angle: 135, stops }] } }
}
// A finished picture from plain shapes. Agents without an image tool leave a
// grey box otherwise, and this is the part people see first.
export function picture(p: Plan) {
  const [w, h] = p.mobile ? [350, 280] : [640, 560]
  const c = p.palette
  const shift = (hex: string, by: number) => {
    const v = toLCH(hex)
    return toHex({ ...v, l: Math.min(0.97, Math.max(0.1, v.l + by)) })
  }
  const at = (name: string, type: 'Ellipse' | 'Rectangle' | 'Frame', box: number[], fill: string, more: Partial<Graphic> = {}) => ({
    parentRef: 'picture',
    x: Math.round(box[0] * w), y: Math.round(box[1] * h),
    // Heights follow the width, so circles stay round.
    w: Math.round(box[2] * w), h: Math.round(box[3] * w),
    graphic: { type, name, fill, ...more },
  })
  const root = (fill: string, more: Partial<Graphic> = {}) => ({
    ref: 'picture', x: 0, y: 0, w, h, selectAsUnit: true,
    graphic: { type: 'Frame' as const, name: 'Picture', fill, clip: true, radius: p.radius.card, ...more },
    presentation: { flow: 'Freeform' as const },
  })
  const sky = (a: string, b: string): Partial<Graphic> => ({
    noFill: true, fills: [{ type: 'Linear', color: a, angle: 180, stops: [{ color: a, at: 0 }, { color: b, at: 1 }] }],
  })
  // A square on its corner is a mountain, a roof or a tree. Its tip is at x, y.
  const peak = (name: string, x: number, y: number, side: number, fill: string) =>
    at(name, 'Rectangle', [x - side / 2, y + (0.2071 * side * w) / h, side, side], fill, { rotation: 45 })
  const pale = shift(c.second, 0.2),
    deep = shift(c.accent, p.ground === 'dark' ? -0.3 : -0.12),
    soft = shift(c.accent, 0.14),
    shade = shift(c.second, -0.14)
  const light = toLCH(c.ground).l > 0.5 ? c.ground : c.text,
    dark = light === c.ground ? c.text : c.ground
  // The sea takes the bluest colour there is.
  const blue = (hex: string) => Math.abs(toLCH(hex).h - 230) < 55
  const water = !blue(c.accent) && blue(c.second) ? shift(c.second, -0.24) : c.accent
  const leaf = (name: string, x: number, y: number, turn: number, fill: string) =>
    at(name, 'Ellipse', [x, y, 0.13, 0.32], fill, { rotation: turn })
  const drawings: Record<Exclude<Subject, 'product'>, () => ReturnType<typeof at>[]> = {
    peaks: () => [
      at('Sun', 'Ellipse', [0.6, 0.12, 0.2, 0.2], light),
      peak('Far mountain left', 0.12, 0.34, 0.5, shade),
      peak('Far mountain right', 0.86, 0.38, 0.5, shade),
      peak('Mountain', 0.46, 0.2, 0.7, deep),
      peak('Snow', 0.46, 0.2, 0.16, light),
      peak('Low mountain', 0.14, 0.5, 0.36, shift(c.accent, 0.05)),
      at('Hill', 'Ellipse', [-0.3, 0.68, 1.1, 0.7], c.accent),
      peak('Tent', 0.7, 0.6, 0.22, light),
      peak('Tent door', 0.7, 0.69, 0.11, dark),
      at('Near hill', 'Ellipse', [0.24, 0.77, 1.1, 0.7], soft),
    ],
    sea: () => [
      at('Sun', 'Ellipse', [0.34, 0.2, 0.32, 0.32], light),
      peak('Island', 0.84, 0.42, 0.34, shade),
      at('Sea', 'Rectangle', [0, 0.58, 1, 0.5], water),
      ...[0.3, 0.22, 0.14, 0.24].map((v, k) => at('Reflection ' + (k + 1), 'Rectangle', [0.5 - v / 2, 0.63 + k * 0.055, v, 0.014], light, { radius: 6 })),
      at('Wave', 'Ellipse', [-0.2, 0.86, 0.9, 0.4], shift(water, 0.1)),
      at('Sand', 'Ellipse', [0.2, 0.92, 1.1, 0.5], pale),
      at('Board', 'Ellipse', [0.74, 0.6, 0.07, 0.34], light, { rotation: 12 }),
    ],
    cup: () => [
      at('Window', 'Ellipse', [0.17, 0.1, 0.66, 0.66], pale),
      at('Table', 'Rectangle', [0, 0.78, 1, 0.3], shade),
      ...[0.38, 0.47, 0.56].map((x, k) => at('Steam ' + (k + 1), 'Rectangle', [x, 0.2 + (k % 2) * 0.04, 0.022, 0.13], light, { radius: 10, rotation: 8 - k * 8 })),
      at('Handle', 'Ellipse', [0.61, 0.46, 0.2, 0.2], c.accent),
      at('Handle opening', 'Ellipse', [0.655, 0.511, 0.11, 0.11], pale),
      at('Saucer', 'Ellipse', [0.17, 0.77, 0.64, 0.085], light),
      at('Cup', 'Rectangle', [0.27, 0.42, 0.42, 0.34], c.accent, { radiusTL: 6, radiusTR: 6, radiusBL: Math.round(w * 0.17), radiusBR: Math.round(w * 0.17) }),
      at('Rim', 'Ellipse', [0.27, 0.385, 0.42, 0.07], light),
      at('Coffee', 'Ellipse', [0.29, 0.394, 0.38, 0.052], dark),
    ],
    plate: () => [
      at('Cloth', 'Rectangle', [0.08, 0.08, 0.84, 0.72], pale, { rotation: -6 }),
      at('Plate', 'Ellipse', [0.2, 0.12, 0.6, 0.6], light),
      at('Plate middle', 'Ellipse', [0.27, 0.2, 0.46, 0.46], shift(light, -0.05)),
      at('Rice', 'Ellipse', [0.31, 0.27, 0.24, 0.24], c.surface),
      at('Main', 'Ellipse', [0.45, 0.4, 0.23, 0.19], c.accent, { rotation: -18 }),
      ...[[0.52, 0.26], [0.6, 0.31], [0.55, 0.36]].map(([x, y], k) => at('Slice ' + (k + 1), 'Ellipse', [x, y, 0.09, 0.09], k % 2 ? soft : shade)),
      at('Leaf', 'Ellipse', [0.36, 0.58, 0.14, 0.05], deep, { rotation: 24 }),
      at('Fork', 'Rectangle', [0.1, 0.22, 0.022, 0.46], dark, { radius: 8 }),
      at('Knife', 'Rectangle', [0.87, 0.22, 0.026, 0.46], dark, { radius: 8 }),
    ],
    plant: () => [
      at('Sun', 'Ellipse', [0.2, 0.08, 0.6, 0.6], pale),
      at('Floor', 'Rectangle', [0, 0.84, 1, 0.2], shade),
      at('Stem', 'Rectangle', [0.492, 0.3, 0.016, 0.38], deep),
      leaf('Leaf 1', 0.435, 0.06, 0, c.accent), leaf('Leaf 2', 0.3, 0.17, -42, soft), leaf('Leaf 3', 0.57, 0.17, 42, deep),
      leaf('Leaf 4', 0.26, 0.36, -68, c.accent), leaf('Leaf 5', 0.61, 0.36, 68, soft),
      at('Pot', 'Rectangle', [0.35, 0.68, 0.3, 0.22], light, { radiusBL: 28, radiusBR: 28 }),
      at('Pot rim', 'Rectangle', [0.33, 0.64, 0.34, 0.055], dark, { radius: 4 }),
    ],
    house: () => [
      at('Sun', 'Ellipse', [0.68, 0.1, 0.2, 0.2], light),
      at('Tree crown', 'Ellipse', [0.02, 0.34, 0.26, 0.3], deep),
      at('Tree trunk', 'Rectangle', [0.14, 0.62, 0.02, 0.24], dark),
      peak('Roof', 0.52, 0.11, 0.42, dark),
      at('Wall', 'Rectangle', [0.26, 0.45, 0.52, 0.4], c.accent),
      ...[0.31, 0.46, 0.62].map((x, k) => at('Window ' + (k + 1), 'Rectangle', [x, 0.52, 0.11, 0.1], light)),
      at('Door', 'Rectangle', [0.46, 0.7, 0.11, 0.18], light),
      at('Wide window', 'Rectangle', [0.62, 0.7, 0.11, 0.1], light),
      at('Garden', 'Ellipse', [-0.1, 0.87, 1.2, 0.3], shade),
    ],
    record: () => [
      at('Sleeve', 'Rectangle', [0.08, 0.14, 0.56, 0.6], c.accent, { radius: 6, rotation: -5 }),
      at('Sleeve stripe', 'Rectangle', [0.13, 0.24, 0.24, 0.05], light, { rotation: -5 }),
      at('Record', 'Ellipse', [0.3, 0.13, 0.64, 0.64], dark),
      at('Groove outside', 'Ellipse', [0.35, 0.187, 0.54, 0.54], shift(dark, 0.07)),
      at('Groove middle', 'Ellipse', [0.4, 0.244, 0.44, 0.44], dark),
      at('Groove inside', 'Ellipse', [0.45, 0.301, 0.34, 0.34], shift(dark, 0.07)),
      at('Label', 'Ellipse', [0.52, 0.381, 0.2, 0.2], c.accent),
      at('Hole', 'Ellipse', [0.605, 0.478, 0.03, 0.03], light),
      at('Arm', 'Rectangle', [0.86, 0.06, 0.02, 0.44], light, { radius: 6, rotation: 22 }),
    ],
    phone: () => [
      at('Circle', 'Ellipse', [0.12, 0.08, 0.76, 0.76], pale),
      at('Phone', 'Rectangle', [0.3, 0.1, 0.4, 0.82], dark, { radius: 36 }),
      at('Screen', 'Rectangle', [0.318, 0.12, 0.364, 0.82], c.surface, { radius: 28 }),
      at('Title', 'Rectangle', [0.35, 0.2, 0.15, 0.024], c.text, { radius: 6 }),
      at('Main card', 'Rectangle', [0.35, 0.27, 0.3, 0.19], c.accent, { radius: 18 }),
      at('Card value', 'Rectangle', [0.375, 0.42, 0.13, 0.03], c['on-accent'], { radius: 6 }),
      ...[0, 1, 2].flatMap((k) => [
        at('Row picture ' + (k + 1), 'Ellipse', [0.35, 0.54 + k * 0.1, 0.055, 0.055], k ? c.line : c.second),
        at('Row text ' + (k + 1), 'Rectangle', [0.425, 0.562 + k * 0.1, 0.2 - k * 0.03, 0.016], c.muted, { radius: 6 }),
      ]),
    ],
  }
  if (p.subject !== 'product') return [root(c.second, sky(shift(c.second, 0.12), c.second)), ...drawings[p.subject]()]
  const bars = [0.1, 0.16, 0.13, 0.22, 0.19, 0.3]
  return [
    root(c.second, sky(c.second, shift(c.second, -0.14))),
    at('Card', 'Rectangle', [0.12, 0.14, 0.88, 0.76], c.surface, { radius: Math.max(p.radius.card, p.look === 'technical' ? 0 : 12), shadows: [{ color: '#000000', amount: 40, x: 0, y: 16, opacity: 0.18 }] }),
    at('Title line', 'Rectangle', [0.18, 0.23, 0.2, 0.022], c.text, { radius: 4 }),
    at('Text line', 'Rectangle', [0.18, 0.29, 0.3, 0.014], c.line, { radius: 4 }),
    ...bars.map((v, k) => at('Bar ' + (k + 1), 'Rectangle', [0.18 + k * 0.125, 0.86 - (v * w) / h, 0.085, v], k === bars.length - 1 ? c.accent : c.line, { radius: Math.min(8, p.radius.control) })),
  ]
}
export const motionGuide =
  'Motion: animate only to show where something came from, to confirm an action or to make a change easy to follow. ' +
  'Define --ease-out: cubic-bezier(0.23,1,0.32,1); --ease-in-out: cubic-bezier(0.77,0,0.175,1); --ease-drawer: cubic-bezier(0.32,0.72,0,1); on :root. ' +
  'Entering and leaving use --ease-out, movement on screen uses --ease-in-out, colour changes use ease. Never ease-in. ' +
  'Durations: press 120-160ms, menus and tooltips 150-200ms, dialogs and drawers 200-400ms, leaving a little faster than entering. ' +
  'Animate transform and opacity only and name the properties, never transition: all. ' +
  'Every button gets transform: scale(0.97) on :active. Menus grow from their trigger with transform-origin, from scale(0.96) and opacity 0, never from scale(0). ' +
  'Groups of up to eight items may enter 40ms apart, once, on the first view. Nothing that is opened with the keyboard animates. ' +
  'Put hover movement inside @media (hover:hover) and (pointer:fine). Under prefers-reduced-motion keep the fades and drop the movement. ' +
  'Use tabular-nums for figures that change.'

// Things that are a habit when nobody asked and a theme when somebody did.
const asks = {
  glass: /(tema|gaya|style|theme)\b[^.,;]{0,20}\bgla?ss\w*|glass\s?morph\w*|glassy|liquid glass|frosted|\bblur\w*|\bglass\w* (look|style|effect|theme|ui|panel|card|navbar|design)|(tema|gaya|style|nuansa|model|efek|tampilan|kesan|ala) (kaca|gla?ss\w*)|kaca buram|tembus pandang/i,
  gradient: /gradien\w*|gradasi|aurora|rainbow|pelangi/i,
  glow: /\bglow\w*|\bneon|cyberpunk|synthwave|vaporwave|berpendar/i,
  shadow: /neumorph\w*|claymorph\w*|soft shadow|bayangan lembut/i,
  terminal: /terminal|\bcli\b|command line|monospace|hacker|baris perintah/i,
  grid: /blueprint|graph paper|dot grid|grid background|background grid|kertas (grafik|milimeter)|latar kotak/i,
  pill: /\bpills?\b|kapsul|capsule|badge/i,
  cards: /bento|(three|3|tiga) (cards|kartu)|feature cards|kartu fitur/i,
} as const
export type Wish = keyof typeof asks
export const wishes = Object.keys(asks) as Wish[]
const refusal = /\b(no|not|without|avoid|never|don'?t|jangan|tanpa|hindari|bukan|tidak)\b[^.,;:]{0,24}$/i
export const wishesOf = (brief: string): Wish[] =>
  wishes.filter((w) => {
    const hit = asks[w].exec(brief)
    return !!hit && !refusal.test(brief.slice(0, hit.index))
  })
// The habits that give a generated design away. Built on antislop by Miqdad
// Badjuber (MIT), see NOTICE. slop.ts looks for them at the end.
export const habits = (asked: Wish[] = []) => {
  const list = (name: string, parts: [words: string, wish?: Wish][]) =>
    name + ': ' + parts.filter(([, w]) => !w || !asked.includes(w)).map(([v]) => v).join(', ') + '.'
  return (
    'These are what a model draws when nobody decided. Each is wrong here unless the brief asks for it.\n' +
    [
      list('Colour', [
        ['blue to purple or rainbow gradients', 'gradient'], ['blurred balls of light', asked.includes('glass') ? 'glass' : 'gradient'], ['glow', 'glow'],
        ['frosted glass on more than two layers', 'glass'], ['a grid or dots behind the content', 'grid'], ['the accent on more than the main button and the current item'],
      ]),
      list('Ornament', [
        ['a pill or small label above a headline', 'pill'], ['widely spaced capitals'], ['coloured dots without a state'], ['a coloured stripe on the left of cards'],
        ['arrows on buttons'], ['headings in monospace and fake terminal windows', 'terminal'], ['icons of sparkles, wands, robots, rockets or lightning'],
      ]),
      list('Layout', [
        ['three equal cards with an icon each', 'cards'], ['a mosaic of boxes', 'cards'], ['every heading centred'], ['"how it works" in three steps when it takes two or five'],
        ['a row of client logos'], ['three plans with the middle one marked'], ['four footer columns'],
      ]),
      list('Words', [['seamless'], ['effortless'], ['powerful'], ['unlock'], ['elevate'], ['all in one'], ['headings such as "Features" or "Why choose us"']]),
    ].join('\n') +
    '\nLeaving them out is half of it. Put something of this product in their place: its object, its place, its way of talking.'
  )
}
// How to do well what the brief asks for by name.
const recipes: Partial<Record<Wish, string>> = {
  glass:
    'Glass is the theme here, so use it for the bar, the panels and whatever floats, all made the same way. It needs something behind it to be seen: one large picture, or the backdrop below over the whole first view. ' +
    'Never put glass on a flat colour or glass on glass. Text on it is color/text, never lighter, and long text gets a solid panel. The panel under Build is ready to use.',
  gradient: 'The gradient is a choice here. Build it from color/accent and color/second or the colours in the brief, use it in one or two large places, and keep text on a flat colour.',
  glow: 'Light is part of the theme. Let one or two things shine, the headline or the main button, and keep all else matt so it shows.',
  terminal: 'Show real commands of this product with their real output, and keep running text in font/body.',
}
const line = (name: string, t: TypeStep, token = '') =>
  name + ': size ' + t.size + ', weight ' + t.weight + ', leading ' + t.leading + ', tracking ' + t.tracking + ', font/' + t.font + token
// What an agent reads before it draws. Exact numbers, so nothing is left to taste.
export function briefing(p: Plan, { bound = true, screens = [] as string[] } = {}) {
  const look = looks[p.look]
  const c = p.palette
  const { control, card } = p.radius
  const wanted = p.asked.flatMap((w) => (recipes[w] ? recipes[w] + (w === 'glass' ? '\nBackdrop, sent with update_elements and the id of the artboard: ' + JSON.stringify(backdrop(p)) : '') : []))
  const room = (part: (typeof spaceParts)[number]) => p.space[part] + (bound ? ' (' + spaceToken(p, part) + ')' : '')
  return [
    '# Design plan',
    'Look: ' + look.name + '. ' + look.feel + ' Colours of ' + p.scene + ', ' + p.ground + ' ground.\nWhat the brief asks for wins over this plan.',
    '## Colours' + (bound ? ' (tokens, connect them with "variables")' : ''),
    [
      'color/ground ' + c.ground + ' is the artboard.',
      'color/surface ' + c.surface + ' is for panels and fields, with color/line ' + c.line + ' for 1px lines.',
      'color/text ' + c.text + ' is for headings and values, color/muted ' + c.muted + ' for supporting text. Do not make text lighter than that.',
      'color/accent ' + c.accent + ' is for the one main button of a section and the current item. Text on it is color/on-accent ' + c['on-accent'] + '.',
      'color/accent-soft ' + c['accent-soft'] + ' is a quiet ground for one highlighted part. color/second ' + c.second + ' is for pictures, charts and one band, not for text.',
    ].join('\n'),
    '## Type' + (bound ? ' (font/ is for "family", size/ for "size")' : ''),
    'font/display is ' + p.fonts.display + ', font/body is ' + p.fonts.body + '. Use these six steps and no other size.\n' +
      steps.map((s) => line(s, p.type[s], bound ? ', ' + sizeToken(p, s) : '')).join('\n') +
      '\nOnly one display per screen. Running text stays under ' + Math.round(p.type.body.size * 38) + ' wide.',
    '## Space and shape' + (bound ? ' (space/ is for gap, rowGap, px, py and single sides, radius/ for "radius")' : ''),
    'Page edge ' + room('edge') + ', between sections ' + room('section') + ', between items ' + room('gap') + ', inside cards ' + room('card') +
      ', table and list rows ' + p.space.row + '. Closely related text sits 8 to 12 apart. Everything else is a multiple of 4.\n' +
      'Corners: ' + control + (bound ? ' (radius/control)' : '') + ' on buttons and fields, ' + card + (bound ? ' (radius/card)' : '') + ' on cards and pictures. Something inside a rounded card gets a smaller corner than the card.\n' +
      'Buttons are ' + (p.mobile ? 52 : 48) + ' high with 20 at the sides and the label in the middle. A second button has no fill and a 1px line.\n' +
      'Surfaces: ' + (p.asked.includes('glass') ? 'Frosted glass, see Asked for.' : look.surface),
    '## Layout' + (screens.length ? ' for ' + screens.join(', ') : ''),
    (p.mobile ? 'Artboard 390 wide, at least 844 high.' : 'Artboard 1440 wide, at least 900 high.') +
      ' From top to bottom:\n' + p.layout.map((v, k) => k + 1 + '. ' + v).join('\n') +
      '\nAdapt this to the brief: drop what it does not need and rename every part after what it holds. A part without content of its own is left out.',
    '## Make it memorable',
    'Spend the boldness in one place and keep the rest calm. Here: ' + p.signature + '.\nAvoid ' + (p.asked.length ? look.avoid.split(', ').filter((v) => !wishesOf(v).some((w) => p.asked.includes(w)) && !(p.asked.includes('glass') && /glass/.test(v))).join(', ') : look.avoid) + '.',
    ...(wanted.length ? ['## Asked for', wanted.join('\n')] : []),
    '## Do not',
    habits(p.asked),
    '## Words',
    'Write for this exact product: real names, prices, dates and places in the language of the brief. A headline has three to eight words and says what the visitor gets. A button names its action, "Choose a roast" and not "Get started". No lorem ipsum, no emoji, no exclamation marks, no long dashes. Sample products, prices and rows may fill a screen, and you tell the user which ones you made up. Numbers of customers, ratings, reviews, client names and certificates come from the brief or stay out.',
    '## Build',
    'Make the artboard, then one update_elements call per section. Parent first with ref, children with parentRef. Flex frames everywhere: Fill for children that share the width, Hug for text height and buttons. align counts a grid of nine: 3 is middle left, 4 the centre, 5 middle right. Text columns beside each other use align 0, so they start at one height. A child with width Fill needs a parent whose width is Fill or Fixed, never Hug. The rows of a table, its head included, share align 3, the same px and the same gap, and each column has the same Fixed width in all rows. A header is {"flow":"Flex","align":3,"distribute":true}, which sends its parts to both edges. A line between parts is a Rectangle of height 1 in color/line. This finished part shows the structure:\n' +
      JSON.stringify(example(p, bound)) +
      '\n\nA panel or card is ' + JSON.stringify(bound ? panel(p) : { graphic: { ...panel(p).graphic, fill: c.surface, radius: card } }) + '.' +
      '\n\nPictures: when the file has no fitting image, draw one. A flat or grey box is not a picture. Below is a finished one of ' + (p.mobile ? '350 x 280' : '640 x 560') +
      '. Send it with x, y, parentFrame or parentRef set for its place, then change it until it shows this product. Use it once. Any other picture shows another thing people would recognise, from eight or more shapes, not loose circles and blocks.\n' +
      JSON.stringify(picture(p)),
    '## Finish',
    'Take a screenshot, then call finish_artboard. It checks contrast, overlaps, spacing and words, and lists what to repair.',
  ].join('\n\n')
}
export const settled = ({ look, ground }: Plan): Settled => ({ look, ground })
