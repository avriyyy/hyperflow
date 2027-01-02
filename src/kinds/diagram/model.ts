import type { Kind, Look } from '../../work/kind'
import { childrenOf, newId, run, type Edit, type Items, type Problem } from '../../work/model'
import { schema, words, pages, paint, ref, colors, type Page, type Link, type Point, type Block, type End } from './schema'
import { scene, hits, type Scene } from './geometry'
import { arrange, overlaps } from './layout'
import { draw, linkLabels, wrap } from './render'
import { guide } from './guide'
import { fitLabel, flowNode } from './compact'
import { onPaper } from './ground'
import { over } from '../../work/legible'
import { host } from './host'
import { piece } from './piece'

const members = ['shape', 'table', 'link', 'group', 'ink']
function luminance(c: string) {
  const alpha = c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1
  const [r, g, b] = [1, 3, 5]
    .map((i) => 1 - alpha + (alpha * parseInt(c.slice(i, i + 2), 16)) / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
  return 0.05 + r * 0.2126 + g * 0.7152 + b * 0.0722
}
function crossings(s: Scene) {
  const sign = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)
  let count = 0
  for (const e of s.entries.values())
    if (e.points)
      for (const f of s.index.near(e.box)) {
        if (!f.points || e.index >= f.index || !overlaps(e.box, f.box)) continue
        for (let i = 1; i < e.points.length; i++)
          for (let j = 1; j < f.points.length; j++) {
            const a = e.points[i - 1],
              b = e.points[i],
              c = f.points[j - 1],
              d = f.points[j]
            if (sign(a, b, c) * sign(a, b, d) < 0 && sign(c, d, a) * sign(c, d, b) < 0) count++
          }
      }
  return count
}
function check(items: Items, changed?: Set<string>, ready = false) {
  const out: Problem[] = [],
    inside = childrenOf(items.values()),
    all = pages(items)
  if (!all.length) out.push({ level: 'error', text: 'Add a page.' })
  for (const page of all) {
    if (!inside.has(page.id)) continue
    const s = scene(items, page, inside),
      labels = new Map<string, string>()
    const touched = (id: string) => !changed || changed.has(id) || changed.has(page.id)
    function warn(id: string, text: string, repair?: Edit[]) {
      if (out.length < 500) out.push({ id, level: 'warning', text, repair })
    }
    for (const n of s.nodes.values()) {
      if (n.type === 'ink') continue
      const name = words(n).trim().toLowerCase()
      const prior = labels.get(name)
      if (name) labels.set(name, n.id)
      if (!touched(n.id)) continue
      if (!ready && prior) warn(n.id, 'This repeats the label on ' + prior + '.')
      if (!ready && /{{[^}]*}}/.test(name)) warn(n.id, 'Fill in the remaining fields.')
      if (n.type === 'shape' && n.shape === 'picture' && !n.picture) warn(n.id, 'Choose a picture.')
      if (n.type === 'group') continue
      if (!ready && !s.attached.has(n.id) && !(n.type === 'shape' && ['text', 'note', 'picture'].includes(n.shape ?? '')))
        warn(n.id, 'This shape has no links.')
      if (
        wrap(n, page).overflow ||
        (n.type === 'table' && (n.h < 36 + 20 * n.rows.length || n.rows.some((r) => [r.key, r.name, r.type].join(' ').length * 7 > n.w - 20)))
      )
        warn(n.id, 'The text does not fit. Widen or shorten it.')
      const paper = over(page.background ?? '#ffffff', '#ffffff')
      const drawn = onPaper(s.entries.get(n.id)!, page, paper).entry.item
      if (drawn.type === 'link' || drawn.type === 'ink') continue
      const bg = luminance(over(paint(drawn, page).fill, paper))
      for (const r of drawn.text ?? []) {
        const fg = luminance(r.color && colors.test(r.color) ? r.color : (drawn.color ?? '#202b41'))
        if (r.text.trim() && Math.max(bg, fg) / Math.min(bg, fg) < (!ready && (r.size ?? n.size ?? 15) >= (r.bold ? 18.67 : 24) ? 3 : 4.5)) {
          warn(n.id, 'The label has low contrast.', r.color ? undefined : [{ id: n.id, set: { color: bg > 0.18 ? '#000000' : '#ffffff' } }])
          break
        }
      }
      if (ready) continue
      for (const v of s.obstacles.near(n))
        if (v.type !== 'group' && v.type !== 'ink' && (v.id > n.id || !touched(v.id)) && overlaps(v, n)) {
          warn(n.id, 'This overlaps ' + v.id + '.')
          break
        }
    }
    // Imported link labels can use their own geometry. Native labels share
    // the renderer's anchor and box size, with an estimated text width here.
    if (s.links.length <= 300 && page.syntax !== 'sequenceDiagram') {
      const wireLabels = s.links.flatMap((link) => link.mx || link.excal ? [] :
        linkLabels(link, s.entries.get(link.id)!.points!).map((label) => ({ ...label, id: link.id })))
      for (const [index, label] of wireLabels.entries()) {
        const node = [...s.obstacles.near(label.box)].find((n) => n.type !== 'group' && n.type !== 'ink' &&
          (touched(label.id) || touched(n.id)) && overlaps(label.box, n))
        if (node) warn(label.id, `Link label "${label.text}" overlaps ${node.id}. Shorten or move the label.`)
        for (let i = index + 1; i < wireLabels.length; i++) {
          const other = wireLabels[i]
          if ((!touched(label.id) && !touched(other.id)) || !overlaps(label.box, other.box)) continue
          warn(touched(label.id) ? label.id : other.id, `Link label "${label.text}" overlaps "${other.text}". Shorten, move, or remove a label.`)
          break
        }
      }
    }
    const edgeNames = new Set<string>()
    for (const l of s.links) {
      const e = s.entries.get(l.id)!,
        ps = e.points!
      const key = JSON.stringify([l.from, l.to, l.label])
      const repeats = edgeNames.has(key)
      edgeNames.add(key)
      if (!touched(l.id) && ![l.from, l.to].some((p) => 'id' in p && touched(p.id)) && ![...s.obstacles.near(e.box)].some((n) => touched(n.id)))
        continue
      if (!ready && repeats) warn(l.id, 'This link repeats a connection and its label.')
      for (const end of [l.from, l.to])
        if ('id' in end) {
          const n = s.nodes.get(end.id)
          if (!n || (end.row !== undefined && (n.type !== 'table' || !n.rows[end.row])))
            out.push({ id: l.id, level: 'error', text: 'Check the connection to ' + end.id + '. The shape or row is missing.' })
        }
      if (ready) continue
      for (const n of s.obstacles.near(e.box)) {
        if (n.type === 'group' || n.type === 'ink' || n.id === ref(l.from) || n.id === ref(l.to)) continue
        if (ps.some((p, i) => i && hits(ps[i - 1], p, n))) {
          warn(l.id, 'The link runs through ' + n.id + '.')
          break
        }
      }
    }
    if (!ready && s.links.length > 1 && s.links.length <= 500 && page.syntax !== 'sequenceDiagram') {
      const count = crossings(s)
      if (count) {
        const edits = arrange(items, page, undefined, undefined, false, undefined, inside)
        const trial = new Map(items)
        run(items, edits).now.forEach((n, id) => n && trial.set(id, n))
        const better = crossings(scene(trial, page))
        if (better < count) warn(page.id, `Tidy up can reduce ${count} crossings to ${better}.`, edits)
      }
    }
  }
  return out
}
const endName = (e: End) => ('id' in e ? e.id + (e.row !== undefined ? '[' + e.row + ']' : '') : e.x + ',' + e.y)
function look(items: Items): Look {
  const findings: Look['findings'] = [],
    seen = new Set<string>()
  const add = (key: string, title: string, detail: string, value: unknown) => {
    if (!seen.has(key)) {
      seen.add(key)
      findings.push({ key, title, detail, value })
    }
  }
  for (const p of pages(items)) {
    add('look', 'Line finish', p.look ?? 'clean', { look: p.look ?? 'clean' })
    add('layout', 'Direction and spacing', (p.direction === 'TB' ? 'Top down' : 'Left to right') + ', ' + (p.gap ?? 56) + ' px between ranks', {
      direction: p.direction ?? 'LR',
      gap: p.gap ?? 56,
    })
    for (const item of scene(items, p).entries.values()) {
      const n = item.item
      if (n.type === 'ink' || n.type === 'group') continue
      const role = n.role ?? n.type
      if (n.type === 'link')
        add('line:' + role, 'Connections for ' + role, n.line ?? 'elbow', {
          line: n.line ?? 'elbow',
          dash: n.dash ?? 'solid',
          start: n.start ?? 'none',
          end: n.end ?? 'arrow',
          stroke: paint(n, p).stroke,
        })
      else {
        add('paint:' + role, 'Colors for ' + role, paint(n, p).stroke, paint(n, p))
        add('type:' + role, 'Labels for ' + role, (n.font ?? p.font ?? 'Inter') + ' ' + (n.size ?? 15), {
          font: n.font ?? p.font ?? 'Inter',
          size: n.size ?? 15,
          color: n.color ?? '#202b41',
        })
        if (n.type === 'shape' && n.role && n.shape !== 'picture')
          add('shape:' + role, 'Shape for ' + role, n.shape ?? 'rounded', { shape: n.shape ?? 'rounded' })
      }
    }
  }
  return { kind: 'diagram', findings }
}
const borrow: NonNullable<Kind['borrow']> = (items, look) => {
  const results: ReturnType<NonNullable<Kind['borrow']>> = []
  for (const f of look.findings) {
    const edits: Edit[] = []
    for (const i of items.values()) {
      const role = i.role ?? i.type
      if (
        !(i.type === 'page'
          ? ['look', 'layout'].includes(f.key)
          : i.type === 'link'
            ? f.key === 'line:' + role
            : ['shape', 'table'].includes(i.type) &&
              (['paint:' + role, 'type:' + role].includes(f.key) || (i.type === 'shape' && f.key === 'shape:' + role)))
      )
        continue
      const set = Object.fromEntries(Object.entries(f.value as Record<string, unknown>).filter(([k, v]) => i[k] !== v))
      if (Object.keys(set).length) edits.push({ id: i.id, set })
    }
    while (edits.length) results.push({ title: f.title.slice(0, 140), why: f.detail, on: edits[0].id, edits: edits.splice(0, 500) })
  }
  return results
}
export const diagram: Kind = {
  kind: 'diagram',
  title: 'Diagram',
  part: 'page',
  schema,
  holds: { '': ['page'], page: members, group: members },
  blank: () => [{ id: newId(), type: 'page', at: 'a0', name: 'Page 1' }],
  words,
  guide,
  check,
  host,
  piece,
  dress(items, brand) {
    const palette = brand.colors.filter((c) => colors.test(c.value)).map((c) => ({ name: c.name, value: c.value }))
    return pages(items).flatMap((p) => {
      const set = { ...(palette.length ? { palette } : {}), ...(brand.body ? { font: brand.body } : {}) }
      return Object.entries(set).some(([k, v]) => JSON.stringify(p[k]) !== JSON.stringify(v)) ? [{ id: p.id, set }] : []
    })
  },
  parts: (items) => pages(items).map((p, i) => ({ id: p.id, name: p.name || 'Page ' + (i + 1) })),
  draw,
  look,
  borrow,
  outline(items, part) {
    const inside = childrenOf(items.values())
    return pages(items)
      .filter((p) => !part || p.id === part)
      .map((p) => {
        const lines = [p.id + ' page ' + p.name + ' (' + (p.direction ?? 'LR') + ')']
        const visit = (id: string, indent: string) => {
          for (const i of inside.get(id) ?? []) {
            const n = i as Block | Link
            lines.push(
              indent +
                n.id +
                ' ' +
                (n.type === 'link' ? endName(n.from) + ' → ' + endName(n.to) : n.type === 'shape' ? (n.shape ?? 'rounded') : n.type) +
                ' ' +
                words(n).replace(/\s+/g, ' ').slice(0, 96),
            )
            if (n.type === 'group') visit(n.id, indent + '  ')
          }
        }
        visit(p.id, '  ')
        return lines.join('\n')
      })
      .join('\n')
  },
  settle(items, changed) {
    const targets = new Set<Page>()
    for (const id of changed) {
      let n = items.get(id)
      if (!n || !['shape', 'table', 'group', 'ink'].includes(n.type) || (n.x !== undefined && n.y !== undefined)) continue
      for (let depth = 0; n?.in && depth < 61; depth++) n = items.get(n.in)
      if (n?.type === 'page') targets.add(n as Page)
    }
    if (!targets.size) return []
    // Settle runs before the store validates the submitted fields.
    for (const id of changed) {
      const n = items.get(id)
      if (!n || !Object.hasOwn(schema, n.type)) continue
      const { type, at, in: parent, id: key, ...fields } = n
      if (!schema[type as keyof typeof schema].safeParse(fields).success) return []
    }
    const fitted: Edit[] = []
    const draft = new Map(items)
    for (const id of changed) {
      const n = items.get(id) as Block | undefined
      if (!n || n.type !== 'shape' || !n.text?.length || !flowNode(n) || n.locked || n.pinned || n.h || (n.x !== undefined && n.y !== undefined)) continue
      const page = items.get(n.in!) as Page | undefined
      if (page?.type !== 'page' || page.exchange || page.syntax === 'sequenceDiagram') continue
      const set = fitLabel(n, page, n.w)
      fitted.push({ id, set })
      draft.set(id, { ...n, ...set })
    }
    const inside = childrenOf(draft.values())
    return [...fitted, ...[...targets].flatMap((p) => arrange(draft, p, undefined, undefined, true, undefined, inside))]
  },
}
