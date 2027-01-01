export const kinds = [
  'Document',
  'Note',
  'PRD',
  'Brand kit',
  'Design tokens',
  'Wireframe',
  'Campaign',
  'Motion brief',
  'Image',
  'Logo',
] as const
export type Kind = (typeof kinds)[number]
export type Revision = {
  id: string
  body: string
  created: number
  source: string
  vector?: boolean
  url?: string
  file?: string
  refs?: string[]
}
export type Asset = {
  unlisted?: boolean
  id: string
  title: string
  kind: Kind
  tags: string
  folder: string
  deleted: boolean
  approved?: string
  versions: Revision[]
}
export type Paint = {
  type: 'Solid' | 'Linear' | 'Radial' | 'Conic'
  color: string
  opacity?: number
  angle?: number
  stops?: { color: string; opacity?: number; at: number }[]
}
// Shadows keep the effect names. Amount is the blur radius.
export type Shade = {
  color: string
  amount: number
  x?: number
  y?: number
  spread?: number
  opacity?: number
  inset?: boolean
}
// How part of a text differs from the rest of its layer. See rich-text.ts.
export type SpanLook = {
  weight?: number
  italic?: boolean
  decoration?: 'underline' | 'strike' | 'none'
  fill?: string
  fillOpacity?: number
  size?: number
  family?: string
  tracking?: number
  leading?: number
}
export type Span = SpanLook & {
  start: number
  end: number
  // Property name to variable id, as on a layer.
  tokens?: Record<string, string>
}
export type Graphic = {
  // Extra fills above the solid fill, topmost first.
  fills?: Paint[]
  noFill?: boolean
  shadows?: Shade[]
  radiusTL?: number
  radiusTR?: number
  radiusBR?: number
  radiusBL?: number
  backdropBlur?: number
  fillOpacity?: number
  type: 'Frame' | 'Text' | 'Rectangle' | 'Ellipse' | 'Shader'
  name: string
  fill: string
  content: string
  size: number
  radius: number
  effects?: Partial<
    Record<
      'Border' | 'Outline' | 'Shadow' | 'Filters',
      Shade
    >
  >
  tracking?: number
  leading?: number
  textAlign?: 'left' | 'center' | 'right' | 'justify'
  vertical?: 'start' | 'center' | 'end'
  background?: string
  mask?: 'circle' | 'diamond'
  clip?: boolean
  family?: string
  weight: number
  italic?: boolean
  decoration?: 'underline' | 'strike'
  spans?: Span[]
  opacity: number
  rotation: number
}
export type Sizing = {
  mode?: 'Fixed' | 'Relative' | 'Hug' | 'Fill' | 'Auto' | 'Calculate'
  percent?: number
  offset?: number
  min?: number
  max?: number
}
export type TokenKind =
  'Colors' | 'Dimensions' | 'Numbers' | 'Font family' | 'Font weight'
