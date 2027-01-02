import { knownFamily } from '../studio/fonts'
import type { Project } from '../studio/model'
import { groundKey, type Run, type Source } from '../work/kind'
import { badLink, leftover } from '../work/leftover'
import type { Edit, Item, Problem } from '../work/model'
import { db, Issue } from './store'
import { edit, itemsOf, kindOf } from './work'
import { renew } from './living'

// A repair goes with edits. `refresh` is a picture of another file that can be made again.
export type Finding = Problem & { refresh?: true }

// Something other than a comment or a suggestion changed there since.
const newer = db.prepare(
  `SELECT 1 FROM items i JOIN projects p ON p.id=i.file WHERE i.file=? AND p.owner=? AND i.rev>? AND json_extract(p.data,'$.archived')=0
   AND (i.data IS NULL OR json_extract(i.data,'$.type') NOT IN ('comment','suggestion')) LIMIT 1`,
)
// A design keeps its layers in one piece.
const redrawn = db.prepare("SELECT 1 FROM projects WHERE id=? AND owner=? AND version>? AND coalesce(json_extract(data,'$.kind'),'design')='design' AND json_extract(data,'$.archived')=0")
const stale = (owner: string, item: Item) => {
  const s = item.source as Source | undefined
  return !!s?.file && !!(newer.get(s.file, owner, s.rev) ?? redrawn.get(s.file, owner, s.rev))
}

// Which files of a project show parts of others, and whether those are still as they were.
export function partsOf(owner: string, files: string[]) {
  const from = new Map<string, { file: string; uses: string; parts: number; outOfDate: number; gone?: true }>()
  const list = db.prepare(`SELECT data FROM items WHERE file=? AND data IS NOT NULL AND instr(data,'"source":{')>0`),
    there = db.prepare("SELECT 1 FROM projects WHERE id=? AND owner=? AND json_extract(data,'$.archived')=0")
  for (const file of files)
    for (const r of list.iterate(file)) {
      const item = JSON.parse(String(r.data)) as Item,
        uses = (item.source as Source | undefined)?.file
      if (!uses) continue
      const key = file + uses
      let one = from.get(key)
      if (!one) from.set(key, (one = { file, uses, parts: 0, outOfDate: 0, ...(there.get(uses, owner) ? {} : { gone: true }) }))
      one.parts++
      if (stale(owner, item)) one.outOfDate++
    }
  return [...from.values()]
}
// Everything that should not leave the house. `others` is whether the asker may know
// about other files.
export function checkFile(owner: string, p: Project, others = true) {
  const kind = kindOf(p),
    items = itemsOf(p),
    problems: Finding[] = kind.check(items, undefined, true)
  for (const item of items.values()) {
    const { id, type } = item
    const warn = (text: string, more?: Partial<Finding>) => problems.push({ id, level: 'warning', text, ...more })
    if (type === 'comment') {
      const said = (item.thread as { text: string }[])[0].text
      if (!item.done) warn('A comment is open: “' + said.slice(0, 80) + (said.length > 80 ? '…”' : '”'), kind.kind === 'sheet' && item.quote ? { cell: String(item.quote) } : undefined)
      continue
    }
    if (type === 'suggestion') {
      warn('A suggestion waits for an answer: ' + item.title)
      continue
    }
    const from = item.source as Source | undefined
    if (others && from?.ground !== undefined && from.look !== 'clear' && kind.host && groundKey(kind.host.ground(items, id)) !== from.ground)
      warn('What is behind this part of another file has another color now.', { refresh: true })
    if (from?.small && kind.host?.points && kind.host.points(items, item) * from.small < kind.host.least!)
      warn('The smallest letters in this picture are only ' + (Math.round(kind.host.points(items, item) * from.small * 10) / 10) + ' pt. Make it larger, or show a smaller part.')
    if (others && stale(owner, item)) warn('This part of another file is out of date.', typeof item.picture === 'string' ? { refresh: true } : undefined)
    // The sheet looks at its cells itself and says which one it is.
    if (type !== 'block' && !(kind.kind === 'doc' && type === 'table' && item.program)) {
      const bands = kind.kind === 'doc' && type === 'page' ? [item.header, item.firstHeader, item.footer, item.firstFooter] : []
      const left = leftover([kind.words(item), ...bands.flatMap((b) => Object.values(b ?? {}))].join('\n'))
      if (left) warn((bands.length || type === 'deck' ? 'The header or footer ' : 'This ') + left)
    }
    const fonts = new Set<string>(),
      links = new Set<string>()
    const inspect = (part: object) => {
      for (const [key, v] of Object.entries(part)) {
        if (v && typeof v === 'object') inspect(v)
        else if (typeof v !== 'string') continue
        else if (['font', 'heading', 'body'].includes(key) && v && !knownFamily(v)) fonts.add(v)
        else if (key === 'link') links.add(v)
      }
    }
    if (type !== 'block') inspect(item)
    for (const f of fonts) warn('The font “' + f + '” is missing. Another one is shown instead.')
    const wrong = [...links].filter((l) => badLink(l) || (l.startsWith('#') && !items.has(l.slice(1))))
    if (wrong.length) {
      const field = Array.isArray(item.runs) ? 'runs' : Array.isArray(item.text) ? 'text' : undefined
      const clean = field && (item[field] as Run[]).map(({ link, ...r }) => (link !== undefined && !wrong.includes(link) ? { ...r, link } : r))
      warn(badLink(wrong[0]) ?? 'A link goes to something that is no longer here.', clean ? { repair: [{ id, set: { [field!]: clean } }] } : undefined)
    }
  }
  const order = (v: Finding) => (v.level === 'error' ? 0 : 1)
  return { rev: p.version, problems: problems.sort((a, b) => order(a) - order(b)) }
}

// For agents: all repairs that are safe, in one go.
export async function repairFile(owner: string, p: Project, who: { by: string; agent?: string }, others = true) {
  const { problems } = checkFile(owner, p, others)
  let rev = p.version,
    fixed = 0
  const touched = new Set<string>(),
    edits: Edit[] = kindOf(p).mend?.(itemsOf(p)) ?? []
  if (edits.length) fixed = problems.length
  else for (const v of problems) {
    // Two repairs of one item could undo each other. The next check has the other one.
    if (!v.repair || v.repair.some((e) => touched.has(e.id))) continue
    v.repair.forEach((e) => touched.add(e.id))
    edits.push(...v.repair)
    fixed++
  }
  if (edits.length) {
    rev = edit(owner, p, edits, { ...who, label: 'Fixed what the check found' }).rev
    if (kindOf(p).mend) fixed = Math.max(1, fixed - checkFile(owner, p, others).problems.length)
  }
  for (const v of problems)
    if (v.refresh && !touched.has(v.id!))
      try {
        rev = (await renew(owner, p, v.id!, who)).rev
        fixed++
      } catch (e) {
        // It stays in the list.
        if (!(e instanceof Issue)) throw e
      }
  return { rev, fixed }
}
