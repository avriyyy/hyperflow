import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { catalog, setting } from './catalog'
import type { ChildProcess } from 'node:child_process'
import type { Trouble } from '../../work/task'
import { signIn, tail, type Driver, type Place, type Turn } from './driver'
import { end, lines, start } from './program'

// The protocol many agents speak with editors: https://agentclientprotocol.com
type Values = Record<string, any>
function talk(child: ChildProcess, hear: (update: Values) => void, name: string, probing = false) {
  let n = 0
  const open = new Map<number, { done(v: any): void; fail(e: Error): void }>()
  const send = (v: object) => child.stdin!.writable && child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', ...v }) + '\n')
  child.stdin!.on('error', () => {})
  lines(child.stdout!, (v) => {
    if (v.method === 'session/request_permission') {
      // Tools of its own touch files, a terminal or the web. Only those of Hyperflow have no such kind.
      const own = probing || (v.params.toolCall?.kind ?? 'other') !== 'other'
      const pick = v.params.options?.find((o: Values) => o.kind === (own ? 'reject_once' : 'allow_once'))
      send({ id: v.id, result: { outcome: pick ? { outcome: 'selected', optionId: pick.optionId } : { outcome: 'cancelled' } } })
    } else if (v.method && v.id !== undefined) send({ id: v.id, error: { code: -32601, message: 'Not available here.' } })
    else if (v.method === 'session/update') hear(v.params.update)
    else if (!v.method) {
      const w = open.get(v.id)
      open.delete(v.id)
      if (v.error) w?.fail(Object.assign(Error(v.error.data?.message ?? v.error.message ?? name + ' refused.'), { code: v.error.code }))
      else w?.done(v.result ?? {})
    }
  })
  child.once('error', (error) => open.forEach(w => w.fail(error)))
  child.once('close', () => open.forEach((w) => w.fail(Error(name + ' stopped.'))))
  return {
    tell: (method: string, params: object) => send({ method, params }),
    ask: (method: string, params: object) =>
      new Promise<any>((done, fail) => {
        open.set(++n, { done, fail })
        send({ method, id: n, params })
      }),
  }
}
const handshake = {
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: 'hyperflow', title: 'Hyperflow', version: '1.0.0' },
}

