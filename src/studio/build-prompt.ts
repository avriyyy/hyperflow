import type { Board, Placement, Project } from './model'

// What someone pastes into the agent on their own computer. The agent reads the
// design itself, so this only says which one and what to hold on to.
export function buildPrompt(p: Pick<Project, 'name'>, page: Pick<Board, 'id' | 'name'>, frames: Placement[]) {
  const list = [...frames].sort((a, b) => a.x - b.x || a.y - b.y)
  const called = list.map((i) => '- ' + (i.graphic?.name || 'Picture') + ', ' + Math.round(i.w) + 'x' + Math.round(i.h) + ', id ' + i.id)
  return [
    'Build ' + (list.length > 1 ? 'these designs' : 'this design') + ' from Hyperflow as code in this project.',
    '',
    'File: ' + p.name,
    'Page: ' + page.name + ', pageId ' + page.id,
    ...called,
    '',
    'Call get_build_context of the Hyperflow MCP with this pageId and ' + (list.length > 1 ? 'these ids' : 'this id') + ' first and follow its rules. Use its tokens by name, its text styles, icons and pictures exactly as they are, and do not make up your own.',
    'Keep to the framework and components this project already has. If it is empty, ask me whether I want plain HTML or React.',
    'When it runs, compare it with take_screenshot and repair what differs.',
  ].join('\n')
}
