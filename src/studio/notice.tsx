import { useEffect } from 'react'
import { CloudOff, GitMerge, TriangleAlert, X } from 'lucide-react'

export type Told = {
  // waiting: saved by itself soon. stopped: needs someone. merged: only to know.
  kind: 'waiting' | 'stopped' | 'merged' | 'problem'
  title: string
  text?: string
}
const icons = { waiting: CloudOff, stopped: TriangleAlert, merged: GitMerge, problem: TriangleAlert }
// One line about the file, over whatever is open. It says what happened to the
// work first, and offers only what helps.
export function Notice({ told, retry, copy, close }: { told: Told; retry?: () => void; copy?: () => void; close?: () => void }) {
  const { kind, title, text } = told
  useEffect(() => {
    if (kind !== 'merged' || !close) return
    const timer = setTimeout(close, 7000)
    return () => clearTimeout(timer)
  }, [told])
  const Icon = icons[kind]
  return (
    <div className="file-notice" data-kind={kind} role={kind === 'merged' || kind === 'waiting' ? 'status' : 'alert'}>
      <Icon aria-hidden="true" />
      <div>
        <b>{title}</b>
        {text && <span>{text}</span>}
      </div>
      {(retry || copy) && (
        <div className="file-notice-do">
          {copy && <button onClick={copy}>Download a copy</button>}
          {retry && (
            <button className="main" onClick={retry}>
              {kind === 'waiting' ? 'Try now' : 'Try again'}
            </button>
          )}
        </div>
      )}
      {close && (
        <button className="file-notice-close" aria-label="Dismiss" onClick={close}>
          <X />
        </button>
      )}
    </div>
  )
}
