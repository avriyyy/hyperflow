import { attr, kid, escapeXml as e, type Element } from '../../work/xml'
import { absolute, quote } from './calc'
import { printSchema, type Page } from './grid'

export const margins = ['left', 'right', 'top', 'bottom', 'header', 'footer'] as const
export const headers = ['oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter'] as const
const headerFlags = ['differentOddEven', 'differentFirst', 'scaleWithDoc', 'alignWithMargins'] as const
const options = ['horizontalCentered', 'verticalCentered', 'headings', 'gridLines', 'gridLinesSet'] as const
const numbers = ['paperSize', 'fitToWidth', 'fitToHeight', 'scale'] as const
type Print = NonNullable<Page['print']>
function fields<T extends string, V>(node: Element | undefined, keys: readonly T[], read: (key: T) => V | undefined) {
  return Object.fromEntries(keys.flatMap((key) => {
    const value = node && read(key)
    return value === undefined ? [] : [[key, value]]
  })) as Partial<Record<T, V>>
}
const number = (node: Element | undefined, key: string) => {
  const v = attr(node, key)
  return v ? Number(v) : undefined
}
const bool = (node: Element | undefined, key: string) => {
  const v = attr(node, key)
  return v === undefined ? undefined : v === '1' || v === 'true'
}
export function readPrint(root: Element) {
  const setup = kid(root, 'pageSetup'),
    flags = kid(root, 'printOptions'),
    header = kid(root, 'headerFooter'),
    margin = kid(root, 'pageMargins'),
    fitToPage = bool(kid(root, 'sheetPr', 'pageSetUpPr'), 'fitToPage')
  if (!setup && !flags && !header && !margin && fitToPage === undefined) return
  return printSchema.safeParse({
    ...fields(setup, numbers, (k) => number(setup, k)),
    orientation: attr(setup, 'orientation'),
    margins: margin && fields(margin, margins, (k) => number(margin, k)),
    fitToPage,
    options: flags && fields(flags, options, (k) => bool(flags, k)),
    ...fields(header, headerFlags, (k) => bool(header, k)),
    ...fields(header, headers, (k) => kid(header, k)?.textContent?.slice(0, 255)),
  })
}

function attrs(data: object) {
  return Object.entries(data).filter(([, v]) => v !== undefined).map(([k, v]) =>
    ' ' + k + '="' + e(typeof v === 'boolean' ? Number(v) : v) + '"',
  ).join('')
}
export function printXml(p: Print) {
  const setup = attrs({ orientation: p.orientation, ...Object.fromEntries(numbers.map((k) => [k, p[k]])) })
  const head = headers.filter((k) => p[k] !== undefined).map((k) => '<' + k + '>' + e(p[k]) + '</' + k + '>').join('')
  const flags = attrs(Object.fromEntries(headerFlags.map((k) => [k, p[k]])))
  const margin = p.margins && { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3, ...p.margins }
  return (p.options ? '<printOptions' + attrs(p.options) + '/>' : '') +
    (margin ? '<pageMargins' + attrs(margin) + '/>' : '') +
    (setup ? '<pageSetup' + setup + '/>' : '') +
    (head || flags ? '<headerFooter' + flags + '>' + head + '</headerFooter>' : '')
}

export function printNames(p: Page, i: number) {
  if (!p.print) return ''
  const prefix = quote(p.name) + '!',
    entry = (name: string, value: string) =>
      '<definedName name="_xlnm.' + name + '" localSheetId="' + i + '">' + e(value) + '</definedName>'
  const rows = p.print.repeatRows?.split(':').map((r) => '$' + r).join(':')
  return (rows ? entry('Print_Titles', prefix + rows) : '') +
    (p.print.area?.length ? entry('Print_Area', p.print.area.map((r) => prefix + absolute(r)).join(',')) : '')
}
