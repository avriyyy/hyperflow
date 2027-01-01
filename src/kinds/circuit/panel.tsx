import { shieldHosts } from './shields'
import { useEffect, useMemo, useState } from 'react'
import { Cable, CircleCheck, FlipHorizontal2, Lock, OctagonAlert, RotateCw, Trash2, TriangleAlert, Unlock } from 'lucide-react'
import { useAll, useItem, type WorkFile } from '../../work/file'
import type { Edit, Item, Problem } from '../../work/model'
import { Button, Color, Num, Row, Section, Select, Text } from '../../work/parts'
import { arrange } from './arrange'
import type { Canvas } from './canvas'
import { check, mend, nameOf, pinName, unwired } from './check'
import { bench, isBoard, isJoint, split, type PartItem, type WireItem } from './net'
import { partOf } from './parts/index'
import { colors, netOf } from './render'
import type { Play } from './play'
import { still } from './parts/still'
import { Feels } from './run'

// Counts the changes, for what is worked out from the whole file.
export function useBeat(file: WorkFile) {
  const [n, set] = useState(0)
  useEffect(() => file.on('*', () => set((v) => v + 1)), [file])
  return n
}
// Checked again a moment after the last change.
export function useProblems(file: WorkFile) {
  const [list, set] = useState<Problem[]>(() => check(file.items))
  useEffect(() => {
    let timer = 0
    const stop = file.on('*', () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => set(check(file.items)), 180)
    })
    return () => (clearTimeout(timer), stop())
  }, [file])
  return list
}
export function Problems({ list, file, go }: { list: Problem[]; file: WorkFile; go?(id: string): void }) {
  return (
    <ul className="circuit-problems">
      {list.map((p, i) => {
        const Icon = p.level === 'error' ? OctagonAlert : TriangleAlert
        return (
          <li key={i} data-level={p.level}>
            <Icon />
            <div>
              {go && p.id && file.get(p.id) ? (
                <button type="button" onClick={() => go(p.id!)}>
                  {p.text}
                </button>
              ) : (
                <span>{p.text}</span>
              )}
              {!file.readOnly && i < 12 && p.repair && <Button onClick={() => file.edit(p.repair!, unwired.test(p.text) ? 'Connected a part' : 'Repaired the wiring')}>{unwired.test(p.text) ? 'Connect' : 'Fix'}</Button>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
export function Panel({ file, ids, problems, canvas, go, play }: { file: WorkFile; ids: string[]; problems: Problem[]; play: Play; canvas: () => Canvas | undefined; go(id: string): void }) {
  const item = useItem(file, ids[0] ?? ''),
    size = useAll(file, () => [...file.items.values()].filter((i) => i.type === 'part').length)
  if (play.on || play.busy) {
    const part = item?.type === 'part' && partOf.get(String(item.part))
    if (play.on && part && Object.keys(part.feels ?? {}).length)
      return <Feels key={item!.id} play={play} item={item as PartItem} />
    return <Section title={play.busy ? 'Building' : 'Simulation'}>
      <p>{play.busy ? 'Sensor controls appear when the simulation starts.' : 'Select a sensor or an input to adjust it. Stop the simulation to edit wiring.'}</p>
    </Section>
  }
  if (!item || !['part', 'wire', 'note'].includes(item.type))
    return (
      <>
        <Section
          title={problems.length ? (problems.length === 1 ? 'One thing to look at' : problems.length + ' things to look at') : 'Wiring'}
          action={
            !file.readOnly &&
            problems.length > 1 &&
            problems.slice(0, 12).some((p) => !unwired.test(p.text) && p.repair) && <Button onClick={() => file.edit(mend(file.items), 'Repaired the wiring')}>Fix all</Button>
          }
        >
          {problems.length > 0 ? (
            <Problems list={problems.slice(0, 40)} file={file} go={go} />
          ) : size ? (
            <p className="circuit-fine">
              <CircleCheck />
              Nothing wrong found.
            </p>
          ) : (
            <p className="circuit-fine">Put a board and some parts on the table, then draw wires from pin to pin.</p>
          )}
        </Section>
        {size > 1 && !file.readOnly && (
          <Section title="Layout">
            <Button
              className="w-text"
              onClick={() => {
                const edits = mend(file.items, true)
                if (edits.length) file.edit(edits, 'Wired the circuit')
                requestAnimationFrame(() => canvas()?.fit())
              }}
            >
              <Cable />
              Auto wire
            </Button>
            <Button
              className="w-text"
              onClick={() => {
                const edits: Edit[] = [...arrange(file.items, true), ...[...file.items.values()].filter((i) => i.type === 'wire' && i.via).map((i) => ({ id: i.id, set: { via: null } }))]
                file.edit(edits, 'Tidied the circuit')
                requestAnimationFrame(() => canvas()?.fit())
              }}
            >
              Tidy up
            </Button>
            <p className="circuit-about">Auto wire connects what has no wires yet, adds what is missing and finds a clean way for every cable. Tidy up also moves the parts.</p>
          </Section>
        )}
      </>
    )
  if (ids.length > 1) return <Several file={file} ids={ids} canvas={canvas} />
  const mine = problems.filter((p) => p.id === item.id)
  return (
    <>
      {item.type === 'part' ? <PartPanel key={item.id} file={file} item={item as PartItem} canvas={canvas} go={go} /> : item.type === 'wire' ? <WirePanel file={file} item={item as WireItem} go={go} /> : <NotePanel file={file} item={item} />}
      {mine.length > 0 && (
        <Section title="To look at">
          <Problems list={mine} file={file} />
        </Section>
      )}
    </>
  )
}
const change = (file: WorkFile, id: string, set: Record<string, unknown>, label: string, join?: string) => file.edit([{ id, set }], label, join)
function PartPanel({ file, item, canvas, go }: { file: WorkFile; item: PartItem; canvas: () => Canvas | undefined; go(id: string): void }) {
  const part = partOf.get(item.part),
    rev = useBeat(file)
  const pins = useMemo(() => {
    const b = bench(file.items)
    if (!b.parts.has(item.id) || isBoard(part)) return []
    const seen = new Set<string>()
    return [...b.parts.get(item.id)!.pins.keys()].flatMap((pin) => {
      const net = b.netOf.get(item.id + '.' + pin),
        others = [...new Set((net?.pins ?? []).filter((e) => split(e)[0] !== item.id && !isJoint(b.parts.get(split(e)[0])?.part)).map((e) => split(e)[0]))]
      // The five grounds of a board are one line here.
      if (part?.chip && (!others.length || seen.has(net!.id))) return []
      if (net) seen.add(net.id)
      const first = net?.pins.find((e) => split(e)[0] === others[0])
      return [{ pin: pinName(b, item.id + '.' + pin), to: first ? nameOf(b, others[0]) + ' ' + pinName(b, first) + (others.length > 1 ? ' and ' + (others.length - 1) + ' more' : '') : '', id: others[0] }]
    })
  }, [file, item, rev])
  const hosts = shieldHosts(item.part)
  const boards = hosts.length ? [...file.items.values()].filter((candidate) => candidate.type === 'part' && hosts.includes(String(candidate.part))) : []
  if (!part) return <Section title={item.part}>This part is not in this version of Hyperflow. Update the app to see it.</Section>
  return (
    <>
      <Section
        title={part.name}
        action={
          <Button tip={item.locked ? 'Unlock' : 'Lock'} onClick={() => change(file, item.id, { locked: item.locked ? null : true }, item.locked ? 'Unlocked a part' : 'Locked a part')}>
            {item.locked ? <Lock /> : <Unlock />}
          </Button>
        }
      >
        <Text label="Name" value={item.name ?? ''} placeholder={part.short} set={(v) => change(file, item.id, { name: v.trim().slice(0, 60) || part.short }, 'Named a part')} />
        {Object.entries(part.set ?? {}).map(([key, s]) => {
          const now = item.set?.[key] ?? s.start,
            set = (v: string | number, join?: string) => change(file, item.id, { ['set/' + key]: v }, 'Changed ' + s.label.toLowerCase(), join)
          return s.kind === 'choice' ? (
            <Select key={key} label={s.label} value={String(now)} options={s.choices.map(([value, label]) => ({ value, label }))} set={set} />
          ) : (
            <Num key={key} label={s.label} unit={s.unit} min={s.min} max={s.max} value={Number(now)} set={set} />
          )
        })}
        {!!hosts.length && (
          <Select label="Mounted on" value={item.mountedOn ?? ''} options={[
            { value: '', label: 'Unmounted' },
            ...boards.map((board) => ({ value: board.id, label: String(board.name ?? partOf.get(String(board.part))?.name ?? board.id) })),
          ]} set={(value) => change(file, item.id, { mountedOn: value || null }, value ? 'Mounted a shield' : 'Unmounted a shield')} />
        )}
        <p className="circuit-about">{part.about}</p>
        {still.has(part.id) && <p className="circuit-about">Wiring only: it can be wired and checked, but it does nothing yet when the circuit runs.</p>}
        {!item.locked && (
          <Row>
            <Button onClick={() => canvas()?.turn()}>
              <RotateCw />
              Turn
            </Button>
            <Button onClick={() => canvas()?.flip()}>
              <FlipHorizontal2 />
              Mirror
            </Button>
            <Button onClick={() => canvas()?.remove()}>
              <Trash2 />
              Remove
            </Button>
          </Row>
        )}
      </Section>
      {pins.length > 0 && (
        <Section title="Pins">
          <dl className="circuit-pins">
            {pins.map((p) => (
              <div key={p.pin + p.to}>
                <dt>{p.pin}</dt>
                <dd>
                  {p.id ? (
                    <button type="button" onClick={() => go(p.id!)}>
                      {p.to}
                    </button>
                  ) : (
                    <i>free</i>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </>
  )
}
function WirePanel({ file, item, go }: { file: WorkFile; item: WireItem; go(id: string): void }) {
  const b = bench(file.items),
    net = netOf(b, item)
  const end = (e: string) => {
    const [id] = split(e)
    return (
      <button type="button" onClick={() => go(id)}>
        {nameOf(b, id)} {pinName(b, e)}
      </button>
    )
  }
  return (
    <Section title="Wire">
      <dl className="circuit-pins">
        <div>
          <dt>From</dt>
          <dd>{end(item.a)}</dd>
        </div>
        <div>
          <dt>To</dt>
          <dd>{end(item.b)}</dd>
        </div>
        {net && (
          <div>
            <dt>Signal</dt>
            <dd>{net.name}</dd>
          </div>
        )}
      </dl>
      <Color label="Color" opaque value={item.color ?? colors(b).get(net?.id ?? '')} set={(color, join) => change(file, item.id, { color }, 'Colored a wire', join)} clear={item.color ? () => change(file, item.id, { color: null }, 'Colored a wire') : undefined} />
      {item.via && <Button onClick={() => change(file, item.id, { via: null }, 'Let a wire find its way')}>Find the way again</Button>}
      <Button onClick={() => file.edit([{ id: item.id, drop: true }], 'Removed a wire')}>
        <Trash2 />
        Remove
      </Button>
    </Section>
  )
}
const NotePanel = ({ file, item }: { file: WorkFile; item: Item }) => (
  <Section title="Note">
    <Text area label="Text" value={String(item.text)} set={(text) => text.trim() && change(file, item.id, { text: text.slice(0, 2000) }, 'Changed a note')} />
    <Button onClick={() => file.edit([{ id: item.id, drop: true }], 'Removed a note')}>
      <Trash2 />
      Remove
    </Button>
  </Section>
)
function Several({ file, ids, canvas }: { file: WorkFile; ids: string[]; canvas: () => Canvas | undefined }) {
  const wires = ids.map((id) => file.get(id)).filter((i) => i?.type === 'wire') as unknown as WireItem[]
  return (
    <Section title={ids.length + ' selected'}>
      {wires.length === ids.length && <Color label="Color" opaque value={wires[0].color} set={(color, join) => file.edit(wires.map((w) => ({ id: w.id, set: { color } })), 'Colored wires', join)} />}
      <Button onClick={() => canvas()?.copy()}>Duplicate</Button>
      <Button onClick={() => canvas()?.remove()}>
        <Trash2 />
        Remove
      </Button>
    </Section>
  )
}
