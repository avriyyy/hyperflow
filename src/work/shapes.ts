import { z } from 'zod'
import { taken, wearFormat } from '../kinds/doc/format'
import { Issue } from '../studio/issue'
import { run, type Items } from './model'
import { models } from './models'
import { bounds } from './plan'
import { inputName, nameFrom, ours, placeholders } from './recipes'

// What people write down about a project: its style, its rules, and recipes. It is looked at in the
// same way on a computer and on the site.
const color = z.string().regex(/^#[0-9a-f]{6}$/i)
// Every document of the project will have to take it, so an empty one tries it first.
const formatShape = z
  .strictObject({ from: z.string().trim().min(1).max(120), findings: z.array(z.strictObject({ key: z.string().refine(taken), value: z.unknown() })).min(1).max(30) })
  .refine((f) => JSON.stringify(f).length < 60_000)
  .refine((f) => {
    const items: Items = new Map(models.doc.blank().map((i) => [i.id, i]))
    const next = run(items, wearFormat(items, f)).now
    return [...next.values()].every((i) => {
      if (!i) return true
      const { id: _, type, at: __, ...rest } = i
      return models.doc.schema[type]?.safeParse(rest).success
    })
  }, 'This format cannot be used for documents.')
export const brandShape = z.strictObject({
  colors: z.array(z.strictObject({ name: z.string().trim().min(1).max(40), value: color })).max(12),
  heading: z.string().max(80).optional(),
  body: z.string().max(80).optional(),
  // An SVG or PNG as a data address, small enough to travel with the brand.
  logo: z
    .string()
    .max(400_000)
    .regex(/^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/]+=*$/)
    .optional(),
  doc: formatShape.optional(),
})

const rules = z.strictObject({ text: z.string().trim(), agents: z.boolean(), suggest: z.boolean() })
export function soundRules(input: unknown) {
  const v = rules.parse(input)
  if (v.text.length > bounds.rules) throw new Issue(`These rules have ${v.text.length} characters. Keep them below ${bounds.rules}, because every agent reads them each time.`)
  return v
}

export const recipeInput = {
  title: z.string().trim().min(1).max(80),
  about: z.string().trim().min(1).max(200),
  inputs: z.array(z.strictObject({ name: z.string().max(30), about: z.string().trim().max(120).default(''), optional: z.boolean().optional() })).max(bounds.inputs),
  text: z.string().trim().min(1).max(bounds.recipe),
}
const recipe = z.object(recipeInput)
export function soundRecipe(input: unknown) {
  const v = recipe.parse(input),
    name = nameFrom(v.title)
  if (!name) throw new Issue('Use letters or numbers in the title. The command gets its name from it.')
  if (ours.some((r) => r.name === name)) throw new Issue('Hyperflow has a recipe with this name. Choose another title.')
  for (const i of v.inputs) if (!inputName.test(i.name)) throw new Issue(`The input “${i.name}” needs small letters, numbers or _, and a letter first.`)
  if (new Set(v.inputs.map((i) => i.name)).size < v.inputs.length) throw new Issue('Two inputs have the same name.')
  const used = placeholders(v.text)
  const strange = used.find((p) => !v.inputs.some((i) => i.name === p))
  if (strange !== undefined) throw new Issue(`The text uses {{${strange}}}, but there is no input with that name. Add it to the inputs.`)
  const idle = v.inputs.find((i) => !used.includes(i.name))
  if (idle) throw new Issue(`The input “${idle.name}” is not used. Write {{${idle.name}}} where it belongs in the text.`)
  return { name, title: v.title, about: v.about, inputs: v.inputs, text: v.text }
}
