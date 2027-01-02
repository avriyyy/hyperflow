import { Check, ChevronRight, Copy, Maximize2 } from 'lucide-react'
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { copyBlock } from './clipboard-block'
import { Button, Dialog, toast } from './parts'
import { replyTable, type ReplyTable } from './reply-table'
import type { Now } from './task'

// Render agent text, including table cells, without interpreting HTML.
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
function closeMarks(line: string) {
  for (const mark of ['**', '`']) if (line.split(mark).length % 2 === 0) line = line.endsWith(mark) ? line.slice(0, -mark.length) : line + mark
  return line
}
function CopyBlock({ kind, get }: { kind: 'table' | 'code'; get(): HTMLTableElement | HTMLPreElement | null }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button tip={copied ? 'Copied' : 'Copy ' + kind} onClick={() => {
      const block = get()
      if (block) void copyBlock(block).then(() => setCopied(true), () => toast.show('Copying is not allowed here.'))
    }}>
      {copied ? <Check /> : <Copy />}
    </Button>
  )
}
function Code({ language, code, stream }: { language: string; code: string; stream: boolean }) {
  const ref = useRef<HTMLPreElement>(null)
  return (
    <div className="w-reply-code">
      <div className="w-block-tools">
        <b>{language || 'Code'}</b>
        <CopyBlock kind="code" get={() => ref.current} />
      </div>
      <pre ref={ref} data-hyperflow-code={language} tabIndex={0}><code>{code}</code>{stream && <i className="w-caret" aria-hidden />}</pre>
    </div>
  )
}
function Table({ table, stream, large }: { table: ReplyTable; stream: boolean; large?: boolean }) {
  const [expanded, expand] = useState(false)
  const ref = useRef<HTMLTableElement>(null)
  const { header, align, rows } = table
  return (
    <div className="w-reply-table">
      <div className="w-reply-grid" role="region" aria-label="Agent table" tabIndex={0}>
        <table ref={ref}>
          <thead>
            <tr>{header.map((cell, i) => (
              <th scope="col" key={i} style={{ textAlign: align[i] }}><Line text={cell} /></th>
            ))}</tr>
          </thead>
          <tbody>
            {rows.map((row, j) => (
              <tr key={j}>
                {row.map((cell, i) => {
                  const caret = stream && j === rows.length - 1 && i === row.length - 1
                  return <td key={i} style={{ textAlign: align[i] }}><Line text={caret ? closeMarks(cell) : cell} caret={caret} /></td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="w-block-tools">
        {!large && <Button aria-haspopup="dialog" onClick={() => expand(true)}><Maximize2 />Expand table</Button>}
        <CopyBlock kind="table" get={() => ref.current} />
      </div>
      {expanded && <Dialog title="Table" wide close={() => expand(false)}><Table table={table} stream={stream} large /></Dialog>}
    </div>
  )
}

export const Words = memo(function Words({ text, fresh, stream }: { text: string; fresh?: boolean; stream?: boolean }) {
  const pace = stream ? 0 : fresh ? Math.min(32, 2600 / Math.max(1, wordsIn(text))) : undefined
  const out: ReactNode[] = []
  let list: ReactNode[] = [],
    kind = '',
    n = 0
  const flush = () => {
    if (list.length) out.push(kind === 'ol' ? <ol key={out.length}>{list}</ol> : <ul key={out.length}>{list}</ul>)
    list = []
  }
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]
    const fence = /^\s*(`{3,}|~{3,})\s*(.*)$/.exec(line)
    if (fence) {
      flush()
      const first = ++i
      while (i < lines.length) {
        const close = lines[i].trim()
        if (close.startsWith(fence[1]) && [...close].every(c => c === fence[1][0])) break
        i++
      }
      const code = lines.slice(first, i).join('\n')
      out.push(<Code key={out.length} language={fence[2].split(/\s/)[0]} code={code} stream={!!stream && i === lines.length} />)
      continue
    }
    const table = replyTable(lines, i)
    if (table) {
      flush()
      out.push(<Table key={out.length} table={table} stream={!!stream && table.end === lines.length} />)
      i = table.end - 1
      continue
    }
    const last = !!stream && i === lines.length - 1
    if (last) line = closeMarks(line)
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
  }
  flush()
  return <>{out}</>
})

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
