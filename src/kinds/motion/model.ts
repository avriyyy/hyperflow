import { palette, readable } from '../../work/brand'
import type { DrawTools, Kind, Look, Run } from '../../work/kind'
import { childrenOf, many, newId, type Item, type Items, type Problem } from '../../work/model'
import { amounts, effects, loops, looks, nearest, shapes, transitions, unknown } from './catalog'
import { craftTags, plainTags } from './craft'
import { compile, errorText } from './compile'
import { fields, guide, topics } from './guide'
import { host } from './host'
import { piece } from './piece'
import { drawFrame, ink, parts } from './layout'
import { hex, holds, schema, type Layer, type Scene } from './schema'
import { starter } from './starters'
import { delayOf, enterOf, leaveOf, unitOf } from './text'
import { box, inputsOf, matrix, multiply, nameOf, project, settings, span } from './timeline'
const tagNames = [...craftTags, ...plainTags]

const estimate: DrawTools = {
  font: (f) => f,
  measure: (s, f) =>
    [...s].reduce((a, c) => a + (/[iIl.,' !]/.test(c) ? 0.28 : /[MW@]/.test(c) ? 0.9 : c.charCodeAt(0) > 0x2fff ? 1 : 0.55), 0) * f.size,
  picture: () => undefined,
}
function luminance(s: string) {
  return [1, 3, 5].reduce((a, k, i) => {
    const c = Number.parseInt(s.slice(k, k + 2), 16) / 255
    return a + [0.2126, 0.7152, 0.0722][i] * (c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  }, 0.05)
}
function check(items: Items, changed?: Set<string>, ready = false) {
  const p = project(items),
    { film, cuts, total, audio } = p,
    issues: Problem[] = []
  const warn = (id: string, text: string, repair?: Problem['repair'], level: Problem['level'] = 'warning') => issues.push({ id, level, text, repair })
  const films = [...items.values()].filter((i) => i.type === 'film')
  if (films.length !== 1)
    warn(film.id, 'Keep exactly one item of type film.', films.length ? undefined : [{ id: newId(), data: { type: 'film', at: 'Zz' } }])
  if (!cuts.length) warn(film.id, 'Add a scene.')
  const media = (l: Layer) => {
    if (l.media && items.get(l.media)?.type !== 'media') warn(l.id, 'The media is missing.')
  }
  for (const l of audio) {
    media(l)
    if ((l.start ?? 0) >= total) warn(l.id, 'Audio starts after the video ends.')
  }
  const inside = p.inside as (id: string) => Layer[]
  // Everything in a scene or group, with what is in its groups.
  const deep = (id: string, depth = 0): Layer[] =>
    depth > 60 ? [] : inside(id).flatMap((l) => [l, ...(l.type === 'group' ? deep(l.id, depth + 1) : [])])
  const listed = (what: string, id: string, word: unknown, names: readonly string[]) => {
    if (word !== undefined && !names.includes(String(word))) warn(id, unknown(what, word, names), undefined, 'error')
  }
  const reaches = (from: string, goal: string, seen = new Set<string>()): boolean =>
    deep(from).some((l) => {
      if (l.type !== 'nest' || !l.scene || seen.has(l.scene)) return false
      seen.add(l.scene)
      return l.scene === goal || reaches(l.scene, goal, seen)
    })
  const shown = new Set(p.scenes.flatMap((s) => deep(s.id)).map((l) => l.scene))
  function visual(l: Layer, beside: Layer[], scene: Scene) {
    const { id } = l
    for (const e of l.effects ?? []) {
      listed('effect', id, e.kind, Object.keys(effects))
      if (!Object.hasOwn(effects, e.kind)) continue
      const known = effects[e.kind],
        names = [...Object.keys(known.amounts), ...Object.keys(known.colors ?? {}), ...Object.keys(known.choices ?? {})]
      for (const k of [...Object.keys(e).filter((k) => !['kind', 'off', 'keys', 'repeat', 'lut'].includes(k)), ...Object.keys(e.keys ?? {})])
        if (names.length) listed('amount of ' + e.kind, id, k, names)
      if (e.kind === 'lut' && items.get(e.lut ?? '')?.type !== 'lut') warn(id, 'The LUT effect needs a lut item.')
      if (
        e.kind === 'motionBlur' &&
        !['x', 'y', 'w', 'h', 'rotate', 'scale', 'travel', 'tiltX', 'tiltY'].some((k) => (l.keys?.[k as 'x']?.length ?? 0) > 1)
      )
        warn(id, 'Motion blur follows keys for position, size or angle. This layer has none.')
    }
    listed('text look', id, l.enter, Object.keys(looks))
    listed('text look', id, l.leave, Object.keys(looks))
    listed('loop look', id, l.loop, Object.keys(loops))
    if (l.type === 'shape') listed('shape', id, l.shape, shapes)
    for (const k of Object.keys(l.keys ?? {})) listed('property', id, k, Object.keys(amounts))
    if (l.mask) {
      const others = beside.filter((o) => o.id !== id)
      if (!others.some((o) => o.id === l.mask!.layer))
        warn(
          id,
          'The mask “' +
            l.mask.layer +
            '” is not beside this layer.' +
            (others.length
              ? ' Did you mean “' +
                nearest(
                  l.mask.layer,
                  others.map((o) => o.id),
                ) +
                '”?'
              : ''),
        )
    }
    if (l.type === 'group' && !inside(id).length) warn(id, 'This group is empty.', [{ id, drop: true }])
    if (l.type === 'adjust' && !l.effects?.length) warn(id, 'Give this adjustment an effect.')
    if (l.type === 'adjust' && beside[0]?.id === id) warn(id, 'Nothing is below this adjustment. Move it up.')
    if (l.type === 'shape' && l.shape === 'path' && !l.d) warn(id, 'Give this path its d.')
    if (l.type === 'nest') {
      const names = p.scenes.map((s) => s.id)
      if (!names.includes(l.scene!)) warn(id, unknown('scene', l.scene, names), undefined, 'error')
      else if (l.scene === scene.id || reaches(l.scene!, scene.id)) warn(id, 'A scene cannot show itself.', undefined, 'error')
    }
  }
  cuts.forEach(({ scene, layers }, i) => {
    listed('transition', scene.id, scene.transition?.kind, Object.keys(transitions))
    const next = cuts[i + 1]?.layers
    if (scene.transition?.kind === 'morph' && next && !layers.some((l) => l.name && next.some((o) => o.name === l.name)))
      warn(scene.id, 'Morph moves layers that have the same name in both scenes. There are none, so it only fades.')
  })
  const hidden = p.scenes.filter((s) => s.hidden)
  for (const s of hidden) if (!shown.has(s.id)) warn(s.id, 'This hidden scene is not shown in any other scene.')
  for (const { scene, layers } of [...cuts, ...hidden.map((scene) => ({ scene, layers: inside(scene.id) }))]) {
    if (
      changed &&
      !changed.has(film.id) &&
      !changed.has(scene.id) &&
      !deep(scene.id).some((l) => changed.has(l.id)) &&
      [...changed].every((k) => items.has(k))
    )
      continue
    const bg = scene.background ?? film.background
    let end = 0,
      gap = false
    const masks = new Set(deep(scene.id).map((l) => l.mask?.layer))
    const look = (list: Layer[], length: number, around: number[] | undefined, top: boolean) => {
      for (const l of [...list].sort((a, b) => (a.start ?? 0) - (b.start ?? 0))) {
        visual(l, list, scene)
        const { id, tsx } = l,
          start = l.start ?? 0,
          len = span(l, length)
        if (start + len > length)
          warn(
            id,
            'This layer runs past the end of its ' + (top ? 'scene.' : 'group.'),
            start < length ? [{ id, set: { length: length - start } }] : undefined,
          )
        if (top && (l.opacity ?? 1) > 0 && l.type !== 'adjust' && !masks.has(id)) {
          if (start > end) gap = true
          end = Math.max(end, start + len)
        }
        media(l)
        if (tsx !== undefined) {
          try {
            const code = compile(tsx)
            const own = new Set(Array.from(code.matchAll(/\b(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g), (m) => m[1]))
            const tags = new Set(Array.from(code.matchAll(/\bjsx\(\s*(['"]?)([A-Za-z_$][\w$-]*)\1\s*,/g), (m) => m[2]))
            for (const tag of tags)
              if (tag !== 'Fragment' && !own.has(tag) && !tagNames.includes(tag)) {
                // A name that is used elsewhere too may be a component from a list.
                const used = (text: RegExp) => code.match(text)?.length ?? 0
                if (/^[a-z]/.test(tag) || used(new RegExp('\\b' + tag + '\\b', 'g')) === used(new RegExp('\\bjsx\\(\\s*' + tag + '\\b', 'g')))
                  warn(id, unknown('tag', tag, tagNames), undefined, 'error')
              }
          } catch (e) {
            warn(id, errorText(e), undefined, 'error')
          }
          if (/\bMath\.random|\brandom\s*\(\s*\)|\bcrypto\b/.test(tsx)) warn(id, 'Use random(seed) so every render matches.')
          if (/\b(Date|performance)\b/.test(tsx)) warn(id, 'Use useFrame() instead of the clock.')
          if (/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|import|navigator)\b|https?:\/\//.test(tsx))
            warn(id, 'Network and module access are blocked.')
          const names = new Set([...Object.keys(l.values ?? {}), ...Array.from(tsx.matchAll(/\binput\(\s*['"]([^'"]+)['"]/g), (m) => m[1])])
          for (const k of names) if (!Object.hasOwn(l.inputs ?? {}, k)) warn(id, 'Unknown input “' + k + '”.')
          for (const [k, s] of Object.entries(l.inputs ?? {})) {
            const v = l.values?.[k] ?? s.default
            if (
              typeof v !== typeof s.default ||
              (s.type === 'number' && (+v < (s.min ?? -Infinity) || +v > (s.max ?? Infinity))) ||
              (s.type === 'choice' && !s.options.includes(String(v))) ||
              (s.type === 'color' && !hex.safeParse(v).success) ||
              (s.type === 'picture' && v && !/^[\w-]{1,128}$/.test(String(v)))
            )
              warn(id, 'Invalid value for “' + k + '”.')
          }
        }
        if (l.type === 'group') look(inside(id), len, around && multiply(around, matrix(l, film, 0)), false)
        if (!l.runs || masks.has(id)) continue
        const text = l.runs
          .map((r) => r.text)
          .join('')
          .trim()
        if (!text) warn(id, 'Fill or remove the empty text.')
        const count =
          unitOf(l) === 'letter' ? [...text.replace(/\s/g, '')].length : unitOf(l) === 'word' ? text.split(/\s+/).length : text.split('\n').length
        const reading =
          len / film.fps -
          [l.enter, l.leave].reduce(
            (s, a, i) =>
              s +
              (!a || ['none', 'highlight', 'count'].includes(a)
                ? 0
                : ((i ? leaveOf(l, film.fps) : enterOf(l, film.fps)) + (count - 1) * delayOf(l, film.fps)) / film.fps),
            0,
          )
        if (!ready && reading < Math.max(2, text.split(/\s+/).length / 3)) warn(id, 'Leave more time to read this text.')
        let outside = false,
          safe = false
        const rect = box(l, film, 0)
        for (const f of [0, ...Object.values(l.keys ?? {}).flatMap((pts) => pts?.map((t) => t.frame) ?? [])]) {
          if (!around) break
          const now = box(l, film, f),
            m = multiply(around, matrix(l, film, f, now))
          for (const [x, y] of [
            [0, 0],
            [now.w, 0],
            [0, now.h],
            [now.w, now.h],
          ]) {
            const q = Math.max(0.05, m[6] * x + m[7] * y + m[8]),
              px = (m[0] * x + m[1] * y + m[2]) / q / film.w,
              py = (m[3] * x + m[4] * y + m[5]) / q / film.h,
              margin = Math.min(px, 1 - px, py, 1 - py)
            outside ||= margin < -0.001
            safe ||= margin < 0.079
          }
        }
        if (outside) warn(id, 'Text extends outside the frame.')
        else if (!ready && safe) warn(id, 'Text is outside the phone safe area.')
        const runs = l.textPath
          ? []
          : parts({ ...rect, l: { ...l, loop: undefined, background: undefined }, frame: len, remaining: len }, film, estimate)
        if (!l.fitText && runs.some((p) => p.x + p.w > rect.w + 1 || p.y + p.h * 0.18 > rect.h + 1)) warn(id, 'Text overflows its box.')
        if (
          l.runs.some((r) => {
            const back = luminance(r.mark ?? (l.enter === 'highlight' ? (l.highlight ?? '#ffe45c') : (l.background ?? bg)))
            const ratios = (r.color || !l.gradient ? [r.color ?? l.color ?? ink] : l.gradient.colors.map((c) => c.color)).map(
              (c) => luminance(c) / back,
            )
            const ratio = Math.max(...ratios.map((n) => Math.max(n, 1 / n)))
            return Math.max(ratio, 1 / ratio) < (!ready && (r.size ?? l.size ?? 64) >= 24 ? 3 : 4.5)
          })
        )
          warn(id, 'Text contrast is low against the background.')
      }
    }
    look(layers, scene.length, [1, 0, 0, 0, 1, 0, 0, 0, 1], true)
    if (!ready && (gap || end < scene.length))
      warn(scene.id, /^#000000/i.test(bg) ? 'There is a black gap in the scene.' : 'Only the background is visible for part of this scene.')
  }
  return issues
}
function look(items: Items): Look {
  const { film, cuts } = project(items),
    texts = cuts.flatMap((c) => c.layers.filter((l) => l.runs))
  const findings: Look['findings'] = []
  function common(key: string, title: string, list: unknown[]) {
    const counts = new Map<string, number>()
    for (const v of list)
      if (v !== undefined) {
        const k = JSON.stringify(v)
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    const best = [...counts].sort((a, b) => b[1] - a[1])[0]
    if (best) findings.push({ key, title, detail: best[0], value: JSON.parse(best[0]) })
  }
  common(
    'pace',
    'Scene length in seconds',
    cuts.map((c) => c.scene.length / film.fps),
  )
  common(
    'transition',
    'Transition',
    cuts.map((c) => c.scene.transition),
  )
  common(
    'background',
    'Background',
    cuts.map((c) => c.scene.background ?? film.background),
  )
  common(
    'font',
    'Typeface',
    texts.map((l) => l.font ?? 'Arial'),
  )
  common(
    'color',
    'Text color',
    texts.map((l) => l.color ?? ink),
  )
  common(
    'enter',
    'Text entrance',
    texts.map((l) => l.enter ?? 'none'),
  )
  return { kind: 'motion', findings }
}
export const motion: Kind = {
  kind: 'motion',
  title: 'Motion',
  part: 'scene',
  schema,
  holds,
  guide,
  topics,
  fields,
  settle(items, changed) {
    if (!changed.has('film') && ![...changed].some((id) => items.get(id)?.type === 'film')) return []
    const all = [...items.values()].filter((i) => i.type === 'film')
    if (all.length > 1) throw Error('Change the existing film settings.')
    return !all.length && !items.has('film') ? [{ id: 'film', data: { type: 'film', at: 'Zz' } }] : []
  },
  blank() {
    const film = settings()
    return [{ ...film, background: '#ffffff' }, ...starter('Blank', film, 'a0').map((i) => ({ ...i, name: 'Scene 1' }))]
  },
  outline(items, part) {
    const p = project(items),
      { film, cuts, total, audio } = p
    const layer = (l: Layer, length: number, depth = 1): string =>
      `${'  '.repeat(depth)}${l.id} ${l.type} ${nameOf(l)} @${l.start ?? 0} +${span(l, length)}` +
      (l.effects?.length ? ' [' + l.effects.map((e) => e.kind).join(', ') + ']' : '') +
      (l.type === 'nest' ? ' shows ' + l.scene : '') +
      (l.type === 'group' && depth < 60 ? (p.inside(l.id) as Layer[]).map((c) => '\n' + layer(c, span(l, length), depth + 1)).join('') : '') +
      (l.inputs ? ' ' + JSON.stringify(l.inputs) + ' → ' + JSON.stringify(inputsOf(l)) : '')
    return [
      `${film.id} ${film.w}×${film.h} · ${film.fps} fps · ${total} frames`,
      ...cuts
        .filter((c) => !part || part === c.scene.id)
        .flatMap((c) => [`${c.scene.id} ${c.scene.name} @${c.start} +${c.scene.length}`, ...c.layers.map((l) => layer(l, c.scene.length))]),
      ...p.scenes
        .filter((s) => s.hidden && (!part || part === s.id))
        .flatMap((s) => [`${s.id} ${s.name} hidden +${s.length}`, ...(p.inside(s.id) as Layer[]).map((l) => layer(l, s.length))]),
      ...audio.map((l) => layer(l, total)),
      ...[...items.values()].filter((i) => i.type === 'lut').map((i) => `${i.id} lut ${i.name}`),
    ].join('\n')
  },
  words(i: Layer) {
    return [i.name, i.runs?.map((r) => r.text).join(''), ...Object.values(inputsOf(i))].filter(Boolean).join(' ')
  },
  check,
  dress(items, brand) {
    const { film, scenes, inside } = project(items)
    const { background, text, accents } = palette(brand)
    const edits: import('../../work/model').Edit[] = []
    function change(layer: Item, fields: Record<string, unknown>) {
      const set = Object.fromEntries(Object.entries(fields).filter(([k, v]) => v && v !== layer[k]))
      if (Object.keys(set).length) edits.push({ id: layer.id, set })
    }
    change(film, { background })
    for (const scene of scenes) {
      const paper = background ?? scene.background ?? film.background
      if (scene.background) change(scene, { background })
      const previous = scene.background ?? film.background
      const recolor = (parent: string, nested = false) => {
        for (const l of inside(parent) as Layer[]) {
          if (l.type === 'text' || l.type === 'caption') {
            const plate = nested && l.background && l.type === 'text'
              ? l.background === previous ? paper : accents.length ? readable(accents[0], paper, 3) : l.background
              : l.background
            change(l, { background: plate, color: readable(text ?? l.color ?? ink, plate ?? paper), font: l.bold ? brand.heading : brand.body })
          }
          if (l.type === 'shape' && accents.length && !l.gradient) {
            const accent = readable(accents[0], paper, 3)
            change(l, { color: l.color === previous ? paper : accent, ...(nested && l.strokeColor && { strokeColor: accent }) })
          }
          if (l.type === 'group') recolor(l.id, true)
        }
      }
      recolor(scene.id)
    }
    return edits
  },
  look,
  borrow(items, look) {
    if (look.kind !== 'motion') return []
    const { film, cuts } = project(items)
    return look.findings.flatMap(({ key, title, detail, value }) => {
      if (!['pace', 'background', 'transition', 'enter', 'color', 'font'].includes(key)) return []
      const scenes = ['pace', 'background', 'transition'].includes(key)
      const targets: Layer[] = scenes ? cuts.map((c) => c.scene) : cuts.flatMap((c) => c.layers.filter((l) => l.runs))
      const field = key === 'pace' ? 'length' : key,
        next = key === 'pace' ? Math.round(Number(value) * film.fps) : value
      const set = { [field]: next }
      if (!(scenes ? schema.scene.partial() : schema.text.partial()).safeParse(set).success) return []
      const edits = targets.filter((t) => JSON.stringify(t[field]) !== JSON.stringify(next)).map((t) => ({ id: t.id, set }))
      return edits.length ? [{ title, why: detail, edits }] : []
    })
  },
  host,
  piece,
  parts: (items) => project(items).cuts.map((c, i) => ({ id: c.scene.id, name: String(c.scene.name || 'Scene ' + (i + 1)) })),
  draw(items, part, tools) {
    const p = project(items, part && items.get(part)?.type === 'scene' && items.get(part)!.hidden ? part : ''),
      cut = p.cuts.find((c) => c.scene.id === part) ?? p.cuts[0]
    return drawFrame(p, cut ? cut.start + Math.floor(cut.scene.length / 2) : 0, tools)
  },
}

export function fromSlides(file: { items: Items; id: string; rev: number }) {
  const tree = childrenOf(file.items.values()),
    top = tree.get('') ?? [],
    deck = top.find((i) => i.type === 'deck')
  const film = settings({
    id: newId(),
    type: 'film',
    at: 'Zz',
    w: Math.min(4096, Math.round(Number(deck?.w ?? 1920))),
    h: Math.min(4096, Math.round(Number(deck?.h ?? 1080))),
  })
  const theme = (deck?.theme ?? {}) as Record<string, string>
  const paint = (s: unknown, fallback: string) => ([s, theme[String(s)]].find((v) => hex.safeParse(v).success) as string) ?? fallback
  const out: Item[] = [film]
  for (const slide of top.filter((i) => i.type === 'slide' && !i.hidden)) {
    const id = newId(),
      notes = String(slide.notes ?? '')
    const text = (tree.get(slide.id) ?? []).filter((l) => Array.isArray(l.runs))
    const length = Math.max(120, notes.split(/\s+/).length * 10)
    out.push({
      id,
      type: 'scene',
      at: slide.at,
      name: String(slide.name || 'Slide'),
      length,
      source: { file: file.id, item: slide.id, rev: file.rev },
      background: paint(slide.background ?? 'background', '#ffffff'),
    })
    const order = many(text.length + 1)
    text.forEach((i, k) => {
      const { x, y, w, h, size, font, bold, align } = i
      out.push({
        id: newId(),
        type: 'text',
        in: id,
        at: order[k],
        x: x ?? film.w * 0.08,
        y: y ?? film.h * (0.1 + (0.75 * k) / text.length),
        w: w ?? film.w * 0.84,
        h: h ?? (film.h * 0.75) / text.length,
        font,
        size,
        bold,
        align: align === 'justify' ? 'left' : align,
        enter: 'rise',
        color: paint(i.color ?? 'text', ink),
        runs: (i.runs as Run[]).map((r) => ({
          ...r,
          color: r.color ? paint(r.color, ink) : undefined,
          mark: r.mark ? paint(r.mark, '#ffffff') : undefined,
        })),
      })
    })
    if (notes)
      out.push({
        id: newId(),
        type: 'caption',
        at: order.at(-1)!,
        in: id,
        x: film.w * 0.08,
        y: film.h * 0.8,
        w: film.w * 0.84,
        h: film.h * 0.12,
        align: 'center',
        size: 36,
        runs: [{ text: notes, mark: ink, color: '#ffffff' }],
      })
  }
  return out
}
