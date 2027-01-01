import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Project } from '../studio/model'
import { models } from '../work/models'
import { linkTo } from '../work/link'
import { workKinds } from '../work/model'
import { bounds } from '../work/plan'
import { rulesFor, spoken } from './rules'
import { uid } from './schema'
import { Issue } from './store'
import { note } from './trail'
import { itemsOf, kindOf } from './work'
import { guideOf } from '../work/reading'
import { listFiles } from './workspace'

const at = 'hyperflow://file/'
// Files and guides a person can hand to their agent with @, without a call of a tool.
export function resources(
  server: McpServer,
  { access, owner, allFiles, origin, method }: { access(fileId?: string): { p: Project; allowed: string[]; grant: Record<string, unknown>; record(tool: string): void }; owner: string; allFiles: boolean; origin: string; method?: string },
) {
  // Tools do not need them, so they are left out of every other call.
  if (method && method !== 'initialize' && !method.startsWith('resources/')) return
  for (const kind of workKinds)
    server.registerResource('guide-' + kind, 'hyperflow://guide/' + kind, { title: 'Guide: ' + models[kind].title, description: 'How such a file is built, for agents that edit it.', mimeType: 'text/markdown' }, (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: guideOf(kind) }],
    }))
  server.registerResource(
    'file',
    new ResourceTemplate(at + '{fileId}', {
      list: () => {
        const files = allFiles
          ? listFiles(owner)
              .sort((a, b) => (a.updated < b.updated ? 1 : -1))
              .slice(0, bounds.listed)
          : [access().p].map((p) => ({ fileId: p.id, name: p.name, kind: p.kind ?? 'design', folder: p.folder, updated: new Date(p.updated).toISOString() }))
        return {
          resources: files.map((f) => ({ uri: at + f.fileId, name: f.name, description: f.kind + (f.folder ? ' in ' + f.folder : ''), mimeType: 'text/plain', annotations: { lastModified: f.updated } })),
        }
      },
    }),
    { title: 'File', description: 'The outline of a file, with the ids of everything in it.', mimeType: 'text/plain' },
    (uri, { fileId }) => {
      const id = uid.safeParse(fileId)
      if (!id.success) throw new Issue('Use an address from the list of resources.')
      const { p, allowed, grant, record } = access(id.data)
      record('read_file')
      note(String(grant.id), p.id, 'read_file')
      const rules = rulesFor(owner, p),
        design = !p.kind || p.kind === 'design'
      const text = [
        p.name + ' (' + (p.kind ?? 'design') + ', revision ' + p.version + ', fileId ' + p.id + ')\n' + origin + linkTo(p),
        rules?.text ? spoken(p.folder!, rules) : '',
        design
          ? 'Pages, for get_element_tree and take_screenshot:\n' + p.boards.filter((b) => b.mode !== 'paper' && allowed.includes(b.id)).map((b) => b.id + ' ' + b.name + ' (' + b.items.length + ' layers)').join('\n')
          : kindOf(p).outline(itemsOf(p)),
      ]
      return { contents: [{ uri: uri.href, mimeType: 'text/plain', text: text.filter(Boolean).join('\n\n') }] }
    },
  )
}
