import { useRef, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { AgentLogo } from '../../src/flow/agents'
import { Flow } from '../../src/flow/flow'
import { posterOf, Reels, soon, useMoving } from '../films'
import { Get, type Here } from '../landing/get'
import cards from '../../src/library/cards.json'
import { about } from '../icons'
import { Flowy } from '../../src/work/crew/flowy'
import { productOf, products } from './product'
import { Frame } from './frame'

const readable = (list: string) => list.replace(/, ([^,]+)$/, ' and $1')
// One page for each kind of file: what it looks like at work, a small piece of it to
// try, what else is there, and which files go in and out.
export function KindPage({ slug, here, children }: { slug: string; here: Here; children: ReactNode }) {
  const p = productOf(slug)
  const video = useRef<HTMLVideoElement>(null)
  useMoving(video)
  const mine = cards.filter((c) => c.kind === p.kind)
  const next = products[(products.indexOf(p) + 1) % products.length]
  return (
    <Frame path={'/' + slug}>
      <Flow className="kind-top" tone={p.tone} seed={p.seed} zoom={2.4}>
        <div className="wide">
          <div className="kind-intro">
            <h1>{p.title}</h1>
            <p>{p.lead}</p>
            <Get {...here} />
          </div>
          <div className="kind-screen glass">
            <video ref={video} poster={posterOf(p.film + '-2x')} width={960} height={720} loop muted playsInline preload="none" disablePictureInPicture suppressHydrationWarning tabIndex={-1} aria-label={p.shows}>
              <Reels name={p.film} />
            </video>
            <i {...soon()} />
          </div>
        </div>
      </Flow>
      <section className="kind-try wide">
        <div className="kind-say">
          <h2 data-in>{p.try.title}</h2>
          <p data-in>{p.try.text}</p>
        </div>
        <div className="try" data-in>
          {children}
        </div>
      </section>
      <section className="kind-more wide">
        <h2 data-in>{p.more.title}</h2>
        <dl>
          {p.more.list.map(([name, text]) => (
            <div key={name} data-in>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="kind-asks">
        <Flow className="kind-asks-flow" tone="deep" seed={p.seed + 2} zoom={2.8}>
          <div className="wide">
            <div>
              <Flowy mood="hello" size={86} still />
              <h2 data-in>Say it in your own words</h2>
              <p data-in>
                Choose an installed agent and watch it work in the open file. Review the changes and undo them if needed. <a href="/agents">How agents work here</a>
              </p>
            </div>
            <ul>
              {p.asks.map((text, i) => (
                <li key={text} data-in>
                  <AgentLogo file={['claudecode', 'codex', 'gemini'][i]} name={['Claude Code', 'Codex', 'Gemini'][i]} />
                  <p>{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </Flow>
      </section>
      <section className="kind-start">
        <div className="wide">
          <h2 data-in>{mine.length} {p.many} to start from</h2>
          <a className="more" href={'/library?kind=' + p.slug} data-in>
            See them all
            <ArrowRight aria-hidden />
          </a>
        </div>
        <ul tabIndex={0} aria-label={'Ready-made ' + p.many}>
          {mine.map((c) => (
            <li key={c.id}>
              <img src={`/library/templates/${c.id}.webp?v=${c.look}`} alt="" width={Math.round(260 * c.shape)} height={260} loading="lazy" />
              <p>{c.title}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="kind-files wide">
        <h2 data-in>Works with the files you have</h2>
        <dl>
          <div data-in>
            <dt>Opens</dt>
            <dd>{readable(p.opens)}</dd>
          </div>
          <div data-in>
            <dt>Saves as</dt>
            <dd>{readable(p.saves)}</dd>
          </div>
        </dl>
        <p data-in>
          {p.fine} <a href={p.docs}>Read more in the docs</a>
        </p>
      </section>
      <nav className="kind-next wide" aria-label="Other editors">
        {products
          .filter((o) => o !== p)
          .map((o) => {
            const Icon = about(o.kind).icon
            return (
              <a key={o.slug} href={'/' + o.slug} data-next={o === next || undefined}>
                <Icon aria-hidden />
                <b>{o.name}</b>
                <span>{o.hint}</span>
              </a>
            )
          })}
      </nav>
    </Frame>
  )
}
