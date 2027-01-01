import { hereEmail, person } from './here'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import {
  type Project,
  type Asset,
  type Kind,
  type Board,
  type Revision,
  isImage,
  tokens,
  type Token,
  type TokenKind,
} from '../studio/model'
import { maxLayers } from '../studio/model'
import {
  applyTokens,
  keepModes,
  resolveTokens,
  settleTokens,
  tokenKinds,
  validToken,
} from '../studio/tokens'
import { reflow } from '../studio/layout'
export const root =
  process.env.UNIFLOW_DATA || join(homedir(), '.local/share/uniflow-labs')
mkdirSync(root, { recursive: true, mode: 0o700 })
export const db = new DatabaseSync(join(root, 'studio.sqlite'))
export const id = randomUUID
export const digest = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')
export const origin = process.env.UNIFLOW_ORIGIN || 'http://127.0.0.1:5173'
export const origins = [
  origin,
  ...(process.env.UNIFLOW_ORIGIN ? [] : ['http://localhost:5173']),
]
export const asked = (request: Request) => new URL(request.url)
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS orgfolders(owner TEXT, org TEXT, name TEXT,PRIMARY KEY(owner,org,name));
CREATE TABLE IF NOT EXISTS members(owner TEXT, org TEXT, member TEXT,PRIMARY KEY(owner,org,member));
CREATE TABLE IF NOT EXISTS profiles(owner TEXT PRIMARY KEY,username TEXT UNIQUE,data TEXT);
CREATE TABLE IF NOT EXISTS organizations(owner TEXT,name TEXT,PRIMARY KEY(owner,name));
CREATE TABLE IF NOT EXISTS folders(owner TEXT,name TEXT,PRIMARY KEY(owner,name));
CREATE TABLE IF NOT EXISTS templates(owner TEXT,id TEXT PRIMARY KEY,card TEXT,data TEXT);
CREATE INDEX IF NOT EXISTS templates_by_owner ON templates(owner);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,owner TEXT,version INTEGER,data TEXT);
CREATE INDEX IF NOT EXISTS owner_projects ON projects(owner);
-- A new tab is visible by ID, but never in the saved workspace or its backups.
CREATE TEMP TABLE IF NOT EXISTS blank_files(id TEXT PRIMARY KEY, owner TEXT, version INTEGER, data TEXT, stamp TEXT);
CREATE TEMP TABLE IF NOT EXISTS blank_items(file TEXT,id TEXT,rev INTEGER,data TEXT,PRIMARY KEY(file,id));
CREATE TEMP VIEW IF NOT EXISTS open_projects AS
  SELECT id,owner,version,data FROM projects UNION ALL SELECT id,owner,version,data FROM blank_files;
CREATE TEMP TRIGGER IF NOT EXISTS drop_blank AFTER DELETE ON blank_files BEGIN
  DELETE FROM blank_items WHERE file=old.id;
END;
CREATE TABLE IF NOT EXISTS comment_files(id TEXT PRIMARY KEY,owner TEXT,project TEXT,bytes BLOB);
CREATE TABLE IF NOT EXISTS own_fonts(id TEXT PRIMARY KEY,owner TEXT,family TEXT,weight INTEGER,italic INTEGER,made INTEGER,hash TEXT,bytes BLOB);
CREATE INDEX IF NOT EXISTS fonts_of ON own_fonts(owner);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,owner TEXT,project TEXT,hash TEXT,bytes BLOB);
CREATE TABLE IF NOT EXISTS grants(id TEXT PRIMARY KEY,owner TEXT,project TEXT,name TEXT,hash TEXT UNIQUE,writeAccess INTEGER,expires INTEGER,revoked INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS requests(owner TEXT,nonce TEXT,result TEXT,PRIMARY KEY(owner,nonce));
CREATE TABLE IF NOT EXISTS scopes(grantId TEXT PRIMARY KEY,assets TEXT,context INTEGER);
CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,project TEXT,at INTEGER,text TEXT);
CREATE INDEX IF NOT EXISTS activity ON audit(project,at);
CREATE TABLE IF NOT EXISTS places(file TEXT PRIMARY KEY,n REAL);
CREATE TABLE IF NOT EXISTS dressed(file TEXT PRIMARY KEY,stamp TEXT);
CREATE TABLE IF NOT EXISTS brands(owner TEXT,org TEXT,folder TEXT,data TEXT,PRIMARY KEY(owner,org,folder));
CREATE TABLE IF NOT EXISTS rules(owner TEXT,org TEXT,folder TEXT,text TEXT,agents INTEGER,suggest INTEGER,by TEXT,changed INTEGER,PRIMARY KEY(owner,org,folder));
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,owner TEXT,org TEXT,folder TEXT,file TEXT,title TEXT,state TEXT,made INTEGER,changed INTEGER,
 grantId TEXT,agent TEXT,app TEXT,worked INTEGER DEFAULT 0,since INTEGER,heard INTEGER DEFAULT 0,undone TEXT);
