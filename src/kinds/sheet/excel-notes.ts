import { attr, every, kid, kids, escapeXml as e, type Element } from '../../work/xml'
import { point, range, type Cell } from './grid'
import { main } from './excel-styles'

type Note = NonNullable<Cell['note']>
const max = 10000
export function readNotes(legacy: Element | undefined, threaded: Element | undefined, people: Element | undefined, warnings: Set<string>) {
  const notes = new Map<string, Note>(),
    authors = kids(kid(legacy, 'authors'), 'author').slice(0, max),
    names = new Map(kids(people).slice(0, max).map((p) => [attr(p, 'id'), attr(p, 'displayName')?.slice(0, 255)]))
  const address = (el: Element) => {
    const a = (attr(el, 'ref') ?? '').toUpperCase()
    if (a.includes(':') || !range.safeParse(a).success) return
    return a
  }
  const comments = kids(kid(legacy, 'commentList'), 'comment'),
    threads = kids(threaded, 'ThreadedComment').concat(kids(threaded, 'threadedComment')),
    threadedRefs = new Set<string>()
  if (comments.length > max || threads.length > max) warnings.add('Extra Excel notes were omitted.')
  for (const el of comments.slice(0, max)) {
    const a = address(el),
      text = every(kid(el, 'text'), 't').map((t) => t.textContent ?? '').join(''),
      author = authors[Number(attr(el, 'authorId'))]?.textContent?.slice(0, 255)
    if (a && text) notes.set(a, { text: text.slice(0, 32767), ...(author && { author }) })
  }
  for (const el of threads.slice(0, max)) {
    const a = address(el)
    if (!a) continue
    const by = names.get(attr(el, 'personId')) || 'Unknown author',
      text = kid(el, 'text')?.textContent ?? '',
      before = threadedRefs.has(a) ? notes.get(a)?.text ?? '' : '',
      line = text.split(/\r?\n/).map((s) => by + ': ' + s).join('\n')
    notes.set(a, { text: (before ? before + '\n' + line : line).slice(0, 32767) })
    threadedRefs.add(a)
  }
  return notes
}

export function writeNotes(notes: [string, Note][]) {
  const authors = new Map<string, number>()
  const entries = notes.map(([a, note]) => {
    const author = note.author ?? ''
    if (!authors.has(author)) authors.set(author, authors.size)
    return '<comment ref="' + a + '" authorId="' + authors.get(author) + '"><text><t xml:space="preserve">' + e(note.text) + '</t></text></comment>'
  })
  const comments = '<comments xmlns="' + main + '"><authors>' +
    [...authors.keys()].map((s) => '<author>' + e(s) + '</author>').join('') +
    '</authors><commentList>' + entries.join('') + '</commentList></comments>'
  const vml = '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
    '<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>' +
    '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe">' +
    '<v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>' +
    notes.map(([a], i) => {
      const { r, c } = point(a)
      return '<v:shape id="_x0000_s' + (1025 + i) + '" type="#_x0000_t202" style="position:absolute;margin-left:0;margin-top:0;width:108pt;height:60pt;z-index:1;visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">' +
        '<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/>' +
        '<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"/></v:textbox><x:ClientData ObjectType="Note">' +
        '<x:MoveWithCells/><x:SizeWithCells/><x:AutoFill>False</x:AutoFill><x:Row>' + (r - 1) + '</x:Row><x:Column>' + (c - 1) + '</x:Column>' +
        '</x:ClientData></v:shape>'
    }).join('') + '</xml>'
  return { comments, vml }
}
