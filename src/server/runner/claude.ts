import { readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Driver } from './driver'
import { onNpm, signIn, tail } from './driver'
import { end, lines, start } from './program'
import type { Trouble } from '../../work/task'

// https://code.claude.com/docs/en/headless
const efforts = ['low', 'medium', 'high', 'xhigh', 'max']
// How much a model thinks when nobody says it: as set by the person, or as the model comes.
// https://code.claude.com/docs/en/model-config#adjust-effort-level
function thinks(model: string, can: string[], env: Record<string, string>) {
  let set: { effortLevel?: string; modelSettings?: Record<string, { effortLevel?: string }> } = {}
  try {
    set = JSON.parse(readFileSync(join(env.CLAUDE_CONFIG_DIR ?? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'settings.json'), 'utf8'))
  } catch {
    // Nothing set.
  }
  const [, name, big, small] = /(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model) ?? [],
    version = Number(big) + Number(small ?? 0) / 10
  const newer = version >= (name === 'fable' ? 5.2 : 5.5)
  const own = Object.entries(set.modelSettings ?? {}).find(([k]) => model.startsWith(k))?.[1].effortLevel
  const level = env.CLAUDE_CODE_EFFORT_LEVEL ?? process.env.CLAUDE_CODE_EFFORT_LEVEL ?? own ?? (newer ? undefined : set.effortLevel) ?? (newer ? 'medium' : name === 'opus' && version === 4.7 ? 'xhigh' : 'high')
  return can.includes(level) ? level : undefined
}
export const claude: Driver = {
  name: 'Claude Code',
  command: 'claude',
  app: 'claude-code',
  get: 'https://code.claude.com/docs/en/setup',
  newest: onNpm('@anthropic-ai/claude-code'),
  update: ['update'],
  login: ['auth', 'login'],
  signIn: 'claude auth login',
  home: 'CLAUDE_CONFIG_DIR',
  // It greets with the models of the plan, before anything is asked or paid.
  async models({ program, env }) {
    const child = await start(program, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--tools', '', '--disable-slash-commands', '--no-chrome'], tmpdir(), env)
    const late = setTimeout(() => end(child), 10_000)
    child.once('error', () => {})
    child.stdin!.on('error', () => {})
    child.stderr!.resume()
    try {
      const hello = await new Promise<Record<string, any> | undefined>((done) => {
        child.once('close', () => done(undefined))
        lines(child.stdout!, (v) => v.type === 'control_response' && done(v.response?.response))
        child.stdin!.write(JSON.stringify({ type: 'control_request', request_id: 'hello', request: { subtype: 'initialize' } }) + '\n')
      })
      const list = (hello?.models ?? []) as Record<string, any>[]
      const usual = list.find((m) => m.value === 'default')?.resolvedModel
      const models = list
        .filter((m) => m.value !== 'default')
        .map((m) => ({ id: String(m.value), name: 'Claude ' + m.displayName, about: m.description, efforts: m.supportedEffortLevels ?? [], effort: thinks(String(m.resolvedModel ?? m.value), m.supportedEffortLevels ?? [], env), ...(m.overflow ? { old: true } : {}) }))
        .sort((a, b) => Number(list.find((m) => m.value === b.id)!.resolvedModel === usual && !b.old) - Number(list.find((m) => m.value === a.id)!.resolvedModel === usual && !a.old))
      const who = hello?.account
      return {
        // The names stand for the newest model of each kind, for a version that has no list.
        models: models.length ? models : ['opus', 'sonnet', 'haiku'].map((id) => ({ id, name: 'Claude ' + id[0].toUpperCase() + id.slice(1), efforts })),
        signedIn: who ? !!(who.email || who.apiKeySource || (who.tokenSource && who.tokenSource !== 'none')) || who.apiProvider !== 'firstParty' : undefined,
        account: who?.subscriptionType ?? (who?.apiKeySource ? 'API key' : undefined),
      }
    } finally {
      clearTimeout(late)
      end(child)
    }
  },
  async begin(turn, ear) {
    // The key itself is only in the environment of the process.
    const servers = join(turn.cwd, 'claude-mcp.json'),
      system = join(turn.cwd, 'claude-system.md')
    writeFileSync(servers, JSON.stringify({ mcpServers: { hyperflow: { type: 'http', url: turn.url, headers: { Authorization: 'Bearer ${HYPERFLOW_KEY}' } } } }), { mode: 0o600 })
    writeFileSync(system, turn.system, { mode: 0o600 })
    const child = await start(
      turn.program,
      [
        '-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        '--mcp-config', servers, '--strict-mcp-config', '--allowedTools', 'mcp__hyperflow', '--permission-mode', 'dontAsk',
        // No shell and no files: it only has what Hyperflow gives it. Searching for tools stays, or all of them would be read at every step.
        '--tools', 'ToolSearch', '--disable-slash-commands', '--no-chrome',
        '--append-system-prompt-file', system,
        ...(turn.model ? ['--model', turn.model] : []),
        ...(turn.effort ? ['--effort', turn.effort] : []),
        ...(turn.session ? ['--resume', turn.session] : []),
      ],
      turn.cwd,
      { ...turn.env, HYPERFLOW_KEY: turn.key, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
    )
    let over = false,
      complaint = '',
      limit: Trouble | undefined
    const done = (trouble?: Trouble) => {
      if (over) return
      over = true
      ear.end(trouble)
    }
    const open = new Map<number, { kind: 'text' | 'thinking'; id: string; words: string }>()
    let message = ''
    lines(child.stdout!, (v) => {
      if (v.parent_tool_use_id) return
      if (v.type === 'system' && v.subtype === 'init') {
        ear.session(String(v.session_id))
        const own = v.mcp_servers?.find((s: { name: string }) => s.name === 'hyperflow')
        if (own?.status === 'failed') {
          done({ why: 'broken', say: 'Claude Code could not connect to Hyperflow. Try again.' })
          end(child)
        }
      }
      if (v.type === 'rate_limit_event' && v.rate_limit_info?.status === 'rejected')
        limit = { why: 'limit', say: 'The limit of your Claude plan is used up.', ...(v.rate_limit_info.resetsAt ? { until: v.rate_limit_info.resetsAt * 1000 } : {}) }
      if (v.type === 'stream_event') {
        const e = v.event
        if (e.type === 'message_start') message = String(e.message?.id ?? Date.now())
        if (e.type === 'content_block_start' && (e.content_block.type === 'text' || e.content_block.type === 'thinking')) open.set(e.index, { kind: e.content_block.type, id: message + ':' + e.index, words: '' })
        const block = open.get(e.index)
        if (!block) return
        if (e.type === 'content_block_delta') {
          const words = e.delta.text ?? e.delta.thinking ?? ''
          if (!words) return
          block.words += words
          ear.add(block.kind, block.id, words)
        }
        if (e.type === 'content_block_stop') {
          open.delete(e.index)
          ear.over(block.kind, block.id, block.words)
        }
      }
      if (v.type === 'result') {
        const said = String(v.result ?? v.errors?.join(' ') ?? '')
        if (!v.is_error && v.subtype === 'success') return done()
        if (/log ?in|authenticat|invalid api key|oauth/i.test(said)) return done(signIn('Claude Code', 'claude auth login'))
        done(limit ?? (/limit/i.test(said) ? { why: 'limit', say: said.slice(0, 300) } : { why: 'broken', say: said.slice(0, 300) || 'Claude Code stopped without a reason.' }))
      }
    })
    child.stderr!.setEncoding('utf8').on('data', (s: string) => (complaint = (complaint + s).slice(-4000)))
    child.once('error', (e) => done({ why: 'broken', say: 'Claude Code did not start: ' + e.message }))
    child.once('close', () => done(limit ?? { why: 'broken', say: tail(complaint) || 'Claude Code stopped in the middle.' }))
    child.stdin!.on('error', () => {})
    child.stdin!.end(turn.prompt)
    return () => {
      over = true
      end(child)
    }
  },
}
