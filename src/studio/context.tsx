import { useLayoutEffect, useState, useRef } from 'react'
import { ChevronRight, Check, Component } from 'lucide-react'
import { desktop } from '../work/desktop'
import type { Placement } from './model'
type Entry = {
  name: string
  key?: string
  children?: Entry[]
  action?: () => void
  checked?: boolean
  disabled?: boolean
}
const row = (name: string, key = '', disabled = false): Entry => ({
  name,
  key,
  disabled,
})
const divider = row('')
export type PointMenu = {
  x: number
  y: number
  object: boolean
  title?: boolean
  commands?: boolean
}
export function CanvasMenu({
  point,
  item,
  path,
  pages,
  paste,
  vector,
  run,
  styles,
}: {
  point: PointMenu
  item?: Placement
  path: Entry[]
  pages: Entry[]
  vector?: boolean
  paste: boolean
  run: (s: string) => void
  styles: boolean
}) {
  const [term, setTerm] = useState('')
  const global = [
    row('Paste here', '', !paste),
    row('From your library…'),
    divider,
    row('Show/Hide UI', 'Ctrl+\\'),
    row('Show/Hide comments', '⇧+C'),
    divider,
    row('Cursor chat', '/'),
    row('Command menu', 'Ctrl+K'),
  ]
  const object: Entry[] = [
    ...(item?.instanceOf
      ? [
          row('Go to main component'),
          row('Reset all changes'),
          row('Swap instance'),
          row('Detach instance', 'Ctrl+Alt+B'),
          row('Select all instances'),
          divider,
        ]
      : item?.component
        ? [row('Select all instances'), row('Remove component'), divider]
        : [
            row('Create component', 'Ctrl+Alt+K'),
            divider,
          ]),
    ...(desktop ? [row('Mention to agent', 'Ctrl+⇧+J'), divider] : []),
    row('Copy', 'Ctrl+C'),
    {
      name: 'Copy as',
      children: [
        row('Copy prompt to build it'),
        row('Copy as code'),
        row('Copy as PNG', 'Ctrl+⇧+C'),
        row('Copy as SVG'),
        row('Copy to Figma'),
        row('Copy styles', 'Ctrl+Alt+C'),
      ],
    },
    ...(!item?.instanceOf ? [row('Copy link to selection')] : []),
    row('Save to Library…'),
    divider,
    ...(!point.title && path.length
      ? [{ name: 'Select layer', children: path }]
      : []),
    row('Paste', 'Ctrl+V', !paste),
    row('Paste to replace', 'Ctrl+⇧+R', !paste),
    row('Paste over selection', 'Ctrl+⇧+V', !paste),
    ...(styles ? [row('Paste styles', 'Ctrl+Alt+V')] : []),
    row('Duplicate', 'Ctrl+D'),
    { name: 'Move to page', children: pages, disabled: !pages.length },
    divider,
    row(item?.hidden ? 'Show' : 'Hide', 'Ctrl+⇧+H'),
    row(item?.locked ? 'Unlock' : 'Lock', 'Ctrl+⇧+L'),
    ...(point.title
      ? [row('Hide label')]
      : item?.hideLabel
        ? [row('Show label')]
        : []),
    divider,
    {
      name: 'Arrange',
      children: [
        row('Bring to front', 'Ctrl+⇧+]'),
        row('Bring forward', 'Ctrl+]'),
        row('Send backward', 'Ctrl+['),
        row('Send to back', 'Ctrl+⇧+['),
        divider,
        row('Flip horizontal', '⇧+H'),
        row('Flip vertical', '⇧+V'),
      ],
    },
    divider,
    {
      name: 'Layout',
      children: [
        row('Frame selection', 'Ctrl+G'),
        row('Unframe selection', 'Ctrl+⇧+G', item?.graphic?.type !== 'Frame'),
        divider,
        row('Add auto layout', '⇧+A'),
        row(
          'Remove auto layout',
          'Alt+⇧+A',
          !item?.presentation?.flow || item.presentation.flow === 'Freeform',
        ),
      ],
    },
    divider,
    ...(vector ? [row('Add to icon library'), divider] : []),
    row('Set as file thumbnail'),
  ]
  const entries = point.commands
    ? [...global.slice(0, -1), ...(item ? object : [])]
        .flatMap((v) => v.children || [v])
        .filter(
          (v) => v.name && v.name.toLowerCase().includes(term.toLowerCase()),
        )
    : point.object && item
      ? object
      : global
  return (
    <MenuList
      entries={entries}
      run={run}
      x={point.x}
      y={point.y}
      search={point.commands ? setTerm : undefined}
    />
  )
}
export function MenuList({
  entries,
  run,
  x,
  y,
  search,
  back,
  componentPicker,
}: {
  entries: Entry[]
  run: (s: string) => void
  x: number
  y: number
  search?: (s: string) => void
  componentPicker?: boolean
  back?: number
}) {
  const el = useRef<HTMLDivElement>(null)
  const [sub, set] = useState<{ name: string; r: DOMRect }>()
  const kids = entries.find((v) => v.name === sub?.name)?.children
  const seen = useRef({ x: 0, y: 0 }),
    later = useRef(0)
  // The way to a submenu often crosses other rows. It stays open as long as the
  // pointer moves towards it. A hand goes there in a bow, so its aim counts loosely.
  const hover = (e: React.PointerEvent, next?: { name: string; r: DOMRect }) => {
    clearTimeout(later.current)
    const box = el.current!.querySelector(':scope > [role=menu]')?.getBoundingClientRect()
    if (box && sub && next?.name !== sub.name) {
      const edge = box.left > sub.r.left ? box.left : box.right,
        way = (edge - seen.current.x) / (e.clientX - seen.current.x),
        end = seen.current.y + (e.clientY - seen.current.y) * way
      if (way > 0 && end > box.top - 48 && end < box.bottom + 48) {
        later.current = window.setTimeout(() => set(next), 250)
        return
      }
    }
    set(next)
  }
  useLayoutEffect(() => () => clearTimeout(later.current), [])
  useLayoutEffect(() => {
    const m = el.current!
    m.style.top =
      Math.max(5, Math.min(innerHeight - m.offsetHeight - 5, y)) + 'px'
    m.style.left =
      Math.max(
        5,
        x + m.offsetWidth > innerWidth - 5
          ? (back ?? innerWidth - 5) - m.offsetWidth
          : x,
      ) + 'px'
    if (!search) m.focus({ preventScroll: true })
  }, [x, y, search, entries.length, back])
  return (
    <div
      ref={el}
      role="menu"
      tabIndex={-1}
      className="canvas-menu uf-menu"
      data-picker={componentPicker}
      onScroll={() => set(undefined)}
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={(e) => {
        seen.current = { x: e.clientX, y: e.clientY }
        if ((e.target as Element).closest('[role=menu]') !== el.current)
          clearTimeout(later.current)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          run('')
          return
        }
        e.stopPropagation()
        const buttons = [
          ...el.current!.querySelectorAll<HTMLButtonElement>(
            ':scope > button:enabled',
          ),
        ]
        const idx = buttons.indexOf(document.activeElement as HTMLButtonElement)
        if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
          e.preventDefault()
          buttons[
            (idx + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) %
              buttons.length
          ]?.focus()
        }
        if (e.key === 'Enter' && idx < 0) buttons[0]?.click()
        if (
          e.key === 'ArrowRight' &&
          buttons[idx]?.hasAttribute('aria-haspopup')
        )
          buttons[idx].click()
        if (e.key === 'ArrowLeft' && back !== undefined) {
          const parent = el.current!.parentElement!
          parent.focus()
          parent.dispatchEvent(new Event('scroll'))
        }
      }}
    >
      {search && (
        <input
          autoFocus
          placeholder={
            componentPicker ? 'Search components...' : 'Search commands'
          }
          onChange={(e) => {
            search(e.target.value)
            set(undefined)
          }}
        />
      )}
      {componentPicker && !entries.length && <p>No components found</p>}
      {entries.map((v, i) =>
        v.name ? (
          <button
            key={i}
            role="menuitem"
            aria-haspopup={v.children ? 'menu' : undefined}
            data-active={sub?.name === v.name}
            disabled={v.disabled}
            onPointerEnter={(e) =>
              hover(
                e,
                v.children
                  ? { name: v.name, r: e.currentTarget.getBoundingClientRect() }
                  : undefined,
              )
            }
            onClick={(e) => {
              if (v.children)
                set({
                  name: v.name,
                  r: e.currentTarget.getBoundingClientRect(),
                })
              else if (v.action) {
                run('')
                v.action()
              } else run(v.name)
            }}
          >
            {componentPicker && <Component />}
            <span>{v.name}</span>
            {v.checked && <Check />}
            {v.children ? <ChevronRight /> : v.key && <kbd>{v.key}</kbd>}
          </button>
        ) : (
          <hr key={i} />
        ),
      )}
      {sub && kids && (
        <MenuList
          entries={kids}
          x={sub.r.right + 2}
          y={sub.r.top - 5}
          back={sub.r.left - 2}
          run={run}
        />
      )}
    </div>
  )
}
