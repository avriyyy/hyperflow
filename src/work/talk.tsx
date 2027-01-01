import { ChevronRight } from 'lucide-react'
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Now } from './task'

// What agents write: paragraphs, lists, bold, code and links. Nothing else, and never as HTML.
// Words that have just come appear one after another, as if they were being said.
const Line = memo(function Line({ text, pace, before = 0, caret }: { text: string; pace?: number; before?: number; caret?: boolean }) {
  let n = before
  const say = (v: string): ReactNode =>
    pace === undefined
      ? v
      : v.split(/(\s+)/).map((w, i) => {
          if (!w.trim()) return w
          const style = pace ? { animationDelay: Math.round(n++ * pace) + 'ms' } : undefined
          return (
            <span key={i} className="w-word" style={style}>
              {w}
            </span>
          )
        })
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s)]+)/).map((part, i) => {
        if (i % 2 === 0) return <span key={i}>{say(part)}</span>
        if (part.startsWith('**')) return <b key={i}>{say(part.slice(2, -2))}</b>
        if (part.startsWith('`')) return <code key={i}>{say(part.slice(1, -1))}</code>
        const named = part.match(/^\[(.+)\]\((.+)\)$/),
          to = named?.[2] ?? part
        return (
          <a key={i} href={to} target={to.startsWith(location.origin) ? undefined : '_blank'} rel="noreferrer">
            {say(named?.[1] ?? part.replace(/^https?:\/\//, ''))}
          </a>
        )
      })}
      {caret && <i className="w-caret" aria-hidden />}
    </>
  )
})
const wordsIn = (s: string) => s.split(/\s+/).filter(Boolean).length
export function Words({ text, fresh, stream }: { text: string; fresh?: boolean; stream?: boolean }) {
  const pace = stream ? 0 : fresh ? Math.min(32, 2600 / Math.max(1, wordsIn(text))) : undefined
  const out: ReactNode[] = []
  let list: ReactNode[] = [],
    kind = '',
    n = 0
  const flush = () => {
    if (list.length) out.push(kind === 'ol' ? <ol key={out.length}>{list}</ol> : <ul key={out.length}>{list}</ul>)
    list = []
  }
  const lines = text.split('\n')
  lines.forEach((line, i) => {
    const last = !!stream && i === lines.length - 1
    // A mark that is still open while the words arrive.
    if (last) for (const mark of ['**', '`']) if (line.split(mark).length % 2 === 0) line = line.endsWith(mark) ? line.slice(0, -mark.length) : line + mark
    const item = line.match(/^\s*([-*]|\d+\.)\s+(.*)/)
    if (item) {
      const is = item[1].endsWith('.') ? 'ol' : 'ul'
      if (is !== kind) flush()
      kind = is
      list.push(
        <li key={list.length}>
          <Line text={item[2]} pace={pace} before={n} caret={last} />
        </li>,
      )
    } else {
      flush()
      if (line.trim() || last)
        out.push(
          <p key={out.length}>
            <Line text={line.replace(/^#+\s*/, '')} pace={pace} before={n} caret={last} />
          </p>,
        )
    }
    if (pace) n += wordsIn(line)
  })
  flush()
  return <>{out}</>
}

export type Speech = { id: string; kind: 'text' | 'thinking'; words: string; since: number; over?: boolean; said?: number }
// Listens to an agent that works on this task now.
export function useSpeech(task: string, on: boolean) {
  const [speech, hear] = useState<Speech>()
  useEffect(() => {
    if (!on) return
    let stream: EventSource | undefined, now: Speech | undefined
    const open = () => {
      stream = new EventSource('/api/tasks/' + task + '/live')
      stream.onmessage = (e) => {
        for (const v of JSON.parse(e.data) as Now[]) {
          if ('over' in v) now = now && (v.id === now.id || !v.id) ? { ...now, over: true, said: 'said' in v ? v.said : now.said } : now
          else if (v.at === 0 || now?.id !== v.id) now = { id: v.id, kind: v.kind, words: v.words, since: v.since }
          // Some went missing on the way: ask again from the start.
          else if (v.at !== now.words.length) {
            stream?.close()
            return open()
          } else now = { ...now, words: now.words + v.words }
        }
        hear(now)
      }
    }
    open()
    return () => {
      stream?.close()
      hear(undefined)
    }
  }, [task, on])
  return speech
}
// Reveal incoming text immediately, then spread larger chunks over a few frames.
function useEven(words: string, over?: boolean) {
  const [shown, show] = useState(0)
  const at = useRef(0)
  useEffect(() => {
    let timer = 0
    const next = () => {
      const left = words.length - at.current
      if (left <= 0) return
      const end = over ? words.length : Math.min(words.length, at.current + Math.max(8, Math.ceil(left / 3)))
      const gap = words.slice(end, end + 12).search(/\s/)
      at.current = gap < 0 ? end : end + gap
      show(at.current)
      if (at.current < words.length) timer = window.setTimeout(next, 25)
    }
    next()
    return () => clearTimeout(timer)
  }, [words, over])
  return words.slice(0, shown)
}
export function Saying({ speech }: { speech: Speech }) {
  return (
    <div className="w-theirs w-saying">
      <Words text={useEven(speech.words, speech.over).trimStart()} stream />
    </div>
  )
}
// The last lines of a thought, for whoever wants to follow it.
export function Thinking({ speech }: { speech: Speech }) {
  const [all, show] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const text = useEven(speech.words, speech.over)
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text])
  if (!text.trim()) return null
  return (
    <div className="w-thinking" data-all={all || undefined}>
      <button type="button" aria-expanded={all} onClick={() => show(!all)}>
        <ChevronRight />
        <span>{all ? 'Hide thoughts' : 'Show thoughts'}</span>
      </button>
      <div ref={box}>
        <p>{text.replace(/\*\*/g, '').trim()}</p>
      </div>
    </div>
  )
}
