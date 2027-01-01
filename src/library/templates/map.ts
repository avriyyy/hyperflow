import { start } from './common'

type XY = [number, number]
export function map(id: string, title: string, tags: string, about: string, name: string, accent: string, draw: (tools: {
  node(label: string, x: number, y: number, shape?: string, w?: number, h?: number, extra?: object, parent?: string): string
  link(a: string | XY, b: string | XY, label?: string, extra?: object): void
  table(label: string, x: number, y: number, rows: string[]): string
  lane(label: string, y: number): string
}) => void) {
  const { template, put } = start('diagram', id, title, ['erd','uml','sequence','network','use-case'].includes(id) ? 'Engineering' : 'Planning', tags, about)
  const page = put('page', { name, palette: [{ name: 'Accent', value: accent }, { name: 'Process', value: '#415675' }], font: 'Inter',
    syntax: ({ erd: 'erDiagram', uml: 'classDiagram', sequence: 'sequenceDiagram', mind: 'mindmap' } as Record<string,string>)[id] ?? 'flowchart' })
  const endpoint = (n: string | XY) => typeof n === 'string' ? { id: n } : { x: n[0], y: n[1] }
  draw({
    node: (label, x, y, shape = 'rounded', w = 182, h = 76, extra = {}, parent = page) =>
      put('shape', { x, y, w, h, shape, text: [{ text: label }], role: shape === 'rounded' ? 'Process' : 'Accent', size: 16, ...extra }, parent),
    link: (a, b, label = '', extra = {}) => put('link', { from: endpoint(a), to: endpoint(b), label, ...extra }, page),
    table: (label, x, y, rows) => put('table', { x, y, w: 238, h: 36 + rows.length * 28, text: [{ text: label }], role: 'Accent',
      rows: rows.map((row) => { const [name, type = '', key = ''] = row.split('|'); return { name, type, key } }) }, page),
    lane: (label, y) => put('group', { x: 0, y, w: 880, h: 156, kind: 'swimlane', text: [{ text: label }] }, page),
  })
  return template
}
