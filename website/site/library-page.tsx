import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play, Search, X } from 'lucide-react'
import { Flow } from '../../src/flow/flow'
import cards from '../../src/library/cards.json'
import type { Asset } from '../../src/library/model'
import { searchAssets } from '../../src/library/search'
import { Get, type Here } from '../landing/get'
import { Frame } from './frame'
import { products } from './product'

type Card = (typeof cards)[number]
const first = 24
function Templates({ kind: from }: { kind?: string }) {
  const [kind, choose] = useState(from && products.some((p) => p.slug === from) ? from : ''),
    [words, type] = useState(''),
    [all, more] = useState(false),
    [open, show] = useState<Card>()
  const dialog = useRef<HTMLDialogElement>(null)
  const asked = useDeferredValue(words)
  const found = useMemo(() => {
    const of = products.find((p) => p.slug === kind)?.kind
    // Taken in turns, so the first ones are of every kind.
    const list = of ? cards.filter((c) => c.kind === of) : products.flatMap((p) => cards.filter((c) => c.kind === p.kind).map((c, i) => ({ c, i }))).sort((a, b) => a.i - b.i).map((v) => v.c)
    return searchAssets(list, asked)
  }, [kind, asked])
  const shown = all || asked ? found : found.slice(0, first)
  useEffect(() => {
    if (open) dialog.current!.showModal()
  }, [open])
  return (
    <section className="wide shelf" id="templates">
      <div className="shelf-head">
        <h2>{cards.length} files to start from</h2>
        <label className="shelf-find">
          <Search aria-hidden />
          <input type="search" value={words} placeholder="Thesis, invoice, poster…" aria-label="Search templates" onChange={(e) => type(e.target.value)} />
        </label>
        <div role="radiogroup" aria-label="Kind of file" className="shelf-kinds">
          {[['', 'All'], ...products.map((p) => [p.slug, p.name])].map(([slug, name]) => (
            <label key={slug} className="face">
              <input
                type="radio"
                name="kind"
                checked={kind === slug}
                onChange={() => {
                  choose(slug)
                  more(false)
                  history.replaceState(history.state, '', slug ? '?kind=' + slug : location.pathname)
                }}
              />
              {name}
            </label>
          ))}
        </div>
      </div>
      <ul className="shelf-wall">
        {shown.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => show(c)}>
              <img src={`/library/templates/${c.id}.webp?v=${c.look}`} alt="" loading="lazy" />
              <span>{c.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {!found.length && <p role="status">Nothing with “{asked}” yet. Try another word, in English or Indonesian.</p>}
      {shown.length < found.length && (
        <button type="button" className="go quiet" onClick={() => more(true)}>
          Show all {found.length}
        </button>
      )}
      <dialog
        ref={dialog}
        className="shelf-look"
        aria-label={open?.title}
        onClose={() => show(undefined)}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close()
        }}
      >
        {open && (
          <div>
            <img src={`/library/templates/${open.id}.webp?v=${open.look}`} alt="" />
            <div>
              <h3>{open.title}</h3>
              <p>{open.about}</p>
              <p>
                {products.find((p) => p.kind === open.kind)!.name}
                {open.language === 'id' ? ', in Indonesian' : ''}
                {open.parts && open.parts > 1 && ['doc', 'slides'].includes(open.kind) ? `, ${open.parts} ${open.kind === 'doc' ? 'pages' : 'slides'}` : ''}
              </p>
              <a className="go" href="/download">
                Get the app to use it
              </a>
            </div>
            <button type="button" aria-label="Close" onClick={() => dialog.current!.close()}>
              <X />
            </button>
          </div>
        )}
      </dialog>
    </section>
  )
}
const some = 'postgresql react docker python figma aws github kubernetes claude tailwind-css chatgpt node-js redis typescript cloudflare flutter mongodb whatsapp laravel next-js supabase slack rust vue'.split(' ').map((n) => 'logo-' + n)
function Graphics() {
  const [words, type] = useState(''),
    [list, fill] = useState<Asset[]>()
  const asked = useDeferredValue(words)
  // The long list is only fetched for somebody who looks for something.
  const load = () => {
    if (!list) void fetch('/library/graphics.json').then((r) => r.json()).then(fill).catch(() => {})
  }
  const found = asked && list ? searchAssets(list, asked).slice(0, 24).map((a) => [a.id, a.title]) : asked ? [] : some.map((id) => [id, ''])
  return (
    <section className="wide shelf-two">
      <div className="kind-say">
        <h2 data-in>Logos, icons and emoji</h2>
        <p data-in>937 drawings: databases, clouds, languages and apps for your diagrams, and icons, flags, shapes and backgrounds for the rest. They stay sharp at any size.</p>
        <label className="shelf-find" data-in>
          <Search aria-hidden />
          <input type="search" value={words} placeholder="kafka, panah, coffee…" aria-label="Search graphics" onFocus={load} onChange={(e) => type(e.target.value)} />
        </label>
      </div>
      <ul className="shelf-logos" data-in>
        {found.map(([id, title]) => (
          <li key={id}>
            <img src={`/library/graphics/${id}.svg`} alt={title} title={title || undefined} width={44} height={44} loading="lazy" />
          </li>
        ))}
        {asked && list && !found.length && <li className="shelf-none">Nothing with “{asked}”.</li>}
      </ul>
    </section>
  )
}
const songs: [string, string, string, number][] = [
  ['music-candlelight', 'Candlelight', 'Music, elegant', 23.5],
  ['music-glass-morning', 'Glass morning', 'Music, elegant', 26.7],
  ['music-day-trip', 'Day trip', 'Music, bright', 4.7],
  ['music-marble-run', 'Marble run', 'Music, playful', 3.6],
  ['sound-laptop-typing', 'Laptop typing', 'Sound', 0],
  ['sound-soft-whoosh-medium', 'Soft whoosh', 'Sound', 0],
  ['sound-success-chime-medium', 'Success chime', 'Sound', 0],
  ['sound-gentle-rain-very-long', 'Gentle rain', 'Sound', 0],
]
function Sounds() {
  const player = useRef<HTMLAudioElement>(null)
  const [on, play] = useState(''),
    [part, move] = useState(0)
  const press = (id: string) => {
    const a = player.current!
    if (on === id) return a.pause()
    a.src = `/library/sounds/${id}.mp3`
    move(0)
    void a.play().then(() => play(id)).catch(() => {})
  }
  return (
    <section className="shelf-sounds">
      <Flow className="moods-flow" tone="dawn" seed={3.3} zoom={2.5}>
        <div className="wide shelf-two">
          <div className="kind-say">
            <h2 data-in>Music and sounds</h2>
            <p data-in>20 pieces of music in nine moods and 98 sounds, from a soft click to rain. All of them may be used in your own videos.</p>
          </div>
          <ul data-in>
            {songs.map(([id, title, what]) => (
              <li key={id} data-on={on === id || undefined} style={{ '--p': on === id ? part : 0 } as CSSProperties}>
                <button type="button" aria-label={(on === id ? 'Pause ' : 'Play ') + title} onClick={() => press(id)}>
                  {on === id ? <Pause aria-hidden /> : <Play aria-hidden />}
                </button>
                <b>{title}</b>
                <span>{what}</span>
              </li>
            ))}
          </ul>
          <audio
            ref={player}
            preload="none"
            onPause={() => play('')}
            onTimeUpdate={(e) => move(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
          />
        </div>
      </Flow>
    </section>
  )
}
export function LibraryPage({ kind, ...here }: Here & { kind?: string }) {
  return (
    <Frame path="/library">
      <header className="plain-top wide">
        <h1>Never start from an empty page</h1>
        <p>Ready-made files, logos, icons, music and sounds come with the app, in English and Indonesian. Your agent can find and use them too.</p>
      </header>
      <Templates kind={kind} />
      <Graphics />
      <Sounds />
      <section className="wide keep">
        <h2 data-in>Keep what is yours</h2>
        <dl>
          {[
            ['Your logo', 'Add it once and find it first in every editor.'],
            ['A cover, a slide, a scene', 'Select what turned out well and save it to your library. Next time it takes one click.'],
            ['A whole file', 'Make it a template, and new files start from it.'],
            ['Your fonts', 'Upload them for documents, slides, designs and motion.'],
          ].map(([name, text]) => (
            <div key={name} data-in>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        <p data-in>
          Who made the drawings and sounds, and under which license, is in the <a href="/library/NOTICE">library notice</a>.
        </p>
      </section>
      <section className="last wide">
        <h2 data-in>Pick one and make it yours</h2>
        <div data-in>
          <Get {...here} />
        </div>
      </section>
    </Frame>
  )
}
