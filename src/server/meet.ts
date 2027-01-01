import type { Asset, Board, Placement, Project } from '../studio/model'
import { related } from '../studio/gestures'
import { create, db, id, save, storePicture, transaction } from './store'
import file from './meet/file.json'
import ribbon from './meet/ribbon.png?inline'

// The file every new account starts with: one frame that says what there is to
// do, made of layers like any other. It was drawn on the canvas and is kept as
// it was saved, with short ids that each copy swaps for its own.
const template = JSON.stringify(file)
const picture = Buffer.from(ribbon.slice(ribbon.indexOf(',') + 1), 'base64')
type Template = {
  greeting: string
  page: Omit<Board, 'items'>
  items: Placement[]
  assets: Asset[]
  files: { id: string; svg?: string }[]
}
function meet(owner: string) {
  const ids = new Map<string, string>()
  const { greeting, page, items, assets, files } = JSON.parse(
    template.replace(/"#(\d{1,3})"/g, (_, n) => {
      if (!ids.has(n)) ids.set(n, id())
      return '"' + ids.get(n) + '"'
    }),
  ) as Template
  const p = create('Meet Hyperflow', '')
  const now = Date.now()
  p.boards = [{ ...page, items }]
  p.assets = assets.map((a) => ({ ...a, versions: a.versions.map((v) => ({ ...v, created: now })) }))
  p.greeting = greeting
  for (const f of files) {
    const bytes = f.svg ? Buffer.from(f.svg) : picture
    storePicture(owner, p.id, bytes, undefined, f.id)
  }
  return save(owner, p, 'File created')
}
const empty = (owner: string) => !db.prepare('SELECT 1 FROM projects WHERE owner=? LIMIT 1').get(owner)

// Someone who threw everything away does not need to be greeted again.
export const firstFile = (owner: string): Project | undefined =>
  transaction(() => (empty(owner) ? meet(owner) : undefined))

// What people and agents made here themselves.
export function ownWork(p: Project, page: Board): Board {
  if (!p.greeting || !page.items.some((i) => i.id === p.greeting)) return page
  const greeting = new Set(related(page.items, [p.greeting]).map((i) => i.id))
  return { ...page, items: page.items.filter((i) => !greeting.has(i.id)) }
}
