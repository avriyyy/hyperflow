import type { Board, Project } from './model'
import { applyTokens, mergeTokens, settleTokens } from './tokens'

const same = (x: unknown, y: unknown) => x === y || JSON.stringify(x) === JSON.stringify(y)

export function layoutChanges(base: Board, next: Board) {
  const old = new Map(base.items.map((i) => [i.id, i]))
  const ids = new Set(next.items.map((i) => i.id))
  // Without an order the server leaves what it has in place and adds the rest.
  const plain = [...base.items.filter((i) => ids.has(i.id)), ...next.items.filter((i) => !old.has(i.id))]
  const reordered = next.items.some((i, k) => plain[k].id !== i.id)
  const items = next.items.filter((i) => !same(i, old.get(i.id)))
  const variables = !same(base.tokens, next.tokens) || !same(base.themes, next.themes)
  return {
    board: {
      ...next, items,
      tokens: variables ? next.tokens : undefined,
      themes: variables ? next.themes : undefined,
    },
    patch: { removed: [...old.keys()].filter((id) => !ids.has(id)), order: reordered ? next.items.map((i) => i.id) : undefined },
  }
}

type Saved = Pick<Project, 'updated' | 'version'> & { board: Board; event: Project['events'][number] }
export function acknowledge(base: Project, sent: Board, reply: Project | Saved): Project {
  // Changes that propagate to other pages return the full project.
  if ('boards' in reply) return reply
  const { board, updated, version, event } = reply
  const changed = new Map(board.items.map((i) => [i.id, i]))
  const items = sent.items.map((i) => changed.get(i.id) ?? i)
  return {
    ...base, updated, version, events: [event, ...base.events].slice(0, 500),
    boards: base.boards.map((b) => b.id === sent.id ? { ...board, items } : b),
  }
}

// MCP appends layers or changes them in place. Preserve the user's ordering,
// and refuse to guess when both parties edited the same layer.
export function mergeCanvas(
  base: Board,
  local: Board,
  remote: Board,
): Board | null {
  const { items: before, tokens: known, ...a } = base
  const { items: after, tokens: current, ...b } = remote
  if (!same(a, b) || before.some((i, n) => after[n]?.id !== i.id)) return null
  const renewed = !same(known, current)
  const merged = renewed ? mergeTokens(known, local.tokens, current) : undefined
  if (merged === null) return null
  const replacements = new Map<string, Board['items'][number]>()
  const byId = new Map(local.items.map((i) => [i.id, i]))
  for (const [index, i] of before.entries()) {
    const latest = after[index]
    if (same(i, latest)) continue
    // Only a variable moved this layer, so it can be replayed on local edits.
    if (renewed && same(applyTokens([i], current)[0], latest)) continue
    if (
      !same(
        i,
        byId.get(i.id),
      )
    )
      return null
    replacements.set(i.id, latest)
  }
  const appended = after.slice(before.length)
  const added = new Set(appended.map((i) => i.id))
  if (
    appended.some(
      (i) =>
        i.parentFrame &&
        !added.has(i.parentFrame) && !byId.has(i.parentFrame),
    )
  )
    return null
  const items = [
    ...local.items.map((i) => replacements.get(i.id) ?? i),
    ...appended,
  ]
  if (!merged) return { ...local, items }
  return {
    ...local,
    items: settleTokens(applyTokens(items, merged), merged),
    tokens: merged,
  }
}

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
// What only one side changed is taken from that side. Where both changed the
// same thing the person wins, because they are looking at it.
export function settle(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (same(mine, base) || same(mine, theirs)) return theirs
  if (same(theirs, base)) return mine
  if (!plain(mine) || !plain(theirs)) return mine
  const from = plain(base) ? base : {}
  const out: Record<string, unknown> = {}
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const v = settle(from[k], mine[k], theirs[k])
    if (v !== undefined) out[k] = v
  }
  return out
}
// Two people, or a person and an agent, changed the same layers. This always
// finds a result, so nobody is left with work that cannot be saved.
export function reconcile(base: Board, local: Board, remote: Board): { board: Board; both: number; gone: number } {
  const find = (b: Board) => new Map(b.items.map((i) => [i.id, i]))
  const [old, mine, theirs] = [find(base), find(local), find(remote)]
  let both = 0,
    gone = 0
  const kept = new Map<string, Board['items'][number]>()
  for (const id of new Set([...theirs.keys(), ...mine.keys()])) {
    const [a, b, c] = [old.get(id), mine.get(id), theirs.get(id)]
    // Deleted by one of them is deleted.
    if (a && (!b || !c)) {
      if (b && !same(a, b)) gone++
      continue
    }
    if (a && b && c && !same(a, b) && !same(a, c) && !same(b, c)) both++
    kept.set(id, (b && c ? settle(a, b, c) : (b ?? c)) as Board['items'][number])
  }
  const order = (b: Board, ids: Map<string, unknown>) => b.items.map((i) => i.id).filter((id) => ids.has(id))
  const moved = !same(order(base, mine), order(local, old))
  const [first, second] = moved ? [local, remote] : [remote, local]
  const ids = order(first, kept)
  // What only the other one has goes behind the layer it stood behind there.
  const rest = order(second, kept)
  const ordered = new Set(ids)
  rest.forEach((id, k) => {
    if (!ordered.has(id)) ids.splice(ids.indexOf(rest[k - 1]) + 1, 0, id)
  })
  const items = ids.map((id) => {
    const i = kept.get(id)!
    const seen = new Set([id])
    for (let up = i.parentFrame; up; up = kept.get(up)?.parentFrame) {
      if (kept.has(up) && !seen.has(up)) {
        seen.add(up)
        continue
      }
      // Its frame is gone, or both moved frames into each other.
      const other = theirs.get(id)?.parentFrame
      return { ...i, parentFrame: seen.has(up) && other !== i.parentFrame ? other : undefined }
    }
    return i
  })
  const { items: _a, tokens: known, ...was } = base
  const { items: _b, tokens: own, ...here } = local
  const { items: _c, tokens: latest, ...there } = remote
  const board = { ...(settle(was, here, there) as Omit<Board, 'items'>), items }
  if (known === undefined && own === undefined && latest === undefined) return { board, both, gone }
  const tokens =
    mergeTokens(known, own, latest) ??
    mergeTokens(known, own?.filter((t) => !known?.some((k) => k.id === t.id)).concat(known ?? []), latest) ??
    latest ??
    []
  return { board: { ...board, items: settleTokens(applyTokens(items, tokens), tokens), tokens }, both, gone }
}
