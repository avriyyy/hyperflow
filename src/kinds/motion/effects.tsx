import { useContext, useRef, useState } from 'react'
import { ChevronDown, Eye, EyeOff, GripVertical, Plus, X } from 'lucide-react'
import type { WorkFile } from '../../work/file'
import { Button, Color, Menu, Row, Section, Select, toast } from '../../work/parts'
import { newId, type Edit } from '../../work/model'
import { effects } from './catalog'
import { Amount, At, choices, words } from './fields'
import type { EffectItem, Layer } from './schema'
import { pickFile } from './pick'

const list = Object.entries(effects).map(([value, e]) => ({ value, label: e.title, group: e.group, about: e.about }))
export function Effects({ file }: { file: WorkFile }) {
  const at = useContext(At),
    { l, set } = at,
    all = l.effects ?? []
  const [open, show] = useState<number | undefined>(all.length === 1 ? 0 : undefined)
  const rows = useRef<HTMLOListElement>(null)
  const [drag, move] = useState<{ from: number; to: number }>()
  const write = (next: EffectItem[]) => set({ effects: next.length ? next : null })
  function put(from: number, to: number) {
    to = Math.max(0, Math.min(all.length - 1, to))
    if (from === to) return
    const next = [...all]
    next.splice(to, 0, ...next.splice(from, 1))
    write(next)
    at.pick('x')
    show(open === from ? to : undefined)
  }
  // The table of a color LUT goes when no effect uses it any more.
  function loose(gone: EffectItem): Edit[] {
    if (!gone.lut || file.get(gone.lut)?.type !== 'lut') return []
    let uses = 0
    for (const i of file.items.values()) for (const e of (i as Layer).effects ?? []) if (e.lut === gone.lut) uses++
    return uses > 1 ? [] : [{ id: gone.lut, drop: true }]
  }
  async function table(i: number, f: File) {
    const { readCube } = await import('./cube')
    const lut = readCube(await f.text(), f.name),
      id = newId()
    const edits: Edit[] = [
      { id, data: { type: 'lut', at: 'Zy', ...lut } },
      { id: l.id, set: { effects: all.map((e, k) => (k === i ? { ...e, lut: id } : e)) } },
    ]
    file.edit([...edits, ...loose(all[i])], 'Added LUT')
  }
  return (
    <Section
      title="Effects"
      fold="open"
      action={
        <Menu
          label="Add effect"
          search="Find an effect"
          options={list}
          pick={(kind) => {
            if (all.length >= 24) return toast.show('A layer can have 24 effects.')
            write([...all, { kind }])
            show(all.length)
          }}
          button={(toggle) => (
            <Button className="w-text" tip="Add effect" onClick={toggle}>
              <Plus />
              Effect
            </Button>
          )}
        />
      }
    >
      {all.length > 0 && (
        <ol ref={rows} className="motion-effects">
          {all.map((e, i) => {
            const known = effects[e.kind]
            if (!known) return null
            const patch = (next: Partial<EffectItem>, join?: string) => set({ effects: all.map((o, k) => (k === i ? { ...o, ...next } : o)) }, join)
            const names = Object.keys(known.amounts)
            return (
              <li
                key={i + e.kind}
                data-off={e.off}
                data-drag={drag?.from === i}
                data-into={drag && drag.to === i && drag.from !== i ? (drag.from < i ? 'below' : 'above') : undefined}
              >
                <header>
                  <button
                    type="button"
                    className="motion-grip"
                    aria-label={'Move ' + known.title + '. Arrow keys change the order.'}
                    title="Drag to change the order"
                    onKeyDown={(k) => {
                      if (k.key !== 'ArrowUp' && k.key !== 'ArrowDown') return
                      k.preventDefault()
                      k.stopPropagation()
                      const to = i + (k.key === 'ArrowUp' ? -1 : 1)
                      put(i, to)
                      requestAnimationFrame(() =>
                        rows.current?.querySelectorAll<HTMLElement>('.motion-grip')[Math.max(0, Math.min(all.length - 1, to))]?.focus(),
                      )
                    }}
                    onPointerDown={(p) => {
                      p.preventDefault()
                      p.currentTarget.focus()
                      p.currentTarget.setPointerCapture(p.pointerId)
                      move({ from: i, to: i })
                    }}
                    onPointerMove={(p) => {
                      if (!drag) return
                      const items = [...rows.current!.children].map((c) => c.getBoundingClientRect())
                      let to = items.filter((r) => p.clientY > r.top + r.height / 2).length
                      if (to > drag.from) to--
                      if (to !== drag.to) move({ ...drag, to })
                    }}
                    onLostPointerCapture={() => {
                      if (drag) put(drag.from, drag.to)
                      move(undefined)
                    }}
                  >
                    <GripVertical />
                  </button>
                  <button type="button" className="motion-effect-name" aria-expanded={open === i} onClick={() => show(open === i ? undefined : i)}>
                    {known.title}
                    <ChevronDown />
                  </button>
                  <Button tip={(e.off ? 'Show ' : 'Hide ') + known.title.toLowerCase()} onClick={() => patch({ off: !e.off })}>
                    {e.off ? <EyeOff /> : <Eye />}
                  </Button>
                  <Button
                    tip={'Remove ' + known.title.toLowerCase()}
                    onClick={() => {
                      const next = all.filter((_, k) => k !== i)
                      file.edit([{ id: l.id, set: { effects: next.length ? next : null } }, ...loose(e)], 'Removed effect')
                      at.pick('x')
                      show(undefined)
                    }}
                  >
                    <X />
                  </Button>
                </header>
                {open === i && (
                  <div>
                    {Array.from({ length: Math.ceil(names.length / 2) }, (_, n) => (
                      <Row key={n}>
                        {names.slice(n * 2, n * 2 + 2).map((k) => (
                          <Amount key={k} id={`effects/${i}/${k}`} label={words(k)} />
                        ))}
                      </Row>
                    ))}
                    {Object.entries(known.colors ?? {}).map(([k, normal]) => (
                      <Color key={k} label={words(k)} value={(e[k] as string) ?? normal} set={(c, join) => patch({ [k]: c }, join)} />
                    ))}
                    {Object.entries(known.choices ?? {}).map(([k, options]) => (
                      <Select
                        key={k}
                        label={words(k)}
                        value={(e[k] as string) ?? options[0]}
                        options={choices(options)}
                        set={(v) => patch({ [k]: v })}
                      />
                    ))}
                    {e.kind === 'lut' && (
                      <Button onClick={() => pickFile('.cube', (f) => table(i, f))}>
                        {String(file.get(e.lut ?? '')?.name ?? 'Choose .cube file')}
                      </Button>
                    )}
                    {e.kind === 'motionBlur' && (
                      <small>Streaks follow the keys of this layer. Two keys for position, size or angle make it visible.</small>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </Section>
  )
}
