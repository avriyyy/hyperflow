import { film } from "../films"
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy, Search } from 'lucide-react'
import { Flow } from '../../src/flow/flow'
import { Lockup } from '../../src/flow/mark'
import { docs, groupOf, groups, order, pageText, search } from './library'
import type { Block } from '../../src/docs/markdown'


// `code`, **bold**, [links](/to) and [[Ctrl K]] keys inside a line.
function Line({ text }: { text: string }) {
  return text.split(/(`[^`]+`|\*\*.+?\*\*|\[\[.+?\]\]+|\[.+?\]\(.+?\))/g).map((part, i): ReactNode => {
    if (part.startsWith('`')) return <Word key={i} text={part.slice(1, -1)} />
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('[['))
      return (
        <span className="d-keys" key={i}>
          {part
            .slice(2, -2)
            .split(' ')
            .map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
        </span>
      )
    const link = part.match(/^\[(.+)\]\((.+)\)$/)
    return link ? (
      <a key={i} href={link[2]}>
        {link[1]}
      </a>
    ) : (
      part
    )
  })
}

function CopyButton({ text, name, done = 'Copied' }: { text: () => string; name: string; done?: string }) {
  const [state, say] = useState('')
  useEffect(() => {
    if (!state) return
    const timer = setTimeout(() => say(''), 2200)
    return () => clearTimeout(timer)
  }, [state])
  return (
    <button
      type="button"
      className="d-copy"
      aria-live="polite"
      onClick={() =>
        navigator.clipboard.writeText(text()).then(
          () => say(done),
          () => say('Could not copy'),
        )
      }
    >
      {state === done ? <Check /> : <Copy />}
      {state || name}
    </button>
  )
}

