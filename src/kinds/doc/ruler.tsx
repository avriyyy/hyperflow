import { mm, role, face } from './data'
import type { Prose } from './prose'

export function Ruler({ engine: e }: { engine: Prose }) {
  const b = e.item,
    { block: section, page: p } = e.section,
    w = p.w / mm,
    unit = mm * e.zoom
  const f = b?.type === 'text' ? face(e.book.styles, role(b), b.format) : undefined
  const handle = (label: string, value: number, path: string, left: number, max: number, reverse = false) => {
    function change(v: number, join: string) {
      const id = path.startsWith('format/') ? e.current : p.id
      e.file.edit(
        [{ id, set: { [section && id === section.id ? 'setup/' + path : path]: Math.max(0, Math.min(max, Math.round(v * 10) / 10)) } }],
        'Adjusted ' + label.toLowerCase(),
        join,
      )
    }
    return (
      <button
        className={'doc-grip ' + (path.startsWith('format/') ? 'doc-indent' : '')}
        aria-label={label}
        title={label + ' · ' + value + ' mm'}
        style={{ left: left * unit }}
        onKeyDown={(ev) => {
          if (['ArrowLeft', 'ArrowRight'].includes(ev.key)) {
            ev.preventDefault()
            change(value + (ev.key === 'ArrowLeft' ? -1 : 1) * (reverse ? -1 : 1), 'ruler ' + path)
          }
        }}
        onPointerDown={(ev) => {
          ev.preventDefault()
          const from = ev.clientX,
            button = ev.currentTarget,
            join = 'ruler ' + Date.now()
          button.setPointerCapture(ev.pointerId)
          button.onpointermove = (move) => change(value + ((move.clientX - from) / (mm * e.zoom)) * (reverse ? -1 : 1), join)
          button.onlostpointercapture = () => {
            button.onpointermove = null
          }
        }}
      />
    )
  }
  return (
    <div className="doc-ruler" aria-label="Ruler in centimetres" style={{ width: e.width * e.zoom }}>
      <div style={{ left: p.left * unit, width: p.inner * e.zoom }} />
      <svg width={p.w * e.zoom} height={18} aria-hidden="true">
        {Array.from({ length: Math.floor(w / 5) }, (_, i) => {
          const x = (i + 1) * unit * 5
          if (x > p.w * e.zoom - 7) return null
          if (unit < 2.4 && i % 4 !== 3) return i % 2 ? <path key={i} d={'M' + x + ' 7v4'} /> : null
          return i % 2 ? (
            <text key={i} x={x} y={12} textAnchor="middle">
              {(i + 1) / 2}
            </text>
          ) : (
            <path key={i} d={'M' + x + ' 7v4'} />
          )
        })}
      </svg>
      {handle('Left margin', p.left, 'left', p.left, w - p.right - 20)}
      {handle('Right margin', p.right, 'right', w - p.right, w - p.left - 20, true)}
      {f && handle('Paragraph indent', f.left, 'format/left', p.left + f.left, p.inner / mm - f.right - 10)}
      {f && handle('Right paragraph indent', f.right, 'format/right', w - p.right - f.right, p.inner / mm - f.left - 10, true)}
    </div>
  )
}
