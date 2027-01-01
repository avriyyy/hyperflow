import type { Project } from '../studio/model'
import { firstFile } from './meet'
import { db, read } from './store'
import { createFile } from './workspace'

export function homeFile(owner: string) {
  const row = db
    .prepare(
      "SELECT id FROM projects WHERE owner=? AND coalesce(json_extract(data,'$.archived'),0)=0 ORDER BY json_extract(data,'$.updated') DESC LIMIT 1",
    )
    .get(owner)
  return row
    ? String(row.id)
    : (firstFile(owner) ?? createFile(owner, { name: 'Untitled' }, 'File created')).id
}

// The grant behind a key or an access token.
// Keys of agents this app started itself. They end with their task and are written down nowhere.
export const keys = new Map<string, { grant: string; task: string; look?: boolean }>()
export function grantOf(hash: string) {
  const now = Date.now()
  const own = keys.get(hash)
  if (own) {
    const grant = db.prepare('SELECT * FROM grants WHERE id=? AND revoked=0').get(own.grant)
    return grant ? { ...grant, task: own.task, look: own.look } as Record<string, unknown> : undefined
  }
  const grant = db.prepare("SELECT * FROM grants WHERE hash=? AND revoked=0 AND expires>?").get(hash, now)
  if (grant && now - Number(grant.used ?? 0) > 60000)
    db.prepare('UPDATE grants SET used=? WHERE id=?').run(now, grant.id)
  return grant
}
// A key for every file outlives the one it started in.
export function homeOfGrant(grant: Record<string, unknown>): Project {
  const owner = String(grant.owner)
  const all = Number(grant.writeAccess) & 8
  const p = all && !db.prepare('SELECT 1 FROM projects WHERE id=?').get(String(grant.project)) ? undefined : read(owner, String(grant.project))
  if (p && (!p.archived || !all)) return p
  const next = homeFile(owner)
  db.prepare('UPDATE grants SET project=? WHERE id=?').run(next, String(grant.id))
  grant.project = next
  return read(owner, next)
}
