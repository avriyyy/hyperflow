import { BadEdit, type Edit, type Items } from '../../work/model'
import { split, type DocRun } from './data'
import { applyGuesses, cleanName, fieldsOf, fillFields, guessFields, makeField, sameName } from './fields'

// The parts of a document that differ each time: finds them, makes them and fills them in. `put`
// saves edits and gives the items as they are then.
export function fillIn(items: Items, { values, make }: { values?: Record<string, string>; make?: 'blanks' | { id: string; words: string; name: string }[] }, put: (list: Edit[], label: string) => Items) {
  const save = (list: Edit[], label: string) => void (list.length && (items = put(list, label)))
  if (make === 'blanks') {
    const book = split(items)
    save(applyGuesses(book, guessFields(book)), 'Made fields')
  } else if (make?.length) {
    const changed = new Map<string, DocRun[]>()
    for (const m of make) {
      const b = items.get(m.id)
      if (b?.type !== 'text') throw new BadEdit('There is no paragraph ' + m.id + '.')
      const runs = changed.get(m.id) ?? (b.runs as DocRun[]), from = runs.map((r) => r.text).join('').indexOf(m.words)
      if (from < 0) throw new BadEdit('The paragraph ' + m.id + ' does not have the words “' + m.words.slice(0, 80) + '”.')
      changed.set(m.id, makeField(runs, from, from + m.words.length, cleanName(m.name)))
    }
    save([...changed].map(([id, runs]) => ({ id, set: { runs } })), 'Made fields')
  }
  if (values && Object.keys(values).length) {
    const known = new Set(fieldsOf(split(items)).map((f) => sameName(f.name))),
      strange = Object.keys(values).filter((n) => !known.has(sameName(n)))
    if (strange.length) throw new BadEdit('There is no field ' + strange.join(', ') + '. ' + (known.size ? 'The fields are ' + fieldsOf(split(items)).map((f) => f.name).join(', ') + '.' : 'Make them first with make.'))
    save(fillFields(split(items), values), 'Filled in ' + Object.keys(values).slice(0, 3).join(', '))
  }
  const fields = fieldsOf(split(items)), guesses = fields.length ? [] : guessFields(split(items))
  return {
    fields: fields.map(({ name, value, ids }) => ({ name, value: value || undefined, ids })),
    ...(fields.length ? { empty: fields.filter((f) => !f.value).length } : {}),
    ...(guesses.length ? { note: 'There are no fields yet. These places look like some: ' + guesses.slice(0, 20).map((g) => g.name + ' in ' + g.id).join(', ') + '. Call this with make "blanks", or name them yourself.' } : {}),
  }
}
