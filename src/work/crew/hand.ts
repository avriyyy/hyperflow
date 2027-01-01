import { useEffect, useRef } from 'react'
import type { News, WorkFile } from '../file'
import type { Mood } from './flowy'

// How each kind of file shows what an agent does. The content is there at once. Only the
// look waits, so nothing here can lose or delay a change.
export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
export type Ink = {
  ctx: CanvasRenderingContext2D
  color: string
  // Milliseconds, for things that keep moving.
  now: number
}
// All places are in pixels of the window and are read in every frame, so scrolling and zooming
// never leave a movement behind.
export type Act = {
  id: string
  // The slide or sheet it happens on. Without one it can always be seen.
  part?: string
  // How long it takes by itself, and how much of that the next one waits.
  ms: number
  gap?: number
  box(): Box | undefined
  // Where the cursor is. By itself it goes from corner to corner.
  // With a height it is the line that is being written.
  pen?(p: number, box: Box): Point & { h?: number }
  // What the agent does there. It shows in its cursor, its face and its words.
  mood?: Mood | ((p: number) => Mood)
  word?: string
  // How tightly the cursor holds on, for things that go fast.
  hold?: number
  // p: how far it is. q: how far its afterglow is. Called until both are 1.
  show?(p: number, q: number, ink: Ink): void
  // Only for those who are following: it takes the view somewhere.
  guide?: boolean
  // For movements inside of p, such as typing, which must not speed up and slow down.
  even?: boolean
}
export type Hand = {
  // What the cursor may be drawn on.
  room(): Box | undefined
  part?: string
  // The middle of the lower edge of the note about what is going on.
  sign?(): Point | undefined
  acts(news: News): Act[]
  // The place of an item, for comments and suggestions about it.
  spot(id: string): { part?: string; box(): Box | undefined } | undefined
  // Bring this into view.
  follow?(act: Act): void
  // What is selected, if it is finer than an item.
  picked?(): Box | undefined
  // Where cells are, such as B2:C4.
  cells?(ref: string): Box | undefined
}
// While an editor is not ready yet.
export const idle: Hand = { room: () => undefined, acts: () => [], spot: () => undefined }
const hands = new WeakMap<WorkFile, Hand>()
export const handOf = (file: WorkFile) => hands.get(file)
// The editor lends its hand. What it closes over is always the newest.
export function useHand(file: WorkFile, hand: Hand) {
  const now = useRef(hand)
  now.current = hand
  useEffect(() => {
    const one: Hand = {
      room: () => now.current.room(),
      get part() {
        return now.current.part
      },
      acts: (n) => now.current.acts(n),
      spot: (id) => now.current.spot(id),
      sign: () => now.current.sign?.(),
      follow: (a) => now.current.follow?.(a),
      picked: () => now.current.picked?.(),
      cells: (ref) => now.current.cells?.(ref),
    }
    hands.set(file, one)
    return () => {
      if (hands.get(file) === one) hands.delete(file)
    }
  }, [file])
}

// How a person types: letter by letter, a short breath after a word, a longer one after a sentence.
export type Typing = { ms: number; at(p: number): number }
const stroke = (c: string, i: number) => (/[.!?\n]/.test(c) ? 6 : /[,;:]/.test(c) ? 3.5 : c === ' ' ? 1.7 : 0.65 + ((i * 7) % 5) * 0.16)
export function typed(text: string, most = 2600): Typing {
  const ends: number[] = []
  let sum = 0
  for (let i = 0; i < text.length; i++) ends.push((sum += stroke(text[i], i)))
  return {
    ms: 90 + Math.min(most, sum * 26),
    // How many letters stand there. The last one does at the very end.
    at(p) {
      if (p >= 1) return ends.length
      let a = 0,
        b = ends.length
      while (a < b) {
        const m = (a + b) >> 1
        if (ends[m] <= sum * p) a = m + 1
        else b = m
      }
      return a
    },
  }
}

export const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n))
// The part of p between a and b, from 0 to 1.
export const part = (p: number, a: number, b: number) => clamp((p - a) / (b - a))
export const glide = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
export const settle = (t: number) => 1 - (1 - t) ** 4
// Goes a little too far and comes back.
export const spring = (t: number) => (t >= 1 ? 1 : 1 - Math.cos(t * Math.PI * 1.35) * Math.exp(-5 * t))
export const boxOf = (el?: Element | null): Box | undefined => {
  if (!el) return
  const r = el.getBoundingClientRect()
  return r.width || r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : undefined
}
export const meets = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
export const around = (list: Box[]): Box | undefined => {
  if (!list.length) return
  const x = Math.min(...list.map((b) => b.x)),
    y = Math.min(...list.map((b) => b.y))
  return { x, y, w: Math.max(...list.map((b) => b.x + b.w)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y }
}

// Drawn over the work.
export function ring({ ctx, color }: Ink, b: Box, alpha: number, grow = 1, room = 3) {
  if (alpha <= 0 || grow < 0.05) return
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(b.x - room, b.y - room, Math.max(1, (b.w + room * 2) * grow), Math.max(1, (b.h + room * 2) * grow), 4)
  ctx.stroke()
  ctx.globalAlpha = 1
}
export function tint({ ctx, color }: Ink, b: Box, alpha: number, radius = 2) {
  if (alpha <= 0 || b.w <= 0) return
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.roundRect(b.x, b.y, b.w, b.h, radius)
  ctx.fill()
  ctx.globalAlpha = 1
}
// Paper over what is not written yet. The side towards the pen is soft.
export function cover(ctx: CanvasRenderingContext2D, b: Box, paper: string, soft = 0, down = false) {
  if (b.w <= 0 || b.h <= 0) return
  if (soft) {
    const g = down ? ctx.createLinearGradient(0, b.y, 0, b.y + soft) : ctx.createLinearGradient(b.x, 0, b.x + soft, 0)
    g.addColorStop(0, clear(paper))
    g.addColorStop(1, paper)
    ctx.fillStyle = g
  } else ctx.fillStyle = paper
  ctx.fillRect(b.x, b.y, b.w, b.h)
}
const clear = (paper: string) => (paper.startsWith('#') && paper.length === 7 ? paper + '00' : 'rgba(255,255,255,0)')
// A light that runs over a whole page when its look or its settings change.
export function sweep({ ctx, color }: Ink, b: Box, p: number, across = false) {
  if (p <= 0 || p >= 1) return
  const size = (across ? b.w : b.h) * 0.45,
    at = (across ? b.x : b.y) - size + ((across ? b.w : b.h) + size) * p
  ctx.save()
  ctx.beginPath()
  ctx.rect(b.x, b.y, b.w, b.h)
  ctx.clip()
  const g = across ? ctx.createLinearGradient(at, 0, at + size, 0) : ctx.createLinearGradient(0, at, 0, at + size)
  g.addColorStop(0, color + '00')
  g.addColorStop(0.92, color + '38')
  g.addColorStop(0.985, color + 'b0')
  g.addColorStop(1, color + '00')
  ctx.fillStyle = g
  if (across) ctx.fillRect(at, b.y, size, b.h)
  else ctx.fillRect(b.x, at, b.w, size)
  ctx.restore()
}
// A change to something that was there already.
export const touch = (id: string, where: () => Box | undefined, on?: string, mood: Mood = 'paint', word?: string): Act => ({
  id,
  mood,
  word,
  part: on,
  ms: 340,
  box: where,
  pen: (_, b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 }),
  show(p, q, ink) {
    const b = where()
    if (!b || p <= 0) return
    tint(ink, b, 0.14 * p * (1 - q), 4)
    ring(ink, b, p * (1 - q))
  },
})
