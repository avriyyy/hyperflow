import { start } from './common'
import { col } from '../../kinds/sheet/grid'

export function book(id: string, title: string, group: string, tags: string, about: string, accent: string, chart: string, heading: string, formula: string, data: (string | number)[][], total: string, finding: string) {
  const { template, put } = start('sheet', id, title, group, tags, about)
  const indo = template.language === 'id'
  const [dimension, ...states] = ({
    attendance:'Section|Oak|Cedar|Maple', marks:'Kelas|Kelas A|Kelas B|Kelas C', payroll:'Team|Intake|Printing|Dispatch',
    budget:'Cost type|Fixed|Variable|Reserve', bill:'Approval|Approved|Pending|Revise', cash:'Pemeriksaan|Diperiksa|Menunggu|Koreksi',
    'break-even':'Outlet|Studio|Market|Online', stock:'Location|Store A|Store B|Workshop', 'project-plan':'Progress|Complete|Active|Planned',
    comparison:'Review|Shortlist|Reserve|Declined', kpi:'Owner|Service|Sales|Operations', loan:'Year half|Jul–Dec 25|Jan–Jun 26|Jul–Dec 26',
    habit:'Time|Morning|Midday|Evening', 'quote-sheet':'Scope|Base|Optional|Alternate', 'sales-dashboard':'Period|H1 2025|H2 2025|H1 2026',
    survey:'Window|Morning|Afternoon|Evening', timetable:'Session|Class|Study|Practice', trip:'Paid by|Rae|Suri|Lin',
  } as Record<string,string>)[id].split('|')
  const heads = [...heading.split('|'), dimension], end = data.length + 1, last = col(heads.length), percent = heads[1].includes('%')
  const widths = Object.fromEntries(heads.map((s, i) => [col(i + 1), i === 0 ? 184 : id === 'project-plan' && i > 3 && i < heads.length - 1 ? 64 : Math.max(s.length * 10 + 24, 128)]))
  const page = put('sheet', {
    name: 'Input', color: accent, palette: [accent, '#cd6a35', '#20685e', '#b29349', '#6c85ae', '#985373'],
    locale: template.language === 'id' ? 'id-ID' : 'en-US', frozenRows: 1, gridlines: false, widths,
    heights: Object.fromEntries(Array.from({ length: end + 1 }, (_, i) => [i + 1, i ? 32 : 42])),
  })
  const head = put('style', { bold: true, color: '#ffffff', fill: accent, size: 14 })
  const result = put('style', { bold: true, color: accent, fill: '#eef3f6', format: percent ? 'percent' : 'number' })
  const input = put('style', { color: '#214773', borders: { bottom: '#dde5ed' } })
  const summary = put('style', { bold: true, borders: { top: accent } })
  const rows = data.map(([label, ...values], i) => {
    const r = i + 2
    const calc = (f: string) => f.replaceAll('?', String(r)).replaceAll('@', String(r - 1)).replaceAll('!', String(end))
    const f = id === 'cash' && !i ? '=C2-D2' : calc(formula)
    const row = [{ v: label, s: input }, { f, s: result }, ...values.map((v) => typeof v === 'string' && v.startsWith('=') ? { f: calc(v), s: input } : { v, s: input })]
    if (id === 'project-plan') for (let w = 1; w <= 6; w++) row.push({ f: '=IF(AND(C' + r + '<=' + w + ',D' + r + '>=' + w + '),"━━","")', s: result })
    const bucket = id === 'budget' ? [0,1,1,0,1,2,0,0,1,1,1,2,1,2,0,1][i]
      : id === 'loan' || id === 'sales-dashboard' ? Math.floor(i/6)
      : id === 'survey' || id === 'timetable' ? Math.floor(i/5)
      : id === 'project-plan' ? (Number(values[1]) < 3 ? 0 : Number(values[0]) <= 3 ? 1 : 2)
      : i % 7 === 4 ? 2 : i % 3 === 2 ? 1 : 0
    row.push({ v: states[bucket], s: input })
    return row
  })
  put('block', { cells: {}, start: 'A1', rows: [
    heads.map((v) => ({ v, s: head })), ...rows,
    [{ v: total.split('|')[0], s: summary }, { f: '=' + total.split('|')[1] + '(B2:B' + end + ')', s: result }],
  ] }, page)
  put('table', { name: 'Records', range: 'A1:' + last + end }, page)
  const list = (range: string, options: string[]) => put('rule', { kind: 'validation', range, op: 'list', choices: options.map(label => ({ label })) }, page)
  list(last + '2:' + last + end, states)
  if (id === 'attendance') list('C2:F' + end, ['Present','Absent','Excused'])
  if (id === 'timetable') for (const c of [1,5,6]) list(col(c) + '2:' + col(c) + end, [...new Set(data.map(r => String(r[c === 1 ? 0 : c - 2])))])
  const flag = put('style', { fill: '#fff1cc', color: '#6b320a', bold: true })
  put('rule', { kind: 'format', range: last + '2:' + last + end, op: 'equal', value: states[2], s: flag }, page)
  put('rule', { kind: 'format', range: 'B2:B' + end, op: 'lessThan', value: percent && id !== 'survey' ? 0.8 : id === 'marks' ? 75 : id === 'stock' ? 5 : 0, s: flag }, page)
  put('chart', { kind: chart, range: 'A1:B' + end, anchor: 'A' + (end + 3), width: 980, height: 464, title: finding }, page)
  const tab = put('sheet', { name: indo ? 'Ringkasan' : 'Summary', color: accent, gridlines: false, frozenRows: 1,
    widths: { A: 216, B: 190, C: 190, D: 210 }, heights: { 1: 44, 2: 38, 3: 38, 4: 38, 6: 36, 7: 36 }, palette: [accent,'#b35826','#447458'] })
  const status = 'Input!' + last + '2:' + last + end, values = 'Input!B2:B' + end
  const fn = total.split('|')[1]
  const headers = [heads.at(-1), indo ? 'Baris' : 'Records', total.split('|')[0], indo ? 'Proporsi' : 'Record share']
  const share = put('style', { format: 'percent' })
  put('block', { start: 'A1', cells: {}, rows: [
    headers.map(v => ({ v, s: head })),
    ...states.map((v,i) => [{ v, s: input }, { f: '=COUNTIF(' + status + ',A' + (i+2) + ')' },
      { f: '=IFERROR(' + fn + 'IFS(' + values + ',' + status + ',A' + (i+2) + '),0)', s: result },
      { f: '=IFERROR(B' + (i+2) + '/SUM(B2:B4),0)', s: share }]),
    [],
    [indo ? 'Tertinggi' : 'Highest value', heads[0], indo ? 'Terendah' : 'Lowest value', heads[0]].map(v => ({ v, s: head })),
    ['MAX','MIN'].flatMap(f => [{ f: '=' + f + '(' + values + ')', s: result },
      { f: '=IFERROR(INDEX(Input!A2:A' + end + ',MATCH(' + (f === 'MAX' ? 'A7' : 'C7') + ',' + values + ',0)),"")' }]),
  ] }, tab)
  put('chart', { kind: 'donut', range: 'A1:B4', anchor: 'A9', width: 660, height: 310, title: indo ? 'Jumlah baris per ' + dimension.toLowerCase() : 'Records by ' + dimension.toLowerCase() }, tab)
  return template
}
