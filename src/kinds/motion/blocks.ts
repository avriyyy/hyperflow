import type { Brand } from '../../work/kind'
import { many, newId, slot, type Edit, type Item } from '../../work/model'
import type { Film, Layer } from './schema'
import { palette, readable } from '../../work/brand'
import { hash } from './text'

type Recipe = readonly [title: string, local: string, sample: string]
const recipes = {
  Titles: [['Opening title', 'judul pembuka', 'Field notes'], ['Stacked headline', 'judul bertumpuk', 'Small things\nadd up'], ['Title gate', 'bingkai judul', 'Welcome in'], ['Chapter index', 'indeks bab', 'An open road']],
  'Lower thirds': [['Name ribbon', 'pita nama', 'Avery Park'], ['Interview line', 'nama wawancara', 'Jamie Vale'], ['Corner credit', 'kredit pojok', 'Studio North'], ['Location tag', 'lokasi', 'West Harbor']],
  Lists: [['Checklist', 'daftar centang', 'Plan|Pack|Go'], ['Numbered list', 'daftar nomor', 'First light|Main street|Last stop'], ['Agenda cards', 'kartu agenda', 'Setup|Workshop|Review'], ['Step ladder', 'langkah', 'Collect|Sort|Share']],
  Quotes: [['Pull quote', 'kutipan sorot', 'Make room for the unexpected.'], ['Marginal note', 'catatan pinggir', 'Leave a little space.'], ['Spoken line', 'kutipan ucapan', 'Find the rhythm in the work.'], ['Printed quote', 'kutipan cetak', 'Clarity is a kind of care.']],
  Numbers: [['Big count', 'hitung besar', '480'], ['Percentage dial', 'persen putaran', '72%'], ['Number ticker', 'penghitung angka', '028'], ['Metric pair', 'pasang metrik', '48|96']],
  Charts: [['Column chart', 'grafik batang', 'Activity'], ['Line chart', 'grafik garis', 'Trend'], ['Share ring', 'grafik cincin', 'Share'], ['Rank bars', 'grafik peringkat', 'Ranking']],
  Routes: [['Transit route', 'rute angkutan', 'Eastbound'], ['Trail map', 'peta jalur', 'Ridge trail'], ['Flight arc', 'penerbangan', 'Next stop'], ['Street route', 'rute jalan', 'Downtown']],
  Devices: [['Phone frame', 'bingkai ponsel', 'Pocket view'], ['Tablet frame', 'bingkai tablet', 'Desk view'], ['Desktop window', 'jendela desktop', 'Workspace'], ['Watch face', 'jam tangan', '08:45']],
  Cards: [['Profile card', 'profil', 'Taylor Lane'], ['Feed post', 'unggahan', 'From the road'], ['Message bubble', 'pesan', 'See you there'], ['Event card', 'kartu acara', 'Open house']],
  Timers: [['Video countdown', 'hitung mundur', 'Ready'], ['Progress bar', 'batang kemajuan', 'In progress'], ['Segment meter', 'meter segmen', 'Loading'], ['Clock face', 'muka jam', 'Time check']],
  Callouts: [['Side pointer', 'panah samping', 'Start here'], ['Corner bracket', 'kurung sudut', 'Key detail'], ['Target pulse', 'target', 'Focus'], ['Footnote pin', 'penanda catatan', 'A closer look']],
  Comparisons: [['Before and after', 'sebelum dan sesudah', 'Before|After'], ['Side-by-side cards', 'kartu berdampingan', 'Option A|Option B'], ['Versus badge', 'lawan', 'East|West'], ['Delta bars', 'selisih batang', 'Last year|This year']],
  Timelines: [['Milestone line', 'garis tonggak', 'Start|Build|Ship'], ['Vertical history', 'riwayat vertikal', '2019|2022|Today'], ['Phase band', 'pita fase', 'Explore|Make|Share'], ['Day planner', 'rencana hari', '09:00|12:00|16:00']],
  Reveals: [['Logo assembly', 'logo rakitan', 'North Studio'], ['Stamp reveal', 'cap logo', 'Approved'], ['End card', 'kartu akhir', 'Thanks for watching'], ['Next up', 'lanjut', 'Next episode']],
  Backgrounds: [['Orbit grid', 'latar orbit', ''], ['Moving bands', 'pita bergerak', ''], ['Contour lines', 'garis kontur', ''], ['Tumbling shapes', 'bentuk berputar', '']],
  Particles: [['Confetti', 'kertas pesta', ''], ['Snow', 'salju', ''], ['Dust field', 'debu', ''], ['Sparks', 'percikan', '']],
  Accents: [['Hand underline', 'garis bawah', ''], ['Swinging arrow', 'panah ayun', ''], ['Frame corners', 'sudut bingkai', ''], ['Star burst', 'bintang letup', '']],
} as const satisfies Record<string, readonly Recipe[]>

