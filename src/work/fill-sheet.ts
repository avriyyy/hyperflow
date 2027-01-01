import { z } from 'zod'
import { calculated } from '../kinds/sheet/calc'
import { Grid, MAXR, pages, rect } from '../kinds/sheet/grid'
import { rowsOf } from '../kinds/sheet/rows'
import type { Layout } from '../kinds/doc/layout'
import { prepareEquations } from '../kinds/doc/equations'
import type { Project } from '../studio/model'
import type { Run } from './kind'
import { between, inOrder, limits, newId, type Item, type Items } from './model'
import { Issue } from '../studio/issue'

const listed = 2000,
  heavy = 200_000_000
export const fillInput = {
  sheetId: z.string().uuid(),
  tab: z.string().max(64).optional(),
  rows: z.array(z.number().int().min(1).max(MAXR)).min(1).max(10_000).optional(),
  nameBy: z.string().max(4000).optional(),
  combined: z.boolean().optional(),
  dryRun: z.boolean().optional(),
}
export const fillOptions = z.object({ ...fillInput, look: z.boolean().optional() })
export type Found = { file: string; id: string }

const field = /{{\s*([^{}]+?)\s*}}/g
const failed = /^#(REF!|DIV\/0!|NAME\?|VALUE!|CIRC!|NUM!|N\/A|ERROR!|SPILL!|CALC!|NIMPL!)/
const settings = new Set(['deck', 'page', 'styles'])
const same = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
export const titled = (name: string) => same(name).replace(/\.(png|jpe?g|webp|gif|svg)$/, '')
const plural = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's')

