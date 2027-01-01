import { craft, craftNames } from './craft'
import { pathTools } from './paths'
import { inputsOf } from './timeline'
import type { Film, Layer } from './schema'

// File text never enters HTML. The only script in srcdoc is this fixed relay.
// A worker has no Window or navigation, and the frame can kill it even during a loop.
const relay = String.raw`
let worker, program, fonts, idle, busy=false
onmessage=({source,data:d})=>{
  if(source!==parent || !d || !Number.isSafeInteger(d.id) || busy ||
     !Number.isSafeInteger(d.frame) || !Number.isInteger(d.w) || !Number.isInteger(d.h) ||
     d.w<1||d.h<1||d.w>4096||d.h>4096||!d.film||!d.inputs||!Array.isArray(d.images))return
  busy=true
  clearTimeout(idle)
  const fresh=!worker
  if(!worker){
    if(program)d.program=program
    if(typeof d.program!=='string'||d.program.length>500000)return
    program=d.program
    fonts=d.fonts||fonts
    d.fonts=fonts
    const url=URL.createObjectURL(new Blob([program],{type:'text/javascript'}))
    worker=new Worker(url)
    URL.revokeObjectURL(url)
  }
  const fail=(error)=>{busy=false;worker.terminate();worker=null;parent.postMessage({id:d.id,error},'*')}
  worker.onerror=e=>{e.preventDefault();fail('Line '+Math.max(1,e.lineno-1)+' · '+e.message.slice(0,300))}
  worker.onmessage=({data:r})=>{
    if(!busy||!r||r.id!==d.id)return
    if(typeof r.error==='string')return fail(r.error.slice(0,500))
    if(!(r.bitmap instanceof ImageBitmap))return
    if(r.bitmap.width!==d.w||r.bitmap.height!==d.h){r.bitmap.close();return}
    busy=false
    idle=setTimeout(()=>{worker.terminate();worker=null},1200)
    parent.postMessage({id:d.id,bitmap:r.bitmap,plain:r.plain===true},'*',[r.bitmap])
  }
  delete d.program
  if(!fresh)delete d.fonts
  worker.postMessage(d,d.images.map(i=>i[1]))
}
`
const runtime = String.raw`
for(const key of ['Worker','SharedWorker','indexedDB','caches','BroadcastChannel','Date','crypto','performance'])
  Object.defineProperty(self,key,{value:undefined})
const send=self.postMessage.bind(self)
Math.random=()=>{throw Error('Use random(seed)')}
self.onmessage=async({data:d})=>{
 try{
  // The letters of the film. One that does not load leaves those of the system.
  if(d.fonts&&self.FontFace)await Promise.all(d.fonts.map(async([family,weight,style,bytes])=>{
    try{self.fonts.add(await new FontFace(family,bytes,{weight:String(weight),style}).load())}catch{}
  }))
  let frame=d.frame
  const images=new Map(d.images)
  const canvas=new OffscreenCanvas(d.w,d.h)
  let ctx=canvas.getContext('2d')
  const random=seed=>{
    if(seed===undefined)throw Error('Pass a seed to random')
    let h=2166136261
    for(const c of String(seed))h=Math.imul(h^c.charCodeAt(0),16777619)
    h=Math.imul(h^(h>>>16),0x7feb352d)
    return ((h^(h>>>15))>>>0)/4294967296
  }
  const jsx=(tag,props,...children)=>({tag,props:{...props,children:children.length===1?children[0]:children}})
  const Fragment=Symbol(),Fill=Symbol(),Sequence=Symbol(),Series=Symbol()
  const spring=(f=frame,duration=d.film.fps*.6)=>f<=0?0:f>=duration?1:1-Math.exp(-7*f/duration)*Math.cos(11*f/duration)
  const at=(f,range,values,e='linear')=>{
    let i=1
    while(i<range.length-1&&f>range[i])i++
    const t=Math.min(1,Math.max(0,(f-range[i-1])/(range[i]-range[i-1])))
    const s=typeof e==='function'?e(t):e==='out'?1-(1-t)**3:e==='in'?t**3:e==='smooth'?t*t*(3-2*t):e==='spring'?spring(t,1):t
    return values[i-1]+s*(values[i]-values[i-1])
  }
  const input=k=>{if(!Object.hasOwn(d.inputs,k))throw Error('Unknown input '+k);return d.inputs[k]}
  const host={get ctx(){return ctx},w:d.w,h:d.h,images,film:d.film,get frame(){return frame},set frame(f){frame=f},
    tags:{Fragment,Sequence,Series},draw,into:c=>{ctx=c},plain:false}
  tools.begin(host)
  const main=component(jsx,Fragment,Fill,Sequence,Series,()=>frame,()=>d.film,at,spring,random,input)
  function draw(v,W,H,style={}){
    if(v==null||typeof v==='boolean')return
    if(Array.isArray(v)){for(const child of v)draw(child,W,H,style);return}
    if(typeof v!=='object'){
      const size=Number(style.fontSize)||64
      ctx.fillStyle=style.color||'#161616'
      ctx.font=(style.fontWeight||400)+' '+size+'px '+(style.fontFamily||'Inter, sans-serif')
      ctx.textAlign=style.textAlign||'center'
      ctx.textBaseline='middle'
      const lines=String(v).split('\n')
      lines.forEach((line,i)=>ctx.fillText(line,ctx.textAlign==='left'?0:ctx.textAlign==='right'?W:W/2,H/2+(i-(lines.length-1)/2)*size*1.2,W))
      return
    }
    const {tag,props:p}=v
    if(typeof tag==='function')return draw(tag(p),W,H,style)
    if(tag&&tag.craft)return tools.draw(v,W,H,style)
    if(tag===Fragment)return draw(p.children,W,H,style)
    if(tag===Sequence){
      const before=frame
      frame-=p.from||0
      if(frame>=0&&frame<(p.length??Infinity))draw(p.children,W,H,style)
      frame=before
      return
    }
    if(tag===Series){
      let from=0
      for(const child of [p.children].flat()){
        draw(jsx(Sequence,{from,length:child.props.length},child.props.children),W,H,style)
        from+=child.props.length
      }
      return
    }
    if(![Fill,'div','span','img'].includes(tag))throw Error('There is no <'+String(tag).slice(0,40)+'>. Use Box, Row, Column, Text, Path, Canvas, Shader, Fill, div, span or img')
    const s=p.style||{}, units=(v,n)=>String(v).endsWith('%')?parseFloat(v)*n/100:Number(v)
    const w=units(s.width??W,W),h=units(s.height??H,H)
    ctx.save()
    ctx.translate(units(s.left??0,W)+w/2,units(s.top??0,H)+h/2)
    ctx.rotate((s.rotate||0)*Math.PI/180)
    ctx.scale(s.scale??1,s.scale??1)
    ctx.translate(-w/2,-h/2)
    ctx.globalAlpha*=s.opacity??1
    ctx.beginPath();ctx.roundRect(0,0,w,h,s.borderRadius||0)
    if(s.background||s.backgroundColor){ctx.fillStyle=s.background||s.backgroundColor;ctx.fill()}
    if(tag==='img'){ctx.clip();if(images.has(p.src))ctx.drawImage(images.get(p.src),0,0,w,h)}
    draw(p.children,w,h,{...style,...s})
    ctx.restore()
  }
  draw(main(d.inputs),d.w,d.h)
  const bitmap=canvas.transferToImageBitmap()
  send({id:d.id,bitmap,plain:host.plain},[bitmap])
 }catch(e){
   // The first place in the code of the layer. Lines after it belong to the helpers.
   const line=[...String(e&&e.stack||'').matchAll(/blob:[^\s)]+?:(\d+):\d+/g)].map(m=>Number(m[1])-1).find(n=>n>0&&n<=lines)
   send({id:d.id,error:'Line '+(line||1)+' · '+String(e&&e.message||e).slice(0,300)})
 }finally{
   for(const [,image] of d.images)image.close()
 }
}
`

