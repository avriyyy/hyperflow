import { useEffect, useState, useRef, type PointerEvent } from 'react'
import {
  AudioLines,
  ChartColumn,
  ChevronDown,
  Clapperboard,
  CodeXml,
  Diamond,
  Frame,
  Group,
  Image,
  Shapes,
  SlidersHorizontal,
  Type,
  Video,
} from 'lucide-react'
import type { WorkFile } from '../../work/file'
import { slot } from '../../work/model'
import { arrange, clamp, nameOf, span, type Cut, type Project } from './timeline'
import { above } from './groups'
import type { Layer } from './schema'
import type { Transport } from './transport'
import { sound } from './media'

export function drag(e: PointerEvent, move: (x: number, y: number) => void, end?: () => void) {
  const { clientX: x, clientY: y, currentTarget: el, pointerId } = e
  e.preventDefault()
  e.stopPropagation()
  el.setPointerCapture(pointerId)
  const update = (event: Event) => {
    const p = event as globalThis.PointerEvent
    if (p.pointerId !== pointerId) return
    move(p.clientX - x, p.clientY - y)
  }
  const stop = (event: Event) => {
    if ((event as globalThis.PointerEvent).pointerId !== pointerId) return
    el.removeEventListener('pointermove', update)
    el.removeEventListener('lostpointercapture', stop)
    end?.()
  }
  el.addEventListener('pointermove', update)
  el.addEventListener('lostpointercapture', stop)
}
export const icons: Record<string, typeof Type> = {
  text: Type,
  caption: Type,
  shape: Shapes,
  scene: Clapperboard,
  picture: Image,
  living: Image,
  code: CodeXml,
  audio: AudioLines,
  chart: ChartColumn,
  video: Video,
  group: Group,
  adjust: SlidersHorizontal,
  nest: Frame,
}
function Wave({ file, l, length, fps }: { file: WorkFile; l: Layer; length: number; fps: number }) {
  const [d, path] = useState('')
  useEffect(() => {
    let done = false
    void sound(file, l.media!)
      .then((buffer) => {
        const a = buffer.getChannelData(0),
          step = (buffer.sampleRate * length) / (fps * 512),
          start = (buffer.sampleRate * (l.trim ?? 0)) / fps
        let wave = ''
        for (let i = 0; i < 512; i++) {
          let peak = 0
          for (let k = 0; k < step; k += Math.max(1, Math.floor(step / 60))) peak = Math.max(peak, Math.abs(a[Math.floor(start + i * step + k)] ?? 0))
          const h = Math.round(peak * 12)
          wave += 'M' + i + ' ' + (12 - h) + 'v' + 2 * h
        }
        if (!done) path(wave)
      })
      .catch(() => {})
    return () => {
      done = true
    }
  }, [file, l.media, l.trim, length, fps])
  return (
    <svg className="motion-wave" viewBox="0 0 512 24" preserveAspectRatio="none">
      <path d={d} stroke="currentColor" />
    </svg>
  )
}
type TracksProps = {
  transport: Transport
  file: WorkFile
  p: Project
  cut?: Cut
  zoom: number
  frame: number
  ids: string[]
  seek: (f: number) => void
  select: (id: string, more?: boolean) => void
}
export function Tracks({ transport, file, p, cut, zoom, frame, ids, seek, select }: TracksProps) {
  const ref = useRef<HTMLDivElement>(null),
    [width, resize] = useState(800)
  const {
    film: { fps },
    total,
    cuts,
    markers,
  } = p
  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => resize(entry.contentRect.width))
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  const label = width < 560 ? 84 : 142
  const scale = (Math.max(1, width - label - 24) * zoom) / Math.max(1, total)
  const time = (n: number) => n * scale
  const head = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      transport.on((n) => {
        if (!head.current || !ref.current) return
        const left = label + n * scale
        head.current.style.left = left + 'px'
        const scroller = ref.current
        if (left > scroller.scrollLeft + width - 6 || left < scroller.scrollLeft) scroller.scrollLeft = left - label
      }),
    [transport, label, scale, width],
  )
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 3600, 7200, 86400].find((s) => s * fps * scale >= 68) ?? 86400
  const snaps = [
    0,
    frame,
    total,
    ...markers.map((i) => i.start!),
    ...cuts.flatMap((c) => [c.start, c.end]),
    ...(cut?.layers.flatMap((l) => [cut.start + (l.start ?? 0), cut.start + (l.start ?? 0) + span(l, cut.scene.length)]) ?? []),
  ]
  function scrub(e: PointerEvent) {
    const at = (e.clientX - e.currentTarget.getBoundingClientRect().left) / scale
    seek(Math.round(at))
    drag(e, (x) => seek(Math.round(at + x / scale)))
  }
  function block(l: Layer, base: number, max: number) {
    const scene = l.type === 'scene',
      start = l.start ?? 0,
      len = span(l, max)
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary) return
      if (file.readOnly) return choose(e.shiftKey)
      const edge = (e.target as HTMLElement).dataset.edge
      const target = e.currentTarget as HTMLButtonElement
      let edits: Record<string, unknown> | undefined
      const snap = (value: number) => {
        const closest = snaps.reduce((a, b) => (Math.abs(a - value) < Math.abs(b - value) ? a : b))
        return !e.altKey && Math.abs(closest - value) * scale <= 6 ? closest : Math.round(value)
      }
      drag(
        e,
        (x) => {
          if (Math.abs(x) < 2) return
          const delta = x / scale
          if (scene && !edge) {
            target.style.translate = x + 'px'
            return
          }
          const a = edge === 'right' ? start : clamp(snap(base + start + delta) - base, edge === 'left' ? start + len - 1 : Math.max(0, max - len))
          const b =
            edge === 'left'
              ? start + len
              : edge === 'right'
                ? clamp(snap(base + start + len + delta) - base, scene ? 10000000 : max, start + 1)
                : a + len
          edits = scene ? { length: b } : { start: a, length: b - a }
          if (edge === 'left') {
            if (l.type === 'audio') edits.trim = Math.max(0, (l.trim ?? 0) + a - start)
            else edits.offset = Math.max(0, (l.offset ?? 0) + a - start)
          }
          target.style.left = time(base + a) + 'px'
          target.style.width = time(b - a) + 'px'
        },
        () => {
          if (target.style.translate) {
            const middle = base + len / 2 + parseFloat(target.style.translate) / scale
            target.style.translate = ''
            const others = cuts.filter((c) => c.scene.id !== l.id)
            edits = {
              at: slot(
                others.map((c) => c.scene),
                others.filter((c) => c.start + c.scene.length / 2 < middle).length,
              ),
            }
          }
          if (edits) {
            file.edit([{ id: l.id, set: edits }], edge ? 'Trimmed ' + l.type : 'Moved ' + l.type)
            select(l.id)
            if (scene) {
              const after = arrange(file.in(), () => []).cuts.find((c) => c.scene.id === l.id)
              if (after) seek(after.start + Math.floor(after.scene.length / 2))
            }
          } else choose(e.shiftKey)
        },
      )
    }
    function choose(more = false) {
      if (scene || frame < base + start || frame >= base + start + len) seek(base + start + Math.floor(len / 2))
      select(l.id, more)
    }
    return (
      <button
        key={l.id}
        className="motion-block"
        data-id={l.id}
        data-type={l.type}
        aria-label={'Select ' + nameOf(l)}
        aria-pressed={ids.includes(l.id)}
        style={{ left: time(base + start), width: Math.max(3, time(len)) }}
        onClick={(e) => {
          if (!e.detail) choose(e.shiftKey)
        }}
        onPointerDown={down}
      >
        {l.type === 'audio' && <Wave file={file} l={l} length={len} fps={fps} />}
        {!scene && <i data-edge="left" />}
        <span>{nameOf(l)}</span>
        {scene && <small>{+(len / fps).toFixed(2)}s</small>}
        {[...new Set([l, ...(l.effects ?? [])].flatMap((o) => Object.values(o.keys ?? {}).flatMap((points) => points.map((pt) => pt.frame))))].map(
          (f) => (
            <Diamond key={f} style={{ left: time(f - (l.offset ?? 0)) }} />
          ),
        )}
        <i data-edge="right" />
      </button>
    )
  }
  // Groups open by hand, or because what is selected lies in them.
  const [folded, fold] = useState<Record<string, boolean>>({}),
    around = new Set(ids.flatMap((id) => above(file, file.get(id)).map((g) => g.id)))
  type Lane = { l: Layer; base: number; room: number; deep: number; shown?: boolean; next?: Layer[] }
  const rows = (list: Layer[], base: number, room: number, deep: number): Lane[] =>
    list
      .slice()
      .reverse()
      .flatMap((l) => {
        if (l.type !== 'group') return [{ l, base, room, deep }]
        const shown = folded[l.id] ?? around.has(l.id)
        const inner = shown && deep < 8 ? rows(file.in(l.id) as Layer[], base + (l.start ?? 0) - (l.offset ?? 0), span(l, room) + (l.offset ?? 0), deep + 1) : []
        return [{ l, base, room, deep, shown }, ...inner]
      })
  // Effects are short and many. Those that do not overlap share a row; music and voices keep their own.
  const heard: Lane[] = []
  const effect = (l: Layer) => l.role !== 'music' && l.role !== 'voice' && span(l, total) < fps * 4
  const sounds = [...p.audio].sort((a, b) => Number(effect(a)) - Number(effect(b)) || (effect(a) ? (a.start ?? 0) - (b.start ?? 0) : 0))
  for (const l of sounds) {
    const row = effect(l) && heard.find((v) => effect(v.l) && [v.l, ...v.next!].every((o) => (o.start ?? 0) + span(o, total) <= (l.start ?? 0)))
    if (row) row.next!.push(l)
    else heard.push({ l, base: 0, room: total, deep: 0, next: [] })
  }
  const lanes = [
    ...(cut ? rows(cut.layers, cut.start, cut.scene.length, 0) : []),
    ...heard,
  ]
  return (
    <div className="motion-tracks" ref={ref}>
      <div className="motion-rail" style={{ width: label + time(total) + 24, paddingLeft: label }}>
        <div
          className="motion-ticks"
          data-frame-width={scale}
          onPointerDown={scrub}
          role="slider"
          aria-label="Playhead"
          aria-valuemin={0}
          aria-valuenow={frame}
          aria-valuemax={Math.max(0, total - 1)}
          tabIndex={0}
        >
          {Array.from({ length: Math.ceil(total / (fps * step)) }, (_, i) => (
            <span key={i} style={{ left: time(i * fps * step) }}>
              {i * step}s
            </span>
          ))}
          {markers.map((m) => (
            <button
              key={m.id}
              className="motion-mark"
              title={m.name}
              aria-label={m.name}
              style={{ left: time(m.start!) }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                seek(m.start!)
                select(m.id)
              }}
            >
              <Diamond />
            </button>
          ))}
        </div>
        <div className="motion-row">
          <b style={{ width: label }}>
            <Clapperboard />
            Scenes
          </b>
          {cuts.map((c) => block(c.scene, c.start, c.scene.length))}
        </div>
        {lanes.map(({ l, base, room, deep, shown, next }) => {
          const Icon = icons[l.type] ?? Shapes
          return (
            <div className="motion-row" key={l.id}>
              <div className="motion-label" style={{ width: label, paddingLeft: deep * 12 }}>
                <button data-on={ids.includes(l.id) || next?.some((v) => ids.includes(v.id))} onClick={(e) => select(l.id, e.shiftKey)}>
                  <Icon />
                  <span>{next?.length ? next.length + 1 + ' sounds' : nameOf(l)}</span>
                </button>
                {shown !== undefined && (
                  <button
                    className="motion-turn"
                    aria-expanded={shown}
                    aria-label={(shown ? 'Fold ' : 'Unfold ') + nameOf(l)}
                    onClick={() => fold({ ...folded, [l.id]: !shown })}
                  >
                    <ChevronDown />
                  </button>
                )}
              </div>
              {block(l, base, room)}
              {next?.map((v) => block(v, base, room))}
            </div>
          )
        })}
        <div ref={head} className="motion-head" style={{ left: label + time(frame) }} />
      </div>
    </div>
  )
}
