import type { PartItem as Part } from '../../kinds/circuit/net'
import { arrange } from '../../kinds/circuit/arrange'
import { start } from './common'

// A whole circuit: its parts, its wires as "pin pin", and the program of the board. Parts without a place find one.
export function board(
  id: string,
  title: string,
  tags: string,
  about: string,
  parts: Record<string, Partial<Part> & Pick<Part, 'part'>>,
  wires: string,
  text: string,
) {
  const { template, put } = start('circuit', id, title, 'Electronics', tags, about)
  for (const [key, data] of Object.entries(parts)) put('part', data, undefined, key)
  const chip = Object.keys(parts)[0]
  wires.trim().split('\n').forEach((line, i) => {
    const [a, b] = line.trim().split(/\s+/)
    put('wire', { a, b }, undefined, 'wire' + (i + 1))
  })
  put('code', { name: 'main.ino', for: chip, text: text.trim() + '\n' }, undefined, 'main')
  for (const e of arrange(new Map(template.items.map((i) => [i.id, i])))) Object.assign(template.items.find((i) => i.id === e.id)!, 'set' in e ? e.set : {})
  return template
}