// `plain`: a shader was left out, because this browser has no WebGL 2.
// Family, weight, normal or italic, and the file.
export type Letters = [string, number, string, ArrayBuffer]
export type Drawn = { bitmap: ImageBitmap; plain: boolean }
type Request = { id: number; w: number; h: number; resolve: (r: Drawn) => void; reject: (e: Error) => void }
export class Sandbox {
  private frame = document.createElement('iframe')
  private pending?: Request
  private timer = 0
  private serial = 0
  private ready: Promise<void>
  private loaded!: () => void
  private program: string
  private line: number
  constructor(code: string, source: string) {
    this.line = source.slice(0, Math.max(0, source.search(/\b(while|for|do)\b/))).split('\n').length
    // The code starts on the second line, so the numbers of its lines are known. Its own
    // names go before the ones around it.
    this.program =
      'function wrap({' +
      craftNames.join() +
      '}){return function component(jsx,Fragment,Fill,Sequence,Series,useFrame,useFilm,at,spring,random,input){"use strict";const exports={};\n' +
      code +
      '\nreturn exports.default}}\nconst lines=' +
      code.split('\n').length +
      ',tools=(' +
      craft.toString() +
      ')((' +
      pathTools.toString() +
      ')()),component=wrap(tools.names)\n' +
      runtime
    const el = this.frame,
      nonce = crypto.randomUUID()
    el.hidden = true
    el.title = 'Motion renderer'
    el.setAttribute('sandbox', 'allow-scripts')
    el.referrerPolicy = 'no-referrer'
    this.ready = new Promise((resolve) => (this.loaded = resolve))
    el.onload = this.loaded
    el.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; worker-src blob:; connect-src 'none'; img-src data: blob:; font-src data: blob:; base-uri 'none'; form-action 'none'; frame-src 'none'; object-src 'none'"><script nonce="${nonce}">${relay}</script>`
    window.addEventListener('message', this.receive)
    document.body.append(el)
  }
  private receive = (e: MessageEvent) => {
    const p = this.pending,
      d = e.data
    if (!p || e.source !== this.frame.contentWindow || e.origin !== 'null' || !d || d.id !== p.id) return
    if (typeof d.error === 'string' && d.error.length <= 500) {
      this.close(d.error)
      return
    }
    if (!(d.bitmap instanceof ImageBitmap)) return
    if (d.bitmap.width !== p.w || d.bitmap.height !== p.h) {
      d.bitmap.close()
      return
    }
    clearTimeout(this.timer)
    this.pending = undefined
    p.resolve({ bitmap: d.bitmap, plain: d.plain === true })
  }
  render(l: Layer, film: Film, frame: number, width: number, height: number, images: [string, ImageBitmap][], fonts: Letters[] = [], patient = false) {
    if (this.pending || !this.frame.isConnected) throw Error('Renderer unavailable.')
    const id = ++this.serial,
      w = Math.min(4096, Math.max(1, Math.round(width))),
      h = Math.min(4096, Math.max(1, Math.round(height)))
    return new Promise<Drawn>((resolve, reject) => {
      this.pending = { id, w, h, resolve, reject }
      this.timer = window.setTimeout(
        () => this.close('Line ' + this.line + ' · Frame timed out. Check loops or reduce the work per frame.'),
        // Someone waits for the preview, but a film being saved may take its time on a slow computer.
        patient ? 20_000 : id === 1 ? 2500 : 500,
      )
      void this.ready.then(() => {
        if (this.pending?.id !== id) return
        try {
          this.frame.contentWindow!.postMessage(
            { id, program: id === 1 ? this.program : undefined, fonts: id === 1 && fonts.length ? fonts : undefined, frame, w, h, film, inputs: inputsOf(l), images },
            '*',
            images.map((i) => i[1]),
          )
        } catch {
          this.close('Could not send the frame to the code renderer.')
        }
      })
    })
  }
  close(message = 'Renderer closed.') {
    clearTimeout(this.timer)
    this.pending?.reject(Error(message))
    this.pending = undefined
    this.frame.onload = null
    this.loaded()
    window.removeEventListener('message', this.receive)
    this.frame.remove()
  }
}
