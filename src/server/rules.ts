import type { Rules } from '../work/kind'
import { soundRules } from '../work/shapes'
import type { Project } from '../studio/model'
import { db, Issue } from './store'
import { checkFolder } from './workspace'

// What the owner of a project wrote for every agent that works in it. Only the owner,
// or an agent the owner allowed, can write here. Nothing from a file ever gets in.
const get = db.prepare('SELECT text,agents,suggest,by,changed FROM rules WHERE owner=? AND org=? AND folder=?')
export function rulesOf(owner: string, org = '', folder = ''): Rules | undefined {
  const r = folder ? get.get(owner, org, folder) : undefined
  return r && { text: String(r.text), agents: !!r.agents, suggest: !!r.suggest, ...(r.by ? { by: String(r.by) } : {}), changed: Number(r.changed) }
}
export const rulesFor = (owner: string, p: Project) => rulesOf(owner, p.org || '', p.folder || '')
export function setRules(owner: string, org: string, folder: string, input: unknown, by?: string): Rules {
  if (!folder) throw new Issue('Drafts have no rules. Move the file to a project first.')
  checkFolder(owner, org, folder)
  const v = soundRules(input)
  // Turning a switch does not make the words of an agent those of the owner.
  const was = rulesOf(owner, org, folder)
  if (!by && was?.text === v.text) by = was.by
  db.prepare(
    'INSERT INTO rules VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner,org,folder) DO UPDATE SET text=excluded.text,agents=excluded.agents,suggest=excluded.suggest,by=excluded.by,changed=excluded.changed',
  ).run(owner, org, folder, v.text, +v.agents, +v.suggest, by ?? null, Date.now())
  return rulesOf(owner, org, folder)!
}
// For agents. They may only touch the words, and only where the owner said so.
export function rewriteRules(owner: string, org: string, folder: string, text: string, by: string) {
  const now = rulesOf(owner, org, folder)
  if (!now?.agents) throw new Issue('The owner has not allowed agents to change the rules of this project. Tell the user what you would write. They can add it on the page of the project, under Rules for agents.', 403)
  return setRules(owner, org, folder, { text, agents: true, suggest: now.suggest }, by)
}
export const mayRewrite = (owner: string) => !!db.prepare('SELECT 1 FROM rules WHERE owner=? AND agents=1 LIMIT 1').get(owner)
export { spoken } from '../work/spoken'
