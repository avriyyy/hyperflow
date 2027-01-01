import type { WorkFile } from '../../work/file'
import { many, type Item } from '../../work/model'
import { blocks, blockLayers } from './blocks'
import { captionFormat, type CaptionStyle } from './captions'
import type { MotionEntry } from './library'
import { Renderer } from './renderer'
import { project, settings } from './timeline'

export function previewFor(entry: MotionEntry, leave = false) {
  const film = settings({ type:'film',id:'sample',at:'Zz',w:320,h:180,fps:24,background:'#efe8d9' })
  const scene: Item = { id:'s',type:'scene',at:'a1',name:'Sample',length:56 }
  const next: Item = { id:'t',type:'scene',at:'a2',name:'Next',background:'#24354f',length:60 }
  const text = { type:'text',x:22,y:36,w:276,h:103,color:'#213233',size:42,bold:true,fitText:true,align:'center',valign:'middle',by:'word',runs:[{text:'In Motion'}] }
  const detail = [
    { type:'shape',name:'Subject',shape:'ellipse',x:166,y:25,w:128,h:128,color:entry.key === 'chromaKey' ? '#00ff00' : '#e78a51' },
    { type:'shape',shape:'ring',x:131,y:44,w:118,h:118,color:'#457d70',inner:.83 },
    { type:'shape',shape:'path',x:20,y:112,w:130,h:30,d:'M0 98Q40 0 100 44',view:[100,100],fill:false,strokeColor:'#24354f',strokeWidth:4 },
    { ...text,x:27,y:38,w:200,h:74,runs:[{text:'Field notes'}],align:'left' },
  ]
  const all: Item[]=[film,scene]
  const add = (list: Record<string, unknown>[], parent = 's') => {
    const previous = all.filter((item) => item.in === parent).at(-1)?.at
    many(list.length, previous).forEach((at, i) => all.push({ id: parent + '-' + all.length, in: parent, at, type: 'shape', ...list[i] }))
  }
  if(entry.type==='block') add(blockLayers(blocks.find((b)=>b.id===entry.key)!,film))
  if(entry.type==='caption') {add(detail.slice(0,3));add([{...text,...captionFormat(entry.key as CaptionStyle,film),type:'caption',runs:[{text:'Make room to move.'}]}])}
  const exit = entry.type === 'text' && !entry.mode && leave
  if (entry.type === 'text') add([{ ...text, [entry.mode ?? (exit ? 'leave' : 'enter')]: entry.key }])
  if(entry.type==='effect') {
    add([{type:'group',w:320,h:180,effects:[{kind:entry.key, ...(entry.key === 'lut' && { lut: 'sample-lut' }) }],
      ...(entry.key === 'motionBlur' && { keys: { x: [{ frame: 0, value: -32 }, { frame: 32, value: 32 }] } }) }])
    add(detail, all.at(-1)!.id)
    if (entry.key === 'lut') all.push({ id: 'sample-lut', type: 'lut', at: 'Y', name: 'Color swap', size: 2,
      bytes: btoa(String.fromCharCode(...Array.from({ length: 8 }, (_, i) => [i & 4 ? 255 : 0, i & 1 ? 255 : 0, i & 2 ? 255 : 0]).flat())) })
  }
  if(entry.type==='transition') {
    scene.transition={kind:entry.key,length:24,ease:'linear'}
    all.push(next)
    add(detail)
    add([{type:'shape',name:'Subject',shape:'star',points:7,x:170,y:21,w:135,h:135,color:'#8ac2a6'}, {...text,x:28,y:41,w:150,h:80,color:'#fff1d8',runs:[{text:'Next up'}]}],'t')
  }
  const items=new Map(all.map((v)=>[v.id,v]))
  const p=project(items)
  return { p, renderer:new Renderer({get:(id:string)=>items.get(id)} as WorkFile), first: entry.type === 'transition' ? 31 : exit ? 32 : 0, length: entry.type === 'transition' ? 28 : exit ? 24 : 56 }
}

// Pictures of all of them would take minutes, so each is made when it is looked at, one after
// the other, and kept for as long as the page is open.
const made = new Map<string, string>()
type Wish = { entry: MotionEntry; leave: boolean; give(url: string): void }
let wishes: Wish[] = [],
  works = false
const telling: Record<string, number> = { effect: 0.55, transition: 0.45, text: 0.1, block: 0.6, caption: 0.5 }
async function work() {
  if (works) return
  works = true
  const canvas = document.createElement('canvas')
  for (let wish; (wish = wishes.shift()); ) {
    const { entry, leave, give } = wish
    const { p, renderer, first, length } = previewFor(entry, leave)
    try {
      await renderer.draw(canvas, p, first + Math.floor(length * (leave ? 0.35 : entry.mode ? 0.3 : telling[entry.type])), false, 0.8)
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.85))
      if (blob) {
        const url = URL.createObjectURL(blob)
        made.set(entry.id + leave, url)
        give(url)
      }
    } catch {
      // Its name still says what it is.
    } finally {
      renderer.close()
    }
    await new Promise((next) => setTimeout(next))
  }
  works = false
}
export function posterOf(entry: MotionEntry, leave: boolean, give: (url: string) => void) {
  const known = made.get(entry.id + leave)
  if (known) return void give(known)
  const wish = { entry, leave, give }
  wishes.push(wish)
  void work()
  return () => void (wishes = wishes.filter((v) => v !== wish))
}
