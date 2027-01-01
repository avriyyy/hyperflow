// The agents most people know, in their own colours.
export const agents: [string, string][] = [
  ['Claude Code', 'claudecode'],
  ['Codex', 'codex'],
  ['Cursor', 'cursor'],
  ['Gemini', 'gemini'],
  ['Antigravity', 'antigravity'],
  ['OpenCode', 'opencode'],
  ['Windsurf', 'windsurf'],
]
export const AgentLogo = ({ file, name = '' }: { file: string; name?: string }) => (
  <img src={'/agents/color/' + file + '.svg'} alt={name} width={24} height={24} />
)
