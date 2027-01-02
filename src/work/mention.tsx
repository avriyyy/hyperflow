import { LayoutTemplate } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Account, Summary } from '../studio/model'
import { focusNow, listenMentions, mention, type Focus } from './desk'
import { desktop } from './desktop'
import { about, urlOf } from './kinds'
import type { Spot } from './task'

// Places people point at in a message to an agent: a layer, a slide, some cells, a sentence, or a
// whole file. They stand in the sentence itself as @name, and the agent gets the exact place.
type Loose = { type: string; name?: unknown; title?: unknown; label?: unknown; text?: unknown; runs?: unknown; rows?: unknown }
const plain = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((r) => (r && typeof r === 'object' && 'text' in r ? String(r.text) : '')).join('') : '')
// What an item is called by people: its name, or how its words begin.
export const wordsOf = (i: Loose) => [i.name, i.title, i.runs, i.text, i.label].map((v) => plain(v).replace(/\s+/g, ' ').trim()).find(Boolean)
export function nameOf(i: Loose) {
  const type = i.type[0].toUpperCase() + i.type.slice(1)
  // A table is known by what stands in its first cell.
  const first = Array.isArray(i.rows) && Array.isArray(i.rows[0]) ? i.rows[0].map((c: { runs?: unknown }) => plain(c?.runs).trim()).find(Boolean) : undefined
  return short(wordsOf(i) ?? (first ? type + ' ' + first : type))
}
export function short(text: string, most = 34) {
  const line = text.replace(/[@\s]+/g, ' ').trim()
  return line.length > most ? line.slice(0, most).replace(/\s\S*$/, '') + '…' : line
}
// What is selected, as one place. Nothing selected means the part that is open.
export function spotOf(f?: Focus): Spot | undefined {
  if (!f) return
  const { file, part, ids, names, cell, quote } = f
  if (quote) return { file, part, ids: ids.slice(0, 1), quote, name: '“' + short(quote, 26) + '”' }
  if (cell) return { file, part, cell, name: cell }
  if (ids.length) return { file, part, ids: ids.slice(0, 100), name: short(names[0] || 'Selection') + (ids.length > 1 ? ' +' + (ids.length - 1) : '') }
}
// For the menus of the editors. Agents work in the desktop app.
export const mentionChoice = () => desktop ? [{ value: 'mention', label: 'Mention to agent', hint: 'Ctrl Shift J' }, '-' as const] : []
export function mentionSelection() {
  const spot = spotOf(focusNow())
  if (spot) mention(spot)
}
const spelled = (spot: Spot) => (spot.template ? '#' : '@') + spot.name
const same = (a: Spot, b: Spot) => a.template === b.template && JSON.stringify([a.file, a.part, a.ids, a.cell, a.quote]) === JSON.stringify([b.file, b.part, b.ids, b.cell, b.quote])

const inText = (text: string, spots: Spot[]) => {
  // The longest first, so “@Title 2” is not taken for “@Title”.
  const names = [...new Set(spots.map(spelled))].sort((a, b) => b.length - a.length)
  if (!names.length) return [{ text, spot: undefined }]
  const find = new RegExp('(?:' + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g')
  const out: { text: string; spot?: Spot }[] = []
  let last = 0
  for (const m of text.matchAll(find)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    out.push({ text: m[0], spot: spots.find((s) => spelled(s) === m[0]) })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}
export function useMentions(box: RefObject<HTMLTextAreaElement | null>, text: string, write: (text: string) => void) {
  const [spots, set] = useState<Spot[]>([])
  const now = useRef({ text, spots })
  now.current = { text, spots }
  // Puts it where the cursor is, or in place of the word that was begun with an @.
  function add(spot: Spot, from = box.current?.selectionStart ?? now.current.text.length, to = box.current?.selectionEnd ?? from) {
    const { text, spots } = now.current
    let known = spots.find((s) => same(s, spot))
    if (!known) {
      let name = spot.name
      for (let n = 2; spots.some((s) => s.template === spot.template && s.name === name); n++) name = spot.name + ' ' + n
      known = { ...spot, name }
    }
    const before = text.slice(0, from),
      gap = before && !/\s$/.test(before) ? ' ' : '',
      word = gap + spelled(known) + (/^\s/.test(text.slice(to)) ? '' : ' ')
    const next = before + word + text.slice(to),
      at = from + word.length
    const list = spots.includes(known) ? spots : [...spots.filter((s) => next.includes(spelled(s))), known].slice(-20)
    now.current = { text: next, spots: list }
    set(list)
    write(next)
    requestAnimationFrame(() => (box.current?.focus(), box.current?.setSelectionRange(at, at)))
  }
  const put = useRef(add)
  put.current = add
  useEffect(() => listenMentions((s) => put.current(s)), [])
  return {
    spots,
    add,
    // Goes away as one piece.
    drop(el: HTMLTextAreaElement) {
      if (el.selectionStart !== el.selectionEnd) return false
      let at = 0
      for (const v of inText(text, spots)) {
        const end = at + v.text.length
        if (v.spot && end === el.selectionStart) {
          const from = at
          write(text.slice(0, from) + text.slice(end))
          requestAnimationFrame(() => el.setSelectionRange(from, from))
          return true
        }
        at = end
      }
      return false
    },
    send: () => inText(text.trim(), spots).flatMap((v) => v.spot ?? []).filter((s, i, all) => all.indexOf(s) === i),
    clear: () => set([]),
  }
}
// Lies behind the words of the message and gives the places in it a ground.
export function Marks({ text, spots }: { text: string; spots: Spot[] }) {
  if (!spots.length) return null
  return (
    <div className="w-marks" aria-hidden>
      {inText(text, spots).map((v, i) => (v.spot ? <mark key={i}>{v.text}</mark> : v.text))}
    </div>
  )
}
// A sent message. Every place in it is a way back to it.
export function Told({ text, spots, a }: { text: string; spots?: Spot[]; a: Account }) {
  return (
    <p>
      {inText(text, spots ?? []).map((v, i) => {
        if (v.spot?.template) return <a key={i} className="w-told" href="/app/library/templates" title="Document templates"><LayoutTemplate />{v.text}</a>
        const f = v.spot && a.projects.find((p) => p.id === v.spot!.file)
        if (!f) return v.spot ? <b key={i}>{v.text}</b> : v.text
        const Icon = about(f.kind).icon
        return (
          <a key={i} className="w-told" href={urlOf(f, v.spot!.part ?? v.spot!.ids?.[0])} title={f.name + (v.spot!.quote ? ': ' + v.spot!.quote : '')}>
            <Icon />
            {v.text.slice(1)}
          </a>
        )
      })}
    </p>
  )
}
export type Offer = { spot: Spot; hint: string; group: string; icon: ReturnType<typeof about>['icon'] }
export const fileOffer = (f: Summary): Offer => ({ spot: { file: f.id, name: short(f.name) }, hint: f.folder || 'Drafts', group: 'Files', icon: about(f.kind).icon })
