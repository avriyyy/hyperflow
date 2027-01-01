import { ArrowLeft, ArrowUpRight, ClipboardPaste, Component, Copy, FileUp, Focus, Pencil, Plus, Replace, Search, Tags, Trash2 } from 'lucide-react'
import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { Button, Menu, Select, type Choice } from '../work/parts'
import { Dock } from './dock'
import { related } from './gestures'
import { Mini } from './mini'
import { fileUrl, latest, type Asset, type Board, type Placement } from './model'
import { normalize, previewVariant } from './variants'

const last = (name: string) => name.slice(name.lastIndexOf('/') + 1).trim()
// Entries by the folder in their name, in the order they come in.
function byFolder<T>(list: T[], name: (v: T) => string) {
  const parts = new Map<string, T[]>()
  for (const v of list) {
    const n = name(v),
      at = n.lastIndexOf('/')
    const folder = at < 1 ? '' : n.slice(0, at).split('/').map((s) => s.trim()).join(' / ')
    parts.set(folder, [...(parts.get(folder) ?? []), v])
  }
  return [...parts].sort(([a], [b]) => Number(!!a) - Number(!!b))
}
export type Library = {
  components: Placement[]
  icons: Asset[]
  // The page a component lies on.
  page(c: Placement): Board
  uses(c: Placement): number
  here(c: Placement): number
  place(c: Placement, choices?: Record<string, string>): void
  goMain(c: Placement): void
  selectUses(c: Placement): void
  rename(c: Placement, name: string): void
  remove(c: Placement): void
  // Makes a component of what is selected, if that is possible.
  create?: () => void
  drag(e: DragEvent, c: Placement): void
  dragIcon(e: DragEvent, a: Asset): void
  dragEnd(): void
  iconUses(a: Asset): number
  iconOn(a: Asset): boolean
  placeIcon(a: Asset): void
  findIcon(a: Asset): void
  iconAct(a: Asset, action: string): void
  addIcon(how: 'Upload SVG' | 'Paste SVG markup' | 'Add from selection'): void
  shape: boolean
}

