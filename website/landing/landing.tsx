import { useRef } from 'react'
import { Ask } from './ask'
import { Bar, Links } from './frame'
import { Get, type Here } from './get'
import { Hero } from './hero'
import { Kinds } from './kinds'
import { useArrivals } from './motion'
import { Playground } from './playground'
import { Questions } from './questions'
import { Journey } from './journey'
import { Wall } from './wall'
import { Yours } from './yours'

function Ending(here: Here) {
  return (
    <footer className="ending">
      <div className="ending-text">
        <h2 data-in>Start with one file</h2>
        <div data-in>
          <Get {...here} />
        </div>
      </div>
      <Playground />
      <Links />
    </footer>
  )
}
export function Landing(here: Here) {
  const page = useRef<HTMLDivElement>(null)
  useArrivals(page)
  return (

      <div className="landing" ref={page}>
        <Bar home="#top" />
        <main>
          <Hero {...here} />
          <Kinds />
          <Ask />
          <Journey />
          <Wall />
          <Yours />
          <Questions {...here} />
        </main>
        <Ending {...here} />
      </div>

  )
}
