import { useLayoutEffect, useRef, useState } from 'react'
import type { WorkFile } from '../../work/file'
import type { Edit } from '../../work/model'
import { useFonts } from '../../work/draw'
import { above } from './groups'
import { Renderer } from './renderer'
import { Source } from './source'
import { active, box, clamp, groupLength, maskLayers, matrix, multiply, nameOf, number, position, views, visible, type Project, type View } from './timeline'
import { drag } from './tracks'
import type { Transport } from './transport'
import type { Film, Layer } from './schema'

// A layer that can be taken hold of. `parent` leads from what holds it to the scene.
type Hit = { v: View; m: number[]; parent: number[] }
const same = [1, 0, 0, 0, 1, 0, 0, 0, 1]
// A step on the screen as a step in the plane of a placement. Tilts count as flat.
function back(m: number[], x: number, y: number) {
  const q = m[8] || 1,
    det = m[0] * m[4] - m[1] * m[3] || 1e-9
  return [((m[4] * x - m[1] * y) * q) / det, ((m[0] * y - m[3] * x) * q) / det]
}
const tidy = (n: number) => Math.round(n * 100) / 100
// New sizes for a layer, with the corner across from the pointer in its place.
function resized({ v, m }: Hit, film: Film, corner: string, x: number, y: number, even: boolean) {
  const { l, frame } = v,
    [dx, dy] = back(m, x, y),
    right = corner.includes('e'),
    low = corner.includes('s')
  let w = v.w + (right ? dx : -dx),
    h = v.h + (low ? dy : -dy)
  const grow = Math.max(0.02, 1 + ((w - v.w) * v.w + (h - v.h) * v.h) / (v.w ** 2 + v.h ** 2))
  if (even) [w, h] = [v.w * grow, v.h * grow]
  const values =
    l.type === 'group'
      ? { scale: clamp(tidy(number(l, 'scale', frame) * grow), 100, 0.01) }
      : { w: clamp(Math.round(w), 100000, 1), h: clamp(Math.round(h), 100000, 1) }
  const { w: _w, h: _h, x: _x, y: _y, scale: _s, ...keys } = l.keys ?? {}
  const own = { w: v.w, h: v.h, scale: number(l, 'scale', frame), x: number(l, 'x', frame), y: number(l, 'y', frame), ...values }
  const next = { ...l, ...own, keys } as Layer,
    rect = box(next, film, frame)
  const spot = (n: number[], w: number, h: number) => {
    const [a, b] = [right ? 0 : w, low ? 0 : h],
      q = n[6] * a + n[7] * b + n[8] || 1
    return [(n[0] * a + n[1] * b + n[2]) / q, (n[3] * a + n[4] * b + n[5]) / q]
  }
  const was = spot(matrix(l, film, frame, v), v.w, v.h),
    is = spot(matrix(next, film, frame, rect), rect.w, rect.h)
  return { ...values, x: tidy(own.x + was[0] - is[0]), y: tidy(own.y + was[1] - is[1]) }
}
export function Stage({
  transport,
  file,
  p,
  frame,
  item,
  chosen,
  select,
  playing,
  source,
  error,
  fail,
  close,
}: {
  transport: Transport
  file: WorkFile
  p: Project
  frame: number
  item: Layer
  chosen: Layer[]
  select: (id: string, more?: boolean) => void
  playing: boolean
  source?: Layer
  error: string
  fail: (e: string) => void
  close: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<Renderer | undefined>(undefined)
  const holder = useRef<HTMLDivElement>(null)
  const [ratio, scale] = useState(1),
    [plain, simple] = useState(false)
  const fonts = useFonts(),
    { film } = p
  const previewScale = useRef(1)
  const busy = useRef(false),
    next = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      scale(Math.min(width / film.w, height / film.h))
    })
    ro.observe(holder.current!)
    return () => ro.disconnect()
  }, [film.w, film.h])
  useLayoutEffect(() => {
    const r = (renderer.current = new Renderer(file))
    return () => {
      renderer.current = undefined
      next.current = undefined
      r.close()
    }
  }, [file])
  useLayoutEffect(() => {
    const r = renderer.current!
    const density = Math.min(1, ratio * devicePixelRatio)
    const budget = 1000 / film.fps
    let slow = 0, fast = 0
    const paint = (n: number) => {
      const run = () => {
        busy.current = true
        const start = performance.now()
        void r
          .draw(canvas.current!, p, n, false, playing ? Math.min(density, previewScale.current) : 1)
          .then(() => {
            if (renderer.current !== r) return
            if (playing) {
              const elapsed = performance.now() - start
              slow = elapsed > budget * .85 ? slow + 1 : 0
              fast = elapsed < budget * .4 ? fast + 1 : 0
              if (slow >= 3) {
                previewScale.current = Math.max(.25, Math.min(density, previewScale.current) * .75)
                slow = 0
              } else if (fast >= film.fps * 2 && previewScale.current < density) {
                previewScale.current = Math.min(density, previewScale.current / .75)
                fast = 0
              }
            }
            fail('')
            simple(r.plain)
          })
          .catch((e) => {
            if (renderer.current === r) fail(e.message)
          })
          .finally(() => {
            busy.current = false
            const queued = next.current
            next.current = undefined
            queued?.()
          })
      }
      if (busy.current) next.current = run
      else run()
    }
    paint(playing ? transport.frame : frame)
    if (playing) return transport.on(paint)
  }, [frame, p, fonts, fail, playing, ratio, film.fps, transport])

  // The layers of a group can be held once one of them, or the group, is entered.
  const entered = new Set(above(file, item).map((g) => g.id)),
    picked = new Set(chosen.map((l) => l.id))
  const reach = (list: View[], parent: number[]): Hit[] => {
    const masks = maskLayers(p, list)
    return list.flatMap((v) => {
      if (masks.has(v.l.id) && !picked.has(v.l.id)) return []
      const m = multiply(parent, matrix(v.l, film, v.frame, v))
      return [{ v, m, parent }, ...(entered.has(v.l.id) ? reach(inside(v), m) : [])]
    })
  }
  const inside = (v: View) => views(p.inside(v.l.id) as Layer[], v.frame, groupLength(v), film)
  const hits = playing ? [] : active(p, frame).flatMap((c) => reach(visible(c, frame, film), same))
  function hold(hit: Hit, e: React.PointerEvent, corner?: string) {
    const { l } = hit.v
    if (e.shiftKey && !corner) {
      e.preventDefault()
      return select(l.id, true)
    }
    if (e.button !== 0 || !e.isPrimary || ratio <= 0) return
    const together = picked.has(l.id) && !corner && picked.size > 1
    if (!together) select(l.id)
    if (file.readOnly) return
    const join = Symbol(),
      even = e.shiftKey || l.type === 'group',
      moved = together ? hits.filter((h) => picked.has(h.v.l.id)) : [hit]
    drag(e, (x, y) => {
      const [sx, sy] = [x / ratio, y / ratio]
      const edits: Edit[] = moved.map((h) => {
        const { v } = h,
          [dx, dy] = back(h.parent, sx, sy)
        const values = corner
          ? resized(h, film, corner, sx, sy, even)
          : { x: Math.round(number(v.l, 'x', v.frame) + dx), y: Math.round(number(v.l, 'y', v.frame) + dy) }
        return { id: v.l.id, set: position(v.l, v.frame, values) }
      })
      file.edit(edits, corner ? 'Resized layer' : 'Moved layer', join)
    })
  }
  // The layer of a group that lies under the pointer.
  function enter(hit: Hit, e: React.MouseEvent) {
    if (hit.v.l.type !== 'group') return
    const paper = canvas.current!.getBoundingClientRect(),
      [x, y] = [(e.clientX - paper.left) / ratio, (e.clientY - paper.top) / ratio]
    const list = inside(hit.v).filter((v) => v.l.type !== 'adjust')
    const found = [...list].reverse().find((v) => {
      const m = multiply(hit.m, matrix(v.l, film, v.frame, v)),
        [a, b] = back(m, x - m[2] / (m[8] || 1), y - m[5] / (m[8] || 1))
      return a >= 0 && b >= 0 && a <= v.w && b <= v.h
    })
    const inner = found ?? list.at(-1)
    if (inner) select(inner.l.id)
  }
  return (
    <div className="motion-stage" data-code={!!source}>
      <div className="motion-holder" ref={holder}>
        <div className="motion-paper" style={{ width: ratio * film.w, height: ratio * film.h }}>
          <canvas ref={canvas} aria-label="Preview" onClick={() => select(film.id)} />
          {hits.map((hit) => {
            const { v, m } = hit,
              on = picked.has(v.l.id)
            const s = [m[0], m[1], m[2] * ratio, m[3], m[4], m[5] * ratio, m[6] / ratio, m[7] / ratio, m[8]]
            const size = Math.sqrt(Math.abs(m[0] * m[4] - m[1] * m[3])) / Math.abs(m[8] || 1)
            return (
              <div
                key={v.l.id}
                className="motion-hit"
                role="button"
                tabIndex={0}
                aria-label={'Move ' + nameOf(v.l)}
                data-on={on}
                data-type={v.l.type}
                data-around={entered.has(v.l.id) || undefined}
                style={
                  {
                    width: v.w * ratio,
                    height: v.h * ratio,
                    transform: `matrix3d(${[s[0], s[3], 0, s[6], s[1], s[4], 0, s[7], 0, 0, 1, 0, s[2], s[5], 0, s[8]].join()})`,
                    '--thin': 1 / clamp(size, 100, 0.01),
                  } as React.CSSProperties
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') select(v.l.id, e.shiftKey)
                }}
                onPointerDown={(e) => hold(hit, e)}
                onDoubleClick={(e) => enter(hit, e)}
              >
                {on && picked.size === 1 && ['nw', 'ne', 'sw', 'se'].map((k) => <i key={k} data-corner={k} onPointerDown={(e) => hold(hit, e, k)} />)}
              </div>
            )
          })}
        </div>
        {error && !source ? (
          <output role="alert">{error}</output>
        ) : (
          plain && <output data-quiet="true">Effects need WebGL 2, which this browser does not offer. The video plays without them.</output>
        )}
      </div>
      {source && <Source file={file} key={source.id} l={source} error={error} close={close} />}
    </div>
  )
}
