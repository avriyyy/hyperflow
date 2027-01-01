import { useEffect } from 'react'
import { api, loadAccount } from '../studio/client'
import type { Summary } from '../studio/model'
import type { WorkFile } from './file'
import { useAll } from './file'
import { about } from './kinds'
import { short, wordsOf } from './mention'
import type { FileKind, Item } from './model'

// A new file is called after what it is until it says something about itself: Document, Document 2.
const plain = (name: string, kind?: FileKind) => {
  const { title } = about(kind)
  return name === title || (name.startsWith(title + ' ') && /^\d{1,4}$/.test(name.slice(title.length + 1)))
}
export function firstName(kind: FileKind, taken: string[]) {
  const { title } = about(kind)
  let n = 1
  while (taken.includes(n > 1 ? title + ' ' + n : title)) n++
  return n > 1 ? title + ' ' + n : title
}
// The title of a document or of the first slide.
function titleOf(file: WorkFile) {
  const kind = file.about.kind,
    says = (i?: Item) => (i && wordsOf(i)?.replace(/\s+/g, ' ').trim()) || ''
  if (kind === 'doc') {
    const texts = file.in().filter((i) => i.type === 'text')
    return says(texts.find((i) => (i.style === 'title' || i.style === 'heading1') && says(i)))
  }
  if (kind !== 'slides') return ''
  const first = file.in().find((i) => i.type === 'slide')
  return first ? says(file.in(first.id).find((i) => i.type === 'text' && i.role === 'title')) : ''
}
export async function rename(f: Pick<Summary, 'id'>, name: string) {
  // An editor that is open may have saved since the list was read.
  const version = (await loadAccount()).projects.find((p) => p.id === f.id)!.version
  await api('rename', { project: f.id, version, name })
  await loadAccount()
}
// Follows the title until somebody gives the file a name of their own.
export function useNaming(file: WorkFile, name?: string) {
  const key = 'work:named:' + file.id
  const title = useAll(file, () => (file.readOnly ? '' : titleOf(file)))
  useEffect(() => {
    const to = short(title, 60).replace(/[…:,;–-]+$/, '').trim()
    if (!name || to.length < 3 || to === name || !(plain(name, file.about.kind as FileKind) || sessionStorage.getItem(key) === name)) return
    const timer = setTimeout(
      () =>
        void file
          .flush()
          .then(() => rename(file, to))
          .then(() => sessionStorage.setItem(key, to))
          // It has a name already, so this can wait for the next change.
          .catch(() => {}),
      2000,
    )
    return () => clearTimeout(timer)
  }, [title, name, file])
}
