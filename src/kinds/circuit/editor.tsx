import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Cable, Code2, Cpu, Download, Eye, Hand, List, Maximize, Minus, MousePointer2, PanelBottom, Plus, TriangleAlert, Type } from 'lucide-react'
import { pieceChoice, pieceInto } from '../../library/keep'
import { useHand } from '../../work/crew/hand'
import type { EditorProps } from '../../work/editor'
import { useAll } from '../../work/file'
import { Button, Menu, Props, Tools, Top, download, toast, useCorner } from '../../work/parts'
import { keepView, viewOf } from '../../work/spot'
import { Undo } from '../../work/undo'
import { Canvas, natural } from './canvas'
import { circuitHand } from './crew'
import { Lists } from './lists'
import { Panel, useProblems } from './panel'
import { Picture, Shelf } from './shelf'
import { artFor } from './render'
import { partOf } from './parts/index'
import { findLoops, instrument, keepNumber, type Knob } from './control'
import { Play, usePlay, type LoopNow } from './play'
import { guess } from './sim/world'
import { newId, slot, type Items } from '../../work/model'
import { Drawer, RunBar } from './run'
import './circuit.css'
import './live.css'

import CodeView from './code'

type Tip = Parameters<ConstructorParameters<typeof Canvas>[2]['tell']>[0]
const tools = [
  ['move', 'Choose and move', 'V', MousePointer2],
  ['hand', 'Move the view', 'H', Hand],
  ['wire', 'Wire', 'W', Cable],
  ['note', 'Note', 'T', Type],
] as const
const views = [
  ['wiring', 'Wiring', Cable],
  ['above', 'From above', Eye],
  ['code', 'Code', Code2],
  ['lists', 'Lists', List],
] as const
const saves = [
  { value: 'png', label: 'Picture (.png)' },
  { value: 'svg', label: 'Drawing (.svg)' },
  { value: 'pdf', label: 'PDF' },
  '-' as const,
  { value: 'csv', label: 'Wiring table (.csv)' },
  { value: 'zip', label: 'Arduino sketch (.zip)' },
]
function loopsIn(items: Items): LoopNow[] {
  const by = new Map<string, { name: string; text: string }[]>()
  for (const i of items.values()) if (i.type === 'code') by.set(String(i.for), [...(by.get(String(i.for)) ?? []), { name: String(i.name), text: String(i.text) }])
  return [...by].flatMap(([board, files]) => instrument(files).loops.map((l) => ({ ...l, board })))
}
export default function CircuitEditor({ file, selected, select }: EditorProps) {
  const host = useRef<HTMLDivElement>(null),
    corner = useCorner(),
    canvas = useRef<Canvas>(undefined),
    percent = useRef<HTMLSpanElement>(null)
  const [tool, pick] = useState('move'),
    [view, show] = useState<string>(() => viewOf<{ view: string }>(file.id, 'views')?.view ?? 'wiring'),
    [tip, tell] = useState<Tip>(),
    [menu, openMenu] = useState<{ x: number; y: number }>()
  const size = useAll(file, () => [...file.items.values()].filter((i) => i.type === 'part').length),
    [shelf, openShelf] = useState(() => !file.readOnly && innerWidth > 1000),
    problems = useProblems(file),
    [play] = useState(() => new Play(file)),
    [drawer, openDrawer] = useState(false),
    [spot, setSpot] = useState<{ board: string; file: string; line: number }>()
  usePlay(play)
  // Of the program that runs, and before that of the one in the file.
  const loops = !drawer ? [] : play.on ? Object.entries(play.now.boards).flatMap(([board, b]) => (b.loops ?? []).map((l) => ({ ...l, board }))) : loopsIn(file.items)
  // Who warms, wets or lights a sensor here: those that do, and those that could.
  const links = !loops.length ? [] : [...file.items.values()].filter((i) => i.type === 'world'),
    called = (id: string) => String(file.get(id)?.name ?? partOf.get(String(file.get(id)?.part))?.short ?? id),
    world = !loops.length ? [] : guess(file.items, undefined, loops[0].on === 'above').slice(0, 4).map((g) => {
      const is = links.find((i) => i.by === g.by && i.on === g.on && i.feel === g.feel)
      return {
        label: called(g.by) + ' changes the ' + g.feel + ' of ' + called(g.on),
        on: !!is,
        set: (on: boolean) => {
          file.edit([on ? { id: newId(), data: { type: 'world', ...g, at: slot([...file.items.values()]) } } : { id: is!.id, drop: true }], on ? 'Let ' + called(g.by) + ' act' : 'Stopped ' + called(g.by))
          if (play.on) void file.flush().then(() => play.ask({ do: 'world' }))
        },
      }
    })
  function keep(l: LoopNow, knob: Knob, value: number, gain?: 'p' | 'i' | 'd') {
    const code = [...file.items.values()].find((i) => i.type === 'code' && i.for === l.board && i.name === l.file),
      // Found again, because the text may have changed since the build.
      now = code && findLoops(String(code.text)).find((o) => o.line === l.line && o.kind === l.kind),
      same = now && (gain ? now.gains?.[gain] : now.limits.find((k) => k.name === knob.name)),
      text = same && keepNumber(String(code!.text), same, value, l.library, gain)
    if (!text) return false
    file.edit([{ id: code!.id, set: { text } }], 'Set ' + knob.name + ' to ' + value)
    return true
  }
  const boards = [...file.items.values()].flatMap((i) => (i.type === 'part' && partOf.get(String(i.part))?.chip ? [{ id: i.id, name: String(i.name ?? partOf.get(String(i.part))!.name) }] : [])),
    drawn = view === 'wiring' || view === 'above'
  const marks = useMemo(() => new Map(Object.entries(play.now.boards).map(([id, b]) => [id, b.troubles])), [play.now.boards])
  const failed = play.now.state === 'failed'
  const turnTo = (v: string) => {
    show(v)
    keepView(file.id, { view: v }, 'views')
  }
  const go = (id: string) => {
    if (!drawn) turnTo('wiring')
    canvas.current?.select([id])
    requestAnimationFrame(() => canvas.current?.reveal(id))
  }
  useLayoutEffect(() => {
    const c = new Canvas(host.current!, file, {
      select,
      pick,
      menu: openMenu,
      tell,
      zoom: (z) => {
        if (percent.current) percent.current.textContent = z + '%'
      },
      rest: () => {
        if (canvas.current) keepView(file.id, { ...canvas.current.view, w: innerWidth }, 'wiring')
      },
    })
    const seen = viewOf<Canvas['view'] & { w: number }>(file.id, 'wiring')
    // Where it was left, unless the window has another size now.
    if (seen?.z && Math.abs((seen.w ?? 0) - innerWidth) < 300) c.look(seen as Canvas['view'])
    c.lookFrom(view === 'above')
    canvas.current = c
    c.play = play
    play.onFrame = (shown) => c.life.frame(shown)
    c.life.frame([...play.shown])
    return () => {
      play.onFrame = undefined
      c.destroy()
      canvas.current = undefined
    }
  }, [file])
  useHand(file, useMemo(() => circuitHand(file, () => canvas.current), [file]))
  useLayoutEffect(() => {
    const c = canvas.current!
    if (c.selection === selected) return
    c.selection = selected
    c.marks()
  }, [selected])
  useEffect(() => canvas.current?.warn(problems), [problems])
  useEffect(() => () => play.destroy(), [play])
  const { state } = play.now
  const locked = play.on || play.busy
  useLayoutEffect(() => {
    if (!locked) return
    const c = canvas.current!
    c.cancel()
    c.pick('move')
    c.point_at()
    openMenu(undefined)
    file.allowEdit = edits => edits.every(e => {
      const type = 'data' in e ? e.data.type : file.get(e.id)?.type
      return type === 'code' || type === 'world'
    })
    return () => { file.allowEdit = undefined }
  }, [locked, file])
  useEffect(() => {
    const { life } = canvas.current!
    if (state === 'running') life.pause(false)
    else if (state === 'paused') life.pause(true)
    else life.rest()
    if (state === 'running' || state === 'failed') openDrawer(true)
  }, [state])
  useEffect(() => canvas.current?.life.label(selected), [selected])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F5' || e.ctrlKey || file.readOnly) return
      e.preventDefault()
      void (play.on || play.busy ? play.ask({ do: 'stop' }) : play.start()).catch((e) => toast.show(e.message))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [play, file])
  const seen = useRef(false)
  if (!drawer) seen.current = !!canvas.current?.whole()
  useLayoutEffect(() => {
    // The drawer covers what could be seen before.
    if (drawer && seen.current && !canvas.current?.whole()) canvas.current?.fit()
  }, [drawer])
  useLayoutEffect(() => {
    const c = canvas.current!
    c.lookFrom(view === 'above')
    if (view !== 'code') return
    // The program stands beside the drawing, which goes back to its place afterwards.
    const was = c.view
    c.fit()
    return () => {
      if (canvas.current === c) requestAnimationFrame(() => c.look(was))
    }
  }, [view])
  async function save(ext: string) {
    try {
      if (ext === 'png' || ext === 'svg' || ext === 'pdf') {
        await artFor([...file.items.values()].flatMap((i) => (i.type === 'part' ? [String(i.part)] : [])))
        const { snapshot, png } = await import('../diagram/snapshot')
        const drawing = await snapshot(file, view === 'above' ? 'above' : undefined)
        if (ext === 'pdf') return void (await (await import('../../work/pdf')).savePDF(file, () => [drawing]))
        return download(ext === 'svg' ? drawing.svg : await png(drawing), file.about.name + '.' + ext, ext === 'svg' ? 'image/svg+xml' : 'image/png')
      }
      const { writeOut } = await import('../../work/bring'),
        made = await writeOut(file, ext)
      download(made.blob, made.name)
      if (made.notes.length) toast.show(made.notes.join(' '))
    } catch (e) {
      toast.show(e instanceof Error ? e.message : String(e))
    }
  }
  const c = () => canvas.current!
  function act(v: string) {
    if (v === 'copy') c().copy()
    else if (v === 'turn') c().turn()
    else if (v === 'back') c().turn(true)
    else if (v === 'flip') c().flip()
    else if (v === 'delete') c().remove()
    else if (v === 'lock') {
      const locked = !file.get(selected[0])?.locked
      file.edit(selected.filter((id) => file.get(id)?.type === 'part').map((id) => ({ id, set: { locked: locked || null } })), locked ? 'Locked parts' : 'Unlocked parts')
    } else if (v === 'all') c().select([...file.items.values()].filter((i) => i.type === 'part' || i.type === 'note').map((i) => i.id))
    else if (v === 'fit') c().fit()
    else if (v === 'parts') openShelf(!shelf)
    else if (v === 'pieces') {
      const [x, y] = c().middle()
      pieceInto(file, { x, y }, (ids) => c().select(ids))
    }
  }
  const wires = selected.length > 0 && selected.every((id) => file.get(id)?.type === 'wire')
  return (
    <>
      <div className="circuit-canvas" ref={host} tabIndex={0} role="application" aria-label="Circuit" hidden={view === 'lists'}>
        {/* WebKit lays a whole drawing out anew when the drawing itself is moved, so the box around it is. What changes under the pointer is painted apart from the parts. */}
        <div className="circuit-world">
          <svg xmlns="http://www.w3.org/2000/svg">
            <defs data-layer="defs" />
            <g data-layer="boards" />
            <g data-layer="parts" />
            <g data-layer="words" />
          </svg>
          <svg xmlns="http://www.w3.org/2000/svg">
            <g data-layer="wires" />
          </svg>
          <svg xmlns="http://www.w3.org/2000/svg">
            <g data-layer="ink" />
            <g data-layer="helper" />
          </svg>
        </div>
        <div className="circuit-hand" />
        {tip && (
          <div className="circuit-tip" style={{ left: tip.x, top: tip.y }}>
            <b>{tip.name}</b>
            {tip.does && <span>{tip.does}</span>}
            {tip.net && (
              <span>
                <i style={{ background: tip.ink }} />
                {tip.net}
              </span>
            )}
          </div>
        )}
      </div>
      {view === 'lists' && <Lists file={file} go={go} />}
      {view === 'code' && (
        <div className="circuit-program">
          <CodeView file={file} marks={marks} spot={spot} pin={(end) => canvas.current?.shine(end)} />
        </div>
      )}
      {drawer && !file.readOnly && (
        <Drawer
          play={play}
          boards={boards}
          loops={loops}
          keep={keep}
          world={world}
          close={() => openDrawer(false)}
          go={(board, name, line) => {
            turnTo('code')
            setSpot({ board, file: name, line })
          }}
        />
      )}
      {!locked && drawn && !size && !file.readOnly && (
        <div className="circuit-start">
          <div>
            {['arduino-uno-r3', 'esp32-devkit-v1', 'breadboard-half'].map((id) => (
              <button type="button" key={id} onClick={() => c().add(id)}>
                <Picture part={id} />
                {{ 'arduino-uno-r3': 'Arduino Uno', 'esp32-devkit-v1': 'ESP32', 'breadboard-half': 'Breadboard' }[id]}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="circuit-top">
        <nav className="circuit-views" aria-label="Views">
          {views.map(([value, label, Icon]) => (
            <button type="button" key={value} aria-pressed={view === value} aria-label={label}
              data-error={value === 'code' && failed || undefined}
              title={value === 'code' && failed ? 'Code · Build failed' : label}
              onClick={() => {
                turnTo(value)
                if (value === 'code' && failed) openDrawer(true)
              }}>
              <Icon />
              <span>{label}</span>
            </button>
          ))}
          {!file.readOnly && (
            <>
              <hr />
              <RunBar play={play} />
              <Button tip="What the boards say" className="circuit-more" on={drawer} onClick={() => openDrawer(!drawer)}>
                <PanelBottom />
              </Button>
            </>
          )}
        </nav>
        {!locked && !file.readOnly && !shelf && drawn && (
          <div className="circuit-add">
            <Button tip="Parts" onClick={() => openShelf(true)}>
              <Cpu />
              Parts
            </Button>
          </div>
        )}
      </div>
      {drawn && (
        <div className="circuit-zoom" ref={corner}>
          {!locked && <Undo file={file} />}
          <Button tip="Zoom out" onClick={() => c().zoom(c().z * 0.8)}>
            <Minus />
          </Button>
          <Button tip="Actual size" keys="Ctrl 0" onClick={() => c().zoom(natural)}>
            <span ref={percent}>{canvas.current ? Math.round((canvas.current.z / natural) * 100) : 100}%</span>
          </Button>
          <Button tip="Zoom in" onClick={() => c().zoom(c().z * 1.25)}>
            <Plus />
          </Button>
          <Button tip="Fit all" keys="Shift 1" onClick={() => c().fit()}>
            <Maximize />
          </Button>
        </div>
      )}
      <Top>
        <Menu
          label="Download circuit"
          options={saves}
          pick={(v) => void save(v)}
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
            <Panel file={file} ids={selected} problems={problems} canvas={() => canvas.current} go={go} play={play} />
          </Props>
          {!locked && drawn && (
            <Tools>
              {tools.map(([value, label, key, Icon]) => (
                <Button key={value} tip={label} keys={key} on={tool === value} onClick={() => c().pick(value)}>
                  <Icon />
                </Button>
              ))}
              {problems.length > 0 && (
                <>
                  <hr />
                  <Button tip={problems.length === 1 ? 'One thing to look at' : problems.length + ' things to look at'} className="circuit-count" onClick={() => c().select([])}>
                    <TriangleAlert />
                    {problems.length}
                  </Button>
                </>
              )}
            </Tools>
          )}
          {!locked && shelf && drawn && <Shelf canvas={() => canvas.current} close={() => openShelf(false)} />}
          {!locked && menu && (
            <Menu
              label="Circuit"
              at={menu}
              close={() => openMenu(undefined)}
              options={
                selected.length
                  ? [
                      ...(wires ? [] : [{ value: 'copy', label: 'Duplicate', hint: 'Ctrl D' }, { value: 'turn', label: 'Turn', hint: 'R' }, { value: 'back', label: 'Turn back', hint: 'Shift R' }, { value: 'flip', label: 'Mirror', hint: 'X' }, { value: 'lock', label: file.get(selected[0])?.locked ? 'Unlock' : 'Lock' }, '-' as const]),
                      { value: 'delete', label: 'Remove', hint: 'Del', danger: true },
                    ]
                  : [
                      { value: 'all', label: 'Select all', hint: 'Ctrl A', disabled: !size },
                      { value: 'fit', label: 'Show everything', hint: 'Shift 1', disabled: !size },
                      '-',
                      { value: 'parts', label: shelf ? 'Hide parts' : 'Show parts' },
                      { ...pieceChoice, value: 'pieces' },
                    ]
              }
              pick={act}
            />
          )}
        </>
      )}
    </>
  )
}
