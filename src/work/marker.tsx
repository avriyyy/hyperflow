import { useEffect, useMemo, useRef } from 'react'
import { inside, useDesk, useDrafted } from './desk'
import type { Box } from './crew/hand'
import type { Spot } from './task'

// What was quoted for an agent is marked in the file like with a highlighter, in the colour of the
// agent that gets it, from the moment it stands in the message until the work is over.
type Mark = Spot & { ink: string }
const bare = (s: string) => s.replace(/[\s\u200b\ufeff]+/g, '')
// The words of a quote where they stand now. Editors cut lines and styles into many pieces.
function find(from: Element, quote: string): Range | undefined {
  const wanted = bare(quote),
    home = from.closest('.ProseMirror') ?? from
  if (!wanted) return
  const walk = document.createTreeWalker(home, NodeFilter.SHOW_TEXT),
    spots: [Text, number][] = []
  let text = ''
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    if (!from.contains(n) && (!text || from.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING)) continue
    for (let i = 0; i < n.data.length; i++)
      if (bare(n.data[i])) {
        text += n.data[i]
        spots.push([n, i])
      }
    if (text.length > wanted.length + 20_000 || (!from.contains(n) && text.length > wanted.length * 2 + 200)) break
  }
  const at = text.indexOf(wanted)
  if (at < 0) return
  const range = document.createRange(),
    [a, i] = spots[at],
    [b, j] = spots[at + wanted.length - 1]
  range.setStart(a, i)
  range.setEnd(b, j + 1)
  return range
}
const elementOf = (id: string) => document.querySelector(`.w-main-area [data-id="${CSS.escape(id)}"], .w-main-area svg > g[data-layer="${CSS.escape(id)}"]`)

export function Marker({ file }: { file: string }) {
  const { tasks } = useDesk(),
    draft = useDrafted()
  const key = JSON.stringify([...tasks.flatMap((t) => (t.marks ?? []).map((m) => ({ ...m, ink: t.color }))), ...draft.spots.map((s) => ({ ...s, ink: draft.ink }))].filter((m) => m.file === file && (m.quote || m.cell || m.ids?.length)))
  const marks = useMemo(() => JSON.parse(key) as Mark[], [key])
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!marks.length) return
    const el = root.current!,
      sheet = document.head.appendChild(document.createElement('style')),
      inks = [...new Set(marks.map((m) => m.ink))].filter((c) => /^#[\da-f]{6}$/i.test(c)),
      canPaint = 'highlights' in CSS
    sheet.textContent = inks.map((c) => `::highlight(marker-${c.slice(1)}){background-color:${c}4d}`).join('')
    const paints = new Map(inks.map((c) => [c, canPaint ? new Highlight() : undefined]))
    if (canPaint) for (const [c, h] of paints) CSS.highlights.set('marker-' + c.slice(1), h!)
    const known = new Map<Mark, { range?: Range; at: number }>()
    let raf = 0,
      drawn = ''
    const look = (now: number) => {
      raf = requestAnimationFrame(look)
      const room = inside.room?.()
      const boxes: (Box & { ink: string })[] = []
      for (const m of marks) {
        let found: Box[] | undefined
        const on = m.quote && m.ids?.[0] ? elementOf(m.ids[0]) : undefined
        if (on && m.quote) {
          let one = known.get(m)
          const there = one?.range?.startContainer.isConnected && one.range.endContainer.isConnected && bare(one.range.toString()) === bare(m.quote)
          if (!there && now - (one?.at ?? -1e9) > 120) {
            if (one?.range) paints.get(m.ink)?.delete(one.range)
            known.set(m, (one = { range: find(on, m.quote), at: now }))
            if (one.range && on instanceof HTMLElement) paints.get(m.ink)?.add(one.range)
          }
          if (one?.range) found = on instanceof HTMLElement && canPaint ? [] : [...one.range.getClientRects()].map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))
        }
        for (const b of found ?? (on ? [] : inside.where?.(m)) ?? []) boxes.push({ ...b, ink: m.ink })
      }
      const next = room ? JSON.stringify([room, boxes].flat().map((b) => Object.values(b).map((v) => (typeof v === 'number' ? Math.round(v * 2) / 2 : v)))) : ''
      if (next === drawn) return
      drawn = next
      if (!room) return el.replaceChildren()
      Object.assign(el.style, { left: room.x + 'px', top: room.y + 'px', width: room.w + 'px', height: room.h + 'px' })
      while (el.children.length > boxes.length) el.lastChild!.remove()
      while (el.children.length < boxes.length) el.append(document.createElement('i'))
      boxes.forEach((b, i) => Object.assign((el.children[i] as HTMLElement).style, { transform: `translate(${b.x - room.x}px,${b.y - room.y}px)`, width: b.w + 'px', height: b.h + 'px', background: b.ink }))
    }
    raf = requestAnimationFrame(look)
    return () => {
      cancelAnimationFrame(raf)
      sheet.remove()
      if (canPaint) for (const c of inks) CSS.highlights.delete('marker-' + c.slice(1))
      el.replaceChildren()
    }
  }, [marks])
  return <div ref={root} className="w-marker" aria-hidden />
}
