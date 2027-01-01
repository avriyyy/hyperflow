import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Pointer, type ReactNode } from 'react'
import type { WorkFile } from '../../work/file'
import type { Run } from '../../work/kind'
import { useFonts } from '../../work/draw'
import { bounds, color, grids, place, rect, type Deck, type Box, type Page, type Rect, type Role } from './layout'
import { steps } from './animation'
import { render, transform } from './draw'
import { snap } from './operations'
import { drawingTools } from './view'
import { label } from './inspector'
import { carried } from './panels'
import { zoomBy } from '../../work/pinch'

function readRuns(root: HTMLElement, styles: Run[]) {
  const out: Run[] = []
  function walk(node: Node, r: Run) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent) out.push({ ...r, text: node.textContent.replaceAll('\u00a0', ' ') })
      return
    }
    if (!(node instanceof HTMLElement)) return
    if (node.tagName === 'BR') {
      out.push({ text: '\n' })
      return
    }
    if (node !== root && ['DIV', 'P'].includes(node.tagName) && node.previousSibling) out.push({ text: '\n' })
    const s = { ...r, ...styles[Number(node.dataset.run)] }
    const style = node.style
    if (node !== root) {
      if (['STRONG', 'B'].includes(node.tagName) || style.fontWeight) s.bold = style.fontWeight !== 'normal' && style.fontWeight !== '400'
      if (['I', 'EM'].includes(node.tagName) || style.fontStyle) s.italic = style.fontStyle !== 'normal'
      const line = style.textDecorationLine || style.textDecoration
      if (node.tagName === 'U' || line) s.underline = node.tagName === 'U' || line.includes('underline')
      if (['S', 'STRIKE'].includes(node.tagName) || line) s.strike = ['S', 'STRIKE'].includes(node.tagName) || line.includes('line-through')
    }
    for (const child of node.childNodes) walk(child, s)
  }
  walk(root, { text: '' })
  return out
}
function EditText({ b, f, d, finish }: { b: Box; f: WorkFile; d: Deck; finish: () => void }) {
  const ref = useRef<HTMLDivElement>(null),
    initial = useRef(b)
  const original = initial.current.runs ?? []
  const changed = useRef(false)
  function save() {
    const el = ref.current
    if (!el || !changed.current) return
    changed.current = false
    const runs = readRuns(el, original)
    if (f.get(b.id)) f.edit([{ id: b.id, set: { runs } }], 'Edited text', 'text ' + b.id)
  }
  useLayoutEffect(() => {
    const el = ref.current!
    original.forEach((r, i) => {
      const span = document.createElement('span')
      span.textContent = r.text
      span.dataset.run = String(i)
      Object.assign(span.style, {
        fontWeight: r.bold === undefined ? '' : r.bold ? '700' : '400',
        fontStyle: r.italic ? 'italic' : '',
        textDecoration: [r.underline && 'underline', r.strike && 'line-through'].filter(Boolean).join(' '),
        fontFamily: r.font ?? '',
        fontSize: r.size ? r.size + 'px' : '',
        color: r.color ? color(d, r.color) : '',
      })
      el.append(span)
    })
    el.focus({ preventScroll: true })
    const selection = getSelection()
    selection?.selectAllChildren(el)
    return () => {
      save()
      el.replaceChildren()
    }
  }, [])
  return (
    <div
      className="slides-edit"
      style={{
        justifyContent: b.vertical === 'bottom' ? 'flex-end' : b.vertical === 'middle' ? 'center' : 'flex-start',
        padding: b.padding ?? 0,
      }}
    >
      <div
        ref={ref}
        role="textbox"
        aria-label="Edit text"
        aria-multiline="true"
        contentEditable
        suppressContentEditableWarning
        style={{
          fontFamily: b.font,
          fontSize: b.size,
          fontWeight: b.bold ? 700 : 400,
          fontStyle: b.italic ? 'italic' : 'normal',
          textDecoration: b.underline ? 'underline' : '',
          color: color(d, b.color),
          lineHeight: b.lineHeight ?? 1.16,
          textAlign: b.align ?? 'left',
        }}
        onInput={() => {
          changed.current = true
          save()
        }}
        onPaste={(e) => {
          e.preventDefault()
          document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
        }}
        onDrop={(e) => e.preventDefault()}
        onBlur={() => {
          save()
          finish()
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Enter') {
            e.preventDefault()
            document.execCommand('insertLineBreak')
          } else if ((e.ctrlKey || e.metaKey) && ['b', 'u', 'i'].includes(e.key.toLowerCase())) {
            e.preventDefault()
            document.execCommand(({ b: 'bold', i: 'italic', u: 'underline' } as Record<string, string>)[e.key.toLowerCase()])
          }
        }}
      />
    </div>
  )
}

