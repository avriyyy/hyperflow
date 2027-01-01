import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { amount, plans, type Limits } from '../work/plan'
import { alone } from './here'
import { db, guard, Issue, root, transaction } from './store'

db.exec(`
CREATE TABLE IF NOT EXISTS weights(id TEXT PRIMARY KEY,owner TEXT,bytes INTEGER);
CREATE INDEX IF NOT EXISTS weights_of ON weights(owner);
CREATE TRIGGER IF NOT EXISTS weigh_file AFTER INSERT ON files WHEN new.bytes IS NOT NULL BEGIN
 INSERT OR REPLACE INTO weights VALUES(new.id,new.owner,length(new.bytes));
END;
CREATE TRIGGER IF NOT EXISTS weigh_paper AFTER INSERT ON comment_files WHEN new.bytes IS NOT NULL BEGIN
 INSERT OR REPLACE INTO weights VALUES(new.id,new.owner,length(new.bytes));
END;
CREATE TRIGGER IF NOT EXISTS weigh_font AFTER INSERT ON own_fonts WHEN new.bytes IS NOT NULL BEGIN
 INSERT OR REPLACE INTO weights VALUES(new.id,new.owner,length(new.bytes));
END;
CREATE TRIGGER IF NOT EXISTS lift_font AFTER DELETE ON own_fonts BEGIN DELETE FROM weights WHERE id=old.id; END;
CREATE TRIGGER IF NOT EXISTS lift_file AFTER DELETE ON files BEGIN DELETE FROM weights WHERE id=old.id; END;
CREATE TRIGGER IF NOT EXISTS lift_paper AFTER DELETE ON comment_files BEGIN DELETE FROM weights WHERE id=old.id; END;
`)
// Pictures from before there were weights. Their bytes can be in the folder already.
for (const t of ['files', 'comment_files']) {
  const old = db.prepare(`SELECT id,owner,length(bytes) n FROM ${t} WHERE id NOT IN (SELECT id FROM weights)`).all()
  for (const r of old) {
    const path = join(root, t, String(r.id))
    const n = r.n ?? (existsSync(path) ? statSync(path).size : 0)
    db.prepare('INSERT OR IGNORE INTO weights VALUES(?,?,?)').run(r.id, r.owner, n)
  }
}

export const limitsOf = (_owner: string): Limits => plans.local
const pictures = db.prepare('SELECT coalesce(sum(bytes),0) n FROM weights WHERE owner=?')
// Made on first use, because work.ts makes its table after this file is read.
let texts: ReturnType<typeof db.prepare> | undefined
const sumTexts = `SELECT (SELECT coalesce(sum(octet_length(data)),0) FROM projects WHERE owner=?1)
 + (SELECT coalesce(sum(octet_length(data)),0) FROM templates WHERE owner=?1)
 + (SELECT coalesce(sum(octet_length(i.data)),0) FROM items i JOIN projects p ON p.id=i.file WHERE p.owner=?1) n`
// Texts are small and many, so they are added up now and then. Pictures always.
const sums = new Map<string, { at: number; n: number }>()
export function used(owner: string) {
  let sum = sums.get(owner)
  if (!sum || Date.now() - sum.at > 60_000) {
    if (sums.size > 2000) sums.clear()
    texts ??= db.prepare(sumTexts)
    sums.set(owner, (sum = { at: Date.now(), n: Number(texts.get(owner)!.n) }))
  }
  return sum.n + Number(pictures.get(owner)!.n)
}
// Before anything is added. Inside the transaction that adds it, so that two
// uploads at the same moment cannot both take the last place.
export function room(owner: string, bytes: number) {
  const has = limitsOf(owner)
  if (bytes > has.upload) throw new Issue(`This is ${amount(bytes)}. One upload can have ${amount(has.upload)}.`, 413)
  if (used(owner) + bytes > has.room)
    throw new Issue(`Your ${amount(has.room)} are full. Delete files you no longer need, then empty the trash. Reading and exporting still work.`, 402)
}
guard((owner, bytes) => room(owner, bytes))
export const anotherFile = (owner:string) => room(owner, 0)
// Text that grows. Taking away and small changes always work.
export const growing = (owner: string, bytes: number) => bytes > 2000 && room(owner, 0)
export const forget = (owner: string) => void sums.delete(owner)

// Prevent runaway agent loops from overwhelming the local engine.
type What = 'calls' | 'drawings' | 'searches'
const buckets = new Map<string, { left: number; at: number }>()
export function spend(owner: string, what: What) {
  const most = limitsOf(owner)[what],
    key = owner + '\n' + what,
    now = Date.now()
  let b = buckets.get(key)
  if (!b) {
    if (buckets.size > 5000) buckets.clear()
    buckets.set(key, (b = { left: most, at: now }))
  }
  b.left = Math.min(most, b.left + ((now - b.at) / 60_000) * most)
  b.at = now
  if (b.left < 1) throw new Issue(`This is faster than the server can follow. Wait ${Math.ceil(((1 - b.left) / most) * 60)} seconds, then go on.`, 429)
  b.left--
}
