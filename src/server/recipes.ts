import type { Recipe } from '../work/recipes'
import { soundRecipe } from '../work/shapes'
import { limitsOf, room } from './plan'
import { db, Issue, transaction } from './store'

db.exec('CREATE TABLE IF NOT EXISTS recipes(owner TEXT,name TEXT,data TEXT,by TEXT,changed INTEGER,PRIMARY KEY(owner,name))')
const rows = db.prepare('SELECT data,by,changed FROM recipes WHERE owner=? ORDER BY changed DESC')
const one = db.prepare('SELECT data,by,changed FROM recipes WHERE owner=? AND name=?')
const made = (r: Record<string, unknown>): Recipe => ({ ...JSON.parse(String(r.data)), ...(r.by ? { by: String(r.by) } : {}), changed: Number(r.changed) })

export const recipesOf = (owner: string) => rows.all(owner).map(made)
export function recipeOf(owner: string, name: string) {
  const r = one.get(owner, name)
  return r && made(r)
}
// `was` is the name of the one that is replaced. An agent only replaces what an agent kept.
export function saveRecipe(owner: string, input: unknown, { by, was }: { by?: string; was?: string } = {}): Recipe {
  const v = soundRecipe(input),
    { name } = v
  return transaction(() => {
    const old = was ? recipeOf(owner, was) : undefined
    if (was && !old) throw new Issue('This recipe is gone. Save it as a new one.', 404)
    if (by && old && !old.by) throw new Issue('The user wrote this recipe. Save yours under another title and leave out replaces.', 403)
    if (name !== was && recipeOf(owner, name)) throw new Issue(by ? 'There is a recipe with this name. Pass its name as replaces to change it, or choose another title.' : 'You have a recipe with this name. Choose another title.')
    const most = limitsOf(owner).recipes
    if (!old && Number(db.prepare('SELECT count(*) n FROM recipes WHERE owner=?').get(owner)!.n) >= most) throw new Issue(`You have ${most} recipes, which is the most for one account. Delete one first.`, 402)
    const data = JSON.stringify(v)
    room(owner, data.length)
    if (was && was !== name) db.prepare('DELETE FROM recipes WHERE owner=? AND name=?').run(owner, was)
    db.prepare('INSERT INTO recipes VALUES(?,?,?,?,?) ON CONFLICT(owner,name) DO UPDATE SET data=excluded.data,by=excluded.by,changed=excluded.changed').run(owner, name, data, by ?? null, Date.now())
    return recipeOf(owner, name)!
  })
}
export function removeRecipe(owner: string, name: string) {
  if (!db.prepare('DELETE FROM recipes WHERE owner=? AND name=?').run(owner, name).changes) throw new Issue('This recipe is gone already.', 404)
}
