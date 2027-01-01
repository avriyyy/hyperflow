import { useLayoutEffect, useRef } from 'react'

// The mark is drawn the way things are made here: an agent takes the cursor
// and pulls a ribbon through the canvas. One round takes 2.6 seconds. Opening
// a file has more than one step, each with a loader of its own. To the eye it
// is one, so the next goes on where the last one was.
let began: CSSNumberish | null = null,
  left = -Infinity

export function StudioLoader({ label }: { label: string }) {
  const all = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const now = all.current!.getAnimations({ subtree: true })
    if (began !== null && performance.now() - left < 1000) for (const a of now) a.startTime = began
    return () => {
      began = now[0]?.startTime ?? null
      left = performance.now()
    }
  }, [])
  return (
    <div className="studio-loader" role="status" aria-live="polite" ref={all}>
      <div className="loader-stage" aria-hidden="true">
        <div className="loader-ribbon">
          <img src="/flow/rose.webp" alt="" />
          <i className="loader-cover" />
        </div>
        <i className="loader-dot" />
        <i className="loader-dot" />
        <i className="loader-cursor">
          <svg viewBox="0 0 16 16">
            <path d="M2.2 1.6 14 6.9 8.7 8.7 6.6 14Z" />
          </svg>
          <b>Agent</b>
        </i>
      </div>
      <span>{label}</span>
      <small aria-hidden="true">Taking a little longer than usual</small>
    </div>
  )
}
