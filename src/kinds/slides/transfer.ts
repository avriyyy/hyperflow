import type { Picture } from '../../work/files'
import type { WorkFile } from '../../work/file'
import { many, type Edit, type Item } from '../../work/model'
import { download, toast } from '../../work/parts'

async function run<T>(job: unknown) {
  const worker = new Worker(new URL('./powerpoint.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<T>((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message || 'Could not start PowerPoint conversion.'))
      worker.onmessage = (e) => (e.data.error ? reject(Error(e.data.error)) : resolve(e.data))
      worker.postMessage(job)
    })
  } finally {
    worker.terminate()
  }
}
export async function saveDeck(f: WorkFile) {
  const items = new Map(f.items),
    pictures = new Map<string, Picture>()
  const ids = new Set([...items.values()].flatMap((b) => (typeof b.picture === 'string' ? [b.picture] : [])))
  for (const id of ids) {
    const res = await fetch(f.picture(id))
    if (res.ok)
      pictures.set(id, {
        bytes: new Uint8Array(await res.arrayBuffer()),
        type: res.headers.get('content-type')?.includes('svg') ? 'image/svg+xml' : 'image/png',
      })
  }
  const output = await run<{ data: Uint8Array; notes: string[] }>({ name: f.about.name, items, pictures })
  download(output.data, f.about.name + '.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
  if (output.notes.length) toast.show(output.notes.join(' '))
}
export async function importDeck(f: WorkFile, file: File) {
  const { items, notes, pictures } = await run<{ items: Item[]; notes: string[]; pictures: Map<string, Uint8Array> }>({
    name: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
  })
  const assets = new Map<string, string>()
  for (const [key, bytes] of pictures) {
    const svg = new TextDecoder().decode(bytes.subarray(0, 500)).includes('<svg')
    try {
      assets.set(key, await f.upload(new Blob([new Uint8Array(bytes)], { type: svg ? 'image/svg+xml' : 'image/png' })))
    } catch {
      notes.push('An unsupported picture was skipped.')
    }
  }
  const current = f.in().filter((i) => i.type === 'slide'),
    deck = f.in().find((i) => i.type === 'deck')
  const first = current[0],
    fresh =
      current.length === 1 && !f.in(first.id).length && !first.notes && !first.picture && !first.name && !first.background && !first.gradient
  const pages = items.filter((i) => i.type === 'slide')
  const keys = many(pages.length, f.in().at(-1)?.at)
  const edits: Edit[] = []
  if (fresh) edits.push({ id: first.id, drop: true })
  else notes.push('Imported slides use the current deck’s size and theme.')
  for (const item of items) {
    if (item.type === 'deck' && !fresh && deck) continue
    if (item.type === 'slide') item.at = keys.shift()!
    if (item.picture) {
      const picture = assets.get(String(item.picture))
      if (picture) item.picture = picture
      else if (item.type === 'image') continue
      else delete item.picture
    }
    const { id, type } = item
    const target = type === 'deck' && deck ? deck.id : id
    edits.push({ id: target, data: { ...item, id: target } })
  }
  f.edit(edits, 'Imported PowerPoint slides')
  if (notes.length) toast.show([...new Set(notes)].join(' '))
  return pages[0].id
}
