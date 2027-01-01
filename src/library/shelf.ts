import { useSyncExternalStore } from 'react'
import { api, message } from '../studio/client'
import { toast } from '../work/parts'
import type { Asset, Shelf, TemplateCard } from './model'

// What this account keeps to use again: templates, parts of files, logos, pictures and sounds.
// Every list and picker looks at the same one.
let cards: TemplateCard[] | undefined,
  asked: Promise<void> | undefined
const eyes = new Set<() => void>()
const put = (next: TemplateCard[]) => {
  cards = next
  eyes.forEach((f) => f())
}
export const reload = () => (asked = api<TemplateCard[]>('shelf').then(put, () => void (asked = undefined)))
export function useShelf() {
  return useSyncExternalStore(
    (f) => {
      eyes.add(f)
      if (!asked) void reload()
      return () => void eyes.delete(f)
    },
    () => cards,
    () => undefined,
  )
}
export const added = (card: TemplateCard) => put([card, ...(cards ?? []).filter((c) => c.id !== card.id)])
export async function rename(card: TemplateCard, title: string) {
  const next = await api<TemplateCard>('templates', { template: card.id, title })
  put((cards ?? []).map((c) => (c.id === card.id ? next : c)))
}
export async function remove(card: TemplateCard) {
  await api('templates', { template: card.id, remove: true })
  put((cards ?? []).filter((c) => c.id !== card.id))
}
export const fileOf = (card: TemplateCard) => '/api/shelf/' + card.id + '/file'
export const asAssets = (list: TemplateCard[] | undefined, shelf: Shelf): Asset[] =>
  (list ?? []).flatMap(({ asset, id, title }) =>
    asset && (asset.type === 'sound') === (shelf === 'sounds')
      ? { id: 'own-' + id, type: asset.type === 'sound' ? 'sound' : 'graphic', title, group: 'Yours', tags: ['own', 'logo'], file: '/api/shelf/' + id + '/file', mime: asset.mime, seconds: asset.seconds, wave: asset.wave, width: asset.width, height: asset.height, source: 'own' }
      : [],
  )

export const accepts: Record<Shelf, string> = { graphics: '.svg,.png,.jpg,.jpeg,.webp,image/*', sounds: '.mp3,.wav,.m4a,.ogg,.flac,audio/*' }
const most = 9_000_000
// How long a sound is, and 48 peaks to draw it with.
async function listen(file: File) {
  const ctx = new OfflineAudioContext(1, 1, 22_050),
    { duration, numberOfChannels, getChannelData, length } = await ctx.decodeAudioData(await file.arrayBuffer()).then((b) => ({ duration: b.duration, numberOfChannels: b.numberOfChannels, length: b.length, getChannelData: (n: number) => b.getChannelData(n) }))
  const peaks = Array.from({ length: 48 }, (_, i) => {
    let high = 0
    for (let c = 0; c < Math.min(2, numberOfChannels); c++) {
      const data = getChannelData(c)
      for (let at = Math.floor((i * length) / 48); at < ((i + 1) * length) / 48; at += 7) high = Math.max(high, Math.abs(data[at] ?? 0))
    }
    return high
  })
  const top = Math.max(...peaks, 0.001)
  return { seconds: Math.round(duration * 100) / 100, wave: peaks.map((v) => Math.round((v / top) * 35).toString(36)).join('') }
}
const base64 = (file: File) =>
  new Promise<string>((ok, no) => {
    const reader = new FileReader()
    reader.onload = () => ok(String(reader.result).split(',')[1])
    reader.onerror = () => no(Error('This file could not be read.'))
    reader.readAsDataURL(file)
  })
// Gives what went wrong, by file.
async function addFiles(files: Iterable<File>) {
  const wrong: string[] = [],
    made: TemplateCard[] = []
  for (const file of files) {
    try {
      if (file.size > most) throw Error('It is larger than 9 MB.')
      const sound = file.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac)$/i.test(file.name)
      const about = sound
        ? await listen(file).catch(() => {
            throw Error('This sound could not be read.')
          })
        : {}
      const title = (file.name.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim() || 'Untitled').slice(0, 100)
      const card = await api<TemplateCard>('shelf', { title, bytes: await base64(file), ...about })
      made.push(card)
      added(card)
    } catch (e) {
      wrong.push(file.name + ': ' + message(e))
    }
  }
  return { made, wrong }
}
// The same, with a word about it at the edge of the window.
export async function bring(files: Iterable<File>) {
  const { made, wrong } = await addFiles(files)
  if (wrong.length) toast.show(wrong[0] + (wrong.length > 1 ? ' And ' + (wrong.length - 1) + ' more did not work.' : ''))
  else if (made.length) toast.show(made.length > 1 ? made.length + ' files added.' : made[0].title + ' added.')
  return made
}
