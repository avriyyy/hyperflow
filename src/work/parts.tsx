import { Check, ChevronDown, X } from 'lucide-react'
import { Fragment, createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { fileName } from './filename'
import type { Brand } from './kind'
import { sum } from './sum'

// The controls all editors are built from, so a field in a sheet behaves like the
// same field on a slide.

// The places of the shell an editor fills. It draws <Props> anywhere and it shows
// up in the panel on the right.
type Places = { props: HTMLElement | null; tools: HTMLElement | null; top: HTMLElement | null; who?: HTMLElement | null; brand?: Brand }
export const Place = createContext<Places>({ props: null, tools: null, top: null })
const into = (name: 'props' | 'tools' | 'top' | 'who') =>
  function Into({ children }: { children: ReactNode }) {
    const at = useContext(Place)[name]
    return at && createPortal(children, at)
  }
// Properties of what is selected.
export const Props = into('props')
// The floating toolbar at the foot of the editor.
export const Tools = into('tools')
// Buttons next to Share, such as Present or Play.
export const Top = into('top')
// Who works here, beside the overview. The desktop has the way to its agents there.
export const Who = into('who')

// Keep the controls for a single task in view. The other groups stay mounted so
// switching tabs doesn't lose a selected cell, a field search or a scroll position.
type PropertyTab = { name: string; count?: number; content: ReactNode }
export function PropertyTabs({ tabs }: { tabs: PropertyTab[] }) {
  const id = useId()
  const [selected, select] = useState(tabs[0].name)
  const current = tabs.some((tab) => tab.name === selected) ? selected : tabs[0].name
  return (
    <div className="w-property-tabs">
      <div className="w-segments" role="tablist" aria-label="Properties">
        {tabs.map(({ name, count }, i) => (
          <button
            type="button"
            key={name}
            id={id + '-tab-' + i}
            role="tab"
            aria-selected={current === name}
            aria-controls={id + '-panel-' + i}
            tabIndex={current === name ? 0 : -1}
            onClick={() => select(name)}
            onKeyDown={(e) => {
              const last = tabs.length - 1
              const next = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i || tabs.length) - 1
                : e.key === 'Home' ? 0 : e.key === 'End' ? last : undefined
              if (next === undefined) return
              e.preventDefault()
              e.stopPropagation()
              select(tabs[next].name)
              document.getElementById(id + '-tab-' + next)?.focus()
            }}
          >
            {name}
            {!!count && <small aria-label={count + ' remaining'}>{count}</small>}
          </button>
        ))}
      </div>
      {tabs.map(({ name, content }, i) => (
        <div key={name} id={id + '-panel-' + i} role="tabpanel" aria-labelledby={id + '-tab-' + i} hidden={current !== name}>
          {content}
        </div>
      ))}
    </div>
  )
}

// A small bar at the bottom left goes above the tools where there is no room for it beside them.
export function useCorner() {
  const bar = useRef<HTMLDivElement>(null)
  const look = () => {
    const main = bar.current?.closest<HTMLElement>('.w-main-area'),
      tools = main?.querySelector(':scope > .w-tools')?.getBoundingClientRect()
    if (!main || !tools) return
    const own = bar.current!.getBoundingClientRect()
    const side = (name: string) => parseFloat(getComputedStyle(main).getPropertyValue(name)) || 0,
      left = side('--w-left')
    main.toggleAttribute('data-narrow', main.clientWidth - left - side('--w-right') < (left ? 520 : 680))
    main.style.setProperty('--w-lift', tools.width && own.right + 10 > tools.left && own.left < tools.right ? '46px' : '')
  }
  useLayoutEffect(look)
  useEffect(() => {
    const main = document.querySelector('.w-main-area'),
      tools = main?.querySelector(':scope > .w-tools'),
      eye = new ResizeObserver(look)
    for (const el of [main, tools]) if (el) eye.observe(el)
    return () => eye.disconnect()
  }, [])
  return bar
}
export function Button({
  on,
  tip,
  keys,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean; tip?: string; keys?: string }) {
  return (
    <button type="button" className={'w-button ' + className} aria-pressed={on} aria-label={tip} title={tip && keys ? tip + ' (' + keys + ')' : tip} {...rest}>
      {children}
    </button>
  )
}
// Which folded sections are open, so they stay that way for the next thing that is selected.
const opened = new Map<string, boolean>()
export function Section({ title, action, fold, children }: { title: string; action?: ReactNode; fold?: 'open' | 'shut'; children?: ReactNode }) {
  const [open, set] = useState(opened.get(title) ?? fold !== 'shut')
  const id = useId()
  return (
    <section className="w-section" aria-label={title} data-shut={!!fold && !open}>
      <header>
        <h3>
          {fold ? (
            <button
              type="button"
              className="w-fold"
              aria-expanded={open}
              aria-controls={id}
              onClick={() => {
                opened.set(title, !open)
                set(!open)
              }}
            >
              <ChevronDown />
              {title}
            </button>
          ) : (
            title
          )}
        </h3>
        {action}
      </header>
      {fold ? open && <div id={id} data-body="">{children}</div> : children}
    </section>
  )
}
// Two fields next to each other.
export const Row = ({ children }: { children: ReactNode }) => <div className="w-row">{children}</div>

