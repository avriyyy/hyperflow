import { useEffect, useMemo, useRef, useState, type PointerEvent as Press } from 'react'
import { Search, X } from 'lucide-react'
import type { Asset, AssetIndex } from '../../library/model'
import { searchAssets } from '../../library/search'
import { Button, Section, toast } from '../../work/parts'
import { blockData } from './commands'
import type { Canvas, Piece } from './canvas'
import { dimensions, type Block, type Page, type Placed } from './schema'
import { render, wire } from './render'
import { groups, logos, type Shape } from './shapes'

const page = { id: 'shelf', type: 'page', at: 'a0', name: '' } as Page
const ink = '#4b5263'
const measure = { font: (l: { family: string; weight: number }) => l, measure: (t: string, l: { size: number }) => t.length * l.size * 0.55, picture: () => undefined }
type Symbols = Map<string, NonNullable<Shape['data']>>
let symbols: Promise<Symbols> | undefined
// The symbols of draw.io, read once and only when somebody opens the shelf.
const load = () =>
  (symbols ??= import('./stencil').then(async ({ namedStencil }) => {
    const all: Symbols = new Map()
    for (const { symbol } of groups.flatMap((g) => g.shapes)) {
      const found = symbol && (await namedStencil('mxgraph.' + symbol))
      if (!found) continue
      const { w, h } = found.stencil,
        by = Math.min(150 / w, 96 / h)
      all.set(symbol, { stencil: found.stencil, symbol: 'mxgraph.' + symbol, w: Math.round(w * by), h: Math.round(h * by) })
    }
    return all
  }))
const pieceOf = (s: Shape, known?: Symbols): Piece | undefined => {
  if (!s.symbol) return s
  const data = known?.get(s.symbol)
  return data && { tool: s.tool, data }
}
function drawn({ tool, data }: Piece, small: boolean) {
  if (tool === 'link' || tool === 'line') {
    const l = { id: 'l', type: 'link', at: 'a0', stroke: ink, weight: 2, from: { x: 0, y: 34 }, to: { x: 58, y: 0 }, line: 'straight', ...data } as never
    const curve = (data as { line?: string } | undefined)?.line === 'curved',
      bent = !data || !(data as { line?: string }).line
    const points = bent ? [{ x: 0, y: 34 }, { x: 29, y: 34 }, { x: 29, y: 0 }, { x: 58, y: 0 }] : curve ? [{ x: 0, y: 34 }, { x: 30, y: 34 }, { x: 28, y: 0 }, { x: 58, y: 0 }] : [{ x: 0, y: 34 }, { x: 58, y: 0 }]
    return { box: [-6, -8, 70, 50], svg: wire(l, points, page, measure as never) }
  }
  const raw = { id: 's', at: 'a0', ...blockData(tool, { x: 0, y: 0 }, page), ...data, stroke: ink, x: 0, y: 0 } as unknown as Placed,
    size = dimensions(raw as Block)
  if (small && raw.type === 'shape' && !raw.stencil && !raw.w && size.w === 160) size.h = tool === 'ellipse' || raw.radius ? 92 : 108
  // Small, a table and an area show their form. Their words could not be read.
  const n = { ...raw, w: size.w, h: size.h, weight: !small ? undefined : 'stencil' in raw ? 1.3 : Math.max(size.w, size.h) / 26, fill: '#ffffff00', ...(small ? { text: tool === 'text' ? [{ text: 'T' }] : [], size: 64, color: ink } : {}) } as Placed
  if (small && n.type === 'table') n.rows = n.rows.map(() => ({ name: '' }))
  if (small && tool === 'text') Object.assign(n, { w: 70, h: 70 })
  const pad = (n.weight ?? 1.6) + 1
  return { box: [-pad, -pad, n.w + pad * 2, n.h + pad * 2], svg: render({ item: n, box: n, index: 0 } as never, page, measure as never) }
}
const picture = (p: Piece) => {
  const { box, svg } = drawn(p, true)
  return `<svg viewBox="${box.join(' ')}" aria-hidden="true">${svg.replace(/(<path d="M0 [\d.]+H[\d.]+")/g, '$1 stroke-width="7"').replaceAll(ink, 'currentColor')}</svg>`
}

