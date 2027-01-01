import { between, childrenOf, itemId, run, type Items } from '../../work/model'
import { pages, ref, type Block, type Link, type Page, type End } from './schema'
import { arrange } from './layout'
import { Notes } from './notes'

const clean = (s: string) =>
  s
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
const forms: Record<string, string> = {
  '([': 'rounded',
  '(': 'rounded',
  '((': 'ellipse',
  '[': 'rectangle',
  '{': 'diamond',
  '{{': 'hexagon',
  '[(': 'cylinder',
  '[/': 'parallelogram',
}
const card: Record<string, Link['end']> = {
  '||': 'one',
  '|o': 'zeroOne',
  'o|': 'zeroOne',
  '}|': 'oneMany',
  '|{': 'oneMany',
  'o{': 'zeroMany',
  '}o': 'zeroMany',
}
const uml: Record<string, Link['start']> = {
  '<|': 'inheritance',
  '|>': 'inheritance',
  '*': 'composition',
  o: 'aggregation',
  '<': 'open',
  '>': 'open',
}
export function parseMermaid(source: string) {
  const lines = source
    .replace(/^\s*```mermaid|\s*```\s*$/g, '')
    .replace(/#(\d+);/g, '#$1\u0001')
    .split(/\r?\n|;/)
    .map((l) => l.replaceAll('\u0001', ';').replace(/%%.*$/, '').trimEnd())
    .filter((l) => l.trim())
  const [header, direction] = lines.shift()?.trim().split(/\s+/) ?? []
  const syntax = header === 'graph' ? 'flowchart' : header === 'stateDiagram' ? 'stateDiagram-v2' : (header as Page['syntax'])
  if (!syntax || !['flowchart', 'sequenceDiagram', 'classDiagram', 'stateDiagram-v2', 'erDiagram', 'mindmap'].includes(syntax))
    throw Error('Start with flowchart, sequenceDiagram, classDiagram, stateDiagram-v2, erDiagram or mindmap.')
  let at = 'a0'
  const page: Page = {
    type: 'page',
    name: 'Page 1',
    id: 'page',
    at,
    syntax,
    direction: direction === 'LR' || direction === 'RL' || syntax === 'mindmap' ? 'LR' : 'TB',
  }
  const items: Items = new Map([[page.id, page]]),
    notes = new Notes(),
    ids = new Map<string, string>(),
    stack = ['page']
  const participants: Block[] = [],
    levels: { indent: number; id: string }[] = [],
    active = new Map<string, number[]>()
  let y = 112,
    table: Extract<Block, { type: 'table' }> | undefined
  function makeId(name: string) {
    let id = itemId.test(name) ? name : 'n' + items.size
    while (items.has(id)) id = 'n' + id.slice(-56) + '_' + items.size
    return id
  }
  function node(key: string, label?: string, shape?: string, type = 'shape') {
    let n = items.get(ids.get(key) ?? '') as Block | undefined
    if (!n) {
      const id = makeId(key)
      ids.set(key, id)
      n = {
        id,
        type,
        in: stack.at(-1),
        at: (at = between(at)),
        text: [{ text: label ?? key }],
        ...(type === 'table' ? { rows: [] } : type === 'group' ? { kind: 'container' } : {}),
      } as Block
      items.set(id, n)
      if (syntax === 'sequenceDiagram') {
        n.x = participants.length * 248
        n.y = 0
        n.w = 180
        n.h = 60
        participants.push(n)
      }
    }
    if (label !== undefined) n.text = [{ text: label }]
    if (shape && n.type === 'shape') n.shape = shape as typeof n.shape
    return n
  }
  function edge(a: string, b: string, extra: Partial<Link> = {}) {
    const id = makeId('e' + items.size)
    items.set(id, { id, type: 'link', in: 'page', at: (at = between(at)), from: { id: a }, to: { id: b }, ...extra })
  }
  function token(s: string) {
    const m = s.trim().match(/^([\w.-]+)\s*(?:(\(\[|\(\(|\[\(|\[\/|\{\{|[({\[])(.*?)(?:\]\)|\)\)|\)\]|\/\]|\}\}|[)\]}]))?$/)
    if (!m) throw Error('Cannot read the node “' + s.slice(0, 60) + '”.')
    return node(m[1], m[2] ? clean(m[3]) : undefined, forms[m[2]])
  }
  function activation(key: string, start: boolean) {
    const n = node(key)
    if (n.type !== 'shape') return
    const list = active.get(key) ?? []
    if (start) list.push(Math.max(68, y - 56))
    else if (list.length) (n.activation ??= []).push([list.pop()!, y - 48])
    active.set(key, list)
  }
  for (const raw of lines) {
    const line = raw.trim()
    if (/^direction\s+/.test(line)) {
      page.direction = /LR|RL/.test(line) ? 'LR' : 'TB'
      continue
    }
    let m: RegExpMatchArray | null
    if (syntax === 'mindmap') {
      const indent = raw.search(/\S/)
      while (levels.length && levels.at(-1)!.indent >= indent) levels.pop()
      const n = /^[\w.-]+[({\[]/.test(line) ? token(line) : node('topic' + items.size, clean(line.replace(/^\((.*)\)$/, '$1')))
      if (levels.length) edge(levels.at(-1)!.id, n.id, { end: 'none', line: 'curved' })
      levels.push({ indent, id: n.id })
      continue
    }
    if (syntax === 'sequenceDiagram') {
      if ((m = line.match(/^(participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/i)))
        node(m[2], m[3] && clean(m[3]), m[1] === 'actor' ? 'actor' : undefined)
      else if ((m = line.match(/^(activate|deactivate)\s+(.+)$/))) activation(m[2], m[1] === 'activate')
      else if ((m = line.match(/^([\w.]+)\s*(--?)(>>?|x|\))([+-]?)\s*([\w.]+)\s*:\s*(.*)$/))) {
        const a = node(m[1]),
          b = node(m[5])
        edge(a.id, b.id, {
          message: y,
          label: clean(m[6]),
          line: 'straight',
          end: m[3] === '>>' ? 'arrow' : 'open',
          dash: m[2] === '--' ? 'dashed' : 'solid',
        })
        y += 56
        if (m[4]) activation(m[4] === '+' ? m[5] : m[1], m[4] === '+')
      } else notes.add('Sequence fragments, notes and directives outside simple messages were skipped.')
      continue
    }
    if (syntax === 'erDiagram' || syntax === 'classDiagram') {
      const er = syntax === 'erDiagram'
      const entity = (k: string) => node(k, undefined, undefined, 'table') as Extract<Block, { type: 'table' }>
      const row = (t: typeof table, s: string) => {
        const [kind, name, key] = s.trim().split(/\s+/)
        if (t) t.rows.push(er ? { name: name ?? kind, type: name ? kind : '', ...(key ? { key } : {}) } : { name: s.trim() })
      }
      if (line === '}') {
        table = undefined
        continue
      }
      if (table) {
        row(table, line)
        continue
      }
      if ((m = line.match(/^(?:class\s+)?([\w.-]+)\s*\{(.*)$/))) {
        table = entity(m[1])
        if (m[2].endsWith('}')) {
          if (m[2].length > 1) row(table, m[2].slice(0, -1))
          table = undefined
        }
      } else if (er && (m = line.match(/^([\w.-]+)\s+([|o}]{2})(--|\.\.)([|o{]{2})\s+([\w.-]+)(?:\s*:\s*(.*))?$/))) {
        edge(entity(m[1]).id, entity(m[5]).id, {
          start: card[m[2]],
          end: card[m[4]],
          dash: m[3] === '..' ? 'dashed' : 'solid',
          label: clean(m[6] ?? ''),
        })
      } else if (
        !er &&
        (m = line.match(/^([\w.]+)\s*(?:"([^"]*)"\s*)?(<\||[<*o]?)(--|\.\.)(\|>|[>*o]?)\s*(?:"([^"]*)"\s*)?([\w.]+)(?:\s*:\s*(.*))?$/))
      ) {
        edge(entity(m[1]).id, entity(m[7]).id, {
          start: uml[m[3]] ?? 'none',
          end: uml[m[5]] ?? 'none',
          dash: m[4] === '..' ? 'dashed' : 'solid',
          label: clean(m[8] ?? ''),
          startLabel: m[2] ?? '',
          endLabel: m[6] ?? '',
        })
      } else if ((m = line.match(/^([\w.-]+)\s*:\s*(.+)$/))) row(entity(m[1]), m[2])
      else if ((m = line.match(/^(?:class\s+)?([\w.-]+)$/))) entity(m[1])
      else notes.add('Unsupported class members or entity directives were skipped.')
      continue
    }
    if (syntax === 'stateDiagram-v2') {
      const state = (key: string, first: boolean) => {
        if (key !== '[*]') return node(key)
        const n = node(first ? 'initial' : 'final', '', 'ellipse')
        Object.assign(n, { w: 22, h: 22, fill: first ? '#38455e' : '#ffffff', weight: first ? 1 : 5 })
        return n
      }
      if ((m = line.match(/^(\[\*\]|[\w.-]+)\s*-->\s*(\[\*\]|[\w.-]+)(?:\s*:\s*(.*))?$/)))
        edge(state(m[1], true).id, state(m[2], false).id, { label: clean(m[3] ?? '') })
      else if ((m = line.match(/^state\s+"(.+)"\s+as\s+([\w.-]+)$/))) node(m[2], clean(m[1]))
      else if ((m = line.match(/^([\w.-]+)\s*:\s*(.+)$/))) node(m[1], clean(m[2]))
      else if (/^[\w.-]+$/.test(line)) node(line)
      else notes.add('Compound state syntax and notes were skipped.')
      continue
    }
    if ((m = line.match(/^subgraph\s+(.+)$/))) {
      const title = m[1].match(/^([\w.-]+)\s*\[(.*)\]$/)
      stack.push(node(title?.[1] ?? m[1], clean(title?.[2] ?? m[1]), undefined, 'group').id)
      continue
    }
    if (line === 'end') {
      if (stack.length > 1) stack.pop()
      continue
    }
    if (/^(style |classDef |class |click |linkStyle |%%)/.test(line)) {
      notes.add('Flowchart styling and click actions were skipped.')
      continue
    }
    const chunks = line.replace(/--\s+(.+?)\s+-->/g, '-->|$1|').split(/\s*(<-->|-->|---|-\.->|==>)(?:\|([^|]*)\|)?\s*/)
    let prev = token(chunks[0])
    for (let i = 1; i < chunks.length; i += 3) {
      const next = token(chunks[i + 2])
      edge(prev.id, next.id, {
        ...(chunks[i + 1] ? { label: clean(chunks[i + 1]) } : {}),
        ...(chunks[i] === '---'
          ? { end: 'none' }
          : chunks[i] === '<-->'
            ? { start: 'arrow' }
            : chunks[i] === '-.->'
              ? { dash: 'dashed' }
              : chunks[i] === '==>'
                ? { weight: 3 }
                : {}),
      })
      prev = next
    }
  }
  if (items.size === 1) throw Error('No diagram items found.')
  if (syntax === 'sequenceDiagram') {
    for (const [key, list] of active) while (list.length) activation(key, false)
    for (const n of participants) n.lifeline = y - 60
  } else {
    const edits = arrange(items, page, syntax === 'mindmap' ? 'mindmap' : page.direction)
    run(items, edits).now.forEach((v, id) => v && items.set(id, v))
  }
  if (direction === 'RL' || direction === 'BT') notes.add('The reading direction was reversed.')
  return { items: [...items.values()], notes: notes.list() }
}

const safe = (s: string) => s.replace(/[;"|<>#]/g, (c) => '#' + c.charCodeAt(0) + ';').replaceAll('\n', '<br/>')
const formatCard = (side: Link['start'], start: boolean) =>
  Object.keys(card).find((k) => card[k] === side && (start ? !k.includes('{') && !k.startsWith('o') : !k.includes('}') && !k.endsWith('o'))) ??
  (start ? '||' : 'o{')
export function mermaid(items: Items) {
  const page = pages(items)[0],
    syntax = page.syntax ?? 'flowchart',
    inside = childrenOf(items.values())
  const output: string[] = [syntax + (syntax === 'flowchart' ? ' ' + (page.direction ?? 'LR') : '')]
  const notes = new Notes()
  if (page.look === 'sketch' || page.font || page.background) notes.add('Page styling was omitted.')
  if (pages(items).length > 1) notes.add('Only the first page is exported.')
  const nodes: Block[] = [],
    links: Link[] = []
  function collect(parent: string) {
    for (const v of inside.get(parent) ?? []) {
      if (v.hidden) continue
      if (v.type === 'link') links.push(v as Link)
      else if (v.type === 'group') {
        notes.add('Groups were flattened.')
        collect(v.id)
      } else if (v.type === 'ink' || v.shape === 'picture') notes.add('Ink and pictures were omitted.')
      else {
        const n = v as Exclude<Block, { type: 'ink' }>
        if (n.fill || n.stroke || n.color || n.role || n.font || n.size || n.gradient || n.opacity !== undefined && n.opacity < 1 ||
            n.text?.some((r) => r.bold || r.italic || r.underline || r.mark || r.color || r.font)) notes.add('Some shape and label styling was omitted.')
        if (n.pinned || n.rotation || n.flipX || n.flipY) notes.add('Manual shape placement was omitted.')
        nodes.push(n)
      }
    }
  }
  collect(page.id)
  const names = new Map<string, string>(),
    used = new Set<string>()
  for (const n of nodes) {
    let id = /^[a-zA-Z_][\w]*$/.test(n.id) && !['end', 'class', 'state', 'subgraph'].includes(n.id) ? n.id : 'N' + names.size
    while (used.has(id)) id += '_'
    used.add(id)
    names.set(n.id, id)
  }
  const name = (e: End) => names.get(ref(e) ?? '')
  const label = (n: Block) => safe(n.type === 'ink' ? '' : (n.text?.map((r) => r.text).join('') ?? n.id))
  if (syntax === 'mindmap') {
    const seen = new Set<string>()
    function branch(n: Block, d: number) {
      if (seen.has(n.id) || d > 100) return
      seen.add(n.id)
      const [l, r] = n.shape === 'ellipse' ? ['((', '))'] : n.shape === 'rectangle' ? ['[', ']'] : ['(', ')']
      output.push('  '.repeat(d) + names.get(n.id) + l + '"' + label(n) + '"' + r)
      for (const l of links)
        if (ref(l.from) === n.id) {
          const child = items.get(ref(l.to) ?? '')
          if (child) branch(child as Block, d + 1)
        }
    }
    if (nodes.length) branch(nodes[0], 1)
    if (seen.size < nodes.length) notes.add('Only the tree reachable from the first topic was included.')
  } else {
    for (const n of nodes) {
      const id = names.get(n.id)!,
        s = label(n)
      if (syntax === 'sequenceDiagram') output.push('  ' + (n.shape === 'actor' ? 'actor ' : 'participant ') + id + ' as ' + s)
      else if (syntax === 'classDiagram' || syntax === 'erDiagram') {
        const er = syntax === 'erDiagram'
        output.push('  ' + (er ? '' : 'class ') + id)
        if (n.type === 'table' && n.rows.length) {
          output[output.length - 1] += ' {'
          for (const r of n.rows) output.push('    ' + (er ? [r.type ?? 'string', r.name, r.key].filter(Boolean).join(' ') : r.name))
          output.push('  }')
        }
      } else if (syntax === 'stateDiagram-v2') {
        if (!['initial', 'final'].includes(id)) output.push('  state "' + s + '" as ' + id)
      } else {
        const shape = n.type === 'shape' ? (n.shape ?? 'rounded') : 'rectangle'
        const op = Object.keys(forms).find((k) => forms[k] === shape) ?? '['
        const close = Array.from(op)
          .reverse()
          .map((c) => ({ '(': ')', '[': ']', '{': '}', '/': '/' })[c])
          .join('')
        output.push('  ' + id + op + '"' + s + '"' + close)
        if (n.type === 'table' || !Object.values(forms).includes(shape)) notes.add('Unsupported symbols and tables became labeled boxes.')
      }
    }
    for (const l of links) {
      const a = name(l.from),
        b = name(l.to),
        s = safe(l.label ?? '')
      if (!a || !b) {
        notes.add('Links without two named endpoints were omitted.')
        continue
      }
      const dashed = l.dash === 'dashed'
      if (l.via?.length || [l.from, l.to].some((e) => 'id' in e && (e.row !== undefined || e.side || e.anchor)))
        notes.add('Manual routes and attachment points were omitted.')
      if (syntax !== 'classDiagram' && (l.startLabel || l.endLabel)) notes.add('An end label was omitted.')
      if (l.stroke || l.role || l.dashPattern || l.dash === 'dotted' || l.opacity !== undefined && l.opacity < 1)
        notes.add('Some line styling was omitted.')
      const unsupported = syntax === 'classDiagram' ? ['circle', 'one', 'many', 'oneMany', 'zeroOne', 'zeroMany']
        : syntax === 'erDiagram' ? ['arrow', 'open', 'circle', 'inheritance', 'aggregation', 'composition']
        : ['circle', 'inheritance', 'aggregation', 'composition', 'one', 'many', 'oneMany', 'zeroOne', 'zeroMany']
      if (unsupported.includes(l.start ?? 'none') || unsupported.includes(l.end ?? 'arrow')) notes.add('An unsupported arrowhead was simplified.')
      let arrow = ''
      switch (syntax) {
        case 'sequenceDiagram': {
          arrow = a + (dashed ? '--' : '-') + (l.end === 'open' ? '>' : '>>') + b + ': ' + s
          break
        }
        case 'stateDiagram-v2':
          arrow = (a === 'initial' ? '[*]' : a) + ' --> ' + (b === 'final' ? '[*]' : b) + (s ? ' : ' + s : '')
          break
        case 'erDiagram':
          arrow = a + ' ' + formatCard(l.start, true) + (dashed ? '..' : '--') + formatCard(l.end, false) + ' ' + b + ' : "' + s + '"'
          break
        case 'classDiagram': {
          const head = (h: Link['end'], start: boolean) =>
            h === 'inheritance'
              ? start
                ? '<|'
                : '|>'
              : h === 'composition'
                ? '*'
                : h === 'aggregation'
                  ? 'o'
                  : h === 'open' || h === 'arrow'
                    ? start
                      ? '<'
                      : '>'
                    : ''
          arrow =
            a +
            (l.startLabel ? ' "' + safe(l.startLabel) + '"' : '') +
            ' ' +
            head(l.start, true) +
            (dashed ? '..' : '--') +
            head(l.end, false) +
            ' ' +
            (l.endLabel ? '"' + safe(l.endLabel) + '" ' : '') +
            b +
            (s ? ' : ' + s : '')
          break
        }
        default:
          arrow =
            a +
            ' ' +
            (dashed ? '-.->' : l.end === 'none' ? '---' : l.start === 'arrow' ? '<-->' : l.weight === 3 ? '==>' : '-->') +
            (s ? '|"' + s + '"|' : '') +
            ' ' +
            b
      }
      output.push('  ' + arrow)
      if (syntax === 'sequenceDiagram') {
        for (const [id, n] of [
          [a, items.get(ref(l.from)!)],
          [b, items.get(ref(l.to)!)],
        ] as const)
          if (n?.type === 'shape') {
            const spans = (n as Extract<Block, { type: 'shape' }>).activation ?? []
            for (const [start, end] of spans) {
              if (start === l.message) output.push('  activate ' + id)
              if (end === (l.message ?? 0) + 8) output.push('  deactivate ' + id)
            }
          }
      }
    }
  }
  return { data: output.join('\n') + '\n', notes: notes.list() }
}
