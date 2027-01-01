import { useRef } from 'react'
import { ArrowRight } from 'lucide-react'
import cards from '../../src/library/cards.json'
import { gsap, ScrollTrigger, useScene } from './motion'

const picked = [
  ['quarter', 'cv-graduate', 'swimlane', 'poster', 'budget', 'pitch', 'invite', 'mind', 'app-screens', 'proposal'],
  ['org', 'newsletter', 'landing', 'gantt', 'traffic-light', 'menu', 'trip', 'lesson', 'certificate', 'erd'],
]
// Two rows of ready-made files that slide past each other while the page is scrolled.
export function Wall() {
  const section = useRef<HTMLElement>(null)
  useScene(() => {
    const el = section.current!
    el.querySelectorAll<HTMLElement>('.wall-row').forEach((row, i) => {
      const far = () => Math.max(0, row.scrollWidth - innerWidth)
      gsap.fromTo(
        row,
        { x: () => (i ? -far() * 0.55 : -far() * 0.05) },
        { x: () => (i ? -far() * 0.1 : -far() * 0.5), ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: 0.6, invalidateOnRefresh: true } },
      )
    })
    ScrollTrigger.refresh()
  })
  const of = (id: string) => cards.find((c) => c.id === id)
  return (
    <section className="wall" ref={section}>
      <div className="wide wall-text">
        <h2 data-in>Never start from an empty page</h2>
        <p data-in>
          {cards.length} ready-made files are inside, in English and Indonesian, with logos, icons, music and sounds. Keep your own logo or cover there too, and use it in the next file.
        </p>
        <a className="more" href="/library" data-in>
          Look through the library
          <ArrowRight aria-hidden />
        </a>
      </div>
      {picked.map((row, i) => (
        <ul className="wall-row" key={i}>
          {row.map(of).map(
            (c) =>
              c && (
                <li key={c.id}>
                  <img src={`/library/templates/${c.id}.webp?v=${c.look}`} alt={c.title} width={Math.round(300 * c.shape)} height={300} loading="lazy" />
                </li>
              ),
          )}
        </ul>
      ))}
    </section>
  )
}
