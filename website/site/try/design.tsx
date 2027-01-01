import { useState, type CSSProperties } from 'react'
import { FileText, Presentation, Sheet } from 'lucide-react'
import { Flowy } from '../../../src/work/crew/flowy'

const accents: [string, string, string][] = [
  ['Pink', '#d11a6c', '#ffffff'],
  ['Leaf', '#1f6b4a', '#ffffff'],
  ['Coral', '#c93a25', '#ffffff'],
  ['Sun', '#e5a50a', '#1c0f16'],
  ['Night', '#26314f', '#ffffff'],
]
export default function Try() {
  const [accent, color] = useState(accents[0]),
    [round, bend] = useState(18)
  const look = { '--a': accent[1], '--on': accent[2], '--r': round + 'px' } as CSSProperties
  return (
    <div className="try-design" style={look}>
      <form className="try-side" aria-label="Tokens" onSubmit={(e) => e.preventDefault()}>
        <fieldset>
          <legend>color/accent</legend>
          <div className="design-swatches">
            {accents.map((a) => (
              <label key={a[0]} className="swatch" style={{ background: a[1] }}>
                <input type="radio" name="try-accent" checked={a === accent} onChange={() => color(a)} aria-label={a[0]} />
                {a === accent && <i style={{ borderColor: a[2] }} />}
              </label>
            ))}
          </div>
        </fieldset>
        <label>
          <span>
            radius/card <output>{round}px</output>
          </span>
          <input type="range" min={0} max={32} value={round} style={{ '--from': `calc(11px + ${round / 32} * (100% - 22px))` } as CSSProperties} onChange={(e) => bend(Number(e.target.value))} />
        </label>
        <pre aria-label="The same values in the code">
          <code>
            {':root {\n  --color-accent: '}
            <mark>{accent[1]}</mark>
            {';\n  --radius-card: '}
            <mark>{round}px</mark>
            {';\n}\n\n<button className="\n  bg-accent rounded-card">\n  Open the app\n</button>'}
          </code>
        </pre>
      </form>
      <div className="design-screens" role="img" aria-label="Three screens of an app that use these values">
        <div className="design-phone">
          <b>Meet Hyperflow</b>
          <i className="design-pic">
            <Flowy mood="hello" size={72} still ink={accent[1]} />
          </i>
          <p>One place for you and your agent</p>
          <span className="design-button">Open the app</span>
        </div>
        <div className="design-phone">
          <b>New file</b>
          {[
            { name: 'Document', Icon: FileText },
            { name: 'Slides', Icon: Presentation },
            { name: 'Sheet', Icon: Sheet },
          ].map(({ name, Icon }, i) => (
            <span key={name} className="design-time" data-on={i === 1 || undefined}>
              <Icon aria-hidden />
              {name}
            </span>
          ))}
          <span className="design-button">Make it</span>
        </div>
        <div className="design-phone design-full">
          <b>Your deck is ready</b>
          <p>Twelve slides, made from your notes</p>
          <span className="design-button">Present it</span>
        </div>
      </div>
    </div>
  )
}
