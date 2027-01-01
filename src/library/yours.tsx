import { Download, Pause, Play, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, go, loadAccount, message } from '../studio/client'
import type { Project } from '../studio/model'
import { about, urlOf } from '../work/kinds'
import { Button, Dialog, toast } from '../work/parts'
import { pictureOf } from './keep'
import type { TemplateCard } from './model'
import { accepts, bring, fileOf, remove, rename, useShelf } from './shelf'
import { Find, Groups, Room } from './shelves'
import './templates.css'

const groups = [
  { id: 'parts', name: 'Parts', has: (c: TemplateCard) => !!c.piece, about: 'A cover, a slide, a scene or a few shapes to put into other files.' },
  { id: 'files', name: 'Templates', has: (c: TemplateCard) => !c.piece && !c.asset, about: 'Whole files that new files start from.' },
  { id: 'pictures', name: 'Logos and pictures', has: (c: TemplateCard) => c.asset?.type === 'picture', about: 'They show up under Graphics in every editor.' },
  { id: 'sounds', name: 'Sounds', has: (c: TemplateCard) => c.asset?.type === 'sound', about: 'They show up under Sounds in Motion.' },
]
const wordOf = (c: TemplateCard) => (c.asset ? (c.asset.type === 'sound' ? Math.round((c.asset.seconds ?? 0) * 10) / 10 + ' s' : c.asset.mime.includes('svg') ? 'SVG' : c.asset.width + ' × ' + c.asset.height) : c.piece ? about(c.kind).title + ' · ' + c.piece.word : about(c.kind).title)

