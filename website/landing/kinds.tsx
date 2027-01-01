import { useRef, useState } from 'react'
import type { Tone } from '../../src/flow/shader'
import { posterOf, Reels, useMoving } from '../films'
import { ScrollTrigger, useScene } from './motion'

// The recordings show scripted agent actions in the desktop editors.
const kinds: { name: string; text: string; film: string; does: string; tone: Tone }[] = [
  { name: 'Documents', text: 'Reports, letters and theses with real page numbers, footnotes and tables. Save them as Word or PDF.', film: 'doc', does: 'An agent writes a page about Hyperflow with a table', tone: 'rose' },
  { name: 'Slides', text: 'Decks with your fonts and colors, speaker notes and animations. Present from here or save for PowerPoint.', film: 'slides', does: 'An agent draws a cover and a chart', tone: 'dawn' },
  { name: 'Sheets', text: 'Formulas, charts and filters that calculate while you type. They are still formulas in Excel.', film: 'sheet', does: 'An agent counts the files in the library and draws a chart of them', tone: 'deep' },
  { name: 'Diagrams', text: 'Flows, databases and org charts that arrange themselves. Lines follow when you move a shape.', film: 'diagram', does: 'An agent draws how a request becomes a file', tone: 'mist' },
  { name: 'Designs', text: 'Screens, posters and logos on an endless canvas, with components and tokens your code can use.', film: 'design', does: 'An agent draws a home page and its phone version', tone: 'rose' },
  { name: 'Circuits', text: 'Wire a board, edit its sketch and try it in the simulator. Adjust a sensor and watch the readings in Serial.', film: 'circuit', does: 'An agent wires a parking alarm, then the Arduino reports the changing distance in Serial', tone: 'deep' },
  { name: 'Motion', text: 'Titles, charts and scenes on a timeline, with music and sounds. Save as video or GIF.', film: 'motion', does: 'An agent makes a film about Hyperflow, and it plays in the app', tone: 'dawn' },
]
function Recording({ k, on }: { k: (typeof kinds)[number]; on: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  useMoving(video, on)
  return (
    <div className="kind-film">
      <video ref={video} poster={posterOf(k.film + '-2x')} width={960} height={720} preload="none" loop muted playsInline disablePictureInPicture tabIndex={-1} aria-label={k.does}>
        <Reels name={k.film} />
      </video>
    </div>
  )
}

// One screen that stays while the page goes on. Each step brings the next kind of file.
export function Kinds() {
  const section = useRef<HTMLElement>(null)
  // On a narrow page they stand below each other, and each plays while it is seen.
  const [now, set] = useState(0),
    [stage, hold] = useState(false)
  useScene(({ wide }) => {
    if (!wide) return
    const el = section.current!
    el.dataset.live = 'true'
    hold(true)
    ScrollTrigger.create({
      trigger: el,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (t) => set(Math.min(kinds.length - 1, Math.floor(t.progress * kinds.length))),
    })
    ScrollTrigger.refresh()
    return () => {
      delete el.dataset.live
      hold(false)
    }
  })
  return (
    <section className="kinds" ref={section} id="features">
      <div className="kinds-stage">
        <h2 className="kinds-title wide">Seven kinds of work, one place</h2>
        <ol>
          {kinds.map((k, i) => (
            <li key={k.name} data-on={i === now || undefined} data-past={i < now || undefined}>
              <div className="kind-text">
                <h3><a href={'/' + k.name.toLowerCase()}>{k.name}</a></h3>
                <p>{k.text}</p>
              </div>
              {/* The still picture of the texture: seven moving ones on top of each other would be work for nothing. */}
              <div className="kind-art hf-flow" data-tone={k.tone}>
                <Recording k={k} on={!stage || i === now} />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
