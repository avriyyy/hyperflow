import { doiValue, sourceFields, validDoi, type SourceFields } from './sources'

const people = (text: string[]) => text.map((name) => {
  const trimmed = name.trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return { family: trimmed.slice(1, -1), literal: true }
  const comma = trimmed.indexOf(',')
  if (comma >= 0) return { family: trimmed.slice(0, comma).trim(), given: trimmed.slice(comma + 1).trim() }
  const parts = trimmed.split(/\s+/)
  return { family: parts.pop() ?? '', given: parts.join(' ') || undefined }
}).filter((a) => a.family)
export { doiValue } from './sources'
const year = (text?: string) => Number(text?.match(/\b\d{4}\b/)?.[0]) || undefined
const kindOf = (name: string): SourceFields['kind'] => {
  switch (name.toLowerCase()) {
    case 'article': case 'journal-article': case 'jour': case 'jfull': return 'article'
    case 'book': case 'monograph': case 'edited-book': return 'book'
    case 'chapter': case 'chap': case 'inbook': case 'incollection': case 'book-chapter': return 'chapter'
    case 'thes': case 'phdthesis': case 'mastersthesis': case 'dissertation': return 'thesis'
    case 'rprt': case 'techreport': case 'report': return 'report'
    case 'conf': case 'cpaper': case 'conference': case 'inproceedings': case 'proceedings-article': return 'conference'
    default: return 'web page'
  }
}
const url = (s?: string) => /^https?:\/\//i.test(s ?? '') ? s?.slice(0, 2000) : undefined
function clean(source: SourceFields) {
  for (const [key, value] of Object.entries(source))
    if (typeof value === 'string' && key !== 'url') Object.assign(source, { [key]: value.trim().slice(0, 500) })
  return sourceFields.parse(source)
}
export function parseSources(input: string) {
  if (input.length > 500_000) throw Error('Paste up to 500 KB of source records at a time.')
  const records: SourceFields[] = []
  if (/^\s*@/.test(input)) {
    let i = 0
    function skip() {
      while (i < input.length && /[\s,]/.test(input[i])) i++
    }
    function value() {
      skip()
      const start = i, open = input[i], close = open === '{' ? '}' : open
      if (open !== '{' && open !== '"') {
        while (i < input.length && !/[#,})\s]/.test(input[i])) i++
        return input.slice(start, i)
      }
      let depth = 0
      i++
      while (i < input.length) {
        const c = input[i++]
        if (c === '\\') { i++; continue }
        if (c === close && !depth) return input.slice(start + 1, i - 1)
        if (c === '{') depth++
        else if (c === '}' && depth) depth--
      }
      throw Error('A BibTeX field is missing its closing brace or quote.')
    }
    while (i < input.length && records.length < 500) {
      const next = input.indexOf('@', i)
      if (next < 0) break
      const header = /^@(\w+)\s*[{(]\s*[^,{}()]+,/.exec(input.slice(next))
      if (!header) { i = next + 1; continue }
      i = next + header[0].length
      const fields: Record<string, string> = Object.create(null)
      skip()
      while (i < input.length && !/[})]/.test(input[i])) {
        const key = /^(\w+)\s*=\s*/.exec(input.slice(i))
        if (!key) throw Error('A BibTeX record has an invalid field. Check the field names and commas.')
        i += key[0].length
        let text = value()
        skip()
        while (input[i] === '#') { i++; text += value(); skip() }
        fields[key[1].toLowerCase()] = text.trim()
      }
      i++
      if (!fields.title) continue
      const text = (s?: string) => s?.replace(/[{}]/g, '')
      records.push(clean({
        kind: kindOf(header[1]), title: text(fields.title)!, authors: people((fields.author ?? '').split(/\s+and\s+/i)),
        editors: people((fields.editor ?? '').split(/\s+and\s+/i)), year: year(fields.year ?? fields.date), date: fields.date,
        container: text(fields.journal ?? fields.journaltitle ?? fields.booktitle),
        publisher: text(fields.publisher ?? fields.school ?? fields.institution), place: text(fields.address ?? fields.location),
        volume: fields.volume, issue: fields.number, pages: fields.pages?.replaceAll('--', '–'), edition: fields.edition,
        doi: fields.doi && doiValue(fields.doi), url: url(fields.url), accessed: fields.urldate,
      }))
    }
  } else {
    let fields = new Map<string, string[]>()
    for (const line of input.split(/\r?\n/)) {
      const m = /^([A-Z0-9]{2})\s{1,3}-\s*(.*)$/.exec(line.trim())
      if (!m) continue
      const [, key, value] = m
      if (key === 'TY') fields = new Map()
      const list = fields.get(key)
      if (list) list.push(value)
      else fields.set(key, [value])
      if (key !== 'ER' || !fields.has('TY')) continue
      const first = (...keys: string[]) => keys.map((k) => fields.get(k)?.[0]).find(Boolean)
      const title = first('TI', 'T1', 'CT')
      if (title) records.push(clean({
        kind: kindOf(first('TY')!), title, authors: people(fields.get('AU') ?? fields.get('A1') ?? []),
        editors: people(fields.get('ED') ?? []), year: year(first('PY', 'Y1', 'DA')), date: first('DA'),
        container: first('JF', 'JO', 'T2', 'JA'), publisher: first('PB'), place: first('CY'),
        volume: first('VL'), issue: first('IS'), pages: [first('SP'), first('EP')].filter(Boolean).join('–') || undefined,
        edition: first('ET'), doi: first('DO') && doiValue(first('DO')!), url: url(first('UR')), accessed: first('Y2'),
      }))
      fields.clear()
      if (records.length >= 500) break
    }
  }
  if (!records.length) throw Error('No titled records were found. Paste BibTeX or complete RIS records ending in ER.')
  return records
}

type CrossrefAuthor = { family?: string; given?: string; name?: string }
type CrossrefWork = {
  DOI?: string; type?: string; title?: string[]; author?: CrossrefAuthor[]; editor?: CrossrefAuthor[]
  issued?: { 'date-parts'?: number[][] }; 'container-title'?: string[]
  publisher?: string; 'publisher-location'?: string; volume?: string; issue?: string; page?: string; 'article-number'?: string
  resource?: { primary?: { URL?: string } }
}
function fromCrossref(m: CrossrefWork) {
  const doi = validDoi(m.DOI)
  if (!doi || !m.title?.[0]?.trim()) throw Error('Incomplete Crossref record.')
  const names = (list: CrossrefAuthor[] = []) =>
    list.slice(0, 200).flatMap((p) => p.family || p.name ? [{ family: p.family ?? p.name!, given: p.given, literal: !p.family }] : [])
  return clean({
    kind: kindOf(m.type ?? ''), title: m.title[0], authors: names(m.author), editors: names(m.editor),
    year: m.issued?.['date-parts']?.[0]?.[0], container: m['container-title']?.[0],
    publisher: m.publisher, place: m['publisher-location'], volume: m.volume, issue: m.issue,
    pages: m.page ?? m['article-number'], doi, url: url(m.resource?.primary?.URL),
  })
}
async function crossref(path: string) {
  try {
    const response = await fetch('https://api.crossref.org/works' + path, { signal: AbortSignal.timeout(12_000) })
    if (response.ok) return (await response.json()).message
    if (response.status === 404) return null
  } catch { /* An unavailable registry does not mean a work does not exist. */ }
  throw Error('Crossref is unavailable. Retry later or check the original publication directly.')
}

export async function lookupDoi(input: string) {
  const doi = validDoi(input)
  if (!doi) throw Error('Enter a DOI like 10.1234/example.')
  const record = await crossref('/' + encodeURIComponent(doi))
  if (validDoi(record?.DOI)?.toLowerCase() !== doi.toLowerCase())
    throw Error('No matching Crossref record. Check the DOI and the original publisher.')
  return fromCrossref(record)
}

// Called only on a deliberate lookup. No document, attachment or user identifiers are supplied here.
export async function findSources(query: string, limit: number) {
  const params = new URLSearchParams({ 'query.bibliographic': query.trim(), filter: 'type:journal-article', rows: String(limit) })
  const data = await crossref('?' + params)
  const records = new Map<string, SourceFields>()
  for (const item of data?.items ?? []) {
    if (item.type !== 'journal-article') continue
    try {
      const work = fromCrossref(item)
      records.set(work.doi!.toLowerCase(), work)
    } catch { /* Discard incomplete results instead of filling in their metadata. */ }
  }
  return [...records.values()].slice(0, limit)
}
