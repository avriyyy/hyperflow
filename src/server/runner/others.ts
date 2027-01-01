import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { acp } from './acp'
import { onGitHub, onNpm } from './driver'
import { ask } from './program'

// https://opencode.ai/docs/acp
export const opencode = acp(
  {
    name: 'OpenCode',
    command: 'opencode',
    app: 'opencode',
    get: 'https://opencode.ai/docs',
    newest: onGitHub('anomalyco/opencode'),
    update: ['upgrade'],
    signIn: 'opencode auth login',
    home: 'XDG_DATA_HOME',
    async models(place) {
      const list = (await ask(place, ['models'], 15_000)).match(/^[\w.-]+\/\S+$/gm) ?? []
      return { models: list.map((id) => ({ id, name: id.slice(id.indexOf('/') + 1), about: id.slice(0, id.indexOf('/')), efforts: [] })) }
    },
  },
  {
    args: ['acp'],
    env: () => ({
      OPENCODE_CONFIG_PROJECT_DISABLE: 'true',
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        permissions: [
          { action: '*', resource: '*', effect: 'deny' },
          { action: 'hyperflow_*', resource: '*', effect: 'allow' },
        ],
      }),
    }),
  },
)
// https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/acp-mode.md
export const gemini = acp(
  {
    name: 'Gemini CLI',
    command: 'gemini',
    app: 'gemini-cli',
    get: 'https://geminicli.com/docs/get-started/installation',
    newest: onNpm('@google/gemini-cli'),
    signIn: 'gemini',
    home: 'GEMINI_CLI_HOME',
    // Its own names for the newest of each kind.
    models: async () => ({ models: ['auto', 'pro', 'flash', 'flash-lite'].map((id) => ({ id, name: 'Gemini ' + id[0].toUpperCase() + id.slice(1).replace('-l', ' L'), efforts: [] })) }),
  },
  {
    args: ['--acp'],
    env(turn) {
      const rules = join(turn.cwd, 'gemini-settings.json')
      writeFileSync(rules, JSON.stringify({ tools: { core: [] }, mcp: { allowed: ['hyperflow'] } }), { mode: 0o600 })
      return { GEMINI_CLI_SYSTEM_SETTINGS_PATH: rules, GEMINI_CLI_TRUST_WORKSPACE: 'true' }
    },
  },
)
// More that speak the protocol, with the words that start it from the registry of the protocol:
// https://github.com/agentclientprotocol/registry. They show by themselves on a computer that has them.
const guest = (command: string, name: string, args: string, get: string, npm?: string, login = command, probe?: string[]) =>
  acp({ name, command, app: name, get, guest: true, newest: npm ? onNpm(npm) : undefined, signIn: login, models: async () => ({ models: [] }) }, { args: args.split(' ').filter(Boolean), probe })
