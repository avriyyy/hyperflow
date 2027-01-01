import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play } from 'lucide-react'

const length = 3.2
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const eases: [string, (t: number) => number][] = [
  ['Smooth', (t) => 1 - Math.pow(1 - t, 4)],
  ['Spring', (t) => (t === 0 || t === 1 ? t : Math.pow(2, -9 * t) * Math.sin(((t * 9 - 0.75) * 2 * Math.PI) / 3) + 1)],
  ['Heavy', (t) => (t < 0.5 ? 8 * t ** 4 : 1 - Math.pow(-2 * t + 2, 4) / 2)],
  ['Even', (t) => t],
]
// When each part comes in, in seconds.
const clips: [string, number, number][] = [
  ['Shape', 0, 0.9],
  ['Say hi', 0.45, 0.8],
  ['to', 0.6, 0.8],
  ['Hyperflow', 0.75, 0.8],
  ['Line', 1.5, 0.7],
  ['Words', 1.8, 0.7],
]
export default function Try() {
  const [t, set] = useState(2.6),
    [ease, choose] = useState(eases[0]),
    [playing, play] = useState(false)
  const stage = useRef<HTMLDivElement>(null),
    clock = useRef(t)
  const seek = (v: number) => {
    clock.current = v
    set(v)
  }
  // It starts by itself the first time it is seen.
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const watch = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        watch.disconnect()
        seek(0)
        play(true)
      },
      { threshold: 0.6 },
    )
    watch.observe(stage.current!)
    return () => watch.disconnect()
  }, [])
  useEffect(() => {
    if (!playing) return
    let frame = 0,
      before = performance.now()
    const run = (now: number) => {
      seek(Math.min(length, clock.current + (now - before) / 1000))
      before = now
      if (clock.current < length) frame = requestAnimationFrame(run)
      else play(false)
    }
    frame = requestAnimationFrame(run)
    return () => cancelAnimationFrame(frame)
  }, [playing])
  const start = () => {
    if (t >= length - 0.01) seek(0)
    play(!playing)
  }
  const p = (i: number) => ease[1](clamp((t - clips[i][1]) / clips[i][2]))
  const word = (i: number) => ({ transform: `translateY(${(1 - p(i)) * 110}%)` })
  return (
    <div className="try-motion">
      <div className="motion-stage" ref={stage} role="img" aria-label="An animated title: Say hi to Hyperflow, one place for all your files">
        <i className="motion-shape" style={{ transform: `translate(-50%, -50%) scale(${Math.max(0, p(0))}) rotate(${(1 - p(0)) * -40}deg)` }} />
        <b>
          {[1, 2, 3].map((i) => (
            <span key={i}>
              <em style={word(i)}>{clips[i][0]}</em>
            </span>
          ))}
        </b>
        <i className="motion-line" style={{ transform: `scaleX(${Math.max(0, p(4))})` }} />
        <p style={{ opacity: clamp(p(5)), transform: `translateX(${(1 - p(5)) * 40}px)` }}>One place for all your files</p>
      </div>
      <div className="motion-bench">
        <div className="motion-keys">
          <button type="button" className="go" onClick={start} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause /> : <Play />}
          </button>
          <output>{t.toFixed(2)} s</output>
          <div role="radiogroup" aria-label="Ease">
            {eases.map((e) => (
              <label key={e[0]} className="face">
                <input
                  type="radio"
                  name="try-ease"
                  checked={e === ease}
                  onChange={() => {
                    choose(e)
                    seek(0)
                    play(true)
                  }}
                />
                {e[0]}
              </label>
            ))}
          </div>
        </div>
        <div className="motion-tracks" style={{ '--t': t / length } as CSSProperties}>
          {clips.map(([name, from, long]) => (
            <span key={name} style={{ marginLeft: (from / length) * 100 + '%' }}>
              <i style={{ width: `calc(${long / (length - from)} * 100%)` }} />
              {name}
            </span>
          ))}
          <input
            type="range"
            min={0}
            max={length}
            step={0.02}
            value={t}
            aria-label="Playhead"
            aria-valuetext={t.toFixed(2) + ' seconds'}
            onChange={(e) => {
              play(false)
              seek(Number(e.target.value))
            }}
          />
          <b aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}
