import type { Kind } from '../../work/kind'
import type { Problem } from '../../work/model'
import { blank, face, level, mm, role, roleNamed, roles, schema, split, words, type Style } from './data'
import { equation, prepareEquations } from './equations'
import { Layout, drawPage, estimate } from './layout'
import { look, borrow } from './borrow'
import { wearFormat } from './format'
import { fieldsOf, guessFields } from './fields'
import { guide, topics } from './guide'
import { listings } from './listing'
import { academicChecks } from './academic'
import { applyPreset } from './template'
import { sourceLink, validDoi } from './sources'
import { adopt, host } from './host'
import { piece } from './piece'
import { readable, wear } from '../../work/brand'

function luminance(color: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05
}
export function blocksOnPage(l: Layout, page: number) {
  return Array.from(l.pages.get(page - 1) ?? [], i => l.book.blocks[i].id)
}
export function documentOutline(l: Layout, part?: string) {
  const { book } = l
  return [
    l.count + (l.tools === estimate ? ' estimated' : '') + ' page(s) · ' + book.page.id + ' (page) · ' + book.styles.id + ' (styles) · each line: p<page on paper> <id> <style> <words>',
    ...(!part ? fieldsOf(book).slice(0, 80).map((f) => 'field ' + f.name + (f.value ? ' = ' + f.value.replace(/\s+/g, ' ').slice(0, 80) : ' (empty)') + (f.ids.length > 1 ? ', in ' + f.ids.length + ' places' : '')) : []),
    ...(!part ? book.sources.map((source) => source.id + ' source ' + source.title + (l.references.cited.has(source.id) ? '' : ' (uncited)')) : []),
    ...book.blocks.flatMap((b, i) => {
      const f = l.frames[i]
      if (part && part !== b.id && !l.pages.get(Number(part) - 1)?.has(i)) return []
      return [
        'p' +
          (f.page + 1) +
          (l.pageNumber(f.page) !== String(f.page + 1) ? ' [' + (l.pageNumber(f.page) || 'unnumbered') + ']' : '') +
          ' ' +
          b.id +
          ' ' +
          (b.type === 'text' ? role(b) : b.type === 'table' && b.program ? 'code table' : b.type === 'break' && b.kind === 'section' ? 'section (' +
            l.pageAt(f.page).paper + ', ' + l.pageAt(f.page).columns + ' column(s))' : b.type) +
          ' ' + (l.structure.targets.get(b.id)?.label ? l.structure.targets.get(b.id)!.label + ' ' : '') +
          (b.type === 'text' ? b.runs.map((run) => run.reference ? l.referenceText(run.reference) :
            run.citation ? l.references.inline(run.citation) : run.equation ?? run.text).join('') : words(b))
            .replace(/\s+/g, ' ')
            .slice(0, level(String(b.style)) ? 180 : 65),
      ]
    }),
  ].join('\n')
}

