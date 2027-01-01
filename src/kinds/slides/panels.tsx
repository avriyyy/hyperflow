import { useContext, useDeferredValue, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { BookmarkPlus, ChartArea, ChartColumn, ChartColumnBig, ChartLine, ChartPie, Code2, Donut, CloudUpload, FileUp, FolderOpen, Group as GroupIcon, Image, LayoutTemplate, Lock, Palette, Search, Shapes, Table2, Type, X } from 'lucide-react'
import { Graphics } from '../../library/assets'
import { keep, Kept } from '../../library/keep'
import type { Asset } from '../../library/model'
import { api } from '../../studio/client'
import { faceOf, loadFace, quoted } from '../../studio/fonts'
import { plain } from '../../work/brand'
import type { WorkFile } from '../../work/file'
import type { Brand } from '../../work/kind'
import { slot, type Item } from '../../work/model'
import { Files, PartsPanel } from '../../work/part-picker'
import { Button, Color, Section } from '../../work/parts'
import { folderOf, projectURL } from '../../work/places'
import { Wear } from '../../work/wear'
import { chartTypes, color, grids, layouts, type Box, type Deck, type Layer, type Layout, type Page, type Role } from './layout'
import { shapePath } from './draw'
import { AnimatePanel } from './animate-panel'
import { Arrange, Background, Details, label, Setup, Styles } from './inspector'

export type Panel = '' | 'design' | 'elements' | 'text' | 'brand' | 'uploads' | 'files' | 'notes' | 'position' | 'edit' | 'color' | 'animate'
export type Target = 'background' | 'fill' | 'stroke' | 'color'
export type Insert = { role?: Role; slot?: number; plain?: string; picture?: string; fields?: Record<string, unknown>; at?: { x: number; y: number } }
export const rail = [
  ['design', 'Design', LayoutTemplate],
  ['elements', 'Elements', Shapes],
  ['text', 'Text', Type],
  ['brand', 'Brand', Palette],
  ['uploads', 'Uploads', CloudUpload],
  ['files', 'Files', FolderOpen],
] as const
// These belong to what is chosen, and go when nothing is.
export const passing = (p: Panel, t: Target) => p === 'position' || p === 'edit' || (p === 'color' && t !== 'background')

// What is dragged from a panel to the slide.
let held: { kind: string; more?: Insert; asset?: Asset; version?: string } | undefined
export const carried = 'application/x-hyperflow-insert'
export const takeHeld = () => {
  const now = held
  held = undefined
  return now
}
type Use = {
  f: WorkFile
  d: Deck
  s: Page
  boxes: Box[]
  chosen: Box[]
  brand?: Brand
  target: Target
  insert: (kind: string, more?: Insert) => void
  layout: (name: string) => void
  action: (cmd: string) => void
  set: (key: string, v: unknown, join?: string) => void
  paint: (target: Target, v: string, join?: string) => void
  choose: (ids: string[]) => void
  picture: (bg: boolean) => void
  upload: () => void
  graphic: (file: File, asset: Asset) => Promise<void>
  kept: Parameters<typeof Kept>[0]['ask']
  pptx: () => void
  play: () => void
  close: () => void
}
const titles: Record<Exclude<Panel, ''>, string> = {
  design: 'Design',
  elements: 'Elements',
  text: 'Text',
  brand: 'Brand',
  uploads: 'Uploads',
  files: 'From your files',
  notes: 'Speaker notes',
  position: 'Position',
  edit: 'Edit',
  color: 'Color',
  animate: 'Animate',
}
const names: Record<Target, string> = { background: 'Background color', fill: 'Fill color', stroke: 'Border color', color: 'Text color' }

export function PanelView({ panel, ...u }: Use & { panel: Exclude<Panel, ''> }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => void box.current?.scrollTo(0, 0), [panel, u.target])
  const Body = { design: Design, elements: Elements, text: Words, brand: BrandPanel, uploads: Uploads, files: FromFiles, notes: Notes, position: Position, edit: Edit, color: Colors, animate: AnimatePanel }[panel]
  return (
    <section className="slides-panel" aria-label={titles[panel] + ' panel'}>
      <header>
        <h2>{panel === 'color' ? names[u.target] : titles[panel]}</h2>
        <Button tip="Close panel" onClick={u.close}>
          <X />
        </Button>
      </header>
      <div className="w-props" ref={box}>
        <Body {...u} />
      </div>
    </section>
  )
}
function Turns<T extends string>({ name, value, list, set }: { name: string; value: T; list: readonly T[]; set: (v: T) => void }) {
  return (
    <div className="slides-turns" role="tablist" aria-label={name}>
      {list.map((v) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} onClick={() => set(v)}>
          {v}
        </button>
      ))}
    </div>
  )
}
// One thing to put on the slide: with a press in the middle, or dragged to its place.
function Piece({ u, kind, more, name, children, className }: { u: Use; kind: string; more?: Insert; name: string; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      className={className}
      aria-label={name}
      title={name}
      draggable
      onClick={() => u.insert(kind, more)}
      onDragStart={(e: DragEvent) => {
        held = { kind, more }
        e.dataTransfer.setData(carried, kind)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      onDragEnd={() => (held = undefined)}
    >
      {children}
    </button>
  )
}

// A layout in outline: heavy lines are headings, thin ones text.
function Sketch({ d, name }: { d: Deck; name: Layout }) {
  const W = 160,
    H = (W * d.h) / d.w,
    mx = W * d.margin,
    my = H * 0.088,
    ink = color(d, 'text'),
    soft = color(d, 'muted')
  const parts = grids[name].map((c, i) => {
    const x = mx + (c.x / 1000) * (W - 2 * mx),
      y = my + (c.y / 1000) * (H - 2 * my),
      w = (c.w / 1000) * (W - 2 * mx),
      h = (c.h / 1000) * (H - 2 * my)
    if (c.role === 'picture')
      return (
        <g key={i}>
          <rect x={x} y={y} width={w} height={h} rx="1.5" fill={soft} opacity=".22" />
          <path d={`M${x + w * 0.2} ${y + h * 0.72}l${w * 0.2} ${-h * 0.26}l${w * 0.13} ${h * 0.12}l${w * 0.17} ${-h * 0.2}l${w * 0.14} ${h * 0.34}z`} fill={soft} opacity=".55" />
        </g>
      )
    if (c.role === 'chart')
      return [0.45, 0.7, 0.55, 0.95].map((v, n) => <rect key={i + '-' + n} x={x + (n * w) / 4 + w * 0.05} y={y + h * (1 - v)} width={w * 0.16} height={h * v} rx=".8" fill={color(d, n === 3 ? 'accent' : 'accent5')} />)
    if (c.role === 'table')
      return [0, 1, 2, 3].map((n) => <rect key={i + '-' + n} x={x} y={y + (n * h) / 4} width={w} height={h / 4 - 1.6} rx=".6" fill={soft} opacity={n ? 0.18 : 0.5} />)
    const head = ['title', 'heading', 'number'].includes(c.role),
      thick = Math.max(1.5, (c.size / 1080) * 90 * 0.62)
    const rows = Math.max(1, Math.min(c.role === 'title' ? 2 : c.role === 'body' ? 3 : 1, Math.floor(h / (thick * 1.65)) || 1))
    const tall = rows * thick * 1.65 - thick * 0.65,
      from = c.vertical === 'bottom' ? y + h - tall : c.vertical === 'middle' ? y + (h - tall) / 2 : y + 1
    return Array.from({ length: rows }, (_, n) => {
      const long = (c.role === 'number' ? 0.24 : c.role === 'caption' ? 0.4 : n === rows - 1 && rows > 1 ? 0.55 : 0.86) * w
      return (
        <rect
          key={i + '-' + n}
          x={c.align === 'center' ? x + (w - long) / 2 : x}
          y={from + n * thick * 1.65}
          width={long}
          height={thick}
          rx={Math.min(1.4, thick / 3)}
          fill={c.color ? color(d, c.color) : head ? ink : soft}
          opacity={head || c.color ? 1 : 0.6}
        />
      )
    })
  })
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" style={{ background: color(d, 'background') }}>
      {parts}
    </svg>
  )
}
function Design(u: Use) {
  const [tab, turn] = useState<'Layouts' | 'Styles' | 'Page' | 'Yours'>('Layouts')
  return (
    <>
      <Turns name="Design" value={tab} list={['Layouts', 'Styles', 'Page', 'Yours']} set={turn} />
      {tab === 'Layouts' && (
        <div className="slides-layouts">
          {layouts.map((name) => (
            <button key={name} type="button" aria-label={'Layout ' + name} aria-pressed={(u.s.layout ?? 'blank') === name} onClick={() => u.layout(name)}>
              <Sketch d={u.d} name={name} />
              <span>{label(name)}</span>
            </button>
          ))}
        </div>
      )}
      {tab === 'Styles' && <Styles f={u.f} d={u.d} />}
      {tab === 'Page' && <Setup f={u.f} d={u.d} s={u.s} />}
      {tab === 'Yours' && (
        <div className="slides-yours">
          <Button className="w-text" onClick={() => keep.open(u.f.about)}>
            <BookmarkPlus />
            Save to Library
          </Button>
          <Kept ask={u.kept} />
        </div>
      )}
    </>
  )
}

const forms = [
  ['rect', 'Rectangle'],
  ['round', 'Rounded rectangle'],
  ['ellipse', 'Ellipse'],
  ['triangle', 'Triangle'],
  ['star', 'Star'],
  ['arrow', 'Arrow'],
  ['line', 'Line'],
] as const
const charts = { column: ChartColumn, bar: ChartColumnBig, line: ChartLine, area: ChartArea, pie: ChartPie, donut: Donut }
type Icon = { name: string; path: string }
const found = new Map<string, Icon[]>()
function Elements(u: Use) {
  const [words, type] = useState(''),
    asked = useDeferredValue(words.trim().toLowerCase())
  const [icons, show] = useState<Icon[]>(() => found.get('') ?? [])
  useEffect(() => {
    if (found.has(asked)) return show(found.get(asked)!)
    let off = false
    const timer = setTimeout(
      () =>
        api<Icon[]>('icons?find=' + encodeURIComponent(asked)).then(
          (list) => {
            found.set(asked, list)
            if (!off) show(list)
          },
          () => {},
        ),
      asked ? 160 : 0,
    )
    return () => {
      off = true
      clearTimeout(timer)
    }
  }, [asked])
  const has = (name: string) => !asked || name.toLowerCase().includes(asked)
  const shapes = forms.filter(([, name]) => has(name) || has('shapes')),
    kinds = chartTypes.filter((k) => has(k + ' chart')),
    side = Math.min(u.d.w, u.d.h)
  return (
    <>
      <label className="slides-find">
        <Search />
        <input type="search" aria-label="Search elements" placeholder="Search shapes, icons, charts and graphics" value={words} maxLength={60} onChange={(e) => type(e.target.value)} />
      </label>
      <Section title="Graphics" fold={words ? undefined : 'shut'} key={words ? 'searching' : 'graphics'}>
        <Graphics query={words} add={u.graphic} drag={(e, asset, version) => {
          held = { kind: 'library', asset, version }
          e.dataTransfer.setData(carried, 'library')
          e.dataTransfer.effectAllowed = 'copy'
        }} />
      </Section>
      {shapes.length > 0 && (
        <Section title="Shapes">
          <div className="slides-tiles">
            {shapes.map(([kind, name]) => (
              <Piece key={kind} u={u} name={name} kind={kind === 'round' ? 'rect' : kind} more={kind === 'round' ? { fields: { radius: side * 0.03 } } : undefined}>
                <svg viewBox="-6 -6 112 112" aria-hidden="true">
                  {kind === 'line' ? <path d="M0 50H100" stroke="currentColor" strokeWidth="6" strokeLinecap="round" /> : kind === 'ellipse' ? <circle cx="50" cy="50" r="50" /> : kind === 'round' ? <rect y="12" width="100" height="76" rx="18" /> : kind === 'rect' ? <rect y="12" width="100" height="76" /> : <path d={shapePath({ shape: kind } as Box)} />}
                </svg>
              </Piece>
            ))}
          </div>
        </Section>
      )}
      {(kinds.length > 0 || has('table') || has('code')) && (
        <Section title="Charts, tables and code">
          <div className="slides-tiles" data-named>
            {kinds.map((kind) => {
              const I = charts[kind]
              return (
                <Piece key={kind} u={u} name={label(kind) + ' chart'} kind="chart" more={{ fields: { chart: kind } }}>
                  <I style={kind === 'bar' ? { rotate: '90deg' } : undefined} />
                  <small>{label(kind)}</small>
                </Piece>
              )
            })}
            {has('table') && (
              <Piece u={u} name="Table" kind="table">
                <Table2 />
                <small>Table</small>
              </Piece>
            )}
            {has('code') && (
              <Piece u={u} name="Code" kind="code">
                <Code2 />
                <small>Code</small>
              </Piece>
            )}
          </div>
        </Section>
      )}
      <Section title="Icons">
        <div className="slides-tiles" data-icons>
          {icons.map((i) => (
            <Piece key={i.name} u={u} name={label(i.name) + ' icon'} kind="icon" more={{ fields: { name: label(i.name), path: i.path, viewW: 24, viewH: 24, fill: '#00000000', stroke: 'accent', weight: 1.75 } }}>
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d={i.path} />
              </svg>
            </Piece>
          ))}
        </div>
        {asked && found.get(asked)?.length === 0 && <p>No icon for “{asked}”. Try one English word, such as “clock”.</p>}
      </Section>
    </>
  )
}
// Words in a font that may still have to come.
function Letters({ font, bold, size, children }: { font: string; bold: boolean; size: number; children: ReactNode }) {
  const face = faceOf({ family: font, weight: bold ? 700 : 400, size: 16 })
  useEffect(() => {
    if (face) void loadFace(face)
  }, [face?.name, face?.weight])
  return <span style={{ fontFamily: quoted(face?.name ?? font), fontWeight: bold ? 700 : 400, fontSize: 13 + size / 6.5 }}>{children}</span>
}
function Words(u: Use) {
  const { theme, w } = u.d,
    unit = w / 1920
  const styles = [
    ['Heading', theme.heading, 88, true],
    ['Subheading', theme.heading, 52, true],
    ['Body text', theme.body, 36, false],
    ['Small text', theme.body, 24, false],
  ] as const
  return (
    <>
      <div className="slides-lead">
        <Button className="w-main" onClick={() => u.insert('text')}>
          <Type />
          Text box
        </Button>
      </div>
      <Section title="Text styles">
        <div className="slides-styles">
          {styles.map(([name, font, size, bold]) => (
            <Piece key={name} u={u} name={'Add ' + name.toLowerCase()} kind="text" more={{ fields: { font: undefined, size: Math.round(size * unit), bold, ...(font !== theme.body ? { font } : {}) } }}>
              <Letters font={font} bold={bold} size={size}>{name}</Letters>
            </Piece>
          ))}
        </div>
      </Section>
    </>
  )
}
function BrandPanel(u: Use) {
  const a = useContext(Files),
    self = a?.projects.find((p) => p.id === u.f.id),
    folder = a && self ? folderOf(a, self) : ''
  const { brand, chosen } = u
  const b = chosen[0],
    target: Target = !b ? 'background' : b.type === 'text' ? 'color' : b.type === 'icon' && b.stroke ? 'stroke' : 'fill',
    can = !b || ['text', 'shape', 'icon'].includes(b.type)
  if (!brand || (plain(brand, 'slides') && !brand.logo))
    return (
      <div className="slides-none">
        <Palette />
        <p>{folder ? folder + ' has no brand yet.' : 'A brand belongs to a project, and this file is in Drafts.'}</p>
        <small>{folder ? 'Give the project its colors, fonts and logo once. Every file in it can use them.' : 'Move the file to a project to use its colors, fonts and logo.'}</small>
        {folder && (
          <a className="w-button w-main" href={projectURL(folder)}>
            Set up the brand
          </a>
        )}
      </div>
    )
  return (
    <>
      <Wear file={u.f} brand={brand} />
      {brand.logo && (
        <Section title="Logo">
          <Piece u={u} className="slides-logo" name="Logo" kind="logo">
            <img src={brand.logo} alt="" />
          </Piece>
        </Section>
      )}
      {brand.colors.length > 0 && (
        <Section title={b && can ? 'Colors for the selection' : 'Colors for the background'}>
          <div className="slides-swatches" data-large>
            {brand.colors.map((c) => (
              <button key={c.name} type="button" title={c.name} disabled={!can} onClick={() => u.paint(target, c.value.toLowerCase())}>
                <i style={{ background: c.value }} />
                <small>{c.name}</small>
              </button>
            ))}
          </div>
        </Section>
      )}
      {(brand.heading || brand.body) && (
        <Section title="Fonts">
          <div className="slides-styles">
            {(
              [
                ['Heading', brand.heading, 88, true],
                ['Body', brand.body, 36, false],
              ] as const
            ).map(
              ([name, font, size, bold]) =>
                font && (
                  <Piece key={name} u={u} name={name + ' in ' + font} kind="text" more={{ fields: { font, bold, size: Math.round((size * u.d.w) / 1920) } }}>
                    <Letters font={font} bold={bold} size={size}>{font}</Letters>
                    <small>{name}</small>
                  </Piece>
                ),
            )}
          </div>
        </Section>
      )}
      <div className="slides-lead">
        <a className="w-button w-text" href={projectURL(folder)}>
          Edit the style of {folder}
        </a>
      </div>
    </>
  )
}
function Uploads(u: Use) {
  const used = [...new Set([...u.f.items.values()].flatMap((i) => (typeof i.picture === 'string' ? [i.picture] : [])))].reverse()
  return (
    <>
      <div className="slides-lead">
        <Button className="w-main" onClick={u.upload}>
          <CloudUpload />
          Upload a picture
        </Button>
        <Button onClick={u.pptx}>
          <FileUp />
          Import PowerPoint slides
        </Button>
      </div>
      <Section title="In this deck">
        {used.length ? (
          <div className="slides-pictures">
            {used.map((id) => (
              <Piece key={id} u={u} name="Use this picture" kind="image" more={{ picture: id }}>
                <img src={u.f.picture(id)} alt="" loading="lazy" decoding="async" />
              </Piece>
            ))}
          </div>
        ) : (
          <p>Pictures you add are kept here to use again. You can also drop them on the slide or paste them.</p>
        )}
      </Section>
    </>
  )
}
const FromFiles = (u: Use) => <PartsPanel ask={{ file: u.f, where: { part: u.s.id }, done: (id) => u.choose([id]) }} />
function Notes({ f, s }: Use) {
  return (
    <textarea
      className="slides-notes"
      aria-label="Speaker notes"
      placeholder="What you want to say with this slide. Only you see it while presenting."
      value={s.notes ?? ''}
      maxLength={100000}
      onChange={(e) => f.edit([{ id: s.id, set: { notes: e.target.value } }], 'Edited speaker notes', 'notes' + s.id)}
    />
  )
}
const words = (b: Layer) => b.runs?.map((r) => r.text).join('').replace(/\s+/g, ' ').trim()
const nameOf = (b: Layer) => (b.name as string) || words(b)?.slice(0, 60) || b.alt || (b.source as { name?: string } | undefined)?.name || label(b.shape === 'rect' ? 'rectangle' : (b.shape ?? b.chart ?? b.type)) + (b.chart ? ' chart' : '')
const marksOf: Record<string, typeof Type> = { text: Type, image: Image, table: Table2, chart: ChartColumn, group: GroupIcon }
function Position(u: Use) {
  const [tab, turn] = useState<'Arrange' | 'Layers'>('Arrange')
  const [over, hover] = useState<number>()
  const list = [...u.boxes].reverse()
  // Between two neighbours, the topmost first.
  function drop(id: string, to: number) {
    const rest = u.f.in(u.s.id).filter((i) => i.id !== id),
      above = list.slice(0, to).filter((b) => b.id !== id).length,
      at = rest.length - above
    u.f.edit([{ id, set: { at: slot(rest as Item[], at) } }], 'Changed the order')
  }
  return (
    <>
      <Turns name="Position" value={tab} list={['Arrange', 'Layers']} set={turn} />
      {tab === 'Arrange' ? (
        u.chosen.length > 0 && <Arrange f={u.f} d={u.d} chosen={u.chosen} action={u.action} set={u.set} />
      ) : (
        <ol className="slides-layers" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && hover(undefined)}>
          {list.map((b, i) => {
            const I = marksOf[b.type] ?? Shapes
            return (
              <li key={b.id} data-over={over === i ? '' : over === i + 1 && i === list.length - 1 ? 'after' : undefined}>
                <button
                  type="button"
                  aria-pressed={u.chosen.some((c) => c.id === b.id)}
                  draggable={!b.locked}
                  onClick={(e) => u.choose(e.shiftKey ? [...new Set([...u.chosen.map((c) => c.id), b.id])] : [b.id])}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-slides-layer', b.id)
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes('application/x-slides-layer')) return
                    e.preventDefault()
                    const r = e.currentTarget.getBoundingClientRect()
                    hover(i + Number(e.clientY > r.top + r.height / 2))
                  }}
                  onDragEnd={() => hover(undefined)}
                  onDrop={(e) => {
                    const id = e.dataTransfer.getData('application/x-slides-layer')
                    hover(undefined)
                    if (!id) return
                    e.preventDefault()
                    const r = e.currentTarget.getBoundingClientRect()
                    drop(id, i + Number(e.clientY > r.top + r.height / 2))
                  }}
                >
                  <I />
                  <span>{nameOf(b)}</span>
                  {b.locked && <Lock />}
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </>
  )
}
const Edit = (u: Use) => (u.chosen.length ? <Details f={u.f} d={u.d} chosen={u.chosen} action={u.action} set={u.set} picture={() => u.picture(false)} /> : null)

const plainColors = ['#000000', '#3f3f46', '#71717a', '#a1a1aa', '#d4d4d8', '#ffffff', '#b91c1c', '#c2410c', '#a16207', '#15803d', '#0f766e', '#1d4ed8', '#fecaca', '#fed7aa', '#fef08a', '#bbf7d0', '#99f6e4', '#bfdbfe', '#6d28d9', '#a21caf', '#be185d', '#ddd6fe', '#f5d0fe', '#fbcfe8']
function Colors(u: Use) {
  const { d, s, target, f } = u,
    b = u.chosen[0]
  if (target !== 'background' && !b) return null
  const now = target === 'background' ? (s.background ?? 'background') : target === 'color' ? (b.runs?.[0]?.color ?? b.color) : target === 'fill' ? (b.fill ?? 'accent') : b.stroke
  const hex = now && color(d, now).toLowerCase()
  const theme = Object.entries(d.theme).filter(([k]) => k !== 'heading' && k !== 'body')
  const used = new Set<string>()
  for (const i of f.items.values())
    for (const v of [i.background, i.fill, i.stroke, i.color, ...((i as Layer).runs ?? []).map((r) => r.color)]) if (typeof v === 'string' && /^#[\da-f]{6}$/i.test(v)) used.add(v.toLowerCase())
  const swatches = (title: string, list: [string, string][], on: (v: string) => boolean) =>
    list.length > 0 && (
      <Section title={title}>
        <div className="slides-swatches">
          {list.map(([name, v]) => (
            <button key={name + v} type="button" aria-label={title + ' ' + name} title={name} aria-pressed={on(v)} onClick={() => u.paint(target, v)}>
              <i style={{ background: color(d, v) }} />
            </button>
          ))}
        </div>
      </Section>
    )
  const flat = target !== 'background' || (!s.gradient && !s.picture)
  return (
    <>
      {target === 'background' && <Background f={f} d={d} s={s} picture={() => u.picture(true)} />}
      {flat && (
        <>
          <div className="slides-lead">
            <Color label={target === 'background' ? 'Color' : names[target]} value={hex} set={(v, j) => u.paint(target, v, j)} clear={target === 'fill' || target === 'stroke' ? () => u.paint(target, '#00000000') : undefined} />
          </div>
          {swatches('Theme', theme.map(([k]) => [label(k), k]), (v) => v === now)}
          {swatches('Brand', (u.brand?.colors ?? []).map((c) => [c.name, c.value.toLowerCase()]), (v) => v === hex)}
          {swatches('In this deck', [...used].slice(0, 18).map((c) => [c, c]), (v) => v === now)}
          {swatches('More', plainColors.map((c) => [c, c]), (v) => v === now)}
        </>
      )}
    </>
  )
}
