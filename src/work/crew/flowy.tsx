import { useId, type CSSProperties } from 'react'
import './flowy.css'

// Flowy: the face of whoever works here, an agent of any maker.
// Each feature is one round-ended stroke. Matching curves let the same two
// eyes and mouth travel from pose to pose, even halfway through a change.
const eye = 'M0 -1.4Q0 0 0 1.4',
  dot = 'M0 -.25Q0 0 0 .25',
  shut = 'M-1.5 0Q0 1 1.5 0',
  arch = 'M-1.6 .5Q0 -2 1.6 .5',
  smile = 'M-2 -.5Q0 1.8 2 -.5',
  line = 'M-1.5 0Q0 0 1.5 0'

const poses = {
  think: [eye, dot, 'M0 0Q1.5 -.5 3 0', -1, -1.5, -8],
  type: [eye, eye, line, 0, 1, 0],
  draw: ['M-1.6 -.5Q0 0 1.6 .1', 'M-1.6 .1Q0 0 1.6 -.5', 'M0 0Q1 0 2 -.5', 1, 1, 12],
  move: ['M-1 -1.3Q3 0 -1 1.3', 'M-1 -1.3Q3 0 -1 1.3', smile, 0.6, 0, -4],
  paint: [arch, eye, 'M-2 -1Q0 3 2 0', 0, 0, -10],
  read: [dot, dot, smile, 0, 0, 0],
  look: [dot, dot, 'M0 -.8Q0 0 0 .8', 2, 0, 0],
  sort: ['M-1.6 -1Q0 -1 1.6 -1', 'M-1.6 1Q0 1 1.6 1', 'M-1.6 -1Q0 0 1.6 1', 0, 0, 0],
  calculate: [line, line, line, 0, 0, 0],
  connect: [dot, dot, smile, 0, 0, 0],
  cut: ['M-1 -1.4Q3 0 -1 1.4', 'M1 -1.4Q-3 0 1 1.4', line, 0, 0, 0],
  wait: [shut, shut, dot, 0, 1, 8],
  ask: [dot, 'M0 -3Q0 0 0 1.5', 'M0 -.6Q0 0 0 .6', 0, 0, 13],
  done: [eye, eye, 'M-2.5 -.6Q0 3 2.5 -.6', 0, 0, -5],
  oops: ['M-1.5 .6Q0 0 1.5 -.9', 'M-1.5 -.9Q0 0 1.5 .6', 'M-2 1Q0 -2 2 1', 0, 0, 0],
  hello: [arch, arch, 'M-2 -1Q0 3 2 -1', 0, 0, 0],
} as const

export type Mood = keyof typeof poses

// Still ones wait for the pointer, so a quiet page does not keep moving.
// `ink` is the colour of the agent, a little lighter on a dark ground.
export function Flowy({ mood, size = 18, still, ink }: { mood: Mood; size?: number; still?: boolean; ink?: string }) {
  const id = useId(),
    [left, right, mouth, x, y, tilt] = poses[mood]
  return (
    <svg
      className="flowy"
      data-mood={mood}
      data-still={still || undefined}
      aria-hidden="true"
      viewBox="0 0 24 24"
      data-ink={ink ? '' : undefined}
      style={{ width: size, height: size, background: 'none', borderRadius: 0, '--ink': ink } as CSSProperties}
    >
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="white" />
        <g
          className="flowy-pose"
          style={{ transform: `translate(${x}px, ${y}px) rotate(${tilt}deg)` }}
          fill="none"
          stroke="black"
          strokeLinecap="round"
          strokeWidth="3"
        >
          <g className="flowy-action">
            <g className="flowy-eyes">
              <g className="flowy-pupils">
                <path transform="translate(7.6 11)" d={left} />
                <g className="flowy-right">
                  <path transform="translate(16.4 11)" d={right} />
                </g>
              </g>
              <path className="flowy-plus" d="M7.6 9V13" strokeWidth="2.3" />
              <path className="flowy-bridge" d="M8 11H16" strokeWidth="1.9" />
              <path className="flowy-rims" d="M4.5 10V11A3 3 0 0 0 10.5 11V10H4.5M13.5 10V11A3 3 0 0 0 19.5 11V10H13.5" strokeWidth="2" />
            </g>
            <path transform="translate(12 16.5)" strokeWidth="2.3" d={mouth} />
          </g>
        </g>
      </mask>
      <path mask={`url(#${id})`} fill="currentColor" d="M1 13C1 7 5 4 9 3.6Q9 2 7.5 1.5C10 0 13 1 14 3C20 3.5 23 7.5 23 13C23 20 19 22 12 22S1 20 1 13Z" />
    </svg>
  )
}