type StageProps = {
  f: WorkFile
  d: Deck
  s: Page
  boxes: Box[]
  chosen: Box[]
  index: number
  zoom: number
  magnify: (by: number) => void
  editing: string
  animate?: boolean
  edit: (id: string) => void
  select: (ids: string[]) => void
  activate: (b: Box) => void
  insert: (type: string, role?: Role, slot?: number) => void
  context: (x: number, y: number, id?: string) => void
  // Something let go over the slide, in the units of the page.
  drop: (data: DataTransfer, x: number, y: number) => void
  // What stands beside the selection.
  near: (factor: number) => ReactNode
}
const style = ({ x, y, w, h }: Rect, rotate = 0) => ({ left: x, top: y, width: w, height: h, transform: 'rotate(' + rotate + 'deg)' })
export function Stage({ f, d, s, boxes, chosen, index, zoom, magnify, editing, animate, edit, select, activate, insert, context, drop, near }: StageProps) {
  useFonts()
  const viewport = useRef<HTMLDivElement>(null),
    paper = useRef<HTMLDivElement>(null),
    marquee = useRef<HTMLDivElement>(null)
  const [size, resize] = useState([0, 0])
  useLayoutEffect(() => {
    const o = new ResizeObserver(([entry]) => resize([entry.contentRect.width, entry.contentRect.height]))
    o.observe(viewport.current!)
    return () => o.disconnect()
  }, [])
  const factor = Math.max(0.01, Math.min(size[0] / d.w, size[1] / d.h)) * zoom
  // Ctrl and the wheel, or two fingers. What lies under the pointer stays there.
  const aim = useRef<{ x: number; y: number; u: number; v: number }>(undefined)
  useEffect(() => {
    const el = viewport.current!
    const wheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      const r = paper.current!.getBoundingClientRect()
      aim.current = { x: e.clientX, y: e.clientY, u: (e.clientX - r.x) / r.width, v: (e.clientY - r.y) / r.height }
      magnify(zoomBy(e, 0.0016))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [magnify])
  useLayoutEffect(() => {
    const a = aim.current
    if (!a) return
    aim.current = undefined
    const r = paper.current!.getBoundingClientRect()
    viewport.current!.scrollBy({ left: r.x + a.u * r.width - a.x, top: r.y + a.v * r.height - a.y, behavior: 'instant' })
  }, [factor])
  const root = paper.current
  const animated = new Map<string, number[]>()
  if (animate) steps(boxes).forEach((step, i) => {
    const list = animated.get(step.top.id) ?? []
    list.push(i + 1)
    animated.set(step.top.id, list)
  })
  function drag(e: Pointer<HTMLElement>, item?: Box, handle = '') {
    if (e.button !== 0 || f.readOnly || !root || (editing && item?.id === editing)) return
    e.stopPropagation()
    e.preventDefault()
    if (editing) {
      ;(document.activeElement as HTMLElement)?.blur()
    }
    const el = e.currentTarget
    el.focus({ preventScroll: true })
    const selected = chosen.some((b) => b === item)
    const list = item
      ? e.shiftKey || e.ctrlKey || e.metaKey
        ? selected
          ? chosen.filter((b) => b !== item)
          : [...chosen, item]
        : selected
          ? chosen
          : [item]
      : []
    select(list.map((b) => b.id))
    if (item?.locked || (item && !list.includes(item))) return
    const moving = list.filter((b) => !b.locked),
      others = boxes.filter((b) => !moving.includes(b))
    const start = root.getBoundingClientRect(),
      x0 = (e.clientX - start.left) / factor,
      y0 = (e.clientY - start.top) / factor
    const frame = bounds(moving)
    const nodes = moving.map((b) => ({
      b,
      g: root.querySelector<SVGGElement>('svg > g[data-layer="' + b.id + '"]'),
      overlay: root.querySelector<HTMLElement>('[data-hit="' + b.id + '"]'),
    }))
    const guides = [...root.querySelectorAll<HTMLElement>('.slides-guide')]
    const area = marquee.current!
    let changed = false,
      final: Box[] = [],
      over: string[] = [],
      raf = 0,
      last: PointerEvent | undefined
    function paint() {
      raf = 0
      if (!last) return
      let dx = (last.clientX - e.clientX) / factor,
        dy = (last.clientY - e.clientY) / factor
      if (!changed && Math.hypot(dx, dy) * factor < 2) return
      changed = true
      root!.parentElement!.dataset.moving = ''
      if (!item) {
        const x = Math.min(x0, x0 + dx),
          y = Math.min(y0, y0 + dy),
          w = Math.abs(dx),
          h = Math.abs(dy)
        Object.assign(area.style, { display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' })
        over = boxes.filter((b) => !b.locked && x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y).map((b) => b.id)
        return
      }
      if (!handle && !last.altKey) {
        const r = { ...frame, x: frame.x + dx, y: frame.y + dy }
        for (const [i, axis] of (['x', 'y'] as const).entries()) {
          const { delta, guide } = snap(d, r, others, axis, 5 / factor)
          if (axis === 'x') dx += delta
          else dy += delta
          guides[i].style.display = guide === undefined ? 'none' : 'block'
          guides[i].style[axis === 'x' ? 'left' : 'top'] = guide + 'px'
        }
      }
      final = nodes.map(({ b, g, overlay }) => {
        const a = { ...b }
        if (handle === 'rotate') {
          const cx = b.x + b.w / 2,
            cy = b.y + b.h / 2
          a.rotate = (b.rotate ?? 0) + ((Math.atan2(y0 + dy - cy, x0 + dx - cx) - Math.atan2(y0 - cy, x0 - cx)) * 180) / Math.PI
          if (last?.shiftKey) a.rotate = Math.round(a.rotate / 15) * 15
        } else if (handle) {
          const angle = ((b.rotate ?? 0) * Math.PI) / 180,
            cos = Math.cos(angle),
            sin = Math.sin(angle)
          const ux = dx * cos + dy * sin,
            uy = dy * cos - dx * sin
          const hx = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0,
            hy = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
          a.w = Math.max(2, b.w + ux * hx)
          a.h = Math.max(2, b.h + uy * hy)
          if (last?.shiftKey && hx && hy) a.h = (a.w * b.h) / b.w
          const x = ((a.w - b.w) * hx) / 2,
            y = ((a.h - b.h) * hy) / 2
          a.x += x * cos - y * sin + (b.w - a.w) / 2
          a.y += x * sin + y * cos + (b.h - a.h) / 2
        } else {
          a.x += dx
          a.y += dy
        }
        if (g) g.setAttribute('transform', transform(a) + ' scale(' + a.w / b.w + ' ' + a.h / b.h + ')')
        if (overlay)
          Object.assign(overlay.style, {
            left: a.x + 'px',
            top: a.y + 'px',
            width: a.w + 'px',
            height: a.h + 'px',
            transform: 'rotate(' + (a.rotate ?? 0) + 'deg)',
          })
        return a
      })
    }
    const move = (event: PointerEvent) => {
      last = event
      if (!raf) raf = requestAnimationFrame(paint)
    }
    const done = (event: PointerEvent) => {
      if (raf) cancelAnimationFrame(raf)
      if (event.type === 'pointerup') {
        last = event
        paint()
      }
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', done)
      window.removeEventListener('pointercancel', done)
      delete root!.parentElement!.dataset.moving
      guides.forEach((g) => (g.style.display = 'none'))
      area.style.display = 'none'
      if (event.type === 'pointercancel') {
        for (const { b, g, overlay } of nodes) {
          g?.setAttribute('transform', transform(b))
          if (overlay)
            Object.assign(overlay.style, {
              left: b.x + 'px',
              top: b.y + 'px',
              width: b.w + 'px',
              height: b.h + 'px',
              transform: 'rotate(' + (b.rotate ?? 0) + 'deg)',
            })
        }
      } else if (changed) {
        if (item)
          f.edit(
            final.map((b) => ({ id: b.id, set: handle === 'rotate' ? { rotate: b.rotate } : handle ? rect(b) : { x: b.x, y: b.y } })),
            handle === 'rotate' ? 'Rotated object' : handle ? 'Resized object' : 'Moved objects',
          )
        else select(over)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', done)
    window.addEventListener('pointercancel', done)
  }
  const drawing = render(
    d,
    s,
    editing ? boxes.map((b) => (b.id === editing ? { ...b, runs: undefined } : b)) : boxes,
    index,
    drawingTools(f),
    'edit',
  )
  const grid = grids[s.layout ?? 'blank']
  const empty = grid.map(({ role }, i) => ({
    id: 'slot' + i,
    at: 'a0',
    type: 'text',
    role,
    slot: 1 + grid.slice(0, i).filter((a) => a.role === role).length,
  }))
  const placeholders = f.readOnly
    ? []
    : place(d, s, empty).filter((a, i) => {
        const matches = boxes.filter(
          (b) =>
            b.role === a.role ||
            b.type === a.role ||
            (a.role === 'picture' && b.type === 'image') ||
            (a.role === 'subtitle' && s.layout === 'title' && b.role === 'body'),
        )
        if (
          matches.some((b) => b.slot === a.slot) ||
          matches.filter((b) => !b.slot).length >
            empty.slice(0, i).filter((b) => b.role === a.role && !matches.some((m) => m.slot === b.slot)).length
        )
          return false
        if (boxes.length && a.role === 'caption' && s.layout !== 'quote' && s.layout !== 'chart with finding' && s.layout !== 'big number')
          return false
        return !boxes.some((b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y)
      })
  return (
    <div
      className="slides-viewport"
      ref={viewport}
      onPointerDown={(e) => {
        if (e.target === viewport.current) select([])
      }}
      onDragOver={(e) => {
        if (f.readOnly || !(e.dataTransfer.types.includes(carried) || e.dataTransfer.types.includes('Files'))) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(e) => {
        if (f.readOnly || !root) return
        e.preventDefault()
        const r = root.getBoundingClientRect()
        drop(e.dataTransfer, (e.clientX - r.left) / factor, (e.clientY - r.top) / factor)
      }}
    >
      <div className="slides-mat" style={{ width: d.w * factor, height: d.h * factor }}>
        <div
          className="slides-paper"
          tabIndex={0}
          aria-label={'Slide ' + (index + 1) + ' canvas'}
          ref={paper}
          style={{ width: d.w, height: d.h, transform: 'scale(' + factor + ')', '--slides-px': 1 / factor + 'px' } as React.CSSProperties}
          onPointerDown={(e) => drag(e)}
          onContextMenu={(e) => {
            e.preventDefault()
            context(e.clientX, e.clientY)
          }}
        >
          <div className="slides-drawing" dangerouslySetInnerHTML={{ __html: drawing.svg }} />
          {animate && boxes.map((b) => {
            const numbers = animated.get(b.id)
            return numbers && (
              <span key={b.id} className="slides-step-badge" title={'Animation steps ' + numbers.join(', ')}
                style={{ left: b.x, top: b.y, transform: 'scale(' + 1 / factor + ')' }}>{numbers.slice(0, 3).join(', ')}{numbers.length > 3 && '…'}</span>
            )
          })}
          {placeholders.map((b) => (
            <button
              className="slides-placeholder"
              key={b.id}
              style={{
                ...style(b),
                fontFamily: b.font,
                fontSize: Math.max((16 / factor) * 0.7, Math.min(88, b.size)),
                fontWeight: b.bold ? 700 : 400,
                color: color(d, b.color),
                textAlign: b.align ?? 'left',
                justifyContent: b.vertical === 'bottom' ? 'flex-end' : b.vertical === 'middle' ? 'center' : 'flex-start',
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => insert(['picture', 'chart', 'table'].includes(b.role!) ? b.role! : 'text', b.role, b.slot)}
            >
              Add {b.role}
            </button>
          ))}
          {!f.readOnly &&
            boxes.map((b) => {
              const on = chosen.includes(b)
              return (
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={label(b.role ?? b.type) + ' object'}
                  data-hit={b.id}
                  key={b.id}
                  className="slides-hit"
                  data-on={on}
                  aria-pressed={on}
                  data-locked={!!b.locked}
                  style={style(b, b.rotate)}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    drag(e, b)
                  }}
                  onDoubleClick={() => activate(b)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' && !editing) {
                      e.preventDefault()
                      e.stopPropagation()
                      const others = e.shiftKey ? chosen.filter((c) => c.id !== b.id).map((c) => c.id) : []
                      select(e.shiftKey && on ? others : [...others, b.id])
                    }
                    if (e.key === 'Enter' && !editing) {
                      e.stopPropagation()
                      activate(b)
                    }
                  }}
                  onContextMenu={(e) => {
                    if (editing) return
                    e.stopPropagation()
                    e.preventDefault()
                    context(e.clientX, e.clientY, b.id)
                  }}
                >
                  {editing === b.id ? (
                    <EditText b={b} d={d} f={f} finish={() => edit('')} />
                  ) : (
                    on &&
                    !b.locked &&
                    ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'rotate'].map((h) => (
                      <i aria-hidden key={h} data-h={h} onPointerDown={(e) => drag(e, b, h)} />
                    ))
                  )}
                </div>
              )
            })}
          <div className="slides-marquee" ref={marquee} />
          <div className="slides-guide" />
          <div className="slides-guide horizontal" />
        </div>
        {size[0] > 0 && near(factor)}
      </div>
    </div>
  )
}
