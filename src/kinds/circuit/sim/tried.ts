// A run without a window, as fast as the computer can: what an agent does to see whether its circuit works.
import type { Beat, Sample } from './beat'
import type { Host, Said } from './host'
import { ms, type Shown } from './types'

export type Step = { at: number } & (
  | { do: 'feel'; part: string; name: string; value: string | number }
  | { do: 'press'; part: string; name: string; down: boolean }
  | { do: 'send'; board: string; text: string }
)
export type Tried = {
  // Seconds on the board. Fewer than asked when the time was up.
  seconds: number
  serial: Record<string, string>
  // What each part did: when, and what it looked like from then on.
  parts: Record<string, [at: number, state: string][]>
  said: Said[]
  screens: [string, NonNullable<Shown['screen']>][]
  loops: Sample[]
}

const share = (v: number) => (v < 0.04 ? 'dark' : v > 0.9 ? 'lit' : 'lit ' + Math.max(10, Math.round(v * 10) * 10) + '%')
export function inWords(s: Shown) {
  if (s.broken) return s.broken
  const out: string[] = [],
    several = (o: Record<string, unknown>) => Object.keys(o).length > 1
  if (s.light) for (const [k, l] of Object.entries(s.light).slice(0, 24)) out.push((several(s.light) ? k + ' ' : '') + share(l.on) + (l.on >= 0.04 && l.color ? ' ' + l.color : ''))
  if (s.turn !== undefined) out.push(Math.round(s.turn) + '°')
  if (s.spin !== undefined) out.push(s.spin ? 'spins ' + +s.spin.toPrecision(2) + ' a second' : 'still')
  if (s.closed) for (const [k, v] of Object.entries(s.closed)) out.push(k + (v ? ' closed' : ' open'))
  if (s.press) out.push(Object.entries(s.press).flatMap(([k, v]) => (v ? [k + ' down'] : [])).join(', ') || 'up')
  if (s.sound) out.push(s.sound.level ? Math.round(s.sound.hz) + ' Hz' : 'silent')
  const { screen } = s
  if (screen?.text) out.push(screen.text.map((l) => l.trimEnd()).join(' / '))
  else if (screen) {
    const all = screen.mono ?? screen.rgb ?? []
    let lit = 0
    for (const v of all) lit += v > 60 ? 1 : 0
    out.push('picture, ' + Math.round((lit / (all.length || 1)) * 100) + '% lit')
  }
  return out.filter(Boolean).join(', ')
}

export async function attempt(host: Host, beat: Beat, serial: Map<string, number[]>, said: Said[], seconds: number, steps: Step[], limit: number): Promise<Tried> {
  const parts: Tried['parts'] = {},
    screens = new Map<string, NonNullable<Shown['screen']>>(),
    until = performance.now() + limit,
    end = seconds * 1000,
    left = [...steps].sort((a, b) => a.at - b.at)
  const mark = (text: string) => {
    for (const id of host.boards.keys()) {
      const list = serial.get(id) ?? []
      serial.set(id, list)
      if (list.length && list.at(-1) !== 10) list.push(10)
      list.push(...new TextEncoder().encode('--- ' + text + '\n'))
    }
  }
  let at = 0
  while (at < end && performance.now() < until) {
    for (; left.length && left[0].at * 1000 <= at; left.shift()) {
      const s = left[0]
      if (s.do === 'feel') beat.feel(s.part, s.name, s.value)
      else if (s.do === 'press') host.press(s.part, s.name, s.down)
      if (s.do !== 'press' || s.down) mark(at / 1000 + ' s: ' + (s.do === 'feel' ? `${s.part} ${s.name} = ${s.value}` : s.do === 'press' ? s.part + ' pressed' : 'sent ' + JSON.stringify(s.text)))
      if (s.do === 'send') host.send(s.board, s.text)
    }
    at = Math.min(end, at + 20, ...left.slice(0, 1).map((s) => Math.max(at + 1, s.at * 1000)))
    await host.run(Math.round(at) * ms)
    const shown = host.take()
    beat.see(shown)
    beat.step()
    for (const [id, now] of shown) {
      if (now.screen) screens.set(id, now.screen)
      const words = inWords(now),
        list = (parts[id] ??= [])
      if (!words || list.at(-1)?.[1] === words) continue
      list.push([Math.round(at) / 1000, words])
    }
  }
  // The beginning and the end say more than a hundred steps between them.
  for (const [id, list] of Object.entries(parts)) {
    if (!list.length) delete parts[id]
    else if (list.length > 16) list.splice(8, list.length - 14, [list[8][0], `${list.length - 14} more changes`])
  }
  const text = (bytes: number[]) => {
    const t = new TextDecoder().decode(new Uint8Array(bytes))
    return t.length > 9000 ? t.slice(0, 3000) + '\n[…]\n' + t.slice(-6000) : t
  }
  return { seconds: Math.round(at) / 1000, serial: Object.fromEntries([...serial].map(([id, b]) => [id, text(b)])), parts, said, loops: beat.samples, screens: [...screens].filter(([, s]) => !s.text) }
}
