import { useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Copy, Download, Palette, Pause, Play, Plus, X } from 'lucide-react'
import { Button, Dialog } from '../work/parts'
import type { Asset, AssetIndex, Shelf } from './model'
import { searchAssets } from './search'
import { accepts, asAssets, bring, useShelf } from './shelf'
import { Find, Groups, Room, type Group } from './shelves'

type Leave = (file: File, asset: Asset) => Promise<unknown> | unknown
type Props = { add?: Leave; query?: string; drag?: (e: DragEvent, asset: Asset, version: string) => void }
const pageSize = 60
const duration = (seconds = 0) => seconds < 0.1 ? Math.round(seconds * 1000) + ' ms' : seconds.toFixed(1) + ' s'
const recentKey = (shelf: Shelf) => 'hyperflow.library.' + shelf
function recent(shelf: Shelf): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(recentKey(shelf)) || '[]')
    return Array.isArray(list) ? list.filter((v) => typeof v === 'string').slice(0, 24) : []
  } catch {
    return []
  }
}
const url = (file: string, version?: string) => file[0] === '/' ? file : '/library/' + file + (version ? '?v=' + version : '')
async function get<T>(file: string, version?: string): Promise<T> {
  const response = await fetch(url(file, version))
  if (!response.ok) throw Error('The library could not load. Try again.')
  return response.json()
}
let manifest: Promise<AssetIndex> | undefined
const catalogs = new Map<Shelf, Promise<{ index: AssetIndex; list: Asset[] }>>()
function catalog(shelf: Shelf) {
  if (!catalogs.has(shelf)) {
    manifest ??= get<AssetIndex>('index.json').catch((err) => {
      manifest = undefined
      throw err
    })
    catalogs.set(shelf, manifest.then(async (index) => ({ index, list: await get<Asset[]>(index.shelves[shelf].file, index.version) })).catch((err) => {
      catalogs.delete(shelf)
      throw err
    }))
  }
  return catalogs.get(shelf)!
}
export async function libraryFile(asset: Asset, version: string, colors: Record<string, string> = {}) {
  const response = await fetch(url(asset.file, version))
  if (!response.ok) throw Error('This asset could not load. Try again.')
  if (asset.mime) {
    const kind = asset.mime.split('/')[1]
    return new File([await response.blob()], asset.title + '.' + ({ 'svg+xml': 'svg', mpeg: 'mp3', mp4: 'm4a' }[kind] ?? kind), { type: asset.mime })
  }
  if (asset.type !== 'graphic') return new File([await response.blob()], asset.title + '.mp3', { type: 'audio/mpeg' })
  const svg = (await response.text()).replace(/((?:fill|stroke)=")(#[\da-f]{3,6})"/gi, (all, field: string, value: string) =>
    colors[value.toLowerCase()] ? field + colors[value.toLowerCase()] + '"' : all,
  )
  return new File([svg], asset.title + '.svg', { type: 'image/svg+xml' })
}
// Groups that belong together. The others stand alone.
const parts: [string, string[]][] = [
  ['Logos', ['Databases', 'Cloud and servers', 'Languages', 'Frameworks and tools', 'Apps and AI']],
  ['Icons', ['System icons', 'Everyday icons']],
  ['Drawings', ['Arrows and marks', 'Shapes', 'Bubbles', 'Frames', 'Charts', 'Dividers', 'Patterns', 'Backgrounds']],
  ['Emoji', ['People', 'Faces', 'Objects', 'Animals and nature', 'Food and drink', 'Travel and places', 'Symbols']],
]
async function asPicture(file: File, w: number, h: number) {
  const img = new Image()
  img.src = URL.createObjectURL(file)
  await img.decode()
  const by = 1024 / Math.max(w, h)
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(w * by), height: Math.round(h * by) })
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  URL.revokeObjectURL(img.src)
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done))
  if (!blob) throw Error('This picture could not be made.')
  return new File([blob], file.name.replace(/svg$/, 'png'), { type: 'image/png' })
}
export function Graphics(props: Props = {}) {
  return <Assets shelf="graphics" {...props} />
}
export function Sounds({ add }: { add?: Leave } = {}) {
  return <Assets shelf="sounds" add={add} />
}
export function AssetDialog({ shelf, close, add, children }: { shelf: Shelf; close(): void; add: Leave; children?: ReactNode }) {
  return createPortal(
    <Dialog title={shelf === 'graphics' ? 'Graphics' : 'Sounds'} close={close} wide>
      {children}
      <Assets shelf={shelf} add={async (file, asset) => { await add(file, asset); close() }} />
    </Dialog>,
    document.querySelector('.work') ?? document.body,
  )
}
// The first place in “Yours”: takes a file from the computer.
function Bring({ shelf }: { shelf: Shelf }) {
  const input = useRef<HTMLInputElement>(null),
    [busy, wait] = useState(false)
  return (
    <>
      <button type="button" className="lib-bring" disabled={busy} onClick={() => input.current?.click()}>
        <Plus />
        <span>{busy ? 'Adding…' : shelf === 'graphics' ? 'Add yours' : 'Add your own sound'}</span>
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={accepts[shelf]}
        aria-label={shelf === 'graphics' ? 'Add your logo or picture' : 'Add your own sound'}
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          wait(true)
          await bring(files)
          wait(false)
        }}
      />
    </>
  )
}
type Playing = { id: string; paused: boolean }
let playback: HTMLAudioElement | undefined