// A name may start in one run and end in another. The value looks like its first letter.
function fillRuns(runs: Run[], value: (name: string) => string) {
  const text = runs.map((r) => r.text).join(''),
    out: Run[] = []
  let at = 0
  const starts = runs.map((r) => (at += r.text.length) - r.text.length)
  const copy = (from: number, to: number) =>
    runs.forEach((r, i) => {
      const part = r.text.slice(Math.max(0, from - starts[i]), Math.max(0, to - starts[i]))
      if (part) out.push({ ...r, text: part })
    })
  at = 0
  for (const m of text.matchAll(field)) {
    copy(at, m.index)
    const said = value(m[1])
    if (said) out.push({ ...runs[starts.filter((s) => s <= m.index).length - 1], text: said })
    at = m.index + m[0].length
  }
  if (!at) return runs
  copy(at, text.length)
  return out
}
function fillItem(item: Item, value: (name: string) => string, ids?: Map<string, string>) {
  const copy = structuredClone(item)
  function visit(part: Record<string, unknown>) {
    for (const [key, v] of Object.entries(part)) {
      if (key === 'source') continue
      if (key === 'runs')
        part.runs = fillRuns(v as Run[], value).map((r) => {
          const to = r.link?.startsWith('#') && ids?.get(r.link.slice(1))
          return to ? { ...r, link: '#' + to } : r
        })
      else if (v && typeof v === 'object') visit(v as Record<string, unknown>)
      else if (typeof v === 'string' && !['id', 'type', 'at', 'in', 'on', 'picture', 'font', 'style'].includes(key))
        part[key] = v.replace(field, (_, name) => value(name))
    }
  }
  visit(copy)
  for (const key of ['id', 'in', 'on']) if (ids?.has(String(copy[key]))) copy[key] = ids.get(String(copy[key]))
  return copy
}
// The table or the row that has most of the names. A sheet can have a title above it.
function heads(items: Items, page: Item, wanted: Set<string>) {
  const g = new Grid(items, page as never, calculated(items))
  const count = (names: string[]) => new Set(names.map(same).filter((n) => wanted.has(n))).size
  const row = (r: number) => Array.from({ length: Math.min(g.d, 1000) }, (_, i) => g.text(r, i + 1))
  let best = { n: 0, id: page.id, head: 1 }
  for (let r = Math.min(20, g.b); r > 0; r--) {
    const n = count(row(r))
    if (n && n >= best.n) best = { n, id: page.id, head: r }
  }
  for (const t of g.tables) {
    const { r, c, d } = rect(t.range)
    const n = t.header === false ? 0 : count(Array.from({ length: d - c + 1 }, (_, i) => g.text(r, c + i)))
    if (n && n >= best.n) best = { n, id: t.id, head: 1 }
  }
  if (best.n) return best
  if (g.tables.length) return { n: 0, id: g.tables[0].id, head: 1 }
  for (let r = 1; r <= Math.min(20, g.b); r++) if (row(r).some(Boolean)) return { n: 0, id: page.id, head: r }
  return best
}
type File = Pick<Project, 'id' | 'name' | 'kind' | 'archived' | 'org' | 'folder'> & { items: Items }
type Tools = {
  most: number
  left?: number
  shelf(): Promise<Map<string, Found>>
  size(file: string, id: string): number | undefined
  preview(items: Items, seen: Map<string, Found>): Promise<string>
  layout(all: Item[]): Promise<Layout>
}
export type Filled = Awaited<ReturnType<typeof prepareFill>>['result']
export async function prepareFill(template: File, sheet: File, input: z.infer<typeof fillOptions>, tools: Tools) {
  const { most, left } = tools
  if (template.archived || (template.kind !== 'doc' && template.kind !== 'slides')) throw new Issue('Open a document or slides to fill.')
  const kind = template.kind
  if (sheet.archived || sheet.kind !== 'sheet' || (sheet.org ?? '') !== (template.org ?? '') || (sheet.folder ?? '') !== (template.folder ?? ''))
    throw new Issue('Choose a sheet of the same project.')
  const items = sheet.items,
    tabs = pages(items),
    page = input.tab ? tabs.find((p) => p.id === input.tab) : tabs[0]
  if (!page) throw new Issue('This sheet has no such page.')
  const problems = new Set<string>(),
    notes: string[] = []

  // What the template asks for
  const source = [...template.items.values()].filter((i) => i.type !== 'comment' && i.type !== 'suggestion').sort(inOrder)
  const wanted = new Map<string, string>(),
    photos = new Map<string, string>()
  let around = false
  for (const i of source) {
    fillItem(i, (name) => {
      if (!wanted.has(same(name))) wanted.set(same(name), name)
      around ||= settings.has(i.type)
      return ''
    })
    const photo = i.type === 'image' && String(i.alt ?? '').trim().match(/^{{\s*([^{}]+?)\s*}}$/)
    if (photo) photos.set(i.id, same(photo[1]))
  }
  const what = kind === 'doc' ? 'document' : 'deck'
  if (!wanted.size) problems.add(`This ${what} has no names to fill yet. Write {{Name}} where the column “Name” belongs.`)

  // What the sheet has
  const from = heads(items, page, new Set(wanted.keys()))
  const load = (options: Parameters<typeof rowsOf>[2]) => {
    try {
      return rowsOf(items, from.id, { head: from.head, ...options })
    } catch (e) {
      throw new Issue((e as Error).message)
    }
  }
  const table = load({ only: input.rows && new Set(input.rows), most: input.rows ? Infinity : listed })
  const columnOf = new Map<string, string>()
  for (const c of table.columns) if (!columnOf.has(same(c))) columnOf.set(same(c), c)
  const matches = [...wanted].filter(([k]) => columnOf.has(k)).map(([, name]) => name),
    missing = [...wanted].filter(([k]) => !columnOf.has(k)).map(([, name]) => name)
  const { rows, numbers } = table
  const isPhoto = (c: string) => [...photos.values()].includes(same(c))
  const named = input.nameBy ? columnOf.get(same(input.nameBy)) : (table.texts.find((c) => !isPhoto(c)) ?? table.columns[0])
  if (!named) problems.add('There is no column “' + input.nameBy + '” to name the files by.')
  if (missing.length) problems.add('There is no column for ' + missing.join(', ') + '.')
  if (!rows.length) problems.add('There are no rows below the names of the columns.')
  else if (rows.length > most) problems.add(`${table.more ? 'More than ' + listed : rows.length} rows are too many. ${most} at once is the most.`)
  const absent = input.rows?.filter((r) => !numbers.includes(r)) ?? []
  if (absent.length) problems.add(`Row ${absent.slice(0, 5).join(', ')} ${absent.length === 1 ? 'is' : 'are'} empty, hidden or outside of the data.`)
  if (input.combined && rows.length > 1 && around) problems.add('One file has one header and footer. Take the names out of them, or make one file per row.')

  const value = (row: Record<string, string>, name: string) => row[columnOf.get(same(name))!] ?? ''
  const names = photos.size ? await tools.shelf() : new Map<string, Found>()
  const photoOf = (said: string): Found | undefined => {
    if (z.uuid().safeParse(said.trim()).success)
      for (const file of [sheet.id, template.id]) if (tools.size(file, said.trim())) return { file, id: said.trim() }
    return names.get(titled(said))
  }
  if (rows.length <= most) {
    const empty = new Map<string, number>()
    rows.forEach((row, i) => {
      for (const name of matches) {
        const said = value(row, name)
        if (failed.test(said)) problems.add(`Row ${numbers[i]} has ${said} in ${name}.`)
        else if (!said.trim()) empty.set(name, (empty.get(name) ?? 0) + 1)
        else if (isPhoto(name) && !photoOf(said)) problems.add(`Row ${numbers[i]}: no picture in this project is called “${said}”.`)
      }
    })
    for (const [name, n] of empty) notes.push(`${name} is empty in ${plural(n, 'row')}.${isPhoto(name) ? ' The picture is left out there.' : ''}`)
  }
  const needed = input.combined ? 1 : rows.length
  if (left !== undefined && needed > left)
    problems.add(left ? 'This plan has room for ' + plural(left, 'more file') + '. Choose fewer rows or make one file.' : 'This plan has no room for more files. Delete a file for good to make room.')
  const files: { fileId: string; name: string }[] = []
  const title = (row: Record<string, string>, number: number) => (named && row[named].trim().slice(0, 100)) || 'Row ' + number
  // A person picks from all rows, also after some were taken out.
  const every = input.look && input.rows ? load({ most: listed }) : table
  const result = {
    most,
    tabs: tabs.map(({ id, name }) => ({ id, name })),
    tab: page.id,
    columns: table.columns,
    matches,
    missing,
    nameBy: named,
    count: rows.length,
    preview: rows.length ? { row: numbers[0], values: matches.map((name) => ({ name, value: value(rows[0], name) })) } : undefined,
    problems: [...problems],
    notes,
    files,
    list: every.rows.map((row, i) => ({ row: every.numbers[i], name: title(row, every.numbers[i]) })),
    more: every.more,
    picture: undefined as string | undefined,
  }

  // The rows one after the other. `firsts` is the page each of them begins on.
  function compose(group: typeof rows, keep: (at: Found) => string, firsts?: number[]) {
    const out: Item[] = [],
      breaks: string[] = []
    let at: string | undefined,
      bytes = 0
    const put = (item: Item) => {
      if (!item.in) item.at = at = between(at)
      const size = JSON.stringify(item).length
      bytes += size
      if (size > limits.item || bytes > limits.file || out.length >= limits.items) throw new Issue('This gets too large for one file. Choose fewer rows.')
      out.push(item)
    }
    group.forEach((row, n) => {
      const ids = n ? new Map(source.map((i) => [i.id, newId()])) : undefined
      if (n && kind === 'doc') {
        const id = newId()
        breaks.push(id)
        // Only a section goes back to the columns of the first page.
        put({ id, type: 'break', at: '', kind: source.some((i) => i.type === 'break' && i.kind === 'section') ? 'section' : 'page' })
      }
      for (const i of source) {
        if (n && settings.has(i.type)) continue
        const photo = photos.get(i.id),
          fixed = i.fixed as { page?: number; repeat?: boolean } | undefined
        if (n && fixed?.repeat && !photo) continue
        const copy = fillItem(i, (name) => value(row, name), ids)
        if (photo) {
          const said = value(row, photo),
            found = said.trim() ? photoOf(said) : undefined
          if (!found) continue
          copy.picture = keep(found)
          if (z.uuid().safeParse(said.trim()).success) copy.alt = columnOf.get(photo)
          delete copy.source
        } else if (typeof i.picture === 'string') copy.picture = keep({ file: template.id, id: i.picture })
        if (fixed && group.length > 1 && (n || photo)) {
          const { repeat: _, ...rest } = fixed
          copy.fixed = { ...rest, page: (fixed.page ?? 1) + (n ? (firsts?.[n - 1] ?? 0) : 0) }
        }
        put(copy)
      }
    })
    return { items: out, breaks }
  }
  if (input.dryRun && input.look && rows.length && rows.length <= most && matches.length) {
    const seen = new Map<string, Found>()
    const { items: first } = compose(rows.slice(0, 1), (at) => (seen.set(at.id, at), at.id))
    result.picture = await tools.preview(new Map(first.map((i) => [i.id, i])), seen)
  }
  if (input.dryRun) return { result, groups: [] }
  if (problems.size) throw new Issue([...problems].slice(0, 3).join(' '))

  let firsts: number[] | undefined
  if (input.combined && kind === 'doc' && source.some((i) => i.fixed)) {
    // Pictures with a fixed place count pages from the start of the file.
    const { items: all, breaks } = compose(rows, (at) => at.id)
    await prepareEquations(all)
    const l = await tools.layout(all)
    firsts = breaks.map((id) => l.frames[l.ids.get(id)!].after.p)
  }
  if (!input.combined) {
    const size = new Map(source.flatMap((i) => (typeof i.picture === 'string' && !photos.has(i.id) ? [[i.picture, tools.size(template.id, i.picture) ?? 0]] : [])))
    if ([...size.values()].reduce((a, v) => a + v, 0) * rows.length > heavy)
      throw new Issue('The pictures are too large to copy into ' + rows.length + ' files. Make one file with all rows, or use smaller pictures.')
  }
  const groups = (input.combined ? [rows] : rows.map((r) => [r])).map((group, i) => ({
    name: input.combined ? template.name.slice(0, 91) + ' · filled' : title(group[0], numbers[i]),
    make: (keep: (at: Found) => string) => compose(group, keep, firsts).items,
  }))
  return { result, groups }
}
