import { api } from '../studio/client'
import type { Project } from '../studio/model'
import { WorkFile } from './file'
import { formats, kindFor } from './files'
import { limits, type Edit, type WorkKind } from './model'
import { tools } from './draw'

// Files from this computer, in and out.
export async function bringIn(from: File, folder: string, org: string) {
  const kind = kindFor(from.name)
  if (!kind) throw Error(from.name + ': this kind of file cannot be opened here yet.')
  const ext = from.name.toLowerCase().split('.').pop(),
    name = from.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Untitled'
  const format = (await formats[kind]()).formats.find((f) => f.ext === ext && f.read)
  if (!format) throw Error('.' + ext + ' files cannot be opened here yet.')
  const bytes = new Uint8Array(await from.arrayBuffer())
  const p = await api<Project>('create', { name, kind, folder, org })
  const file = new WorkFile(p.id)
  try {
    await file.open()
    const kept = new Map<Uint8Array, Promise<string>>()
    const { items, notes } = await format.read!(bytes, {
      name,
      keep(picture) {
        if (!kept.has(picture)) kept.set(picture, file.upload(new Blob([picture as BlobPart], picture[0] === 60 ? { type: 'image/svg+xml' } : {})))
        return kept.get(picture)!
      },
    })
    const fresh = new Set(items.map((i) => i.id))
    const edits: Edit[] = [...file.items.keys()].filter((id) => !fresh.has(id)).map((id) => ({ id, drop: true as const }))
    for (const { id, ...data } of items) edits.push({ id, data })
    for (let i = 0; i < edits.length; i += limits.edits) {
      file.edit(edits.slice(i, i + limits.edits), 'Opened ' + from.name)
      await file.flush()
    }
    return { file: p, notes }
  } catch (e) {
    // Half a file helps nobody.
    await api('archive', { project: p.id, version: file.rev || p.version }).catch(() => {})
    throw e
  } finally {
    file.close()
  }
}
export async function writeOut(file: WorkFile, ext: string) {
  const { formats: list } = await formats[file.about.kind as WorkKind]()
  const format = list.find((f) => f.ext === ext)!
  const { data, notes } = await format.write!(file.items, {
    name: file.about.name,
    tools: tools((id) => file.picture(id)),
    async picture(id) {
      const answer = await fetch(file.picture(id))
      if (!answer.ok) return
      return { bytes: new Uint8Array(await answer.arrayBuffer()), type: answer.headers.get('content-type')?.startsWith('image/svg') ? 'image/svg+xml' : 'image/png' }
    },
  })
  return { blob: new Blob([data as BlobPart], { type: format.mime }), name: file.about.name + '.' + ext, notes }
}
