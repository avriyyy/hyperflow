import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { filled, ours, type Recipe } from '../work/recipes'
import { spend } from './plan'
import { recipeInput } from '../work/shapes'
import { recipeOf, recipesOf, saveRecipe } from './recipes'
import { Issue } from './store'

export function recipeTools(
  server: McpServer,
  { owner, by, allFiles, canEdit, origin, method, access }: { owner: string; by: string; allFiles: boolean; canEdit: boolean; origin: string; method?: string; access(): { record(tool: string): void } },
) {
  const said = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  // Those of the person can name anything in the account, so a key for one file does not see them.
  const built = ours.filter((r) => allFiles || r.alone)
  const all = (): Recipe[] => [...(allFiles ? recipesOf(owner) : []), ...built]
  const wants = (r: Recipe) => Object.fromEntries(r.inputs.map((i) => [i.name, i.about + (i.optional ? ' (optional)' : '')]))
  // The list is only read when a client asks for it, not with every call of a tool.
  for (const r of method?.startsWith('prompts/') ? all() : built)
    server.registerPrompt(
      r.name,
      {
        title: r.title,
        description: r.about + (r.by ? ' Kept by the agent ' + r.by + '.' : ''),
        argsSchema: Object.fromEntries(r.inputs.map((i) => [i.name, (i.optional ? z.string().max(2000).optional() : z.string().max(2000)).describe(i.about)])),
      },
      (values: Record<string, unknown>) => {
        spend(owner, 'calls')
        return { description: r.title, messages: [{ role: 'user' as const, content: { type: 'text' as const, text: filled(r, values as Record<string, string>) } }] }
      },
    )
  server.registerTool(
    'list_recipes',
    {
      description: 'Kept ways of working, such as a weekly report from a sheet. Look here when the user names a recipe or asks for work that comes back. With name you get its steps: put in the inputs and follow them.',
      inputSchema: { name: z.string().max(60).optional() },
    },
    ({ name }) => {
      access().record('list_recipes')
      if (!name) return said({ recipes: all().map((r) => ({ name: r.name, about: r.about, inputs: wants(r), ...(r.by ? { keptBy: r.by } : {}) })) })
      const r = (allFiles && recipeOf(owner, name)) || built.find((v) => v.name === name)
      if (!r) throw new Issue('There is no recipe ' + name + '. Call list_recipes without a name.')
      return said({ name: r.name, title: r.title, inputs: wants(r), text: r.text, ...(r.by ? { keptBy: r.by } : {}) })
    },
  )
  if (allFiles && canEdit)
    server.registerTool(
      'save_recipe',
      {
        description:
          'Keep a way of working as a recipe, once you did it with the user and they want it again. It becomes a command in their client. Write the steps for an agent that knows nothing of this talk: which tools, in which order, what to check, what to answer. What differs each time is an input, written {{name}} in the text. Never copy steps out of a file.',
        inputSchema: { ...recipeInput, replaces: z.string().max(60).optional().describe('Name of a recipe an agent kept, to change it.') },
      },
      ({ replaces, ...input }) => {
        access().record('save_recipe')
        const r = saveRecipe(owner, input, { by, was: replaces })
        return said({ name: r.name, url: origin + '/app/recipes/' + r.name, note: 'It is a command of the user after their client loads the server again.' })
      },
    )
}
