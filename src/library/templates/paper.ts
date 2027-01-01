import { start } from './common'

export function paper(id: string, title: string, group: string, tags: string, about: string, accent: string, size: number, lines: string[]) {
  const { template, put } = start('doc', id, title, group, tags, about)
  const academic = group === 'University', thesis = id === 'skripsi', indo = template.language === 'id'
  const chapters = academic && id !== 'praktikum'
  const serif = academic || size % 2 === 1, font = serif ? 'Times New Roman' : 'Arial'
  put('page', {
    paper: 'A4', language: indo ? 'id-ID' : 'en-US', top: academic ? 40 : 24, left: academic ? 40 : 24, right: academic ? 30 : 24, bottom: academic ? 30 : 24,
    header: { left: title, right: indo ? 'Contoh' : 'Sample', size: 9, color: accent },
    footer: { left: indo ? 'Halaman {page}' : 'Page {page}', right: '2026', color: '#49515b', size: 9 },
  })
  put('styles', { names: {
    body: { font, size: serif ? 12 : 11.5, line: thesis ? 2 : academic ? 1.5 : 1.25, after: thesis ? 0 : 9, first: thesis ? 12.7 : 0, align: academic ? 'justify' : 'left' },
    title: { size, weight: size > 32 ? 400 : 700, color: accent, align: academic ? 'center' : 'left', after: 14 },
    heading1: { size: academic ? 14 : 16, color: accent, ...(id === 'agreement' && { numbering: 'number' }), ...(chapters && { numbering: 'chapter', pageBreak: true, align: 'center' }) },
    heading2: { size: 12, before: 14 },
    caption: { size: 10.5, align: 'left', color: accent, after: 10 },
    label: { font: 'Arial', size: 10, weight: 700, color: accent, after: 14, align: academic ? 'center' : 'left' },
    subtitle: { size: academic ? 12 : 14, align: academic ? 'center' : 'left', after: 18 },
  } })
  for (const line of lines) {
    const s = line.slice(1)
    if (line === '-') put('line', { stroke: 1, color: accent })
    else if (line === '/') put('break', { kind: 'page' })
    else if (line === '=') put('toc', { depth: 2 })
    else if (line[0] === '@') put('signature', { signers: s.split('|').map((name) => ({ name })), space: 22 })
    else if (line[0] === '|') {
      const rows = s.split(';').map((row) => row.split('|').map((text) => ({ runs: [{ text }] })))
      put('table', { rows, widths: rows[0].map(() => (academic ? 139 : 161) / rows[0].length), header: true, border: '#c8ced4', headFill: '#edf2f4' })
    } else {
      const styles: Record<string, string> = { ':': 'caption', '!': 'title', '#': 'heading1', '+': 'heading2', '>': 'subtitle', '*': 'label', '~': 'quote' }
      const style = styles[line[0]]
      put('text', { style: style ?? 'body', runs: [{ text: style ? s : line }] })
    }
  }
  return template
}
