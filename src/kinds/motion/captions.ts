import { newId, slot, type Edit, type Item } from '../../work/model'
import type { Film, Layer } from './schema'

export const captionStyles = {
  subtitles: { title:'Subtitles', color:'#ffffff', background:'#13151cee', padding:.012 },
  karaoke: { title:'Karaoke', color:'#ffffff', background:'#121824', highlight:'#ffe45c', padding:.012, karaoke:true },
  outline: { title:'Outline', color:'#ffffff', strokeColor:'#191a22', strokeWidth:.006, bold:true },
  shadow: { title:'Drop shadow', color:'#ffffff', shadowColor:'#000000', shadowY:.008, shadowBlur:.013, strokeColor:'#0c111a', strokeWidth:.0035, bold:true },
  paper: { title:'Paper label', color:'#252633', background:'#fff4e4', padding:.014 },
  yellow: { title:'Yellow label', color:'#252633', background:'#ffe45c', padding:.014, bold:true },
  headline: { title:'Headline', color:'#ffffff', background:'#13151c', size:.079, bold:true, padding:.016 },
  quiet: { title:'Small subtitles', color:'#ffffff', background:'#121824d9', size:.041, padding:.01 },
  left: { title:'Left label', color:'#ffffff', background:'#19303a', align:'left', padding:.015 },
  blue: { title:'Blue highlight', color:'#f8fcff', background:'#142336', highlight:'#8de9ff', karaoke:true, padding:.013 },
  mono: { title:'Monospace', color:'#e6eddc', background:'#1b241e', font:'monospace', size:.046, padding:.013 },
  speaker: { title:'Speaker label', color:'#ffffff', background:'#35223e', align:'left', enter:'maskDown', padding:.014 },
} as const
export type CaptionStyle = keyof typeof captionStyles
export type Cue = { start: number; end: number; text: string }
export function captionFormat(id: CaptionStyle, film: Pick<Film,'w'|'h'>): Partial<Layer> {
  const { title: _, ...style } = captionStyles[id]
  const u = Math.min(film.w, film.h)
  const scaled = Object.fromEntries(Object.entries(style).map(([k,v])=>[k,typeof v==='number'?Math.max(1,u*v):v]))
  return {
    x:film.w*.105,y:film.h*.74,w:film.w*.79,h:film.h*.14,size:u*.058,valign:'bottom',align:'center',maxWords:6,
    radius:u*.007, by:'word', karaoke:false, background:undefined, strokeWidth:undefined, shadowBlur:undefined, shadowY:undefined,
    highlight:undefined, font:undefined, bold:false, enter:undefined, padding:0, ...scaled,
  }
}
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ' }
const timestamp = (s: string) => {
  const parts = s.replace(',','.').split(':').map(Number)
  return parts.reduce((n,v)=>n*60+v,0)
}
export function readCaptions(source: string): Cue[] {
  const items: Cue[] = []
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  const time = /^\s*((?:\d{1,3}:)?[0-5]\d:[0-5]\d[.,]\d{3})\s*-->\s*((?:\d{1,3}:)?[0-5]\d:[0-5]\d[.,]\d{3})(?:\s|$)/
  for(let i=0;i<lines.length;i++) {
    if (/^(NOTE|STYLE|REGION)(\s|$)/.test(lines[i])) {
      while (i+1<lines.length && lines[i+1].trim()) i++
      continue
    }
    const match = lines[i].match(time)
    if(!match) continue
    const start=timestamp(match[1]),end=timestamp(match[2]),body:string[]=[]
    while(i+1<lines.length && lines[i+1].trim() && !time.test(lines[i+1])) body.push(lines[++i])
    const text=body.join('\n').replace(/<[^>]*>/g,'').replace(/&(amp|lt|gt|nbsp);/g,(_, key: string) => entities[key])
    if (end>start && text) items.push({start,end,text})
  }
  return items
}
function stamp(value: number, format: 'srt' | 'vtt') {
  const ms = Math.max(0,Math.round(value*1000))
  const hh = Math.floor(ms/3600000), mm = Math.floor(ms/60000)%60, ss = Math.floor(ms/1000)%60
  return [hh,mm,ss].map((v)=>String(v).padStart(2,'0')).join(':')+(format==='srt'?',':'.')+String(ms%1000).padStart(3,'0')
}
export function writeCaptions(cues: Cue[], format: 'srt' | 'vtt') {
  return (format==='vtt'?'WEBVTT\n\n':'') + [...cues].sort((a,b)=>a.start-b.start).map(({start,end,text},i)=>
    (format==='srt'?i+1+'\n':'') + stamp(start,format)+' --> '+stamp(end,format)+'\n'+text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  ).join('\n\n')+'\n'
}
export function spreadCaptions(text: string, start: number, end: number, words: number): Cue[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean), max=Math.max(1,Math.floor(words))
  const total = tokens.reduce((n,word)=>n+word.length+2,0)
  let at=start
  const cues:Cue[]=[]
  for(let i=0;i<tokens.length;i+=max){
    const line=tokens.slice(i,i+max), next=i+max>=tokens.length?end:at+(end-start)*line.reduce((n,word)=>n+word.length+2,0)/total
    if(next>at)cues.push({start:at,end:next,text:line.join(' ')})
    at=next
  }
  return cues
}
export function putCaptions(cues: Cue[], cuts: { scene: { id:string }; start:number; end:number; layers:Item[] }[], film: Film, style: CaptionStyle): Edit[] {
  const { fps }=film
  return cuts.flatMap((cut,i)=>{
    const end=cuts[i+1]?.start??cut.end
    const lines = cues.filter((c) => {
      const start = Math.round(c.start * fps), stop = Math.round(c.end * fps)
      return start < end && stop > cut.start && stop > start
    })
    let at = slot(cut.layers)
    return lines.map((line,k)=>{
      const start=Math.max(0,Math.round(line.start*fps)-cut.start), length=Math.min(end,Math.round(line.end*fps))-cut.start-start
      if(k) at=slot([...cut.layers,{id:'caption',type:'caption',at}])
      return {id:newId(),data:{...captionFormat(style,film),type:'caption',in:cut.scene.id,at,start,length,name:'Caption',runs:[{text:line.text}]} }
    })
  })
}