function Word({ text }: { text: string }) {
  return <code>{text}</code>
}
function Code({ text: own }: { text: string }) {
  return (
    <div className="d-code">
      <CopyButton text={() => own} name="Copy" />
      <pre tabIndex={0}>
        <code>{own}</code>
      </pre>
    </div>
  )
}
function Part({ block: b }: { block: Block }) {
  if (b.type === 'h2' || b.type === 'h3') {
    const H = b.type
    return (
      <H id={b.id}>
        <a href={'#' + b.id}>
          <Line text={b.text} />
        </a>
      </H>
    )
  }
  if (b.type === 'p')
    return (
      <p>
        <Line text={b.text} />
      </p>
    )
  if (b.type === 'note')
    return (
      <p className="d-note">
        <Line text={b.text} />
      </p>
    )
  if (b.type === 'ul' || b.type === 'ol') {
    const L = b.type
    return (
      <L>
        {b.items.map((t) => (
          <li key={t}>
            <Line text={t} />
          </li>
        ))}
      </L>
    )
  }
  if (b.type === 'code') return <Code text={b.text} />
  if (b.type === 'table')
    return (
      <div className="d-table" tabIndex={0} role="region" aria-label={b.head.join(', ')}>
        <table>
          <thead>
            <tr>
              {b.head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>
                    <Line text={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  return null
}

function Finder({ close }: { close: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [query, type] = useState('')
  const [at, move] = useState(0)
  const found = search(query)
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    box.current?.showModal()
  }, [])
  useEffect(() => {
    list.current?.querySelector('[data-now]')?.scrollIntoView({ block: 'nearest' })
  }, [at, query])
  const link = (e: (typeof found)[number]) => '/docs/' + e.slug + (e.id ? '#' + e.id : '')
  return (
    <dialog
      ref={box}
      className="d-finder"
      aria-label="Search the docs"
      onClose={close}
      onClick={(e) => e.target === box.current && box.current.close()}
    >
      <div>
        <label>
          <Search aria-hidden="true" />
          <input
            autoFocus
            type="search"
            role="combobox"
            aria-expanded={found.length > 0}
            aria-controls="d-found"
            aria-activedescendant={found[at] && 'd-found-' + at}
            aria-label="Search the docs"
            placeholder="Search the docs"
            value={query}
            onChange={(e) => {
              type(e.target.value)
              move(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                if (found.length) move((at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
              } else if (e.key === 'Enter' && found[at]) {
                location.assign(link(found[at]))
                box.current?.close()
              }
            }}
          />
          <button type="button" onClick={() => box.current?.close()}>
            Esc
          </button>
        </label>
        <ul id="d-found" role="listbox" aria-label="Pages" ref={list}>
          {found.map((e, i) => (
            <li key={e.slug + e.id} id={'d-found-' + i} role="option" aria-selected={i === at} data-now={i === at || undefined}>
              <a tabIndex={-1} href={link(e)} onPointerMove={() => move(i)} onClick={() => box.current?.close()}>
                <b>{e.title}</b>
                <small>{e.id ? e.page : groupOf(e.slug)}</small>
                {e.from >= 0 && <span>{(e.from > 40 ? '…' : '') + e.text.slice(Math.max(0, e.from - 40), e.from + 110)}</span>}
              </a>
            </li>
          ))}
        </ul>
        {!found.length && (
          <p role="status">{query.trim() ? 'Nothing found for “' + query.trim() + '”. Try a shorter word.' : 'Type what you want to do, for example tokens or slides.'}</p>
        )}
      </div>
    </dialog>
  )
}

const Sections = ({ slug }: { slug?: string }) =>
  groups.map(([name, slugs]) => (
    <section key={name}>
      <h2>{name}</h2>
      <ul>
        {slugs.map((s) => (
          <li key={s}>
            <a href={'/docs/' + s} aria-current={s === slug ? 'page' : undefined}>
              {docs.get(s)!.title}
            </a>
          </li>
        ))}
      </ul>
    </section>
  ))

function Shell({ slug, children }: { slug?: string; children: ReactNode }) {
  const [finding, find] = useState(false)
  const side = useRef<HTMLElement>(null)
  const pages = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        find(true)
      } else if (e.key === '/' && !(e.target as Element).closest?.('input,textarea')) {
        e.preventDefault()
        find(true)
      } else if (e.key === 'Escape' && pages.current) pages.current.open = false
    }
    const out = (e: Event) => {
      if (pages.current?.open && !pages.current.contains(e.target as Node)) pages.current.open = false
    }
    addEventListener('keydown', key)
    addEventListener('pointerdown', out)
    // The page you are on is in view in a long sidebar too.
    const now = side.current?.querySelector<HTMLElement>('[aria-current]')
    if (now && side.current) side.current.scrollTop = now.offsetTop - side.current.clientHeight / 2
    return () => {
      removeEventListener('keydown', key)
      removeEventListener('pointerdown', out)
    }
  }, [])
  return (
    <div className="docs">
      <a className="d-skip" href="#content">
        Skip to the text
      </a>
      <header className="d-top">
        <div>
          <a href="/" className="d-brand" aria-label="Hyperflow">
            <Lockup />
          </a>
          <a href="/docs" className="d-home">
            Docs
          </a>
          <button type="button" className="d-search" onClick={() => find(true)} aria-label="Search the docs">
            <Search aria-hidden="true" />
            <span>Search the docs</span>
            <span className="d-keys" aria-hidden="true">
              <kbd>Ctrl</kbd>
              <kbd>K</kbd>
            </span>
          </button>
          <a className="d-open" href="/download" aria-label="Get the app">
            Get<span>&nbsp;the</span>&nbsp;app
          </a>
        </div>
      </header>
      {slug && (
        <details className="d-pages" ref={pages}>
          <summary>
            <span>{groupOf(slug)}</span>
            <b>{docs.get(slug)!.title}</b>
            <ChevronDown aria-hidden="true" />
          </summary>
          <nav aria-label="All pages">
            <Sections slug={slug} />
          </nav>
        </details>
      )}
      {children}
      {slug && (
        <nav className="d-side" aria-label="Documentation" ref={side}>
          <Sections slug={slug} />
        </nav>
      )}
      <footer className="d-end">
        <p>© 2026 Hyperflow</p>
        <a href="/docs/llms.txt">Docs for agents</a>
        <a href="/support">Support</a>
        <a href="/status">Status</a>
        <a href="/legal/privacy">Privacy</a>
        <a href="/legal/terms">Terms</a>
      </footer>
      {finding && <Finder close={() => find(false)} />}
    </div>
  )
}

