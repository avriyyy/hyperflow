import type { Edit } from './model'

// The undo steps of files, so closing a file or the app does not take them away. They stay
// in this browser and go when the person logs out.
export type Step = { edits: Edit[]; back: Edit[]; label: string; at: number; join?: string | symbol }
// `rev` is the file as the person left it. After work of others in between, old steps could
// undo things nobody sees any more, so they are only used on that same state.
export type Past = { id: string; at: number; rev: number; past: Step[]; future: Step[] }
const days = 14,
  files = 40,
  steps = 100,
  most = 4_000_000
let opening: Promise<IDBDatabase | undefined> | undefined
const base = () =>
  (opening ??= new Promise((done) => {
    try {
      const ask = indexedDB.open('hyperflow-past', 1)
      ask.onupgradeneeded = () => ask.result.createObjectStore('files', { keyPath: 'id' })
      ask.onsuccess = () => done(ask.result)
      ask.onerror = ask.onblocked = () => done(undefined)
    } catch {
      done(undefined)
    }
  }))
const asked = <T>(r: IDBRequest<T>) =>
  new Promise<T | undefined>((done) => {
    r.onsuccess = () => done(r.result)
    r.onerror = () => done(undefined)
  })
export async function pastOf(id: string): Promise<Past | undefined> {
  const db = await base()
  const found = db && ((await asked(db.transaction('files').objectStore('files').get(id))) as Past | undefined)
  return found && found.at > Date.now() - days * 864e5 ? found : undefined
}
export async function keepPast(id: string, rev: number, past: Step[], future: Step[]) {
  const db = await base()
  if (!db) return
  // The newest steps that fit. A pasted picture book does not fill the disk.
  const fit = (list: Step[]) => {
    const kept: Step[] = []
    let size = 0
    for (const s of list.slice(-steps).reverse()) {
      size += JSON.stringify(s).length
      if (size > most) break
      kept.unshift({ ...s, join: undefined })
    }
    return kept
  }
  const work = db.transaction('files', 'readwrite')
  if (!past.length && !future.length) work.objectStore('files').delete(id)
  else work.objectStore('files').put({ id, at: Date.now(), rev, past: fit(past), future: fit(future) } satisfies Past)
  // The window may be closing: without this the browser drops what it has not finished.
  work.commit()
  const store = db.transaction('files', 'readwrite').objectStore('files')
  const old = (await asked(store.getAllKeys())) ?? []
  if (old.length <= files) return
  const every = ((await asked(store.getAll())) ?? []) as Past[]
  for (const p of every.sort((a, b) => b.at - a.at).slice(files)) store.delete(p.id)
}
export async function forgetPast() {
  const db = await base()
  if (db) await asked(db.transaction('files', 'readwrite').objectStore('files').clear())
}
