import { z } from 'zod'
import type { Edit, Item, Items, Problem, WorkKind } from './model'
import type { Cut, Fit } from './part'

// What the server and agents have to know about a kind. It runs in Node and in
// the browser, so it never touches the page.
export type Kind = {
  kind: WorkKind
  // As people read it: "Slides", "Document".
  title: string
  // One of its parts: "slide", "page", "sheet".
  part: string
  // The fields of every item type. Unknown fields are an error, so an agent hears
  // about a typing mistake at once.
  schema: Record<string, z.ZodType>
  // Which types stand at the top, and which an item type can hold.
  holds: Record<string, string[]>
  blank(): Item[]
  // A few lines that let an agent find its way without reading everything.
  outline(items: Items, part?: string): string
  // Looks at everything, or only at what was just changed.
  check(items: Items, changed?: Set<string>, ready?: boolean): Problem[]
  // All repairs at once, for a kind where one has to know of the other.
  mend?(items: Items): Edit[]
  // How to work in this kind: what the items mean, good habits, short examples.
  guide: string
  // Longer lists an agent only asks for when it needs them, by name.
  topics?: Record<string, string>
  // A short list of all fields. Without one the agent gets the schema itself.
  fields?: string
  // Plain words for the search, without marks.
  words(item: Item): string
  // Where these words, in small letters, stand in one large item, such as the cells of a sheet.
  find?(item: Item, words: string[]): { text: string; cell?: string }[] | undefined
  // A part as a picture. Without one: what the cover of the file shows.
  prepareDrawing?(items: Items): Promise<unknown> | undefined
  draw?(items: Items, part: string | undefined, tools: DrawTools): Drawing
  // Reads the format of a file, and turns a format into suggestions for another.
  look?(items: Items): Look
  borrow?(items: Items, look: Look, picture: (id: string) => string): { title: string; why: string; on?: string; edits: Edit[] }[]
  // The ids of what stands on a page of paper, for kinds whose pages come from their text.
  on?(items: Items, page: number): string[]
  // The parts that can be shown in other files, in the order of the file.
  parts?(items: Items): Part[]
  // The same part as rows, for a file that wants a table of its own.
  table?(items: Items, part: string): Table | undefined
  // Rows from another file as a table that belongs to this one from then on.
  adopt?(items: Items, table: Table, where: Where): { id: string; edits: Edit[] }
  // The edits that give a file the colors and fonts of its project.
  dress?(items: Items, brand: Brand): Edit[]
  // How parts of other files stand in this one.
  host?: Host
  // How a piece of it goes into the library, and from there into another file of this kind.
  piece?: { cut?: Cut; fit?: Fit; also?(from: Items, to: Items): Edit[] }
  // Repairs that always follow an edit, such as an order key two items share.
  settle?(items: Items, changed: Set<string>, was: Items): Edit[]
}

const person = z.object({ name: z.string().max(120), agent: z.boolean().optional() })
const said = z.object({ by: person, at: z.number(), text: z.string().max(4000) })
// Every kind can hold these two, always at the top.
export const shared: Record<string, z.ZodType> = {
  comment: z.strictObject({
    // The item it is about, and the place on it from 0 to 1.
    on: z.string().max(64).optional(),
    spot: z.tuple([z.number(), z.number()]).optional(),
    // The words it is about, for text.
    quote: z.string().max(400).optional(),
    thread: z.array(said).min(1).max(200),
    done: z.boolean().optional(),
  }),
  // A change that waits for a yes. Accepting runs the edits and drops the item.
  suggestion: z.strictObject({
    title: z.string().min(1).max(140),
    why: z.string().max(600).optional(),
    on: z.string().max(64).optional(),
    edits: z
      .array(
        z.object({
          id: z.string().max(64),
          drop: z.literal(true).optional(),
          set: z.record(z.string(), z.unknown()).optional(),
          data: z.record(z.string(), z.unknown()).optional(),
        }),
      )
      .min(1)
      .max(500),
    by: person,
    // Suggestions that were made together can be accepted together.
    group: z.string().max(64).optional(),
  }),
}

// A picture of a slide, page or sheet, made on the server or in the browser. File
// covers, look_at_file, live parts in other files and the PNG and SVG exports all
// use this one, so they never differ.
export type DrawTools = {
  // The drawing goes into a file where people can press links, such as a PDF.
  links?: boolean
  // Width of a line of text in pixels. The first time it may be wrong on the
  // server. The drawing is then made again once the font is there.
  measure(text: string, look: { family: string; size: number; weight: number; italic?: boolean; tracking?: number }): number
  // What to write in font-family and font-weight.
  font(look: { family: string; size: number; weight: number; italic?: boolean }): { family: string; weight: number }
  // The address to put in <image href>.
  picture(id: string): string | undefined
  // The drawing goes on top of these colours in another file. It has no background of
  // its own then, no room around it, and what would vanish on them gets lighter or darker.
  on?: string[]
}
// The markup starts with <svg viewBox="0 0 w h" xmlns=...> and has no width or height of
// its own. All it needs is inside. It has no foreignObject, scripts or styles that
// refer to anything outside.
export type Drawing = {
  svg: string
  w: number
  h: number
  // The size of most of its letters and of the smallest that has to be read, where the markup does not tell.
  letters?: { text: number; small: number }
  navigation?: {
    anchors: { id: string; x: number; y: number; title?: string; depth?: number }[]
    links: { id: string; url?: string; x: number; y: number; w: number; h: number }[]
  }
}

