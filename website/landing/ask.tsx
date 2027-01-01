import { useEffect, useRef, useState } from 'react'
import { Flow } from '../../src/flow/flow'
import { posterOf, Reels, useMoving } from '../films'

// The three buttons seek to the corresponding steps in the recording.
const parts = [
  { from: 0, ask: 'Shorten the opening', then: 'It marks the words and types the new ones.' },
  { from: 5.9, ask: 'Show what is ready as a chart', then: 'It takes the chart from your sheet.' },
  { from: 10.5, ask: 'Add how it works', then: 'It takes the drawing from your diagram.' },
]
export function Ask() {
  const film = useRef<HTMLVideoElement>(null),
    list = useRef<HTMLDivElement>(null)
  const [now, set] = useState(0)
  useMoving(film)
  // Each request fills while its part plays.
  useEffect(() => {
    const v = film.current!
    let frame = 0
    const look = () => {
      const t = v.currentTime,
        at = parts.filter((p) => t >= p.from).length - 1
      set(at)
      const from = parts[at].from,
        to = parts[at + 1]?.from ?? v.duration
      list.current?.style.setProperty('--done', Math.min(1, (t - from) / (to - from || 1)).toFixed(3))
      if (!v.paused) frame = requestAnimationFrame(look)
    }
    const start = () => (cancelAnimationFrame(frame), look())
    v.addEventListener('playing', start)
    v.addEventListener('seeked', start)
    return () => {
      cancelAnimationFrame(frame)
      v.removeEventListener('playing', start)
      v.removeEventListener('seeked', start)
    }
  }, [])
  function go(i: number) {
    const v = film.current!
    v.preload = 'auto'
    set(i)
    // A little into it, so that it is not the end of the part before.
    v.currentTime = parts[i].from + 0.05
    v.play().catch(() => {})
  }
  return (
    <section className="ask">
      <div className="wide ask-text">
        <h2 data-in>Ask, then watch it happen</h2>
        <p data-in>Your agent works in the open file, with a cursor of its own. Every step can be taken back.</p>
      </div>
      <Flow className="ask-flow" tone="dawn" seed={2.3} zoom={2}>
        <div className="ask-desk">
          <video ref={film} className="ask-film" poster={posterOf('ask-2x')} preload="none" loop muted playsInline disablePictureInPicture tabIndex={-1} aria-label="An agent shortens a paragraph, adds a chart from a sheet and then a diagram to a document">
            <Reels name="ask" phone="ask-phone" />
          </video>
          <div className="ask-list" ref={list}>
            {parts.map((p, i) => (
              <button key={p.ask} type="button" aria-pressed={i === now} onClick={() => go(i)}>
                <b>{p.ask}</b>
                <span>{p.then}</span>
              </button>
            ))}
          </div>
        </div>
      </Flow>
    </section>
  )
}