export const blocks = Object.entries(recipes).flatMap(([group, items]) => items.map(([title, local, sample], variant) => ({
  id: title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'), title, group, local, sample, variant,
})))
export type Block = (typeof blocks)[number]

export function blockLayers(block: Block, film: Pick<Film, 'w' | 'h' | 'fps' | 'background'>, brand?: Brand, copy: string = block.sample, detail = '') {
  const { w, h, fps, background } = film, u = Math.min(w,h), sx = w / u, sy = h / u
  const color = (value: string | undefined, fallback: string) => /^#[\da-f]{6}$/i.test(value ?? '') ? value! : fallback
  const colors = brand && palette(brand)
  const ink = readable(color(colors?.text, '#202735'), background)
  const accent = readable(color(colors?.accents[0], '#2a766a'), background, 3)
  const paper = readable(background, accent)
  const list: Partial<Layer>[] = []
  const v = block.variant
  const [a = '', b = '', c = ''] = copy.split('|')
  const steps = (from: number, to: number, delay = 0, seconds = .55) => [{ frame: Math.round(delay * fps), value: from, ease: 'out' as const }, { frame: Math.max(1, Math.round((delay + seconds) * fps)), value: to }]
  const add = (type: string, x: number, y: number, width: number, height: number, p: Partial<Layer>) =>
    list.push({ type, x: (x+(sx-1)/2)*u, y: (y+(sy-1)/2)*u, w: Math.max(1,width*u), h: Math.max(1,height*u), ...p })
  const box = (x: number, y: number, w: number, h: number, more: Partial<Layer> = {}) =>
    add('shape',x,y,w,h,{ color:accent, name:'Panel', ...more })
  const dot = (x: number, y: number, d: number, more: Partial<Layer> = {}) =>
    box(x-d/2,y-d/2,d,d,{ shape:'ellipse', name:'Point', ...more })
  const words = (text: string,x: number,y: number,w: number,h: number,more: Partial<Layer> = {}) =>
    add('text',x,y,w,h,{ runs:[{text}], name:text.slice(0,80), color:ink, size:Math.max(1, u*.055), font:brand?.heading ?? 'Arial',
      enter:'rise', enterLength:Math.round(fps*.35), bold:true, fitText:true, align:'center', valign:'middle', ...more })
  const small = (text: string,x: number,y: number,w: number,h: number,more: Partial<Layer> = {}) =>
    words(text,x,y,w,h,{ font:brand?.body ?? 'Arial', size:Math.max(1,u*.036), bold:false, ...more })
  const path = (d: string,x: number,y: number,w: number,h: number,more: Partial<Layer> = {}) =>
    box(x,y,w,h,{ shape:'path', name:'Stroke', d, view:[100,100], fill:false, strokeColor:accent, strokeWidth:Math.max(1,u*.006), keys:{to:steps(0,1)}, ...more })
  const draw = (x: number,y: number,w: number,h: number,more: Partial<Layer> = {}) =>
    path('M0 50H100', x,y,w,h, more)
  const sweep = { keys:{ to:steps(0,1,0,1.2) } }
  const pop = { keys:{ scale:steps(.05,1) } }
  const support = detail || 'Studio notes'
  const onAccent = { color:paper, background:accent }
  switch (block.group) {
    case 'Titles':
      if (v === 0) { draw(.13,.28,.17,.03); words(a,.13,.35,.74,.24,{align:'left',enter:'unfurl'}); small(support,.13,.66,.74,.07,{align:'left'}) }
      if (v === 1) { box(.08,.18,.18,.64,{opacity:.22}); words(a,.17,.16,.67,.62,{align:'left',enter:'gather',by:'line'}); small(support,.17,.81,.66,.071,{align:'left'}) }
      if (v === 2) { path('M0 36V0H35M65 0H100V36M100 64V100H65M35 100H0V64',.1,.2,.8,.6); words(a,.17,.34,.66,.28,{enter:'centerReveal'}); small(support,.21,.66,.58,.06) }
      if (v === 3) { words('01',.09,.18,.29,.5,{color:accent,enter:'letterFlip'}); words(a,.41,.32,.46,.31,{align:'left'}); draw(.41,.68,.46,.03); small(support,.41,.75,.46,.05,{align:'left'}) }
      break
    case 'Lower thirds': {
      const y = (sy + 1) / 2 - .26, x = v === 2 ? (sx + 1) / 2 - .53 : .082 * sx - (sx - 1) / 2
      if (v === 0) box(x,y,.65,.15,{radius:u*.016,keys:{w:steps(1,.65*u)}})
      if (v === 1) { box(x,y,.014,.15); draw(x+.035,y+.084,.45,.017) }
      if (v === 2) path('M0 0H100V100',x,y,.44,.15)
      if (v === 3) { dot(x+.035,y+.055,.06,pop); path('M20 20H80L50 90Z',x+.013,y+.043,.044,.044,{fill:true,color:accent}) }
      const textX = x + (v === 3 ? .085 : .04), textColor = v === 0 ? paper : ink
      words(a,textX,y+.012,v===2?.34:.51,.08,{align:'left',color:textColor,...(v===0&&onAccent)})
      small(support,textX,y+.099,v===2?.31:.45,.041,{align:'left',color:textColor,...(v===0&&onAccent)})
      break
    }
    case 'Lists':
      ;[a,b,c].forEach((text,i) => {
        const x = .13 + (v === 3 ? i*.08 : 0), y = .22 + i*.19
        if (v === 0) { box(x,y+.025,.085,.085,{fill:false,strokeWidth:u*.004,strokeColor:accent,radius:u*.012}); path('M12 52L38 78L91 20',x+.008,y+.03,.07,.07) }
        if (v === 1) small('0'+(i+1),x,y+.019,.095,.083,{color:accent,enter:'count'})
        if (v === 2) box(x,y,.73,.151,{opacity:.14,radius:u*.018})
        if (v === 3) box(x,y+.018,.12,.1,{radius:u*.012, ...pop})
        words(text,x+(v===2?.06:.15),y+.009,v===3?.47:.57,.11,{start:Math.round(i*.15*fps),align:'left'})
      })
      break
    case 'Quotes':
      if (v === 0) words('“',.11,.17,.19,.21,{color:accent,enter:'flip'})
      if (v === 1) box(.12,.22,.016,.58)
      if (v === 2) path('M0 50H20L27 6L36 90L47 28L60 73L70 43H100',.19,.22,.62,.09)
      if (v === 3) { draw(.14,.22,.72,.012); draw(.14,.74,.72,.012) }
      words(a,.17,.37,.66,.28,{enter:v===1?'maskRight':v===3?'typewriter':'rise',by:v===3?'letter':'word',stagger:v===3?1:2,bold:v===3})
      small(support,.19,.79,.62,.06,{color:ink})
      break
    case 'Numbers':
      if (v === 1) box(.22,.16,.56,.56,{shape:'ring',sweep:270,inner:.9, ...sweep})
      if (v === 2) for(let i=0;i<3;i++) box(.14+i*.25,.26,.22,.44,{opacity:.16,radius:u*.025})
      if (v === 3) { box(.493,.26,.014,.34); words(b,.53,.3,.34,.3,{enter:'count'}); words(a,.13,.3,.34,.3,{enter:'count'}) }
      else if (v === 1) words(a,.28,.34,.44,.19,{enter:'count'})
      else words(a,.17,.28,.66,.31,{enter:v===2?'swap':'count'})
      small(support,.17,.77,.66,.06)
      break
    case 'Charts':
      words(a,.16,.14,.68,.095,{align:'left'})
      if (v===0) {
        draw(.16,.76,.68,.02)
        ;[.18,.31,.25,.43,.48].forEach((d,i)=>box(.18+i*.13,.77-d,.075,d,{anchorY:1,keys:{h:steps(1,d*u,i*.11)}}))
      }
      if (v===1) {
        for(let i=0;i<4;i++) draw(.16,.35+i*.12,.68,.02,{opacity:.24})
        path('M0 82L20 58L36 66L58 26L77 38L100 4',.16,.31,.68,.42)
      }
      if (v===2) {
        box(.28,.28,.44,.44,{shape:'ring',inner:.72,opacity:.18}); box(.28,.28,.44,.44,{shape:'ring',inner:.72,sweep:255,...sweep})
        words('71%',.37,.43,.26,.13,{enter:'count'})
      }
      if (v===3) [1,.77,.57,.39].forEach((d,i)=>box(.22,.32+i*.112,d*.57,.064,{keys:{w:steps(1,d*.57*u,i*.14)},opacity:1-i*.15}))
      small(support,.16,.82,.68,.06,{align:'left'})
      break
    case 'Routes': {
      const routes = ['M0 80H22L45 36H69L93 11','M0 85Q14 47 30 73T56 38T80 37L100 8','M0 86Q44 -35 100 21','M0 86H25V63H49V28H73V8H100']
      if (v === 0 || v === 3) for(let i=0;i<5;i++) {
        draw(.11,.3+i*.102,.78,.012,{opacity:.2}); box(.17+i*.16,.28,.004,.46,{opacity:.2})
      }
      if (v===1) for(let i=0;i<4;i++) path('M0 90Q30 17 65 56T100 11',.10,.32+i*.075,.8,.25,{opacity:.14})
      if (v===2) {dot(.22,.62,.23,{opacity:.15});dot(.77,.48,.2,{opacity:.15})}
      path(routes[v],.15,.31,.7,.42,{dash:v===2?u*.018:0,gap:v===2?u*.009:0})
      dot(.15,.31+.42*[.8,.85,.86,.86][v],.045,pop);dot(.15+.7*[.93,1,1,1][v],.31+.42*[.11,.08,.21,.08][v],.05,pop)
      words(a,.13,.12,.74,.13,{align:'left'}); small(support,.13,.79,.74,.06,{align:'left'})
      break
    }
    case 'Devices': {
      const [x,y,ww,hh] = [[.31,.12,.38,.76],[.18,.2,.64,.58],[.1,.23,.8,.51],[.32,.29,.36,.44]][v]
      if(v===3) box(.415,.13,.17,.74,{radius:u*.035,opacity:.48})
      box(x,y,ww,hh,{radius:u*(v===0?.06:.035),...pop})
      box(x+.027,y+.042,ww-.054,hh-.083,{color:paper,radius:u*.026})
      if(v===2) { box(x+.027,y+.042,ww-.054,.05,{opacity:.25}); for(let i=0;i<3;i++) dot(x+.055+i*.032,y+.067,.013) }
      if(v===0) box(.448,.168,.104,.021,{radius:u*.01})
      words(a,x+.053,y+hh*.31,ww-.106,hh*.23,{color:readable(ink,paper),background:paper,enter:'maskDown'})
      if (detail) small(detail,x+.053,y+hh*.64,ww-.106,hh*.12,{color:readable(ink,paper),background:paper})
      if(v===3) box(.38,.39,.24,.24,{shape:'ring',inner:.95,...sweep})
      break
    }
    case 'Cards':
      box(.13,.21,.74,.58,{radius:u*.045,opacity:.17})
      if (v===0) {dot(.28,.42,.185,pop);words(a,.41,.31,.4,.132,{align:'left'}); small(support,.41,.5,.4,.06,{align:'left'})}
      if (v===1) {box(.17,.39,.66,.35,{opacity:.25,radius:u*.023}); words(a,.18,.25,.64,.11,{align:'left'}); path('M2 85L39 19L61 65L85 34L100 85Z',.38,.43,.27,.25,{fill:true}); if (detail) small(detail,.18,.68,.64,.068)}
      if (v===2) {path('M0 0H100V79H34L15 100V79H0Z',.23,.36,.54,.32,{fill:true,keys:undefined}); words(a,.28,.42,.44,.095,onAccent)}
      if (v===3) {box(.17,.27,.21,.45,{radius:u*.025}); words(b || '24',.193,.36,.165,.17,onAccent); words(a,.42,.31,.38,.19,{align:'left'});small(support,.42,.56,.38,.06,{align:'left'})}
      break
    case 'Timers':
      if(v===0) {
        box(.25,.17,.5,.5,{shape:'ring',inner:.9,...sweep})
        ;['3','2','1'].forEach((n,i)=>words(n,.3,.26,.4,.32,{start:fps*i,length:fps,enter:'snapZoom'}))
      }
      if(v===1) {box(.16,.49,.68,.077,{opacity:.2,radius:u*.035});box(.16,.49,.68,.077,{radius:u*.035, keys:{w:steps(1,.68*u,0,3)}})}
      if(v===2) for(let i=0;i<9;i++) box(.145+i*.08,.44,.059,.19,{radius:u*.012,opacity:.15,keys:{opacity:steps(.15,1,i*.2,.2)}})
      if(v===3) {
        box(.24,.12,.52,.52,{shape:'ring',inner:.93})
        for(let i=0;i<12;i++)dot(.5+.218*Math.cos(i*Math.PI/6),.38+.218*Math.sin(i*Math.PI/6),.017)
        box(.49,.207,.02,.175,{anchorY:1,keys:{rotate:steps(0,360,0,3)},repeat:{rotate:'loop'}})
      }
      words(a,.16,.72,.68,.13)
      break
    case 'Callouts':
      if(v===0) box(.17,.39,.28,.15,{shape:'arrow',strokeColor:accent,strokeWidth:u*.017,...sweep})
      if(v===1) path('M0 80V10H75',.18,.34,.33,.3)
      if(v===2) {dot(.29,.46,.05);box(.17,.34,.24,.24,{shape:'ring',inner:.92,...pop});box(.13,.3,.32,.32,{shape:'ring',inner:.97,keys:{scale:steps(.72,1,0,1)},repeat:{scale:'pingpong'}})}
      if(v===3) {dot(.24,.62,.041);path('M0 100V50L100 0',.24,.38,.26,.24)}
      words(a,.48,.38,.39,.19,{align:'left',enter:'slide'})
      break
    case 'Comparisons':
      if(v===0) {box(.1,.23,.4,.49,{opacity:.17});box(.5,.23,.4,.49,{opacity:.55,keys:{w:steps(1,.4*u)}});box(.494,.21,.012,.53)}
      if(v===1) [0,1].forEach(i=>box(.11+i*.41,.25,.37,.43,{radius:u*.023,fill:false,strokeWidth:u*.005,strokeColor:accent,...pop}))
      if(v===2) {box(.11,.28,.34,.4,{shape:'ellipse',opacity:.3});box(.55,.28,.34,.4,{shape:'ellipse',opacity:.67});small('VS',.45,.43,.1,.075)}
      if (v === 3) {
        const values = [a, b].map((text) => parseFloat(text))
        const max = Math.max(...values)
        ;[.14, .55].forEach((x, i) => {
          const width = Number.isFinite(max) && max > 0 && values[i] >= 0 ? .34 * values[i] / max : [.25, .34][i]
          box(x, .62, width, .055, { keys: { w: steps(1, Math.max(1, width * u), i * .14) } })
        })
      }
      words(a,.14,.34,.3,.22);words(b,.56,.34,.3,.22)
      small(support,.14,.78,.72,.057)
      break
    case 'Timelines': {
      const vertical = v===1 || v===3
      if(vertical) path('M50 0V100',.27,.22,.04,.53)
      else draw(.17,.48,.66,.03)
      ;[a,b,c].forEach((text,i)=>{
        const x=vertical?.29:.18+i*.32,y=vertical?.26+i*.22:.495
        if(v===2) box(x-.018,y-.052,.23,.104,{opacity:.28,radius:u*.014})
        else dot(x,y,v===3?.052:.047,{keys:{scale:steps(.03,1,i*.17)}})
        small(text,vertical?x+.12:x-.067,vertical?y-.06:y+.095,vertical?.41:.165,.075,{align:'left'})
      })
      break
    }
    case 'Reveals':
      if(v===0) for(let i=0;i<4;i++) box(.37+i%2*.14,.23+Math.floor(i/2)*.14,.12,.12,{shape:i===0?'ellipse':'rectangle',keys:{rotate:steps(100,0,i*.1),scale:steps(0,1,i*.1)}})
      if(v===1) {box(.31,.16,.38,.38,{shape:'ring',inner:.91,keys:{rotate:steps(-60,18),scale:steps(1.6,1)}});words(b || 'OK',.39,.25,.22,.19,{enter:'pop'})}
      if(v===2) {draw(.31,.27,.38,.022);draw(.37,.33,.26,.022)}
      if(v===3) {box(.4,.22,.2,.2,{shape:'ellipse',...pop});path('M22 0L100 50L22 100Z',.457,.269,.101,.102,{fill:true,color:paper,keys:undefined})}
      words(a,.13,.54,.74,.2,{enter:v===2?'underlineDraw':'unfurl'});small(support,.14,.79,.72,.055)
      break
    case 'Backgrounds':
      if(v===0) for(let i=0;i<9;i++)box(.12+i*.042,.12+i*.042,.76-i*.084,.76-i*.084,{shape:'ring',sweep:270,inner:.94,opacity:.7,keys:{rotate:steps(i*27,i*27+360,0,5+i*.26).map(k=>({...k,ease:'linear'}))},repeat:{rotate:'loop'}})
      if(v===1) for(let i=-1;i<8;i++)box(.045+i*.134,-(sy-1)/2,.073,sy,{rotate:-13,opacity:.22+(i%2)*.12, keys:{x:steps((.045+i*.134+(sx-1)/2)*u,(.045+(i+1)*.134+(sx-1)/2)*u,0,2).map(k=>({...k,ease:'linear'}))},repeat:{x:'loop'}})
      if(v===2) for(let i=0;i<9;i++) path('M0 54Q33 1 60 51T100 34',-(sx-1)/2,.08+i*.095,sx,.24,{opacity:.44,keys:{scale:steps(.96,1.13,i*.07,2.2)},repeat:{scale:'pingpong'}})
      if(v===3) for(let i=0;i<8;i++) box(.13+i%4*.195,.18+Math.floor(i/4)*.38,.13,.13,{shape:i%2?'star':'polygon', opacity:.48, keys:{rotate:steps(i*11,360+i*11,0,4+i*.32).map(k=>({...k,ease:'linear'}))},repeat:{rotate:'loop'}})
      break
    case 'Particles':
      for(let i=0;i<18;i++){
        const x = hash(i,11)*sx-(sx-1)/2, y = hash(i,23)*sy-(sy-1)/2, d=.009+hash(i,3)*.025, seconds=2+hash(i,7)*3
        const point = (n: number) => (n+(sy-1)/2)*u
        const travel = v===0||v===1 ? steps(point(y),point(y+.34),0,seconds) : steps(point(y),point(y-(v===3?.43:.13)),0,seconds)
        box(x,y,d,v===0||v===3?d*.42:d,{shape:v===0||v===3?'rectangle':'ellipse',color:i%4===0?ink:accent,opacity:.26+hash(i,4)*.68,
          keys:{y:travel,opacity:[{frame:0,value:0},{frame:Math.round(fps*seconds*.3),value:.7},{frame:Math.round(fps*seconds),value:0}]},repeat:{y:'loop',opacity:'loop'}})
      }
      break
    case 'Accents':
      if(v===0) path('M0 58Q30 12 73 54T100 42',.21,.48,.58,.1,{strokeWidth:u*.017})
      if(v===1) box(.26,.34,.48,.32,{shape:'arrow',strokeColor:accent,strokeWidth:u*.018,keys:{rotate:steps(32,-22,0,1)},repeat:{rotate:'pingpong'}})
      if(v===2) path('M0 27V0H27M73 0H100V27M100 73V100H73M27 100H0V73',.24,.24,.52,.52)
      if(v===3) {box(.33,.33,.34,.34,{shape:'star',points:9,inner:.42,...pop});box(.25,.25,.5,.5,{shape:'ring',inner:.96,...sweep})}
  }
  return list
}

export function insertBlock(block: Block, film: Film, scene: string, existing: Item[], start: number, length: number, brand?: Brand): Edit[] {
  const id = newId()
  const parts = blockLayers(block, film, brand).filter((part) => (part.start ?? 0) < length)
  const order = many(parts.length)
  return [
    { id, data: { type:'group', name:block.title, in:scene, at:slot(existing), start, length, w:film.w, h:film.h } },
    ...parts.map((part,i) => ({ id:newId(), data:{ ...part, in:id, at:order[i], ...(part.length && { length: Math.min(part.length, length - (part.start ?? 0)) }) } })),
  ]
}
