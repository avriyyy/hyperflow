import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Copy, MessageSquarePlus, ChartSpline, Gauge, Pause, Play as Start, RotateCcw, ScrollText, Send, SquareTerminal, Square, Trash2, X } from 'lucide-react'
import { Button, Dialog, Section, Select, toast } from '../../work/parts'
import { insertDraft } from '../../work/desk'
import { Control, type Answer } from './control-view'
import type { Knob } from './control'
import type { Setting } from './kit'
import type { PartItem } from './net'
import { partOf } from './parts/index'
import { usePlay, type LoopNow, type Play } from './play'

const mb = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB')
const clock = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
const tried = (p: Promise<unknown>) => void p.catch((e) => toast.show(e instanceof Error ? e.message : String(e)))

// Run, or what runs and how it keeps up.
export function RunBar({ play }: { play: Play }) {
  usePlay(play)
  const { now } = play
  if (play.busy)
    return (
      <div className="circuit-run" role="status">
        <i className="circuit-share" style={{ '--share': now.share ?? 0 } as never} data-sure={now.share !== undefined || undefined} />
        <span title={now.step}>{now.step}</span>
        <Button tip="Stop" onClick={() => tried(play.ask({ do: 'stop' }))}>
          <X />
        </Button>
      </div>
    )
  const slow = now.state === 'running' && play.rate < 0.85
  if (!play.on)
    return (
      <div className="circuit-run">
        <Button className="circuit-go" tip="Run the circuit" keys="F5" onClick={() => tried(play.start())}>
          <Start />
          Run
        </Button>
        {now.needs && <Needs play={play} />}
      </div>
    )
  return (
    <div className="circuit-run">
      <Button tip="Stop" keys="F5" className="circuit-stop" onClick={() => tried(play.ask({ do: 'stop' }))}>
        <Square />
      </Button>
      <Button tip={now.state === 'paused' ? 'Go on' : 'Pause'} onClick={() => tried(play.ask({ do: 'pause', on: now.state !== 'paused' }))}>
        {now.state === 'paused' ? <Start /> : <Pause />}
      </Button>
      <Button tip="Press reset on the boards" onClick={() => tried(play.ask({ do: 'reset' }))}>
        <RotateCcw />
      </Button>
      <time data-slow={slow || undefined} style={{ '--rate': play.rate } as CSSProperties} title={slow ? `${Math.round(play.rate * 20) * 5}% of the speed of a real board, because this computer is busy. The results stay right.` : 'Time on the board'}>
        {clock(play.at)}
      </time>
      {play.stale && (
        <Button className="w-text" onClick={() => tried(play.start())}>
          Run the changes
        </Button>
      )}
    </div>
  )
}
function Needs({ play }: { play: Play }) {
  const all = play.now.needs!,
    sum = all.reduce((n, v) => n + (v.bytes ?? 0), 0)
  return (
    <Dialog title="One download before the first run" close={() => play.tell(() => (play.now = { ...play.now, needs: undefined }))}>
      <ul className="circuit-needs">
        {all.map((n) => (
          <li key={n.id}>
            <b>{n.name}</b>
            <span>{n.why}</span>
            {n.bytes && <em>{mb(n.bytes)}</em>}
          </li>
        ))}
      </ul>
      <p className="circuit-about">They come from their makers and stay on this computer. Everything runs without internet afterwards.</p>
      <footer className="circuit-foot">
        <Button className="w-main" onClick={() => tried(play.ask({ do: 'get' }))}>
          Download{sum ? ' ' + mb(sum) : ''}
        </Button>
      </footer>
    </Dialog>
  )
}

