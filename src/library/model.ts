import type { FileKind, Item } from '../work/model'

// What Hyperflow brings along for every file. Notes: notes/library.md.

// A file somebody can start from. The content is plain items, as edit_file takes them.
export type Template = {
  // Letters, numbers and -, the same as the name of its file.
  id: string
  kind: FileKind
  title: string
  // One sentence: what it is for.
  about: string
  group: string
  tags: string[]
  // The language it is written in.
  language?: 'en' | 'id'
  items: Item[]
  // Only a piece of a file: what it is called, the items that make it, and whether it is a whole
  // page of a document or its first one.
  piece?: { word: string; take: string[]; page?: boolean; first?: boolean }
  // Only a picture or a sound somebody added.
  asset?: { type: 'picture' | 'sound'; file: string; mime: string; width?: number; height?: number; seconds?: number; wave?: string }
}
// What it looks like is a file under public/library/templates, named by its id. `look` changes with the template.
export type TemplateCard = Omit<Template, 'items'> & { parts?: number; look?: string }

// A sound, a loop or a graphic. The bytes are static files under public/library, so
// showing and using them costs the server nothing.
export type Asset = {
  id: string
  type: 'sound' | 'music' | 'graphic'
  title: string
  group: string
  tags: string[]
  // Address below /library/, such as sounds/click-soft.mp3. A whole address for one's own.
  file: string
  // Only for one's own. The others are SVG and MP3.
  mime?: string
  seconds?: number
  // How music feels: Calm, Bright, Focus…
  mood?: string
  // Beats per minute, for loops.
  bpm?: number
  // Which source below it came from.
  source: string
  width?: number
  height?: number
  colors?: string[]
  // 48 peak levels encoded as single base-36 digits.
  wave?: string
}
export type Source = { id: string; name: string; by: string; url: string; licence: string; licenceUrl: string }

export type Shelf = 'graphics' | 'sounds'
export type AssetGroup = { name: string; count: number }
export type AssetIndex = { version: string; sources: Source[]; shelves: Record<Shelf, { file: string; groups: AssetGroup[] }> }
