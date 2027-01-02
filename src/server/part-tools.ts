import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Project } from '../studio/model'
import { looks, type Source } from '../work/kind'
import { itemId } from '../work/model'
import { tellFormat } from '../kinds/doc/format'
import { dressFile, takeFormat } from './brand'
import { insertInput, insertion, partsIn, renew } from './living'
import { spend } from './plan'
import { checkFile } from './ready'
import { uid } from './schema'
import { Issue } from './store'
import { edit, itemsOf } from './work'

// A diagram in a document, a chart on a slide: one call, and it is in place, in
// proportion and readable.
export function partTools(
  server: McpServer,
  {
    access,
    announce,
    suggests,
  }: { access(fileId?: string): { p: Project; owner: string; grant: Record<string, unknown>; record(tool: string): void }; announce(action: string, page?: string): void; suggests(p: Project): boolean },
) {
  const id = z.string().regex(itemId)
  // These draw the file anew, which cannot wait as a suggestion.
  const mayDraw = (p: Project) => {
    if (suggests(p)) throw new Issue('The user lets agents only suggest here, and this cannot wait as a suggestion. Tell them what you would do, or write it as a comment with edit_file.', 403)
  }
  const said = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  server.registerTool(
    'use_brand',
    {
      description:
        'Give a file the style of its project: colors and fonts in slides, diagrams, charts and designs, and in a document also paper, margins and headings when the project has a format for documents. New files have it already. Use it when the user wants files to match or changed the style. Parts of this file that are shown elsewhere follow. With formatFrom, all documents of the project get the page, margins, page numbers and text styles of that document from now on: only when the user asks for one format for the project.',
      inputSchema: { fileId: uid, formatFrom: uid.optional().describe('A document whose format the project should have.') },
    },
    async ({ fileId, formatFrom }) => {
      const { p, owner, grant, record } = access(fileId)
      mayDraw(p)
      record('use_brand')
      announce('Using the style of the project')
      if (formatFrom) {
        if (!p.folder) throw new Issue('This file is not in a project.')
        const brand = takeFormat(owner, p.org ?? '', p.folder, access(formatFrom).p.id)
        const taken = { format: tellFormat(brand.doc!), from: brand.doc!.from }
        if (p.kind !== 'doc' || p.id === formatFrom) return said(taken)
        return said({ ...(await dressFile(owner, p.id, { by: String(grant.name), agent: String(grant.id) })), ...taken })
      }
      return said(await dressFile(owner, p.id, { by: String(grant.name), agent: String(grant.id) }))
    },
  )
  server.registerTool(
    'insert_part',
    {
      description:
        'Show a part of one file inside another: a diagram, a chart or cells of a sheet, a slide, a page, a scene or a frame of a design, in slides, a document, a diagram or motion. Use it instead of drawing the same thing again or exporting pictures. It is placed in a free spot in proportion, its colors fit what is behind it, and it stays linked, so check_file with fix=true brings it up to date. Call it without part to get the parts of the other file. Look at the result with look_at_file.',
      inputSchema: {
        fileId: uid.describe('The file it goes into.'),
        from: uid.optional().describe('The file it comes from.'),
        part: z.string().max(64).optional().describe('From the list. For cells of a sheet the id of its page and the cells: page!A1:D9.'),
        into: id.optional().describe('The slide, scene or diagram page. The first one when omitted.'),
        after: id.optional().describe('In a document: the block it follows. The end when omitted.'),
        look: z.enum(looks).optional().describe('For diagrams and sheets. auto: no background, colors that can be read on what is behind it. clear: no background, its own colors. page: on white.'),
        as: z.enum(['picture', 'table']).optional().describe('table: use for Circuit programs (code:true) to insert the native Code block in a document or slides, and for wiring or parts tables. They become a table of this file that can be edited, and are no longer linked. The only way into a sheet.'),
        redraw: id.optional().describe('Instead of from: the id of a part that is there already, to draw it again with another look.'),
      },
    },
    async ({ fileId, from, part, into, after, look, as, redraw }) => {
      const { p, owner, grant, record } = access(fileId)
      mayDraw(p)
      record('insert_part')
      const who = { by: String(grant.name), agent: String(grant.id) }
      // Better heard now than at the last check.
      const troubles = (id: string) => {
        const now = access(fileId).p,
          list = checkFile(owner, now, false).problems.filter((v) => v.id === id).map((v) => v.text)
        const source = itemsOf(now).get(id)?.source as Source | undefined
        if (now.kind === 'doc' && source && source.ratio! > 1.6 && list.some((v) => v.startsWith('The smallest letters')) && access(source.file).p.kind === 'diagram')
          list.push('This diagram is wide and the paper is not. Call tidy_diagram on ' + source.file + ' with direction TB, then insert_part here with redraw ' + id + '.')
        return list.length ? { problems: list } : {}
      }
      if (redraw) {
        announce('Updating picture', into)
        spend(owner, 'drawings')
        const { rev } = await renew(owner, p, redraw, who, look)
        const { picture: _, ...item } = itemsOf(access(fileId).p).get(redraw)!
        return said({ rev, item, ...troubles(redraw) })
      }
      if (!from) throw new Issue('Pass from, the file it comes from.')
      const other = access(from).p
      if (!part) {
        const parts = partsIn(other)
        if (parts.length !== 1) return said({ from: other.name, parts: parts.slice(0, 200), note: parts.length ? 'Call it again with one of these as part.' : 'This file is still empty.' })
      }
      if (!as && part && other.kind === 'circuit' && (p.kind === 'doc' || p.kind === 'slides') &&
          partsIn(other).some(v => v.id === part && v.code)) as = 'table'
      announce('Adding a part of ' + other.name.slice(0, 60), into)
      spend(owner, 'drawings')
      const made = await insertion(owner, p, insertInput.parse({ from, item: part, look, as, where: { part: into, after } }))
      const { rev } = edit(owner, access(fileId).p, made.edits, { ...who, label: 'Added a part of ' + made.from })
      const { picture: _, ...item } = itemsOf(access(fileId).p).get(made.id)!
      if (as === 'table') return said({ rev, id: made.id, table: made.part })
      return said({ rev, item, ...troubles(made.id), note: 'Its place and size can be changed like those of any item. Keep w and h in proportion.' })
    },
  )
}
