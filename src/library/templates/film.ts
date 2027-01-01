import { start } from './common'
import { blocks, blockLayers } from '../../kinds/motion/blocks'

const feature: Record<string, [number, string, string, string]> = {
  app: [1, 'desktop-window', 'feather', 'glow'],
  compare: [3, 'delta-bars', 'split', 'grain'],
  countdown: [3, 'stamp-reveal', 'shutter', 'halation'],
  data: [2, 'line-chart', 'feather', 'grain'],
  'end-card': [1, 'next-up', 'dip', 'glow'],
  hours: [3, 'day-planner', 'barnDoors', 'grain'],
  interlude: [1, 'transit-route', 'waves', 'grain'],
  invite: [1, 'event-card', 'diamond', 'grain'],
  list: [0, 'checklist', 'split', 'grain'],
  logo: [1, 'logo-assembly', 'diamond', 'halation'],
  'lower-third': [1, 'interview-line', 'dip', 'grain'],
  post: [1, 'feed-post', 'filmStrip', 'grain'],
  product: [2, 'stacked-headline', 'shutter', 'grain'],
  quote: [1, 'marginal-note', 'feather', 'grain'],
  title: [0, 'title-gate', 'waves', 'halation'],
  'year-review': [0, 'milestone-line', 'split', 'grain'],
}

