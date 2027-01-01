import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { Format, Writing } from '../../work/files'
import { itemId, limits, orderKey, type Item, type Items } from '../../work/model'
import { schema, holds, type Layer } from './schema'
import { project } from './timeline'
import { drawFrame } from './layout'

function pictures(l: Layer) {
  const ids = [l.picture, l.still]
  for (const [key, s] of Object.entries(l.inputs ?? {})) if (s.type === 'picture') ids.push(s.default, String(l.values?.[key] ?? ''))
  return ids.filter((id): id is string => !!id && /^[\w-]{1,128}$/.test(id))
}
export async function archive(items: Items, w: Writing, movie?: { data: Uint8Array; ext: string }) {
  const files: Record<string, Uint8Array> = {},
    notes: string[] = []
  const all = [...items.values()].filter((i) => Object.hasOwn(schema, i.type)) as Layer[]
  if (all.length !== items.size) notes.push('Comments and pending suggestions stay in the workspace.')
  files['film.json'] = strToU8(JSON.stringify(all))
  for (const l of all) if (l.tsx !== undefined) files['src/' + l.id + '.tsx'] = strToU8(l.tsx)
  for (const id of new Set(all.flatMap(pictures))) {
    const picture = await w.picture(id)
    if (picture) files['images/' + id + (picture.type === 'image/png' ? '.png' : '.svg')] = picture.bytes
    else notes.push('Missing picture ' + id + '.')
  }
  const html =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Motion</title><style>body{margin:0;background:#141414}video,img{width:100%;height:100vh;object-fit:contain}</style>'
  if (movie) {
    const src = movie.ext === 'mp4' ? 'film.mp4' : 'film.webm'
    files[src] = movie.data
    files['index.html'] = strToU8(html + '<video controls playsinline src="' + src + '"></video>')
  } else {
    const p = project(items)
    const frames = p.cuts.map((c, i) => {
      const src = 'scene-' + i + '.svg'
      files[src] = strToU8(
        drawFrame(p, c.start + Math.floor(c.scene.length / 2), {
          ...w.tools,
          picture: (id) => (Object.hasOwn(files, 'images/' + id + '.png') ? 'images/' + id + '.png' : undefined),
        }).svg,
      )
      return [src, (c.scene.length / p.film.fps) * 1000]
    })
    files['index.html'] = strToU8(
      html +
        '<img alt="Storyboard"><script>const frames=' +
        JSON.stringify(frames) +
        ';let i=0;function next(){const [src,time]=frames[i++%frames.length];document.images[0].src=src;setTimeout(next,time)}if(frames.length)next()</script>',
    )
    notes.push('Outside the editor the player shows a silent storyboard. Export the project in Motion for rendered video, sound and code.')
  }
  return { data: zipSync(files, { level: 0 }), notes }
}
export const formats: Format[] = [
  {
    ext: 'zip',
    title: 'Motion project',
    mime: 'application/zip',
    write: archive,
    async read(bytes, r) {
      let total = 0
      const files = unzipSync(bytes, {
        filter: (f) => {
          if (!/^(film\.json|images\/[\w-]+\.(png|svg)|src\/[\w-]+\.tsx)$/.test(f.name)) return false
          total += f.originalSize
          if (total > 100_000_000 || f.originalSize > limits.file) throw Error('The project is too large.')
          return true
        },
      })
      if (!files['film.json']) throw Error('Choose a Motion project.')
      const all: Item[] = JSON.parse(strFromU8(files['film.json']))
      if (!Array.isArray(all) || all.length > limits.items) throw Error('Invalid project.')
      if (all.some((i) => !i || typeof i !== 'object')) throw Error('Invalid item in this project.')
      const items = new Map(all.map((i) => [i.id, i]))
      const notes: string[] = [],
        kept = new Map<string, string>()
      for (const i of all) {
        const { id, type, at, in: parent, ...rest } = i
        const parentType = parent === undefined ? '' : items.get(parent)?.type
        if (
          items.size !== all.length ||
          typeof id !== 'string' ||
          !itemId.test(id) ||
          typeof at !== 'string' ||
          !orderKey(at) ||
          !Object.hasOwn(schema, type) ||
          parentType === undefined ||
          !Object.hasOwn(holds, parentType) ||
          !holds[parentType as keyof typeof holds].includes(type)
        )
          throw Error('Invalid item in this project.')
        if (i.type === 'code' && files['src/' + id + '.tsx']) i.tsx = rest.tsx = strFromU8(files['src/' + id + '.tsx'])
        schema[type as keyof typeof schema].parse(rest)
        if (JSON.stringify(i).length > limits.item) throw Error('Item is too large.')
        for (let up = parent, depth = 0; up !== undefined; up = items.get(up)?.in)
          if (up === id || ++depth > 60) throw Error('Item ' + id + ' cannot be inside itself.')
      }
      for (const i of all as Layer[]) {
        for (const key of pictures(i)) {
          if (!kept.has(key)) {
            const image = files['images/' + key + '.png'] ?? files['images/' + key + '.svg']
            if (!image) {
              notes.push('Missing image ' + key + '.')
              continue
            }
            kept.set(key, await r.keep(image))
          }
          const next = kept.get(key)!
          if (i.picture === key) i.picture = next
          if (i.still === key) i.still = next
          for (const [k, s] of Object.entries(i.inputs ?? {}))
            if (s.type === 'picture') {
              if (s.default === key) s.default = next
              if (i.values?.[k] === key) i.values[k] = next
            }
        }
      }
      return { items: all, notes }
    },
  },
]