// What the boards say, below the drawing.
export function Drawer({ play, boards, loops, world, close, go, keep }: { play: Play; loops: LoopNow[]; world: Answer[]; keep(loop: LoopNow, knob: Knob, value: number, gain?: 'p' | 'i' | 'd'): boolean; boards: { id: string; name: string }[]; close(): void; go(board: string, file: string, line: number): void }) {
  usePlay(play)
  const [tab, pick] = useState<'serial' | 'plot' | 'control' | 'build'>(() => (play.now.state === 'failed' ? 'build' : 'serial')),
    [chosen, choose] = useState(boards[0]?.id),
    board = boards.some((b) => b.id === chosen) ? chosen : boards[0]?.id
  useEffect(() => {
    if (play.now.state === 'failed') pick('build')
    else if (play.now.state === 'running') pick((t) => (t === 'build' ? 'serial' : t))
  }, [play.now.state])
  return (
    <section className="circuit-drawer" aria-label="What the boards say">
      <header>
        {(
          [
            ['serial', 'Serial', SquareTerminal],
            ['plot', 'Plotter', ChartSpline],
            ...(loops.length ? [['control', 'Control', Gauge] as const] : []),
            ['build', 'Build', ScrollText],
          ] as const
        ).map(([v, label, Icon]) => (
          <button type="button" key={v} aria-pressed={tab === v} onClick={() => pick(v)}>
            <Icon />
            {label}
          </button>
        ))}
        <span />
        {boards.length > 1 && (tab === 'serial' || tab === 'plot') && <Select label="Board" bare value={board} options={boards.map((b) => ({ value: b.id, label: b.name }))} set={choose} />}
        {(tab === 'serial' || tab === 'plot') && (
          <Button
            tip="Clear"
            onClick={() => {
              if (board) play.serial.delete(board)
              play.tell()
            }}
          >
            <Trash2 />
          </Button>
        )}
        <Button tip="Close" onClick={close}>
          <X />
        </Button>
      </header>
      {tab === 'serial' ? <Serial key={board} play={play} board={board} /> : tab === 'plot' ? <Plot key={board} play={play} board={board} /> : tab === 'control' && loops.length ? <Control {...{ play, loops, world, go, keep }} /> : <Build play={play} boards={boards} go={go} />}
    </section>
  )
}
function Serial({ play, board }: { play: Play; board?: string }) {
  const at = useRef<HTMLPreElement>(null),
    [text, type] = useState('')
  useLayoutEffect(() => {
    let frame = 0
    const draw = () => {
      frame = 0
      const el = at.current
      if (!el) return
      const stays = el.scrollHeight - el.scrollTop - el.clientHeight < 30
      el.textContent = (board && play.serial.get(board)) || ''
      if (stays) el.scrollTop = el.scrollHeight
    }
    draw()
    const stop = play.read(() => (frame ||= requestAnimationFrame(draw)))
    return () => (cancelAnimationFrame(frame), stop())
  }, [play, board, play.serial.has(board ?? '')])
  return (
    <>
      <pre ref={at} tabIndex={0} aria-label="Serial monitor" data-empty={play.on ? 'Nothing was printed yet.' : 'What the program prints with Serial appears here.'} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!board || !play.on) return
          tried(play.ask({ do: 'send', board, text: text + '\n' }))
          type('')
        }}
      >
        <input value={text} onChange={(e) => type(e.target.value)} placeholder="Send to the board" aria-label="Send to the board" disabled={!play.on} />
        <Button tip="Send" type="submit" disabled={!play.on}>
          <Send />
        </Button>
      </form>
    </>
  )
}
const inks = ['#e2307c', '#2b7fff', '#12a150', '#f08c00', '#8b5cf6', '#0ea5b7']
// "t:21.5 h:60" and "21.5,60" are both numbers over time.
export function plotted(text: string, most = 400) {
  const names: string[] = [],
    rows: Record<string, number>[] = []
  for (const line of text.split('\n').slice(-most - 1, -1)) {
    const row: Record<string, number> = {}
    let n = 0
    for (const m of line.matchAll(/(?:([A-Za-z_][\w ]{0,20}?)\s*[:=]\s*)?(-?\d+(?:\.\d+)?)(?=[\s,;°%A-Za-z]|$)/g)) {
      const name = m[1]?.trim() || 'Value ' + ++n
      if (Object.keys(row).length < inks.length) row[name] = Number(m[2])
      if (!names.includes(name) && names.length < inks.length) names.push(name)
    }
    if (Object.keys(row).length) rows.push(row)
  }
  return { names, rows }
}
// Lines at round numbers behind a plot. `below` is room for something under it.
export function rule(c: CanvasRenderingContext2D, el: HTMLCanvasElement, all: number[], below = 0) {
  const w = el.clientWidth,
    h = el.clientHeight - below,
    style = getComputedStyle(el),
    x0 = 48
  let low = Math.min(...all),
    high = Math.max(...all)
  if (high - low < 1e-9) ((low -= 1), (high += 1))
  const step = [1, 2, 5, 10].map((n) => n * 10 ** Math.floor(Math.log10((high - low) / 4))).find((n) => (high - low) / n <= 5) ?? 1
  low = Math.floor(low / step) * step
  high = Math.ceil(high / step) * step
  const y = (v: number) => h - 14 - ((v - low) / (high - low)) * (h - 48)
  c.font = '11px Inter, sans-serif'
  c.textAlign = 'right'
  c.textBaseline = 'middle'
  for (let v = low; v <= high + step / 2; v += step) {
    c.strokeStyle = style.getPropertyValue('--w-line')
    c.lineWidth = 1
    c.beginPath()
    c.moveTo(x0, Math.round(y(v)) + 0.5)
    c.lineTo(w - 14, Math.round(y(v)) + 0.5)
    c.stroke()
    c.fillStyle = style.color
    c.fillText(String(+v.toPrecision(6)), x0 - 8, y(v))
  }
  return { x0, y }
}
function Plot({ play, board }: { play: Play; board?: string }) {
  const at = useRef<HTMLCanvasElement>(null),
    [names, name] = useState<string[]>([])
  useLayoutEffect(() => {
    let frame = 0
    const draw = () => {
      frame = 0
      const el = at.current
      if (!el) return
      const { names, rows } = plotted((board && play.serial.get(board)) || '')
      name((was) => (was.join() === names.join() ? was : names))
      const w = el.clientWidth,
        h = el.clientHeight,
        k = devicePixelRatio,
        c = el.getContext('2d')!
      if (el.width !== w * k || el.height !== h * k) ((el.width = w * k), (el.height = h * k))
      c.setTransform(k, 0, 0, k, 0, 0)
      c.clearRect(0, 0, w, h)
      const all = rows.flatMap((r) => Object.values(r))
      if (!all.length) return
      const { x0, y } = rule(c, el, all),
        x = (i: number) => x0 + (i / Math.max(rows.length - 1, 40)) * (w - x0 - 14)
      names.forEach((n, i) => {
        c.strokeStyle = inks[i]
        c.lineWidth = 1.8
        c.lineJoin = 'round'
        c.beginPath()
        let on = false
        rows.forEach((r, j) => {
          if (r[n] === undefined) return
          if (on) c.lineTo(x(j), y(r[n]))
          else c.moveTo(x(j), y(r[n]))
          on = true
        })
        c.stroke()
      })
    }
    draw()
    const stop = play.read(() => (frame ||= requestAnimationFrame(draw))),
      size = new ResizeObserver(draw)
    size.observe(at.current!)
    return () => (cancelAnimationFrame(frame), stop(), size.disconnect())
  }, [play, board])
  return (
    <div className="circuit-plot">
      {names.length ? (
        <ul>
          {names.map((n, i) => (
            <li key={n}>
              <i style={{ background: inks[i] }} />
              {n}
            </li>
          ))}
        </ul>
      ) : (
        <p>Numbers that the program prints become lines here, such as Serial.println("temperature:" + String(t)).</p>
      )}
      <canvas ref={at} role="img" aria-label={'Plot of ' + names.join(', ')} />
    </div>
  )
}
function Build({ play, boards, go }: { play: Play; boards: { id: string; name: string }[]; go(board: string, file: string, line: number): void }) {
  const made = boards.flatMap((b) => (play.now.boards[b.id] ? [{ ...b, ...play.now.boards[b.id] }] : []))
  const failed = play.now.state === 'failed'
  const details = [
    play.now.why,
    ...play.said.map(s => s.text),
    ...made.filter(b => b.troubles.length).map(b => [b.name, ...b.troubles.map(t =>
      [t.line ? t.file + ':' + t.line + (t.column ? ':' + t.column : '') : 'Build', t.level, t.from ?? t.text, t.hint].filter(Boolean).join(' · ')
    )].join('\n')),
  ].filter(Boolean).join('\n')
  return (
    <div className="circuit-build">
      {details && <div className="circuit-build-actions">
        <Button onClick={() => tried(navigator.clipboard.writeText(details).then(() => { toast.show('Build details copied') }))}>
          <Copy /> {failed ? 'Copy error' : 'Copy details'}
        </Button>
        <Button onClick={() => insertDraft(play.file.id, 'Please check this circuit build and fix the reported issues.\n\n' + details)}>
          <MessageSquarePlus /> Add to prompt
        </Button>
      </div>}
      {play.now.why && <p data-level="error">{play.now.why}</p>}
      {play.said.map((s, i) => (
        <p key={i}>{s.text}</p>
      ))}
      {made.map((b) => (
        <div key={b.id}>
          <h3>
            {b.name}
            {b.flash && <small>{Math.round((b.flash.used / b.flash.max) * 100)} % of the program memory{b.ram && b.ram.max ? `, ${Math.round((b.ram.used / b.ram.max) * 100)} % of the working memory` : ''}</small>}
          </h3>
          {b.troubles.map((t, i) => (
            <button type="button" key={i} data-level={t.level} disabled={!t.line} onClick={() => go(b.id, t.file, t.line)}>
              <b>{t.line ? t.file + ':' + t.line : 'Build'}</b>
              <span>
                {t.text}
                {t.hint && <em>{t.hint}</em>}
              </span>
            </button>
          ))}
          {b.log && (
            <details>
              <summary>Everything the compiler said</summary>
              <pre>{b.log}</pre>
            </details>
          )}
        </div>
      ))}
      {!made.length && !play.now.why && !play.said.length && <p>What the compiler says appears here.</p>}
    </div>
  )
}

