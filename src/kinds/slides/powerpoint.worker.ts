import type { Picture } from '../../work/files'
import type { Items } from '../../work/model'
import { schema } from './schema'
import { formats } from './files'

type Job = { name: string; bytes: Uint8Array } | { name: string; items: Items; pictures: Map<string, Picture> }
self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    const format = formats[0]
    if ('bytes' in data) {
      const pictures = new Map<string, Uint8Array>()
      const result = await format.read!(data.bytes, {
        name: data.name,
        async keep(bytes) {
          const id = 'image' + pictures.size
          pictures.set(id, bytes)
          return id
        },
      })
      for (const { id, type, at, in: parent, ...fields } of result.items) {
        const parsed = schema[type as keyof typeof schema].safeParse(fields)
        if (!parsed.success) throw Error('Could not import ' + type + ' · ' + parsed.error.issues[0].message)
      }
      self.postMessage({ ...result, pictures })
    } else {
      const ruler = new OffscreenCanvas(1, 1).getContext('2d')
      const result = await format.write!(data.items, {
        name: data.name,
        picture: async (id) => data.pictures.get(id),
        tools: {
          font: (f) => f,
          picture: () => undefined,
          measure(text, f) {
            if (!ruler) return text.length * f.size * 0.52
            ruler.font = (f.italic ? 'italic ' : '') + f.weight + ' ' + f.size + 'px "' + f.family.replaceAll('"', '') + '"'
            return ruler.measureText(text).width
          },
        },
      })
      self.postMessage(result)
    }
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not process PowerPoint.' })
  }
}
