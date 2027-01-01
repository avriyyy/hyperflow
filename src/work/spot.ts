// Where this person was: the last file of every project and, in each file, the part, the
// scroll position and the zoom. It is about this computer, so it stays in the browser.
type Spot = { at: number; part?: string; views: Record<string, object> }
const files = 60,
  parts = 20,
  key = 'work:spots'
const read = <T>(name: string): Record<string, T> => {
  try {
    const v = JSON.parse(localStorage.getItem(name) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}
let spots: Record<string, Spot> | undefined,
  timer = 0
const all = () => (spots ??= read<Spot>(key))
function write() {
  clearTimeout(timer)
  timer = 0
  if (!spots) return
  spots = Object.fromEntries(
    Object.entries(spots)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, files),
  )
  try {
    // Another window may have been in other files meanwhile.
    const other = Object.entries(read<Spot>(key)).filter(([id, s]) => s.at > (spots![id]?.at ?? 0))
    localStorage.setItem(key, JSON.stringify({ ...spots, ...Object.fromEntries(other) }))
  } catch {
    // Without room it only forgets the place.
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => timer && write())
  document.addEventListener('visibilitychange', () => document.hidden && timer && write())
}
function change(file: string, to: Partial<Spot>) {
  const old = all()[file]
  all()[file] = { views: old?.views ?? {}, part: old?.part, ...to, at: Date.now() }
  timer ||= window.setTimeout(write, 400)
}
export const partOf = (file: string) => all()[file]?.part
export const keepPart = (file: string, part: string) => partOf(file) !== part && change(file, { part })
export const viewOf = <T extends object>(file: string, part = '') => all()[file]?.views?.[part] as Partial<T> | undefined
export function keepView<T extends object>(file: string, view: T, part = '') {
  const { [part]: _, ...rest } = all()[file]?.views ?? {}
  change(file, { views: Object.fromEntries([...Object.entries(rest).slice(1 - parts), [part, view]]) })
}

// The last page of the app, and which file of a project was open. '' is its overview.
const lastKey = 'work:last',
  place = (org: string, folder: string) => org + '/' + folder
export function keepPlace(page: string, org?: string, folder?: string, file = '') {
  const last = read<string>(lastKey)
  if (folder !== undefined) {
    const at = place(org ?? '', folder)
    delete last[at]
    last[at] = file
  }
  const list = Object.entries(last).filter(([k]) => k !== '')
  try {
    localStorage.setItem(lastKey, JSON.stringify({ ...Object.fromEntries(list.slice(-100)), '': page }))
  } catch {
    // See above.
  }
}
export const lastPage = () => read<string>(lastKey)['']
export const lastFile = (org: string, folder: string) => read<string>(lastKey)[place(org, folder)]

// Drafts have nothing to do with each other, so only those that were opened stand as tabs,
// until they are closed or a dozen newer ones came.
const drafts = 'work:drafts'
export const openDrafts = (org: string): string[] => {
  const list = read<string[]>(drafts)[org]
  return Array.isArray(list) ? list : []
}
export function setDrafts(org: string, ids: string[]) {
  try {
    localStorage.setItem(drafts, JSON.stringify({ ...read<string[]>(drafts), [org]: ids.slice(-12) }))
  } catch {
    // See above.
  }
}
export const openDraft = (org: string, id: string) => openDrafts(org).includes(id) || setDrafts(org, [...openDrafts(org), id])
