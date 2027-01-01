import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '../../work/parts'
import type { WorkFile } from '../../work/file'
import { craftNames } from './craft'
import { schema, type Layer } from './schema'

const known = ['useFrame', 'useFilm', 'at', 'spring', 'input', 'random', 'Fill', 'Sequence', 'Series', ...craftNames].join('|')
const tokens = new RegExp(
  /(\/\/.*|['"][^'"\n]*?['"]|\b(?:export|const|let|return|default|function|if|for|true|false|type)\b|\b(?:KNOWN)\b|\b\d+\b)/.source.replace(
    'KNOWN',
    known,
  ),
  'g',
)
export function Source({ file, l, error, close }: { file: WorkFile; l: Layer; error: string; close: () => void }) {
  const [inputs, show] = useState(false),
    [issue, fail] = useState('')
  const saved = inputs ? JSON.stringify(l.inputs ?? {}, null, 2) : l.tsx!
  const [text, write] = useState(saved),
    pre = useRef<HTMLPreElement>(null)
  const pending = useRef<(() => void) | undefined>(undefined)
  const timer = useRef(0)
  useEffect(() => {
    if (!pending.current) write(saved)
  }, [saved])
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      pending.current?.()
    },
    [],
  )
  function change(value: string) {
    write(value)
    clearTimeout(timer.current)
    const save = () => {
      pending.current = undefined
      if (value === saved || !file.get(l.id)) return
      try {
        const patch = inputs ? { inputs: schema.code.shape.inputs.parse(JSON.parse(value)) } : { tsx: value }
        file.edit([{ id: l.id, set: patch }], inputs ? 'Changed input controls' : 'Edited code', 'code' + l.id + inputs)
        fail('')
      } catch (e) {
        fail(String(e).slice(0, 180))
      }
    }
    pending.current = save
    timer.current = window.setTimeout(save, 300)
  }
  const line = Number(error.match(/Line (\d+)/)?.[1])
  return (
    <aside className="motion-source">
      <header>
        <Button on={!inputs} onClick={() => show(false)}>
          Layer.tsx
        </Button>
        <Button on={inputs} onClick={() => show(true)}>
          Inputs
        </Button>
        <Button tip="Close code" onClick={close}>
          <X />
        </Button>
      </header>
      <div>
        <pre aria-hidden ref={pre}>
          {text.split('\n').map((s, i) => (
            <div key={i} data-error={!inputs && line === i + 1}>
              <i>{i + 1}</i>
              {s.split(tokens).map((v, k) =>
                k % 2 ? (
                  <span key={k} data-string={/^[/'"]/.test(v)}>
                    {v}
                  </span>
                ) : (
                  v
                ),
              )}
              {'\n'}
            </div>
          ))}
        </pre>
        <textarea
          aria-label={inputs ? 'Input declarations' : 'Layer code'}
          maxLength={60000}
          spellCheck={false}
          wrap="off"
          value={text}
          onChange={(e) => change(e.target.value)}
          onBlur={() => {
            clearTimeout(timer.current)
            pending.current?.()
          }}
          onScroll={(e) => {
            if (pre.current) {
              pre.current.scrollTop = e.currentTarget.scrollTop
              pre.current.scrollLeft = e.currentTarget.scrollLeft
            }
          }}
        />
      </div>
      {(issue || error) && <output>{issue || error}</output>}
    </aside>
  )
}
