import { attr, every, kid, kids, escapeXml as e, type Element } from '../../work/xml'
import { periods, thresholdKinds, address, rect, schema, type Rule } from './grid'
import { readColor, rgb } from './excel-styles'

const x14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'
const xm = 'http://schemas.microsoft.com/office/excel/2006/main'
const rootExtension = '{78C0D931-6437-407D-A8EE-F0AAD7539E65}'
const ruleExtension = '{B025F937-C7B1-47D3-B67F-A62EFF666E3E}'
const yes = (el: Element, key: string) => ['1', 'true'].includes(attr(el, key) ?? '')
const num = (el: Element, key: string) => {
  const v = attr(el, key)
  return v === undefined ? undefined : Number(v)
}
type Threshold = NonNullable<Rule['bar']>['min']
function limit(el: Element): Threshold {
  const type = attr(el, 'type'),
    value = attr(el, 'val') ?? kid(el, 'f')?.textContent ?? undefined
  return {
    type: type === 'autoMin' ? 'min' : type === 'autoMax' ? 'max' : thresholdKinds.find((k) => k === type) ?? 'num',
    value: value === undefined || ['min', 'max', 'autoMin', 'autoMax'].includes(type ?? '')
      ? undefined : type === 'formula' ? value.slice(0, 8192) : Number(value),
  }
}
export function advancedFormat(el: Element, extra?: Element): Partial<Rule> | undefined {
  switch (attr(el, 'type')) {
    case 'colorScale': {
      const node = kid(extra ?? el, 'colorScale'),
        colors = kids(node, 'color')
      return { op: 'colorScale', stops: kids(node, 'cfvo').map((v, i) => ({ ...limit(v), color: readColor(colors[i]) ?? '#638ec6' })) }
    }
    case 'dataBar': {
      const base = kid(el, 'dataBar'),
        extended = kid(extra, 'dataBar'),
        node = extended ?? base,
        [min, max] = kids(node, 'cfvo')
      if (!node || !min || !max) return
      return { op: 'dataBar', bar: {
        min: limit(min), max: limit(max),
        color: readColor(kid(node, 'fillColor') ?? kid(base, 'color')) ?? '#638ec6',
        negativeColor: readColor(kid(node, 'negativeFillColor')),
        minLength: num(node, 'minLength') ?? (base && num(base, 'minLength')),
        maxLength: num(node, 'maxLength') ?? (base && num(base, 'maxLength')),
        showValue: !['0', 'false'].includes(attr(node, 'showValue') ?? attr(base, 'showValue') ?? '1'),
      } }
    }
    case 'top10': return { op: 'top', rank: num(el, 'rank') ?? 10, bottom: yes(el, 'bottom'), percent: yes(el, 'percent') }
    case 'duplicateValues': return { op: 'duplicates' }
    case 'uniqueValues': return { op: 'unique' }
    case 'containsText': return { op: 'contains', value: (attr(el, 'text') ?? '').slice(0, 255) }
    case 'timePeriod': {
      const period = periods.find((v) => v === attr(el, 'timePeriod'))
      return period ? { op: 'date', period } : undefined
    }
  }
}
export function extensions(root: Element) {
  const overrides = new Map<string, Element>(),
    fallbacks = new Set(every(root, 'conditionalFormatting').flatMap((node) =>
      node.namespaceURI === x14 ? [] : kids(node, 'cfRule').flatMap((rule) => {
        const id = extensionId(rule)
        return id ? [id] : []
      }),
    )),
    standalone: [Element, string][] = []
  for (const node of every(kid(root, 'extLst'), 'conditionalFormatting').slice(0, 10000)) {
    const range = kid(node, 'sqref')?.textContent ?? ''
    for (const rule of kids(node, 'cfRule')) {
      const id = attr(rule, 'id')?.toUpperCase()
      if (id && fallbacks.has(id)) overrides.set(id, rule)
      else standalone.push([rule, range])
    }
  }
  return { overrides, standalone }
}
export const extensionId = (el: Element) => every(kid(el, 'extLst'), 'id')[0]?.textContent?.toUpperCase()
function cfvo(v: Threshold, prefix = '') {
  const start = '<' + prefix + 'cfvo type="' + v.type + '"'
  if (v.value === undefined) return start + (prefix ? '/>' : ' val="0"/>')
  const value = e(String(v.value).replace(/^=/, ''))
  return prefix ? start + '><xm:f>' + value + '</xm:f></x14:cfvo>' : start + ' val="' + value + '"/>'
}
export function formatXml(rule: Rule, priority: number, dxf: number | undefined, formula: (v?: Rule['value']) => string) {
  if (!schema.rule.safeParse(ruleFields(rule)).success || rule.op === 'list') return
  let type = 'cellIs',
    attrs = '',
    body = '',
    extension = ''
  const a = address(rect(rule.range))
  const f = (v: string) => '<formula>' + e(v) + '</formula>'
  switch (rule.op) {
    case 'colorScale':
      if (!rule.stops?.length) return
      type = 'colorScale'
      body = '<colorScale>' + rule.stops.map((stop) => cfvo(stop)).join('') +
        rule.stops.map((stop) => '<color rgb="' + rgb(stop.color) + '"/>').join('') + '</colorScale>'
      break
    case 'dataBar': {
      const bar = rule.bar
      if (!bar) return
      type = 'dataBar'
      const options = (bar.minLength === undefined ? '' : ' minLength="' + bar.minLength + '"') +
        (bar.maxLength === undefined ? '' : ' maxLength="' + bar.maxLength + '"') +
        (bar.showValue === undefined ? '' : ' showValue="' + Number(bar.showValue) + '"')
      body = '<dataBar' + options + '>' + cfvo(bar.min) + cfvo(bar.max) + '<color rgb="' + rgb(bar.color) + '"/></dataBar>'
      if (bar.negativeColor) {
        const id = '{' + crypto.randomUUID().toUpperCase() + '}'
        body += '<extLst><ext uri="' + ruleExtension + '" xmlns:x14="' + x14 + '"><x14:id>' + id + '</x14:id></ext></extLst>'
        extension = '<x14:conditionalFormatting><x14:cfRule type="dataBar" id="' + id + '"><x14:dataBar' + options +
          ' negativeBarColorSameAsPositive="0">' + cfvo(bar.min, 'x14:') + cfvo(bar.max, 'x14:') +
          '<x14:fillColor rgb="' + rgb(bar.color) + '"/><x14:negativeFillColor rgb="' + rgb(bar.negativeColor) +
          '"/></x14:dataBar></x14:cfRule><xm:sqref>' + e(rule.range) + '</xm:sqref></x14:conditionalFormatting>'
      }
      break
    }
    case 'top':
      type = 'top10'
      attrs = ' rank="' + (rule.rank ?? 10) + '" percent="' + Number(!!rule.percent) + '" bottom="' + Number(!!rule.bottom) + '"'
      break
    case 'duplicates': type = 'duplicateValues'; break
    case 'unique': type = 'uniqueValues'; break
    case 'contains': {
      type = 'containsText'
      const text = String(rule.value ?? '')
      attrs = ' operator="containsText" text="' + e(text) + '"'
      body = f('NOT(ISERROR(SEARCH("' + text.replace(/[~*?]/g, '~$&').replaceAll('"', '""') + '",' + a + ')))')
      break
    }
    case 'date':
      type = 'timePeriod'
      attrs = ' timePeriod="' + (rule.period ?? 'today') + '"'
      body = f(dateFormula(rule.period ?? 'today', a))
      break
    default:
      attrs = ' operator="' + rule.op + '"'
      body = '<formula>' + formula(rule.value) + '</formula>' +
        (rule.op === 'between' ? '<formula>' + formula(rule.end) + '</formula>' : '')
  }
  return {
    xml: '<conditionalFormatting sqref="' + e(rule.range) + '"><cfRule type="' + type + '" priority="' + priority + '"' +
      (dxf === undefined ? '' : ' dxfId="' + dxf + '"') + (rule.stop ? ' stopIfTrue="1"' : '') + attrs + '>' + body + '</cfRule></conditionalFormatting>',
    extension,
  }
}
function ruleFields({ id: _id, type: _type, in: _in, at: _at, ...data }: Rule) { return data }
function dateFormula(period: NonNullable<Rule['period']>, a: string) {
  const x = 'INT(' + a + ')',
    today = 'TODAY()',
    week = today + '-WEEKDAY(' + today + ')+1',
    between = (lo: string, hi: string) => 'AND(' + x + '>=' + lo + ',' + x + '<' + hi + ')',
    month = (n: number) => 'DATE(YEAR(' + today + '),MONTH(' + today + ')+' + n + ',1)'
  switch (period) {
    case 'yesterday': return x + '=' + today + '-1'
    case 'tomorrow': return x + '=' + today + '+1'
    case 'last7Days': return between(today + '-6', today + '+1')
    case 'lastWeek': return between(week + '-7', week)
    case 'thisWeek': return between(week, week + '+7')
    case 'nextWeek': return between(week + '+7', week + '+14')
    case 'lastMonth': return between(month(-1), month(0))
    case 'thisMonth': return between(month(0), month(1))
    case 'nextMonth': return between(month(1), month(2))
    default: return x + '=' + today
  }
}
export const wrapExtensions = (xml: string) => '<extLst><ext uri="' + rootExtension + '" xmlns:x14="' + x14 + '">' +
  '<x14:conditionalFormattings xmlns:xm="' + xm + '">' + xml + '</x14:conditionalFormattings></ext></extLst>'
export const handledExtension = (node: Element) => attr(node, 'uri')?.toUpperCase() === rootExtension
