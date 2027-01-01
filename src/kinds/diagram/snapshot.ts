import { WorkFile } from '../../work/file'
import { tools, fontsHere } from '../../work/draw'
import type { Drawing } from '../../work/kind'
import type { WorkKind } from '../../work/model'

export async function png({ w, h, svg }: Drawing, limit = 8192) {
  const img = document.createElement('img'),
    out = document.createElement('canvas'),
    scale = Math.min(2, limit / Math.max(w, h))
  out.width = Math.max(1, Math.ceil(w * scale))
  out.height = Math.max(1, Math.ceil(h * scale))
  img.src =
    'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', '<svg width="' + out.width + '" height="' + out.height + '" '))
  await img.decode()
  out.getContext('2d')!.drawImage(img, 0, 0, out.width, out.height)
  return new Promise<Blob>((resolve, reject) => out.toBlob((blob) => (blob ? resolve(blob) : reject(Error('Could not create the image.')))))
}
export async function snapshot(file: WorkFile, part?: string) {
  const { models } = await import('../../work/models')
  const draw = models[file.about.kind as WorkKind]?.draw
  if (!draw) throw Error('This file does not provide a picture yet.')
  const pictures = new Map<string, string>()
  const pending = new Set<string>()
  const brush = tools((id) => {
    pending.add(id)
    return pictures.get(id)
  })
  draw(file.items, part, brush)
  for (const id of pending) {
    if (!/^[\w-]{1,64}$/.test(id)) throw Error('Invalid picture id.')
    const response = await fetch(file.picture(id))
    if (!response.ok) throw Error('Could not load a picture.')
    const blob = await response.blob(),
      reader = new FileReader()
    pictures.set(
      id,
      await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reject
        reader.readAsDataURL(blob)
      }),
    )
  }
  await fontsHere()
  return draw(file.items, part, brush)
}
