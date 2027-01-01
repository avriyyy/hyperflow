import type { Account, Summary } from '../studio/model'
import { urlOf } from './kinds'
import { lastFile } from './spot'

// Where things are. A project is a folder; files without one are drafts.
export const orgOf = (a: Account) => {
  const saved = localStorage.getItem('current-org:' + a.user.email) || ''
  return a.organizations.includes(saved) ? saved : ''
}
export const foldersOf = (a: Account, org = orgOf(a)) => (org ? a.orgFolders.filter((v) => v.org === org).map((v) => v.name) : a.folders)
export const filesOf = (a: Account, org = orgOf(a)) => a.projects.filter((p) => (p.org || '') === org && !p.archived)
export const folderOf = (a: Account, file?: Pick<Summary, 'folder' | 'org'>) =>
  file?.folder && foldersOf(a, file.org ?? '').includes(file.folder) ? file.folder : ''
// The files of one project in the order of their tabs.
export const tabsOf = (a: Account, folder: string, org = orgOf(a)) =>
  filesOf(a, org)
    .filter((f) => folderOf(a, f) === folder)
    .sort((x, y) => (x.place ?? 0) - (y.place ?? 0) || x.name.localeCompare(y.name))
export const projectURL = (folder = '') => (folder ? '/app/project/' + encodeURIComponent(folder) : '/app/drafts')

// Opens a project where the person left it: at the file that was open, or its overview.
export function resumeURL(a: Account, folder = '') {
  const id = lastFile(orgOf(a), folder),
    file = id && tabsOf(a, folder).find((f) => f.id === id)
  return file ? urlOf(file) : projectURL(folder)
}

// Things that are open or closed for this person in this browser.
export function kept(key: string, fallback = false) {
  try {
    return (localStorage.getItem('work:' + key) ?? (fallback ? '1' : '')) === '1'
  } catch {
    return fallback
  }
}
export const keep = (key: string, on: boolean) => localStorage.setItem('work:' + key, on ? '1' : '')
