import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  ChevronDown,
  Download,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  ListTree,
  MessageSquarePlus,
  Minus,
  Paintbrush,
  Plus,
  Redo2,
  Search,
  Underline,
  Undo2,
  X,
} from 'lucide-react'
import type { EditorProps } from '../../work/editor'
import { Button, Dialog, Menu, Props, Select, Top, download, toast } from '../../work/parts'
import { Font } from '../../work/font'
import { useFonts } from '../../work/draw'
import { accepts } from '../../work/files'
import { newId, many } from '../../work/model'
import { accept, comment, type Comment } from '../../work/activity'
import { cellText, face, mm, plain, role, roles, split, words } from './data'
import { Layout, drawPage, sourceLinks, svgBox } from './layout'
import { marksOf, Prose } from './prose'
import { targetText } from './structure'
import { ReferencePanel } from './reference-panel'
import { EquationPanel } from './equation-panel'
import { prepareEquations } from './equations'
import { Cite, Sources } from './source-panel'
import { Ruler } from './ruler'
import { SpacingDialog, SpacingMenu } from './spacing'
import { Inspector, Find, options, title } from './panels'
import { logoFile } from '../../work/brand'
import { AssetDialog } from '../../library/assets'
import { idle, useHand } from '../../work/crew/hand'
import { docHand } from './crew'
import { inside } from '../../work/desk'
import { pieceInto } from '../../library/keep'
import { partPicker } from '../../work/part-picker'
import { ProgramDialog } from '../../work/program-dialog'
import { adopt } from './host'
import './doc.css'
import { keepView, viewOf } from '../../work/spot'
import { zoomBy } from '../../work/pinch'

