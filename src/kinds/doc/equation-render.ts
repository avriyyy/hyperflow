import { mathjax } from '@mathjax/src/js/mathjax.js'
import { TeX } from '@mathjax/src/js/input/tex.js'
import { SVG } from '@mathjax/src/js/output/svg.js'
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js'
import { SerializedMmlVisitor } from '@mathjax/src/js/core/MmlTree/SerializedMmlVisitor.js'
import { STATE } from '@mathjax/src/js/core/MathItem.js'
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js'
import { attr, every, escapeXml, kids, nameOf, parseXml, type Element } from '../../work/xml'

const adaptor = liteAdaptor({ fontSize: 16 })
RegisterHTMLHandler(adaptor)
const tex = new TeX({
  packages: ['base', 'ams'],
  maxBuffer: 6000,
  maxMacros: 1000,
  formatError: (_jax: unknown, error: Error) => { throw error },
})
const svg = new SVG({ fontCache: 'none' })
const html = mathjax.document('', { InputJax: tex, OutputJax: svg })
const visitor = new SerializedMmlVisitor()
const fonts = import.meta.env ? import.meta.glob('/node_modules/@mathjax/mathjax-newcm-font/mjs/svg/dynamic/*.js') : undefined
mathjax.asyncLoad = (path) => {
  const name = path.split('/').at(-1)!
  if (!/^[a-z\d_-]+\.js$/i.test(name)) throw Error('Unknown math font.')
  return fonts ? fonts['/node_modules/@mathjax/mathjax-newcm-font/mjs/svg/dynamic/' + name]() :
    import('@mathjax/mathjax-newcm-font/mjs/svg/dynamic/' + name)
}

const attrs: Record<string, string[]> = {
  g: ['transform', 'fill', 'stroke', 'stroke-width'],
  path: ['d', 'transform', 'fill', 'stroke', 'stroke-width'],
  rect: ['x', 'y', 'width', 'height', 'transform', 'fill', 'stroke', 'stroke-width'],
}
function vector(el: Element): string {
  const tag = nameOf(el)
  if (!Object.hasOwn(attrs, tag)) return ''
  return '<' + tag + attrs[tag].map((key) => {
    const val = attr(el, key)
    return val === undefined ? '' : ' ' + key + '="' + escapeXml(val) + '"'
  }).join('') + '>' + kids(el).map(vector).join('') + '</' + tag + '>'
}

export async function render(tex: string, display: boolean) {
  const options = { display, em: 16, ex: 8, containerWidth: 1200 }
  const output = await mathjax.handleRetriesFor(() => html.convert(tex, options))
  const root = every(parseXml(adaptor.outerHTML(output)), 'svg')[0]
  const [x, y, w, h] = (attr(root, 'viewBox') ?? '').split(/\s+/).map(Number)
  if (!Number.isFinite(x) || !Number.isFinite(y) || !(w > 0) || !(h > 0)) throw Error('Enter a LaTeX expression.')
  const mml = visitor.visitTree(html.convert(tex, { ...options, end: STATE.CONVERT }))
  return { x, y, w, h, paths: kids(root).map(vector).join('').replaceAll('currentColor', 'inherit'), mml }
}