export function Shelf({ canvas, insert, all, close }: { canvas: () => Canvas | undefined; insert(asset: Asset, version: string, at?: { x: number; y: number }): Promise<void>; all(): void; close(): void }) {
  const [words, look] = useState(''),
    [known, learn] = useState<Symbols>(),
    [art, show] = useState<{ version: string; list: Asset[] }>()
  useEffect(() => {
    load().then(learn, () => undefined)
    fetch('/library/index.json')
      .then((r) => r.json())
      .then(async (index: AssetIndex) => {
        const list = await fetch('/library/graphics.json?v=' + index.version).then((r) => r.json())
        show({ version: index.version, list })
      })
      .catch(() => undefined)
  }, [])
  const found = useMemo(() => {
    if (!words.trim()) return
    const seen = new Set<string>()
    const list = groups.flatMap((g) => g.shapes.map((shape) => ({ shape, title: shape.name, group: g.name, tags: shape.words?.split(' ') ?? [] })))
    return searchAssets(list, words).filter(({ title }) => !seen.has(title) && seen.add(title)).map((v) => v.shape)
  }, [words])
  const signs = useMemo(() => (art ? (words.trim() ? searchAssets(art.list, words).slice(0, 32) : logos.flatMap((id) => art.list.find((a) => a.id === id) ?? [])) : []), [art, words])
  // On a narrow window it lies over the page.
  const done = () => void (innerWidth < 850 && close())
  const shapes = (list: Shape[]) => (
    <div className="diagram-shapes">
      {list.map((s) => {
        const piece = pieceOf(s, known)
        return piece ? <Thumb key={s.name} name={s.name} piece={piece} canvas={canvas} put={(at) => (canvas()?.place(piece, at), done())} /> : <i key={s.name} />
      })}
    </div>
  )
  const pictures = art && signs.length > 0 && (
    <div className="diagram-shapes">
      {signs.map((a) => (
        <Thumb
          key={a.id}
          name={a.title}
          src={'/library/' + a.file + '?v=' + art.version}
          canvas={canvas}
          put={(at) => (void insert(a, art.version, at).catch((e) => toast.show(String(e.message ?? e))), done())}
        />
      ))}
    </div>
  )
  return (
    <aside className="diagram-shelf w-block" aria-label="Shapes">
      <header>
        <label>
          <Search />
          <input type="search" placeholder="Search shapes" aria-label="Search shapes" value={words} onChange={(e) => look(e.target.value)} />
        </label>
        <Button tip="Hide shapes" onClick={close}>
          <X />
        </Button>
      </header>
      <div className="diagram-shelves">
        {found ? (
          <>
            {found.length > 0 && <Section title="Shapes found">{shapes(found)}</Section>}
            {pictures && <Section title="From the library">{pictures}</Section>}
            {!found.length && !signs.length && <p>No shape with this name. Try another word.</p>}
          </>
        ) : (
          <>
            {groups.map((g) => (
              <Section key={g.name} title={g.name} fold={g.shut ? 'shut' : 'open'}>
                {shapes(g.shapes)}
              </Section>
            ))}
            {pictures && (
              <Section title="Logos" fold="open">
                {pictures}
                <Button onClick={all}>All logos, icons and drawings</Button>
              </Section>
            )}
          </>
        )}
      </div>
    </aside>
  )
}
function Thumb({ name, piece, src, canvas, put }: { name: string; piece?: Piece; src?: string; canvas: () => Canvas | undefined; put(at?: { x: number; y: number }): void }) {
  const art = useMemo(() => piece && picture(piece), [piece])
  const dragged = useRef(false)
  function press(e: Press<HTMLButtonElement>) {
    dragged.current = false
    // A finger scrolls the shelf. Touching a shape puts it on the page.
    if (e.button || e.pointerType === 'touch') return
    const start = { x: e.clientX, y: e.clientY },
      own = e.currentTarget
    let ghost: HTMLElement | undefined
    const over = (ev: PointerEvent) => !!document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.diagram-canvas, .diagram-start')
    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return
        dragged.current = true
        ghost = document.createElement('div')
        ghost.className = 'diagram-ghost'
        const z = canvas()?.z ?? 1
        if (piece) {
          const { box, svg } = drawn(piece, false)
          ghost.innerHTML = `<svg viewBox="${box.join(' ')}" width="${box[2] * z}" height="${box[3] * z}">${svg}</svg>`
        } else ghost.innerHTML = own.innerHTML
        document.body.append(ghost)
      }
      ghost.style.translate = `${ev.clientX}px ${ev.clientY}px`
      ghost.dataset.off = String(!over(ev))
    }
    const end = (ev: PointerEvent) => {
      stop.abort()
      ghost?.remove()
      const c = canvas()
      if (ghost && c && ev.type === 'pointerup' && over(ev)) {
        put(c.point(ev))
        c.host.focus({ preventScroll: true })
      }
    }
    const stop = new AbortController(),
      { signal } = stop
    window.addEventListener('pointermove', move, { signal })
    window.addEventListener('pointerup', end, { signal })
    window.addEventListener('pointercancel', end, { signal })
    window.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key !== 'Escape') return
        ev.stopPropagation()
        stop.abort()
        ghost?.remove()
      },
      { signal, capture: true },
    )
  }
  return (
    <Button
      tip={name}
      onPointerDown={press}
      onClick={() => {
        if (dragged.current) return
        put()
        canvas()?.host.focus({ preventScroll: true })
      }}
    >
      {art ? <span dangerouslySetInnerHTML={{ __html: art }} /> : <img src={src} alt="" loading="lazy" draggable={false} />}
    </Button>
  )
}
