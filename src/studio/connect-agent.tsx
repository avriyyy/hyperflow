import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { brandOf } from './agent-avatar'
import { ago, api, message } from './client'
import { connectPrompt } from './connect-prompt'
import type { Account } from './model'

type Grants = Account['grants']
const live = (g: Grants[number]) => !g.revoked && g.expires > Date.now()

// An agent without a logo here shows its first letter. `app` is what the
// program calls itself, for a connection someone gave another name.
export function AgentLogo({ name = '', app, children }: { name?: string; app?: string | null; children?: ReactNode }) {
  const brand = (brandOf(name) ?? brandOf(app ?? ''))?.[2]
  const color = brand && ['muse', 'antigravity', 'gemini', 'claudecode'].includes(brand)
  const letter = name === nameless ? '' : name.match(/[\p{L}\p{N}]/u)?.[0].toUpperCase()
  return (
    <span className="agent-logo" title={name || undefined} data-brand={brand}>
      {children ??
        (brand || !letter ? (
          <i role="img" aria-label={name} style={color ? { mask: 'none', background: 'center / contain no-repeat url(/agents/color/' + brand + '.svg)' } : { maskImage: 'url(/agents/' + (brand ?? 'bot') + '.svg)' }} />
        ) : (
          <b role="img" aria-label={name}>
            {letter}
          </b>
        ))}
    </span>
  )
}
// What the server calls an agent that did not say its name.
const nameless = 'MCP agent'
export const agentName = (g: Grants[number]) => (g.name === nameless && g.app) || g.name
const some = 4
export const HyperflowLogo = () => (
  <AgentLogo>
    <b className="studio-mark" aria-label="Hyperflow" role="img" />
  </AgentLogo>
)

export function CopyPrompt({ copied }: { copied?: () => void }) {
  const [state, say] = useState<'' | 'done' | 'failed'>('')
  const text = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (state !== 'done') return
    const timer = window.setTimeout(() => say(''), 2500)
    return () => window.clearTimeout(timer)
  }, [state])
  useEffect(() => {
    if (state === 'failed') text.current?.select()
  }, [state])
  return (
    <>
      <button
        type="button"
        className="f-button primary"
        aria-live="polite"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(connectPrompt())
            say('done')
            copied?.()
          } catch {
            say('failed')
          }
        }}
      >
        {state === 'done' ? <Check /> : <Copy />}
        {state === 'done' ? 'Copied' : 'Copy prompt'}
      </button>
      {state === 'failed' && (
        <textarea
          ref={text}
          readOnly
          rows={4}
          aria-label="Prompt for your agent"
          value={connectPrompt()}
        />
      )}
    </>
  )
}

// Agents come and go in another window, so the list is looked at again.
export function useAgents(initial: Grants) {
  const [grants, update] = useState(initial)
  useEffect(() => update(initial), [initial])
  const [waiting, wait] = useState(0)
  const found = useRef(new Set(initial.filter(live).map((g) => g.id)))
  const [fresh, greet] = useState<Grants[number]>()
  useEffect(() => {
    const look = () =>
      document.visibilityState === 'visible' &&
      api<Grants>('agents')
        .then((list) => {
          update(list)
          const next = list.filter(live).find((g) => !found.current.has(g.id))
          list.forEach((g) => found.current.add(g.id))
          if (!next) return
          greet(next)
          wait(0)
        })
        .catch((e) => console.warn(message(e)))
    document.addEventListener('visibilitychange', look)
    // Only while someone is likely to be signing an agent in.
    const timer = waiting ? window.setInterval(() => (Date.now() > waiting ? wait(0) : look()), 3000) : 0
    return () => {
      document.removeEventListener('visibilitychange', look)
      window.clearInterval(timer)
    }
  }, [waiting])
  return { grants, fresh, waiting: !!waiting, expect: () => wait(Date.now() + 10 * 60_000) }
}
