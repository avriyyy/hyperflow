import type { News, WorkFile } from '../../work/file'
import { boxOf, part, ring, tint, touch, type Act, type Hand } from '../../work/crew/hand'

type Cut = { scene: { id: string; length: number }; start: number }
// Clips grow on the timeline, and the playhead runs through what is new.
export function motionHand(f: WorkFile, root: () => HTMLElement | null, cuts: Cut[], now: string | undefined, playing: boolean, seek: (n: number) => void): Hand {
  const clip = (id: string) => root()?.querySelector<HTMLElement>('.motion-block[data-id="' + CSS.escape(id) + '"]')
  const paper = () => root()?.querySelector('.motion-paper')
  // What is free between the film and its buttons: a phone held upright has much of it.
  const under = () => {
    const film = boxOf(paper()),
      keys = boxOf(root()?.querySelector('.motion-transport'))
    return film && keys ? keys.y - film.y - film.h : 0
  }
  const sceneOf = (id: string) => {
    let i = f.get(id)
    while (i?.in) i = f.get(i.in)
    return i?.type === 'scene' ? i.id : undefined
  }
  const grown = (id: string): Act => ({
    id,
    mood: 'cut',
    word: 'Adding a layer',
    ms: 420,
    gap: 0.45,
    box: () => boxOf(clip(id)),
    pen: (p, b) => ({ x: b.x + b.w * p, y: b.y + b.h * 0.6 }),
    show(p, q, ink) {
      const el = clip(id)
      if (!el) return
      el.style.clipPath = p >= 1 ? '' : `inset(0 ${(1 - p) * 100}% 0 0 round 6px)`
      const b = boxOf(el)
      if (!b || p <= 0) return
      tint(ink, { ...b, w: b.w * p }, 0.35 * (1 - q), 6)
      ring(ink, { ...b, w: b.w * p }, 1 - q, 1, 1)
    },
  })
  // From the beginning of the scene to a moment where all of it can be seen.
  const run = (cut: Cut): Act => {
    const rest = cut.start + Math.round(cut.scene.length * 0.56)
    let last = -1
    return {
      id: 'run ' + cut.scene.id,
      mood: 'look',
      word: 'Watching it',
      ms: 1500,
      gap: 1,
      even: true,
      guide: true,
      box: () => boxOf(paper()),
      pen: (_, b) => ({ x: b.x + b.w * 0.8, y: b.y + b.h - (under() > 48 ? 14 : 56) }),
      show(p) {
        const n = cut.start + Math.round((rest - cut.start) * part(p, 0.05, 1))
        if (p > 0 && n !== last && last < rest) seek((last = n))
      },
    }
  }
  // The timeline shows the layers of one scene, so that one has to be open first.
  const open = (cut: Cut): Act => {
    let there = false
    return {
      id: 'open ' + cut.scene.id,
      mood: 'cut',
      ms: 160,
      guide: true,
      box: () => boxOf(clip(cut.scene.id)),
      show(p) {
        if (p <= 0 || there) return
        there = true
        seek(cut.start)
      },
    }
  }
  return {
    room: () => boxOf(root()),
    sign() {
      // Between the names of the timeline and its zoom, where it covers neither the film nor its buttons.
      const gap = boxOf(root()?.querySelector('.motion-line .motion-grow')),
        film = boxOf(paper())
      if (gap && gap.w > 260) return { x: gap.x + gap.w / 2, y: gap.y + gap.h / 2 + 16 }
      const free = under()
      return film && { x: film.x + film.w / 2, y: film.y + film.h + (free > 48 ? free / 2 + 16 : -8) }
    },
    acts({ changes }: News) {
      const acts: Act[] = [],
        inner: Act[] = [],
        scenes = new Set<string>()
      for (const { id, was, is } of changes) {
        if (!is || is.type === 'comment' || is.type === 'suggestion' || is.type === 'film') continue
        const scene = sceneOf(id)
        if (scene) scenes.add(scene)
        const act = was ? touch(id, () => boxOf(clip(id))) : grown(id)
        if (!is.in || scene === now) acts.push(act)
        else inner.push({ ...act, guide: true })
      }
      acts.sort((a, b) => (a.box()?.y ?? 0) - (b.box()?.y ?? 0) || (a.box()?.x ?? 0) - (b.box()?.x ?? 0))
      const cut = cuts.find((c) => scenes.has(c.scene.id) && c.scene.id === now) ?? cuts.filter((c) => scenes.has(c.scene.id)).at(-1)
      if (!cut || playing) return acts
      const deep = inner.filter((a) => sceneOf(a.id) === cut.scene.id)
      return [...acts, ...(cut.scene.id === now ? [] : [open(cut)]), ...deep, run(cut)]
    },
    spot: (id) => (clip(id) ? { box: () => boxOf(clip(id)) } : undefined),
    follow(act) {
      if (!act.id.includes(' ')) clip(act.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    },
  }
}
