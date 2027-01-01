import type { Model } from './driver'

type Option = { id: string; category?: string; currentValue?: string; options?: Choice[] }
type Choice = { value?: string; name?: string; description?: string; options?: Choice[] }
type Session = {
  configOptions?: Option[]
  models?: { currentModelId?: string; availableModels?: { modelId: string; name?: string; description?: string }[] }
}

export function setting(session: Session, category: 'model' | 'thought_level') {
  const options = session.configOptions ?? []
  const option = options.find((o) => o.category === category || o.id === category)
    ?? (category === 'thought_level' ? options.find((o) => /^(reasoning[_-]?effort|thinking[_-]?level|effort)$/i.test(o.id)) : undefined)
  return { option, choices: option?.options?.flatMap((o) => o.options ?? [o]) ?? [] }
}

// Prefer ACP config options. Legacy model IDs can already encode the reasoning level.
export function catalog(session: Session): Model[] {
  const model = setting(session, 'model')
  const thought = setting(session, 'thought_level')
  const efforts = thought.choices.flatMap(({ value }) => value && /^[a-z]{1,12}$/.test(value) ? [value] : [])
  const effort = efforts.find((v) => v === thought.option?.currentValue)
  const current = model.option?.currentValue ?? session.models?.currentModelId
  const choices = model.choices.length ? model.choices : (session.models?.availableModels ?? []).map(m => ({ ...m, value: m.modelId }))
  const result = new Map<string, Model>()
  for (const { value: id, name, description } of choices) {
    if (!id || !/^[\w.:/@[\]-]{1,120}$/.test(id)) continue
    result.set(id, { id, name: name || id, about: description, efforts, effort })
  }
  return [...result.values()].sort((a, b) => Number(b.id === current) - Number(a.id === current))
}