// Takes numbers and small sums such as 12*3. Dragging its label changes it.
export function Num({
  label,
  value,
  set,
  min = -Infinity,
  max = Infinity,
  step = 1,
  unit,
  mixed,
  disabled,
  end,
}: {
  label: string
  value: number
  // A small button inside the field, such as the one for a key.
  end?: ReactNode
  // `join` is the same for all steps of one drag, for file.edit().
  set(value: number, join: string): void
  min?: number
  max?: number
  step?: number
  unit?: string
  mixed?: boolean
  disabled?: boolean
}) {
  const [text, write] = useState<string>()
  const drag = useRef<{ x: number; from: number; join: string }>(undefined)
  const shown = mixed ? '' : String(+value.toFixed(3))
  const fit = (n: number) => Math.min(max, Math.max(min, +n.toFixed(4)))
  const id = useId()
  function done() {
    const n = text === undefined ? undefined : sum(text)
    write(undefined)
    if (n !== undefined && (mixed || fit(n) !== value)) set(fit(n), 'type ' + id + Date.now())
  }
  return (
    <div className="w-field">
      <label
        htmlFor={id}
        onPointerDown={(e) => {
          if (disabled) return
          e.preventDefault()
          drag.current = { x: e.clientX, from: value, join: 'drag ' + id + Date.now() }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const to = fit(Math.round((d.from + (e.clientX - d.x) * step * (e.shiftKey ? 10 : 1)) / step) * step)
          if (to !== value) set(to, d.join)
        }}
        onPointerUp={() => (drag.current = undefined)}
        onLostPointerCapture={() => (drag.current = undefined)}
      >
        {label}
      </label>
      <input
        id={id}
        inputMode="decimal"
        disabled={disabled}
        placeholder={mixed ? 'Mixed' : undefined}
        value={text ?? shown}
        onFocus={(e) => e.target.select()}
        onChange={(e) => write(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            write(undefined)
            e.currentTarget.blur()
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            write(undefined)
            set(fit(value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)), 'key ' + id)
          }
        }}
      />
      {unit && <small>{unit}</small>}
      {end}
    </div>
  )
}
export function Text({
  label,
  value,
  set,
  placeholder,
  area,
  live,
}: {
  label: string
  value: string
  set(value: string): void
  placeholder?: string
  area?: boolean
  live?: boolean
}) {
  const [text, write] = useState<string>()
  const id = useId()
  const Tag = area ? 'textarea' : 'input'
  return (
    <div className="w-field" data-wide="">
      <label htmlFor={id}>{label}</label>
      <Tag
        id={id}
        value={text ?? value}
        placeholder={placeholder}
        onChange={(e) => live ? set(e.target.value) : write(e.target.value)}
        onBlur={() => {
          if (text !== undefined && text !== value) set(text)
          write(undefined)
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape' || (e.key === 'Enter' && !area)) {
            if (e.key === 'Escape') write(undefined)
            ;(e.currentTarget as HTMLElement).blur()
          }
        }}
      />
    </div>
  )
}
// Neighbours with the same `group` stand under its name.
export type Choice = { value: string; label: string; group?: string; icon?: ReactNode; hint?: string; about?: string; disabled?: boolean; danger?: boolean } | '-'
export function Select({ label, value, options, set, bare, search }: { label: string; value?: string; options: Choice[]; set(value: string): void; bare?: boolean; search?: string }) {
  const now = options.find((o) => o !== '-' && o.value === value)
  return (
    <Menu
      label={label}
      options={options}
      value={value}
      search={search}
      pick={set}
      button={(open) => (
        <Button className={bare ? 'w-select bare' : 'w-select'} tip={label} onClick={open}>
          {!bare && <small>{label}</small>}
          <span>{now && now !== '-' ? now.label : 'Mixed'}</span>
          <ChevronDown />
        </Button>
      )}
    />
  )
}
export function Segments<T extends string>({
  label,
  value,
  options,
  set,
}: {
  label: string
  value?: T
  options: { value: T; label: string; icon: ReactNode }[]
  set(value: T): void
}) {
  return (
    <div className="w-segments" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} aria-label={o.label} title={o.label} onClick={() => set(o.value)}>
          {o.icon}
        </button>
      ))}
    </div>
  )
}
export function Switch({ label, on, set }: { label: string; on: boolean; set(on: boolean): void }) {
  return (
    <button type="button" className="w-switch" role="switch" aria-checked={on} onClick={() => set(!on)}>
      <span>{label}</span>
      <i aria-hidden="true" />
    </button>
  )
}
// Someone's picture, or the first letters of their name.
export function twoLetters(name: string) {
  const [first = '', ...rest] = name.trim().split(/\s+/)
  return (rest.length ? first.slice(0, 1) + rest.at(-1)!.slice(0, 1) : first.slice(0, 2)).toUpperCase()
}
export function Face({ name, photo }: { name: string; photo?: string }) {
  return (
    <span className="w-face" aria-hidden="true">
      {photo ? <img src={photo} alt="" /> : twoLetters(name)}
    </span>
  )
}
// A colour with its hex value and how opaque it is: #rrggbb or #rrggbbaa.
export function Color({ label, value, set, clear, opaque }: { label: string; value?: string; opaque?: boolean; set(value: string, join: string): void; clear?: () => void }) {
  const [text, write] = useState<string>()
  const id = useId()
  const solid = (value ?? '#000000').slice(0, 7),
    alpha = value && value.length === 9 ? parseInt(value.slice(7), 16) / 255 : 1
  const whole = (hex: string, a = alpha) =>
    hex.toLowerCase() +
    (a < 1
      ? Math.round(a * 255)
          .toString(16)
          .padStart(2, '0')
      : '')
  return (
    <div className="w-color">
      <label className="w-swatch" style={{ '--c': value ?? 'transparent' } as React.CSSProperties} title={label}>
        <input type="color" aria-label={label} value={solid} onChange={(e) => set(whole(e.target.value), 'colour ' + id)} />
      </label>
      <input
        aria-label={label + ' hex'}
        value={text ?? (value ? solid.slice(1).toUpperCase() : '')}
        placeholder="None"
        onFocus={(e) => e.target.select()}
        onChange={(e) => write(e.target.value)}
        onBlur={() => {
          const hex = text?.trim().replace(/^#/, '')
          write(undefined)
          if (hex && /^([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(hex))
            set(('#' + (hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex)).toLowerCase(), 'type ' + id + Date.now())
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
      {!opaque && <Num label="%" value={Math.round(alpha * 100)} min={0} max={100} set={(v, join) => set(whole(solid, v / 100), join)} />}
      {clear && (
        <Button tip={'Remove ' + label} onClick={clear}>
          <X />
        </Button>
      )}
    </div>
  )
}

// A list of choices at a button or at the pointer. The arrow keys move through it.
export function Menu({
  label,
  options,
  value,
  pick,
  button,
  at,
  close,
  search,
}: {
  label: string
  // Puts a field above a long list. This is what it says while it is empty.
  search?: string
  options: Choice[]
  value?: string
  pick(value: string): void
  button?: (open: () => void) => ReactNode
  // For a right click.
  at?: { x: number; y: number }
  close?: () => void
}) {
  const [open, set] = useState(!!at)
  const [words, look] = useState('')
  const wanted = words.trim().toLowerCase()
  const shown = wanted ? options.filter((o) => o !== '-' && [o.label, o.group, o.about].some((s) => s?.toLowerCase().includes(wanted))) : options
  const anchor = useRef<HTMLSpanElement>(null),
    list = useRef<HTMLDivElement>(null)
  const shut = () => {
    set(false)
    look('')
    close?.()
  }
  useLayoutEffect(() => {
    if (!open) return
    const el = list.current!,
      from = at ? { left: at.x, bottom: at.y, top: at.y, right: at.x } : anchor.current!.firstElementChild!.getBoundingClientRect()
    el.showPopover()
    const { width, height } = el.getBoundingClientRect()
    const below = from.bottom + 4 + height < innerHeight || from.top < height
    el.style.left = Math.max(6, Math.min(innerWidth - width - 6, from.left)) + 'px'
    el.style.top = Math.max(6, below ? Math.min(from.bottom + (at ? 0 : 4), innerHeight - height - 6) : from.top - height - 4) + 'px'
    ;(el.querySelector<HTMLElement>('input') ?? el.querySelector<HTMLElement>('[aria-checked=true]') ?? el.querySelector<HTMLElement>('button:enabled') ?? el).focus({ preventScroll: true })
  }, [open])
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) shut()
    }
    // The click that opened it has to end first.
    const timer = setTimeout(() => document.addEventListener('pointerdown', away, true))
    window.addEventListener('blur', shut)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerdown', away, true)
      window.removeEventListener('blur', shut)
    }
  }, [open])
  return (
    <>
      {button && (
        <span ref={anchor} className="w-anchor">
          {button(() => set(!open))}
        </span>
      )}
      {open && (
        <div
          ref={list}
          popover="manual"
          role="menu"
          tabIndex={-1}
          aria-label={label}
          className="w-menu"
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            e.stopPropagation()
            const all = [...list.current!.querySelectorAll<HTMLElement>('button:enabled')],
              i = all.indexOf(document.activeElement as HTMLElement)
            if (e.key === 'Escape' || e.key === 'Tab') {
              e.preventDefault()
              shut()
              anchor.current?.querySelector('button')?.focus()
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
            } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
              e.preventDefault()
              all[0]?.click()
            } else if (e.key.length === 1 && !(e.target instanceof HTMLInputElement) && !e.ctrlKey && !e.metaKey && e.key !== ' ')
              all.find((b, n) => n > i && b.textContent!.toLowerCase().startsWith(e.key.toLowerCase()))?.focus()
          }}
        >
          {search && <input type="search" aria-label={search} placeholder={search} value={words} onChange={(e) => look(e.target.value)} />}
          {search && !shown.length && <p>Nothing with this name.</p>}
          {shown.map((o, i) =>
            o === '-' ? (
              <hr key={i} />
            ) : (
              <Fragment key={o.value + i}>
              {o.group && o.group !== (shown[i - 1] as { group?: string } | undefined)?.group && <h4>{o.group}</h4>}
              <button
                type="button"
                role={value === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={value === undefined ? undefined : value === o.value}
                disabled={o.disabled}
                data-danger={o.danger}
                onClick={() => {
                  shut()
                  pick(o.value)
                }}
              >
                {o.icon}
                <span>
                  {o.label}
                  {o.about && <small>{o.about}</small>}
                </span>
                {o.hint && <kbd>{o.hint}</kbd>}
                {value !== undefined && value === o.value && <Check />}
              </button>
              </Fragment>
            ),
          )}
        </div>
      )}
    </>
  )
}
export function Dialog({ title, close, wide, children }: { title: string; close(): void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  // Taken before a field of the dialog gets the focus, so the keyboard goes on where it was.
  const [from] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    // Without a field nothing is marked yet: a ring around Close says nothing.
    ;(d.querySelector<HTMLElement>('input:not([type=hidden]),textarea') ?? d).focus()
    return () => {
      d.close()
      if (document.activeElement === document.body && from?.isConnected) from.focus({ preventScroll: true })
    }
  }, [from])
  // Beside the page, so it never takes the looks of the bar or the list it was opened from.
  return createPortal(
    <dialog
      ref={ref}
      tabIndex={-1}
      className="w-dialog"
      data-wide={wide}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.target === e.currentTarget && close()}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <Button tip="Close" onClick={close}>
            <X />
          </Button>
        </header>
        {children}
      </div>
    </dialog>,
    document.querySelector('.work') ?? document.body,
  )
}
// One line at the foot of the editor, for a moment.
export const toast: { show: (text: string, undo?: () => void) => unknown } = { show: () => {} }
export function Toast() {
  const [now, set] = useState<{ text: string; undo?: () => void; n: number }>()
  useEffect(() => {
    toast.show = (text, undo) => text && set({ text, undo, n: Date.now() })
    return () => {
      toast.show = () => {}
    }
  }, [])
  useEffect(() => {
    if (!now) return
    const timer = setTimeout(() => set(undefined), now.undo ? 7000 : 3500)
    return () => clearTimeout(timer)
  }, [now])
  return (
    <div className="w-toast" role="status" data-on={!!now}>
      {now?.text}
      {now?.undo && (
        <button
          type="button"
          onClick={() => {
            now.undo!()
            set(undefined)
          }}
        >
          Undo
        </button>
      )}
    </div>
  )
}
// Saves something made in the browser as a file.
export function download(data: Blob | Uint8Array | string, name: string, type = 'application/octet-stream') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data as BlobPart], { type }))
  link.download = fileName(name)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
// Whether a key belongs to a field the person types in.
export const typing = (e: { target: EventTarget | null }) =>
  e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
