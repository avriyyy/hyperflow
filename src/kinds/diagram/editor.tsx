import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  MousePointer2,
  Hand,
  Square,
  SquareRoundCorner,
  Circle,
  Diamond,
  Triangle,
  Database,
  FileText,
  Cloud,
  User,
  Hexagon,
  StickyNote,
  Image,
  Table2,
  PanelTop,
  Group,
  Type,
  ChevronDown,
  ArrowUpRight,
  Pencil,
  Plus,
  Minus,
  Download,
  Maximize,
  FileUp,
  Workflow,
  Code,
  Columns3,
  Link2,
  Box,
  RectangleHorizontal,
  Eraser,
  Shapes,
  type LucideIcon,
} from 'lucide-react'
import { AssetDialog, libraryFile } from '../../library/assets'
import type { Asset } from '../../library/model'
import { pieceChoice, pieceInto } from '../../library/keep'
import { partPicker } from '../../work/part-picker'
import type { EditorProps } from '../../work/editor'
import { useInside, useItem } from '../../work/file'
import { accepts } from '../../work/files'
import { useFonts } from '../../work/draw'
import { Button, Menu, Dialog, Props, Tools, Top, toast, download, useCorner } from '../../work/parts'
import { between, newId, slot, withInside, type Item, type Edit } from '../../work/model'
import { colors, schema, type Page } from './schema'
import { draw } from './render'
import { parseMermaid } from './mermaid'
import { clone, erase, group, insertion, order } from './commands'
import { Canvas, type Prompt } from './canvas'
import { Shelf } from './shelf'
import { useHand } from '../../work/crew/hand'
import { diagramHand } from './crew'
import { Panel, title } from './panel'
import './diagram.css'
import { keepView, viewOf } from '../../work/spot'
import { Undo } from '../../work/undo'

