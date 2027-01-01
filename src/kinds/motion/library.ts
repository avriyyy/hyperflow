import { searchAssets } from '../../library/search'
import type { Brand } from '../../work/kind'
import type { Edit, Item, Items } from '../../work/model'
import { blocks, insertBlock } from './blocks'
import { captionFormat, captionStyles, putCaptions, type CaptionStyle } from './captions'
import { effects, emphases, looks, loops, nearest, transitions } from './catalog'
import { layers, type Layer, type Scene } from './schema'
import { project } from './timeline'

export const motionTabs = ['effect','transition','text','block','caption'] as const
export type MotionTab = typeof motionTabs[number]
export const motionLabels: Record<MotionTab, string> = { effect:'Effects', transition:'Transitions', text:'Text', block:'Blocks', caption:'Captions' }
const tags: Record<string,string> = {
  Blur:'kabur buram fokus', Color:'warna cahaya koreksi', Light:'cahaya terang kilat', Texture:'tekstur butir kertas',
  Distort:'distorsi guncang goyang', Edges:'tepi garis bayangan', Motion:'gerak masuk keluar', Reveal:'buka muncul usap',
  Mix:'campur larut pudar', Enter:'masuk keluar animasi huruf kata', Loop:'ulang berulang animasi', Captions:'takarir teks terjemahan subtitle',
  mark:'tandai kata', underline:'garis bawah kata', circle:'lingkari kata',
  fade:'pudar dissolve', push:'dorong', slide:'geser', cover:'tutup', wipe:'sapu usap', clock:'jam', iris:'lingkaran',
  zoom:'perbesar perkecil', flip:'balik putar', light:'cahaya bocor', blur:'kabur buram', split:'belah bagi',
  bounce:'pantul', typewriter:'mesin ketik', count:'hitung angka', highlight:'sorot stabilo', rise:'naik', drop:'turun jatuh',
  outline:'garis tepi', shadow:'bayangan', karaoke:'sorot kata', yellow:'kuning', blue:'biru', brightness:'kecerahan',
  contrast:'kontras', saturation:'saturasi', hue:'rona', exposure:'paparan', temperature:'suhu', grayscale:'abu monokrom',
  invert:'negatif', grain:'butir', vignette:'sudut gelap', glow:'pijar', cameraShake:'kamera goyang', longShadow:'bayangan panjang',
}
type Entry = { key:string; title:string; group:string; about?:string; local?:string; mode?:'loop' | 'emphasis' }
const entries = (type: MotionTab, list: Entry[]) => list.map((e)=>({
  ...e, type, id:'motion/'+type+'/'+(e.mode ? e.mode + '/' : '')+e.key, tags:[e.key,e.about??'',e.local??'',tags[e.key]??'',tags[e.group]??''],
}))
const reveal = ['wipe','clock','iris','blinds','feather','split','diamond','checker','mosaic','waves','shutter']
const move = ['push','slide','cover','zoom','morph','flip','whip','barnDoors','filmStrip','cube']
// The first shelf favors distinct tools. Saved names and recipes remain searchable.
const featuredBlocks = new Set([
  'opening-title', 'stacked-headline', 'title-gate', 'name-ribbon', 'interview-line',
  'checklist', 'numbered-list', 'pull-quote', 'marginal-note', 'big-count', 'percentage-dial',
  'column-chart', 'line-chart', 'transit-route', 'phone-frame', 'tablet-frame', 'desktop-window',
  'profile-card', 'feed-post', 'message-bubble', 'video-countdown', 'progress-bar',
  'side-pointer', 'target-pulse', 'before-and-after', 'delta-bars', 'milestone-line',
  'logo-assembly', 'end-card', 'orbit-grid', 'contour-lines', 'confetti', 'snow',
  'hand-underline', 'frame-corners', 'star-burst',
])
const extraEffects = new Set(['scratches', 'dither', 'turbulence', 'bokeh', 'halation', 'splitTone', 'monoMix', 'emboss', 'strobe', 'echo', 'rgbSplit', 'outline'])
const featured = (entry: MotionEntry) => {
  if (entry.type === 'effect') return !extraEffects.has(entry.key)
  if (entry.type === 'transition') return !['feather', 'pixels'].includes(entry.key)
  if (entry.type === 'block') return featuredBlocks.has(entry.key)
  if (entry.type === 'text') return !['drift', 'riseBounce', 'letterFlip', 'blink'].includes(entry.key)
  return true
}
export const motionLibrary = [
  ...entries('effect',Object.entries(effects).map(([key,e])=>({key,...e}))),
  ...entries('transition',Object.entries(transitions).map(([key,e])=>({key,...e,group:reveal.includes(key)?'Reveal':move.includes(key)?'Motion':'Mix'}))),
  ...entries('text',Object.entries(looks).filter(([key])=>key!=='none').map(([key,title])=>({key,title,group:'Enter'}))),
  ...entries('text',Object.entries(loops).filter(([key])=>key!=='none').map(([key,title])=>({key,title,group:'Loop',mode:'loop'}))),
  ...entries('text', Object.entries(emphases).map(([key, title]) => ({ key, title, group: 'Emphasis', mode: 'emphasis' }))),
  ...entries('block',blocks.map((b)=>({ ...b,key:b.id }))),
  ...entries('caption',Object.entries(captionStyles).map(([key,{title}])=>({key,title,group:'Captions'}))),
]
export type MotionEntry = (typeof motionLibrary)[number]
const byId = new Map(motionLibrary.map((v)=>[v.id,v]))
export const motionEntry = (id:string) => byId.get(id)
export function findMotion(type?: MotionTab, query = '', group = '') {
  const list = type ? motionLibrary.filter((v) => v.type === type) : motionLibrary
  if (!query.trim() && !group) return list.filter(featured)
  return searchAssets(list, query, group && list.find((v) => v.group.toLowerCase() === group.trim().toLowerCase())?.group || group)
}
export function closestMotion(id: string) {
  const list = motionLibrary.filter((entry) => id.startsWith('motion/' + entry.type + '/'))
  return nearest(id, (list.length ? list : motionLibrary).map((entry) => entry.id))
}
export function applyMotion(items: Items, entry: MotionEntry, options: { scene?:string; layer?:string; startFrame?:number; leave?:boolean; brand?:Brand }) {
  const target = options.layer ? items.get(options.layer) as Layer | undefined : undefined
  if (options.layer && (!target || !layers.includes(target.type))) throw Error('There is no layer with that ID.')
  let parent: Item | undefined = target
  const seen = new Set<string>()
  while (parent?.in && !seen.has(parent.id)) {
    seen.add(parent.id)
    parent = items.get(parent.in)
  }
  const scene = options.scene ? items.get(options.scene) as Scene | undefined : parent?.type === 'scene' ? parent as Scene : undefined
  if (options.scene && scene?.type !== 'scene') throw Error('There is no scene with that ID.')
  if (target && scene && parent?.id !== scene.id) throw Error('The layer belongs to another scene.')
  const p = project(items, scene?.hidden ? scene.id : '')
  const cut = scene ? p.cuts.find((c) => c.scene.id === scene.id) : p.cuts[0]
  if (!cut) throw Error('Choose a scene.')
  const start = options.startFrame ?? 0
  if (start<0 || start>=cut.scene.length) throw Error('This frame is outside the scene.')
  const film = { ...p.film, background: cut.scene.background ?? p.film.background }
  const patch = (item: Item, set: Record<string,unknown>): Edit[] => [{id:item.id,set}]
  if (entry.type==='transition') {
    const old=cut.scene.transition
    return patch(cut.scene,{transition:{kind:entry.key,length:old?.length || Math.max(1,Math.round(film.fps*.4)),ease:old?.ease??'smooth'}})
  }
  if (entry.type==='effect') {
    if (!target?.in || !layers.includes(target.type)) throw Error('Choose a layer.')
    if ((target.effects?.length ?? 0)>=24) throw Error('A layer can have 24 effects.')
    return patch(target,{effects:[...(target.effects??[]),{kind:entry.key}]})
  }
  if (entry.type==='text') {
    if (target?.type!=='text' && target?.type!=='caption') throw Error('Choose a text or caption layer.')
    return patch(target,{[entry.mode ?? (options.leave ? 'leave' : 'enter')]:entry.key})
  }
  if (entry.type==='block') {
    return insertBlock(blocks.find((b)=>b.id===entry.key)!,film,cut.scene.id,cut.layers,start,cut.scene.length-start,options.brand)
  }
  const style = entry.key as CaptionStyle
  if (target?.type==='caption') return patch(target,Object.fromEntries(Object.entries(captionFormat(style,film)).map(([k,v])=>[k,v??null])))
  return putCaptions([{start:start/film.fps,end:Math.min(cut.scene.length,start+film.fps*3)/film.fps,text:'Your caption'}],[{...cut,start:0,end:cut.scene.length}],film,style)
}

const recentKey = 'hyperflow.motionLibrary.recent'
export const usedMotion = 'motion-preset-used'
export function recentMotion(): string[] {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    return Array.isArray(values) ? values.filter((id): id is string => typeof id === 'string').slice(0, 20) : []
  } catch {
    return []
  }
}
export function rememberMotion(id: string) {
  try {
    localStorage.setItem(recentKey, JSON.stringify([id, ...recentMotion().filter((old) => old !== id)].slice(0, 20)))
    window.dispatchEvent(new Event(usedMotion))
  } catch {}
}