const commands = [
  'file',
  'table',
  'image',
  'program',
  'graphics',
  'linked',
  'pieces',
  'page break',
  'section break',
  'line',
  'toc',
  'list of figures',
  'list of tables',
  'cross-reference',
  'citation',
  'equation',
  'bibliography',
  'sources',
  'signature',
  'footnote',
  'field',
  'heading1',
  'heading2',
  'quote',
  'code',
]
// The steps of the zoom buttons.
const sizes = [0.15, 0.2, 0.25, 0.33, 0.42, 0.5, 0.6, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]
function Pages({ engine: e }: { engine: Prose }) {
  const [cell, selectCell] = useState('')
  const l = e.layout,
    start = e.visibleStart,
    end = e.visibleEnd
  return Array.from({ length: Math.max(0, end - start) }, (_, i) => {
    const p = start + i,
      indices = [...(l.pages.get(p) ?? [])],
      { w, h } = l.pageAt(p),
      { x: left, y: top } = e.place(p)
    const xml = l
      .boxes(p, true)
      .map((box) => svgBox(box, l.tools))
      .join('')
    return (
      <div
        className="doc-page"
        key={p}
        data-page={p + 1}
        style={{ width: w, height: h, top, left }}
        onMouseDown={(ev) => {
          if (ev.target !== ev.currentTarget) return
          ev.preventDefault()
          const y = (ev.clientY - ev.currentTarget.getBoundingClientRect().top) / e.zoom
          let best = Infinity,
            id = '',
            offset = 0
          for (const idx of indices)
            for (const v of l.frames[idx].boxes)
              if (v.editable && v.p === p && Math.abs(v.y + v.h / 2 - y) < best) {
                best = Math.abs(v.y + v.h / 2 - y)
                id = e.book.blocks[idx].id
                offset = v.line!.to
              }
          if (id) {
            const top = e.scroll.scrollTop
            e.go(id, offset)
            e.scroll.scrollTop = top
          }
        }}
      >
        <svg width={w} height={h} aria-hidden="true" dangerouslySetInnerHTML={{ __html: xml }} />
        {indices.map((idx) => {
          const b = e.book.blocks[idx],
            boxes = l.frames[idx].boxes.filter((v) => v.p === p),
            notes = e.annotations.get(b.id)
          const top = boxes[0]?.y ?? 0
          const sources = boxes.flatMap(sourceLinks).filter(s => s.url)
          if (b.type === 'text' && !notes && !boxes[0]?.check && !sources.length) return null
          const x = Math.min(...boxes.map((v) => v.x)),
            right = Math.max(...boxes.map((v) => v.x + v.w)),
            bottom = Math.max(...boxes.map((v) => v.y + v.h))
          return (
            <div key={b.id}>
              {sources.map(({ id, url, title, x, y, w, h }, i) => (
                <a key={'source-' + i} className="doc-source-link" href={url} target="_blank" rel="noopener noreferrer"
                  title={url} aria-label={'Open source ' + (title || url)}
                  tabIndex={b.type === 'bibliography' && sources[i - 1]?.id === id ? -1 : 0}
                  style={{ left: x, top: y, width: w, height: h }} />
              ))}
              {b.type === 'table' &&
                !e.file.readOnly &&
                boxes
                  .filter((v) => v.cell)
                  .map((v) => {
                    const [row, col] = v.cell!,
                      key = b.id + '-' + row + '-' + col,
                      style = { top: v.y, left: v.x, width: v.w, height: v.h }
                    const text = plain(b.rows[row][col].runs)
                    const label = 'Edit row ' + (row + 1) + ' column ' + (col + 1)
                    return cell === key ? (
                      <textarea
                        key={key}
                        autoFocus
                        className="doc-cell"
                        aria-label={label}
                        style={style}
                        defaultValue={text}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Escape') {
                            ev.currentTarget.value = text
                            ev.currentTarget.blur()
                          }
                          if (ev.key === 'Enter' && !ev.shiftKey) ev.currentTarget.blur()
                        }}
                        onBlur={(ev) => {
                          const value = ev.target.value
                          if (value !== text) {
                            const rows = b.rows.map((a, i) =>
                              i === row ? a.map((c, j) => (j === col ? { ...c, runs: cellText(c, value) } : c)) : a,
                            )
                            e.file.edit([{ id: b.id, set: { rows } }], 'Edited cell')
                          }
                          selectCell('')
                        }}
                      />
                    ) : (
                      <button
                        key={key}
                        className="doc-target"
                        aria-label={label}
                        style={style}
                        onClick={() => {
                          e.select(b.id)
                          selectCell(key)
                        }}
                      />
                    )
                  })}
              {b.type !== 'text' && b.type !== 'table' && boxes.length > 0 && (
                <button
                  className="doc-target"
                  aria-label={'Edit ' + b.type}
                  aria-pressed={b.id === e.current}
                  style={{ top, left: x, width: right - x, height: bottom - top }}
                  onClick={() => e.select(b.id)}
                />
              )}
              {b.type === 'toc' && boxes.filter((box) => box.target && box.f?.align !== 'right').map((box, i) => (
                <button key={i} className="doc-target" aria-label={'Go to ' + l.structure.targets.get(box.target!)?.title}
                  style={{ top: box.y, left: box.x, width: Math.max(16, box.w), height: box.h }} onClick={() => e.go(box.target!)} />
              ))}
              {boxes[0]?.check && (
                <button
                  className="doc-target"
                  aria-label="Check item"
                  aria-pressed={!!b.checked}
                  style={{ top, left: x, width: 18, height: boxes[0].h }}
                  onClick={() => e.file.edit([{ id: b.id, set: { checked: !b.checked } }], 'Checked item')}
                />
              )}
              {notes && (
                <div className="doc-notes" style={{ top, right: notes.every((v) => v.type === 'comment') ? 8 : 58 }}>
                  {notes.filter((n) => n.type === 'suggestion').length > 1 && (
                    <Button
                      className="doc-accept"
                      onClick={() => accept(e.file, notes.filter((n) => n.type === 'suggestion') as Parameters<typeof accept>[1])}
                    >
                      Accept all here
                    </Button>
                  )}
                  {notes.map((n) => {
                    if (n.type === 'comment') {
                      const c = n as Comment
                      return (
                        <details key={c.id}>
                          <summary aria-label="Read comment">
                            <MessageSquarePlus />
                          </summary>
                          <article>
                            {c.thread.map((v, j) => (
                              <div key={j}>
                                <b>{v.by.name}</b> {v.text}
                              </div>
                            ))}
                            <Button onClick={() => e.file.edit([{ id: n.id, set: { done: true } }], 'Resolved comment')}>
                              Resolve
                            </Button>
                          </article>
                        </details>
                      )
                    }
                    const s = n as Parameters<typeof accept>[1][number]
                    return (
                      <article key={s.id}>
                        <b>{s.title}</b>
                        <small>{s.why}</small>
                        <div>
                          <Button onClick={() => accept(e.file, [s])}>
                            <Check />
                            Accept
                          </Button>
                          <Button onClick={() => e.file.edit([{ id: s.id, drop: true }], 'Dismissed suggestion')}>Dismiss</Button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    )
  })
}
function Toolbar({ engine: e, menu }: { engine: Prose; menu: (v: string) => void }) {
  const b = e.item,
    n = b?.type === 'text' ? role(b) : 'body',
    f = face(e.book.styles, n, b?.type === 'text' ? b.format : undefined)
  const marks = marksOf(e.view.state)
  const value = (k: string) => marks.find((m) => m.type.name === k)?.attrs.value
  return (
    <div
      className="doc-bar w-block"
      role="toolbar"
      aria-label="Text formatting"
      onMouseDown={(ev) => {
        if ((ev.target as HTMLElement).closest('button')) ev.preventDefault()
      }}
    >
      <Button tip="Outline" onClick={() => menu('outline')}>
        <ListTree />
      </Button>
      <Button tip="Undo" keys="Ctrl Z" disabled={!e.file.canUndo} onClick={() => e.file.undo()}>
        <Undo2 />
      </Button>
      <Button tip="Redo" keys="Ctrl Y" disabled={!e.file.canRedo} onClick={() => e.file.redo()}>
        <Redo2 />
      </Button>
      <i />
      <Select
        bare
        label="Paragraph style"
        value={n}
        options={options([...new Set([...Object.keys(roles), ...Object.keys(e.book.styles.names ?? {})])])}
        set={(style) => e.format({ style, format: null })}
      />
      <Font
        bare
        label="Font"
        value={value('font') ?? f.font}
        set={(v) => v && e.mark('font', v)}
      />
      <input
        key={String(value('size') ?? f.size)}
        className="doc-size"
        aria-label="Font size"
        type="number"
        min="1"
        max="500"
        defaultValue={value('size') ?? f.size}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') ev.currentTarget.blur()
        }}
        onBlur={(ev) => {
          const v = Number(ev.target.value)
          if (v > 0 && v <= 500 && v !== (value('size') ?? f.size)) e.mark('size', v)
        }}
      />
      <i />
      {(
        [
          ['bold', Bold],
          ['italic', Italic],
          ['underline', Underline],
        ] as const
      ).map(([k, Icon]) => (
        <Button key={k} tip={title(k)} on={marks.some((m) => m.type.name === k)} onClick={() => e.mark(k)}>
          <Icon />
        </Button>
      ))}
      <label className="doc-color" title="Text color" style={{ borderColor: value('color') ?? f.color }}>
        A
        <input
          type="color"
          aria-label="Text color"
          value={value('color') ?? f.color.slice(0, 7)}
          onChange={(ev) => e.mark('color', ev.target.value)}
        />
      </label>
      <i />
      <Menu
        label="Alignment"
        value={f.align}
        options={options(['left', 'center', 'right', 'justify']).map((o, i) => ({
          ...o,
          icon: [<AlignLeft />, <AlignCenter />, <AlignRight />, <AlignJustify />][i],
        }))}
        pick={(v) => e.format({ 'format/align': v })}
        button={(open) => (
          <Button tip="Alignment" onClick={open}>
            {f.align === 'center' ? (
              <AlignCenter />
            ) : f.align === 'right' ? (
              <AlignRight />
            ) : f.align === 'justify' ? (
              <AlignJustify />
            ) : (
              <AlignLeft />
            )}
            <ChevronDown />
          </Button>
        )}
      />
      <SpacingMenu engine={e} f={f} open={() => menu('spacing')} />
      {(
        [
          ['bullet', List],
          ['number', ListOrdered],
          ['check', ListChecks],
        ] as const
      ).map(([k, Icon]) => (
        <Button key={k} tip={title(k) + ' list'} on={b?.list === k} onClick={() => e.format({ list: b?.list === k ? null : k })}>
          <Icon />
        </Button>
      ))}
      <i />
      <Button tip="Borrow format from Word or PDF" onClick={() => menu('borrow')}>
        <Paintbrush />
      </Button>
      <Button tip="Insert" onClick={() => menu('insert')}>
        <Plus />
      </Button>
      <Button tip="Add comment" onClick={() => menu('comment')}>
        <MessageSquarePlus />
      </Button>
      <Button tip="Find and replace" onClick={() => menu('find')}>
        <Search />
      </Button>
    </div>
  )
}
export default function DocEditor({ file, select, selected, part, brand }: EditorProps) {
  const host = useRef<HTMLDivElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    upload = useRef<HTMLInputElement>(null),
    reference = useRef<HTMLInputElement>(null),
    incoming = useRef<HTMLInputElement>(null)
  const [library, openLibrary] = useState(false)
  const [engine, setEngine] = useState<Prose>(),
    [, tick] = useState(0),
    [panel, show] = useState(''),
    [note, setNote] = useState('')
  const fonts = useFonts()
  useLayoutEffect(() => {
    let raf = 0
    const e = new Prose(file, host.current!, scroll.current!, {
      select,
      menu: show,
      redraw: () => {
        if (!raf)
          raf = requestAnimationFrame(() => {
            raf = 0
            tick((n) => n + 1)
          })
      },
    })
    setEngine(e)
    const observer = new ResizeObserver(() => e.resize())
    observer.observe(scroll.current!)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(raf)
      e.destroy()
    }
  }, [file])
  useEffect(() => {
    if (engine && fonts) {
      engine.refresh()
      engine.update()
    }
  }, [fonts])
  useEffect(() => {
    const id = selected[0] ?? part
    if (engine && id && engine.current !== id && engine.layout.ids.has(id)) engine.go(id)
  }, [engine, selected, part])
  // The page with the cursor, to keep it in the library.
  useEffect(() => {
    if (!engine) return
    inside.page = () => {
      const { frames, ids } = engine.layout,
        at = ids.get(engine.current),
        page = at === undefined ? 0 : frames[at].page
      const on = [...ids].filter(([, i]) => frames[i].page === page).map(([id]) => id)
      return on.length ? { ids: on, first: !page } : undefined
    }
    return () => void (inside.page = undefined)
  }, [engine])
  useHand(file, useMemo(() => (engine ? docHand(engine) : idle), [engine]))
  // Back to the page that was open the last time.
  const stay = () => engine && !engine.mobile && keepView(file.id, { top: Math.round(engine.scroll.scrollTop / engine.zoom), zoom: engine.chosen })
  const back = useRef(viewOf<{ top: number; zoom: number }>(file.id))
  useLayoutEffect(() => {
    const seen = back.current
    if (!engine || !seen) return
    back.current = undefined
    if (engine.mobile || selected.length || part) return
    engine.chosen = seen.zoom ?? 0
    engine.resize()
    engine.scroll.scrollTop = (seen.top ?? 0) * engine.zoom
    engine.update()
  }, [engine])
  const e = engine,
    l = e?.layout,
    close = () => show('')
  function insert(v: string) {
    close()
    if (!e) return
    if (v === 'file') incoming.current?.click()
    else if (v === 'graphics') openLibrary(true)
    else if (v === 'program') show('program')
    else if (v === 'image') upload.current?.click()
    else if (v === 'logo') void e.image(logoFile(brand)!, 34)
    else if (v === 'pieces') pieceInto(file, { after: e.current }, ([id]) => queueMicrotask(() => e.go(id)))
    else if (v === 'linked') partPicker.open({ file, where: { after: e.current }, done: (id) => queueMicrotask(() => e.select(id)) })
    else if (v === 'table')
      e.insert('table', {
        widths: Array(3).fill((e.section.page.inner / mm - (e.section.page.columns - 1) * e.section.page.gap) / e.section.page.columns / 3),
        rows: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ runs: [] }))),
        header: e.book.styles.preset?.table?.header ?? true,
      })
    else if (v === 'signature') e.insert(v, { signers: [{ name: '{{name}}' }, { name: '{{name}}' }] })
    else if (v === 'field') e.field()
    else if (v === 'footnote') e.insert(v, { on: e.current, runs: [] })
    else if (v.endsWith('break')) e.insert('break', { kind: v.split(' ')[0] })
    else if (['citation', 'sources', 'equation', 'cross-reference'].includes(v)) show(v)
    else if (v === 'toc' || v.startsWith('list of ')) e.insert('toc', { list: v === 'toc' ? 'contents' : v.slice(8), dots: true })
    else if (v === 'line' || v === 'bibliography') e.insert(v)
    else e.format({ style: v })
  }
  async function importFile(blob: File) {
    if (!e) return
    try {
      const { formats } = await import('./files')
      const format = formats.find((v) => blob.name.toLowerCase().endsWith('.' + v.ext))
      if (!format?.read) throw Error('Choose a Word, PDF, Markdown or text file.')
      const source = await format.read(new Uint8Array(await blob.arrayBuffer()), {
        name: blob.name,
        keep: (bytes) => file.upload(new Blob([bytes as BlobPart], { type: bytes[0] === 60 ? 'image/svg+xml' : 'image/png' })),
      })
      const { blocks, page, styles } = e.book
      const empty = blocks.length === 1 && blocks[0].type === 'text' && !words(blocks[0])
      const content = source.items.filter((i) => i.type !== 'page' && i.type !== 'styles')
      const i = blocks.findIndex((b) => b.id === e.current)
      const keys = many(content.length, blocks[i]?.at, blocks[i + 1]?.at)
      const edits: import('../../work/model').Edit[] = content.map((b, j) => ({ id: b.id, data: { ...b, at: keys[j] } }))
      if (empty) {
        edits.unshift({ id: blocks[0].id, drop: true })
        for (const b of [page, styles]) {
          const settings = source.items.find((v) => v.type === b.type)
          if (settings) edits.unshift({ id: b.id, data: { ...settings, id: b.id, at: b.at } })
        }
      } else source.notes.push('Inserted content uses the current page setup and named styles.')
      file.edit(edits, 'Inserted ' + blob.name.slice(0, 90))
      queueMicrotask(() => {
        const first = content.find((b) => b.type === 'text')
        if (first) e.go(first.id)
      })
      if (source.notes.length) toast.show(source.notes.join(' '))
    } catch (err) {
      toast.show(String(err))
    }
  }
  async function borrow(blob: File) {
    try {
      const [{ formats }, { doc }] = await Promise.all([import('./files'), import('./model')])
      const format = formats.find((f) => ['docx', 'pdf'].includes(f.ext) && blob.name.toLowerCase().endsWith('.' + f.ext))
      if (!format?.read) throw Error('Choose a Word file or a PDF.')
      const source = await format.read(new Uint8Array(await blob.arrayBuffer()), {
        name: blob.name,
        keep: (bytes) => file.upload(new Blob([bytes as BlobPart], { type: bytes[0] === 60 ? 'image/svg+xml' : 'image/png' })),
      })
      const findings = doc.look!(new Map(source.items.map((i) => [i.id, i])))
      const proposed = doc.borrow!(file.items, findings, (id) => id)
      if (!proposed.length) {
        toast.show('The formats already match.')
        return
      }
      const keys = many(proposed.length, file.in().at(-1)?.at),
        group = newId()
      file.edit(
        proposed.map((s, i) => ({
          id: newId(),
          data: { type: 'suggestion', at: keys[i], group, by: { name: blob.name.slice(0, 120) }, ...s },
        })),
        'Suggested formatting from ' + blob.name.slice(0, 90),
      )
      toast.show(
        [proposed.length + (proposed.length === 1 ? ' format suggestion' : ' format suggestions'), ...source.notes].join('. '),
      )
    } catch (err) {
      toast.show(String(err))
    }
  }
  async function save(ext: string) {
    try {
      if (ext === 'pdf') {
        const { savePDF } = await import('../../work/pdf')
        const book = split(file.items)
        await prepareEquations(book.blocks)
        await savePDF(file, (tools) => {
          const layout = new Layout(book, tools)
          return Array.from({ length: layout.count }, (_, i) => drawPage(layout, i))
        })
        return
      }
      const { formats } = await import('./files'),
        format = formats.find((f) => f.ext === ext)!
      const result = await format.write!(file.items, {
        name: file.about.name,
        tools: l!.tools,
        picture: async (id) => {
          const response = await fetch(file.picture(id))
          if (!response.ok) return
          return {
            bytes: new Uint8Array(await response.arrayBuffer()),
            type: response.headers.get('content-type')?.includes('svg') ? 'image/svg+xml' : 'image/png',
          }
        },
      })
      download(result.data, file.about.name + '.' + ext, format.mime)
      if (result.notes.length) toast.show(result.notes.join(' '))
    } catch (err) {
      toast.show(String(err))
    }
  }
  function zoom(to: number, at = engine?.caret) {
    if (!e) return
    e.chosen = to
    e.look(to || e.fit, at)
    stay()
  }
  const step = (way: 1 | -1) => {
    const now = e!.zoom,
      list = way > 0 ? sizes : [...sizes].reverse()
    zoom(list.find((v) => (v - now) * way > 0.01) ?? now)
  }
  // Ctrl and the wheel, or two fingers on a touchpad: smaller and smaller until many pages show.
  useEffect(() => {
    const el = scroll.current
    if (!engine || !el) return
    let raf = 0,
      by = 0,
      at = { x: 0, y: 0 }
    const wheel = (ev: WheelEvent) => {
      if (!(ev.ctrlKey || ev.metaKey) || engine.mobile) return
      ev.preventDefault()
      const room = el.getBoundingClientRect()
      by += Math.max(-0.2, Math.min(0.2, Math.log(zoomBy(ev, 0.0016))))
      at = { x: ev.clientX - room.left, y: ev.clientY - room.top }
      raf ||= requestAnimationFrame(() => {
        raf = 0
        engine.chosen = Math.min(2, Math.max(sizes[0], engine.zoom * Math.exp(by)))
        by = 0
        engine.look(engine.chosen, at)
        stay()
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', wheel)
      cancelAnimationFrame(raf)
    }
  }, [engine])
  const selectedWords = e?.selectedWords ?? 0
  const stats = e ? [
    e.total.toLocaleString() + (e.total === 1 ? ' word' : ' words'),
    selectedWords ? selectedWords.toLocaleString() + ' selected' : '',
    e.readingMinutes ? e.readingMinutes + ' min read' : '',
  ].filter(Boolean).join(' · ') : ''
  const where = () => {
    const r = e!.view.coordsAtPos(e!.view.state.selection.head)
    return { x: r.left, y: r.bottom }
  }
  return (
    <div className="doc-editor">
      {e && !file.readOnly && (
        <Toolbar engine={e} menu={(v) => (v === 'borrow' ? reference.current?.click() : show(panel === v ? '' : v))} />
      )}
      <div
        className="doc-scroll"
        ref={scroll}
        onScroll={stay}
        onDoubleClick={(ev) => {
          // From the overview straight to reading the page that was picked.
          if (!e || e.across === 1 || e.zoom > 0.5 || !(ev.target as Element).closest('.doc-page, .doc-host')) return
          const room = ev.currentTarget.getBoundingClientRect()
          zoom(0, { x: ev.clientX - room.left, y: ev.clientY - room.top })
        }}
      >
        {e && !file.readOnly && !e.mobile && e.across === 1 && <Ruler engine={e} />}
        <div className="doc-paper-area" style={e && l ? { width: e.width * e.zoom, height: e.height * e.zoom } : undefined}>
          <div className="doc-stack" data-small={e && e.across > 1 ? true : undefined}
            style={e && l ? ({ width: e.width, height: e.height, transform: 'scale(' + e.zoom + ')', '--one': 1 / e.zoom + 'px' } as CSSProperties) : undefined}>
            {e && <Pages engine={e} />}
            <div className="doc-host" ref={host} />
          </div>
        </div>
      </div>
      {e && l && (
        <>
          <div className="doc-status">
            <span>
              {e.seen[0] === e.seen[1] ? 'Page ' + (e.page + 1) : 'Pages ' + (e.seen[0] + 1) + '–' + (e.seen[1] + 1)} of {l.count}
            </span>
            <span>{stats}</span>
            {!e.mobile && (
              <>
                <Button tip="Zoom out" disabled={e.zoom <= sizes[0]} onClick={() => step(-1)}>
                  <Minus />
                </Button>
                <Menu
                  label="Zoom"
                  options={[
                    { label: 'Fit width', value: '0' },
                    { label: 'Whole page', value: 'page' },
                    { label: 'Several pages', value: 'some' },
                    { label: 'Overview', value: '0.2', about: 'As many pages as fit' },
                    '-',
                    ...[2, 1.5, 1.25, 1, 0.75, 0.5].map((v) => ({ label: v * 100 + '%', value: String(v) })),
                  ]}
                  button={(open) => (
                    <button className="doc-zoom" aria-label={'Zoom, ' + Math.round(e.zoom * 100) + '%'} onClick={open}>
                      {Math.round(e.zoom * 100)}%
                    </button>
                  )}
                  pick={(v) => {
                    const { w, h } = l.pageAt(e.page),
                      { clientWidth, clientHeight } = e.scroll
                    if (v === 'page') zoom(Math.min(2, Math.max(sizes[0], Math.min((clientHeight - 30) / h, (clientWidth - 44) / w))))
                    else if (v === 'some') zoom(Math.min(0.75, Math.max(0.3, (clientWidth - 26) / (2 * e.paperWidth + 48))))
                    else zoom(Number(v))
                  }}
                />
                <Button tip="Zoom in" disabled={e.zoom >= 2} onClick={() => step(1)}>
                  <Plus />
                </Button>
              </>
            )}
          </div>
          <Top>
            <Menu
              label="Download"
              options={[
                { label: 'PDF (.pdf)', value: 'pdf' },
                { label: 'Word (.docx)', value: 'docx' },
                { label: 'Markdown', value: 'md' },
                { label: 'Plain text', value: 'txt' },
              ]}
              button={(open) => (
                <Button tip="Download" onClick={open}>
                  <Download />
                </Button>
              )}
              pick={save}
            />
          </Top>
          {!file.readOnly && (
            <Props>
              <Inspector engine={e} />
            </Props>
          )}
          <input
            hidden
            type="file"
            aria-label="Insert document"
            ref={incoming}
            accept={accepts('doc')}
            onChange={(ev) => {
              const blob = ev.target.files?.[0]
              if (blob) void importFile(blob)
              ev.target.value = ''
            }}
          />
          <input
            hidden
            type="file"
            aria-label="Word reference"
            accept=".docx,.pdf"
            ref={reference}
            onChange={(ev) => {
              const blob = ev.target.files?.[0]
              if (blob) void borrow(blob)
              ev.target.value = ''
            }}
          />
          <input
            hidden
            type="file"
            accept="image/*"
            ref={upload}
            onChange={(ev) => {
              const blob = ev.target.files?.[0]
              if (blob) void e.image(blob)
              ev.target.value = ''
            }}
          />
          {library && <AssetDialog shelf="graphics" close={() => openLibrary(false)} add={(blob) => e.image(blob, 110, true)} />}
          {panel === 'insert' && (
            <Menu
              label="Insert"
              at={where()}
              options={options(brand?.logo ? [...commands.slice(0, 4), 'logo', ...commands.slice(4)] : commands).map((o) =>
                o.value === 'program'
                  ? { ...o, label: 'Code…', about: 'With its name, line numbers and colors' }
                  : o.value === 'graphics'
                  ? { ...o, label: 'Graphics…' }
                  : o.value === 'toc'
                  ? { ...o, label: 'Table of contents' }
                  : o.value === 'file'
                    ? { ...o, label: 'Insert document…' }
                    : o.value === 'linked'
                      ? { ...o, label: 'From a file…', about: 'A diagram, a chart, a design' }
                      : o.value === 'pieces'
                        ? { ...o, label: 'From your library…', about: 'A cover or a part you saved' }
                        : o,
              )}
              pick={insert}
              close={close}
            />
          )}
          {panel === 'spacing' && <SpacingDialog engine={e} close={close} />}
          {panel === 'program' && (
            <ProgramDialog
              close={close}
              add={(table) => {
                const made = adopt!(file.items, table, { after: e.current })
                file.edit(made.edits, 'Added code')
                queueMicrotask(() => e.go(made.id))
              }}
            />
          )}
          {panel === 'cross-reference' && <ReferencePanel engine={e} close={close} />}
          {panel === 'equation' && <EquationPanel engine={e} close={close} />}
          {panel === 'edit-equation' && e.item?.type === 'equation' && <EquationPanel engine={e} close={close} block={e.item} />}
          {panel === 'sources' && <Sources engine={e} close={close} />}
          {panel === 'citation' && <Cite engine={e} close={close} sources={() => show('sources')} />}
          {panel === 'outline' && (
            <aside className="doc-outline">
              <Button tip="Close outline" onClick={close}>
                <X />
              </Button>
              <b>Outline</b>
              {e.mobile && <small className="doc-outline-stats">{stats}</small>}
              {!l.heads.length && <small>Headings appear here</small>}
              {l.heads.map((i) => {
                const b = e.book.blocks[i], entry = l.structure.targets.get(b.id)
                return (
                  <button
                    key={b.id}
                    style={{ paddingLeft: 8 + ((entry?.depth ?? 1) - 1) * 8 }}
                    onClick={() => {
                      e.go(b.id)
                      close()
                    }}
                  >
                    {entry ? targetText(entry) : words(b)}
                  </button>
                )
              })}
            </aside>
          )}
          {panel === 'find' && <Find engine={e} close={close} />}
          {panel === 'comment' && (
            <Dialog title="Add comment" close={close}>
              <textarea aria-label="Comment" value={note} onChange={(ev) => setNote(ev.target.value)} />
              <Button
                className="w-main"
                disabled={!note.trim()}
                onClick={() => {
                  const { from, to } = e.view.state.selection
                  comment(file, 'You', note, e.current, e.view.state.doc.textBetween(from, to).slice(0, 400) || undefined)
                  close()
                  setNote('')
                }}
              >
                Comment
              </Button>
            </Dialog>
          )}
        </>
      )}
    </div>
  )
}
