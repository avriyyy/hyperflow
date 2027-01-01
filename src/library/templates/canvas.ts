import { start } from './common'
import type { Board, Graphic, Token } from '../../studio/model'

type Paint = 'paper' | 'ink' | 'mark' | 'second'
type Tools = {
  page(name: string, w: number, h: number): void
  text(s: string, x: number, y: number, w: number, size: number, weight?: number, paint?: Paint): void
  box(x: number, y: number, w: number, h: number, paint?: Paint, radius?: number): void
  dot(x: number, y: number, d: number, paint?: Paint): void
}
export function canvas(id: string, title: string, tags: string, about: string, colors: string, font: string, draw: (tools: Tools) => void) {
  const { template, put } = start('design', id, title, 'Design', tags, about)
  const boards: Board[] = [], tokens: Token[] = []
  function token(name: string, value: string, kind: Token['kind'] = 'Colors') {
    const t = { id: crypto.randomUUID(), name, value, kind, set: 'Artwork' }
    tokens.push(t)
    return t
  }
  const [paper, ink, mark, second] = colors.split(' ').map((v,i) => token(['Paper','Ink','Mark','Secondary'][i],'#'+v))
  const paints = { paper, ink, mark, second }, heading = token('brand/font-heading', font, 'Font family'), body = token('brand/font-body','Inter','Font family')
  function layer(type: Graphic['type'], x: number, y: number, w: number, h: number, paint: Paint, radius = 0, content = '', size = 16, weight = 400) {
    const b = boards.at(-1)!, frame = type === 'Frame', face = weight >= 600 ? heading : body
    b.items.push({ id: crypto.randomUUID(), asset: crypto.randomUUID(), x, y, w, h, explicitParent: true,
      ...(frame ? { autoContainer: true, presentation: { flow: 'Freeform' } } : { parentFrame: b.items[0].id }),
      tokens: { fill: paints[paint].id, ...(content && { family: face.id }) },
      graphic: { type, name: frame ? b.name : content.slice(0,60) || type, fill: paints[paint].value, content, size,
        weight, family: face.value, leading: 1.12, radius, opacity: 1, rotation: 0 } })
  }
  draw({
    page(name, w, h) {
      boards.push({ name, id: crypto.randomUUID(), mode: 'canvas', x: 0, y: 0, zoom: Math.min(1, 760/w, 610/h), items: [] })
      layer('Frame',0,0,w,h,'paper')
    },
    text: (s,x,y,w,size,weight=400,paint='ink') => layer('Text',x,y,w,Math.ceil(size*1.15*s.split('\n').length),paint,0,s,size,weight),
    box: (x,y,w,h,paint='mark',r=0) => layer('Rectangle',x,y,w,h,paint,r),
    dot: (x,y,d,paint='mark') => layer('Ellipse',x,y,d,d,paint),
  })
  put('design', { canvas: { boards, tokens, assets: [] } })
  return template
}