function Preview({ c, lib, back }: { c: Placement; lib: Library; back(): void }) {
  const axes = c.variants ?? []
  const [picked, choose] = useState<Record<string, string>>({})
  const choices = normalize(axes, { ...c.choices, ...picked })
  const board = lib.page(c)
  const key = JSON.stringify(choices)
  const items = useMemo(() => {
    const all = axes.length ? previewVariant(board.items, c, axes, choices) : board.items
    return related(all, [c.id]).filter((v) => v.graphic && (!v.hidden || v.id === c.id))
  }, [board.items, c, key])
  const uses = lib.uses(c),
    here = lib.here(c)
  return (
    <div className="cd-one">
      <Button className="w-text" onClick={back}>
        <ArrowLeft />
        All components
      </Button>
      <div className="cd-stage" draggable onDragStart={(e) => lib.drag(e, c)} onDragEnd={lib.dragEnd} title="Drag it to the canvas">
        <Mini items={items} />
      </div>
      <div>
        <h3>{last(c.graphic!.name)}</h3>
        <small>
          {Math.round(c.w)} × {Math.round(c.h)}
          {uses ? ' · used ' + (uses === 1 ? 'once' : uses + ' times') : ' · not used yet'}
        </small>
      </div>
      {axes.map((axis) => (
        <Select key={axis.id} label={axis.name} value={choices[axis.id]} options={axis.values.map((v) => ({ value: v.id, label: v.name }))} set={(v) => choose({ ...picked, [axis.id]: v })} />
      ))}
      <Button className="w-main" onClick={() => lib.place(c, axes.length ? choices : undefined)}>
        Insert
      </Button>
      <div className="cd-links">
        <Button className="w-text" onClick={() => lib.goMain(c)}>
          <ArrowUpRight />
          Main component
        </Button>
        {here > 0 && (
          <Button className="w-text" onClick={() => lib.selectUses(c)}>
            <Focus />
            {here === 1 ? 'Select it here' : 'Select ' + here + ' here'}
          </Button>
        )}
      </div>
    </div>
  )
}
export function ComponentsDock({ lib, close }: { lib: Library; close(): void }) {
  const [tab, turn] = useState<'components' | 'icons'>('components'),
    [query, seek] = useState(''),
    [one, look] = useState(''),
    [naming, name] = useState(''),
    [menu, point] = useState<{ x: number; y: number; c?: Placement; a?: Asset }>()
  const words = query.trim().toLowerCase()
  const shown = lib.components.filter((c) => c.graphic!.name.toLowerCase().includes(words)),
    icons = lib.icons.filter((a) => (a.title + ' ' + a.tags).toLowerCase().includes(words))
  const open = lib.components.find((c) => c.id === one)
  const choices = (): Choice[] => {
    if (menu!.c) {
      const here = lib.here(menu!.c)
      return [
        { value: 'place', label: 'Insert', icon: <Plus /> },
        { value: 'main', label: 'Go to main component', icon: <ArrowUpRight /> },
        { value: 'uses', label: 'Select all instances', icon: <Focus />, disabled: !here, hint: here ? String(here) : 'None here' },
        '-',
        { value: 'rename', label: 'Rename', icon: <Pencil />, hint: 'F2' },
        { value: 'delete', label: 'Delete component', icon: <Trash2 />, danger: true },
      ]
    }
    const vector = !!latest(menu!.a!).vector,
      uses = lib.iconUses(menu!.a!)
    return [
      { value: 'place', label: 'Insert', icon: <Plus /> },
      { value: 'uses', label: 'Select on this page', icon: <Focus />, disabled: !uses },
      '-',
      { value: 'Rename', label: 'Rename', icon: <Pencil />, hint: 'F2' },
      { value: 'Edit keywords', label: 'Edit keywords', icon: <Tags /> },
      { value: 'Replace SVG', label: 'Replace SVG', icon: <Replace /> },
      '-',
      { value: 'Copy SVG', label: 'Copy SVG', icon: <Copy />, disabled: !vector },
      { value: 'Copy name', label: 'Copy name', icon: <i className="w-blank" /> },
      ...(vector ? [{ value: 'Move to images', label: 'Move to images', icon: <i className="w-blank" /> }] : []),
      '-',
      { value: 'Delete', label: uses ? 'Delete (' + uses + ' placed)' : 'Delete', icon: <Trash2 />, danger: true },
    ]
  }
  const run = (v: string) => {
    const { c, a } = menu!
    if (a) return v === 'place' ? lib.placeIcon(a) : v === 'uses' ? lib.findIcon(a) : lib.iconAct(a, v)
    if (v === 'place') lib.place(c!)
    if (v === 'main') lib.goMain(c!)
    if (v === 'uses') lib.selectUses(c!)
    if (v === 'rename') name(c!.id)
    if (v === 'delete') lib.remove(c!)
  }
  let body: ReactNode
  if (tab === 'components')
    body = open ? (
      <Preview key={open.id} c={open} lib={lib} back={() => look('')} />
    ) : !lib.components.length ? (
      <div className="tk-start">
        <h3>Build it once, use it everywhere</h3>
        <p>A component is a layer with copies that follow it. Give it properties such as Size or Style, and every copy can choose its own.</p>
        <Button className="w-main" disabled={!lib.create} onClick={lib.create}>
          Create from selection
        </Button>
        {!lib.create && <p>Select a frame or a shape on the canvas first.</p>}
      </div>
    ) : (
      <div className="tk-list">
        {byFolder(shown, (c) => c.graphic!.name).map(([folder, list]) => (
          <section key={folder} aria-label={folder || 'Components'}>
            {folder && (
              <header>
                <h3>{folder}</h3>
              </header>
            )}
            <ul>
              {list.map((c) => {
                const n = lib.uses(c)
                return (
                  <li key={c.id} data-component={c.id}>
                    {naming === c.id ? (
                      <input
                        className="cd-name"
                        autoFocus
                        aria-label="Rename component"
                        maxLength={100}
                        defaultValue={c.graphic!.name}
                        onFocus={(e) => e.target.select()}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault()
                            e.currentTarget.value = c.graphic!.name
                          }
                          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                        }}
                        onBlur={(e) => {
                          name('')
                          const to = e.target.value.trim()
                          if (to && to !== c.graphic!.name) lib.rename(c, to)
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        className="tk-row"
                        title={c.graphic!.name}
                        draggable
                        onDragStart={(e) => lib.drag(e, c)}
                        onDragEnd={lib.dragEnd}
                        onClick={() => look(c.id)}
                        onDoubleClick={() => name(c.id)}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          point({ x: e.clientX, y: e.clientY, c })
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'F2') name(c.id)
                          if (e.key === 'Delete' || e.key === 'Backspace') lib.remove(c)
                        }}
                      >
                        <Component />
                        <span>{last(c.graphic!.name)}</span>
                        <small className="tk-value">{n || 'Unused'}</small>
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {!shown.length && <p className="w-none">No component matches “{query.trim()}”.</p>}
      </div>
    )
  else
    body = !lib.icons.length ? (
      <div className="tk-start">
        <h3>Icons this file shares</h3>
        <p>Add an SVG once and place it as often as you like. Replace it here and every copy changes.</p>
        <Button className="w-main" onClick={() => lib.addIcon('Upload SVG')}>
          Upload an SVG
        </Button>
        <Button onClick={() => lib.addIcon('Paste SVG markup')}>Paste SVG code</Button>
      </div>
    ) : (
      <div className="tk-list">
        {byFolder(icons, (a) => a.title).map(([folder, list]) => (
          <section key={folder} aria-label={folder || 'Icons'}>
            {folder && (
              <header>
                <h3>{folder}</h3>
              </header>
            )}
            <div className="cd-icons">
              {list.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  title={last(a.title)}
                  aria-label={'Insert ' + a.title}
                  data-on={lib.iconOn(a) || undefined}
                  draggable
                  onDragStart={(e) => lib.dragIcon(e, a)}
                  onDragEnd={lib.dragEnd}
                  onClick={() => lib.placeIcon(a)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    point({ x: e.clientX, y: e.clientY, a })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'F2') lib.iconAct(a, 'Rename')
                    if (e.key === 'Delete' || e.key === 'Backspace') lib.iconAct(a, 'Delete')
                  }}
                >
                  <img src={fileUrl(latest(a).file!)} alt="" draggable={false} loading="lazy" />
                </button>
              ))}
            </div>
          </section>
        ))}
        {!icons.length && <p className="w-none">No icon matches “{query.trim()}”.</p>}
      </div>
    )
  const any = tab === 'icons' ? lib.icons.length > 0 : lib.components.length > 0 && !open
  return (
    <Dock title="Components" close={close}>
      <div className="tk">
        <div className="tk-line">
          <div className="tk-themes" role="radiogroup" aria-label="What to show">
            {(['components', 'icons'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={tab === v}
                onClick={() => {
                  turn(v)
                  seek('')
                }}
              >
                {v === 'icons' ? 'Icons' : 'Components'}
              </button>
            ))}
          </div>
        </div>
        {any && (
          <div className="tk-line">
            <label className="w-search">
              <Search />
              <input
                type="search"
                aria-label={'Search ' + tab}
                placeholder={'Search ' + tab}
                value={query}
                onChange={(e) => seek(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault()
                    seek('')
                  }
                }}
              />
            </label>
            {tab === 'icons' ? (
              <Menu
                label="Add icon"
                options={[
                  { value: 'Upload SVG', label: 'Upload SVG', icon: <FileUp /> },
                  { value: 'Paste SVG markup', label: 'Paste SVG code', icon: <ClipboardPaste /> },
                  { value: 'Add from selection', label: 'From selected shape', icon: <Plus />, disabled: !lib.shape },
                ]}
                pick={(v) => lib.addIcon(v as 'Upload SVG')}
                button={(o) => (
                  <Button tip="Add icon" className="tk-add" onClick={o}>
                    <Plus />
                  </Button>
                )}
              />
            ) : (
              <Button tip={lib.create ? 'Create component from selection' : 'Select a layer to make a component'} className="tk-add" disabled={!lib.create} onClick={lib.create}>
                <Plus />
              </Button>
            )}
          </div>
        )}
        {body}
      </div>
      {menu && <Menu key={(menu.c ?? menu.a)!.id + menu.x + menu.y} label="Actions" at={menu} close={() => point(undefined)} options={choices()} pick={run} />}
    </Dock>
  )
}
