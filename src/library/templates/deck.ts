import { mix } from '../../work/legible'
import { start } from './common'

// A small print made of native shapes. Each edition has its own subject.
function print(id: string, place: (s: string, x: number, y: number, w: number, h: number, fill: string) => void) {
  const a = 'accent', b = 'accent2', k = 'text', p = 'background'
  const rect = (x: number,y: number,w: number,h: number,ink=a) => place('rect',x,y,w,h,ink)
  const dot = (x: number,y: number,d: number,ink=a) => place('ellipse',x,y,d,d,ink)
  const triangle = (x: number,y: number,w: number,h: number,ink=a) => place('triangle',x,y,w,h,ink)
  const repeat = (count: number, fn: (i: number) => void) => Array.from({length:count},(_,i)=>fn(i))
  switch(id) {
    case 'pitch':
      repeat(3,i=>{ rect(6,10+i*28,88,24,i===1?b:a); repeat(5,j=>rect(12+j*16,14+i*28,12,4,p)) })
      break
    case 'sales':
      rect(2,26,96,55); rect(12,14,76,16,b); rect(17,51,66,40,k); rect(23,55,54,30,p); repeat(3,i=>rect(30,62+i*6,38-i*7,2,k))
      break
    case 'profile':
      repeat(5,i=>{rect(4+i*18,24+i*6,16,68-i*6,i%2?a:k);triangle(4+i*18,6+i*6,16,18,b)})
      break
    case 'quarter':
      repeat(7,i=>rect(2+14*i,84-[22,30,19,41,48,66,78][i],11,[22,30,19,41,48,66,78][i],i===6?a:k)); rect(2,90,95,2,b)
      break
    case 'kickoff':
      dot(8,10,22);rect(17,27,4,46);rect(17,70,64,4);dot(70,61,22,b);rect(45,18,36,4,k);rect(77,18,4,18,k)
      break
    case 'launch':
      rect(19,8,62,86);rect(24,13,52,77,p);dot(30,24,40,b);rect(31,72,38,3,k);rect(31,79,24,3,k)
      break
    case 'workshop':
      repeat(4,i=>{const x=4+46*(i%2),y=6+46*Math.floor(i/2);rect(x,y,42,41,i===1?b:a);rect(x+6,y+8,28,2,p);rect(x+6,y+14,20,2,p)})
      break
    case 'lesson':
      rect(47,46,4,48,k);dot(18,36,32);dot(50,14,32,b);dot(39,26,20,k);rect(20,90,58,3,k)
      break
    case 'lecture':
      dot(2,6,76,b);repeat(6,i=>rect(2,46+i*8,96-i*5,4,i%2?a:p))
      break
    case 'sidang':
      rect(3,18,94,59);repeat(3,i=>rect(11+28*i,27,22,22,p));rect(8,58,84,5,b);dot(15,66,19,k);dot(67,66,19,k)
      break
    case 'proposal':
      dot(4,5,90);dot(12,13,74,p);repeat(4,i=>rect(24+i*13,34,8,30+i*3,i%2?b:k))
      break
    case 'group':
      repeat(3,i=>{dot(10+i*26,20-i%2*9,28,i%2?b:a);rect(11+i*26,49-i%2*9,26,33+i%2*9,i%2?k:a)})
      break
    case 'portfolio':
      repeat(5,i=>{dot(3+i*8,3+i*8,94-i*16,i%2?p:a)});rect(48,2,50,46,p);rect(52,5,44,41,b)
      break
    case 'event':
      repeat(8,i=>rect(4+i*12,40-32*Math.sin(i*0.45),8,20+60*Math.sin(i*0.45),i%3?a:b))
      break
    case 'training':
      rect(10,4,80,92,k);rect(16,10,68,80,p);repeat(3,i=>{dot(24,21+i*22,10,i===2?b:a);rect(42,24+i*22,30,4,k)})
      break
    case 'research':
      repeat(25,i=>dot(2+i%5*20,2+Math.floor(i/5)*20,16,i<17?a:b))
      break
    case 'marketing':
      dot(6,14,72);dot(54,56,40,b);dot(15,23,54,p);dot(22,30,40,a);dot(28,36,28,p)
      break
    case 'case':
      rect(10,10,80,80,k);rect(16,16,68,68,p);triangle(23,22,54,50);dot(44,48,12,b)
      break
    case 'strategy':
      triangle(1,24,68,62);triangle(28,8,70,78,b);triangle(57,56,34,30,k)
      break
    case 'onboarding':
      rect(10,8,80,86);rect(22,20,56,74,p);rect(32,28,34,66,b);dot(52,56,7,k)
      break
    case 'grant':
      repeat(3,i=>{rect(18+30*i,46,3,46,k);dot(6+30*i,12+i%2*14,28,i%2?b:a)});rect(4,89,92,4,k)
      break
    case 'annual':
      repeat(5,i=>dot(5+i*8,5+i*16,90-i*16,i%2?p:a))
      break
    case 'review':
      rect(4,6,92,86,b);repeat(3,i=>{rect(10,14+i*26,80,18,p);rect(15,20+i*26,20+19*i,6,k)})
      break
    default:
      repeat(6,i=>{rect(6+15*i,12+i%3*8,12,72-i%3*8,i%2?a:b);rect(8+15*i,70,8,4,p)})
  }
}
export function deck(id: string, title: string, group: string, tags: string, about: string, colors: string, heading: string, variant: number, content: string[]) {
  const { template, put } = start('slides',id,title,group,tags,about)
  const [background,text,accent,accent2] = colors.split(' ').map((c)=>'#'+c)
  const theme = { heading, body: variant%2?'Inter':'DM Sans', background, text, muted:text, surface:mix(background,text,0.08), accent, accent2 }
  put('deck',{w:1920,h:1080,theme},undefined,'deck')
  content.forEach((row,n)=>{
    const [type,head,body,detail,extra] = row.split('|')
    const reverse = type==='stand' || type==='close' && variant%2===0
    const slide = put('slide',{ name:head, layout:({cover:'title',idea:'picture and text',matrix:'team',path:'three points',stand:'statement',metric:'big number',chart:'chart with finding',table:'table',pair:'two columns',close:'closing',steps:'timeline',quote:'quote'} as Record<string,string>)[type] ?? 'blank',
      ...(reverse && {background:'text'}),notes:template.language==='id'?'Contoh fiktif. Ganti dengan data dan sumber Anda.':'Fictional example. Replace the example with your own evidence.' })
    const ink=reverse?'background':'text', paper=reverse?'text':'background'
    function label(value:string,x:number,y:number,w:number,h:number,size:number,bold=false,color=ink,align='left') {
      put('text',{role:bold?'title':'body',runs:[{text:value}],x,y,w,h,size,bold,color,align,vertical:'middle',lineHeight:1.1},slide)
    }
    const art=(x:number,y:number,d:number)=>print(id,(shape,u,v,w,h,fill)=>put('shape',{
      shape,x:x+u*d/100,y:y+v*d/100,w:w*d/100,h:h*d/100,fill:fill==='background'?paper:fill==='text'?ink:reverse?'background':fill,weight:0,
    },slide))
    const rule=(x:number,y:number,w:number,h=4)=>put('shape',{shape:'rect',x,y,w,h,fill:reverse?ink:'accent',weight:0},slide)
    const left=variant%3===1
    const flush = ['profile','portfolio','launch','marketing','reading','lecture'].includes(id)
    const report = ['quarter','annual','research','sidang','proposal','case'].includes(id)
    const practical = ['workshop','lesson','review','training','onboarding','kickoff'].includes(id)
    if (type==='matrix') {
      const rail = ['quarter','case','review','profile','onboarding','grant'].includes(id)
      if (rail) {
        label(head,102,90,520,480,68,true)
        art(112,610,328)
      } else label(head,112,62,1680,192,72,true)
      for (const [i,line] of row.split('|').slice(2).entries()) {
        const [key,value] = line.split('~')
        const x = (rail?692:116)+(i%2)*(rail?576:868), y = (rail?144:298)+Math.floor(i/2)*(rail?428:352)
        const w = rail?524:780
        rule(x,y,w,5)
        label(key,x,y+12,w,102,rail?44:52,true)
        label(value,x,y+122,w,rail?260:180,rail?37:40)
      }
    } else if (type==='path') {
      const rise = ['grant','launch','lecture','profile','pitch','quarter','group','strategy'].includes(id)
      label(head,110,64,1680,212,74,true)
      for(const [i,line] of [body,detail,extra].entries()) {
        const [key,value]=line.split('~')
        const x=114+i*578,y=rise?546-i*98:360
        rule(x,y,574,6)
        put('shape',{shape:'ellipse',x,y:y-24,w:54,h:54,fill:'accent',weight:0},slide)
        label(key,x,y+48,528,124,46,true)
        label(value,x,y+184,514,248,38)
        if (rise && i) rule(x,y,6,102)
        if (!rise) rule(x,y+492,506,10+i*19)
      }
    } else if(type==='cover') {
      if (id==='annual' || id==='event' || id==='reading') {
        label(detail,110,86,1620,88,38,true)
        label(head,104,204,1700,350,168,true)
        rule(110,588,1690,8)
        label(body,110,634,1180,298,66)
        art(1440,628,336)
      } else if (flush) {
        label(head,100,66,1700,254,148,true)
        rule(112,348,1696)
        label(body,112,446,938,292,60)
        label(detail,112,859,944,100,34,true)
        art(1130,390,608)
      } else if (report) {
        label(detail,104,80,1070,84,36,true)
        label(head,100,258,1080,472,122,true)
        rule(104,785,1020)
        label(body,104,802,1070,164,44)
        art(1190,224,646)
      } else if (practical) {
        art(98,134,782)
        label(detail,972,162,852,100,32,true)
        label(head,964,302,860,384,112,true)
        label(body,972,714,816,220,48)
      } else {
        label(detail,112,96,960,104,32,true)
        label(head,104,244,930,456,id==='sales'?110:130,true)
        label(body,112,746,902,210,48)
        art(1056,118,804)
      }
    } else if(type==='stand' || type==='quote') {
      if(type==='quote') {
        if (['event','portfolio','grant','research','profile','review'].includes(id)) {
          label(head,108,100,1160,552,88,true)
          art(1288,140,526)
          rule(112,710,1680,6)
          label(body,112,745,1520,224,46)
        } else if (['training','workshop','sales','strategy','lesson'].includes(id)) {
          label(head,110,86,1710,420,88,true)
          rule(114,564,870,12)
          label(body,114,626,1160,350,48)
          art(1400,556,396)
        } else {
          art(104,240,446)
          label(head,620,82,1176,582,84,true)
          label(body,626,696,1154,270,43)
        }
      } else {
        const x=variant%2?264:120
        rule(x,146,variant%2?440:868,12)
        label(head,x,222,1770-x,530,96,true)
        label(body,x,802,1740-x,162,40)
      }
    } else if(type==='metric') {
      const facts = row.split('|').slice(5)
      if (['annual','review','research','kickoff','marketing'].includes(id)) {
        const [count,highlight,cols] = ({ annual:[12,12,6],review:[9,7,3],research:[25,17,5],kickoff:[10,9,5],marketing:[24,11,6] } as Record<string,number[]>)[id]
        const step = 672/cols
        const base = 474 - Math.ceil(count/cols)*step/2
        for(let i=0;i<count;i++) put('shape',{shape:id==='marketing'?'rect':'ellipse',x:1120+i%cols*step,y:base+Math.floor(i/cols)*step,w:step*0.8,h:step*0.8,fill:i<highlight?'accent':'accent2',weight:0},slide)
        label(head,110,84,964,212,64,true)
        label(detail,102,316,984,278,190,true,'accent')
        label(body,110,618,924,246,43)
        label(extra,110,900,1690,96,34)
      } else {
        label(head,118,78,1660,170,70,true)
        label(detail,110,264,858,342,detail.length>5?144:202,true,'accent')
        label(body,996,262,794,366,50)
        facts.forEach((fact,i)=>{
          const x = 118+i*570
          rule(x,698,534,5)
          label(fact,x,712,530,144,38,true)
        })
        label(extra,120,890,1660,116,34)
      }
    } else if(type==='table' || type==='chart') {
      const split = type==='chart' && ['annual','pitch','lesson','research','strategy'].includes(id)
      if (split) label(head,106,100,630,540,72,true)
      else label(head,116,80,1688,184,70,true)
      const grid=detail.split(';').map((s)=>s.split(','))
      if(type==='table') put('table',{x:120,y:314,w:1680,h:526,cells:grid,size:40,header:true},slide)
      else put('chart',{x:split?784:118,y:split?150:304,w:split?1024:1670,h:split?784:550,chart:extra??'column',data:grid.map((r,i)=>r.map((v,j)=>i&&j?Number(v):v))},slide)
      if (split) {
        rule(112,680,584)
        label(body,112,704,606,262,34)
      } else label(body,120,890,1680,124,34)
    } else if(type==='pair') {
      if (flush || report) {
        label(head,112,96,680,814,82,true)
        for(const [i,line] of [body,detail].entries()) {
          const [key,value]=line.split('~'),y=118+i*442
          rule(860,y,930)
          label(key,860,y+24,938,108,46,true)
          label(value,860,y+145,934,254,42)
        }
      } else {
        label(head,116,90,1690,202,72,true)
        for(const [i,line] of [body,detail].entries()) {
          const [key,value]=line.split('~'),x=120+i*886
          rule(x,372,782)
          label(key,x,414,788,145,51,true)
          label(value,x,566,774,360,43)
        }
      }
    } else if(type==='steps') {
      label(head,116,84,1690,184,70,true)
      for(const [i,line] of [body,detail,extra].entries()) {
        const [key,value]=line.split('~'),y=328+i*208
        rule(120,y,1660,3)
        label(key,120,y+19,560,160,46,true)
        label(value,724,y+19,1048,160,40)
      }
    } else if(type==='close') {
      if (practical || flush) {
        art(120,120,282)
        label(head,120,440,1660,310,102,true)
        label(body,120,770,1550,226,46)
      } else {
        label(head,114,140,1660,382,100,true)
        rule(120,592,1670,5)
        label(body,120,650,1320,262,50)
        art(1510,660,244)
      }
    } else {
      art(left?112:1190,219,620)
      const x=left?840:118
      label(head,x,132,948,390,76,true)
      label(body,x,550,922,382,45)
    }
  })
  return template
}
