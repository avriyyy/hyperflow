import { useState, useRef, useLayoutEffect, type RefObject } from 'react'
import { Check, ChevronDown, Unlink } from 'lucide-react'
import { IconPreview } from './vector'
import { fileUrl, latest, type Asset, type Placement } from './model'

export function iconOrder(a: Asset, b: Asset) {
  return a.title.localeCompare(b.title, undefined, {
    numeric: true,
    sensitivity: 'base',
  })
}
// Keeps an open menu beside its button and closes it on a press elsewhere.
export function useMenuPlace(
  open: boolean,
  close: () => void,
  root: RefObject<HTMLElement | null>,
  button: RefObject<HTMLElement | null>,
  menu: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    if (!open) return
    function position() {
      if (!menu.current || !button.current) return
      // In the top layer no panel clips the menu or moves it with it.
      menu.current.popover = 'manual'
      if (!menu.current.matches(':popover-open')) menu.current.showPopover()
      const r = button.current.getBoundingClientRect()
      const below = innerHeight - r.bottom - 12,
        above = r.top - 12
      const up = above > below && below < 350
      menu.current.dataset.up = String(up)
      Object.assign(menu.current.style, {
        margin: 0,
        padding: 0,
        color: 'inherit',
        height: 'auto',
        right: 'auto',
        left: r.left + 'px',
        width: r.width + 'px',
        top: up ? 'auto' : r.bottom + 4 + 'px',
        bottom: up ? innerHeight - r.top + 4 + 'px' : 'auto',
        maxHeight: Math.min(350, up ? above : below) + 'px',
      })
    }
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) close()
    }
    position()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', position, true)
    }
  }, [open])
}
export function IconPicker({
  asset,
  item,
  icons,
  patch,
  swap,
}: {
  asset: Asset
  item: Placement
  icons: Asset[]
  // Only chooses another icon. There is no layer to detach.
  swap?: boolean
  patch: (v: Partial<Placement>) => void
}) {
  const [open, toggle] = useState(false),
    [query, search] = useState(''),
    [index, highlight] = useState(0)
  const root = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null),
    menu = useRef<HTMLDivElement>(null)
  const options = icons.filter((a) =>
    a.title.toLowerCase().includes(query.trim().toLowerCase()),
  )
  const parts = (a: Asset) => a.title.split('/').map((v) => v.trim())
  const group = (a: Asset) => parts(a).slice(0, -1).join(' / ')
  const detached = item.detached || asset.unlisted
  function close() {
    toggle(false)
    button.current?.focus({ preventScroll: true })
  }
  function choose(a: Asset) {
    patch({ asset: a.id, pin: undefined, detached: undefined })
    close()
  }
  useMenuPlace(open, () => toggle(false), root, button, menu)
  useLayoutEffect(() => {
    if (open)
      menu.current
        ?.querySelector('[data-highlight=true]')
        ?.scrollIntoView({ block: 'nearest' })
  }, [open, index, query])
  return (
    <div
      className="prop-row icon-switch"
      ref={root}
      onKeyDown={(e) => {
        if (!open) return
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
        if (!options.length) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          highlight(
            (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) %
              options.length,
          )
        }
        if (e.key === 'Enter' && options[index]) {
          e.preventDefault()
          choose(options[index])
        }
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label="Change icon"
        aria-haspopup="listbox"
        aria-expanded={open}
        className="icon-trigger"
        onClick={() => {
          search('')
          highlight(0)
          toggle(!open)
        }}
      >
        <IconPreview asset={asset} item={item} />
        <span>{detached ? 'Detached SVG' : parts(asset).at(-1)}</span>
        <ChevronDown />
      </button>
      {!detached && !swap && (
        <button
          className="icon-detach"
          aria-label="Detach icon"
          title="Detach icon"
          onClick={() =>
            patch({ pin: item.pin || latest(asset).id, detached: true })
          }
        >
          <Unlink />
        </button>
      )}
      {open && (
        <div className="icon-picker" ref={menu}>
          <input
            autoFocus
            aria-label="Search icons"
            type="search"
          placeholder="Search…"
            value={query}
            onChange={(e) => {
              search(e.target.value)
              highlight(0)
            }}
          />
          <div role="listbox" aria-label="Icons">
            {options.map((a, i) => (
              <div key={a.id}>
                {group(a) && (!i || group(options[i - 1]) !== group(a)) && (
                  <small>{group(a)}</small>
                )}
                <button
                  type="button"
                  role="option"
                  title={a.title}
                  data-highlight={i === index}
                  aria-selected={!detached && a.id === asset.id}
                  onPointerMove={() => highlight(i)}
                  onClick={() => choose(a)}
                >
                  <img src={fileUrl(latest(a).file!)} alt="" />
                  <span>{parts(a).at(-1)}</span>
                  {!detached && a.id === asset.id && <Check />}
                </button>
              </div>
            ))}
            {!options.length && <small>No icons found</small>}
          </div>
        </div>
      )}
    </div>
  )
}