// What a file looks like, as plain data, so the look can move to another file.
export type Look = {
  kind: WorkKind
  // Each finding stands alone, because the person accepts them one by one.
  findings: { key: string; title: string; detail: string; value: unknown }[]
}

// Where a picture came from, for one that shows a part of another file: a chart of a
// sheet on a slide. `picture` keeps the last state, so it always has something to
// show. src/work asks for a new one when the other file has a newer rev.
export const looks = ['auto', 'page', 'clear'] as const
export const source = z.strictObject({
  file: z.string().max(64),
  item: z.string().max(64).optional(),
  rev: z.number().int(),
  // auto: no background, colours that can be read on what is behind it. page: on the
  // background it has in its own file. clear: no background, its own colours.
  look: z.enum(looks).optional(),
  // What was behind it when the picture was made.
  ground: z.string().max(2000).optional(),
  // Width by height, and its smallest letters as a share of its width.
  ratio: z.number().positive().optional(),
  small: z.number().positive().optional(),
})
export type Source = z.infer<typeof source>
export type Part = { id: string; name: string; hint?: string; table?: true; code?: true }
// A program comes as text in colors instead of rows.
export type Table = { title: string; head: string[]; rows: string[][]; align?: ('left' | 'center' | 'right')[]; code?: { text: string; color?: string }[] }
// The lines of a program, each in its colors.
export function linesOf(code: NonNullable<Table['code']>) {
  const lines: NonNullable<Table['code']>[] = [[]]
  for (const r of code)
    r.text.split('\n').forEach((text, i) => {
      if (i) lines.push([])
      if (text) lines.at(-1)!.push({ ...r, text })
    })
  return lines
}
// How wide the columns are to each other, by their longest words. Long texts go on in the next line.
export const shares = (t: Table) => {
  const wide = t.head.map((h, i) => Math.min(30, Math.max(4, ...[h, ...t.rows.map((r) => r[i] ?? '')].map((v) => v.length + 2)))),
    all = wide.reduce((a, b) => a + b, 0)
  return wide.map((v) => v / all)
}
// The colours and the pictures behind an item.
export type Ground = { colors: string[]; pictures: string[] }
export const groundKey = (g: Ground) => [...new Set(g.colors.map((c) => c.toLowerCase()))].sort().join(' ') + (g.pictures.length ? ' | ' + [...new Set(g.pictures)].sort().join(' ') : '')
// A drawing that is about to stand in another file. `text` is the size of most of its
// letters, `small` that of the smallest, both in units of w and h.
export type Art = { w: number; h: number; text?: number; small?: number }
// `first` puts it at the start of the file, `start` is a frame of a scene.
export type Where = { part?: string; after?: string; x?: number; y?: number; first?: boolean; start?: number }
export type Host = {
  // Puts it where it belongs, in proportion and as large as its letters allow. The
  // caller adds the picture, its source and the words that describe it.
  place(items: Items, art: Art, where: Where): { id: string; edits: Edit[] }
  // What to change when the drawing got another shape.
  fit(items: Items, item: Item, ratio: number): Record<string, unknown> | undefined
  ground(items: Items, id: string): Ground
  // Its width in points on paper, or on a slide of 13.3 inches.
  points?(items: Items, item: Item): number
  // Letters below this many points are too small.
  least?: number
}
// Colours, type and logo of the project the file is in, and what its documents look like.
export type Brand = { colors: { name: string; value: string }[]; heading?: string; body?: string; logo?: string; doc?: DocFormat }
// Paper, margins, page numbers and the look of text and headings, taken from the document `from`.
export type DocFormat = { from: string; findings: { key: string; value: unknown }[] }
// What the owner of a project wrote for agents, and what agents may do there. `by` is the
// agent that wrote the present words, where the owner allowed that.
export type Rules = { text: string; agents: boolean; suggest: boolean; by?: string; changed?: number }

// A piece of text with one look. Slides, documents and diagrams all write text as a
// list of these, so words keep their look when they move to another kind.
export const run = z.strictObject({
  text: z.string().max(100_000),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  strike: z.boolean().optional(),
  code: z.boolean().optional(),
  up: z.enum(['super', 'sub']).optional(),
  color: z.string().max(9).optional(),
  mark: z.string().max(9).optional(),
  font: z.string().max(80).optional(),
  size: z.number().min(1).max(2000).optional(),
  // Only http, https, mailto, or #<item id>.
  link: z.string().max(2000).regex(/^(https?:|mailto:|#)/).optional(),
})
export type Run = z.infer<typeof run>
