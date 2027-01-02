import { z } from 'zod'
import { itemId, type Item } from '../../work/model'

export const sourceTypes = ['article', 'book', 'chapter', 'web page', 'thesis', 'report', 'conference'] as const
export const citationStyles = ['APA 7', 'IEEE', 'Harvard', 'MLA 9', 'Chicago author-date', 'Vancouver'] as const
const short = z.string().trim().max(500)
const person = z.strictObject({ family: short, given: short.optional(), literal: z.boolean().optional() })
export const sourceFields = z.strictObject({
  kind: z.enum(sourceTypes),
  title: short,
  authors: z.array(person).max(200),
  editors: z.array(person).max(200).optional(),
  year: z.number().int().min(1).max(9999).optional(),
  date: short.optional(),
  container: short.optional(),
  publisher: short.optional(),
  place: short.optional(),
  volume: short.optional(),
  issue: short.optional(),
  pages: short.optional(),
  edition: short.optional(),
  number: short.optional(),
  doi: short.optional(),
  url: z.string().max(2000).regex(/^https?:\/\//i).optional(),
  accessed: short.optional(),
})
export const copiedSource = sourceFields.extend({ id: z.string().regex(itemId) })
export const citation = z.strictObject({
  sources: z.array(z.strictObject({ id: z.string().regex(/^[\w-]{1,64}$/), page: short.optional() })).min(1).max(30),
  narrative: z.boolean().optional(),
})
export type SourceFields = z.infer<typeof sourceFields>
export type Source = Item & { type: 'source' } & SourceFields
export type Citation = z.infer<typeof citation>
export type CitationStyle = typeof citationStyles[number]
export const doiValue = (s: string) => s.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
export function validDoi(input?: string) {
  const doi = doiValue(input ?? '')
  return doi.length <= 500 && /^10\.\d{4,9}\/[^\s<>\\"]+$/i.test(doi) ? doi : undefined
}
// A locator is a destination, not evidence that the publication was checked.
export function sourceLink(s: Pick<SourceFields, 'doi' | 'url'>) {
  const doi = validDoi(s.doi)
  if (doi) return 'https://doi.org/' + doi.replaceAll('#', '%23').replaceAll('?', '%3F')
  if (!s.url || !/^https?:\/\/[^/\s]/i.test(s.url) || /[\s<>\\"]/.test(s.url)) return
  try {
    const url = new URL(s.url)
    if (url.username || url.password || !url.hostname) return
    return url.href
  } catch { return }
}
const initial = (name = '', dot = '. ') => name.split(/[\s-]+/).filter(Boolean).map((v) => v[0]).join(dot) + (name ? dot.trimEnd() : '')
const ordered = (a: string, b: string, locale: Intl.Collator) => locale.compare(a, b)
const stop = (s: string) => s ? s + (/[.!?]$/.test(s) ? '' : '.') : ''
const join = (values: (string | undefined)[], separator = ', ') => values.filter(Boolean).join(separator)
const lead = (prefix: string, val?: string) => val ? prefix + val : ''
const family = (s: Source) => s.authors.map((a) => a.family).join(' ') || s.title
const initialsLast = (a: SourceFields['authors'][number]) => join([a.family, initial(a.given)])
const full = (a: SourceFields['authors'][number]) => join([a.given, a.family], ' ')

export function references(sources: readonly Source[], citations: Iterable<Citation>, style: CitationStyle, language: string) {
  const indonesian = /^id(?:-|$)/i.test(language),
    and = indonesian ? 'dan' : 'and',
    etc = indonesian ? 'dkk.' : 'et al.',
    missingYear = indonesian ? 't.t.' : 'n.d.',
    numeric = style === 'IEEE' || style === 'Vancouver',
    mla = style === 'MLA 9',
    chicago = style === 'Chicago author-date',
    apa = style === 'APA 7',
    collator = new Intl.Collator(indonesian ? 'id' : 'en', { sensitivity: 'base', numeric: true })
  const compare = (a: string, b: string) => ordered(a, b, collator)
  const byId = new Map(sources.map((source) => [source.id, source]))
  const cited = new Map<string, number>()
  for (const cite of citations)
    for (const { id } of cite.sources)
      if (byId.has(id) && !cited.has(id)) cited.set(id, cited.size + 1)
  const alphabetical = [...sources].sort((a, b) =>
    compare(family(a), family(b)) || (a.year ?? 0) - (b.year ?? 0) || compare(a.title, b.title) || compare(a.id, b.id),
  )
  const groups = new Map<string, Source[]>()
  for (const source of alphabetical) {
    if (numeric || mla || !cited.has(source.id)) continue
    const key = (source.authors.map(full).join('|') || source.title).toLowerCase() + '/' + (source.year ?? '')
    const group = groups.get(key)
    if (group) group.push(source)
    else groups.set(key, [source])
  }
  const suffixes = new Map<string, string>()
  for (const group of groups.values()) if (group.length > 1)
    group.forEach((source, i) => {
      let suffix = ''
      for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) suffix = String.fromCharCode(97 + (n - 1) % 26) + suffix
      suffixes.set(source.id, suffix)
    })
  const year = (s: Source) => String(s.year ?? missingYear) + (suffixes.has(s.id) ? (s.year ? '' : '-') + suffixes.get(s.id) : '')
  const people = (names: string[], last: string) => names.length < 2 ? names[0] ?? '' :
    names.slice(0, -1).join(', ') + (names.length > 2 ? ', ' : ' ') + last + ' ' + names.at(-1)
  function shortAuthor(s: Source, narrative: boolean) {
    const names = s.authors.map((a) => a.family)
    if (!names.length) return s.title
    if (names.length >= (chicago ? 4 : 3)) return names[0] + ' ' + etc
    return people(names, apa && !narrative && !indonesian ? '&' : and)
  }
  function inlineParts(cite: Citation) {
    const parts = cite.sources.map(({ id, page }) => {
      const s = byId.get(id)
      if (!s) return '[Missing source]'
      const locator = page && (apa || numeric ? (/[-–,]/.test(page) ? 'pp. ' : 'p. ') + page : page)
      const label = numeric ? String(cited.get(id)) : mla ? '' : year(s)
      const author = shortAuthor(s, !!cite.narrative)
      const open = style === 'IEEE' ? '[' : '(',
        close = style === 'IEEE' ? ']' : ')'
      if (cite.narrative) {
        const details = join([label, locator], mla ? ' ' : ', ')
        return author + (details ? ' ' + open + details + close : '')
      }
      if (numeric) return style === 'IEEE' ? open + join([label, locator]) + close : join([label, locator], ':')
      return mla ? join([author, locator], ' ') : join([join([author, label], chicago ? ' ' : ', '), locator])
    })
    const framed = !cite.narrative && style !== 'IEEE'
    const separator = cite.narrative || !numeric ? '; ' : ', '
    return parts.map((text, i) => {
      const id = cite.sources[i].id, source = byId.get(id)
      return { id, url: source && sourceLink(source), title: source?.title,
        text: (i ? separator : framed ? '(' : '') + text + (framed && i === parts.length - 1 ? ')' : '') }
    })
  }
  const inline = (cite: Citation) => inlineParts(cite).map((part) => part.text).join('')
  function entry(s: Source) {
    const names = s.authors,
      periodical = s.kind === 'article',
      inCollection = s.kind === 'chapter' || s.kind === 'conference',
      locator = sourceLink(s),
      sameAuthor = (name?: string) => !!name && names.length === 1 && !names[0].given && compare(names[0].family.trim(), name.trim()) === 0,
      publisher = join([s.place, sameAuthor(s.publisher) ? '' : s.publisher], ': '),
      series = join([s.volume && s.volume + (s.issue ? '(' + s.issue + ')' : ''), s.pages]),
      editors = people((s.editors ?? []).map(full), and),
      collection = join([s.container, lead('edited by ', editors)], ', '),
      pageRange = lead(s.pages && /^[0-9]+$/.test(s.pages) ? 'p. ' : 'pp. ', s.pages?.replace(/(\d)-(\d)/g, '$1–$2')),
      title = s.title.trim() || '[Untitled source]'
    const styled = (text: string, italic?: string, offset = 0) => {
      const start = italic ? text.indexOf(italic, offset) : -1
      return italic && start >= 0 ? [
        { text: text.slice(0, start) }, { text: italic, italic: true }, { text: text.slice(start + italic.length) },
      ].filter(r => r.text) : [{ text }]
    }
    const name = names[0] ? join([names[0].family, names[0].given]) : ''
    let entry: (string | undefined)[]
    switch (style) {
      case 'APA 7': {
        const author = names.length > 20 ? names.slice(0, 19).map(initialsLast).join(', ') + ', … ' + initialsLast(names.at(-1)!) :
          people(names.map(initialsLast), indonesian ? and : '&')
        const detail = periodical ? join([s.container, series]) :
          inCollection ? join([join(['In', editors, s.container], ' '), s.pages && '(' + pageRange + ')'], ' ') :
          join([s.edition && '(' + s.edition + ' ed.)', s.number], ' ')
        const publisher = s.publisher || (s.kind === 'web page' ? s.container : '') || ''
        const repeat = publisher.trim().toLowerCase() === author.trim().toLowerCase()
        entry = [stop(author), '(' + year(s) + ').', stop(title), stop(detail), !periodical && !repeat ? stop(publisher) : '', locator]
        if (!author) [entry[0], entry[2]] = [entry[2], entry[0]]
        const italic = periodical ? join([s.container, s.volume]) : inCollection ? s.container : title
        const text = join(entry, ' ')
        return styled(text, italic, periodical || inCollection ? join(entry.slice(0, 3), ' ').length : author ? join(entry.slice(0, 2), ' ').length : 0)
      }
      case 'IEEE': {
        const author = names.length > 6 ? join([initial(names[0].given), names[0].family, etc], ' ') :
          people(names.map((a) => join([initial(a.given), a.family], ' ')), and)
        const container = sameAuthor(s.container) ? '' : s.container
        const doi = validDoi(s.doi)
        const details = join([inCollection ? lead('in ', container) : container, lead('vol. ', s.volume), lead('no. ', s.issue),
          pageRange, s.number, !periodical && publisher !== container ? publisher : '', s.year?.toString(), lead('doi: ', doi)])
        const quoted = periodical || inCollection || s.kind === 'web page'
        const work = quoted ? '“' + title + (details ? ',' : '.') + '”' : title
        const text = join([author, quoted ? join([work, details], ' ') : join([work, details])])
        const online = !doi && locator ? join([s.accessed && 'Accessed: ' + stop(s.accessed), '[Online]. Available: ' + locator], ' ') : ''
        return styled(join([quoted && !details ? text : stop(text), online], ' '), quoted ? container : title, author.length)
      }
      case 'Vancouver': {
        const author = join(names.slice(0, 6).map((a) => join([a.family, initial(a.given, '')], ' '))) + (names.length > 6 ? ', ' + etc : '')
        entry = [stop(author), stop(title),
          periodical ? stop(join([s.container, year(s) + lead(';', join([s.volume, s.issue && '(' + s.issue + ')'], '')) + lead(':', s.pages)], ' ')) :
          stop(join([inCollection ? lead('In: ', collection) : '', publisher, year(s)], '; ')),
          locator]
        break
      }
      case 'MLA 9': {
        const author = names.length > 2 ? join([name, etc]) : people([name, ...names.slice(1).map(full)].filter(Boolean), and)
        entry = [stop(author), periodical || inCollection || s.kind === 'web page' ? '“' + stop(title) + '”' : stop(title),
          stop(join([collection, lead('vol. ', s.volume), lead('no. ', s.issue), s.publisher, s.date ?? s.year?.toString(), pageRange, locator])),
          s.accessed ? stop('Accessed ' + s.accessed) : '']
        break
      }
      case 'Chicago author-date': {
        const author = names.length > 6 ? join([name, ...names.slice(1, 6).map(full), etc]) :
          people([name, ...names.slice(1).map(full)].filter(Boolean), and)
        entry = [stop(author), stop(year(s)), periodical || inCollection ? '“' + stop(title) + '”' : stop(title),
          stop(periodical ? join([s.container, s.volume, s.issue && '(' + s.issue + ')'], ' ') + lead(': ', s.pages) :
            join([inCollection ? lead('In ', collection) : '', publisher])), locator]
        break
      }
      case 'Harvard':
        entry = [people(names.map(initialsLast), and), '(' + year(s) + ')',
          stop(periodical || inCollection ? '‘' + title + '’' : title), stop(join([s.container, lead('vol. ', s.volume), lead('no. ', s.issue), pageRange, publisher])),
          locator ? 'Available at: ' + locator : '', s.accessed ? '(Accessed: ' + s.accessed + ').' : '']
        break
    }
    const italic = style === 'Vancouver' ? undefined : periodical || inCollection || s.kind === 'web page' ? s.container : title
    return styled(join(entry, ' '), italic, entry[0]?.length)
  }
  const entries = (numeric ? [...cited.keys()].map((id) => byId.get(id)!) : alphabetical.filter((s) => cited.has(s.id)))
    .map(source => {
      const runs = entry(source), marker = numeric ? (style === 'IEEE' ? '[' + cited.get(source.id) + ']' : cited.get(source.id) + '.') : ''
      return { source, marker, url: sourceLink(source), runs, text: (marker ? marker + ' ' : '') + runs.map(r => r.text).join('') }
    })
  return { cited, inline, inlineParts, entries }
}
