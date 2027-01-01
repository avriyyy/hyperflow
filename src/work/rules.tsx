import { useEffect, useId, useRef, useState } from 'react'
import { ago, api, message } from '../studio/client'
import type { Account } from '../studio/model'
import type { Rules } from './kind'
import { Section, Switch, toast } from './parts'
import { orgOf } from './places'
import { bounds } from './plan'

// What agents have to know in this project. Written once, told to every one of them.
export function RulesCard({ a, folder }: { a: Account; folder: string }) {
  const org = orgOf(a)
  const [now, set] = useState<Rules>(),
    [text, write] = useState('')
  const id = useId(),
    left = useRef({ now, text })
  left.current = { now, text }
  useEffect(() => {
    let off = false
    api<Rules | null>('rules?org=' + encodeURIComponent(org) + '&folder=' + encodeURIComponent(folder)).then(
      (r) => {
        if (off) return
        set(r ?? { text: '', agents: false, suggest: false })
        write(r?.text ?? '')
      },
      (e) => toast.show(message(e)),
    )
    return () => {
      off = true
      // Leaving the page while typing keeps the words.
      const { now, text } = left.current
      if (now && now.text !== text.trim()) void api('rules', { org, folder, rules: { text, agents: now.agents, suggest: now.suggest } }).catch(() => {})
    }
  }, [org, folder])
  async function put(change: Partial<Rules>) {
    if (!now) return
    const next = { text, agents: now.agents, suggest: now.suggest, ...change }
    set({ ...now, ...next })
    try {
      set(await api<Rules>('rules', { org, folder, rules: next }))
    } catch (e) {
      set(now)
      toast.show(message(e))
    }
  }
  const over = text.length - bounds.rules
  return (
    <aside className="w-brand w-rules" aria-label="Rules for agents in this project">
      <Section title="Rules for agents">
        <p id={id}>Agents read this before they work in a file of this project.</p>
        <textarea
          aria-label="Rules for agents"
          aria-describedby={id}
          rows={6}
          disabled={!now}
          placeholder={'Prices without decimals.\nSay guests, not customers.'}
          value={text}
          onChange={(e) => write(e.target.value)}
          onBlur={() => now && text.trim() !== now.text && over <= 0 && void put({ text: text.trim() })}
        />
        {over > -500 && <small role="status">{over > 0 ? over + ' characters too many. Shorten it to save.' : -over + ' characters left'}</small>}
        {now?.by && now.changed && (
          <small>
            Last written by the agent {now.by}, {ago(now.changed)}
          </small>
        )}
        <Switch label="Agents may change these rules" on={!!now?.agents} set={(agents) => void put({ agents })} />
        <Switch label="Agents only suggest" on={!!now?.suggest} set={(suggest) => void put({ suggest })} />
        {now?.suggest && <p>Their edits wait for you in Comments and history of a file. In designs they can only comment.</p>}
      </Section>
    </aside>
  )
}
