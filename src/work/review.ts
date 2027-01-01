import { knownFamily } from '../studio/fonts'
import { groundKey, type Kind, type Run, type Source } from './kind'
import { badLink, leftover } from './leftover'
import type { Item, Items, Problem } from './model'

// A repair goes with edits. `refresh` is a picture of another file that can be made again.
export type Finding = Problem & { refresh?: true }
// Everything that should not leave the house. `stale` looks at the files parts came from, where
// somebody can and may.
export function review(kind: Kind, items: Items, stale?: (item: Item) => boolean): Finding[] {
  const problems: Finding[] = kind.check(items, undefined, true)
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
    if (stale && from?.ground !== undefined && from.look !== 'clear' && kind.host && groundKey(kind.host.ground(items, id)) !== from.ground)
      warn('What is behind this part of another file has another color now.', { refresh: true })
    if (from?.small && kind.host?.points && kind.host.points(items, item) * from.small < kind.host.least!)
      warn('The smallest letters in this picture are only ' + (Math.round(kind.host.points(items, item) * from.small * 10) / 10) + ' pt. Make it larger, or show a smaller part.')
    if (stale?.(item)) warn('This part of another file is out of date.', typeof item.picture === 'string' ? { refresh: true } : undefined)
    // The sheet looks at its cells itself and says which one it is.
    if (type !== 'block') {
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
  return problems.sort((a, b) => order(a) - order(b))
}

