import { attr, escapeXml, kids, kid, nameOf, parseXml, type Element } from '../../work/xml'

const om = (tag: string, text: string) => '<m:' + tag + '>' + text + '</m:' + tag + '>'
const wrap = (tag: string, parts: Record<string, string>) => om(tag, Object.entries(parts).map(([k, v]) => om(k, v)).join(''))
const word = (text: string) => om('r', om('t', escapeXml(text)))
function mathNode(el: Element): string {
  const children = kids(el), part = (n: number) => children[n] ? mathNode(children[n]) : ''
  switch (nameOf(el)) {
    case 'mfrac': return wrap('f', { num: part(0), den: part(1) })
    case 'msqrt': return om('rad', '<m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>' + om('e', children.map(mathNode).join('')))
    case 'mroot': return wrap('rad', { deg: part(1), e: part(0) })
    case 'msub': return wrap('sSub', { e: part(0), sub: part(1) })
    case 'msup': return wrap('sSup', { e: part(0), sup: part(1) })
    case 'msubsup': return wrap('sSubSup', { e: part(0), sub: part(1), sup: part(2) })
    case 'mover': return wrap('limUpp', { e: part(0), lim: part(1) })
    case 'munder': return wrap('limLow', { e: part(0), lim: part(1) })
    case 'munderover': return wrap('limUpp', { e: wrap('limLow', { e: part(0), lim: part(1) }), lim: part(2) })
    case 'mtable': return om('m', children.filter((r) => nameOf(r) === 'mtr').map((row) =>
      om('mr', kids(row, 'mtd').map((cell) => om('e', mathNode(cell))).join('')),
    ).join(''))
    case 'mi': case 'mn': case 'mo': case 'mtext': return word(el.textContent ?? '')
    case 'annotation': case 'annotation-xml': return ''
    default: return children.map(mathNode).join('')
  }
}
export function toOmml(mml: string, display = false) {
  const root = kids(parseXml(mml))[0], content = om('oMath', mathNode(root))
  return display ? om('oMathPara', om('oMathParaPr', '<m:jc m:val="center"/>') + content) : content
}

const symbols: Record<string, string> = {
  '∑': '\\sum ', '∏': '\\prod ', '∫': '\\int ', '∞': '\\infty ', '×': '\\times ', '÷': '\\div ',
  '·': '\\cdot ', '±': '\\pm ', '−': '-', '≤': '\\leq ', '≥': '\\geq ', '≠': '\\ne ', '→': '\\to ',
  'α': '\\alpha ', 'β': '\\beta ', 'γ': '\\gamma ', 'δ': '\\delta ', 'θ': '\\theta ', 'λ': '\\lambda ',
  'μ': '\\mu ', 'π': '\\pi ', 'σ': '\\sigma ', 'ω': '\\omega ', 'Δ': '\\Delta ', 'Ω': '\\Omega ',
  '⁡': '', '⁢': '', '\\': '\\backslash ', '{': '\\{', '}': '\\}', '_': '\\_', '%': '\\%', '&': '\\&', '$': '\\$', '#': '\\#', '^': '\\hat{}',
}
export function fromOmml(el?: Element): string {
  if (!el) return ''
  const part = (tag: string) => fromOmml(kid(el, tag)), e = () => part('e')
  const sub = () => '_{' + part('sub') + '}', sup = () => '^{' + part('sup') + '}'
  switch (nameOf(el)) {
    case 'f': return '\\frac{' + part('num') + '}{' + part('den') + '}'
    case 'rad': return '\\sqrt' + (part('deg') ? '[' + part('deg') + ']' : '') + '{' + e() + '}'
    case 'sSub': return '{' + e() + '}' + sub()
    case 'sSup': return '{' + e() + '}' + sup()
    case 'sSubSup': return '{' + e() + '}' + sub() + sup()
    case 'limLow': return '\\underset{' + part('lim') + '}{' + e() + '}'
    case 'limUpp': return '\\overset{' + part('lim') + '}{' + e() + '}'
    case 'nary': {
      const symbol = attr(kid(el, 'naryPr', 'chr'), 'val') ?? '∫'
      return (symbols[symbol] ?? symbol) + (part('sub') ? sub() : '') + (part('sup') ? sup() : '') + ' ' + e()
    }
    case 'm': return '\\begin{matrix}' + kids(el, 'mr').map((r) => kids(r, 'e').map(fromOmml).join('&')).join('\\\\') + '\\end{matrix}'
    case 't': return [...(el.textContent ?? '')].map((c) => symbols[c] ?? c).join('')
    default: return kids(el).filter((v) => !nameOf(v).endsWith('Pr')).map(fromOmml).join('')
  }
}