function Assets({ shelf, add, query, drag }: Props & { shelf: Shelf }) {
  const [shipped, setData] = useState<Awaited<ReturnType<typeof catalog>>>()
  const cards = useShelf()
  // What somebody added comes first, in a group of its own.
  const data = useMemo(() => {
    if (!shipped) return
    const mine = asAssets(cards, shelf),
      { shelves } = shipped.index
    return { list: [...mine, ...shipped.list], index: { ...shipped.index, shelves: { ...shelves, [shelf]: { ...shelves[shelf], groups: [{ name: 'Yours', count: mine.length }, ...shelves[shelf].groups] } } } }
  }, [shipped, cards, shelf])
  const [error, setError] = useState('')
  const [tryAgain, retry] = useState(0)
  const [text, setText] = useState('')
  const [group, setGroup] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const [used, setUsed] = useState<string[]>([])
  const [preview, setPreview] = useState<Asset>()
  const [colors, setColors] = useState<Record<string, string>>({})
  const [previewUrl, setPreviewUrl] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState('')
  const [playing, setPlaying] = useState<Playing>()
  const player = useRef<HTMLAudioElement>(null)
  const tail = useRef<HTMLDivElement>(null)
  const side = useRef<HTMLElement>(null)
  const active = useRef('')
  const search = useDeferredValue(query ?? text).trim()
  const graphics = shelf === 'graphics'
  const main = useRef<HTMLDivElement>(null)
  // As many as stand next to each other. A shelf shows one row of them.
  const [across, count] = useState(8)
  // All groups, those of one part, or a single one.
  const [groups, inside] = useMemo(() => {
    const flat = data?.index.shelves[shelf].groups ?? [],
      of = new Map(parts.flatMap(([part, names]) => names.map((n) => [n, part])))
    const partOf = (name: string) => (shelf === 'sounds' ? (name === 'Music' || name === 'Yours' ? undefined : 'Effects') : of.get(name))
    const list: Group[] = [{ id: '', name: 'All', count: data?.list.length }]
    if (used.length) list.push({ id: 'recent', name: 'Recently used' })
    for (const { name, count } of flat) {
      const part = partOf(name)
      if (part && !list.some((g) => g.id === part)) list.push({ id: part, name: part, count: flat.reduce((n, g) => n + (partOf(g.name) === part ? g.count : 0), 0) })
      list.push({ id: name, name, count, in: part })
    }
    return [list, flat.filter((g) => !group || partOf(g.name) === group).map((g) => g.name)]
  }, [data, shelf, used, group])
  const whole = !search && inside.length > 0
  useEffect(() => {
    let current = true
    setUsed(recent(shelf))
    catalog(shelf).then((value) => { if (current) setData(value) }, (err) => { if (current) setError(err.message) })
    return () => { current = false }
  }, [shelf, tryAgain])
  const matches = useMemo(() => {
    const all = data?.list ?? []
    const list = group === 'recent' ? used.flatMap((id) => all.find((a) => a.id === id) ?? []) : all
    return searchAssets(inside.length ? list.filter((a) => inside.includes(a.group)) : list, search, inside.length || group === 'recent' ? '' : group)
  }, [data, search, group, used, inside])
  useEffect(() => {
    setLimit(pageSize)
    if (active.current && !matches.some((a) => a.id === active.current)) player.current?.pause()
  }, [search, group, matches])
  useEffect(() => {
    const end = tail.current
    if (!end || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLimit((n) => n + pageSize)
    }, { rootMargin: '140px' })
    observer.observe(end)
    return () => observer.disconnect()
  }, [limit, matches])
  useEffect(() => {
    const el = main.current
    if (!el || !data) return
    const eye = new ResizeObserver(() => count(getComputedStyle(el).getPropertyValue('--across') ? Math.max(1, Math.floor((el.clientWidth + 8) / (Number.parseFloat(getComputedStyle(el).getPropertyValue('--across')) + 8))) : 8))
    eye.observe(el)
    return () => eye.disconnect()
  }, [data])
  useEffect(() => {
    if (!preview || !data || !Object.keys(colors).length) return
    let stale = false
    let made = ''
    libraryFile(preview, data.index.version, colors).then((file) => {
      if (stale) return
      made = URL.createObjectURL(file)
      setPreviewUrl(made)
    }, (err) => { if (!stale) setError(err.message) })
    return () => {
      stale = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [preview, data, colors])
  useEffect(() => {
    const el = player.current
    return () => {
      if (el) {
        el.pause()
        el.removeAttribute('src')
        el.load()
        if (playback === el) playback = undefined
      }
    }
  }, [shelf])
  // The panel takes the keyboard, and gives it back to where it came from.
  useEffect(() => {
    if (!preview) return
    const from = document.activeElement as HTMLElement | null
    side.current?.focus({ preventScroll: true })
    return () => from?.focus({ preventScroll: true })
  }, [preview])
  function remember(asset: Asset) {
    const next = [asset.id, ...recent(shelf).filter((id) => id !== asset.id)].slice(0, 24)
    setUsed(next)
    try { localStorage.setItem(recentKey(shelf), JSON.stringify(next)) } catch { /* Storage can be unavailable. */ }
  }
  function show(asset?: Asset) {
    setColors({})
    setPreviewUrl('')
    setPreview(asset)
  }
  async function use(asset: Asset, action: 'add' | 'copy' | 'save' | 'picture') {
    if (!data || busy) return
    setBusy(asset.id)
    setError('')
    setStatus('')
    try {
      let file = await libraryFile(asset, data.index.version, asset === preview ? colors : {})
      if (action === 'picture') file = await asPicture(file, asset.width ?? 120, asset.height ?? 120)
      if (action === 'add') await add?.(file, asset)
      else if (action === 'copy') await navigator.clipboard.writeText(await file.text())
      else {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(file)
        link.download = file.name
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      }
      remember(asset)
      setStatus(action === 'copy' ? 'SVG copied.' : action === 'add' ? 'Added ' + asset.title + '.' : 'Downloaded ' + asset.title + '.')
      if (action === 'add') show()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy('')
    }
  }
  function update() {
    const el = player.current
    if (el && active.current) setPlaying({ id: active.current, paused: el.paused })
  }
  // The wave fills while it plays, without drawing the list again.
  useEffect(() => {
    if (!playing) return
    let frame = 0
    const next = () => {
      const el = player.current,
        wave = main.current?.querySelector<HTMLElement>('.lib-wave[data-on]')
      if (el && wave && el.duration > 0) wave.style.setProperty('--past', (el.currentTime / el.duration) * 100 + '%')
      if (!playing.paused) frame = requestAnimationFrame(next)
    }
    next()
    return () => cancelAnimationFrame(frame)
  }, [playing])
  function play(asset: Asset, from?: number) {
    const el = player.current
    if (!el || !data) return
    if (active.current === asset.id && !el.paused && from === undefined) return el.pause()
    if (playback !== el) playback?.pause()
    playback = el
    if (active.current !== asset.id) {
      active.current = asset.id
      el.src = url(asset.file, data.index.version)
    }
    if (from !== undefined) el.currentTime = from * (asset.seconds ?? 0)
    else if (el.ended) el.currentTime = 0
    setError('')
    void el.play().then(update, (err) => {
      if (err.name !== 'AbortError' && active.current === asset.id) setError('This sound could not play.')
    })
  }
  const version = data?.index.version ?? '',
    label = graphics ? 'Search graphics' : 'Search sounds',
    source = data?.index.sources.find((v) => v.id === preview?.source)
  const tile = (asset: Asset) => (
    <article className="lib-tile" key={asset.id} data-fills={/^(Patterns|Backgrounds)$/.test(asset.group) || undefined} data-chosen={asset === preview || undefined}>
      <button
        className="lib-thumb"
        type="button"
        title={asset.title}
        aria-label={(add ? 'Add ' : 'Preview ') + asset.title}
        draggable={!!drag}
        onDragStart={(e) => {
          drag?.(e, asset, version)
          remember(asset)
        }}
        onClick={() => (add ? void use(asset, 'add') : show(asset))}
      >
        <img src={url(asset.file, version)} alt="" loading="lazy" decoding="async" draggable={false} />
      </button>
      {add && !!asset.colors?.length && (
        <Button className="lib-paint" tip={'Change colors of ' + asset.title} onClick={() => show(asset)}>
          <Palette />
        </Button>
      )}
      <span aria-hidden="true">{asset.title}</span>
    </article>
  )
  const row = (asset: Asset) => {
    const on = playing?.id === asset.id,
      runs = on && !playing.paused
    return (
      <article className="lib-sound" key={asset.id} data-on={on || undefined}>
        <Button className="lib-play" tip={(runs ? 'Pause ' : 'Play ') + asset.title} onClick={() => play(asset)}>
          {runs ? <Pause /> : <Play />}
        </Button>
        <div>
          <b>{asset.title}</b>
          {(asset.mood || search || group === 'recent') && <small>{asset.mood ?? asset.group}</small>}
        </div>
        {/* Pointers can start in the middle. With the keyboard, the button plays it. */}
        <svg
          className="lib-wave"
          data-on={on || undefined}
          viewBox="0 0 144 36"
          preserveAspectRatio="none"
          aria-hidden="true"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            play(asset, (e.clientX - box.left) / box.width)
          }}
        >
          {['', 'past'].map(
            (part) =>
              (!part || on) && (
                <path key={part} className={part} d={Array.from(asset.wave ?? '', (v, i) => { const h = Math.max(2, Number.parseInt(v, 36)); return `M${i * 3 + 1} ${(36 - h) / 2}v${h}` }).join('')} />
              ),
          )}
        </svg>
        <small>{duration(asset.seconds)}</small>
        <Button disabled={busy === asset.id} onClick={() => void use(asset, add ? 'add' : 'save')} tip={(add ? 'Add ' : 'Download ') + asset.title}>
          {add ? <Plus /> : <Download />}
        </Button>
      </article>
    )
  }
  const draw = graphics ? tile : row,
    look = graphics ? 'lib-tiles' : 'lib-sounds'
  return (
    <Room
      data-shelf={shelf}
      data-picker={add ? '' : undefined}
      find={query === undefined && <Find label={label} value={text} type={(v) => { if (!text) setGroup(''); setText(v) }} />}
      groups={!query?.trim() && data && <Groups label={graphics ? 'Graphic groups' : 'Sound groups'} value={group} pick={setGroup} list={groups} />}
    >
      <div ref={main} className="lib-list">
        {error && (
          <p role="alert">
            {error}{' '}
            {!data && (
              <Button
                className="w-text"
                onClick={() => {
                  setError('')
                  retry(tryAgain + 1)
                }}
              >
                Try again
              </Button>
            )}
          </p>
        )}
        {!graphics && <audio ref={player} preload="none" onPlay={update} onPause={update} onEnded={update} onError={() => {
          if (!active.current || !player.current?.getAttribute('src')) return
          setPlaying(undefined)
          setError('This sound could not play.')
        }} />}
        <p className="lib-status" role="status">
          {status || (data ? (whole ? '' : matches.length + ' in ' + (group === 'recent' ? 'recently used' : group || (graphics ? 'graphics' : 'sounds'))) : error ? '' : 'Loading…')}
        </p>
        {data && !matches.length && !(group === 'Yours' && !search) && <p>{group === 'recent' && !search ? 'What you use appears here.' : 'Nothing found. Try another word' + (group ? ' or another group.' : '.')}</p>}
        {data && whole
          ? data.index.shelves[shelf].groups.filter((g) => inside.includes(g.name)).map(({ name, count }) => {
              const mine = name === 'Yours',
                first = data.list.filter((a) => a.group === name).slice(0, graphics ? across - +mine : 4)
              return (
                <section key={name}>
                  <header>
                    <h3>{name}</h3>
                    {count > first.length && (
                      <button type="button" className="lib-all" aria-label={'All ' + count + ' in ' + name} onClick={() => setGroup(name)}>
                        See all <small>{count}</small>
                      </button>
                    )}
                  </header>
                  <div className={look}>
                    {mine && <Bring shelf={shelf} />}
                    {first.map(draw)}
                  </div>
                </section>
              )
            })
          : <div className={look}>
              {group === 'Yours' && !search && <Bring shelf={shelf} />}
              {matches.slice(0, limit).map(draw)}
            </div>}
        {!whole && limit < matches.length && (
          <div ref={tail}>
            <Button onClick={() => setLimit(limit + pageSize)}>Show more</Button>
          </div>
        )}
      </div>
      {preview && (
        <aside
          ref={side}
          tabIndex={-1}
          className="lib-side"
          role="dialog"
          aria-label={preview.title}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.stopPropagation()
            e.preventDefault()
            show()
          }}
        >
          <header>
            <h2>{preview.title}</h2>
            <Button tip="Close" onClick={() => show()}>
              {add ? <ArrowLeft /> : <X />}
            </Button>
          </header>
          <img src={previewUrl || url(preview.file, version)} alt={preview.title} />
          {!!preview.colors?.length && (
            <div className="lib-colors" role="group" aria-label="Colors">
              {preview.colors.map((color, i) => (
                <input
                  key={color}
                  type="color"
                  aria-label={'Color ' + (i + 1)}
                  value={colors[color] ?? (color.length === 4 ? '#' + [...color.slice(1)].map((c) => c + c).join('') : color)}
                  onChange={(e) => setColors({ ...colors, [color]: e.target.value })}
                />
              ))}
              {Object.keys(colors).length > 0 && (
                <Button className="w-text" onClick={() => { setColors({}); setPreviewUrl('') }}>
                  Reset
                </Button>
              )}
            </div>
          )}
          {add ? (
            <Button className="w-main" disabled={!!busy} onClick={() => void use(preview, 'add')}>
              Add
            </Button>
          ) : (
            <>
              {(preview.mime ?? 'svg').includes('svg') && (
                <Button className="w-main" disabled={!!busy} onClick={() => void use(preview, 'copy')}>
                  <Copy /> Copy SVG
                </Button>
              )}
              <div>
                <Button disabled={!!busy} onClick={() => void use(preview, 'save')}>
                  <Download /> {(preview.mime ?? 'svg').includes('svg') ? 'SVG' : 'File'}
                </Button>
                <Button disabled={!!busy} onClick={() => void use(preview, 'picture')}>
                  <Download /> PNG
                </Button>
              </div>
            </>
          )}
          {source && source.id !== 'hyperflow' && (
            <small>
              {preview.tags[0] === 'logo' ? 'A trademark of its owner. ' : ''}From <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a>, {source.licence}
            </small>
          )}
        </aside>
      )}
    </Room>
  )
}
