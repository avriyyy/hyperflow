import type { Placement } from './model'
import { LayoutGrid } from 'lucide-react'

const paths = {
  frame:
    'M9 4H6a2 2 0 0 0-2 2v3m11-5h3a2 2 0 0 1 2 2v3M4 15v3a2 2 0 0 0 2 2h3m11-5v3a2 2 0 0 1-2 2h-3',
  shader:
    'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 10q2.5-3 5 0t5 0M7 15q2.5-3 5 0t5 0',
  text: 'M4 7V4h16v3m-8-3v16m-3 0h6',
  scale:
    'M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 15l7-7m-5 0h5v5M5 13h4a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z',
  comment: 'M5 17a9 9 0 1 1 3 3L3 21Z',
}
export function CanvasGlyph({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      data-icon={name}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
export function FrameGlyph({ layout }: { layout: Placement['presentation'] }) {
  if (layout?.flow === 'Grid') return <LayoutGrid />
  if (!layout?.flow || layout.flow === 'Freeform')
    return <CanvasGlyph name="frame" />
  const vertical = layout.column || layout.flow === 'Block'
  const a = layout.align ?? 0
  const x = a % 3,
    y = Math.floor(a / 3)
  return (
    <svg
      data-icon={vertical ? 'flex-column' : 'flex-row'}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      {vertical ? (
        <>
          <rect x="3" y={3 + y} width="14" height="4.5" rx="1.5" />
          <rect x={3 + 3 * x} y={10.5 + y} width="8" height="4.5" rx="1.5" />
        </>
      ) : (
        <>
          <rect x={3 + x} y="3" width="4.5" height="14" rx="1.5" />
          <rect x={10.5 + x} y={3 + 3 * y} width="4.5" height="8" rx="1.5" />
        </>
      )}
    </svg>
  )
}
