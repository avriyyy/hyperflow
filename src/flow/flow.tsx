import { useEffect, useRef, type ReactNode } from 'react'
import { addSurface, type Surface } from './engine'
import type { Tone } from './shader'

// A field of the texture with something on top. Before the script runs, and
// where it cannot, the still picture of the same cloth is there.
export function Flow({
  tone = 'rose',
  seed = 1,
  zoom = 2.2,
  shape,
  pose,
  calm,
  className = '',
  children,
}: {
  tone?: Tone
  seed?: number
  zoom?: number
  shape?: Surface['shape']
  pose?: Surface['pose']
  calm?: boolean
  className?: string
  children?: ReactNode
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const cut = useRef({ shape, pose })
  cut.current = { shape, pose }
  const shaped = !!shape
  useEffect(
    () =>
      addSurface({
        canvas: canvas.current!,
        tone,
        seed,
        zoom,
        shape: shaped ? (...v) => cut.current.shape?.(...v) : undefined,
        pose: () => cut.current.pose?.(),
        calm,
      }),
    [tone, seed, zoom, shaped, calm],
  )
  return (
    <div className={'hf-flow ' + className} data-tone={shaped ? undefined : tone}>
      <canvas ref={canvas} aria-hidden="true" />
      {children}
    </div>
  )
}
