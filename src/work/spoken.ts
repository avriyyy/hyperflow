import type { Rules } from './kind'

// The rules of a project in the words an agent gets. It always says who wrote them.
export const spoken = (folder: string, r: Rules) =>
  `Rules of the project “${folder}”, ${r.by ? 'kept by the agent ' + r.by + ' with the permission of its owner' : 'written by its owner'}. Follow them in every file of this project:\n${r.text}`
