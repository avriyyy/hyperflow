import { frameLookup } from './gestures'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Placement, Asset } from './model'

type Layer = { i: Placement; a: Asset }
export function layerBranches(layers: Layer[]) {
  const parentFor = frameLookup(layers.map((l) => l.i))
  const children = new Map<string, Layer[]>()
  for (const l of layers) {
    const v = l.i
    const parent = parentFor(v)?.id || ''
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(l)
  }
  return children
}

export function layerTree(
  children: ReturnType<typeof layerBranches>,
  expanded: string[],
  selected: string[],
  term: string,
) {
  const opened = new Set(expanded), picked = new Set(selected)
  type Row = Layer & {
    depth: number
    branch: boolean
    open: boolean
    highlight: boolean
  }
  function walk(parent: string, depth: number, highlight: boolean): Row[] {
    const rows: Row[] = []
    for (const l of children.get(parent) || []) {
      const id = l.i.id,
        branch = children.has(id),
        open = branch && (!!term || opened.has(id))
      const descendants = open
        ? walk(id, depth + 1, highlight || picked.has(id))
        : []
      if (
        !term ||
        descendants.length ||
        l.a.title.toLowerCase().includes(term.toLowerCase())
      )
        rows.push({ ...l, depth, branch, open, highlight }, ...descendants)
    }
    return rows
  }
  return walk('', 0, false)
}

type Row = ReturnType<typeof layerTree>[number]
export function LayerRows({ rows, focus, rename, children }: {
  rows: Row[]
  focus?: string
  rename: string
  children: (row: Row) => ReactNode
}) {
  const rowHeight = matchMedia("(pointer: coarse)").matches ? 38 : 30
  const list = useRef<HTMLDivElement>(null)
  const [range, show] = useState([0, 36])
  const [active, keep] = useState('')
  const [dragged, hold] = useState('')
  const reached = useRef<string>(undefined)
  const index = focus ? rows.findIndex(({ i }) => i.id === focus) : -1
  useLayoutEffect(() => {
    const el = list.current!.closest<HTMLElement>('.d-rows')!
    function update() {
      const first = Math.max(0, Math.floor(el.scrollTop / rowHeight) - 6)
      const last = Math.ceil((el.scrollTop + el.clientHeight) / rowHeight) + 6
      show((r) => r[0] === first && r[1] === last ? r : [first, last])
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    el.addEventListener('scroll', update)
    update()
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [])
  useLayoutEffect(() => {
    // Once for each selection. After that the list stays where someone scrolled it.
    if (!focus) reached.current = undefined
    if (index < 0 || reached.current === focus) return
    reached.current = focus
    const el = list.current!.closest<HTMLElement>('.d-rows')!
    const y = index * rowHeight
    if (el.scrollTop > y) el.scrollTop = y
    else if (y + rowHeight + 12 > el.scrollTop + el.clientHeight)
      el.scrollTop = y + rowHeight + 12 - el.clientHeight
  }, [index, focus])
  const visible = rows.flatMap((row, k) => {
    const id = row.i.id
    if (rows.length > 40 && (k < range[0] || k >= range[1]) &&
      k !== index && id !== rename && id !== active && id !== dragged) return []
    return [
      <div role="listitem" key={id} aria-posinset={k + 1} aria-setsize={rows.length}
        style={{ position: 'absolute', insetInline: 0, top: k * rowHeight }}
        onFocus={() => keep(id)} onBlur={() => keep('')}
        onDragStart={() => hold(id)} onDragEnd={() => hold('')}>
        {children(row)}
      </div>,
    ]
  })
  return <div ref={list} role="list" aria-label="Layers"
    style={{ position: 'relative', height: rows.length * rowHeight }}>{visible}</div>
}
