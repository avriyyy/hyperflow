import { DOMParser, type Document, type Element, type Node } from '@xmldom/xmldom'

// XML in the browser and on the server, without caring about prefixes.
export type { Element }
// The parser of the browser reads a large file many times faster. It is strict, so what it
// refuses goes to the other one, which also works on the server and in workers.
export function parseXml(source: string): Document {
  const text = source.replace(/^\uFEFF/, '').trimStart()
  if (typeof window !== 'undefined' && window.DOMParser) {
    const made = new window.DOMParser().parseFromString(text, 'text/xml')
    if (!made.getElementsByTagName('parsererror').length) return made as unknown as Document
  }
  return new DOMParser({ onError: () => {} }).parseFromString(text, 'text/xml')
}
const isElement = (n: Node): n is Element => n.nodeType === 1
export const nameOf = (e: Element) => e.localName ?? e.nodeName.replace(/^.*:/, '')
// The elements right below, all or only those with this name.
export function kids(e: Element | Document | undefined, name?: string): Element[] {
  const out: Element[] = []
  for (let n = e?.firstChild; n; n = n.nextSibling) if (isElement(n) && (!name || nameOf(n) === name)) out.push(n)
  return out
}
// Follows a path of names: kid(p, 'pPr', 'jc').
export function kid(e: Element | Document | undefined, ...path: string[]): Element | undefined {
  let at: Element | Document | undefined = e
  for (const name of path) at = kids(at, name)[0]
  return at as Element | undefined
}
// All elements with this name, at any depth.
export function every(e: Element | Document | undefined, name: string): Element[] {
  const out: Element[] = []
  // By steps and not by recursion: files can be nested deeper than the stack.
  const top: Node | undefined = e
  let n: Node | null | undefined = e?.firstChild
  while (n) {
    if (isElement(n) && nameOf(n) === name) out.push(n)
    let next: Node | null = n.firstChild
    for (let up: Node | null = n; !next && up && up !== top; up = up.parentNode) next = up.nextSibling
    n = next
  }
  return out
}
// An attribute with or without its prefix: attr(e, 'val') finds w:val too.
export function attr(e: Element | undefined, name: string) {
  if (!e) return
  if (e.hasAttribute(name)) return e.getAttribute(name)!
  for (let i = 0; i < e.attributes.length; i++) if (e.attributes[i].localName === name) return e.attributes[i].value
}
export const escapeXml = (s: unknown) =>
  String(s ?? '')
    // Characters XML does not allow at all.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
// Links inside the file, such as #item, have no meaning elsewhere.
export const link = (url: string | undefined, text: string) =>
  url && /^(https?:|mailto:)/.test(url) ? '<a href="' + escapeXml(url) + '">' + text + '</a>' : text
