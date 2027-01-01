import { useRef } from 'react'
import { Flow } from '../../src/flow/flow'
import cards from '../../src/library/cards.json'
import { Flowy } from '../../src/work/crew/flowy'
import { gsap, useScene } from './motion'

// What is in the library, counted from its own list.
const names = { doc: 'Docs', slides: 'Slides', sheet: 'Sheets', diagram: 'Diagrams', motion: 'Motion', design: 'Designs', circuit: 'Circuits' }
const ready = Object.entries(names)
  .map(([kind, name]) => [name, cards.filter((c) => c.kind === kind).length] as const)
  .sort((a, b) => b[1] - a[1])
const most = ready[0][1],
  total = ready.reduce((n, [, k]) => n + k, 0)

export function Journey() {
  const section = useRef<HTMLElement>(null)
  useScene(({ wide }) => {
    if (!wide) return
    const media = gsap.matchMedia()
    media.add('(min-height: 560px)', () => {
      const el = section.current!
      el.dataset.live = ''
      const timeline = gsap.timeline({
        defaults: { ease: 'power2.inOut' },
        scrollTrigger: {
          trigger: el,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.35,
        },
      })
      timeline
        .fromTo(el.querySelector('.paper'), { rotate: -4, xPercent: -6 }, { rotate: 2, xPercent: 4, duration: 1 }, 0)
        .from(el.querySelector('.silk'), { xPercent: 14, rotate: 3, duration: 1 }, 0)
        .from(
          el.querySelector('.deck'),
          {
            clipPath: 'inset(0 0 100% 0)',
            duration: 0.6,
            ease: 'power1.inOut',
          },
          0.22,
        )
        .to(el.querySelector('.sheet'), { yPercent: 100, duration: 0.6, ease: 'power1.inOut' }, 0.22)
        .from(el.querySelector('.headline'), { yPercent: -115, duration: 0.39 }, 0.22)
        .from(el.querySelector('.guest'), { yPercent: 105, rotate: -24, duration: 0.42 }, 0.48)
        .to({}, { duration: 0.16 })
      return () => {
        delete el.dataset.live
      }
    })
    return () => media.revert()
  })

  return (
    <section className="journey" ref={section}>

      <div className="stage">
        <h2>One chart, two files</h2>
        <p>Put a chart on a slide and it stays linked to your sheet.</p>
        <div
          className="scene"
          role="img"
          aria-label={`A chart moves from a sheet to the slide ${total} files to start from: ${ready.map(([name, n]) => name + ' ' + n).join(', ')}.`}
        >
          <div aria-hidden="true">
            <svg width="0" height="0" style={{ position: 'absolute' }}>
              <clipPath id="journey-silk" clipPathUnits="objectBoundingBox">
                <path d="M0 .72 C.24 .72 .19 .02 .41 .15 S.69 .99 .82 .59 S.94 .1 1 .16 L1 .46 C.88 .33 .89 .99 .74 .97 S.44 .27 .34 .48 S.18 1 0 .94Z" />
              </clipPath>
            </svg>
            <Flow className="silk" seed={4} zoom={2.6} calm />
            <div className="paper">
              <div className="sheet">
                <table>
                  <caption>Library in numbers</caption>
                  <thead>
                    <tr>
                      <th></th>
                      <th>A</th>
                      <th>B</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th>1</th>
                      <th>Kind</th>
                      <th>Ready files</th>
                    </tr>
                    {ready.map(([name, n], i) => (
                      <tr key={name}>
                        <th>{i + 2}</th>
                        <td>{name}</td>
                        <td>{n}</td>
                      </tr>
                    ))}
                    <tr>
                      <th>{ready.length + 2}</th>
                      <td>Total</td>
                      <td>{total}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="deck">
                <div className="headline">
                  <strong>
                    {total} files to
                    <br />
                    start from
                  </strong>
                  <span>Pick one and make it yours</span>
                </div>
                <div className="guest">
                  <Flowy mood="hello" size={100} still ink="#e8297f" />
                </div>
              </div>
              <div className="chart">
                <b>Files in the library</b>
                <div className="plot">
                  {ready.map(([name, n]) => (
                    <div key={name}>
                      <span style={{ height: (n / most) * 100 + '%' }}>{n}</span>
                      {name}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
