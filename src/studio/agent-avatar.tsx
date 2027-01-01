import { useEffect, useState } from 'react'
import '../work/crew/crew.css'
import { Flowy } from '../work/crew/flowy'
import { moodOf, says, settled, untilMood } from '../work/crew/mood'
import type { AgentSignal } from './model'

const brands: [RegExp, string, string][] = [
  [/\bmuse(?:[ _-]?code)?\b/i, 'Muse Code', 'muse'],
  [/\bauggie\b|augment[ _-]?code/i, 'Auggie', 'auggie'],
  [/\bautohand\b/i, 'Autohand Code', 'autohand'],
  [/\bbob\b/i, 'IBM Bob', 'bob'],
  [/\bcortex\b/i, 'Cortex Code', 'cortex'],
  [/\bcorust\b/i, 'Corust Agent', 'corust'],
  [/\bcrow\b/i, 'Crow CLI', 'crow'],
  [/\bdeepagents\b/i, 'DeepAgents', 'deepagents'],
  [/\bdimcode\b/i, 'DimCode', 'dimcode'],
  [/\bdirac\b/i, 'Dirac', 'dirac'],
  [/\bdroid\b/i, 'Factory Droid', 'droid'],
  [/fast[ _-]?agent/i, 'Fast Agent', 'fastagent'],
  [/gitlab[ _-]?duo/i, 'GitLab Duo', 'gitlabduo'],
  [/\bglm\b/i, 'GLM Agent', 'glm'],
  [/\bharn\b/i, 'Harn', 'harn'],
  [/\bkimchi\b/i, 'Kimchi', 'kimchi'],
  [/\bminimax\b/i, 'MiniMax Code', 'minimax'],
  [/compass[ _-]?nova/i, 'Compass Nova', 'nova'],
  [/\bpi[ _-]?acp\b/i, 'Pi ACP', 'pi'],
  [/\bsigit\b/i, 'siGit Code', 'sigit'],
  [/\bstakpak\b/i, 'Stakpak', 'stakpak'],
  [/\bvt[ _-]?code\b/i, 'VT Code', 'vtcode'],
  [/codex/i, 'Codex', 'codex'],
  [/claude[ _-]?(code|cli)/i, 'Claude Code', 'claudecode'],
  [/open[ _-]?code/i, 'OpenCode', 'opencode'],
  [/claude|anthropic/i, 'Claude', 'claude'],
  [/gemini/i, 'Gemini', 'gemini'],
  [/cursor/i, 'Cursor', 'cursor'],
  [/copilot/i, 'Copilot', 'copilot'],
  [/deepseek/i, 'DeepSeek', 'deepseek'],
  [/grok/i, 'Grok', 'grok'],
  [/chatgpt|openai/i, 'OpenAI', 'openai'],
  [/visual studio code|vs ?code/i, 'VS Code', 'copilot'],
  [/windsurf|codeium/i, 'Windsurf', 'windsurf'],
  [/antigravity|\bagy\b/i, 'Antigravity', 'antigravity'],
  [/\bzed\b/i, 'Zed', 'zed'],
  [/\bcline\b/i, 'Cline', 'cline'],
  [/\broo\b|roo[ _-]?code/i, 'Roo Code', 'roocode'],
  [/\bkilo\b|kilo[ _-]?code/i, 'Kilo Code', 'kilocode'],
  [/\bkiro\b/i, 'Kiro', 'kiro'],
  [/\btrae\b/i, 'Trae', 'trae'],
  [/\bjunie\b|jetbrains/i, 'Junie', 'junie'],
  [/\bgoose\b/i, 'Goose', 'goose'],
  [/\bwarp\b/i, 'Warp', 'warp'],
  [/\bamp\b|ampcode/i, 'Amp', 'amp'],
  [/raycast/i, 'Raycast', 'raycast'],
  [/qwen/i, 'Qwen', 'qwen'],
  [/\bkimi\b/i, 'Kimi', 'kimi'],
  [/\bqoder\b/i, 'Qoder', 'qoder'],
  [/codebuddy/i, 'CodeBuddy', 'codebuddy'],
  [/\bdevin\b/i, 'Devin', 'devin'],
  [/replit/i, 'Replit', 'replit'],
  [/\bv0\b/i, 'v0', 'v0'],
  [/lovable/i, 'Lovable', 'lovable'],
  [/\bmanus\b/i, 'Manus', 'manus'],
  [/perplexity/i, 'Perplexity', 'perplexity'],
  [/mistral|le chat|\bvibe\b/i, 'Mistral', 'mistral'],
  [/openhands/i, 'OpenHands', 'openhands'],
  [/openclaw/i, 'OpenClaw', 'openclaw'],
  [/\bhermes\b/i, 'Hermes', 'hermesagent'],
  [/lm[ _-]?studio/i, 'LM Studio', 'lmstudio'],
  [/cherry[ _-]?studio/i, 'Cherry Studio', 'cherrystudio'],
  [/\bn8n\b/i, 'n8n', 'n8n'],
]
export const brandOf = (name = '') => brands.find(([pattern]) => pattern.test(name))
// Whoever it is, it is Flowy in the color of its cursor. The title tells the program.
export function AgentAvatar({
  agent,
  page = false,
}: {
  agent: AgentSignal
  page?: boolean
}) {
  const brand =
    brandOf(agent.client) ?? brandOf(agent.name)
  const Tag = page ? 'i' : 'span'
  return (
    <Tag
      data-agent={agent.id}
      className={page ? 'agent-avatar' : 'agent-avatar face'}
      title={[agent.name, brand?.[1], agent.action].filter(Boolean).join(' · ')}
      style={{ color: agent.color }}
    >
      <span className="agent-glyph" role="img" aria-label={brand?.[1] ?? 'MCP agent'}>
        <Flowy mood={useMood(agent) ?? 'hello'} size={page ? 16 : 20} ink={agent.color} />
      </span>
    </Tag>
  )
}
// Moods end by themselves, also when no news comes.
function useMood(agent: AgentSignal) {
  const [, look] = useState(0)
  const mood = moodOf(agent, 'design')
  useEffect(() => {
    const wait = untilMood(agent)
    if (!wait) return
    const timer = setTimeout(() => look((n) => n + 1), wait + 50)
    return () => clearTimeout(timer)
  })
  return mood
}
// What it does on the canvas and the way to go along, as in every other editor.
export function AgentChip({ agent, follows, follow }: { agent: AgentSignal; follows: boolean; follow(on: boolean): void }) {
  const mood = useMood(agent)
  if (!follows && (!mood || settled(mood))) return null
  return (
    <div className="crew-chip d-chip" role="status">
      <i>
        <Flowy mood={mood ?? 'wait'} size={22} ink={agent.color} />
      </i>
      <span>{mood ? says[mood] : 'Waiting'}</span>
      <button type="button" title={follows ? 'Stop following (Esc)' : undefined} onClick={() => follow(!follows)}>
        {follows ? 'Stop following' : 'Follow'}
      </button>
    </div>
  )
}
