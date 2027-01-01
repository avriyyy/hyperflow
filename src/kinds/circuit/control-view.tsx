import { useLayoutEffect, useRef, useState } from 'react'
import { Button, Select, Switch, toast } from '../../work/parts'
import { judge, type Knob, type Moment } from './control'
import { rule } from './run'
import { usePlay, type LoopNow, type Play } from './play'

const inks = { value: '#e2307c', limit: '#2b7fff', output: '#12a150' }
const kinds = { threshold: 'Limit', hysteresis: 'Two limits', pid: 'PID' }
const round = (v: number) => String(+v.toPrecision(Math.abs(v) >= 1000 ? 5 : 4))
const seconds = (v: number) => (v < 1 ? Math.round(v * 1000) + ' ms' : +v.toPrecision(3) + ' s')

// What a loop measured, as moments a person can judge.
function momentsOf(play: Play, l: LoopNow): Moment[] {
  const { slots } = l
  return (play.loops.get(l.board) ?? []).map(({ t, v }) => ({ t, value: v[slots.value], target: v[slots.limits.at(-1)!], ...(slots.limits.length > 1 && { low: v[slots.limits[0]] }), ...(slots.output !== undefined && { output: v[slots.output] }) }))
}

// A program that keeps something at a value: the plot, what it says about the loop, and its numbers to turn while it runs.
export type Answer = { label: string; on: boolean; set(on: boolean): void }
export function Control({ play, loops, world, go, keep }: { play: Play; loops: LoopNow[]; world: Answer[]; go(board: string, file: string, line: number): void; keep(loop: LoopNow, knob: Knob, value: number, gain?: 'p' | 'i' | 'd'): boolean }) {
  usePlay(play)
  const [chosen, choose] = useState(0),
    l = loops[chosen] ?? loops[0],
    at = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    let frame = 0
    const draw = () => {
      frame = 0
      const el = at.current
      if (!el) return
      const w = el.clientWidth,
        h = el.clientHeight,
        k = devicePixelRatio,
        c = el.getContext('2d')!,
        all = momentsOf(play, l).slice(-1200)
      if (el.width !== w * k || el.height !== h * k) ((el.width = w * k), (el.height = h * k))
      c.setTransform(k, 0, 0, k, 0, 0)
      c.clearRect(0, 0, w, h)
      if (all.length < 2) return
      const strip = l.slots.output === undefined ? 0 : 30,
        numbers = all.flatMap((m) => [m.value, m.target, ...(m.low === undefined ? [] : [m.low])]).filter(Number.isFinite),
        { x0, y } = rule(c, el, numbers, strip),
        from = all[0].t,
        span = Math.max(all.at(-1)!.t - from, 5),
        x = (t: number) => x0 + ((t - from) / span) * (w - x0 - 14)
      const line = (ink: string, of: (m: Moment) => number | undefined, dash: number[] = []) => {
        c.strokeStyle = ink
        c.lineWidth = dash.length ? 1.4 : 1.8
        c.setLineDash(dash)
        c.lineJoin = 'round'
        c.beginPath()
        let on = false
        for (const m of all) {
          const v = of(m)
          if (v === undefined || !Number.isFinite(v)) on = false
          else {
            if (on) c.lineTo(x(m.t), y(v))
            else c.moveTo(x(m.t), y(v))
            on = true
          }
        }
        c.stroke()
        c.setLineDash([])
      }
      line(inks.limit, (m) => m.target, [5, 4])
      line(inks.limit, (m) => m.low, [5, 4])
      line(inks.value, (m) => m.value)
      if (strip) {
        const top = Math.max(1, ...all.map((m) => m.output ?? 0)),
          low = h - 10
        c.fillStyle = inks.output
        c.globalAlpha = 0.75
        c.beginPath()
        c.moveTo(x(from), low)
        let was = 0
        for (const m of all) {
          c.lineTo(x(m.t), low - was)
          was = (Math.max(0, m.output ?? 0) / top) * (strip - 12)
          c.lineTo(x(m.t), low - was)
        }
        c.lineTo(x(all.at(-1)!.t), low)
        c.fill()
        c.globalAlpha = 1
      }
    }
    draw()
    const stop = play.read(() => (frame ||= requestAnimationFrame(draw))),
      size = new ResizeObserver(draw)
    size.observe(at.current!)
    return () => (cancelAnimationFrame(frame), stop(), size.disconnect())
  }, [play, l])

  const all = momentsOf(play, l),
    v = judge(l.kind, all.slice(-1200)),
    last = all.at(-1),
    facts: [string, string][] =
      l.kind === 'pid'
        ? [
            ['Rise', v.rise === undefined ? '' : seconds(v.rise)],
            ['Overshoot', v.overshoot === undefined ? '' : round(v.overshoot) + ' %'],
            ['Settled after', v.settle === undefined ? '' : seconds(v.settle)],
            ['Error left', v.error === undefined ? '' : round(v.error)],
          ]
        : [['Switches', v.switches === undefined ? '' : round(v.switches) + ' a minute']]
  return (
    <div className="circuit-control">
      <div className="circuit-plot">
        <ul>
          <li>
            <i style={{ background: inks.value }} />
            {l.value.name} {last && round(last.value)}
          </li>
          <li>
            <i style={{ background: inks.limit }} />
            {l.kind === 'pid' ? 'Target' : l.limits.length > 1 ? 'Limits' : 'Limit'}
          </li>
          {l.output && (
            <li>
              <i style={{ background: inks.output }} />
              {/^A?\d/.test(l.output.pin) ? 'Pin ' + l.output.pin : l.output.pin}
            </li>
          )}
        </ul>
        {!all.length && <p>{play.on ? 'Waiting for the first number.' : 'Run the circuit, and ' + l.value.name + ' is drawn here against its ' + (l.kind === 'pid' ? 'target.' : 'limit.')}</p>}
        <canvas ref={at} role="img" aria-label={`Plot of ${l.value.name} and its ${l.kind === 'pid' ? 'target' : 'limits'}`} />
      </div>
      <aside>
        <header>
          {loops.length > 1 ? <Select label="Loop" bare value={String(chosen)} options={loops.map((o, i) => ({ value: String(i), label: kinds[o.kind] + ' for ' + o.value.name }))} set={(n) => choose(+n)} /> : <b>{kinds[l.kind]}</b>}
          <button type="button" className="circuit-line" onClick={() => go(l.board, l.file, l.line)}>
            {l.file}:{l.line}
          </button>
        </header>
        {facts.some(([, x]) => x) && (
          <dl>
            {facts.map(([name, x]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{x || '…'}</dd>
              </div>
            ))}
          </dl>
        )}
        {!!v.gap && l.kind === 'threshold' && (
          <p>
            {l.value.name} shakes around the limit. Switch on and off {round(v.gap)} apart, and it calms down.
          </p>
        )}
        {(['p', 'i', 'd'] as const).map((g) => l.gains?.[g] && l.slots.gains[g] !== undefined && <Turn key={g} {...{ play, l, keep }} knob={l.gains[g]!} slot={l.slots.gains[g]!} label={'K' + g} gain={g} />)}
        {l.limits.map((k, i) => (
          <Turn key={k.name} {...{ play, l, keep }} knob={k} slot={l.slots.limits[i]} label={l.kind === 'pid' ? 'Target' : /^-?[\d.]/.test(k.name) ? 'Limit' : k.name} />
        ))}
        {world.length > 0 && (
          <div className="circuit-answers">
            {world.map((a) => (
              <Switch key={a.label} label={a.label} on={a.on} set={a.set} />
            ))}
          </div>
        )}
      </aside>
    </div>
  )
}
function Turn({ play, l, knob, slot, label, gain, keep }: { play: Play; l: LoopNow; knob: Knob; slot: number; label: string; gain?: 'p' | 'i' | 'd'; keep(loop: LoopNow, knob: Knob, value: number, gain?: 'p' | 'i' | 'd'): boolean }) {
  const key = l.board + '.' + slot,
    turned = play.turned.get(key),
    now = turned ?? knob.value ?? play.loops.get(l.board)?.at(-1)?.v[slot]
  const [kept, setKept] = useState<number>()
  // The range stays while the thumb moves.
  const middle = useRef(knob.value || now)
  middle.current ||= now
  if (now === undefined) return null
  const most = Math.max(Math.abs(middle.current || 1) * (gain ? 4 : 2), 1e-3),
    least = now < 0 ? -most : 0,
    share = Math.min(1, Math.max(0, (now - least) / (most - least)))
  return (
    <label className="circuit-feel">
      <span>{label}</span>
      <output>
        {round(now)}
        {turned !== undefined && turned !== knob.value && turned !== kept && (
          <Button className="w-text" title="Write it into the program" onClick={() => (keep(l, knob, turned, gain) ? setKept(turned) : toast.show('This number is made of others. Change it in the program.'))}>
            Keep
          </Button>
        )}
      </output>
      <input type="range" min={0} max={1} step={0.002} value={share} disabled={!play.on || !l.live} style={{ '--at': share } as never} aria-valuetext={round(now)} onChange={(e) => play.turn(l.board, slot, +(least + +e.target.value * (most - least)).toPrecision(3))} />
    </label>
  )
}
