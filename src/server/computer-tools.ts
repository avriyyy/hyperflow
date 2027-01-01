import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import sharp from 'sharp'
import { z } from 'zod'
import type { Project } from '../studio/model'
import { formats, kindFor } from '../work/files'
import type { WorkKind } from '../work/model'
import { linkTo } from '../work/link'
import { openAsFile } from './attached'
import { expectFile, lifetime, offer } from './downloads'
import { lineRuler } from './render'
import { uid } from './schema'
import { soundEdits } from './library-tools'
import { raster } from './raster'
import { Issue, storedFile, transaction } from './store'
import { vector } from './vector'
import { editAll, itemsOf, keepPicture } from './work'

async function soundOf(name: string, bytes: Uint8Array) {
  const m = await import('mediabunny')
  const input = new m.Input({ source: new m.BufferSource(bytes), formats: m.ALL_FORMATS })
  try {
    const seconds = await input.computeDuration()
    if (!(await input.getPrimaryAudioTrack()) || !(seconds > 0)) throw Error()
    return { seconds: Math.round(seconds * 1000) / 1000, mime: (await input.getMimeType()).split(';')[0].replace(/^video/, 'audio') }
  } catch {
    throw new Issue(name + ' cannot be read as a sound.')
  }
}
// Files between the computer an agent runs on and Hyperflow. They go through a link, so no
// document has to pass through the words of the agent.
export function computerTools(
  server: McpServer,
  { origin, request, access, again, still, suggests, allFiles, canEdit }: {
    origin: string
    request: Request
    access(fileId?: string): { p: Project; owner: string; grant: Record<string, unknown>; record(tool: string): void }
    // The file as it is when the upload arrives.
    again(fileId: string): { p: Project; owner: string }
    suggests(p: Project): boolean
    // Whether the key may still make files when the upload arrives, and noting what it made.
    still(file?: string): boolean
    allFiles: boolean
    canEdit: boolean
  },
) {
  const said = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  const address = (path: string) => new URL(path, request.url).href
  if (canEdit)
    server.registerTool(
      'open_from_computer',
      {
        description:
          (allFiles
            ? 'Turn a file on the computer of the user into a file here, with its format: Word, PDF, Markdown, Excel, CSV, PowerPoint, draw.io, Excalidraw or Mermaid. The answer has the fileId. A PDF is measured: its paper, margins, fonts, indents, numbering and pictures become a document you can edit, and suggest_format takes that format over to another one. With fileId it brings a picture'
            : 'Bring a picture from the computer of the user') +
          ' (PNG, JPEG, WebP, SVG), such as a logo, or for motion a sound (MP3, WAV, M4A, OGG)' + (allFiles ? ' into that file instead' : '') + '. Send the bytes as the body of a POST, for example curl --data-binary @cover.docx "<uploadUrl>". The link works once, for ten minutes. Only files the user pointed you to.',
        inputSchema: {
          name: z.string().trim().min(3).max(120).describe('The file name with its ending.'),
          ...(allFiles
            ? {
                fileId: uid.optional().describe('The file a picture or sound goes into. Without it a new file is made.'),
                organization: uid.optional(),
                folder: z.string().trim().min(1).max(100).optional().describe('The project it goes into.'),
              }
            : {}),
        },
      },
      ({ name, organization, folder, fileId }: { name: string; organization?: string; folder?: string; fileId?: string }) => {
        if (fileId || !allFiles) {
          const { p, grant, record } = access(fileId)
          if ((p.kind ?? 'design') === 'design') throw new Issue('For a design use prepare_image_upload.')
          const sound = /\.(mp3|wav|m4a|ogg|flac)$/i.test(name)
          if (!sound && !/\.(png|jpe?g|webp|gif|svg)$/i.test(name)) throw new Issue('Into a file go pictures (PNG, JPEG, WebP, SVG) and, for motion, sounds (MP3, WAV, M4A, OGG).')
          if (sound && p.kind !== 'motion') throw new Issue('Sounds go into motion.')
          if (suggests(p)) throw new Issue('This file only accepts suggestions from agents.', 403)
          record('open_from_computer')
          const file = p.id
          const key = expectFile(String(grant.id), async (bytes) => {
            const { p, owner } = again(file)
            const title = name.replace(/\.[^.]+$/, '')
            if (!sound) {
              const clean = bytes[0] === 60 || /\.svg$/i.test(name) ? vector(new TextDecoder().decode(bytes)) : await raster(bytes)
              const { width, height } = await sharp(clean).metadata()
              return { picture: transaction(() => keepPicture(owner, p.id, clean)), width, height, next: 'Set it as picture of an item with edit_file.' }
            }
            if (bytes.length > 9_000_000) throw new Issue(name + ' is larger than 9 MB.')
            const made = soundEdits(itemsOf(p), { title, bytes, ...(await soundOf(name, bytes)) })
            const [{ rev }] = editAll(owner, [{ p, list: made.edits, who: { label: 'Added ' + name, agent: String(grant.id), by: String(grant.name) } }])
            return { rev, id: made.id, media: made.media, next: 'It starts with the video. Set start, length, volume, fadeIn, fadeOut or role with edit_file.' }
          })
          return said({ uploadUrl: address('/api/upload/' + key) })
        }
        const { owner, grant, record } = access(),
          kind = kindFor(name)
        if (!kind) throw new Issue('This kind of file cannot be opened. Word, PDF, Excel, PowerPoint, Markdown, CSV and draw.io work.')
        record('open_from_computer')
        const key = expectFile(String(grant.id), async (bytes) => {
          if (!still()) throw new Issue('The access of this agent has ended.', 401)
          const { p, notes } = await openAsFile(owner, { name, kind, bytes }, { org: organization ?? '', folder: folder ?? '' }, 'Agent · ' + grant.name + ' · Opened ' + name)
          still(p.id)
          return { fileId: p.id, name: p.name, kind: p.kind, url: origin + linkTo(p), notes: notes.length ? notes : undefined, next: 'read_file has what is in it. analyze_format has its format.' }
        })
        return said({ uploadUrl: address('/api/upload/' + key) })
      },
    )
  server.registerTool(
    'save_to_computer',
    {
      description:
        'A file as Word, Excel, PowerPoint, Markdown, CSV or draw.io for the computer of the user. Download it from downloadUrl, for example curl -o report.docx "<downloadUrl>". The link works once, for five minutes. format is the ending; without it you get the usual one. A PDF is made with Download in the app. For a design use export_elements.',
      inputSchema: { ...(allFiles ? { fileId: uid.optional() } : {}), format: z.string().max(12).optional() },
    },
    async ({ fileId, format: ext }: { fileId?: string; format?: string }) => {
      const { p, owner, record } = access(fileId)
      if ((p.kind ?? 'design') === 'design') throw new Issue('This is a design. Use export_elements.')
      const list = (await formats[p.kind as WorkKind]()).formats.filter((f) => f.write)
      const format = ext ? list.find((f) => f.ext === ext.toLowerCase().replace(/^\./, '')) : list[0]
      if (!format) throw new Issue((ext?.toLowerCase().includes('pdf') ? 'A PDF is made with Download in the app. ' : '') + 'Here it can be saved as ' + list.map((f) => f.ext).join(', ') + '.')
      record('save_to_computer')
      const ruler = lineRuler(), items = itemsOf(p)
      const picture = (id: string) => {
        const bytes = storedFile(owner, id, p.id)
        return bytes && { bytes: new Uint8Array(bytes), type: bytes[0] === 60 ? ('image/svg+xml' as const) : ('image/png' as const) }
      }
      const make = () =>
        format.write!(items, {
          name: p.name,
          tools: { measure: ruler.measure, font: ruler.family, picture: (id) => { const v = picture(id); return v && 'data:' + v.type + ';base64,' + Buffer.from(v.bytes).toString('base64') } },
          picture: async (id) => picture(id),
        })
      let made = await make()
      // With the right widths of the letters a text can fit in another size.
      if (await ruler.learn()) made = await make()
      const bytes = typeof made.data === 'string' ? new TextEncoder().encode(made.data) : made.data
      const fileName = p.name.replace(/[\u0000-\u001f/\\:*?"<>|]/g, ' ').trim() + '.' + format.ext
      return said({ fileName, downloadUrl: address('/api/download/' + offer({ name: fileName, type: format.mime, bytes })), bytes: bytes.length, expiresInSeconds: lifetime / 1000, notes: made.notes.length ? made.notes : undefined })
    },
  )
}
