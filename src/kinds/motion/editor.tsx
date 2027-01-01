import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  Captions,
  ArrowLeft,
  ChevronDown,
  CodeXml,
  Download,
  Film,
  Flag,
  Group,
  Hash,
  List,
  Maximize,
  Music,
  Pause,
  Play,
  Plus,
  Quote,
  Repeat,
  Scissors,
  SkipBack,
  SkipForward,
  Trash2,
  Type,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type { EditorProps } from '../../work/editor'
import { useItem, type WorkFile } from '../../work/file'
import { accepts } from '../../work/files'
import { Button, Dialog, Menu, Props, Section, Select, Top, download, toast, typing } from '../../work/parts'
import { newId, slot, type Edit, type Item } from '../../work/model'
import { active, arrange, clamp, clock, nameOf, span, type Project } from './timeline'
import { layers, type Layer, type Media } from './schema'
import { Transport } from './transport'
import { Stage } from './stage'
import { above, copyOf, group, removal, shows, timeOf, ungroup } from './groups'
import type { Asset } from '../../library/model'
import type { Shelf } from './library-panel'
import type { MotionEntry } from './library'
import type { DragEvent } from 'react'
import { importMedia, mix } from './media'
import { codeLayer, starter, templates } from './starters'
import { Inspector } from './properties'
import { choices } from './fields'
import { pickFile } from './pick'
import { Tracks, icons } from './tracks'
import { useHand } from '../../work/crew/hand'
import { motionHand } from './crew'
import { pieceChoice, pieceInto } from '../../library/keep'
import { partPicker } from '../../work/part-picker'
import './motion.css'
import { keepPart, keepView, viewOf } from '../../work/spot'
import { Undo } from '../../work/undo'

function handleError(e: unknown) {
  toast.show(e instanceof Error ? e.message : String(e))
}
const edit = (item: Item): Edit => ({ id: item.id, data: item })
const names: Record<string, string> = { mp4: 'MP4', webm: 'WebM', gif: 'Animated GIF', png: 'Current frame (PNG)', zip: 'Project with player' }
function Export({ file, p, frame, close }: { file: WorkFile; p: Project; frame: number; close: () => void }) {
  const [format, choose] = useState('mp4'),
    [progress, update] = useState<number>(),
    [message, note] = useState(''),
    [checks, report] = useState<string[]>([])
  const current = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    void import('./model').then(({ motion }) => report(motion.check(file.items).map((i) => i.text)))
    return () => current.current?.abort()
  }, [file])
  const cancel = () => {
    current.current?.abort()
    close()
  }
  async function save() {
    const abort = (current.current = new AbortController())
    update(0)
    note('')
    try {
      const { render } = await import('./export')
      const { data, ext } = await render(file, format, frame, abort.signal, update, note)
      if (!abort.signal.aborted) {
        download(data, file.about.name + '.' + ext)
        update(1)
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        note(String(e))
        update(undefined)
      }
    }
  }
  const busy = progress !== undefined && progress < 1
  return (
    <Dialog title="Export video" close={cancel}>
      <div className="motion-export">
        <small>
          {p.film.w} × {p.film.h} · {p.film.fps} fps · {p.total} frames
        </small>
        {!busy && (
          <Select
            label="Format"
            value={format}
            options={Object.entries(names).map(([value, label]) => ({ value, label }))}
            set={(v) => {
              choose(v)
              update(undefined)
              note('')
            }}
          />
        )}
        {checks.length > 0 && (
          <details>
            <summary>{checks.length} things to check</summary>
            {checks.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </details>
        )}
        {format === 'gif' && !message && <small>GIF has 256 colors and no audio.</small>}
        {message && <p role="status">{message}</p>}
        {progress !== undefined && (
          <div className="w-getting">
            <b>{busy ? 'Making the file' : 'Downloaded'}</b>
            {busy && <span>{Math.floor(progress * 100)}%</span>}
            <progress max={1} value={progress} aria-label="How far the export is" />
          </div>
        )}
        <footer>
          <Button onClick={cancel}>{busy ? 'Cancel' : 'Close'}</Button>
          {!busy && (
            <Button className="w-main" onClick={save}>
              <Download />
              Download {names[format]}
            </Button>
          )}
        </footer>
      </div>
    </Dialog>
  )
}

