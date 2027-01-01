import { parentOf, paintOrder } from '../studio/gestures'
import type { Placement, Project } from '../studio/model'
import { digest, Issue } from './store'
import { render } from './render'

// Room around a layer for its shadow.
const bleed = 80
const roots = (items: Placement[]) =>
  paintOrder(items.filter((i) => !i.hidden && !parentOf(i, items)))
// What someone with the link sees: where the pictures are, not the layers.
export function sharedFile(p: Project) {
  return {
    name: p.name,
    boards: p.boards
      .filter((b) => b.mode !== 'paper')
      .map((b) => ({
        id: b.id,
        name: b.name,
        background: b.background,
        frames: roots(b.items)
          .map((i) => ({
            id: i.id,
            name: i.graphic?.name ?? '',
            frame: i.graphic?.type === 'Frame',
            x: i.x,
            y: i.y,
            w: i.w,
            h: i.h,
            bleed: i.graphic?.effects ? bleed : 0,
          })),
      })),
  }
}

const scales = [0.5, 1, 2]
// Pictures drawn before, the oldest first.
const drawn = new Map<string, Promise<Uint8Array<ArrayBuffer>>>()
const room = 48e6
let used = 0
// Drawing keeps the processor busy, so visitors wait for one another.
let turn: Promise<unknown> = Promise.resolve()
async function draw(owner: string, p: Project, id: string, scale: number) {
  const page = p.boards.find((b) => b.mode !== 'paper' && b.items.some((i) => i.id === id))
  const item = page && roots(page.items).find((i) => i.id === id)
  if (!page || !item) throw new Issue('Not found.', 404)
  const { bytes } = await render(
    page.items,
    item,
    { owner, project: p.id, assets: p.assets, sees: () => true },
    {
      format: 'webp',
      margin: item.graphic?.effects ? bleed : 0,
      scale: Math.min(scale, 16000 / Math.max(item.w, item.h), Math.sqrt(40e6 / (item.w * item.h))),
    },
  )
  return new Uint8Array(bytes)
}
export async function sharedPicture(owner: string, p: Project, id: string, request: Request) {
  const scale = Number(new URL(request.url).searchParams.get('scale') ?? 1)
  if (!scales.includes(scale)) throw new Issue('Unknown scale.')
  const key = [p.id, p.version, id, scale].join('/')
  const headers = {
    'Content-Type': 'image/webp',
    ETag: '"' + digest(key) + '"',
    // Asked for again each time, because access can end.
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
  }
  if (request.headers.get('if-none-match') === headers.ETag)
    return new Response(null, { status: 304, headers })
  let picture = drawn.get(key)
  if (picture) drawn.delete(key)
  else {
    picture = turn.then(() => draw(owner, p, id, scale))
    turn = picture.catch(() => {})
    picture.then(
      async (v) => {
        used += v.length
        for (const [old, bytes] of drawn) {
          if (used < room || old === key) break
          drawn.delete(old)
          used -= (await bytes).length
        }
      },
      () => drawn.delete(key),
    )
  }
  drawn.set(key, picture)
  return new Response(await picture, { headers })
}
