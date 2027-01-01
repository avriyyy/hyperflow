import { strToU8, zipSync } from 'fflate'
import type { Format } from '../../work/files'
import { inOrder } from '../../work/model'
import { draw, prepare } from './draw'
import type { Code } from './schema'
import { csv, table } from './tables'

const bytes = (s: string) => strToU8(s)
export const formats: Format[] = [
  {
    ext: 'csv',
    title: 'Wiring table',
    mime: 'text/csv',
    async write(items) {
      const t = table(items, 'wires')
      if (!t) throw Error('There are no wires yet.')
      return { data: csv(t), notes: [] }
    },
  },
  {
    ext: 'svg',
    title: 'SVG',
    mime: 'image/svg+xml',
    async write(items, w) {
      await prepare(items)
      return { data: draw(items, undefined, w.tools).svg, notes: [] }
    },
  },
  {
    ext: 'zip',
    title: 'Arduino sketch',
    mime: 'application/zip',
    // A folder for each board, as the Arduino IDE wants it: the sketch has the name of its folder.
    async write(items, w) {
      const files: Record<string, Uint8Array> = {},
        code = [...items.values()].filter((i) => i.type === 'code').sort(inOrder) as unknown as (Code & { id: string })[]
      if (!code.length) throw Error('There is no program yet. Ask an agent to write one for this circuit.')
      const boards = [...new Set(code.map((c) => c.for))],
        plain = (s: string) => s.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'sketch'
      for (const [k, board] of boards.entries()) {
        const folder = plain(boards.length > 1 ? w.name + '_' + (items.get(board)?.name ?? k + 1) : w.name)
        for (const c of code.filter((v) => v.for === board)) files[folder + '/' + (c.name === 'main.ino' ? folder + '.ino' : c.name)] = bytes(c.text)
        const t = table(items, board + '!pins')
        if (t) files[folder + '/pins.csv'] = bytes(csv(t))
      }
      return { data: zipSync(files), notes: Object.keys(files).some((f) => f.endsWith('.ino')) ? [] : ['There is no file that ends in .ino.'] }
    },
  },
]
