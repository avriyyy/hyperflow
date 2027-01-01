import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Menu, Star, X } from 'lucide-react'
import { Lockup } from '../../src/flow/mark'
import { about } from '../icons'
import { products } from '../site/product'

// What stands above and below every page that is open without an account.
const repository = 'https://github.com/avriyyy/hyperflow'
const more: [string, string][] = [
  ['Agents', '/agents'],
  ['Library', '/library'],
  ['Download', '/download'],
  ['Pricing', '/pricing'],
  ['Docs', '/docs'],
]
const groups: [string, [string, string][]][] = [
  ['Editors', products.map((p) => [p.name, '/' + p.slug])],
  ['Hyperflow', [['Agents', '/agents'], ['Library', '/library'], ['Download', '/download'], ['Pricing', '/pricing'], ['About', '/about']]],
  ['Help', [['Docs', '/docs'], ['Release notes', '/docs/whats-new'], ['Support', '/support'], ['Status', '/status'], ['GitHub', repository]]],
]
const legal: [string, string][] = [
  ['Privacy', '/legal/privacy'],
  ['Terms', '/legal/terms'],
  ['Acceptable use', '/legal/acceptable-use'],
]
const now = (path: string | undefined, to: string) => (to === path ? 'page' : undefined)

declare const __GITHUB_STARS__: number | null
const compact = new Intl.NumberFormat('en', { notation: 'compact' })

function GitHubLink() {
  const [stars, setStars] = useState(__GITHUB_STARS__)
  useEffect(() => {
    // Keep the prerendered count if the site's snapshot is unavailable.
    fetch('/github-stars.json')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (Number.isSafeInteger(data?.count) && data.count >= 0) setStars(data.count)
      })
      .catch(() => {})
  }, [])
  const label = stars === null ? 'Hyperflow on GitHub' : `Hyperflow on GitHub, ${stars} ${stars === 1 ? 'star' : 'stars'}`
  return (
    <a className="go bar-github" href={repository} aria-label={label} title={label}>
      <img src="/library/graphics/logo-github.svg" width="19" height="19" alt="" />
      <span className="bar-github-name">GitHub</span>
      <span className="bar-stars"><Star aria-hidden fill="currentColor" />{stars === null ? '–' : compact.format(stars)}</span>
    </a>
  )
}

export function Bar({ home = '/', path }: { home?: string; path?: string }) {
  const bar = useRef<HTMLElement>(null)
  // Which part hangs open: the kinds of files, or everything on a phone.
  const [open, show] = useState<'make' | 'all'>()
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!bar.current?.contains(e.target as Node)) show(undefined)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      show(undefined)
      bar.current?.querySelector<HTMLElement>(open === 'make' ? '.bar-make' : '.bar-all')?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('focusin', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('focusin', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <header className="bar" ref={bar} data-open={open}>
      <a href={home} className="bar-brand" aria-label="Hyperflow">
        <Lockup />
      </a>
      <button type="button" className="bar-make" aria-expanded={open === 'make'} aria-controls="bar-more" onClick={() => show(open === 'make' ? undefined : 'make')}>
        Editors
        <ChevronDown aria-hidden />
      </button>
      <nav aria-label="Main">
        {more.map(([name, to]) => (
          <a key={to} href={to} aria-current={now(path, to)}>
            {name}
          </a>
        ))}
      </nav>
      <GitHubLink />
      <button type="button" className="bar-all" aria-label="Menu" aria-expanded={open === 'all'} aria-controls="bar-more" onClick={() => show(open === 'all' ? undefined : 'all')}>
        {open === 'all' ? <X /> : <Menu />}
      </button>
      <div className="bar-more" id="bar-more" hidden={!open}>
        <ul>
          {products.map((p) => {
            const Icon = about(p.kind).icon
            return (
              <li key={p.slug}>
                <a href={'/' + p.slug} aria-current={now(path, '/' + p.slug)}>
                  <Icon aria-hidden />
                  <b>{p.name}</b>
                  <span>{p.hint}</span>
                </a>
              </li>
            )
          })}
        </ul>
        <nav aria-label="More">
          {more.map(([name, to]) => (
            <a key={to} href={to} aria-current={now(path, to)}>
              {name}
            </a>
          ))}
        </nav>
      </div>
    </header>
  )
}
const Way = ({ name, to, path }: { name: string; to: string; path?: string }) => (
  <li>
    <a href={to} aria-current={now(path, to)}>
      {name}
    </a>
  </li>
)
export const Links = ({ path }: { path?: string }) => (
  <nav className="links wide" aria-label="Footer">
    <div className="links-brand">
      <a href="/" aria-label="Hyperflow">
        <Lockup />
      </a>
      <p>One workspace for you and your agent.</p>
    </div>
    {groups.map(([title, list]) => (
      <div key={title}>
        <h2>{title}</h2>
        <ul>
          {list.map(([name, to]) => (
            <Way key={to} name={name} to={to} path={path} />
          ))}
        </ul>
      </div>
    ))}
    <div className="links-end">
      <p>© 2027 Hyperflow</p>
      <ul>
        {legal.map(([name, to]) => (
          <Way key={to} name={name} to={to} path={path} />
        ))}
      </ul>
    </div>
  </nav>
)