export const doc: Kind = {
  kind: 'doc',
  title: 'Document',
  part: 'page',
  schema,
  holds: { '': Object.keys(schema) },
  blank,
  words,
  guide,
  topics,
  look,
  borrow,
  host,
  adopt,
  piece,
  dress(items, brand) {
    if (brand.doc) return wearFormat(items, brand.doc)
    const { styles } = split(items),
      names: Record<string, Style> = { ...styles.names }
    const { accents, text, heading, body } = wear(brand, { background: '#ffffff', surface: '#ffffff', text: face(styles).color, muted: '#545965' })
    // The paper stays white, whatever the page of the brand is.
    const accent = accents[0] && readable(accents[0], '#ffffff'),
      ink = readable(text, '#ffffff', 7)
    const put = (n: string, s: Style) => (names[n] = { ...names[n], ...s })
    if (body || ink !== face(styles).color) put('body', { ...(body ? { font: body } : {}), ...(ink !== face(styles).color ? { color: ink } : {}) })
    if (heading || accent)
      for (const n of ['title', 'heading1', 'heading2', 'heading3', 'heading4']) put(n, { ...(heading ? { font: heading } : {}), ...(accent ? { color: accent } : {}) })
    return JSON.stringify(names) === JSON.stringify(styles.names ?? {}) || !items.has(styles.id) ? [] : [{ id: styles.id, set: { names } }]
  },
  settle(items, changed, was) {
    const { styles } = split(items)
    const preset = styles.preset && was.get(styles.id)?.preset ? styles.preset : undefined
    return [...changed].flatMap((id) => {
      const b = items.get(id),
        n = b?.type === 'text' && typeof b.style === 'string' ? b.style : undefined
      const set = b && preset ? applyPreset(preset, b, was.get(id)) : {}
      if (n && !Object.hasOwn(roles, n) && !Object.hasOwn(styles.names ?? {}, n)) {
        const known = roleNamed(n)
        if (known) set.style = known
      }
      return Object.keys(set).length ? [{ id, set }] : []
    })
  },
  on(items, page) {
    return blocksOnPage(new Layout(split(items), estimate), page)
  },
  parts(items) {
    const l = new Layout(split(items), estimate)
    return Array.from({ length: Math.min(l.count, 200) }, (_, i) => ({ id: 'page-' + (i + 1), name: 'Page ' + (i + 1) }))
  },
  prepareDrawing: (items) => prepareEquations(items.values()),
  draw(items, part, tools) {
    const l = new Layout(split(items), tools)
    const p = part && l.ids.has(part) ? l.frames[l.ids.get(part)!].page : Number(part?.replace(/^page-?/, '')) - 1
    return drawPage(l, p >= 0 && p < l.count ? p : 0)
  },
  outline(items, part) {
    return documentOutline(new Layout(split(items), estimate), part)
  },
  check(items, changed, ready) {
    const book = split(items),
      l = new Layout(book, estimate),
      out: Problem[] = changed ? [] : academicChecks(book, l.references.cited.size)
    if (!changed) for (const group of listings(items)) {
      out.push({ id: group.id, level: 'warning', text: 'Code was typed as paragraphs. To use Insert → Code in place, call edit_file with one edit ' +
        JSON.stringify({ id: group.id, formatCode: group.name }) + '. Keep the original source and its indentation.' })
    }
    let previous = 0
    const hasCaptions = book.blocks.some((b) => b.type === 'image' && b.caption?.trim())
    const seen = new Map<string, Set<string>>()
    for (const b of book.blocks)
      if (b.type === 'text') {
        const n = role(b),
          f = face(book.styles, n, b.format),
          r = b.runs.find((v) => v.text.trim())
        if (!r) continue
        const set = seen.get(n) ?? new Set<string>()
        set.add((r.font ?? f.font) + ' ' + (r.size ?? f.size))
        seen.set(n, set)
      }

    for (const type of ['page', 'styles'])
      if ([...items.values()].filter((i) => i.type === type).length !== 1)
        out.push({ level: 'error', text: 'Use exactly one ' + type + ' item.' })
    for (const p of l.sections.values()) {
      if (!ready && [p.header, p.firstHeader, p.footer, p.firstFooter].some((v) => v && /{{[^}]*}}/.test(l.say(JSON.stringify(v)))))
        out.push({ id: p.id, level: 'warning', text: 'Fill in the remaining header or footer fields.' })
      if (p.inner - (p.columns - 1) * p.gap * mm < 30 || p.h - (p.top + p.bottom) * mm < 30)
        out.push({ id: p.id, level: 'error', text: 'The margins leave no room for text.' })
    }
    const locators = new Map<string, string>()
    for (const source of book.sources) {
      if (!l.references.cited.has(source.id)) continue
      const url = sourceLink(source)
      const doi = validDoi(source.doi)
      const key = doi ? doi.toLowerCase() : url
      if (key) {
        const duplicate = locators.get(key)
        if (duplicate) out.push({ id: source.id, level: 'warning', text: 'Same source link as ' + duplicate + '. Check for duplicate records.' })
        else locators.set(key, source.id)
      }
      if (source.doi && !doi) out.push({ id: source.id, level: 'warning', text: 'Invalid DOI. Check it against the publisher record.' })
      const missing = [
        !source.title && 'title',
        !source.authors.length && 'author',
        ['article', 'chapter', 'conference'].includes(source.kind) && !source.container && 'publication title',
        ['book', 'thesis', 'report'].includes(source.kind) && !source.publisher && 'publisher or institution',
        ['article', 'conference', 'thesis'].includes(source.kind) && !source.year && 'publication year',
        !['book', 'chapter'].includes(source.kind) && !url && 'verified URL or DOI if available (never guess)',
      ].filter(Boolean)
      if (missing.length) out.push({ id: source.id, level: 'warning', text: 'Cited source needs ' + missing.join(', ') + '.' })
    }
    const changedRefs = changed && [...changed].some((id) => !items.has(id) || items.get(id)?.type === 'source')
    book.blocks.forEach((b, i) => {
      const d = level(String(b.style)),
        last = previous, p = l.pageAt(l.frames[i].page)
      if (d) previous = d
      if (changed && !i && b.type === 'text' && !b.runs.some((r) => r.text) && !b.list && book.blocks.length > 1 && !changed.has(b.id))
        out.push({ id: b.id, level: 'warning', text: 'The document begins with an empty line.', repair: [{ id: b.id, drop: true }] })
      if (changed && !changedRefs && !changed.has(b.id) && !changed.has(p.id) && !changed.has(book.page.id) && !changed.has(book.styles.id)) return
      const warn = (text: string, repair?: Problem['repair']) => out.push({ id: b.id, level: 'warning', text, repair })
      const runs = b.type === 'text' || b.type === 'footnote' ? b.runs :
        b.type === 'table' ? b.rows.flatMap((row) => row.flatMap((c) => c.runs)) : []
      if (runs.some((r) => r.reference && !l.structure.targets.has(r.reference.id)))
        warn('A cross-reference points to a heading or caption that is missing.')
      const invalid = b.type === 'equation' ? equation(b.latex, true) : undefined
      if (invalid && 'error' in invalid) warn('Fix the equation. ' + invalid.error)
      if (runs.some((r) => r.citation?.sources.some(({ id }) => items.get(id)?.type !== 'source')))
        warn('A citation points to a missing source. Restore the source or replace the citation.')
      if (!ready && !b.program && /{{[^}]*}}/.test(words(b))) warn('Fill in the remaining fields.')
      if (b.type === 'text') {
        const n = role(b),
          f = face(book.styles, n, b.format)
        if (!Object.hasOwn(roles, n) && !Object.hasOwn(book.styles.names ?? {}, n)) warn('Unknown style “' + n + '”. There are ' + [...Object.keys(roles), ...Object.keys(book.styles.names ?? {}).filter((v) => !Object.hasOwn(roles, v))].slice(0, 40).join(', ') + '.')
        if (d) {
          if (!ready && d > last + 1)
            warn('Heading level ' + (last + 1) + ' was skipped.', [{ id: b.id, set: { style: 'heading' + (last + 1) } }])
          if (!words(b).trim()) warn('This heading is empty.')
          if (!ready && l.frames[i + 1]?.page > l.frames[i].last)
            warn(
              'This heading stands alone at the foot of a page.',
              !f.keep ? [{ id: b.id, set: { 'format/keep': true } }] : undefined,
            )
        }
        const main = face(book.styles, n),
          sample = b.runs[0]
        if (!ready && (seen.get(n)?.size ?? 0) > 1 && ((sample?.font ?? f.font) !== main.font || (sample?.size ?? f.size) !== main.size))
          warn('Font or size differs from other ' + n + ' paragraphs.' + (n === 'body' && !words(b).includes('\n') && words(b).length < 90 && (sample?.size ?? f.size) > main.size ? ' If this is a heading, set its style to title or heading1.' : ''))
        if (!ready && new Set(b.runs.map((r) => r.font ?? f.font)).size > 1) warn('This paragraph mixes fonts.')
        if (!ready && new Set(b.runs.map((r) => r.size ?? f.size)).size > 1) warn('This paragraph mixes sizes.')
        if (
          b.runs.some((r) => {
            if (ready && !r.text.trim()) return false
            const a = luminance(r.color ?? f.color),
              bg = luminance(r.mark ?? '#ffffff'),
              s = r.size ?? f.size
            return Math.max(a, bg) / Math.min(a, bg) < (!ready && (s >= 18 || (s >= 14 && (r.bold ?? f.weight >= 700))) ? 3 : 4.5)
          })
        ) {
          const fine = 1.05 / luminance(main.color) >= 4.5,
            runs = b.runs.map(({ color: _, mark: __, ...r }) => r)
          warn('Text contrast is too low.', ready && fine ? [{ id: b.id, set: { runs, 'format/color': null } }] : undefined)
        }
      }
      if (b.type === 'table' && b.widths.reduce((a, v) => a + v, 0) * mm > (p.inner - (p.columns - 1) * p.gap * mm) / p.columns + 0.1)
        warn('The table is wider than the writing area.')
      if (ready && b.type === 'table')
        b.rows.forEach((row, r) =>
          row.forEach((c, k) => {
            const bg = luminance(c.fill ?? (!r && b.header ? (b.headFill ?? '#eef0f3') : (b.fill ?? '#ffffff')))
            const body = face(book.styles).color
            const low = c.runs.some((v) => {
              const a = luminance(v.color ?? body),
                under = v.mark ? luminance(v.mark) : bg
              return v.text.trim() && Math.max(a, under) / Math.min(a, under) < 4.5
            })
            if (low) warn('Text contrast is too low in row ' + (r + 1) + ', column ' + (k + 1) + '.')
          }),
        )
      if (b.type === 'footnote' && b.on && !items.has(b.on)) warn('The footnote has lost its reference.')
      if (hasCaptions && b.type === 'image' && !b.fixed?.repeat && !b.caption?.trim())
        warn('Add a caption to match the other figures.', b.alt?.trim() &&
          !/\.(png|jpe?g|webp|svg)$/i.test(b.alt) ? [{ id: b.id, set: { caption: b.alt.trim(), captionNumber: 'document' } }] : undefined)
      if (b.type === 'image' && !b.alt?.trim()) warn('Add alternative text to the picture.')
      if (l.frames[i].boxes.some((v) => {
        const paper = l.pageAt(v.p)
        return v.x < -0.1 || v.y < -0.1 || v.x + v.w > paper.w + 0.1 || v.y + v.h > paper.h + 0.1 || v.p >= l.count
      }))
        warn('Content falls outside the page.')
    })
    if (ready && !book.blocks.some((b) => words(b).trim() || b.type === 'image')) out.push({ level: 'warning', text: 'This document is empty.' })
    return out
  },
}