export function DocsHome() {
  return (
    <Shell>
      <main id="content" className="d-front">
        <Flow className="d-hero" tone="deep" seed={3} zoom={2.6}>
          <div>
            <h1>Learn Hyperflow</h1>
            <p>Choose a file, learn its tools or connect an agent.</p>
            <p>
              <a className="d-open" href="/docs/quickstart">
                Start with the Quickstart
              </a>
              <a className="d-glass" href="/docs/connect-an-agent">
                Connect your agent
              </a>
            </p>
          </div>
        </Flow>
        <nav className="d-all" aria-label="All pages">
          {groups.map(([name, slugs]) => (
            <section key={name}>
              <h2>{name}</h2>
              <ul>
                {slugs.map((s) => (
                  <li key={s}>
                    <a href={'/docs/' + s}>{docs.get(s)!.title}</a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      </main>
    </Shell>
  )
}

export function DocsPage({ slug }: { slug: string }) {
  const doc = docs.get(slug)!
  const heads = doc.blocks.flatMap((b) => (b.type === 'h2' ? [b] : []))
  const [here, see] = useState('')
  const at = order.indexOf(slug)
  useEffect(() => {
    let frame = 0
    const look = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const list = [...document.querySelectorAll<HTMLElement>('.d-text > h2')]
        const last = innerHeight + scrollY >= document.documentElement.scrollHeight - 4
        see((last ? list.at(-1) : list.filter((h) => h.getBoundingClientRect().top < 150).at(-1))?.id ?? '')
      })
    }
    look()
    addEventListener('scroll', look, { passive: true })
    return () => {
      removeEventListener('scroll', look)
      cancelAnimationFrame(frame)
    }
  }, [slug])
  return (
    <Shell slug={slug}>
      <main id="content" className="d-main">
        <article className="d-text">
          <header>
            <h1>{doc.title}</h1>
            <p>
              <Line text={doc.lead} />
            </p>
            <CopyButton text={() => pageText(slug)} name="Copy page" />
          </header>
          {slug === "circuits" && <video {...film("circuit")} controls muted playsInline preload="none" width={960} height={720} aria-label="An agent builds a parking alarm and the simulator shows the changing distance in Serial" />}
          {doc.blocks.map((b, i) => (
            <Part key={i} block={b} />
          ))}
        </article>
        <nav className="d-next" aria-label="Next pages">
          {[order[at - 1], order[at + 1]].map((s, i) =>
            s ? (
              <a key={s} href={'/docs/' + s} rel={i ? 'next' : 'prev'}>
                {!i && <ArrowLeft aria-hidden="true" />}
                <span>
                  <small>{i ? 'Next' : 'Previous'}</small>
                  {docs.get(s)!.title}
                </span>
                {!!i && <ArrowRight aria-hidden="true" />}
              </a>
            ) : (
              <span key={i} />
            ),
          )}
        </nav>
      </main>
      {heads.length > 1 && (
        <nav className="d-here" aria-label="On this page">
          <h2>On this page</h2>
          <ul>
            {heads.map((h) => (
              <li key={h.id}>
                <a href={'#' + h.id} aria-current={here === h.id ? 'location' : undefined}>
                  <Line text={h.text} />
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </Shell>
  )
}

export function NoDoc() {
  return (
    <Shell>
      <main id="content" className="d-none">
        <h1>This page does not exist</h1>
        <p>It may have moved. Search the docs, or start from the list of pages.</p>
        <a className="d-open" href="/docs">
          All pages
        </a>
      </main>
    </Shell>
  )
}
