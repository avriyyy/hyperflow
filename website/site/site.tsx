import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, RotateCw } from 'lucide-react'
import { Flow } from '../../src/flow/flow'
import { Bar, Links } from '../landing/frame'
import type { Block } from '../../src/docs/markdown'
import { changed, legal } from './legal'

// Every page around the front page: one bar, one field of the texture with the
// title in it, the text, and the same links at the end.
export function Site({ title, lead, path, seed = 3, tall, face, actions, children }: {
  title: string
  lead: string
  path?: string
  seed?: number
  // There is nothing below it, so the texture fills the window.
  tall?: boolean
  face?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="landing site" data-tall={tall || undefined}>


      <Bar path={path} />
      <main>
        <Flow className="site-top" tone="deep" seed={seed} zoom={2.6}>
          <div className="wide">
            {face}
            <h1>{title}</h1>
            <p>{lead}</p>
            {actions && <div className="site-actions">{actions}</div>}
          </div>
        </Flow>
        {children}
      </main>
      <footer className="ending">
        <Links path={path} />
      </footer>
    </div>
  )
}

// **bold**, `code` and [links](/to) inside a line.
const Line = ({ text }: { text: string }) =>
  text.split(/(\*\*.+?\*\*|`[^`]+`|\[.+?\]\(.+?\))/g).map((part, i): ReactNode => {
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
    const link = part.match(/^\[(.+)\]\((.+)\)$/)
    return link ? (
      <a key={i} href={link[2]}>
        {link[1]}
      </a>
    ) : (
      part
    )
  })
function Part({ block: b }: { block: Block }) {
  if (b.type === 'h2')
    return (
      <h2 id={b.id} tabIndex={-1}>
        {b.text}
      </h2>
    )
  if (b.type === 'p')
    return (
      <p>
        <Line text={b.text} />
      </p>
    )
  if (b.type === 'ul')
    return (
      <ul>
        {b.items.map((t) => (
          <li key={t}>
            <Line text={t} />
          </li>
        ))}
      </ul>
    )
  // Two columns that become one on a phone, so nothing has to be dragged.
  if (b.type === 'table')
    return (
      <dl>
        {b.rows.map(([name, text]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              <Line text={text} />
            </dd>
          </div>
        ))}
      </dl>
    )
  return null
}

export function Legal({ slug }: { slug: string }) {
  const doc = legal.get(slug)!
  const heads = doc.blocks.flatMap((b) => (b.type === 'h2' ? [b] : []))
  const [here, see] = useState('')
  useEffect(() => {
    let frame = 0
    const look = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const list = [...document.querySelectorAll<HTMLElement>('.site-text h2')]
        const last = innerHeight + scrollY >= document.documentElement.scrollHeight - 4
        see((last ? list.at(-1) : list.filter((h) => h.getBoundingClientRect().top < 170).at(-1))?.id ?? '')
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
    <Site title={doc.title} lead={doc.lead} path={'/legal/' + slug}>
      <div className="wide site-legal">
        <div className="site-side">
          <nav aria-label="Legal pages">
            {[...legal].map(([to, d]) => (
              <a key={to} href={'/legal/' + to} aria-current={to === slug ? 'page' : undefined}>
                {d.title}
              </a>
            ))}
          </nav>
          <nav aria-label="On this page">
            {heads.map((h) => (
              <a key={h.id} href={'#' + h.id} aria-current={here === h.id ? 'location' : undefined}>
                {h.text}
              </a>
            ))}
          </nav>
        </div>
        <article className="site-text">
          <p className="site-date">Last changed on {changed}</p>
          {doc.blocks.map((b, i) => (
            <Part key={i} block={b} />
          ))}
        </article>
      </div>
    </Site>
  )
}

export const About = () => (
  <Site title="About Hyperflow" lead="One workspace for writing, design, data and hardware projects." path="/about" seed={6}>
    <article className="wide site-text site-about">
      <h2>Work in the same file</h2>
      <p>Draft a report, chart a spreadsheet or wire a sensor. When you want help, bring an agent into the editor. Watch it work, change the result by hand or undo an edit.</p>
      <h2>What you control</h2>
      <ul>
        <li><strong>Your files.</strong> Hyperflow saves projects on your computer. Export copies to share with other people.</li>
        <li><strong>Your agent.</strong> Choose an agent installed on your device, or connect a client through MCP. You can also work entirely by hand.</li>
        <li><strong>Your tools.</strong> Read the source, build a copy and contribute changes on <a href="https://github.com/avriyyy/hyperflow">GitHub</a>.</li>
      </ul>
      <h2>Where it stands</h2>
      <p>Hyperflow is in beta and may contain bugs. See the <a href="/docs/whats-new">release notes</a> and <a href="/docs/alpha-limits">current limits</a>. If something goes wrong, <a href="/support">report an issue</a> with a small example.</p>
    </article>
  </Site>
)

const ways: [string, string, string][] = [
  ['Troubleshooting', 'Recover a file, check your setup or investigate a blank window.', '/docs/troubleshooting'],
  ['Connect an agent', 'Check model discovery and external MCP access.', '/docs/connect-an-agent'],
  ['Circuit help', 'Read compiler messages, test inputs and check simulator limits.', '/docs/circuits'],
  ['Installation', 'Find the right build and learn where your workspace lives.', '/docs/desktop-app'],
  ['Report a bug', 'Include your OS, version and steps to reproduce. Remove personal information before posting.', 'https://github.com/avriyyy/hyperflow/issues'],
  ['Website status', 'Check whether this browser can reach the public site.', '/status'],
]
export const Support = () => (
  <Site title="Support" lead="Find a guide or share a reproducible example on GitHub." path="/support" seed={1.4}>
    <ul className="wide site-ways">
      {ways.map(([name, text, to]) => (
        <li key={to}>
          <a href={to}>
            <h2>{name}</h2>
            <p>{text}</p>
            <ArrowRight aria-hidden="true" />
          </a>
        </li>
      ))}
    </ul>
  </Site>
)

type Answer = { up: boolean; took: number; at: string }
export function Status() {
  const [answer, set] = useState<Answer>()
  const [asking, ask] = useState(true)
  const look = useCallback(async () => {
    ask(true)
    const from = performance.now()
    const up = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(10000) }).then(
      (r) => r.ok,
      () => false,
    )
    set({ up, took: Math.round(performance.now() - from), at: new Date().toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })
    ask(false)
  }, [])
  useEffect(() => void look(), [look])
  return (
    <Site title="Status" lead="Check the public website. Your desktop workspace runs independently." path="/status" seed={4.2}>
      <div className="wide site-status">
        <div role="status">
          <h2>{!answer ? 'Asking the server…' : answer.up ? 'The website is reachable' : 'The website did not respond'}</h2>
          {answer && (
            <p>
              {answer.up
                ? `It answered in ${answer.took} ms, at ${answer.at}. This check does not test GitHub or your agent provider.`
                : `Asked at ${answer.at}. Check your own connection first. You can keep editing local files offline. Try again in a few minutes.`}
            </p>
          )}
        </div>
        <button type="button" className="go" onClick={look} disabled={asking}>
          <RotateCw aria-hidden="true" />
          Ask again
        </button>
        {answer?.up && (
          <p>
            Your agent still does not connect? See <a href="/docs/troubleshooting">Troubleshooting</a>.
          </p>
        )}
      </div>
    </Site>
  )
}

export const Lost = () => (
  <Site title="Page not found" lead="This address may have changed. Try the website or search the documentation." seed={2} tall
    actions={<><a className="go" href="/">Go home</a><a className="go quiet" href="/docs">Open the docs</a></>} />
)
