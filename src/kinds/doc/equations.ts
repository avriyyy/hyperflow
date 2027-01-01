import type { Item } from '../../work/model'
import { escapeXml } from '../../work/xml'

export type Formula = { x: number; y: number; w: number; h: number; paths: string; mml: string }
export type EquationResult = { formula: Formula } | { error: string }
const ready = new Map<string, EquationResult>()
const pending = new Map<string, Promise<EquationResult>>()
const key = (tex: string, display: boolean) => (display ? 'block:' : 'inline:') + tex

export function equation(tex: string, display: boolean) {
  return ready.get(key(tex, display))
}
export function loadEquation(tex: string, display: boolean) {
  const id = key(tex, display), cached = ready.get(id), working = pending.get(id)
  if (cached) return Promise.resolve(cached)
  if (working) return working
  const load = (tex.trim() ? import('./equation-render').then((m) => m.render(tex, display)) : Promise.reject(Error('Enter a LaTeX expression.')))
    .then((formula): EquationResult => ({ formula }), (err): EquationResult => ({ error: String(err.message ?? err).slice(0, 200) }))
    .then((result) => {
      ready.set(id, result)
      pending.delete(id)
      return result
    })
  pending.set(id, load)
  return load
}
export function prepareEquations(items: Iterable<Item>) {
  const jobs = new Map<string, Promise<EquationResult>>()
  function add(tex: string, display: boolean) {
    const id = key(tex, display)
    if (!ready.has(id) && !jobs.has(id)) jobs.set(id, loadEquation(tex, display))
  }
  for (const item of items) {
    if (item.type === 'equation' && typeof item.latex === 'string') add(item.latex, true)
    const runs = Array.isArray(item.runs) ? item.runs :
      item.type === 'table' && Array.isArray(item.rows) ? item.rows.flatMap((row) => row.flatMap((cell: { runs: unknown[] }) => cell.runs)) : []
    for (const run of runs) if (typeof run.equation === 'string') add(run.equation, false)
  }
  return jobs.size ? Promise.all(jobs.values()) : undefined
}
export function formulaSvg(formula: Formula, x: number, y: number, scale: number, color: string) {
  return '<g fill="' + escapeXml(color) + '" stroke="none" transform="translate(' + x + ' ' + y + ') scale(' + scale +
    ') translate(' + -formula.x + ' ' + -formula.y + ')">' + formula.paths + '</g>'
}
