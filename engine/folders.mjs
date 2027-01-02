// Where the desktop app keeps things, the way each system expects it.
//
//   data    projects, pictures, own fonts, backups of the last days. The only folder that matters.
//   cache   what can be fetched or made again. The system or the person may empty it.
//   logs    what went wrong, a few days
//   run     the port and the key of the engine that runs now
//   shared  Documents/hyperflow: what the person should find without us
//
// The folder is called Hyperflow and not by the identifier of the app. Installers delete the
// folder with the identifier ("delete application data"), and projects have to outlive that.
import { randomUUID } from 'node:crypto'
import { accessSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { homedir, platform as system } from 'node:os'
import { basename, dirname, isAbsolute, join, posix, win32 } from 'node:path'

export function foldersOf(platform = system(), env = process.env, home = homedir()) {
  const path = platform === 'win32' ? win32 : posix
  // The specification of XDG says that a path that is not absolute does not count.
  const given = (v, or) => (v && path.isAbsolute(v) ? v : or)
  // Everything in one place: for a USB stick, and for tests.
  const one = given(env.HYPERFLOW_HOME)
  if (one) return own(path, env, { data: path.join(one, 'data'), cache: path.join(one, 'cache'), logs: path.join(one, 'logs'), run: path.join(one, 'run'), shared: path.join(one, 'shared') })
  const documents = given(env.HYPERFLOW_DOCUMENTS, path.join(home, 'Documents'))
  const shared = path.join(documents, 'hyperflow')
  if (platform === 'win32') {
    // Local and not Roaming: a roaming profile is copied over the network at every sign-in.
    const root = path.join(given(env.LOCALAPPDATA, path.join(home, 'AppData', 'Local')), 'hyperflow')
    return own(path, env, { data: path.join(root, 'Data'), cache: path.join(root, 'Cache'), logs: path.join(root, 'Logs'), run: path.join(root, 'Run'), shared })
  }
  if (platform === 'darwin') {
    const library = path.join(home, 'Library')
    const data = path.join(library, 'Application Support', 'hyperflow')
    return own(path, env, { data, cache: path.join(library, 'Caches', 'hyperflow'), logs: path.join(library, 'Logs', 'hyperflow'), run: path.join(data, 'run'), shared })
  }
  const state = path.join(given(env.XDG_STATE_HOME, path.join(home, '.local', 'state')), 'hyperflow')
  return own(path, env, {
    data: path.join(given(env.XDG_DATA_HOME, path.join(home, '.local', 'share')), 'hyperflow'),
    cache: path.join(given(env.XDG_CACHE_HOME, path.join(home, '.cache')), 'hyperflow'),
    logs: path.join(state, 'logs'),
    run: env.XDG_RUNTIME_DIR && path.isAbsolute(env.XDG_RUNTIME_DIR) ? path.join(env.XDG_RUNTIME_DIR, 'hyperflow') : path.join(state, 'run'),
    shared,
  })
}
// The person can keep projects on another disk. Only that folder moves.
const own = (path, env, found) => (env.HYPERFLOW_DATA && path.isAbsolute(env.HYPERFLOW_DATA) ? { ...found, data: env.HYPERFLOW_DATA } : found)

// A database that is open must not be in a folder another program copies back and forth, and not
// on a network drive. Copies that are finished may.
const clouds = [
  ['OneDrive', /[\\/]OneDrive( - [^\\/]+)?([\\/]|$)/i],
  ['iCloud', /[\\/](Mobile Documents|iCloud ?Drive)([\\/]|$)/i],
  ['Dropbox', /[\\/]Dropbox( \([^\\/]+\))?([\\/]|$)/i],
  ['Google Drive', /[\\/](Google ?Drive|GoogleDrive-[^\\/]+|My Drive)([\\/]|$)/i],
]
export const syncedBy = (folder) => clouds.find(([, at]) => at.test(folder))?.[0]
export const onNetwork = (folder) => /^(\\\\|\/\/)(?![?.][\\/])/.test(folder)

// Undefined when everything is fine, else a sentence for the person.
export function troubleWith(folder) {
  const by = syncedBy(folder)
  if (by) return `This folder is synced by ${by}, which can damage open projects. Choose one that is only on this computer.`
  if (onNetwork(folder)) return 'This folder is on a network drive, where projects cannot be kept safely. Choose one on this computer.'
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    accessSync(folder, constants.W_OK)
    // Windows answers the question above with yes for folders it then refuses.
    const probe = (system() === 'win32' ? win32 : posix).join(folder, '.probe-' + randomUUID())
    writeFileSync(probe, '')
    rmSync(probe)
  } catch (e) {
    if (e.code === 'ENOSPC') return 'The disk is full. Make room and open Hyperflow again.'
    if (e.code === 'EROFS') return `${folder} is on a disk that can only be read.`
    if (e.code === 'EACCES' || e.code === 'EPERM') return `Hyperflow may not write in ${folder}.`
    if (e.code === 'EEXIST' || e.code === 'ENOTDIR') return `${folder} is a file, not a folder.`
    return `${folder} cannot be used (${e.code ?? e.message}).`
  }
  try {
    const { bavail, bsize } = statfsSync(folder)
    if (Number(bavail) * Number(bsize) < 100 * 1024 ** 2) return 'Less than 100 MB is free on this disk. Make room first, so nothing gets lost.'
  } catch {
    /* Some file systems do not tell. */
  }
}