CREATE INDEX IF NOT EXISTS tasks_of ON tasks(owner,changed);
CREATE TABLE IF NOT EXISTS said(n INTEGER PRIMARY KEY,task TEXT,at INTEGER,who TEXT,text TEXT,data TEXT);
CREATE INDEX IF NOT EXISTS said_in ON said(task,n);
CREATE TABLE IF NOT EXISTS retired(project TEXT,item TEXT,owner TEXT,page TEXT,name TEXT,data TEXT,at INTEGER,PRIMARY KEY(project,item));
CREATE TABLE IF NOT EXISTS preferences(owner TEXT PRIMARY KEY,data TEXT);
`)
// When an agent was last here, which client signed in without a key, and what
// the program calls itself.
for (const [column, type] of [['used', 'INTEGER'], ['client', 'TEXT'], ['app', 'TEXT']])
  if (!db.prepare('PRAGMA table_info(grants)').all().some((c) => c.name === column))
    db.exec('ALTER TABLE grants ADD COLUMN ' + column + ' ' + type)
// Which agent on this computer does a task, and its session.
if (!db.prepare('PRAGMA table_info(tasks)').all().some((c) => c.name === 'run')) db.exec('ALTER TABLE tasks ADD COLUMN run TEXT')
if (!db.prepare('PRAGMA table_info(tasks)').all().some((c) => c.name === 'color')) db.exec('ALTER TABLE tasks ADD COLUMN color TEXT')
// Keep the owner ID of an existing local workspace so its files still belong to it.
db.exec('CREATE TABLE IF NOT EXISTS user(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE, emailVerified INTEGER, createdAt TEXT, updatedAt TEXT)')
const now = new Date().toISOString()
db.prepare('INSERT OR IGNORE INTO user(id,name,email,emailVerified,createdAt,updatedAt) VALUES(?,?,?,1,?,?)').run(id(), person, hereEmail, now, now)
export const localUser = () => db.prepare('SELECT id,name,email FROM user WHERE email=?').get(hereEmail) as {id:string;name:string;email:string}
export const ready = Promise.resolve()
export class Issue extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
export function transaction<T>(fn: () => T) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
// A file used to hold HTML prototypes as well. They are layers with prototypeData,
// and nothing draws those any more.
const old = (i: object) => 'prototypeData' in i
export function tidyFile(p: Project) {
  for (const b of p.boards) if (b.items.some(old)) b.items = b.items.filter((i) => !old(i))
  return p
}
// Kept beside the files, so none of them is lost.
export function retire() {
  const rows = db.prepare("SELECT id,owner,data FROM projects WHERE data LIKE '%\"prototypeData\"%'").all()
  for (const { id: key, owner, data } of rows)
    transaction(() => {
      const p = JSON.parse(String(data)) as Project
      for (const b of p.boards)
        for (const i of b.items.filter(old))
          db.prepare('INSERT OR REPLACE INTO retired VALUES(?,?,?,?,?,?,?)').run(key, i.id, owner, b.name, i.graphic?.name ?? '', JSON.stringify(i), Date.now())
      tidyFile(p)
      p.version++
      db.prepare('UPDATE projects SET version=?,data=? WHERE id=?').run(p.version, JSON.stringify(p), key)
    })
}
retire()
// Files saved before variables became file-wide kept them on each page. Ids are
// derived from the source so every read before the next save agrees on them.
function upgradeVariables(p: Project) {
  if (p.tokens) return p
  type Legacy = Board & {
    colors?: Record<string, string>
    variables?: Record<string, Record<string, string>>
  }
  const found: Token[] = []
  for (const page of p.boards as Legacy[]) {
    for (const [kind, group] of Object.entries({
      Colors: page.colors || {},
      ...page.variables,
    })) {
      if (!tokenKinds.includes(kind as TokenKind)) continue
      for (const [key, value] of Object.entries(group)) {
        const token = { kind: kind as TokenKind, value: String(value).trim() }
        if (!validToken(token.kind, token.value)) continue
        if (
          found.some(
            (t) =>
              t.name === key &&
              t.kind === token.kind &&
              t.value.toLowerCase() === token.value.toLowerCase(),
          )
        )
          continue
        const taken = (v: string) => found.some((t) => t.name === v)
        let title = key.trim().slice(0, 80)
        if (taken(title))
          title = (page.name.slice(0, 30) + '/' + title).slice(0, 76)
        for (let n = 2, stem = title; taken(title); n++) title = stem + ' ' + n
        const hash = digest([p.id, page.id, kind, key].join('\n'))
        found.push({
          ...token,
          name: title,
          id: [
            hash.slice(0, 8),
            hash.slice(8, 12),
            '8' + hash.slice(13, 16),
            'a' + hash.slice(17, 20),
            hash.slice(20, 32),
          ].join('-'),
        })
      }
    }
    delete page.colors
    delete page.variables
  }
  p.tokens = found
  return p
}
// Replace the file's variables and restyle bound layers on every page.
export function saveTokens(p: Project, next: Token[], skip?: Board) {
  try {
    p.tokens = resolveTokens(keepModes(next, p.themes))
  } catch (e) {
    throw new Issue((e as Error).message)
  }
  for (const page of p.boards) {
    if (page === skip) continue
    const items = applyTokens(page.items, p.tokens)
    if (items !== page.items)
      page.items = settleTokens(reflow(page.items, items), p.tokens, true)
  }
}
export function read(owner: string, key: string) {
  const row = db
    .prepare('SELECT data FROM open_projects WHERE id=? AND owner=?')
    .get(key, owner)
  if (!row) throw new Issue('File not found.', 404)
  return upgradeVariables(tidyFile(JSON.parse(String(row.data)) as Project))
}
// Called inside the transaction that writes the first edit. A failed edit leaves the tab temporary.
export function commitBlank(owner: string, p: Project) {
  if (p.version !== 1) return
  const found = db.prepare('SELECT data,stamp FROM blank_files WHERE id=? AND owner=?').get(p.id, owner)
  if (!found) return
  db.prepare('INSERT INTO projects VALUES(?,?,1,?)').run(p.id, owner, String(found.data))
  db.prepare('INSERT INTO items SELECT * FROM blank_items WHERE file=?').run(p.id)
  db.prepare('INSERT INTO places VALUES(?,?)').run(p.id, Date.now())
  if (found.stamp) db.prepare('INSERT INTO dressed VALUES(?,?)').run(p.id, String(found.stamp))
  db.prepare('DELETE FROM blank_files WHERE id=?').run(p.id)
}
export function save(owner: string, p: Project, event: string) {
  commitBlank(owner, p)
  p.updated = Date.now()
  p.events = [{ text: event, at: p.updated }, ...p.events].slice(0, 500)
  const before = p.version++
  const data = JSON.stringify(p)
  if (data.length > 8e6)
    throw new Issue(
      'Project metadata limit reached. Export work before continuing.',
    )
  if (!before)
    db.prepare('INSERT INTO projects VALUES(?,?,?,?)').run(
      p.id,
      owner,
      p.version,
      data,
    )
  else if (
    !db
      .prepare(
        'UPDATE projects SET version=?,data=? WHERE id=? AND owner=? AND version=?',
      )
      .run(p.version, data, p.id, owner, before).changes
  )
    throw new Issue('A newer version is available. Reload before saving.', 409)
  return p
}
// Set by plan.ts, which knows who has how much.
let hasRoom = (_owner: string, _bytes: number) => {}
export const guard = (check: typeof hasRoom) => (hasRoom = check)
export const roomFor = (owner: string, bytes: number) => hasRoom(owner, bytes)
// The only way a picture gets in, so none is kept that there is no room for.
export function storePicture(owner: string, project: string, bytes: Uint8Array, hash = digest(bytes), key: string = id()) {
  hasRoom(owner, bytes.length)
  db.prepare('INSERT INTO files VALUES(?,?,?,?,?)').run(key, owner, project, hash, bytes)
  return key
}
// Local files may also have sidecar bytes from an older installation.

function bytesOf(folder: 'files' | 'comment_files' | 'own_fonts', row?: Record<string, unknown>) {
  if (!row) return
  if (row.bytes) return row.bytes as Uint8Array
  try {
    return readFileSync(join(root, folder, String(row.id))) as Uint8Array
  } catch {
    console.error('A picture is missing on this server:', folder, row.id)
  }
}
export const storedFile = (owner: string, file: string, project?: string) =>
  bytesOf(
    'files',
    project === undefined
      ? db.prepare('SELECT id,bytes FROM files WHERE owner=? AND id=?').get(owner, file)
      : db.prepare('SELECT id,bytes FROM files WHERE owner=? AND id=? AND project=?').get(owner, file, project),
  )
export const storedFont = (file: string) => bytesOf('own_fonts', db.prepare('SELECT id,bytes FROM own_fonts WHERE id=?').get(file))
export const storedAttachment = (owner: string, file: string) =>
  bytesOf('comment_files', db.prepare('SELECT id,bytes FROM comment_files WHERE owner=? AND id=?').get(owner, file))
export function board(name = 'Page 1'): Board {
  return { id: id(), name, items: [], x: 0, y: 0, zoom: 1 }
}
export function create(name: string, context: string): Project {
  return {
    id: id(),
    name,
    context,
    version: 0,
    updated: Date.now(),
    boards: [board()],
    tokens: [],
    assets: [],
    events: [],
    archived: false,
  }
}
// PNG stores its size at a fixed offset. Everything raster is saved as PNG.
function natural(bytes?: Uint8Array) {
  if (!bytes || bytes[0] !== 0x89 || bytes.length < 24)
    return { w: 316, h: 238 }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const w = view.getUint32(16),
    h = view.getUint32(20)
  const k = Math.min(1, 3000 / Math.max(w, h))
  return {
    w: Math.max(2, Math.round(w * k)),
    h: Math.max(2, Math.round(h * k)),
  }
}
export function revise(
  owner: string,
  p: Project,
  title: string,
  kind: Kind,
  body: string,
  source: string,
  options: {
    bytes?: Uint8Array
    asset?: Asset
    refs?: string[]
    boardId?: string
    newId?: string
  } = {},
) {
  const { bytes, asset, refs, boardId, newId } = options
  if (kind === 'Design tokens')
    try {
      tokens(body)
    } catch {
      throw new Issue('Invalid design token JSON.')
    }
  if (
    isImage(kind) !== Boolean(bytes) ||
    (!bytes && !body.trim()) ||
    body.length > 150000
  )
    throw new Issue('Invalid content or size.')
  if (newId && p.assets.some((a) => a.id === newId))
    throw new Issue('Asset already exists.', 409)
  const a: Asset = asset ?? {
    id: newId ?? id(),
    title,
    kind,
    deleted: false,
    tags: '',
    folder: '',
    versions: [],
  }
  const r: Revision = { id: id(), body, source, created: Date.now(), refs }
  if (bytes) {
    if (bytes[0] === 60) r.vector = true
    r.file = storePicture(owner, p.id, bytes)
  }
  a.versions.push(r)
  if (!asset) {
    p.assets.push(a)
    const b = p.boards.find((b) => b.id === boardId)
    if (b) {
      if (b.items.length >= maxLayers)
        throw new Issue('Canvas full. Create a new canvas.')
      const n = b.items.length
      b.items.push({
        id: id(),
        asset: a.id,
        x: Math.round((48 - b.x) / b.zoom) + (n % 2) * 352,
        y: Math.round((108 - b.y) / b.zoom) + Math.floor(n / 2) * 280,
        ...natural(bytes),
      })
    }
  }
  return a
}