// Only when this agent's model picker is opened. No project, prompt or MCP credentials.
async function discover(place: Place, args: string[], name: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'hyperflow-models-'))
  try {
    const child = await start(place.program, args, cwd, place.env)
    child.stderr?.resume()
    const line = talk(child, () => {}, name, true)
    const timeout = setTimeout(() => end(child), 30_000)
    try {
      const { agentCapabilities: can } = await line.ask('initialize', handshake)
      const session = await line.ask('session/new', { cwd, mcpServers: [] })
      const models = catalog(session)
      if (can?.sessionCapabilities?.close && session.sessionId)
        await line.ask('session/close', { sessionId: session.sessionId }).catch(() => {})
      return { models }
    } catch (e) {
      if ((e as { code?: number }).code === -32000) return { models: [], signedIn: false }
      throw e
    } finally {
      clearTimeout(timeout)
      end(child)
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 2 })
  }
}
export function acp(about: Omit<Driver, 'begin'>, how: { args: string[]; probe?: string[]; env?(turn: Turn): Record<string, string> }): Driver {
  return {
    ...about,
    discover: (place) => discover(place, place.args ?? how.probe ?? how.args, about.name),
    async begin(turn, ear) {
      const child = await start(turn.program, turn.args ?? how.args, turn.cwd, { ...turn.env, ...how.env?.(turn) })
      let over = false,
        complaint = '',
        session = '',
        // What a session said earlier comes again when it is opened.
        listens = false,
        n = 0,
        now: { kind: 'text' | 'thinking'; id: string; words: string } | undefined
      const settle = () => {
        if (now) ear.over(now.kind, now.id, now.words)
        now = undefined
      }
      const done = (trouble?: Trouble) => {
        if (over) return
        over = true
        settle()
        ear.end(trouble)
        end(child)
      }
      const line = talk(
        child,
        (v) => {
          if (!listens || over) return
          const kind = v.sessionUpdate === 'agent_message_chunk' ? 'text' : v.sessionUpdate === 'agent_thought_chunk' ? 'thinking' : undefined
          if (!kind) return void (/^tool_call/.test(v.sessionUpdate) && settle())
          if (v.content?.type !== 'text' || !v.content.text) return
          if (now?.kind !== kind) {
            settle()
            now = { kind, id: (session + ':' + Date.now() + ':' + ++n).slice(-60), words: '' }
          }
          now.words += v.content.text
          ear.add(kind, now.id, v.content.text)
        },
        about.name,
      )
      child.stderr!.setEncoding('utf8').on('data', (s: string) => (complaint = (complaint + s).slice(-4000)))
      child.once('error', (e) => done({ why: 'broken', say: about.name + ' did not start: ' + e.message }))
      child.once('close', () => done({ why: 'broken', say: tail(complaint) || about.name + ' stopped in the middle.' }))
      void (async () => {
        const { agentCapabilities: can = {} } = await line.ask('initialize', handshake)
        if (!can.mcpCapabilities?.http) return done({ why: 'broken', say: about.name + ' cannot use the tools of Hyperflow from here. Update it, or connect it over MCP.' })
        const place = { cwd: turn.cwd, mcpServers: [{ type: 'http', name: 'hyperflow', url: turn.url, headers: [{ name: 'Authorization', value: 'Bearer ' + turn.key }] }] }
        const again = turn.session && (can.sessionCapabilities?.resume ? 'session/resume' : can.loadSession ? 'session/load' : '')
        const at = again ? await line.ask(again, { sessionId: turn.session, ...place }).catch(() => undefined) : undefined
        const open = at ?? (await line.ask('session/new', place))
        session = at ? turn.session! : open.sessionId
        ear.session(session)
        const choose = async (category: 'model' | 'thought_level', value?: string) => {
          if (!value) return
          const { option, choices } = setting(open, category)
          if (option && choices.some((o) => o.value === value)) {
            const result = await line.ask('session/set_config_option', { sessionId: session, configId: option.id, value })
            if (result.configOptions) open.configOptions = result.configOptions
          } else if (category === 'model' && open.models) {
            await line.ask('session/set_model', { sessionId: session, modelId: value })
          } else throw Error(about.name + ' does not offer ' + value + ' in this session. Refresh the model list.')
        }
        await choose('model', turn.model)
        await choose('thought_level', turn.effort)
        listens = true
        // The protocol has no place for this.
        const first = at
          ? 'Use the hyperflow MCP tools attached to this session for all workspace operations. Use the active file for this request and edit it by fileId, including when it is empty. If you need an answer, use ask_user with a short question and relevant choices, then stop. Report missing MCP tools to the user.\n\n'
          : '<instructions>\n' + turn.system + '\n</instructions>\n\n'
        const { stopReason } = await line.ask('session/prompt', { sessionId: session, prompt: [{ type: 'text', text: first + turn.prompt }] })
        done(
          stopReason === 'refusal'
            ? { why: 'broken', say: about.name + ' did not want to do this.' }
            : /^max_/.test(stopReason)
              ? { why: 'limit', say: about.name + ' reached the most it can do in one go.' }
              : undefined,
        )
      })().catch((e: Error & { code?: number }) =>
        done(e.code === -32000 ? signIn(about.name, about.signIn) : /rate.?limit|quota|usage limit/i.test(e.message) ? { why: 'limit', say: e.message.slice(0, 300) } : { why: 'broken', say: e.message.slice(0, 300) || tail(complaint) }),
      )
      return () => {
        over = true
        if (listens) line.tell('session/cancel', { sessionId: session })
        setTimeout(() => end(child), listens ? 1500 : 0).unref()
      }
    },
  }
}
