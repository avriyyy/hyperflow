import { useEffect, useRef, useState } from 'react'
import {
  Component,
  Diamond,
  Plus,
  X,
  Trash2,
  ChevronDown,
  Check,
  Pencil,
  Ellipsis,
} from 'lucide-react'
import type { Placement, VariantAxis } from './model'
import { normalize } from './variants'
const value = (name: string) => ({ id: crypto.randomUUID(), name, edits: {} })
const clean = (s: string) => s.trim().toLowerCase()
export function VariantPanel({
  main,
  selection,
  change,
  choose,
  uses,
  focus,
  remove,
}: {
  main: Placement
  selection: Placement[]
  change: (axes: VariantAxis[], choices: Record<string, string>) => void
  choose: (id: string, value: string) => void
  uses: { page: string; item: Placement }[]
  focus: (item: Placement) => void
  remove: () => void
}) {
  const editing = main === selection[0]
  const axes = main.variants || []
  const [panel, show] = useState('')
  const [draft, set] = useState<VariantAxis>()
  const [pos, move] = useState({ left: 0, top: 0 })
  const ref = useRef<HTMLDivElement>(null)
  function open(key: string, el: HTMLElement) {
    const rect = el.getBoundingClientRect()
    const rail = el.closest('.d-card')!.getBoundingClientRect()
    const dropdown = axes.some((a) => a.id === key)
    move({
      left: Math.max(
        6,
        Math.min(
          innerWidth - (dropdown ? 186 : 262),
          dropdown ? rect.left : rail.left - 264,
        ),
      ),
      top: Math.max(
        6,
        Math.min(
          innerHeight - (dropdown ? 210 : 365),
          dropdown ? rect.bottom + 3 : rect.top,
        ),
      ),
    })
    show(panel === key ? '' : key)
  }
  useEffect(() => {
    if (!panel) return
    function close(e: Event) {
      if (!ref.current?.contains(e.target as Node)) show('')
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        show('')
      }
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [panel])
  const active = axes.find((a) => a.id === panel)
  const valid =
    draft &&
    clean(draft.name) &&
    !axes.some(
      (a) => a.id !== draft.id && clean(a.name) === clean(draft.name),
    ) &&
    draft.values.every((v) => clean(v.name)) &&
    new Set(draft.values.map((v) => clean(v.name))).size === draft.values.length
  function save(next: VariantAxis[]) {
    const choices = normalize(next, main.choices)
    change(next, choices)
    show('')
  }
  function edit(el: HTMLElement, axis?: VariantAxis) {
    set(
      axis || { id: crypto.randomUUID(), name: '', values: [value('Default')] },
    )
    open(axis ? 'edit' : 'add', el)
  }
  if (!editing && !axes.length) return null
  return (
    <div ref={ref} className="variant-panel">
      {editing && (
        <div className="instance-head">
          <button onClick={(e) => open('main', e.currentTarget)}>
            <Component />
            <span>{main.graphic?.name}</span>
          </button>
          <button
            aria-label="Add property"
            title="Add property"
            disabled={axes.length >= 24}
            onClick={(e) => edit(e.currentTarget)}
          >
            <Plus />
          </button>
          <button
            aria-label="Instances"
            title={uses.length + ' instances'}
            onClick={(e) => open('uses', e.currentTarget)}
          >
            <Diamond />
          </button>
          <button
            aria-label="Component options"
            onClick={(e) => open('main', e.currentTarget)}
          >
            <Ellipsis />
          </button>
        </div>
      )}
      {axes.map((axis) => {
        const current = selection.map(
          (i) => normalize(axes, i.choices)[axis.id],
        )
        const selected =
          new Set(current).size > 1
            ? 'Mixed'
            : axis.values.find((v) => v.id === current[0])?.name
        return (
          <div key={axis.id} className="variant-row">
            {!editing && <span>{axis.name}</span>}
            <button
              aria-label={axis.name}
              aria-expanded={panel === axis.id}
              onClick={(e) => open(axis.id, e.currentTarget)}
            >
              {editing ? (
                <>
                  <Diamond />
                  <span>
                    {axis.name}·{selected}
                    <small>
                      {axis.values
                        .filter((v) => v.name !== selected)
                        .map((v) => ', ' + v.name)}
                    </small>
                  </span>
                </>
              ) : (
                <>
                  <span>{selected}</span>
                  <ChevronDown />
                </>
              )}
            </button>
            {editing && (
              <button
                title="Edit property"
                onClick={(e) => edit(e.currentTarget, axis)}
              >
                <Ellipsis />
              </button>
            )}
          </div>
        )
      })}
      {panel && (
        <div
          style={pos}
          className={'variant-popup ' + (active ? 'choices' : '')}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {active ? (
            <>
              {active.values.map((v) => (
                <button
                  key={v.id}
                  onClick={() => {
                    choose(active.id, v.id)
                    show('')
                  }}
                >
                  {v.name}
                  {selection.every(
                    (i) => normalize(axes, i.choices)[active.id] === v.id,
                  ) && <Check />}
                </button>
              ))}
              {editing && (
                <button
                  className="edit-axis"
                  onClick={(e) => edit(e.currentTarget, active)}
                >
                  <Pencil />
                  Edit property
                </button>
              )}
            </>
          ) : panel === 'uses' ? (
            <>
              <b>Instances · {uses.length}</b>
              {uses.map((u) => (
                <button
                  key={u.item.id}
                  onClick={() => {
                    show('')
                    focus(u.item)
                  }}
                >
                  <Diamond />
                  {u.page} · {u.item.graphic?.name}
                </button>
              ))}
            </>
          ) : panel === 'main' ? (
            <>
              <button onClick={() => show('uses')}>
                Instances ({uses.length})
              </button>
              <button onClick={remove}>Remove component</button>
            </>
          ) : (
            draft && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!valid) return
                  const axis = {
                    ...draft,
                    name: draft.name.trim(),
                    values: draft.values.map((v) => ({
                      ...v,
                      name: v.name.trim(),
                    })),
                  }
                  const list =
                    panel === 'add'
                      ? [...axes, axis]
                      : axes.map((a) => (a.id === axis.id ? axis : a))
                  save(list)
                  if (panel === 'add') {
                    set(axis)
                    show('edit')
                  }
                }}
              >
                <b>
                  {panel === 'add' ? 'Add property' : 'Edit variant property'}
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={() => show('')}
                  >
                    <X />
                  </button>
                </b>
                <label>
                  Name
                  <input
                    autoFocus
                    required
                    aria-label="Property name"
                    maxLength={100}
                    value={draft.name}
                    onChange={(e) => set({ ...draft, name: e.target.value })}
                  />
                </label>
                {panel === 'add' ? (
                  <label>
                    Type
                    <div>
                      <Diamond />
                      Variant
                    </div>
                  </label>
                ) : (
                  <>
                    Values
                    {draft.values.map((v, index) => (
                      <div key={v.id}>
                        <input
                          required
                          aria-label={'Value ' + (index + 1)}
                          maxLength={100}
                          value={v.name}
                          onChange={(e) =>
                            set({
                              ...draft,
                              values: draft.values.map((o) =>
                                o === v ? { ...v, name: e.target.value } : o,
                              ),
                            })
                          }
                        />
                        <button
                          type="button"
                          disabled={!index}
                          title="Delete value"
                          onClick={() =>
                            set({
                              ...draft,
                              values: draft.values.filter((o) => o !== v),
                            })
                          }
                        >
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      disabled={draft.values.length >= 64}
                      onClick={() =>
                        set({ ...draft, values: [...draft.values, value('')] })
                      }
                    >
                      <Plus />
                      Add value
                    </button>
                  </>
                )}
                <div>
                  {panel === 'edit' && (
                    <button
                      type="button"
                      title="Delete property"
                      onClick={() =>
                        save(axes.filter((a) => a.id !== draft.id))
                      }
                    >
                      <Trash2 />
                    </button>
                  )}
                  <button className="primary" disabled={!valid}>
                    {panel === 'add' ? 'Create property' : 'Save'}
                  </button>
                </div>
              </form>
            )
          )}
        </div>
      )}
    </div>
  )
}