export function Yours({ org = '' }: { org?: string }) {
  const cards = useShelf()
  const [at, choose] = useState(''),
    [words, find] = useState(''),
    [over, hover] = useState(false),
    [busy, wait] = useState(false),
    [id, show] = useState('')
  const input = useRef<HTMLInputElement>(null)
  if (!cards) return <p role="status">Loading…</p>
  const wanted = words.trim().toLowerCase().split(/\s+/),
    found = cards.filter((c) => wanted.every((w) => (c.title + ' ' + wordOf(c)).toLowerCase().includes(w)))
  const card = cards.find((c) => c.id === id)
  async function add(files: Iterable<File>) {
    wait(true)
    await bring(files)
    wait(false)
  }
  const shown = groups.filter((g) => (!at || g.id === at) && found.some(g.has))
  return (
    <div
      className="w-yours"
      data-over={over || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        hover(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && hover(false)}
      onDrop={(e) => {
        hover(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        void add(e.dataTransfer.files)
      }}
    >
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={accepts.graphics + ',' + accepts.sounds}
        onChange={(e) => {
          void add([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
      <Room
        find={
          <div className="w-yours-top">
            <Find label="Search what you saved" value={words} type={(v) => (words || choose(''), find(v))} />
            <Button className="w-main" disabled={busy} onClick={() => input.current?.click()}>
              <Upload />
              {busy ? 'Adding…' : 'Add files'}
            </Button>
          </div>
        }
        groups={<Groups label="Your groups" value={at} pick={choose} list={[{ id: '', name: 'All', count: cards.length }, ...groups.map((g) => ({ id: g.id, name: g.name, count: cards.filter(g.has).length }))]} />}
      >
        <div className="w-templates">
          {!cards.length || (!words && at && !cards.some(groups.find((g) => g.id === at)!.has)) ? (
            <Empty at={at} pick={() => input.current?.click()} />
          ) : (
            !found.length && <p role="status">Nothing with these words.</p>
          )}
          {shown.map((g) => (
            <section key={g.id} aria-label={g.name}>
              <header>
                <h3>{g.name}</h3>
                <small>{g.about}</small>
              </header>
              <div className="w-template-grid" data-of={g.id}>
                {found.filter(g.has).map((c) =>
                  g.id === 'sounds' ? (
                    <Sound key={c.id} card={c} open={() => show(c.id)} />
                  ) : (
                    <button key={c.id} type="button" onClick={() => show(c.id)}>
                      <img loading="lazy" src={c.asset ? fileOf(c) : pictureOf(c)} alt="" />
                      <b>{c.title}</b>
                      <small>{wordOf(c)}</small>
                    </button>
                  ),
                )}
              </div>
            </section>
          ))}
        </div>
      </Room>
      {card && <One key={card.id} card={card} org={org} close={() => show('')} />}
    </div>
  )
}
function Empty({ at, pick }: { at: string; pick(): void }) {
  const mine = at === 'pictures' || at === 'sounds'
  return (
    <div className="w-nothing">
      <h3>{at === 'sounds' ? 'No sounds yet' : at === 'pictures' ? 'No logos or pictures yet' : at === 'files' ? 'No templates yet' : at === 'parts' ? 'No parts yet' : 'Keep what you use again'}</h3>
      {(!at || mine) && <p>{at === 'sounds' ? 'Add an MP3, WAV, M4A, OGG or FLAC file. Motion finds it under Sounds.' : 'Add your logo or a picture once, and every editor finds it under Graphics. You can also drop files here.'}</p>}
      {!mine && <p>In a file, open the menu of its tab and choose Save to Library. You can keep the selection, one page or slide, or the whole file.</p>}
      {(!at || mine) && (
        <Button className="w-main" onClick={pick}>
          <Upload />
          Add files
        </Button>
      )}
    </div>
  )
}
const Wave = ({ of }: { of: string }) => (
  <svg viewBox="0 0 144 36" preserveAspectRatio="none" aria-hidden="true">
    <path
      d={Array.from(of, (v, i) => {
        const h = Math.max(2, Number.parseInt(v, 36))
        return `M${i * 3 + 1} ${(36 - h) / 2}v${h}`
      }).join('')}
    />
  </svg>
)
function usePlay(src: string) {
  const [on, set] = useState(false),
    sound = useRef<HTMLAudioElement>(undefined)
  useEffect(() => () => sound.current?.pause(), [])
  return {
    on,
    toggle() {
      const el = (sound.current ??= Object.assign(new Audio(src), { onended: () => set(false), onpause: () => set(false), onplay: () => set(true) }))
      if (on) el.pause()
      else void el.play().catch(() => toast.show('This sound could not play.'))
    },
  }
}
function Sound({ card, open }: { card: TemplateCard; open(): void }) {
  const { on, toggle } = usePlay(fileOf(card))
  return (
    <div className="w-own-sound">
      <Button tip={(on ? 'Pause ' : 'Play ') + card.title} onClick={toggle}>
        {on ? <Pause /> : <Play />}
      </Button>
      <button type="button" onClick={open}>
        <b>{card.title}</b>
        <small>{wordOf(card)}</small>
        {card.asset?.wave && <Wave of={card.asset.wave} />}
      </button>
    </div>
  )
}
function One({ card, org, close }: { card: TemplateCard; org: string; close(): void }) {
  const [mode, turn] = useState<'' | 'rename' | 'remove'>(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  async function run(what: () => Promise<unknown>) {
    wait(true)
    fail('')
    try {
      await what()
      close()
    } catch (e) {
      fail(message(e))
      wait(false)
    }
  }
  if (mode)
    return (
      <Dialog title={mode === 'rename' ? 'Rename' : 'Remove from Library?'} close={close}>
        <form
          className="w-form"
          onSubmit={(e) => {
            e.preventDefault()
            const title = String(new FormData(e.currentTarget).get('title') ?? '')
            void run(() => (mode === 'rename' ? rename(card, title) : remove(card)))
          }}
        >
          {mode === 'rename' ? (
            <label>
              Name
              <input name="title" required maxLength={100} defaultValue={card.title} />
            </label>
          ) : (
            <p>“{card.title}” goes away for good. Files that use it keep their copy.</p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="w-end">
            <Button onClick={() => turn('')}>Cancel</Button>
            <Button className="w-main" type="submit" disabled={busy}>
              {mode === 'rename' ? 'Rename' : 'Remove'}
            </Button>
          </div>
        </form>
      </Dialog>
    )
  return (
    <Dialog title={card.title} close={close} wide>
      {card.asset?.type === 'sound' ? <audio controls src={fileOf(card)} /> : <img className="w-template-page" data-own={!!card.asset || undefined} src={card.asset ? fileOf(card) : pictureOf(card) + '&page=1'} alt={card.title} />}
      {card.piece && <p>To put it into a file, open {about(card.kind).title} and choose From your library where you add things.</p>}
      <div className="w-template-actions">
        <Button onClick={() => turn('rename')}>Rename</Button>
        <Button onClick={() => turn('remove')}>Remove</Button>
        {card.asset ? (
          <a className="w-button w-main" href={fileOf(card)} download={card.title}>
            <Download />
            Download
          </a>
        ) : (
          <Button
            className="w-main"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const file = await api<Project>('create', { template: card.id, folder: new URLSearchParams(location.search).get('folder') || '', org })
                await loadAccount()
                go(urlOf(file))
              })
            }
          >
            New file from it
          </Button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </Dialog>
  )
}
