import { attr, escapeXml, kid, kids, parseXml } from '../../work/xml'
import { citationStyles, sourceFields, type Citation, type CitationStyle, type Source, type SourceFields } from './sources'

const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography'
const legacy = 'http://schemas.microsoft.com/office/word/2004/10/bibliography'
const kinds: Record<SourceFields['kind'], string> = {
  article: 'JournalArticle', book: 'Book', chapter: 'BookSection', 'web page': 'DocumentFromInternetSite',
  thesis: 'Report', report: 'Report', conference: 'ConferenceProceedings',
}
const styles: Record<CitationStyle, string> = {
  'APA 7': 'APA', IEEE: 'IEEE', Harvard: 'HarvardAnglia', 'MLA 9': 'MLA', 'Chicago author-date': 'Chicago', Vancouver: '',
}
const props: [keyof SourceFields, string][] = [
  ['title', 'Title'], ['year', 'Year'], ['publisher', 'Publisher'], ['place', 'City'], ['volume', 'Volume'],
  ['issue', 'Issue'], ['pages', 'Pages'], ['edition', 'Edition'], ['number', 'Number'], ['doi', 'DOI'], ['url', 'URL'],
]
const tag = (name: string, value: string | number | undefined) =>
  value === undefined || value === '' ? '' : '<b:' + name + '>' + escapeXml(value) + '</b:' + name + '>'
export function writeSources(sources: Source[], id: (source: Source) => string, style: CitationStyle) {
  const wordStyle = styles[style]
  return '<b:Sources xmlns:b="' + ns + '"' + (wordStyle ? ' SelectedStyle="\\' + wordStyle + '.xsl"' : '') + '>' +
    sources.map((s) => {
      const people = (name: string, authors: SourceFields['authors'] | undefined) => {
        if (!authors?.length) return ''
        const author = authors.length === 1 && authors[0].literal ? tag('Corporate', authors[0].family) :
          '<b:NameList>' + authors.map((a) => '<b:Person>' + tag('Last', a.family) + tag('First', a.given) + '</b:Person>').join('') + '</b:NameList>'
        return '<b:' + name + '>' + author + '</b:' + name + '>'
      }
      const container = s.kind === 'article' ? 'JournalName' : s.kind === 'conference' ? 'ConferenceName' :
        s.kind === 'web page' ? 'InternetSiteTitle' : 'BookTitle'
      return '<b:Source>' + tag('Tag', id(s)) + tag('SourceType', kinds[s.kind]) +
        '<b:Author>' + people('Author', s.authors) + people('Editor', s.editors) + '</b:Author>' +
        props.map(([key, name]) => tag(name, s[key] as string | number | undefined)).join('') +
        tag(container, s.container) + (s.kind === 'thesis' ? tag('Type', 'Thesis') : '') + '</b:Source>'
    }).join('') + '</b:Sources>'
}

export function readSources(xml: string) {
  const root = kid(parseXml(xml), 'Sources')
  if (!root || ![ns, legacy].includes(root.namespaceURI ?? '')) return undefined
  const selected = (attr(root, 'SelectedStyle') ?? attr(root, 'StyleName') ?? '').toLowerCase()
  const style = citationStyles.find((v) => styles[v] && selected.includes(styles[v].toLowerCase()))
  const sources = kids(root, 'Source').flatMap((el) => {
    const value = (name: string) => kid(el, name)?.textContent?.trim().slice(0, name === 'URL' ? 2000 : 500) || undefined
    const id = value('Tag')
    if (!id) return []
    const type = value('SourceType'), kind = value('Type')?.toLowerCase().includes('thesis') ? 'thesis' :
      type === 'ArticleInAPeriodical' ? 'article' : (Object.keys(kinds) as SourceFields['kind'][]).find((k) => kinds[k] === type && k !== 'thesis') ?? 'web page'
    const people = (name: string) => {
      const node = kid(el, 'Author', name), corporate = kid(node, 'Corporate')?.textContent?.trim().slice(0, 500)
      if (corporate) return [{ family: corporate, literal: true }]
      return kids(kid(node, 'NameList'), 'Person').slice(0, 200).flatMap((p) => {
        const family = kid(p, 'Last')?.textContent?.trim().slice(0, 500)
        const given = [kid(p, 'First')?.textContent, kid(p, 'Middle')?.textContent].filter(Boolean).join(' ').trim().slice(0, 500)
        return family || given ? [{ family: family ?? given, given: family ? given : undefined }] : []
      })
    }
    const data: Record<string, unknown> = Object.fromEntries(props.map(([key, name]) => [key, value(name)]))
    const year = Number(data.year)
    const source = sourceFields.safeParse({
      ...data, kind, title: data.title ?? '', authors: people('Author'), editors: people('Editor'),
      year: year > 0 && year <= 9999 && Number.isInteger(year) ? year : undefined,
      url: /^https?:\/\//i.test(String(data.url)) ? data.url : undefined,
      container: value('JournalName') ?? value('PeriodicalTitle') ?? value('BookTitle') ?? value('InternetSiteTitle') ?? value('ConferenceName'),
    })
    return source.success ? [{ id, source: source.data }] : []
  })
  return { style, sources }
}

export function wordCitation(code: string, ids: Map<string, string>): Citation | undefined {
  const tokens = code.match(/"[^"]*"|\S+/g)?.map((v) => v.replace(/^"|"$/g, '')) ?? []
  if (tokens[0]?.toUpperCase() !== 'CITATION' || !ids.has(tokens[1])) return undefined
  const sources: Citation['sources'] = [{ id: ids.get(tokens[1])! }]
  let narrative = false
  for (let i = 2; i < tokens.length; i++) {
    if (tokens[i] === '\\m' && ids.has(tokens[i + 1]) && sources.length < 30) sources.push({ id: ids.get(tokens[++i])! })
    else if (tokens[i] === '\\p' && tokens[i + 1]) sources.at(-1)!.page = tokens[++i].slice(0, 500)
    else if (tokens[i] === '\\n') narrative = true
  }
  return { sources, narrative }
}