type Tool = [string, LucideIcon, string?]
const symbols: Tool[] = [
  ['rectangle', Square, 'R'],
  ['rounded', SquareRoundCorner],
  ['ellipse', Circle, 'O'],
  ['diamond', Diamond, 'D'],
  ['parallelogram', RectangleHorizontal],
  ['cylinder', Database],
  ['document', FileText],
  ['cloud', Cloud],
  ['actor', User],
  ['hexagon', Hexagon],
  ['triangle', Triangle],
  ['note', StickyNote],
  ['icon', Box],
  ['picture', Image, 'Ctrl Shift K'],
  ['table', Table2],
  ['container', Group],
  ['swimlane', PanelTop],
]
const groups: Tool[][] = [
  [
    ['move', MousePointer2, 'V'],
    ['hand', Hand, 'H'],
    ['eraser', Eraser, 'E'],
  ],
  symbols,
  [['link', ArrowUpRight, 'A']],
  [['text', Type, 'T']],
  [['pencil', Pencil, 'P']],
]
const choice = ([value, Icon, hint]: Tool) => ({ value, label: title(value), icon: <Icon />, hint })
function Toolbar({ tool, pick, shelf, toggle }: { tool: string; pick: (v: string) => void; shelf: boolean; toggle(): void }) {
  const [last, remember] = useState<Record<number, string>>({})
  return (
    <Tools>
      {groups.map((list, i) => {
        const active = list.find(([v]) => v === tool),
          [name, Icon, key] = active ?? list.find(([v]) => v === last[i]) ?? list[0]
        const choose = (v: string) => {
          if (v !== 'picture') remember({ ...last, [i]: v })
          pick(v)
        }
        return (
          <span className="w-tool" data-many={list.length > 1 ? '' : undefined} data-on={active ? '' : undefined} key={i}>
            <Button tip={title(name)} keys={key} on={!!active} onClick={() => choose(name)}>
              <Icon />
            </Button>
            {i === 1 ? (
              <Button tip="More shapes" className="w-more" aria-expanded={shelf} onClick={toggle}>
                <ChevronDown />
              </Button>
            ) : (
              list.length > 1 && (
                <Menu
                  label="Move tools"
                  value={name}
                  options={list.map(choice)}
                  pick={choose}
                  button={(open) => (
                    <Button tip="More move tools" className="w-more" onClick={open}>
                      <ChevronDown />
                    </Button>
                  )}
                />
              )
            )}
            {!i && <hr />}
          </span>
        )
      })}
    </Tools>
  )
}
const starters = [
  {
    name: 'Flowchart',
    icon: Workflow,
    source:
      'flowchart LR\n Draft([Draft proposal]) --> Check{Approved?}\n Check -->|Yes| Publish([Publish])\n Check -->|No| Revise([Revise draft])\n Revise --> Check',
  },
  {
    name: 'Sequence',
    icon: Columns3,
    source:
      'sequenceDiagram\n participant Reader\n participant API\n participant Store\n Reader->>+API: Open file\n API->>+Store: Read revision\n Store-->>-API: Contents\n API-->>-Reader: Show file',
  },
  {
    name: 'Database',
    icon: Database,
    source: 'erDiagram\n Account {\n int id PK\n string name\n }\n Order {\n int id PK\n int account_id FK\n }\n Account ||--o{ Order : places',
  },
]
const downloads = [
  ['pdf', 'PDF'],
  ['drawio', 'draw.io'],
  ['xml', 'draw.io XML'],
  ['excalidraw', 'Excalidraw'],
  ['mmd', 'Mermaid'],
  ['svg', 'SVG'],
  ['png', 'PNG'],
]
export default function DiagramEditor(props: EditorProps) {
  const { file, part } = props
  const ids = useInside(file)
  const [report, notes] = useState<string[]>([])
  const page = useItem<Page>(file, part ?? ids.find((id) => file.get(id)?.type === 'page') ?? '')
  if (!page || page.type !== 'page') return null
  return (
    <>
      <Board key={page.id} {...props} page={page} notes={notes} />
      {report.length > 0 && (
        <Dialog title="Format notes" close={() => notes([])}>
          {report.map((s) => (
            <p key={s}>{s}</p>
          ))}
          <Button className="w-main" onClick={() => notes([])}>
            Done
          </Button>
        </Dialog>
      )}
    </>
  )
}
function Board({ file, page, select, selected, openPart, brand, notes }: EditorProps & { page: Page; notes: (lines: string[]) => void }) {
  const host = useRef<HTMLDivElement>(null),
    corner = useCorner(),
    canvas = useRef<Canvas>(undefined),
    image = useRef<HTMLInputElement>(null),
    upload = useRef<HTMLInputElement>(null)
  const [library, openLibrary] = useState(false)
  const [tool, pick] = useState('move'),
    [offer, show] = useState<Prompt>(),
    [menu, openMenu] = useState<{ x: number; y: number }>(),
    [shelf, openShelf] = useState(false),
    percent = useRef<HTMLSpanElement>(null),
    [empty, blank] = useState(false),
    [dialog, edit] = useState(false),
    [error, fail] = useState('')
  const fonts = useFonts(),
    pages = file.in().filter((i) => i.type === 'page')
  const text = useRef<HTMLTextAreaElement>(null)
  const toggle = () => openShelf((v) => !v)
  function go(id: string) {
    select([])
    openPart(id)
  }
  function openText() {
    edit(true)
    fail('')
  }
  function take(list: Item[], replace = false) {
    const roots = list.filter((i) => i.type === 'page')
    if (!roots.length) return
    const edits: Edit[] = [],
      current = canvas.current
    let at = pages.at(-1)?.at,
      first = ''
    for (const [index, root] of roots.entries()) {
      const ids = new Set([root.id])
      for (let depth = 0; depth < 60; depth++) {
        const before = ids.size
        for (const n of list) if (n.in && ids.has(n.in)) ids.add(n.id)
        if (before === ids.size) break
      }
      const use = replace && !index && !file.in(page.id).length,
        id = use ? page.id : newId()
      if (!first) first = id
      const { id: _, type, at: order, ...fields } = root
      if (root.syntax) fields.name = use ? page.name : 'Page ' + (pages.length + index + 1)
      if (use) edits.push({ id, set: fields })
      else edits.push({ id, data: { ...fields, type, at: (at = between(at)) } })
      const result = clone(
        file,
        list.filter((n) => n.in && ids.has(n.in)),
        id,
        { x: 0, y: 0 },
        true,
      )
      edits.push(...result.edits)
    }
    file.edit(edits, 'Inserted diagram')
    go(first)
    if (first === page.id) requestAnimationFrame(() => current?.fit())
  }
  function insert(source: string, starter = false) {
    try {
      const result = parseMermaid(source)
      if (starter)
        for (const n of result.items) {
          if (n.shape === 'diamond') Object.assign(n, { fill: '#fff2cd', stroke: '#9b7021', role: 'Decision' })
          if (n.id === 'Publish') Object.assign(n, { fill: '#def6e9', stroke: '#267557', role: 'Complete' })
          if (n.id === 'Draft') Object.assign(n, { fill: '#e4edff', stroke: '#4266a4', role: 'Start' })
        }
      for (const { id, type, in: parent, at, ...fields } of result.items) schema[type as keyof typeof schema].parse(fields)
      take(result.items, true)
      edit(false)
      notes(result.notes)
    } catch (err) {
      fail(String(err).slice(0, 320))
    }
  }
  async function addImage(blob: Blob, asset?: Asset, at?: { x: number; y: number }) {
    try {
      const id = await file.upload(blob),
        c = canvas.current
      const ratio = (asset?.width ?? 240) / (asset?.height ?? 160)
      const size = at || asset?.id.startsWith('logo-') ? 72 : 160
      c?.place({ tool: 'picture', data: { picture: id, w: Math.min(size * 1.5, size * ratio), h: Math.min(size, (size * 1.5) / ratio) } }, at)
    } catch (err) {
      if (asset) throw err
      toast.show(String(err))
    }
  }
  async function read(blob: File) {
    try {
      const { formats } = await import('./files'),
        format = formats.find((f) => f.ext === blob.name.split('.').at(-1)?.toLowerCase())
      if (!format?.read) throw Error('Choose a draw.io, Excalidraw or Mermaid file.')
      const result = await format.read(new Uint8Array(await blob.arrayBuffer()), {
        name: blob.name,
        keep: (b) => file.upload(new Blob([b as BlobPart], { type: b[0] === 60 ? 'image/svg+xml' : 'image/png' })),
      })
      take(result.items, true)
      notes(result.notes)
    } catch (err) {
      toast.show(String(err))
    }
  }
  async function paste(e: ClipboardEvent) {
    const data = e.clipboardData,
      c = canvas.current
    if (!data || !c) return
    e.preventDefault()
    try {
      const internal = data.getData('application/x-hyperflow-diagram'),
        value = data.getData('text/plain').trim()
      if (internal) {
        const list: Item[] = JSON.parse(internal)
        for (const { type, id, at, in: parent, ...fields } of list) {
          if (!['shape', 'table', 'link', 'ink', 'group'].includes(type) || !schema[type as keyof typeof schema].safeParse(fields).success)
            throw Error('Invalid diagram selection.')
        }
        c.duplicate(list)
      } else if (data.files[0]?.type.startsWith('image/')) await addImage(data.files[0])
      else if (/^(flowchart|graph |sequenceDiagram|classDiagram|stateDiagram|erDiagram|mindmap)/.test(value)) insert(value)
      else if (/^<(mxfile|mxGraphModel|mxlibrary)/.test(value) || /^\{\s*"type":\s*"excalidraw/.test(value))
        await read(new File([value], value.startsWith('<') ? 'Clipboard.xml' : 'Clipboard.excalidraw'))
      else if (value) c.add('rounded', c.middle(), undefined, { text: [{ text: value.slice(0, 100000) }] })
    } catch (err) {
      toast.show(String(err))
    }
  }
  async function save(ext: string) {
    try {
      if (ext === 'pdf') {
        const { savePDF } = await import('../../work/pdf')
        await savePDF(file, (tools) => pages.map((p) => draw(file.items, p.id, tools)))
      } else if (ext === 'svg' || ext === 'png') {
        const { snapshot, png } = await import('./snapshot')
        const drawing = await snapshot(file, page.id)
        download(ext === 'svg' ? drawing.svg : await png(drawing), file.about.name + '.' + ext, ext === 'svg' ? 'image/svg+xml' : 'image/png')
      } else if (ext === 'mmd' || (ext === 'excalidraw' && pages[0]?.exchange !== 'excalidraw-library')) {
        const { formats } = await import('./files')
        const format = formats.find((f) => f.ext === ext)!
        const ids = withInside(file.items.values(), [page.id])
        const items = new Map([...file.items].filter(([id]) => ids.has(id)))
        const result = await format.write!(items, {
          name: file.about.name,
          tools: canvas.current!.tools,
          async picture(id) {
            const response = await fetch(file.picture(id))
            if (response.ok)
              return {
                bytes: new Uint8Array(await response.arrayBuffer()),
                type: response.headers.get('content-type')?.includes('svg') ? 'image/svg+xml' : 'image/png',
              }
          },
        })
        download(result.data, file.about.name + '.' + ext, format.mime)
        notes([...(pages.length > 1 ? ['Only the current page was exported.'] : []), ...result.notes])
      } else {
        const { writeOut } = await import('../../work/bring')
        const result = await writeOut(file, ext)
        download(result.blob, result.name)
        notes(result.notes)
      }
    } catch (err) {
      toast.show(String(err))
    }
  }
  useLayoutEffect(() => {
    const c = new Canvas(host.current!, file, page, {
      select,
      pick,
      offer: show,
      menu: openMenu,
      zoom: (z) => {
        if (percent.current) percent.current.textContent = z + '%'
        if (canvas.current) keepView(file.id, canvas.current.view, page.id)
      },
      empty: blank,
      image: () => image.current?.click(),
      paste,
    })
    const seen = viewOf<Canvas['view']>(file.id, page.id)
    if (seen) c.look(seen)
    canvas.current = c
    return () => {
      c.destroy()
      canvas.current = undefined
    }
  }, [file, page.id])
  useHand(file, useMemo(() => diagramHand(file, () => canvas.current), [file]))
  useLayoutEffect(() => {
    const c = canvas.current!
    c.selection = selected
    c.overlay()
  }, [selected])
  useEffect(() => {
    if (fonts) canvas.current?.rebuild(true)
  }, [fonts])
  function choose(v: string) {
    if (v === 'picture') image.current?.click()
    else canvas.current?.pick(v)
  }
  function act(v: string) {
    const c = canvas.current
    if (!c) return
    if (v === 'write') c.write(selected[0])
    else if (v === 'copy') c.duplicate()
    else if (v === 'link') {
      const edit = insertion(file, page.id, { type: 'link', from: { id: selected[0] }, to: { id: selected[1] } })
      file.edit([edit], 'Connected shapes')
      c.select([edit.id])
    } else if (v === 'front' || v === 'back') order(file, selected, v === 'front')
    else if (v === 'group') c.select(group(file, c.s, selected))
    else if (v === 'lock') {
      const locked = !file.get(selected[0])?.locked
      file.edit(selected.map((id) => ({ id, set: { locked } })), locked ? 'Locked shapes' : 'Unlocked shapes')
    } else if (v === 'delete') {
      erase(file, c.s, selected)
      c.select([])
    } else if (v === 'all') c.select([...c.s.nodes.values()].filter((n) => n.in === page.id).map((n) => n.id))
    else if (v === 'tidy') void c.tidy(page.direction ?? 'LR')
    else if (v === 'fit') c.fit()
    else if (v === 'shapes') toggle()
    else openText()
  }
  function pageAction(v: string) {
    if (v === '@new') {
      const id = newId()
      file.edit([{ id, data: { type: 'page', name: 'Page ' + (pages.length + 1), at: slot(file.in()), look: page.look } }], 'Added a page')
      go(id)
    } else if (v === '@pieces') pieceInto(file, { part: page.id, ...canvas.current?.middle() }, (ids) => (file.get(ids[0])?.type === 'page' ? go(ids[0]) : select(ids)))
    else if (v === '@link') partPicker.open({ file, where: { part: page.id, ...canvas.current?.middle() }, done: (id) => select([id]) })
    else if (v === '@import') upload.current?.click()
    else if (v === '@text') openText()
    else if (v === '@delete' && pages.length > 1) {
      file.edit([{ id: page.id, drop: true }], 'Removed page')
      go(pages.find((p) => p.id !== page.id)!.id)
    } else go(v)
  }
  return (
    <>
      <div className="diagram-canvas" ref={host} tabIndex={0} role="application" aria-label="Diagram canvas">
        {/* WebKit lays a whole drawing out anew when the drawing itself is moved, so the box around it is. */}
        <div className="diagram-world">
          <svg xmlns="http://www.w3.org/2000/svg">
            <g className="diagram-layer" />
            <g className="diagram-handles" />
            <g className="diagram-helper" />
          </svg>
        </div>
      </div>
      {!file.readOnly && empty && tool === 'move' && (
        <div className="diagram-start">
          <div className="diagram-samples">
            <Button tip="Shapes" on={shelf} onClick={toggle}>
              <Shapes />
              Shapes
            </Button>
            {starters.map(({ name, source, icon: Icon }) => (
              <Button tip={name} key={name} onClick={() => insert(source, true)}>
                <Icon />
                {name}
              </Button>
            ))}
            <Button tip="From Mermaid" onClick={openText}>
              <Code />
              Mermaid
            </Button>
          </div>
        </div>
      )}
      <div className="diagram-pages">
        <Menu
          label="Pages"
          value={page.id}
          options={[
            ...pages.map((p) => ({ value: p.id, label: String(p.name) })),
            ...(!file.readOnly
              ? [
                  '-' as const,
                  { value: '@new', label: 'New page', icon: <Plus /> },
                  { value: '@import', label: 'Import diagram', icon: <FileUp /> },
                  { value: '@link', label: 'From a file…', icon: <Link2 /> },
                  { ...pieceChoice, value: '@pieces' },
                  { value: '@text', label: 'From Mermaid', icon: <Code /> },
                  { value: '@delete', label: 'Delete page', danger: true, disabled: pages.length < 2 },
                ]
              : []),
          ]}
          pick={pageAction}
          button={(open) => (
            <Button tip="Pages" onClick={open}>
              <span>{page.name}</span>
              <ChevronDown />
            </Button>
          )}
        />
        {!file.readOnly && (
          <Button tip="Add page" onClick={() => pageAction('@new')}>
            <Plus />
          </Button>
        )}
      </div>
      <div className="diagram-zoom" ref={corner}>
        <Undo file={file} />
        <Button
          tip="Zoom out"
          onClick={() => {
            const c = canvas.current!
            c.zoom(c.z * 0.8)
          }}
        >
          <Minus />
        </Button>
        <Button tip="Actual size" keys="Ctrl 0" onClick={() => canvas.current?.zoom(1)}>
          <span ref={percent}>100%</span>
        </Button>
        <Button
          tip="Zoom in"
          onClick={() => {
            const c = canvas.current!
            c.zoom(c.z * 1.25)
          }}
        >
          <Plus />
        </Button>
        <Button tip="Fit all" keys="Shift 1" onClick={() => canvas.current?.fit()}>
          <Maximize />
        </Button>
      </div>
      <Top>
        <Menu
          label="Download diagram"
          options={downloads.map(([value, label]) => ({ value, label: label + ' (.' + value + ')' }))}
          pick={save}
          button={(open) => (
            <Button tip="Download" onClick={open}>
              <Download />
            </Button>
          )}
        />
      </Top>
      {!file.readOnly && (
        <>
          <Props>
            <Panel file={file} ids={selected} page={page} canvas={() => canvas.current} importText={openText} />
          </Props>
          {shelf && (
            <Shelf
              canvas={() => canvas.current}
              insert={async (asset, version, at) => addImage(await libraryFile(asset, version), asset, at)}
              all={() => openLibrary(true)}
              close={toggle}
            />
          )}
          <Toolbar tool={tool} pick={choose} shelf={shelf} toggle={toggle} />
          {library && <AssetDialog shelf="graphics" close={() => openLibrary(false)} add={addImage} />}
          <input
            type="file"
            hidden
            ref={upload}
            aria-label="Import diagram"
            accept={accepts('diagram')}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void read(f)
              e.target.value = ''
            }}
          />
          <input
            type="file"
            hidden
            ref={image}
            aria-label="Insert picture"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void addImage(f)
              e.target.value = ''
            }}
          />
          {offer && (
            <Menu
              label="Connect to"
              at={offer}
              close={() => show(undefined)}
              options={[...symbols.slice(0, 7).map(([value, icon]) => choice([value, icon])), { value: '@free', label: 'Free end' }]}
              pick={(value) => {
                if (value === '@free') file.edit([insertion(file, page.id, { type: 'link', from: offer.from, to: offer.p })], 'Added a link')
                else canvas.current?.add(value, offer.p, offer.from)
              }}
            />
          )}
          {menu && (
            <Menu
              label="Diagram"
              at={menu}
              close={() => openMenu(undefined)}
              options={
                selected.length
                  ? [
                      { value: 'write', label: 'Edit text', hint: 'F2', disabled: selected.length > 1 },
                      { value: 'copy', label: 'Duplicate', hint: 'Ctrl D' },
                      ...(selected.length === 2 ? [{ value: 'link', label: 'Connect them', hint: 'L' }] : []),
                      '-',
                      { value: 'front', label: 'Bring to front' },
                      { value: 'back', label: 'Send to back' },
                      ...(selected.length > 1 ? [{ value: 'group', label: 'Group', hint: 'Ctrl G' }] : file.get(selected[0])?.type === 'group' ? [{ value: 'group', label: 'Ungroup', hint: 'Ctrl G' }] : []),
                      { value: 'lock', label: file.get(selected[0])?.locked ? 'Unlock' : 'Lock' },
                      '-',
                      { value: 'delete', label: 'Delete', hint: 'Del', danger: true },
                    ]
                  : [
                      { value: 'all', label: 'Select all', hint: 'Ctrl A', disabled: empty },
                      { value: 'tidy', label: 'Tidy up', disabled: empty },
                      { value: 'fit', label: 'Show everything', hint: 'Shift 1', disabled: empty },
                      '-',
                      { value: 'shapes', label: shelf ? 'Hide shapes' : 'Show shapes' },
                      { value: 'mermaid', label: 'From Mermaid' },
                    ]
              }
              pick={act}
            />
          )}
          {dialog && (
            <Dialog title="From Mermaid" close={() => edit(false)} wide>
              <textarea className="diagram-source" ref={text} aria-label="Mermaid source" defaultValue={starters[0].source} spellCheck={false} />
              {error && <p role="alert">{error}</p>}
              <Button className="w-main" onClick={() => insert(text.current!.value)}>
                {empty ? 'Insert diagram' : 'Insert on a new page'}
              </Button>
            </Dialog>
          )}
        </>
      )}
    </>
  )
}