export function film(id: string, title: string, tags: string, about: string, ratio: string, colors: string, font: string, enter: string, scenes: string[]) {
  const { template, put } = start('motion', id, title, 'Video', tags, about)
  const [paper, ink, accent] = colors.split(' ').map((s) => '#' + s)
  const w = ratio === 'wide' ? 1920 : 1080, h = ratio === 'tall' ? 1920 : 1080
  const fps = 30, brand = { colors: [{ name: 'Text', value: ink }, { name: 'Accent', value: accent }], heading: font, body: 'Inter' }
  const [featureAt, key, pass, effect] = feature[id]
  const block = blocks.find((b) => b.id === key)!
  put('film', { w, h, fps, background: paper }, undefined, 'film')
  scenes.forEach((line, n) => {
    const [heading, detail] = line.split('|')
    const cut = ({ app:'push', compare:'morph', countdown:'clock', data:'wipe', hours:'blinds', interlude:'zoom',
      invite:'iris', list:'slide', logo:'morph', post:'cover', product:'flip', title:'morph', 'year-review':'clock' } as Record<string,string>)[id] ?? 'fade'
    const scene = put('scene', { name: heading, length: id === 'countdown' && n < 3 ? 80 : 120, ...(n < scenes.length - 1 ? { transition: { kind: n === featureAt || n === featureAt - 1 ? pass : cut === 'morph' && n === featureAt + 1 ? 'fade' : cut, length: 14 } } : {}) })
    if (n === featureAt) {
      const copy = ({
        compare: '17 min|8 min',
        hours: '09:00 Buka|15:00 Pesanan terakhir|16:00 Tutup',
        list: 'Soak|Fold|Press',
        product: 'Rain\ntest',
        invite: '7 p.m.|21',
        countdown: 'Go|↗',
        'year-review': '63 trees|12 teams|8 baskets',
      } as Record<string, string>)[id] ?? heading
      const group = put('group', { name: block.title, w, h }, scene)
      const layers = blockLayers(block, { w, h, fps, background: paper }, brand, copy, detail)
      const decorated = layers.find((l) => l.type === 'shape' && l.fill !== false)
      if (decorated) decorated.effects = [{ kind: effect, ...(effect === 'grain' && { amount: .08 }) }]
      for (const { type, ...layer } of layers) put(type!, layer, group)
      if (['hours', 'list', 'year-review'].includes(id)) {
        const caption = (text: string, y: number, size: number, bold: boolean) => put('text', {
          runs: [{ text }], x: w*.1, y: h*y, w: w*.8, h: h*.055, color: ink, font, size, bold, fitText: true, align: 'center', enter: 'fade',
        }, scene)
        caption(heading, .105, 60, true)
      }
      return
    }
    const move = (a: number, b: number, delay = 0) => [{ frame: delay, value: a, ease: 'out' }, { frame: delay + 26, value: b }]
    const camera = ['interlude','title','quote','product'].includes(id)
      ? put('group', { name: 'Slow push', x: 0, y: 0, w, h, keys: { scale: [{ frame:0,value:1 },{ frame:119,value:1.06 }] } },scene) : scene
    let index = 0
    const shape = (shape: string, x: number, y: number, w: number, h: number, keys: object = {}, extra: object = {}) =>
      put('shape', { name: 'Mark ' + ++index, shape, x, y, w, h, color: accent, keys, ...extra }, camera)
    const text = (value: string, x: number, y: number, width: number, height: number, size: number, bold: boolean) =>
      put('text', { x, y, w: width, h: height, size, color: ink, bold, font: bold ? font : 'Inter', align: 'left', valign: 'middle',
        runs: [{ text: value }], fitText: bold, enter: bold ? enter : 'fade', enterLength: 12, by: bold && !['count','tracking'].includes(enter) && heading.length < 15 ? 'letter' : 'line', stagger: bold ? 1 : 0 }, scene)
    const wide = w > h, x = wide ? 1360 : 125, y = wide ? 310 : h === 1920 ? 350 : 104, d = wide ? 430 : h === 1920 ? 610 : 300
    if (id === 'lower-third') {
      shape('rectangle',175,682,1260,8,{w:move(2,1260)})
      text(heading,175,710,1480,125,94,true)
      text(detail,175,850,1470,96,48,false)
      return
    }
    if (id === 'hours') {
      const cx = 540, cy = 604
      shape('ellipse',cx-326,cy-326,652,652,{scale:move(0.8,1)})
      shape('ellipse',cx-302,cy-302,604,604,{}, {color:paper})
      for(let i=0;i<12;i++) {
        const a = i*Math.PI/6
        shape('ellipse',cx+267*Math.cos(a)-11,cy+267*Math.sin(a)-11,22,22,{scale:move(0,1,i)})
      }
      const hour = [9,12,15,16][n]*30
      shape('line',cx-184,cy-8,368,16,{rotate:move(hour-120,hour-90)},{strokeWidth:22,strokeColor:accent})
      shape('ellipse',cx-22,cy-22,44,44,{scale:move(0,1,12)},{color:ink})
    } else if (id === 'interlude') {
      for(let i=0;i<6;i++) shape('path',1240+i*44,110,296,860,{to:move(0,1,i*4),x:move(1350,1240+i*44,i*2)},
        {d:'M40 0 C'+(120-n*20)+' 32 0 45 52 65 S60 90 40 100',view:[100,100],fill:false,strokeWidth:14,strokeColor:accent,opacity:1-i*0.12})
    } else if (id === 'quote') {
      for(let i=0;i<2;i++) shape('path',112+i*236,314,202,292,{y:move(450,314,i*5)},
        {d:'M0 100 Q0 10 90 0 L90 32 Q36 42 36 80 L90 80 L90 140 L0 140 Z',view:[90,140]})
      shape('path',112,750,820,134,{to:move(0,1,12)},{d:'M0 64 Q36 2 60 48 T100 30',view:[100,100],fill:false,strokeWidth:9,strokeColor:accent})
    } else if (id === 'title') {
      shape('ellipse',x+65,y+88,300,300,{y:move(y+190,y+18+n*54)})
      shape('rectangle',x-48,y+236,d+96,540,{},{color:paper})
      for (let i=0;i<5;i++) shape('path',x-12,y+d*(0.52+i*0.12),d,d*0.26,
        {to:move(0,1,i*4),y:move(y+d*0.8,y+d*(0.52+i*0.12),i*3)},
        {d:'M2 48 Q22 '+ (n*12) +' 50 38 T98 24',view:[100,70],fill:false,strokeWidth:12,strokeColor:accent,opacity:1-i*0.14})
    } else if (id === 'logo') {
      for (let i=0;i<3;i++) shape('ellipse',x+d*i/4,y+d*(n===0?0.25:n===1?0.5-i/4:i/4),d/2,d/2,{x:move(x+d*0.75,x+d*i/4,4*i),scale:move(0.1,1,4*i),tiltY:move(80,0,i*4)})
    } else if (id === 'countdown' || id === 'year-review') {
      shape('ring',x,y,d,d,{to:move(0,1),rotate:move(-90,0)})
      for (let i=0;i<=n;i++) shape('ellipse',x+d+48,y+i*64,36,36,{scale:move(0,1,i*3)})
    } else if (id === 'data' || id === 'compare') {
      const data = id === 'data' ? [30,45,80,100] : [17,8]
      put('chart',{name:'Time series',x,y,w:d,h:d,data,color:accent},scene)
      const i = id === 'data' ? n : n < 2 ? 0 : 1
      shape('rectangle',x+i*d/data.length,y+d+18,d*0.8/data.length,10,{scale:move(0,1,16)})
    } else if (id === 'app' || id === 'product') {
      shape('rectangle',x,y,d*0.76,d,{y:move(y+90,y)}, {radius:42})
      shape('rectangle',x+26,y+28,d*0.76-52,d-90,{opacity:move(0,1,10)},{color:paper,radius:28})
      if (id === 'app') for(let i=0;i<3;i++) shape('rectangle',x+55,y+72+i*76,d*0.76-115,30,{scale:move(0,1,14+3*i)},{radius:10,opacity:i===n%3?1:0.35})
      else {
        const mask = shape('rectangle',x+30,y+40,d*0.76-60,d-120,{h:move(1,d-120,5)})
        for(let i=0;i<7;i++) shape('rectangle',x+50,y+110+i*52,d*0.76-100,9,{w:move(12,d*0.76-100,i*4)},{mask:{layer:mask}})
        shape('rectangle',x+d*(0.5+n*0.04),y,22,d,{tiltY:move(85,0)})
      }
    } else if (id === 'list') {
      const folded = n >= 2
      shape('rectangle',176,348,706,514,{tiltX:move(42,0),rotate:move(-14,0)},{opacity:0.4})
      shape('rectangle',176,348,folded?353:706,514,{w:move(706,folded?353:706),tiltY:move(-62,0)},{radius:8})
      if(n===1) for(let i=0;i<4;i++) shape('ellipse',252+i*138,532+i%2*65,64,88,{y:move(344,532+i%2*65,i*5)},{color:paper})
      if(n===2) shape('arrow',582,548,232,108,{x:move(688,582),rotate:move(180,180)},{strokeColor:ink,strokeWidth:15})
      if(n===3) for(let i=0;i<3;i++) shape('rectangle',232,416+i*124,566,110,{y:move(266,416+i*124,i*4)},{color:ink,radius:12})
    } else if (id === 'end-card') {
      for(let i=0;i<3;i++) shape('arrow',x,y+i*d/3,d*0.86,d*0.23,{x:move(x-96,x,5*i)},{strokeWidth:14,strokeColor:accent,opacity:i===(n+2)%3?1:0.38})
    } else if (id === 'invite') {
      const width = [592,498,412,542][n], x = (w-width)/2
      shape('ellipse',x+width*0.66,428,width*0.52,302,{scale:move(0,1,6)})
      shape('ellipse',x+width*0.7,482,width*0.36,194,{scale:move(0,1,9)},{color:paper})
      shape('rectangle',x,376,width,478,{tiltY:move(58,0),scale:move(0.4,1)},{radius:118})
      shape('ellipse',x,308,width,168,{scale:move(0.5,1)})
      shape('ellipse',x+28,334,width-56,116,{scale:move(0.4,1,3)},{color:paper})
      for(let i=0;i<3;i++) shape('path',x+36,540+i*66,width-72,56,{to:move(0,1,8+i*4)},
        {d:'M0 5 Q50 75 100 5',view:[100,80],strokeWidth:12,strokeColor:paper,fill:false})
    } else if (id === 'post') {
      for(let i=0;i<18;i++) {
        const angle = i*Math.PI/9, r = d*(0.58+(i%3)*0.025)
        const cx = x+d/2, cy = y+d/2
        shape('ellipse',cx,cy,10+i%3*5,10+i%3*5,{x:move(cx,cx+Math.cos(angle)*r,6),y:move(cy,cy+Math.sin(angle)*r,6),opacity:move(0,1,6)})
      }
      shape('star',x,y,d,d,{rotate:move(-65,n*18),tiltX:move(66,0),scale:move(0.15,1)}, {points:7})
      shape('ellipse',x+d*0.35,y+d*0.35,d*0.3,d*0.3,{scale:move(0,1,12)},{color:paper})
    }
    const top = wide ? 265 : h === 1920 ? 1010 : 424
    text(heading,w*0.095,top,wide?1010:870,wide?392:350,id==='countdown'?302:wide?136:114,true)
    text(detail,w*0.095,top+(wide?405:350),wide?1040:870,wide?160:184,wide?54:54,false)
  })
  return template
}
