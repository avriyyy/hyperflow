import type { Kind, Look } from '../../work/kind'
import { between, many, newId, type Edit, type Item } from '../../work/model'
import {
  face,
  level,
  mm,
  role,
  roles,
  settings,
  split,
  words,
  type Book,
  type Block,
  type Style,
  type Table,
  type TextBlock,
} from './data'
import { estimate, Layout } from './layout'

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(Reflect.get(a, k), Reflect.get(b, k)))
}
function appearance(b: TextBlock, book: Book) {
  const f = face(book.styles, role(b), b.format),
    r = b.runs.find((r) => r.text.trim())
  if (r) {
    if (r.font) f.font = r.font
    if (r.size) f.size = r.size
    if (r.bold != null) f.weight = r.bold ? 700 : 400
    if (r.color) f.color = r.color
    if (r.italic != null) f.italic = r.italic
  }
  return f
}
function classify(book: Book) {
  const texts = book.blocks.filter((b): b is TextBlock => b.type === 'text' && !!words(b).trim())
  const body = face(book.styles)
  const candidates = texts.filter((b) => {
    if (role(b) !== 'body' || words(b).length > 130) return false
    const f = appearance(b, book)
    return f.size > body.size + 1 || (f.weight >= 600 && b.runs.every((r) => !r.text.trim() || (r.bold ?? f.weight >= 600)))
  })
  const sizes = [...new Set(candidates.map((b) => appearance(b, book).size))].sort((a, b) => b - a)
  const title =
    candidates[0] === texts[0] &&
    candidates.length &&
    sizes.length > 1 &&
    appearance(candidates[0], book).size === sizes[0] &&
    sizes[0] >= body.size * 1.65
  const prominent = new Set(candidates)
  const groups = new Map<string, TextBlock[]>(),
    heads: { id: string; text: string; depth: number }[] = []
  for (const b of texts) {
    let key = role(b)
    if (prominent.has(b)) {
      const i = sizes.indexOf(appearance(b, book).size)
      key = title && b === texts[0] ? 'title' : 'heading' + Math.max(1, Math.min(4, i + (title ? 0 : 1)))
    }
    if (level(key)) heads.push({ id: b.id, text: words(b), depth: level(key) })
    const group = groups.get(key) ?? []
    group.push(b)
    groups.set(key, group)
  }
  return { groups, heads }
}
const tableLook = (t: Table) => ({
  header: !!t.header,
  border: t.border ?? '#a0a5ae',
  stroke: t.stroke ?? 0.5,
  fill: t.fill ?? '#ffffff',
  headFill: t.headFill ?? t.rows[0]?.[0]?.fill ?? '#eef0f3',
})
function logo(book: Book) {
  return book.blocks.find((b, i) => b.type === 'image' && (b.fixed || (i < 3 && (!b.caption || /logo/i.test(b.alt ?? ''))))) as
    Extract<Block, { type: 'image' }> | undefined
}
// Where a picture stands on its page. One that hangs on a paragraph would stand elsewhere next to other words.
function placed(book: Book, b: Extract<Block, { type: 'image' }>) {
  if (b.fixed?.from !== 'paragraph') return b
  const at = book.blocks.indexOf(b)
  const box = new Layout({ ...book, blocks: book.blocks.slice(0, at + 1) }, estimate).frames[at].boxes[0]
  const { from: _, ...fixed } = b.fixed
  return { ...b, fixed: { ...fixed, y: Math.round((box.y / mm) * 100) / 100, page: box.p + 1 } }
}
// What a reader would say about the look of some words, in the units of the page.
function telling(f: ReturnType<typeof face>) {
  const at = [f.left && 'left ' + f.left, f.right && 'right ' + f.right, f.first && (f.first > 0 ? 'first line ' : 'hanging ') + Math.abs(f.first)].filter(Boolean)
  return [
    { left: 'Left', center: 'Centered', right: 'Right', justify: 'Justified' }[f.align],
    'line spacing ' + f.line,
    ...(at.length ? ['indent ' + at.join(', ') + ' mm'] : []),
    ...(f.before || f.after ? ['space ' + f.before + ' pt before and ' + f.after + ' pt after'] : []),
    ...(f.color.toLowerCase() === '#000000' ? [] : ['color ' + f.color]),
    ...(f.numbering === 'none' ? [] : [f.marker ? 'numbered ' + f.marker : f.numbering + ' numbering']),
  ].join(', ') + '.'
}
const label = (key: string) => key.replace(/(\D)(\d)/, '$1 $2').replace(/^./, (s) => s.toUpperCase())
const omitId = ({ id: _, at: __, type: ___, ...v }: Item) => v
const pageGroups = {
  paper: ['paper', 'landscape'],
  margins: ['top', 'right', 'bottom', 'left'],
  columns: ['columns', 'gap'],
  language: ['language'],
  header: ['header', 'firstHeader'],
  footer: ['footer', 'firstFooter'],
  first: ['differentFirst'],
  numbers: ['numbers', 'start'],
}
export const look: NonNullable<Kind['look']> = (items) => {
  const book = split(items),
    p = settings(book.page),
    { groups, heads } = classify(book),
    findings: Look['findings'] = []
  function add(key: string, title: string, detail: string, value: unknown) {
    findings.push({ key, title: title.slice(0, 140), detail, value })
  }
  const titles = {
    paper: p.paper + ' ' + (p.landscape ? 'landscape' : 'portrait'),
    margins: 'Margins ' + [p.top, p.right, p.bottom, p.left].join(' / ') + ' mm',
    columns: p.columns + ' column' + (p.columns === 1 ? '' : 's'),
    language: 'Language ' + p.language,
    header: 'Running header',
    footer: 'Running footer',
    first: p.differentFirst ? 'Separate first page' : 'Same first page',
    numbers: 'Page numbers in ' + p.numbers + ' starting at ' + p.start,
  }
  for (const [key, props] of Object.entries(pageGroups)) {
    const fields = key === 'paper' && p.paper === 'custom' ? [...props, 'width', 'height'] : props
    add(
      key,
      titles[key as keyof typeof titles],
      'Match the reference document’s ' + (key === 'first' ? 'first-page treatment' : key) + '.',
      Object.fromEntries(fields.map((k) => [k, Reflect.get(p, k) ?? null])),
    )
  }
  const first = logo(book), image = first && placed(book, first)
  if (image) {
    const pos = image.fixed
      ? 'at the ' + (image.fixed.y * mm < p.h / 2 ? 'top' : 'bottom') + ' ' + (Math.abs((image.fixed.x + image.width / 2) * mm - p.w / 2) < 6 * mm ? 'center' : image.fixed.x * mm < p.w / 2 ? 'left' : 'right')
      : (image.wrap ?? image.align ?? 'left')
    add(
      'logo',
      'Logo ' + pos + ', ' + image.width + ' mm wide',
      image.fixed
        ? 'Position ' + image.fixed.x + ' mm from the left and ' + image.fixed.y + ' mm from the top.'
        : 'Keep the reference letterhead alignment.',
      omitId(image),
    )
  }
  if (groups.has('title')) {
    const names = ['title', ...(groups.has('subtitle') ? ['subtitle'] : [])]
    add(
      'titleBlock',
      names.length === 1 ? 'Title block' : 'Title and subtitle',
      'Identify the opening lines without copying the reference title.',
      names,
    )
  }
  const line = book.blocks.slice(0, 5).find((b) => b.type === 'line')
  if (line && image) add('letterhead', 'Rule below the letterhead', 'Separate the letterhead from the message.', omitId(line))
  for (const key of new Set(['body', ...Object.keys(book.styles.names ?? {}), ...groups.keys()])) {
    const paragraphs = groups.get(key) ?? []
    let f = face(book.styles, key)
    if (paragraphs.length) {
      const choices = new Map<string, number>()
      for (const b of paragraphs) {
        const a = appearance(b, book),
          s = JSON.stringify(a)
        choices.set(s, (choices.get(s) ?? 0) + Math.max(1, words(b).length))
      }
      f = JSON.parse([...choices].sort((a, b) => b[1] - a[1])[0][0])
    }
    add(
      'style.' + key,
      label(key) + ' in ' + f.font + ' ' + f.size + ' pt' + (f.weight >= 600 ? ' bold' : '') + (f.italic ? ' italic' : ''),
      telling(f),
      f,
    )
  }
  const table = book.blocks.find((b): b is Table => b.type === 'table' && !b.program)
  if (table) add('table', 'Table borders and fills', 'Give data tables the same header and grid treatment.', tableLook(table))
  const signature = book.blocks.find((b) => b.type === 'signature')
  if (signature)
    add(
      'signature',
      signature.signers.length + ' signature column' + (signature.signers.length === 1 ? '' : 's'),
      'Reserve the same signing space without copying personal details.',
      {
        space: signature.space ?? 17,
        signers: signature.signers.map((s) => Object.fromEntries(Object.keys(s).map((k) => [k, '{{' + k + '}}']))),
      },
    )
  if (heads.length)
    add(
      'sections',
      'Section order',
      'Arrange matching sections as in the reference.',
      heads.map(({ text, depth }) => ({ text, depth })),
    )
  return { kind: 'doc', findings }
}
function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/^(?:bab\s+[ivxlcdm]+|[\d.]+|[a-z]\.)\s+/i, '')
    .trim()
}
export const borrow: NonNullable<Kind['borrow']> = (items, source, picture) => {
  if (source.kind !== 'doc') return []
  const book = split(items),
    { blocks, page, styles } = book,
    p = settings(page),
    { groups, heads } = classify(book)
  const suggestions: ReturnType<NonNullable<Kind['borrow']>> = []
  const sourceStyles = new Set(source.findings.map((f) => f.key))
  const opening = source.findings.find((f) => f.key === 'titleBlock')?.value as string[] | undefined
  // A title is often just a large, bold first paragraph in an imported file.
  if (opening && !groups.has('title')) {
    const b = blocks.find((b): b is TextBlock => b.type === 'text' && !!words(b).trim())
    if (b && role(b) === 'body' && words(b).length <= 130 && appearance(b, book).size > face(styles).size + 1) {
      for (const [key, list] of groups)
        groups.set(
          key,
          list.filter((v) => v !== b),
        )
      groups.set('title', [b])
    }
  }
  for (const { key, title, detail: why, value } of source.findings) {
    const edits: Edit[] = []
    let on: string | undefined = blocks[0]?.id
    const set = (id: string, fields: Record<string, unknown>) => {
      if (Object.keys(fields).length) edits.push({ id, set: fields })
    }
    if (Object.hasOwn(pageGroups, key)) {
      set(page.id, Object.fromEntries(Object.entries(value as Item).filter(([k, v]) => !same(Reflect.get(p, k) ?? null, v))))
    } else if (key === 'titleBlock') {
      let at = blocks.find((b) => b.type === 'text')?.at
      for (const name of value as string[]) {
        const existing = groups.get(name)?.[0]
        if (existing) {
          if (role(existing) !== name) set(existing.id, { style: name })
          at = existing.at
          on = existing.id
        } else {
          const empty = blocks.find((b) => b.type === 'text' && !words(b) && b.at === at)
          if (empty && name === 'title') set(empty.id, { style: name, runs: [{ text: '{{title}}' }] })
          else {
            const next = name === 'title' ? at : blocks.find((b) => !at || b.at > at)?.at
            at = between(name === 'title' ? undefined : at, next)
            edits.push({ id: newId(), data: { type: 'text', at, style: name, runs: [{ text: '{{' + name + '}}' }] } })
          }
        }
      }
    } else if (key === 'letterhead') {
      const line = blocks.slice(0, 5).find((b) => b.type === 'line')
      if (line) {
        if (!same(omitId(line), value)) edits.push({ id: line.id, data: { type: 'line', at: line.at, ...(value as object) } })
      } else {
        const first = blocks.find((b) => b.type === 'text')
        edits.push({
          id: newId(),
          data: { type: 'line', at: between(first?.at, blocks.find((b) => first && b.at > first.at)?.at), ...(value as object) },
        })
      }
    } else if (key.startsWith('style.')) {
      const n = key.slice(6),
        f = value as Style,
        group = groups.get(n) ?? []
      if (n === 'heading1' && !sourceStyles.has('style.title'))
        group.push(...(groups.get('title') ?? []).filter((b) => role(b) !== 'title'))
      if (!same(face(styles, n), f) || (!Object.hasOwn(roles, n) && !styles.names?.[n])) set(styles.id, { ['names/' + n]: f })
      on = group[0]?.id ?? on
      for (const b of group) {
        const changes: Record<string, unknown> = {}
        if (role(b) !== n && !opening?.includes(n)) changes.style = n
        if (b.format && Object.keys(b.format).some((k) => Reflect.get(b.format!, k) !== Reflect.get(f, k))) changes.format = null
        const uniformBold = b.runs.every((x) => x.bold === b.runs[0]?.bold)
        const runs = b.runs.map((r) => {
          const result = { ...r }
          if (r.font && r.font !== f.font) delete result.font
          if (r.size && r.size !== f.size) delete result.size
          if (r.color && r.color !== f.color) delete result.color
          if (n !== 'body' && uniformBold && r.bold !== undefined && r.bold !== (f.weight ?? 400) >= 600) delete result.bold
          return result
        })
        if (!same(runs, b.runs)) changes.runs = runs
        set(b.id, changes)
      }
    } else if (key === 'logo') {
      const old = logo(book),
        v = value as Record<string, unknown>
      const next = { ...v, picture: old?.picture === v.picture ? v.picture : picture(String(v.picture)) }
      if (old) {
        on = old.id
        if (!same(omitId(old), next)) edits.push({ id: old.id, data: { type: 'image', at: old.at, ...next } })
      } else edits.push({ id: newId(), data: { type: 'image', at: between(undefined, blocks[0]?.at), ...next } })
    } else if (key === 'table') {
      for (const b of blocks)
        if (b.type === 'table' && !b.program && !same(tableLook(b), value)) {
          if (!edits.length) on = b.id
          set(b.id, value as Item)
        }
    } else if (key === 'signature') {
      const b = blocks.find((b) => b.type === 'signature'),
        v = value as Extract<Block, { type: 'signature' }>
      if (!b) {
        on = blocks.at(-1)?.id
        edits.push({ id: newId(), data: { type: 'signature', at: between(blocks.at(-1)?.at), ...(value as object) } })
      } else {
        on = b.id
        const signers = v.signers.map((s, i) => ({ ...s, ...b.signers[i] })).concat(b.signers.slice(v.signers.length))
        if (!same(signers, b.signers) || (b.space ?? 17) !== v.space) set(b.id, { signers, space: v.space })
      }
    } else if (key === 'sections') {
      const order = (value as { text: string; depth: number }[]).filter((h) => h.depth === 1).map((h) => normalize(h.text))
      const sections = heads
        .filter((h) => h.depth === 1)
        .map((h) => ({ index: blocks.findIndex((b) => b.id === h.id), rank: order.indexOf(normalize(h.text)) }))
      const chunks = sections.map((s, i) => ({ rank: s.rank, list: blocks.slice(s.index, sections[i + 1]?.index) }))
      const matches = chunks.filter((c) => c.rank >= 0).sort((a, b) => a.rank - b.rank)
      const sorted = chunks.flatMap((c) => (c.rank < 0 ? c.list : matches.shift()!.list))
      if (sorted.length && sorted.some((b, i) => blocks[i + sections[0].index] !== b)) {
        on = sorted[0].id
        const keys = many(sorted.length, blocks[sections[0].index - 1]?.at, between(blocks.at(-1)?.at))
        sorted.forEach((b, i) => {
          if (b.at !== keys[i]) set(b.id, { at: keys[i] })
        })
      }
    }
    for (let i = 0; i < edits.length; i += 500) suggestions.push({ title, why, on, edits: edits.slice(i, i + 500) })
  }
  return suggestions
}