// The app tells programs of the same person where it runs: agents, and the command line.
const noteIn = (run) => (system() === 'win32' ? win32 : posix).join(run, 'engine.json')
export function announce(run, about) {
  mkdirSync(run, { recursive: true, mode: 0o700 })
  const at = noteIn(run)
  rmSync(at, { force: true })
  writeFileSync(at, JSON.stringify({ pid: process.pid, ...about }), { mode: 0o600, flag: 'wx' })
  return () => {
    if (whoRuns(run)?.pid === process.pid) rmSync(at, { force: true })
  }
}
export function whoRuns(run) {
  const at = noteIn(run)
  if (!existsSync(at)) return
  try {
    const found = JSON.parse(readFileSync(at, 'utf8'))
    process.kill(found.pid, 0)
    return found
  } catch (e) {
    // It runs, but as somebody else.
    return e.code === 'EPERM' ? { pid: 0 } : undefined
  }
}

// Move the complete SQLite directory (including WAL and fonts) only at startup.
// Older cloud releases used the same name. Preserve those files separately.
export function migrateData(folders, env = process.env, platform = system()) {
  if (isAbsolute(env.HYPERFLOW_HOME ?? '') || isAbsolute(env.HYPERFLOW_DATA ?? '')) return
  const { data, run } = folders
  let prior, oldRun
  if (platform === 'win32') {
    const root = join(dirname(dirname(data)), 'Hyperflow Local')
    prior = join(root, 'Data')
    oldRun = join(root, 'Run')
  } else if (platform === 'darwin') {
    prior = join(dirname(data), 'Hyperflow Local')
    oldRun = join(prior, 'run')
  } else {
    prior = join(dirname(data), 'hyperflow-local')
    oldRun = basename(run) === 'run'
      ? join(dirname(dirname(run)), 'hyperflow-local', 'run')
      : join(dirname(run), 'hyperflow-local')
  }
  if (whoRuns(oldRun)) throw Object.assign(Error('busy'), { say: 'Close the previous Hyperflow window before moving your projects.' })
  const moving = existsSync(join(prior, 'studio.sqlite'))
  // Earlier account-based releases could occupy this name on a case-insensitive disk.
  // Never open their database as a new desktop workspace or overwrite either copy.
  const legacy = ['account.json', 'moved.json'].some(name => existsSync(join(data, name)))
  if (!moving && !legacy) return
  if (existsSync(data) && !legacy) {
    throw Object.assign(Error('conflict'), { say: 'Both ' + data + ' and ' + prior + ' exist. Choose a data folder with HYPERFLOW_DATA.' })
  }
  const archive = data + '-legacy-' + randomUUID()
  try {
    if (legacy) renameSync(data, archive)
    if (moving) {
      mkdirSync(dirname(data), { recursive: true, mode: 0o700 })
      renameSync(prior, data)
    }
  } catch (error) {
    if (legacy && existsSync(archive) && !existsSync(data)) renameSync(archive, data)
    throw Object.assign(error, { say: 'Could not prepare ' + data + '. Close Hyperflow and check that you have write access. Your previous folder is ' + (moving ? prior : data) + '.' })
  }
}
