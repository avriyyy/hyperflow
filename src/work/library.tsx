import { Fragment, type ReactNode } from 'react'
import { Graphics, Sounds } from '../library/assets'
import { Templates } from '../library/templates'
import { Yours } from '../library/yours'
import { OwnFonts } from './own-fonts'

const cover = (id: string) => <img key={id} src={'/library/templates/' + id + '.webp'} alt="" />
const drawing = (id: string) => <img key={id} src={'/library/graphics/' + id + '.svg'} alt="" />
// Each door shows a piece of what is behind it.
const tabs: [string, string, ({ org }: { org?: string }) => ReactNode, ReactNode][] = [
  ['yours', 'Yours', Yours, ['a', 'b', 'c'].map((k) => <i key={k} />)],
  ['templates', 'Templates', Templates, ['story', 'instagram', 'pitch'].map(cover)],
  ['graphics', 'Graphics', () => <Graphics />, ['logo-python', 'emoji-rocket', 'logo-figma'].map(drawing)],
  ['sounds', 'Sounds', () => <Sounds />, [5, 9, 16, 11, 21, 30, 24, 34, 19, 27, 14, 20, 9, 5].map((h, i) => <i key={i} style={{ height: h }} />)],
  [
    'fonts',
    'Fonts',
    OwnFonts,
    <Fragment key="a">
      <b>A</b>
      <em>g</em>
    </Fragment>,
  ],
]
// What everybody has to work with, and what an account brings to every file.
export function Library({ tab, org }: { tab?: string; org: string }) {
  const [, , Shown] = tabs.find(([k]) => k === tab) ?? tabs[1]
  const at = tabs.some(([k]) => k === tab) ? tab : 'templates'
  return (
    <div className="w-page w-library">
      <header>
        <h1>Library</h1>
        <nav className="w-doors" aria-label="Library">
          {tabs.map(([k, title, , art]) => (
            <a key={k} href={'/app/library/' + k} aria-current={k === at ? 'page' : undefined}>
              <span>{title}</span>
              <span className="w-door-art" data-of={k} aria-hidden>
                {art}
              </span>
            </a>
          ))}
        </nav>
      </header>
      <Shown org={org} />
    </div>
  )
}
