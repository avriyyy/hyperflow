import { useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'

const ready: [string, number][] = [
  ['Diagrams', 16],
  ['Sheets', 18],
  ['Documents', 26],
]
// How many clicks each slide waits for, and what the speaker wants to say.
const deck = [
  { steps: 1, note: 'Welcome everyone. Wait until the door is closed, then click for the line below.' },
  { steps: 3, note: 'One bar for each click. Pause at the last one: most people start with a document.' },
  { steps: 2, note: 'Open the app after the second line and ask somebody what to make.' },
]
function Slide({ at, step, small }: { at: number; step: number; small?: boolean }) {
  const on = (n: number) => ({ 'data-in-step': step >= n || undefined })
  return (
    <div className="deck-slide" data-at={at} aria-hidden={small || undefined}>
      {at === 0 && (
        <>
          <b>Meet Hyperflow</b>
          <p {...on(1)}>Seven kinds of files in one project</p>
        </>
      )}
      {at === 1 && (
        <>
          <b>Ready to start from</b>
          <div className="deck-bars">
            {ready.map(([name, n], i) => (
              <span key={name} {...on(i + 1)} style={{ '--h': n / 26 } as CSSProperties}>
                <em>{n}</em>
                <i />
                <small>{name}</small>
              </span>
            ))}
          </div>
        </>
      )}
      {at === 2 && (
        <>
          <b>Now make your own</b>
          <p {...on(1)}>Open a file you already have.</p>
          <p {...on(2)}>Or say what you need.</p>
        </>
      )}
    </div>
  )
}
export default function Try() {
  const [{ at, step }, go] = useState({ at: 1, step: 2 })
  const last = at === deck.length - 1 && step === deck[at].steps
  const next = () => (step < deck[at].steps ? { at, step: step + 1 } : at < deck.length - 1 ? { at: at + 1, step: 0 } : { at: 0, step: 0 })
  const back = () => (step ? { at, step: step - 1 } : at ? { at: at - 1, step: deck[at - 1].steps } : { at, step })
  const coming = next()
  return (
    <div
      className="try-slides"
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(next())
        if (e.key === 'ArrowLeft') go(back())
      }}
    >
      <figure>
        <Slide at={at} step={step} />
        <figcaption>What the room sees</figcaption>
      </figure>
      <div className="deck-you">
        <h3>What you see</h3>
        <p aria-live="polite">{deck[at].note}</p>
        <div className="deck-next">
          {last ? <p>That was the last one.</p> : <Slide at={coming.at} step={coming.step} small />}
          <small>{last ? '' : coming.at === at ? 'After your next click' : 'Next slide'}</small>
        </div>
        <div className="deck-keys">
          <button type="button" className="go quiet" aria-label="Back" disabled={!at && !step} onClick={() => go(back())}>
            <ArrowLeft />
          </button>
          <button type="button" className="go" onClick={() => go(next())}>
            {last ? 'Again' : 'Next'}
            {!last && <ArrowRight />}
          </button>
          <span>
            Slide {at + 1} of {deck.length}
          </span>
        </div>
      </div>
    </div>
  )
}
