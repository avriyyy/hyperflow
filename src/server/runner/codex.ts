import type { ChildProcess } from 'node:child_process'
import { tmpdir } from 'node:os'
import type { Trouble } from '../../work/task'
import { onNpm, signIn, tail, type Driver, type Model } from './driver'
import { end, lines, start } from './program'

// https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md
type Params = Record<string, any>
function talk(child: ChildProcess, hear: (method: string, params: Params) => void) {
  let n = 0
  const open = new Map<number, { done(v: any): void; fail(e: Error): void }>()
  const send = (v: object) => child.stdin!.writable && child.stdin!.write(JSON.stringify(v) + '\n')
  child.stdin!.on('error', () => {})
  lines(child.stdout!, (v) => {
    if (v.method && v.id !== undefined)
      // Nothing it would have to ask for is open to it.
      send({ id: v.id, ...(v.method === 'mcpServer/elicitation/request' ? { result: { action: 'decline', content: null } } : { error: { code: -32601, message: 'Not available here.' } }) })
    else if (v.method) hear(v.method, v.params ?? {})
    else {
      const w = open.get(v.id)
      open.delete(v.id)
      if (v.error) w?.fail(Error(v.error.message ?? 'Codex refused.'))
      else w?.done(v.result)
    }
  })
  child.once('close', () => open.forEach((w) => w.fail(Error('Codex stopped.'))))
  const ask = (method: string, params: object) =>
    new Promise<any>((done, fail) => {
      open.set(++n, { done, fail })
      send({ method, id: n, params })
    })
  return {
    ask,
    async hello() {
      await ask('initialize', { clientInfo: { name: 'hyperflow', title: 'Hyperflow', version: '1.0.0' }, capabilities: { experimentalApi: true, requestAttestation: false } })
      send({ method: 'initialized' })
    },
  }
}
const planOf = (v?: string) => v && 'ChatGPT ' + v[0].toUpperCase() + v.slice(1)
export const codex: Driver = {
  name: 'Codex',
  command: 'codex',
  app: 'codex',
  get: 'https://developers.openai.com/codex/cli',
  newest: onNpm('@openai/codex'),
  update: ['update'],
  login: ['login'],
  signIn: 'codex login',
  home: 'CODEX_HOME',
  async models({ program, env }) {
    const child = await start(program, ['app-server'], tmpdir(), env)
    const late = setTimeout(() => end(child), 12_000)
    child.once('error', () => {})
    child.stderr!.resume()
    try {
      const line = talk(child, () => {})
      await line.hello()
      const [who, list] = await Promise.all([line.ask('account/read', {}), line.ask('model/list', {})])
      const models: Model[] = list.data
        .filter((m: Params) => !m.hidden)
        .map((m: Params) => ({ id: m.id, name: m.displayName, about: m.description, efforts: m.supportedReasoningEfforts.map((e: Params) => e.reasoningEffort), effort: m.defaultReasoningEffort, first: m.isDefault }))
        .sort((a: Params, b: Params) => Number(b.first) - Number(a.first))
        .map(({ first: _, ...m }: Params) => m)
      return { models, signedIn: !!who.account || !who.requiresOpenaiAuth, account: who.account?.type === 'apiKey' ? 'API key' : planOf(who.account?.planType) }
    } finally {
      clearTimeout(late)
      end(child)
    }
  },
  async begin(turn, ear) {
    const child = await start(
      turn.program,
      [
        'app-server',
        // Values that are no TOML are taken as they are, so nothing here needs quotes.
        '-c', 'mcp_servers.hyperflow.url=' + turn.url,
        '-c', 'mcp_servers.hyperflow.bearer_token_env_var=HYPERFLOW_KEY',
        '-c', 'mcp_servers.hyperflow.default_tools_approval_mode=approve',
        '-c', 'mcp_servers.hyperflow.tool_timeout_sec=120',
        // Only what Hyperflow gives it: no shell, no web, and none of what is installed for other work.
        '-c', 'features.shell_tool=false',
        '-c', 'features.plugins=false',
        '-c', 'features.apps=false',
        '-c', 'web_search=disabled',
        '-c', 'model_reasoning_summary=auto',
      ],
      turn.cwd,
      { ...turn.env, HYPERFLOW_KEY: turn.key },
    )
    let over = false,
      complaint = '',
      thread = '',
      now = ''
    const done = (trouble?: Trouble) => {
      if (over) return
      over = true
      ear.end(trouble)
      end(child)
    }
    const wrong = (e?: Params | null): Trouble => {
      const why = typeof e?.codexErrorInfo === 'string' ? e.codexErrorInfo : ''
      if (why === 'unauthorized') return signIn('Codex', 'codex login')
      if (/limit/i.test(why)) return { why: 'limit', say: String(e!.message).slice(0, 300) }
      return { why: 'broken', say: String(e?.message ?? 'Codex stopped without a reason.').slice(0, 300) }
    }
    const thoughts = new Map<string, string>()
    const line = talk(child, (method, p) => {
      if (p.threadId && thread && p.threadId !== thread) return
      if (method === 'turn/started') now = p.turn.id
      if (method === 'item/agentMessage/delta') ear.add('text', p.itemId, p.delta)
      if (method === 'item/reasoning/summaryPartAdded' && p.summaryIndex) ear.add('thinking', p.itemId, '\n\n')
      if (method === 'item/reasoning/summaryTextDelta') {
        thoughts.set(p.itemId, (thoughts.get(p.itemId) ?? '') + p.delta)
        ear.add('thinking', p.itemId, p.delta)
      }
      if (method === 'item/completed' && p.item.type === 'agentMessage') ear.over('text', p.item.id, p.item.text)
      if (method === 'item/completed' && p.item.type === 'reasoning') ear.over('thinking', p.item.id, p.item.summary?.join('\n\n') || (thoughts.get(p.item.id) ?? ''))
      if (method === 'error' && !p.willRetry) done(wrong(p.error))
      if (method === 'turn/completed') done(p.turn.status === 'completed' ? undefined : p.turn.status === 'interrupted' ? { why: 'broken', say: 'Codex was interrupted.' } : wrong(p.turn.error))
    })
    child.stderr!.setEncoding('utf8').on('data', (s: string) => (complaint = (complaint + s).slice(-4000)))
    child.once('error', (e) => done({ why: 'broken', say: 'Codex did not start: ' + e.message }))
    child.once('close', () => done({ why: 'broken', say: tail(complaint) || 'Codex stopped in the middle.' }))
    void (async () => {
      await line.hello()
      const who = await line.ask('account/read', {})
      if (!who.account && who.requiresOpenaiAuth) return done(signIn('Codex', 'codex login'))
      // Servers the person uses elsewhere are not started for this.
      const { config } = await line.ask('config/read', { excludeOrigins: true })
      const others = Object.keys(config.mcp_servers ?? {}).filter((k) => k !== 'hyperflow')
      const settings = {
        cwd: turn.cwd,
        model: turn.model || null,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        developerInstructions: turn.system,
        config: Object.fromEntries(others.map((k) => ['mcp_servers.' + k + '.enabled', false])),
      }
      const at = turn.session ? await line.ask('thread/resume', { threadId: turn.session, excludeTurns: true, ...settings }) : await line.ask('thread/start', settings)
      thread = at.thread.id
      ear.session(thread)
      const { turn: t } = await line.ask('turn/start', { threadId: thread, input: [{ type: 'text', text: turn.prompt, text_elements: [] }], effort: turn.effort || null })
      now = t.id
    })().catch((e: Error) => done({ why: 'broken', say: tail(complaint) || e.message }))
    return () => {
      over = true
      // It writes down what it has, so the next message can go on from there.
      if (now) void line.ask('turn/interrupt', { threadId: thread, turnId: now }).catch(() => {})
      setTimeout(() => end(child), now ? 1500 : 0).unref()
    }
  },
}