const starts = [
  ['Title', Type],
  ['List', List],
  ['Counting number', Hash],
  ['Quote', Quote],
] as const
export default function MotionEditor(props: EditorProps) {
  const { file, brand, select, selected, part } = props
  // A scene that is open on its own, such as one only other scenes show.
  const [solo, alone] = useState(() => (part && file.get(part)?.hidden ? part : ''))
  const p = useProject(file, solo),
    { film, cuts, total } = p
  const [seen] = useState(() => viewOf<{ frame: number; zoom: number }>(file.id))
  const [raw, setFrame] = useState(() => {
    const c = cuts.find((c) => c.scene.id === part),
      left = seen?.frame ?? -1
    if (left >= 0 && left < total && (!c || (left >= c.start && left < c.end))) return left
    return c ? c.start + Math.min(film.fps, Math.floor(c.scene.length / 2)) : 0
  })
  const [transport] = useState(() => new Transport())
  const time = useRef<HTMLSpanElement>(null)
  const [playing, setPlaying] = useState(0),
    [speed, rate] = useState(1),
    [loop, repeat] = useState(false),
    [zoom, magnify] = useState(seen?.zoom ?? 1)
  const [library, openLibrary] = useState<Shelf>()
  const [captionText, setCaptionText] = useState('')
  const [exporting, showExport] = useState(false),
    [code, editCode] = useState(''),
    [error, setError] = useState('')
  const ownAudio = library === 'sounds' ? file.in().filter((i): i is Media => i.type === 'media' && String(i.mime).startsWith('audio/')) : []
  const stage = useRef<HTMLDivElement>(null),
    audio = useRef<AudioContext | undefined>(undefined)
  const play = useCallback(
    (direction: number) => {
      if (!direction) setFrame(transport.frame)
      setPlaying(direction)
    },
    [transport],
  )
  const fail = useCallback(
    (s: string) => {
      setError(s)
      if (s) play(0)
    },
    [play],
  )
  const frame = clamp(raw, Math.max(0, total - 1))
  const cut =
    cuts
      .slice()
      .reverse()
      .find((c) => c.start <= frame) ?? cuts[0]
  useEffect(() => {
    if (playing || solo || file.readOnly) return
    keepView(file.id, { frame, zoom })
    if (cut) keepPart(file.id, cut.scene.id)
  }, [file, frame, zoom, playing, solo, cut?.scene.id])
  // What is selected and can be seen now. Layers count together when they are in one place.
  const here = (id: string) => {
    const i = file.get(id) as Layer | undefined
    if (!i) return
    if (i.in ? above(file, i).at(-1)?.id === cut?.scene.id : i.type !== 'scene' || i.id === cut?.scene.id) return i
  }
  const first = here(selected[0] ?? ''),
    several = first?.in ? selected.map(here).filter((i): i is Layer => !!i && i.in === first.in) : []
  const many = several.length > 1 ? several : []
  const item = (first ?? cut?.scene ?? film) as Layer
  const { base, room } = timeOf(file, item, cut, total)
  const fps = film.fps
  const source = useItem<Layer>(file, code)
  const seek = (f: number) => {
    play(0)
    setFrame(clamp(Math.round(f), total - 1))
  }
  const root = useRef<HTMLDivElement>(null)
  useHand(file, motionHand(file, () => root.current, cuts, cut?.scene.id, !!playing, seek))
  function choose(id: string, more = false) {
    const parent = file.get(id)?.in
    if (more && parent && parent === first?.in) {
      const ids = several.map((l) => l.id)
      select(ids.includes(id) ? (ids.length > 1 ? ids.filter((o) => o !== id) : ids) : [...ids, id])
    } else select([id])
    if (id !== code) editCode('')
  }
  function open(scene: string) {
    play(0)
    alone(scene)
    setFrame(scene ? 0 : (arrange(file.in(), () => []).cuts.find((c) => c.scene.id === solo)?.start ?? 0))
    choose(scene || film.id)
  }
  useLayoutEffect(() => {
    if (!playing) transport.move(frame)
    return transport.on((n) => {
      if (time.current) time.current.textContent = clock(n, fps)
    })
  }, [frame, fps, playing, transport])
  const start = (direction: number) => {
    if (direction && p.audio.length) {
      audio.current ??= new AudioContext()
      void audio.current.resume()
    }
    play(direction)
  }
  useEffect(
    () => () => {
      void audio.current?.close()
    },
    [],
  )
  const sounds = JSON.stringify(p.audio),
    latest = useRef(p)
  latest.current = p
  useEffect(() => {
    if (!playing) return
    const p = latest.current
    const from = playing > 0 && transport.frame === total - 1 ? 0 : playing < 0 && !transport.frame ? total - 1 : transport.frame
    let at = performance.now()
    let current = active(p, from).at(-1)
    let raf = 0,
      stop = false,
      node: AudioBufferSourceNode | undefined
    function tick(now: number) {
      const n = from + Math.round((Math.max(0, now - at) * fps * speed) / 1000) * playing
      if (!loop && (n >= total || n < 0)) {
        transport.move(clamp(n, total - 1))
        play(0)
        return
      }
      const f = ((n % total) + total) % total
      transport.move(f)
      if (!current || f < current.start || f >= current.end - current.overlap) {
        current = active(latest.current, f).at(-1)
        setFrame(f)
      }
      raf = requestAnimationFrame(tick)
    }
    async function begin() {
      const ctx = audio.current
      if (playing > 0 && p.audio.length && ctx) {
        try {
          const buffer = await mix(file, p)
          if (stop) return
          if (buffer) {
            node = ctx.createBufferSource()
            node.buffer = buffer
            node.loop = loop
            node.playbackRate.value = speed
            node.connect(ctx.destination)
            node.start(0, from / fps)
          }
        } catch (e) {
          if (!stop) handleError(e)
        }
      }
      if (stop) return
      at = performance.now()
      raf = requestAnimationFrame(tick)
    }
    void begin()
    return () => {
      stop = true
      cancelAnimationFrame(raf)
      node?.stop()
    }
  }, [playing, speed, loop, total, fps, file, sounds, transport, play])
  const lastPart = useRef(part)
  useEffect(() => {
    if (lastPart.current === part) return
    lastPart.current = part
    if (part && file.get(part)?.hidden) return open(part)
    const c = arrange(file.in(), () => []).cuts.find((c) => c.scene.id === part)
    if (c && solo && c.scene.id !== solo) alone('')
    if (c) seek(c.start + Math.floor(c.scene.length / 2))
  }, [part])
  async function addPreset(id: string, leave: boolean, destination?: string, at = transport.frame) {
    const { motionEntry, applyMotion, rememberMotion } = await import('./library')
    const entry = motionEntry(id), target = destination ? file.get(destination) : item
    if (!entry || file.readOnly) return
    let scene = target
    while (scene?.in && scene.type !== 'scene') scene = file.get(scene.in)
    const place = (destination || ['transition', 'effect', 'text'].includes(entry.type) || (entry.type === 'caption' && target?.type === 'caption')) && scene?.type === 'scene' ? cuts.find((c) => c.scene.id === scene.id) : active(p, at).at(-1) ?? cut
    if (!place) throw Error('Choose a scene.')
    const layer = (entry.type === 'effect' || entry.type === 'text' || (entry.type === 'caption' && target?.type === 'caption')) ? target?.id : undefined
    const made = applyMotion(file.items, entry, { scene:place.scene.id, layer, leave, brand, startFrame:clamp(at-place.start,place.scene.length-1) })
    if (!made.length) return
    file.edit(made, 'Added ' + entry.title)
    rememberMotion(entry.id)
    choose(made[0].id)
    play(0)
  }
  function usePreset(entry: MotionEntry, leave: boolean) {
    if (!cut) return false
    if (entry.type==='effect' && !item.in) {toast.show('Choose a layer.');return false}
    if (entry.type==='text' && item.type!=='text' && item.type!=='caption') {toast.show('Choose a text or caption layer.');return false}
    void addPreset(entry.id,leave).catch(handleError)
    return true
  }
  const presetMime = 'application/x-hyperflow-motion-preset'
  const graphicMime = 'application/x-hyperflow-motion-graphic'
  function dropPreset(event: DragEvent) {
    const data = event.dataTransfer.getData(presetMime)
    const graphic = event.dataTransfer.getData(graphicMime)
    if ((!data && !graphic) || file.readOnly) return
    event.preventDefault()
    const to = (event.target as HTMLElement).closest<HTMLElement>('.motion-block')
    const rail=(event.target as HTMLElement).closest<HTMLElement>('.motion-rail')
    const ticks=rail?.querySelector<HTMLElement>('.motion-ticks')
    const scale = Number(ticks?.dataset.frameWidth)
    const at = scale > 0 && ticks
      ? clamp(Math.round((event.clientX - ticks.getBoundingClientRect().left) / scale), total - 1)
      : transport.frame
    if (graphic) {
      const { asset, version } = JSON.parse(graphic) as { asset: Asset; version: string }
      if (asset.type !== 'graphic' || !/^graphics\/[a-z0-9-]+\.svg$/.test(asset.file)) return
      let target = to?.dataset.id ? file.get(to.dataset.id) : undefined
      while (target?.in && target.type !== 'scene') target = file.get(target.in)
      const where = cuts.find((c) => c.scene.id === target?.id) ?? active(p, at).at(-1) ?? cut
      if (!where) return
      void import('../../library/assets').then(async ({ libraryFile }) => {
        await addFile(await libraryFile(asset, version), asset, where, at)
        openLibrary(undefined)
      }).catch(handleError)
      return
    }
    const { id, leave } = JSON.parse(data) as { id: string; leave: boolean }
    void addPreset(id, leave, to?.dataset.id, at).catch(handleError)
  }
  async function importCaptions(f: File) {
    const { readCaptions, putCaptions } = await import('./captions')
    const cues=readCaptions(await f.text()), made=putCaptions(cues,cuts,film,'subtitles')
    if(!made.length) throw Error('No captions fall inside this video.')
    file.edit(made,'Imported captions')
    choose(made[0].id)
  }
  async function exportCaptions(format: 'srt'|'vtt') {
    const { writeCaptions } = await import('./captions')
    const cues=cuts.flatMap((c)=>c.layers.filter((l)=>l.type==='caption').map((l)=>{
      const start=(l.start??0)+c.start
      return {start:start/fps,end:(start+span(l,c.scene.length))/fps,text:l.runs?.map((r)=>r.text).join('')??''}
    })).filter((c)=>c.text)
    if(!cues.length) throw Error('Add a caption first.')
    download(writeCaptions(cues,format),'Captions.'+format,'text/plain')
  }
  async function spreadWords(text:string) {
    const { spreadCaptions, putCaptions } = await import('./captions')
    const start=item.type==='audio'?(item.start??0):transport.frame
    const length=item.type==='audio'?span(item,total):(cut?.end??total)-start
    const end=Math.min(total,start+length)
    const made=putCaptions(spreadCaptions(text,start/fps,end/fps,6),cuts,film,'karaoke')
    if(!made.length) throw Error('Enter caption text.')
    file.edit(made,'Spread captions')
    choose(made[0].id)
  }
  function joinCaptions() {
    const captions = selected.map((id)=>file.get(id) as Layer|undefined).filter((l):l is Layer=>l?.type==='caption')
      .sort((a,b)=>(a.start??0)-(b.start??0))
    const first=captions[0]
    if(captions.length<2 || !cut || captions.some((l)=>l.in!==first.in)) return toast.show('Choose two captions in one scene.')
    const last=Math.max(...captions.map((l)=>(l.start??0)+span(l,cut.scene.length)))
    const runs=captions.flatMap((l,i)=>[...(i?[{text:' '}]:[]),...(l.runs??[])])
    file.edit([{id:first.id,set:{runs,length:last-(first.start??0)}},...captions.slice(1).map((l)=>({id:l.id,drop:true as const}))],'Joined captions')
    choose(first.id)
  }
  function addScene(name: string) {
    const made = starter(name, film, slot(p.scenes), brand)
    file.edit(made.map(edit), 'Added scene')
    alone('')
    choose(made[0].id)
    play(0)
    const c = arrange(file.in(), () => []).cuts.find((c) => c.scene.id === made[0].id)
    setFrame((c?.start ?? 0) + fps)
  }
  // The first choice takes the place of the empty scene a film starts with.
  function begin(name: string) {
    const made = starter(name, film, slot(p.scenes), brand)
    file.edit([...p.scenes.map((s) => ({ id: s.id, drop: true as const })), ...made.map(edit)], 'Started with ' + name.toLowerCase())
    choose(made[0].id)
    setFrame(fps)
  }
  function insert(type: string, extra: Record<string, unknown> = {}, prior: Edit[] = []) {
    if (file.readOnly || !cut) return
    if (solo && (type === 'marker' || type === 'audio')) return toast.show('Sound and markers belong to the whole video. Go back to it first.')
    const id = newId(),
      audio = type === 'audio',
      root = audio || type === 'marker'
    const data = { type, at: slot(root ? file.in() : file.in(cut.scene.id)), ...(!root && { in: cut.scene.id }), ...extra }
    file.edit([...prior, { id, data }], 'Added ' + type)
    choose(id)
    play(0)
    if (type === 'code') editCode(id)
  }
  async function addFile(f: File, asset?: Asset, where?: typeof cut, at = transport.frame) {
    if (f.type.startsWith('image/')) {
      const picture = await file.upload(f)
      const bitmap = asset ? undefined : await createImageBitmap(f).catch(() => undefined)
      const width = asset?.width ?? bitmap?.width ?? film.w,
        height = asset?.height ?? bitmap?.height ?? film.h,
        scale = bitmap || asset ? Math.min((film.w * 0.75) / width, (film.h * 0.75) / height) : 1
      const w = width * scale,
        h = height * scale
      bitmap?.close()
      const pos = where ?? (asset ? active(p, at).at(-1) ?? cut : cut)
      const place = pos && asset ? { in: pos.scene.id, at: slot(file.in(pos.scene.id)), start: clamp(at - pos.start, pos.scene.length - 1) } : {}
      insert('picture', { ...place, picture, ...(asset && { name: asset.title }), w, h, x: (film.w - w) / 2, y: (film.h - h) / 2 })
    } else {
      const used = [...file.items.values()].reduce((n, i) => n + (i.type === 'chunk' ? String(i.bytes).length : JSON.stringify(i).length), 0)
      if (used + (f.size * 4) / 3 > 39000000) throw Error('This clip would exceed the workspace file limit.')
      const m = await importMedia(f, asset?.title)
      if (f.type.startsWith('audio/')) addAudio(m, m.edits, asset?.type === 'music' ? 'music' : undefined)
      else insert('video', {
        name: m.name,
        media: m.id,
        start: 0,
        length: Math.min(cut!.scene.length, Math.max(1, Math.round(m.seconds * fps))),
      }, m.edits)
    }
  }
  function addAudio(m: { id: string; seconds: number; name?: string }, prior: Edit[] = [], role?: 'music') {
    const start = transport.frame
    insert('audio', {
      name: m.name,
      media: m.id,
      ...(role && { role }),
      start,
      length: Math.min(total - start, Math.max(1, Math.round(m.seconds * fps))),
    }, prior)
    seek(start)
  }
  function add(type: string, text?: string) {
    if (file.readOnly || !cut) return
    const w = film.w,
      h = film.h
    if (type === 'audio') return openLibrary('sounds')
    if (type === 'graphics') return openLibrary('graphics')
    if (type === 'picture' || type === 'video') {
      pickFile(type === 'picture' ? 'image/*' : 'video/*', addFile)
      return
    }
    if (type === 'pieces') {
      pieceInto(file, { part: cut.scene.id, start: Math.max(0, transport.frame - cut.start) }, select)
      return
    }
    if (type === 'living') {
      partPicker.open({ file, where: { part: cut?.scene.id }, done: (id) => select([id]) })
      return
    }
    if (type === 'code') {
      insert(type, codeLayer)
      return
    }
    if (type === 'adjust') {
      insert(type, { name: 'Adjustment' })
      return
    }
    if (type === 'nest') {
      const scene = p.scenes.find((s) => !shows(file, s.id, cut!.scene.id))
      if (!scene) toast.show('Add another scene first. This layer shows a scene inside this one.')
      else insert(type, { name: scene.name, scene: scene.id, x: w * 0.25, y: h * 0.25, w: w * 0.5, h: h * 0.5 })
      return
    }
    if (type === 'shape' || type === 'chart') {
      insert(type, {
        x: w * 0.33,
        y: h * 0.25,
        w: w * 0.34,
        h: h * 0.5,
        color: brand?.colors[0]?.value ?? '#4175ce',
        ...(type === 'chart' ? { data: [15, 27, 22, 49, 61] } : { radius: 18 }),
      })
      return
    }
    const caption = type === 'caption'
    insert(type, {
      x: w * 0.08,
      y: h * (caption ? 0.79 : 0.4),
      w: w * 0.84,
      h: h * (caption ? 0.13 : 0.22),
      size: Math.max(1, Math.round(Math.min(w, h) * (caption ? 0.05 : 0.09))),
      align: 'center',
      font: brand?.heading ?? 'Arial',
      runs: [{ text: text ?? (caption ? 'Caption' : 'Title'), ...(caption && { color: '#ffffff', mark: '#171717' }) }],
    })
  }
  function remove() {
    if (item.type === 'film' || file.readOnly || (selected.length && !first)) return
    file.edit(removal(file, many.length ? many.map((l) => l.id) : [item.id]), 'Deleted ' + (many.length ? 'layers' : item.type))
    if (item.id === solo) alone('')
    choose(film.id)
    play(0)
  }
  function join() {
    if (file.readOnly || !item.in) return
    const made = group(file, many.length ? many.map((l) => l.id) : [item.id], film, base, transport.frame)
    if (!made) return
    file.edit(made.edits, 'Grouped layers')
    choose(made.id)
  }
  function split() {
    if (file.readOnly || item.type !== 'group') return
    const inside = file.in(item.id).map((l) => l.id),
      { edits, lost } = ungroup(file, item, film, base, transport.frame)
    file.edit(edits, 'Ungrouped layers')
    select(inside.length ? inside : [film.id])
    if (lost) toast.show('The effects, masks and keys of the group are gone. Undo brings them back.')
  }
  function trim(k: string) {
    if (!cut || file.readOnly || (!item.in && item.type !== 'audio')) return
    const start = item.start ?? 0,
      len = span(item, room)
    const t = transport.frame - base - start + (k === 'o' ? 1 : 0)
    if (t <= 0 || t >= len) return
    const rest = { start: start + t, length: len - t, ...(item.type === 'audio' ? { trim: (item.trim ?? 0) + Math.round(t * (item.speed ?? 1)) } : { offset: (item.offset ?? 0) + t }) }
    let second: Record<string, unknown> = rest
    let first: Record<string, unknown> = { length:t }
    if(k==='s' && item.type==='caption' && item.runs?.length) {
      const text=item.runs.map((r)=>r.text).join(''), words=text.match(/\S+\s*/g)??[]
      const at=Math.max(1,Math.min(words.length-1,Math.round(words.length*t/len)))
      if(words.length>1) {
        const before=words.slice(0,at).join('').length
        let offset=0
        const chop=(start:number,end:number)=>{offset=0;return item.runs!.flatMap((r)=>{
          const value=r.text.slice(Math.max(0,start-offset),Math.max(0,end-offset))
          offset+=r.text.length
          return value?[{...r,text:value}]:[]
        })}
        first={...first,runs:chop(0,before)}
        second = { ...rest, ...{ runs: chop(before, text.length), offset: 0 } }
      }
    }
    const edits: Edit[] = [{ id: item.id, set: k === 'i' ? rest : first }]
    if (k === 's') {
      const list = file.in(item.in),
        at = slot(list, list.findIndex((i) => i.id === item.id) + 1)
      edits.push(...copyOf(file, item, { ...second, at }))
    }
    file.edit(edits, k === 's' ? 'Split clip' : 'Trimmed clip')
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (typing(e) || e.defaultPrevented || e.altKey || exporting || document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      if (e.ctrlKey || e.metaKey) {
        if (k !== 'g') return
        e.preventDefault()
        return e.shiftKey ? split() : join()
      }
      if (k === ' ') start(playing ? 0 : 1)
      else if (k === 'j' || k === 'k' || k === 'l') start(k === 'j' ? -1 : k === 'l' ? 1 : 0)
      else if (k === 'arrowleft' || k === 'arrowright') seek(transport.frame + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? fps : 1))
      else if (k === 'arrowup' || k === 'arrowdown') seek(k === 'arrowup' ? (cut?.start ?? 0) : (cut?.end ?? total - 1))
      else if (['s', 'i', 'o'].includes(k)) trim(k)
      else if (k === 'delete' || k === 'backspace') {
        if (selected.length) remove()
      } else if (k === 'escape' && item.in) choose(item.in)
      else if (k === 'm') insert('marker', { name: 'Marker', start: transport.frame })
      else return
      e.preventDefault()
    }
    const mime = 'application/x-hyperflow-motion'
    const paste = (e: ClipboardEvent) => {
      if (typing(e) || !e.clipboardData || file.readOnly) return
      const f = e.clipboardData.files[0],
        text = e.clipboardData.getData('text/plain')
      const [from, id] = e.clipboardData.getData(mime).split('/')
      const layer = from === file.id && file.get(id)
      if (layer && ((layer.in && layers.includes(layer.type)) || layer.type === 'audio')) {
        if (solo && layer.type === 'audio') return
        const root = !layer.in,
          made = copyOf(file, layer, { in: root ? undefined : cut?.scene.id, at: slot(root ? file.in() : file.in(cut?.scene.id)) })
        if (!root && !cut) return
        file.edit(made, 'Added ' + layer.type)
        choose(made[0].id)
      } else if (f) void addFile(f).catch(handleError)
      else if (text) add('text', text.slice(0, 100000))
      e.preventDefault()
    }
    const copy = (e: ClipboardEvent) => {
      if (typing(e) || (!item.in && item.type !== 'audio') || window.getSelection()?.toString()) return
      e.clipboardData?.setData(mime, file.id + '/' + item.id)
      e.clipboardData?.setData('text/plain', item.runs?.map((r) => r.text).join('') ?? nameOf(item))
      e.preventDefault()
    }
    window.addEventListener('keydown', keys)
    window.addEventListener('paste', paste)
    window.addEventListener('copy', copy)
    return () => {
      window.removeEventListener('keydown', keys)
      window.removeEventListener('paste', paste)
      window.removeEventListener('copy', copy)
    }
  })
  function openZip() {
    pickFile(accepts('motion'), async (f) => {
      const { formats } = await import('./files')
      if (!window.confirm('Replace this video with ' + f.name + '? You can undo this step.')) return
      const result = await formats[0].read!(new Uint8Array(await f.arrayBuffer()), {
        name: f.name,
        keep: (b) => file.upload(new Blob([b as BlobPart], { type: b[0] === 60 ? 'image/svg+xml' : 'image/png' })),
      })
      const ids = new Set(result.items.map((i) => i.id))
      const edits: Edit[] = [...file.items.values()]
        .filter((i) => !ids.has(i.id) && !['suggestion', 'comment'].includes(i.type) && (!i.in || ids.has(i.in)))
        .map((i) => ({ id: i.id, drop: true }))
      file.edit([...edits, ...result.items.map(edit)], 'Opened Motion project')
      alone('')
      choose('')
      seek(0)
      if (result.notes.length) toast.show(result.notes.join(' '))
    })
  }
  const sceneMenu = (
    <Menu
      label="Add scene"
      button={(open) => (
        <Button className="w-main" tip="Add scene" onClick={open}>
          <Plus />
          Scene
          <ChevronDown />
        </Button>
      )}
      options={choices(templates)}
      pick={addScene}
    />
  )
  return (
    <>
      <Top>
        <Button
          tip="Export video"
          disabled={!p.scenes.some((s) => !s.hidden)}
          onClick={() => {
            if (solo) open('')
            else play(0)
            showExport(true)
          }}
        >
          <Download />
          <span>Export</span>
        </Button>
      </Top>
      <div className="motion-studio" ref={root} onDrop={dropPreset} onDragOver={(e)=>{if(e.dataTransfer.types.some((type) => type === presetMime || type === graphicMime)){e.preventDefault();e.dataTransfer.dropEffect='copy'}}}>
        <div className="motion-bar w-block">
          {!file.readOnly && (
            <>
              {solo ? (
                <Button tip="Back to the video" onClick={() => open('')}>
                  <ArrowLeft />
                  Back to the video
                </Button>
              ) : (
                sceneMenu
              )}
              <Menu
                label="Add layer"
                button={(open) => (
                  <Button disabled={!cut} tip="Add layer" onClick={open}>
                    <Plus />
                    Layer
                    <ChevronDown />
                  </Button>
                )}
                options={[
                  { value: 'graphics', label: 'Graphics…' },
                  pieceChoice,
                  ...choices(layers.filter((k) => k !== 'group').concat(solo ? [] : 'audio')).map((o) => {
                    const Icon = icons[o.value] ?? Captions
                    return { ...o, label: { living: 'From a file…', adjust: 'Adjustment', nest: 'Scene' }[o.value] ?? o.label, icon: <Icon /> }
                  }),
                ]}
                pick={add}
              />
              <span className="motion-wide">
                <Button tip="Add text" onClick={() => add('text')} disabled={!cut}>
                  Text
                </Button>
                <Button tip="Add code" onClick={() => add('code')} disabled={!cut}>
                  <CodeXml />
                  Code
                </Button>
                {!solo && (
                  <Button tip="Add audio" onClick={() => add('audio')} disabled={!cut}>
                    <Music />
                  </Button>
                )}
              </span>
              <Button tip="Motion library" aria-expanded={!!library} onClick={()=>openLibrary(library?undefined:'block')}>Library</Button>
              <Button tip="Open Motion project" onClick={openZip}>
                <Upload />
              </Button>
            </>
          )}
          <Button tip="Video settings" on={item.type === 'film'} onClick={() => choose(film.id)}>
            <Film />
            <span className="motion-wide">
              {film.w} × {film.h}
            </span>
          </Button>
        </div>
        <div className="motion-screen" ref={stage}>
          <Stage
            transport={transport}
            file={file}
            p={p}
            frame={frame}
            item={item}
            chosen={many.length ? many : [item]}
            select={choose}
            playing={!!playing}
            source={source?.type === 'code' ? source : undefined}
            error={error}
            fail={fail}
            close={() => editCode('')}
          />
          {!file.readOnly && p.scenes.length === 1 && !file.in(p.scenes[0].id).length && !p.audio.length && (
            <div className="motion-start" role="group" aria-label="Start with">
              {starts.map(([name, Icon]) => (
                <Button tip={'Start with ' + name.toLowerCase()} key={name} onClick={() => begin(name)}>
                  <Icon />
                  {name}
                </Button>
              ))}
            </div>
          )}
          <div className="motion-transport">
            <time>
              <span ref={time}>{clock(frame, fps)}</span> <small>/ {clock(total, fps)}</small>
            </time>
            <div className="motion-inline">
              <Button tip="Previous frame" onClick={() => seek(transport.frame - 1)}>
                <SkipBack />
              </Button>
              <Button tip={playing ? 'Pause' : 'Play'} keys="Space" disabled={!total} onClick={() => start(playing ? 0 : 1)}>
                {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
              </Button>
              <Button tip="Next frame" onClick={() => seek(transport.frame + 1)}>
                <SkipForward />
              </Button>
              <Button tip="Loop" on={loop} onClick={() => repeat(!loop)}>
                <Repeat />
              </Button>
            </div>
            <div className="motion-inline">
              <Select
                bare
                label="Speed"
                options={[0.25, 0.5, 1, 1.5, 2].map((s) => ({ label: s + '×', value: String(s) }))}
                value={String(speed)}
                set={(s) => rate(+s)}
              />
              <Button tip="Full screen" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen())}>
                <Maximize />
              </Button>
            </div>
          </div>
        </div>
        <div className="motion-line w-block">
          <div className="motion-bar motion-tools">
            <strong>Timeline</strong>
            <Undo file={file} />
            <Button tip="Split clip" keys="S" disabled={!item.in && item.type !== 'audio'} onClick={() => trim('s')}>
              <Scissors />
            </Button>
            <Button tip="Group layers" keys="Ctrl G" disabled={!item.in} onClick={join}>
              <Group />
            </Button>
            <Button tip="Add marker" keys="M" disabled={!!solo || !cut || file.readOnly} onClick={() => insert('marker', { name: 'Marker', start: transport.frame })}>
              <Flag />
            </Button>
            <div className="motion-grow" />
            <Button tip="Zoom out" onClick={() => magnify(Math.max(1, zoom / 1.5))}>
              <ZoomOut />
            </Button>
            <input aria-label="Timeline zoom" type="range" min="1" max="16" step=".1" value={zoom} onChange={(e) => magnify(+e.target.value)} />
            <Button tip="Zoom in" onClick={() => magnify(Math.min(16, zoom * 1.5))}>
              <ZoomIn />
            </Button>
          </div>
          <Tracks
            transport={transport}
            file={file}
            p={p}
            cut={cut}
            frame={frame}
            ids={many.length ? many.map((l) => l.id) : [item.id]}
            select={choose}
            seek={seek}
            zoom={zoom}
          />
        </div>
      </div>
      {!file.readOnly && many.length > 0 && (
        <Props>
          <Section
            title={many.length + ' layers'}
            action={
              <Button tip="Delete selection" onClick={remove}>
                <Trash2 />
              </Button>
            }
          >
            <small>Drag one on the stage to move them together.</small>
            <Button onClick={join}>
              <Group />
              Group
            </Button>
          </Section>
        </Props>
      )}
      {!file.readOnly && !many.length && (
        <Inspector
          {...props}
          key={item.id}
          p={p}
          item={item}
          cut={cut}
          base={base}
          room={room}
          ungroup={split}
          open={open}
          frame={frame}
          code={() => editCode(code ? '' : item.id)}
          remove={remove}
          seek={seek}
        />
      )}
      {library && (
        <Suspense fallback={null}><MotionLibrary shelf={library} change={openLibrary} close={() => openLibrary(undefined)} add={addFile} apply={usePreset}>
          {library === 'sounds' && <div className="lib-filter">
            <Button onClick={() => {
              openLibrary(undefined)
              pickFile('audio/*', addFile)
            }}>Choose an audio file</Button>
            {!!ownAudio.length && <Menu label="Audio in this video" button={(open) => <Button onClick={open}>Audio in this video <ChevronDown /></Button>} options={ownAudio.map((item) => ({ value: item.id, label: item.name || 'Audio' }))} pick={(id) => {
              const item = ownAudio.find((v) => v.id === id)
              if (item) addAudio(item)
              openLibrary(undefined)
            }} />}
          </div>}
                  {library === 'caption' && <div className="motion-library-filter">
            <Button onClick={()=>pickFile('.srt,.vtt',importCaptions)}>Import SRT or VTT</Button>
            <Button onClick={()=>void exportCaptions('srt').catch(handleError)}>SRT</Button>
            <Button onClick={()=>void exportCaptions('vtt').catch(handleError)}>VTT</Button>
            <Button onClick={joinCaptions}>Join captions</Button>
            <input aria-label="Caption text" value={captionText} onChange={(e)=>setCaptionText(e.target.value)} />
            <Button onClick={()=>void spreadWords(captionText).catch(handleError)}>Spread text</Button>
          </div>}
        </MotionLibrary></Suspense>
      )}
      {exporting && <Export file={file} p={p} frame={frame} close={() => showExport(false)} />}
    </>
  )
}

// The film as it is now. It is made again only when something it is made of changes.
function useProject(file: WorkFile, solo: string): Project {
  const kept = useRef<{ file: WorkFile; solo: string; items: Item[]; p: Project }>(undefined)
  const on = useCallback((call: () => void) => file.on('*', call), [file])
  return useSyncExternalStore(on, () => {
    const items: Item[] = []
    for (const i of file.items.values()) if (!apart.has(i.type)) items.push(i)
    const old = kept.current
    if (!old || old.file !== file || old.solo !== solo || old.items.length !== items.length || items.some((i, k) => i !== old.items[k]))
      kept.current = { file, solo, items, p: arrange(file.in(), (id) => file.in(id), solo) }
    return kept.current!.p
  })
}
const MotionLibrary = lazy(() => import('./library-panel'))
const apart = new Set(['media', 'chunk', 'comment', 'suggestion'])
