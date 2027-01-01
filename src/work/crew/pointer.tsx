import type { ReactNode } from 'react'
import { Flowy, type Mood } from './flowy'
import { says, settled } from './mood'
import './pointer.css'

// The tool in the hand of an agent. The place it points at is 0, 0 in every one of them.
export type Tool = 'arrow' | 'beam' | 'pen' | 'brush' | 'grab' | 'cross' | 'cell' | 'blade' | 'lens'
const tools: Record<Mood, Tool> = {
  think: 'arrow',
  type: 'beam',
  draw: 'pen',
  move: 'grab',
  paint: 'brush',
  read: 'lens',
  look: 'lens',
  sort: 'grab',
  calculate: 'cell',
  connect: 'cross',
  cut: 'blade',
  wait: 'arrow',
  ask: 'arrow',
  done: 'arrow',
  oops: 'arrow',
  hello: 'arrow',
}
export const arrow = 'M2.3 1.2 14.4 5.9Q15.7 6.5 14.4 7.1L9.5 9.1Q9.2 9.2 9.1 9.5L7.1 14.4Q6.5 15.7 5.9 14.4L1.2 2.3Q.8 .8 2.3 1.2Z'
// Drawn around the point, with a white edge so they are seen on every ground.
const shapes: Record<Exclude<Tool, 'beam'>, ReactNode> = {
  arrow: <path d={arrow} transform="translate(-1 -1)" />,
  pen: (
    <g transform="rotate(-90)">
      <path d="M0 0 3.6 11.2Q4 12.4 5.2 12.1L8.6 11.2 16.4 19 19 16.4 11.2 8.6 12.1 5.2Q12.4 4 11.2 3.6Z" />
      <path className="hole" d="M1.6 1.6 7 7" />
      <circle className="hole" cx="7.4" cy="7.4" r=".9" />
    </g>
  ),
  brush: (
    <g transform="rotate(-90)">
      <path d="M0 0C5.4-.6 9.4.6 10.6 4.2 11.4 6.6 10 9.4 7.6 10.2 3.6 11.4.6 7 0 0Z" />
      <path d="M9.6 6.2 19.4 16Q20.6 17.6 19.2 19 17.6 20.4 16 19.2L6.4 9.6Z" />
    </g>
  ),
  grab: <path d="M-1.4-9.5 1.4-9.5 1.4-1.4 9.5-1.4 9.5 1.4 1.4 1.4 1.4 9.5-1.4 9.5-1.4 1.4-9.5 1.4-9.5-1.4-1.4-1.4ZM0-13 3.6-8.4H-3.6ZM0 13-3.6 8.4H3.6ZM-13 0-8.4-3.6V3.6ZM13 0 8.4 3.6V-3.6Z" transform="scale(.82)" />,
  cross: (
    <>
      <path d="M-1-10H1V-4H-1ZM-1 4H1V10H-1ZM-10-1H-4V1H-10ZM4-1H10V1H4Z" />
      <circle r="2.1" />
    </>
  ),
  cell: <path d="M-2.6-8.6H2.6V-2.6H8.6V2.6H2.6V8.6H-2.6V2.6H-8.6V-2.6H-2.6Z" />,
  blade: <path d="M-1-9H1V9H-1ZM-1-9-5.5-9V-12H5.5V-9ZM-1 9-5.5 9V12H5.5V9Z" />,
  lens: <path transform="rotate(90)" fillRule="evenodd" d="M0-8.4A8.4 8.4 0 1 1 0 8.4 8.4 8.4 0 0 1 0-8.4ZM0-5.6A5.6 5.6 0 1 0 0 5.6 5.6 5.6 0 0 0 0-5.6ZM5.2 7.4 7.4 5.2 13.4 11.2Q14.4 12.4 13.4 13.4 12.4 14.4 11.2 13.4Z" />,
}
// All tools lie on top of each other, so one turns into the next.
// After the last letter the caret stays where it is and blinks.
export function Pointer({ mood, word, rests }: { mood: Mood; word?: string; rests?: boolean }) {
  const tool = rests ? 'beam' : tools[mood]
  return (
    <>
      <svg className="crew-tool" viewBox="-14 -14 36 36" data-tool={tool} aria-hidden>
        {Object.entries(shapes).map(([k, shape]) => (
          <g key={k} data-is={k === tool || undefined}>
            {shape}
          </g>
        ))}
      </svg>
      <i className="crew-beam" data-is={tool === 'beam' || undefined} data-rests={rests || undefined} />
      <Bubble mood={mood} word={word} />
    </>
  )
}
export const Word = ({ mood, word = says[mood] }: { mood: Mood; word?: string }) => (
  <em key={word}>
    {word}
    {!settled(mood) && (
      <i>
        <s />
        <s />
        <s />
      </i>
    )}
  </em>
)
const Bubble = ({ mood, word }: { mood: Mood; word?: string }) => (
  <span className="crew-bubble" data-mood={mood}>
    <Flowy mood={mood} size={18} />
    <Word mood={mood} word={word} />
  </span>
)