export type Token = {
  id: string
  name: string
  kind: TokenKind
  // Always the resolved value, also for a variable that points to another.
  value: string
  alias?: string
  // What it is in each theme, when it is not the same in all of them. Value and
  // alias above are always the ones of the theme in use.
  modes?: Record<string, { value: string; alias?: string }>
  // The set it is kept in, such as Core.
  set?: string
}
// Themes of one group are alternatives, such as Light and Dark. One of them is on.
export type Theme = { id: string; name: string; group?: string; on?: boolean }
export type VariantStyle = {
  // Values of the base that this variant removes, such as graphic.background.
  unset?: string[]
  tokens?: Record<string, string>
  graphic?: Partial<Graphic>
  presentation?: Placement['presentation']
  w?: number
  h?: number
  hidden?: boolean
}
export type VariantAxis = {
  id: string
  name: string
  values: { id: string; name: string; edits: Record<string, VariantStyle> }[]
}
export type Placement = {
  // Property name to variable id. See tokens.ts.
  tokens?: Record<string, string>
  // This layer and what is in it are shown in another theme than the file.
  theme?: string
  variants?: VariantAxis[]
  variantBase?: Record<string, VariantStyle>
  choices?: Record<string, string>
  detached?: boolean
  autoContainer?: boolean
  selectAsUnit?: boolean
  hideLabel?: boolean
  parentFrame?: string
  explicitParent?: boolean
  presentation?: {
    width?: Sizing
    height?: Sizing
    horizontal?: 'both' | 'scale'
    vertical?: 'both' | 'scale'
    flow?: 'Freeform' | 'Flex' | 'Grid' | 'Block'
    distribute?: boolean
    column?: boolean
    gap?: number
    rowGap?: number
    align?: number
    px?: number
    py?: number
    pt?: number
    pr?: number
    pb?: number
    pl?: number
    wrap?: boolean
    // Keeps its own place inside a frame that arranges its layers.
    absolute?: boolean
    blend?: (typeof import('./paint').blends)[number]
    mx?: number
    my?: number
    ratio?: boolean
    flipX?: boolean
    flipY?: boolean
    angle?: number
    alpha?: number
    tint?: string
    stroke?: number
    anchorX?: number
    anchorY?: number
  }
  graphic?: Graphic
  hidden?: boolean
  instanceOf?: string
  sourceLayer?: string
  component?: boolean
  id: string
  asset: string
  x: number
  y: number
  w: number
  h: number
  group?: string
  pin?: string
  locked?: boolean
}
export type CommentFile = { id: string; name: string; image?: boolean }
export type CommentMessage = {
  body: string
  author?: string
  created?: number
  files?: CommentFile[]
  reactions?: Record<string, string[]>
  mentions?: string[]
}
export type Thread = CommentMessage & {
  id?: string
  x: number
  y: number
  resolved?: boolean
  replies?: CommentMessage[]
}
export type Board = {
  estimated?: boolean
  mode?: 'canvas' | 'paper'
  background?: string
  // Attached from the project while a page is open. Never stored on the page.
  tokens?: Token[]
  themes?: Theme[]
  components?: Graphic[]
  comments?: Thread[]
  id: string
  name: string
  items: Placement[]
  x: number
  y: number
  zoom: number
}
export type Project = {
  // Without one it is a design.
  kind?: import('../work/model').FileKind
  // What the first plan of this file settled on, so later screens match it.
  planned?: import('./taste').Settled
  // What the briefs asked for by name, such as glass. It is never a mistake then.
  asked?: import('./taste').Wish[]
  // The frame that greets a new account. It is not work anyone did here.
  greeting?: string
  tokens?: Token[]
  themes?: Theme[]
  thumbnailLayers?: string[]
  thumbnail?: string
  public?: boolean
  viewers?: string[]
  org?: string
  folder?: string
  pinned?: boolean
  id: string
  name: string
  version: number
  updated: number
  archived: boolean
  context: string
  assets: Asset[]
  boards: Board[]
  events: { at: number; text: string }[]
}
export type Summary = Pick<
  Project,
  'kind' | 'id' | 'name' | 'updated' | 'archived' | 'version'
> & {
  org?: string
  public?: boolean
  thumbnail?: string
  activity?: string
  // Whether the file has anything to show on its card.
  drawn?: boolean
  // Where its picture is, when it is not drawn here.
  look?: string
  count: number
  folder?: string
  pinned?: boolean
  cover?: string
  // Which version of the brand of its project it wears.
  brand?: string
  // Its place among the tabs of its project.
  place?: number
}
export type Grant = {
  id: string
  name: string
  project: string
  writeAccess: number
  expires: number
  revoked: number
  used?: number
  // Through the browser, without a key.
  signedIn?: number
  // It comes from this computer with the key of the app.
  program?: number
  // What the program calls itself.
  app?: string | null
}
export type Profile = { photo: string }
export const tours = ['files', 'canvas'] as const
export type Tour = (typeof tours)[number]
export type Account = {
  profile?: Profile
  theme?: { at: number; value: 'Light' | 'System' | 'Dark' }
  // What the person calls their own workspace.
  workspace?: string
  // The pages a new account has not been shown around yet.
  tours: Tour[]
  organizations: string[]
  members: { org: string; email: string; name: string }[]
  orgFolders: { org: string; name: string }[]
  user: { name: string; email: string }
  folders: string[]
  blankTabs?: Summary[]
  projects: Summary[]
  shared?: {id:string;name:string;owner:string;updated:number}[]

  grants: Grant[]
  admin: boolean
}
export const homeOf = (a: Pick<Account, 'user' | 'workspace'>) =>
  a.workspace || a.user.name + '’s workspace'