export const guests = {
  antigravity: guest('agy', 'Google Antigravity', 'acp --process-per-session', 'https://antigravity.google/docs/ide/extensions', undefined, 'agy login'),
  amp: guest('amp-acp', 'Amp', '', 'https://github.com/tao12345666333/amp-acp'),
  autohand: guest('autohand', 'Autohand Code', '--acp', 'https://github.com/autohandai/code-cli/blob/main/docs/guides/ACP.md'),
  bob: guest('bob', 'IBM Bob', 'acp', 'https://bob.ibm.com'),
  codebuddy: guest('codebuddy', 'CodeBuddy', '--acp', 'https://www.codebuddy.cn/cli/'),
  cortex: guest('cortex', 'Cortex Code', 'acp serve', 'https://docs.snowflake.com/en/user-guide/cortex-code/cortex-code'),
  corust: guest('corust-agent-acp', 'Corust Agent', '', 'https://corust.ai/'),
  crow: guest('crow-cli', 'Crow CLI', 'acp', 'https://crow-ai.dev'),
  deepagents: guest('deepagents-acp', 'DeepAgents', '', 'https://docs.langchain.com/oss/javascript/deepagents/overview'),
  dimcode: guest('dimcode', 'DimCode', 'acp', 'https://dimagent.cn/'),
  dirac: guest('dirac', 'Dirac', '--acp', 'https://dirac.run'),
  droid: guest('droid', 'Factory Droid', 'exec --output-format acp-daemon', 'https://factory.ai/product/cli'),
  fastagent: guest('fast-agent-acp', 'Fast Agent', '-x', 'https://fast-agent.ai'),
  gitlabduo: guest('duo', 'GitLab Duo', 'acp', 'https://docs.gitlab.com/user/gitlab_duo_cli/use/#use-the-gitlab-duo-cli-in-an-acp-client'),
  glm: guest('glm-acp-agent', 'GLM Agent', '', 'https://github.com/stefandevo/glm-acp-agent'),
  harn: guest('harn', 'Harn', 'serve acp', 'https://harnlang.com'),
  kimchi: guest('kimchi', 'Kimchi', '--mode acp', 'https://kimchi.dev'),
  minimax: guest('code-acp', 'MiniMax Code', 'acp', 'https://agent.minimax.io'),
  nova: guest('nova', 'Compass Nova', 'acp', 'https://www.compassap.ai/portfolio/nova.html'),
  pi: guest('pi-acp', 'Pi ACP', '', 'https://github.com/svkozak/pi-acp'),
  qoder: guest('qodercli', 'Qoder', '--acp', 'https://qoder.com'),
  sigit: guest('sigit', 'siGit Code', '', 'https://github.com/getsigit/sigit'),
  stakpak: guest('stakpak', 'Stakpak', 'acp', 'https://stakpak.dev'),
  vtcode: guest('vtcode', 'VT Code', 'acp', 'https://github.com/vinhnx/VTCode/blob/main/docs/guides/zed-acp.md'),
  // Muse starts attached MCP servers only in a trusted session. The runner uses
  // Hyperflow's internal working folder, with shell and file writes disabled.
  muse: guest('muse', 'Muse Code', 'acp --trust-workspace --disable-shell --disable-write', 'https://dev.meta.ai/docs/muse-code', undefined, 'muse login', ['acp', '--no-session-log']),
  copilot: guest('copilot', 'GitHub Copilot', '--acp', 'https://github.com/features/copilot/cli/', '@github/copilot'),
  cursor: guest('cursor-agent', 'Cursor', 'acp', 'https://cursor.com/docs/cli/acp', undefined, 'cursor-agent login'),
  qwen: guest('qwen', 'Qwen Code', '--acp', 'https://qwenlm.github.io/qwen-code-docs/en/users/overview', '@qwen-code/qwen-code'),
  goose: guest('goose', 'Goose', 'acp', 'https://block.github.io/goose/', undefined, 'goose configure'),
  kimi: guest('kimi', 'Kimi Code', 'acp', 'https://moonshotai.github.io/kimi-code/', '@moonshot-ai/kimi-code'),
  cline: guest('cline', 'Cline', '--acp', 'https://cline.bot/cli', 'cline'),
  kilo: guest('kilo', 'Kilo Code', 'acp', 'https://kilo.ai/', '@kilocode/cli'),
  kiro: guest('kiro-cli', 'Kiro', 'acp', 'https://kiro.dev/docs/cli/acp/', undefined, 'kiro-cli login'),
  auggie: guest('auggie', 'Auggie', '--acp', 'https://www.augmentcode.com/', '@augmentcode/auggie'),
  vibe: guest('vibe-acp', 'Mistral Vibe', '', 'https://mistral.ai/products/vibe'),
  junie: guest('junie', 'Junie', '--acp=true', 'https://junie.jetbrains.com'),
  devin: guest('devin', 'Devin', 'acp', 'https://docs.devin.ai/cli'),
  grok: guest('grok', 'Grok', 'agent stdio', 'https://x.ai/cli', '@xai-official/grok'),
}
// Any other program that speaks the protocol. The person says how it starts.
export const other = acp({ name: 'Another agent', command: '', app: 'agent', get: 'https://agentclientprotocol.com/overview/agents', signIn: 'the sign-in of this agent', models: async () => ({ models: [] }) }, { args: [] })
