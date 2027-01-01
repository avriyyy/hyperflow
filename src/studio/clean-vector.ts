import { Issue } from './issue'

// A drawing from anywhere becomes one that holds shapes and nothing that runs or reaches out.
// Browsers have what reads and writes it, a server brings its own.
type Node = Element
export type Dom = { read(source: string): Node | null | undefined; write(root: Node): string }
const tags = new Set(
  'svg g path circle rect ellipse line polyline polygon defs clipPath mask title desc linearGradient radialGradient stop pattern use symbol text tspan'.split(
    ' ',
  ),
)
const attributes = new Set(
  'id viewBox width height xmlns preserveAspectRatio x y cx cy r rx ry dx dy x1 x2 y1 y2 fx fy d points transform gradientTransform gradientUnits spreadMethod patternUnits patternTransform offset fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset stroke-opacity clip-path clip-rule mask opacity color stop-color stop-opacity vector-effect font-size font-weight font-family text-anchor dominant-baseline href'.split(
    ' ',
  ),
)
export function cleanVector(source: string, dom: Dom) {
  try {
    if (
      new TextEncoder().encode(source).length > 500000 ||
      /<!DOCTYPE|<!ENTITY/i.test(source)
    )
      throw Error()
    const root = dom.read(source)
    if (!root || root.tagName !== 'svg') throw Error()
    let count = 0
    function clean(el: Node, level: number) {
      if (level > 48 || ++count > 6000 || !tags.has(el.tagName)) throw Error()
      if (el.hasAttribute('style')) {
        for (const pair of el.getAttribute('style')!.split(';')) {
          const [key, val] = pair.split(':').map((v) => v.trim())
          if (key && val && attributes.has(key)) el.setAttribute(key, val)
        }
      }
      if (el.hasAttribute('xlink:href'))
        el.setAttribute('href', el.getAttribute('xlink:href')!)
      for (let i = el.attributes.length - 1; i >= 0; i--) {
        const { name, value } = el.attributes.item(i)!
        if (!attributes.has(name)) {
          el.removeAttribute(name)
          continue
        }
        if (name === 'href' && !/^#[\w.:-]+$/.test(value)) throw Error()
        if (/url\s*\(/i.test(value) && !/^url\(#[\w.:-]+\)$/.test(value))
          throw Error()
        if (/[\\]/.test(value)) throw Error()
      }
      for (let node = el.firstChild; node;) {
        const next = node.nextSibling
        if (node.nodeType === 1) clean(node as unknown as Node, level + 1)
        else if (node.nodeType !== 3) el.removeChild(node)
        node = next
      }
    }
    clean(root, 0)
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    if (!root.hasAttribute('viewBox')) {
      const w = parseFloat(root.getAttribute('width') || ''),
        h = parseFloat(root.getAttribute('height') || '')
      if (w > 0 && h > 0) root.setAttribute('viewBox', '0 0 ' + w + ' ' + h)
    }
    return dom.write(root)
  } catch {
    throw new Issue(
      'Use a static SVG under 500 KB with self-contained vector shapes.',
    )
  }
}
