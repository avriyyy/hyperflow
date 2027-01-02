import { ArrowDownToLine } from 'lucide-react'
import { osName, pickFor, type Machine, type Os, type Release } from '../site/release'

export type Here = { release?: Release; os?: Os; machine?: Machine }
// The way in is the app. The next page knows which file fits, and what to say when there is none yet.
export function Get({ release, os }: Here) {
  const file = pickFor(release, os)
  return (
    <div className="get">
      <a className="go" href="/download">
        <ArrowDownToLine aria-hidden />
        {file ? 'Download for ' + osName[file.os] : 'Get the app'}
        {release && <span className="beta-tag">Beta</span>}
      </a>
    </div>
  )
}