// Long pages on a phone pass 8000 px, so frames have plenty of room.
export const minSize = 1
export const maxSize = 20000
export const maxLayers = 10000
export const minZoom = 0.02
export const maxZoom = 64
// Steps for the zoom keys: halves and doubles, so 100% is always one of them.
const steps = [0.02, 0.03, 0.06, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32, 64]
export const nextZoom = (now: number, way: 1 | -1) => (way > 0 ? steps.find((v) => v > now * 1.01) : [...steps].reverse().find((v) => v < now * 0.99)) ?? now
export const templates: Partial<Record<Kind, string>> = {
  PRD: '# Product requirements\n\n## Problem\n\n## Audience\n\n## Goals and non-goals\n\n## User journeys\n\n## Acceptance criteria\n\n## Risks',
  'Brand kit':
    '# Brand identity\n\n## Promise\n\n## Voice\n\n## Typography\n\n## Colors\n\n## Logo usage',
  'Design tokens': JSON.stringify(
    {
      background: '#ffffff',
      text: '#17171c',
      accent: '#f52d86',
      font: 'Inter',
      radius: 12,
    },
    null,
    2,
  ),
  Wireframe:
    '# Screen brief\n\n## Primary action\n\n## Layout\n\n## Components\n\n## Empty and error states',
  Campaign:
    '# Campaign\n\n## Audience\n\n## Hook\n\n## Message\n\n## Call to action',
  'Motion brief':
    '# Motion brief\n\n## Storyboard\n\n## Timing\n\n## Transitions\n\n## Reduced motion',
}
export const isImage = (kind: string) => kind === 'Image' || kind === 'Logo'
export const latest = (a: Asset) => a.versions[a.versions.length - 1]
export const fileUrl = (id: string) => /^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+=*$/.test(id) ? id : '/api/file/' + id
export function publicPicture(value?: string) {
  if (!value || value.length > 2048 || !URL.canParse(value)) return
  const u = new URL(value)
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !/\.[a-z]{2,}$/.test(u.hostname) || /\.(local|localhost|internal|home|lan)$/.test(u.hostname)) return
  return u.href
}
export function tokens(body: string) {
  const data = JSON.parse(body)
  if (
    !data ||
    Array.isArray(data) ||
    typeof data !== 'object' ||
    !Object.keys(data).length ||
    !Object.values(data).every(
      (v) => typeof v === 'string' || typeof v === 'number',
    )
  )
    throw Error('Use a JSON object with text or numeric values.')
  const keys = Object.keys(data)
  if (
    keys.length > 120 ||
    keys.some(
      (k) =>
        !/^[-a-zA-Z0-9_.]{1,80}$/.test(k) ||
        ['__proto__', 'prototype', 'constructor'].includes(k),
    )
  )
    throw Error('Invalid token names.')
  for (const name of keys) {
    const seen = new Set<string>()
    let key = name
    for (;;) {
      if (seen.has(key) || !Object.hasOwn(data, key))
        throw Error('Unknown or circular token reference.')
      seen.add(key)
      const value = data[key]
      if (typeof value === 'number') {
        if (!Number.isFinite(value)) throw Error('Invalid number.')
        break
      }
      if (
        !value.trim() ||
        value.length > 300 ||
        (value.startsWith('#') &&
          !/^#([a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(value))
      )
        throw Error('Invalid token value.')
      const alias = /^\{([^{}]+)\}$/.exec(value)
      if (!alias) {
        if (/[{}]/.test(value)) throw Error('Use {token} for references.')
        break
      }
      key = alias[1]
    }
  }
  return data as Record<string, string | number>
}

// The last step of a design.
export const finished = (action: string) => action === 'Finished'
// One step of an agent in a file of the workspace.
export type Deed = { agent: string; name: string; color: string; label: string; rev: number; at: number; ids: string[] }
export type AgentSignal = {
  // What it says about itself: it thinks, asks, is done or could not go on.
  mood?: 'think' | 'type' | 'ask' | 'done' | 'oops'
  color: string
  client?: string
  access: 'All files' | 'File editor' | 'Page editor' | 'Viewer' | 'Drafts'
  expires: number
  project: string
  id: string
  name: string
  action: string
  page?: string
  at: number
  targets: Array<{ created?: boolean; id: string; x: number; y: number; w: number; h: number }>
}