// What a sensor feels and how far a knob is turned, while it runs.
export function Feels({ play, item }: { play: Play; item: PartItem }) {
  usePlay(play)
  const all = Object.entries(partOf.get(item.part)?.feels ?? {})
  if (!play.on || !all.length) return null
  return (
    <Section title="While it runs">
      {all.map(([name, s]) => (
        <Feel key={name} s={s} value={play.feels.get(item.id + '.' + name) ?? s.start} set={(v) => play.feel(item.id, name, v)} />
      ))}
    </Section>
  )
}
function Feel({ s, value, set }: { s: Setting; value: string | number; set(v: string | number): void }) {
  if (s.kind === 'choice') return <Select label={s.label} value={String(value)} options={s.choices.map(([v, label]) => ({ value: v, label }))} set={set} />
  // Light and other things that go over many sizes move evenly on a slider when it counts in powers.
  const wide = s.min >= 0 && s.max / Math.max(s.start, 1) > 30,
    to = (v: number) => (wide ? Math.log1p(v - s.min) / Math.log1p(s.max - s.min) : (v - s.min) / (s.max - s.min)),
    from = (p: number) => (wide ? Math.expm1(p * Math.log1p(s.max - s.min)) + s.min : s.min + p * (s.max - s.min)),
    step = s.max - s.min > 60 ? 1 : 0.1,
    now = Number(value)
  return (
    <label className="circuit-feel">
      <span>{s.label}</span>
      <output>
        {now} {s.unit}
      </output>
      <input
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={to(now)}
        style={{ '--at': to(now) } as never}
        aria-valuetext={now + ' ' + s.unit}
        onChange={(e) => set(Number((Math.round(from(+e.target.value) / step) * step).toFixed(1)))}
      />
    </label>
  )
}
