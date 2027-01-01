import type { Edit, Items } from '../../work/model'
import { places } from './art/index'
import { bench, isBoard, isJoint, outOf, split, type Placed } from './net'

const gap = 90,
  aisle = 210
const snap = (n: number) => Math.round(n / 12.7) * 12.7
// Gives a place to parts that have none, so an agent names what belongs together and never counts millimeters: the board in the
// middle, every other part on the side where most of its wires leave the board, in the order of the pins.
export function arrange(items: Items, all = false): Edit[] {
  const b = bench(items),
    free = [...b.parts.values()].filter((p) => !p.item.on && !p.item.locked && !isJoint(p.part) && (all || p.item.x === undefined || p.item.y === undefined))
  if (!free.length && ![...b.parts.values()].some((p) => isJoint(p.part))) return []
  const fixed = [...b.parts.values()].filter((p) => !free.includes(p) && !p.item.on && !isJoint(p.part)),
    out: Edit[] = [],
    done = new Map<string, Placed>(fixed.map((p) => [p.id, p]))
  const put = (p: Placed, x: number, y: number) => {
    const dx = snap(x) - p.x,
      dy = snap(y) - p.y
    for (const q of [p, ...[...b.parts.values()].filter((v) => v.item.on === p.id)]) {
      for (const [k, [px, py]] of q.pins) q.pins.set(k, [px + dx, py + dy])
      q.x += dx
      q.y += dy
      q.box = [q.x, q.y, q.x + q.w, q.y + q.h]
    }
    done.set(p.id, p)
    out.push({ id: p.id, set: { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 } })
  }
  const span = () => {
    const boxes = [...done.values()].map((p) => p.box)
    return boxes.length ? [Math.min(...boxes.map((v) => v[0])), Math.min(...boxes.map((v) => v[1])), Math.max(...boxes.map((v) => v[2])), Math.max(...boxes.map((v) => v[3]))] : [0, 0, 0, 0]
  }
  const large = (p: Placed) => !!p.part.chip || isBoard(p.part)
  for (const p of free.filter(large).sort((a, c) => Number(isBoard(a.part)) - Number(isBoard(c.part)))) {
    const [, y, right] = span()
    put(p, done.size ? right + aisle : 0, done.size ? y : 0)
  }
  // Wires that go to another part, seen from here.
  const asks = (p: Placed) =>
    b.wires.flatMap((w) => {
      const ends = [split(w.a), split(w.b)],
        mine = ends.findIndex(([id]) => id === p.id),
        [id, pin] = ends[1 - mine] ?? []
      const other = mine < 0 || id === p.id ? undefined : b.parts.get(id!),
        host = other?.item.on ? b.parts.get(other.item.on) : other
      return other && host && done.has(host.id) ? [{ other, pin: pin!, host }] : []
    })
  // Two legs on one module: a pull-up, a capacitor. It lies across the pins it serves.
  const helper = (p: Placed) => {
    if (p.pins.size !== 2) return
    const near = asks(p).filter((v) => !large(v.other) && !v.other.item.on)
    return near.length === 2 && near[0].other === near[1].other ? near : undefined
  }
  const small = free.filter((p) => !large(p))
  // The room such helpers will take beside a part, above and below it.
  const room = (p: Placed) => {
    const out = [0, 0]
    for (const q of small) {
      if (q === p || q.pins.size !== 2) continue
      const to = b.wires.flatMap((w) => {
        const ends = [split(w.a), split(w.b)],
          mine = ends.findIndex(([id]) => id === q.id)
        return mine < 0 ? [] : [ends[1 - mine]]
      })
      if (to.length === 2 && to.every(([id]) => id === p.id)) out[outOf(p, to[0][1]) === 'up' ? 0 : 1] += 105 + q.h
    }
    return out
  }
  // Nothing lies on another part. What finds its place taken moves on in one direction.
  const clear = (p: Placed, x: number, y: number, way: 1 | -1) => {
    for (let i = 0; i < 60; i++) {
      const hit = [...done.values()].find((v) => v !== p && x < v.box[2] + 40 && x + p.w > v.box[0] - 40 && y < v.box[3] + 40 && y + p.h > v.box[1] - 40)
      if (!hit) break
      y = way > 0 ? hit.box[3] + gap : hit.box[1] - gap - p.h
    }
    return y
  }
  for (let round = 0; small.length && round < 6; round++) {
    const sides = { left: [] as { p: Placed; y: number }[], right: [] as { p: Placed; y: number }[] }
    for (const p of [...small]) {
      const pair = helper(p)
      if (pair) {
        const { other } = pair[0],
          [a, c] = pair.map((v) => other.pins.get(v.pin)!),
          down = outOf(other, pair[0].pin) !== 'up'
        const x = (a[0] + c[0]) / 2 - p.w / 2
        put(p, x, clear(p, x, down ? other.box[3] + 105 : other.box[1] - 105 - p.h, down ? 1 : -1))
        small.splice(small.indexOf(p), 1)
        continue
      }
      const list = asks(p)
      if (!list.length && round < 5) continue
      // Ground and supply are on both sides, so the signals decide.
      const signals = list.filter((v) => v.other.part.pins[v.pin]?.io),
        used = signals.length ? signals : list
      let side = 0,
        y = 0
      for (const v of used) {
        side += outOf(v.other, v.pin) === 'left' ? -1 : 1
        y += v.other.pins.get(v.pin)?.[1] ?? 0
      }
      sides[side < 0 ? 'left' : 'right'].push({ p, y: used.length ? y / used.length : 0 })
      small.splice(small.indexOf(p), 1)
    }
    const [l, , r] = span()
    for (const [side, list] of Object.entries(sides)) {
      list.sort((a, c) => a.y - c.y || (a.p.id < c.p.id ? -1 : 1))
      const rooms = new Map(list.map((v) => [v.p, room(v.p)])),
        high = list.reduce((s, v) => s + v.p.h + gap + rooms.get(v.p)![0] + rooms.get(v.p)![1], -gap),
        middle = list.reduce((s, v) => s + v.y, 0) / (list.length || 1)
      let top = middle - high / 2
      for (const { p } of list) {
        const [above, below] = rooms.get(p)!,
          x = side === 'left' ? l - aisle - p.w : r + aisle
        put(p, x, clear(p, x, top + above, 1))
        top = p.box[3] + below + gap
      }
    }
  }
  // A joint goes to the middle of what it connects, where nothing lies.
  for (const p of b.parts.values()) {
    if (!isJoint(p.part) || p.item.locked || !(all || p.item.x === undefined || p.item.y === undefined)) continue
    const ends = b.wires.flatMap((w) => {
        const pair = [split(w.a), split(w.b)],
          mine = pair.findIndex(([id]) => id === p.id)
        return mine < 0 ? [] : [b.parts.get(pair[1 - mine][0])?.pins.get(pair[1 - mine][1])].filter((v) => !!v)
      }),
      at = [0, 1].map((k) => ends.reduce((s, v) => s + v[k], 0) / (ends.length || 1)),
      boxes = [...done.values()].map((v) => v.box)
    for (let i = 0; i < 600; i++) {
      const x = snap(at[0] + Math.cos(i * 2.4) * 18 * Math.sqrt(i)),
        y = snap(at[1] + Math.sin(i * 2.4) * 18 * Math.sqrt(i))
      if (boxes.some((v) => x > v[0] - 40 && x < v[2] + 40 && y > v[1] - 40 && y < v[3] + 40)) continue
      put(p, x - p.w / 2, y - p.h / 2)
      break
    }
  }
  return out
}
export const sizeOf = (part: string) => places[part] ?? { w: 200, h: 120, pins: {} }
