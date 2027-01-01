import type { Art } from './kind'

export type Area = { x: number; y: number; w: number; h: number }
const apart = (a: Area, b: Area) => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h
export const touches = (a: Area, b: Area) => !apart(a, b)
export const covers = (a: Area, b: Area) => a.x <= b.x + 0.5 && a.y <= b.y + 0.5 && a.x + a.w >= b.x + b.w - 0.5 && a.y + a.h >= b.y + b.h - 0.5

// In the middle of an area, in proportion. Its letters never get larger than `text`.
export function within(area: Area, art: Art, text: number): Area {
  const scale = Math.min(area.w / art.w, area.h / art.h, art.text ? text / art.text : Infinity)
  const w = art.w * scale,
    h = art.h * scale
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h }
}
// The largest empty area between boxes, looked for on a grid of 32 by 24.
export function room(live: Area, boxes: Area[], gap: number): Area | undefined {
  const cols = 32,
    rows = 24,
    cw = live.w / cols,
    ch = live.h / rows
  const taken = boxes.map((b) => ({ x: b.x - gap, y: b.y - gap, w: b.w + 2 * gap, h: b.h + 2 * gap }))
  // How many free cells lie above each other, and from those the largest rectangle.
  const up = Array<number>(cols).fill(0)
  let best = 0,
    found: Area | undefined
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = { x: live.x + c * cw, y: live.y + r * ch, w: cw, h: ch }
      up[c] = taken.some((t) => touches(t, cell)) ? 0 : up[c] + 1
    }
    for (let c = 0; c < cols; c++) {
      let high = Infinity
      for (let d = c; d < cols && up[d]; d++) {
        high = Math.min(high, up[d])
        const w = (d - c + 1) * cw,
          h = high * ch
        if (w * h > best) {
          best = w * h
          found = { x: live.x + c * cw, y: live.y + (r - high + 1) * ch, w, h }
        }
      }
    }
  }
  return found
}
// Another shape in the same place: the width stays, as long as it does not run out of `live`.
export function reshape(b: Area, ratio: number, live: Area): Area {
  const middle = b.x + b.w / 2
  let w = b.w,
    h = w / ratio
  const most = Math.max(b.h, live.y + live.h - b.y)
  if (h > most) {
    h = most
    w = h * ratio
  }
  return { x: middle - w / 2, y: b.y, w, h }
}
export const rounded = (a: Area): Area => ({ x: Math.round(a.x), y: Math.round(a.y), w: Math.max(1, Math.round(a.w)), h: Math.max(1, Math.round(a.h)) })
