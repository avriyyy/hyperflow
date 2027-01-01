import { beats, sound } from './media'
import { keyed } from './timeline'
import { useState } from 'react'
import { ArrowDown, ArrowUp, CodeXml, Diamond, Plus, Trash2 } from 'lucide-react'
import type { EditorProps } from '../../work/editor'
import { newId, slot } from '../../work/model'
import { Linked } from '../../work/part-picker'
import { Button, Num, Props, Row, Section, Select, Switch, Text, toast } from '../../work/parts'
import { Font } from '../../work/font'
import { blends, emphases, loops, looks, properties, shapes, transitions, ways } from './catalog'
import { Effects } from './effects'
import { Amount, At, Fill, Paint, Swatches, choices, named, toggleKey, trackOf, words, type Panel } from './fields'
import { arrange, box, clamp, nameOf, span, type Cut, type Project } from './timeline'
import type { Ease, Layer } from './schema'
import { shows } from './groups'
import { paths } from './paths'
import { pickFile } from './pick'
import { Renderer } from './renderer'
import { ink, open as openShape } from './shapes'
import { delayOf, enterOf, leaveOf, unitOf } from './text'

const presets: Record<string, number[]> = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] }
const easeNames = choices(['linear', 'in', 'out', 'smooth', 'spring', 'back', 'bounce', 'elastic', 'hold', 'curve'])
function Curve({ ease, set }: { ease: Ease; set: (v: Ease) => void }) {
  const points = Array.isArray(ease) ? ease : [0.25, 0.1, 0.25, 1]
  const change = (i: number, v: number) => {
    const next = [...points]
    next[i] = v
    set(next as Ease)
  }
  return (
    <>
      <Select
        label="Ease"
        value={Array.isArray(ease) ? 'curve' : ease}
        options={easeNames}
        set={(v) => set(v === 'curve' ? [0.25, 0.1, 0.25, 1] : (v as Ease))}
      />
      {Array.isArray(ease) && (
        <>
          <svg className="motion-curve" viewBox="-8 -8 216 116">
            <path
              d={`M0 100 C${ease[0] * 200} ${100 - ease[1] * 100} ${ease[2] * 200} ${100 - ease[3] * 100} 200 0`}
              stroke="var(--w-accent)"
              fill="none"
              strokeWidth="2"
            />
            {[0, 2].map((i) => (
              <g key={i}>
                <line x1={i ? 200 : 0} y1={i ? 0 : 100} x2={200 * ease[i]} y2={100 - 100 * ease[i + 1]} stroke="currentColor" />
                <circle
                  r="6"
                  fill="var(--w-accent)"
                  cx={200 * ease[i]}
                  cy={100 - 100 * ease[i + 1]}
                  onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
                    const next = [...ease]
                    next[i] = clamp(pt.x / 200)
                    next[i + 1] = clamp(1 - pt.y / 100)
                    set(next as Ease)
                  }}
                />
              </g>
            ))}
          </svg>
          {[0, 2].map((i) => (
            <Row key={i}>
              {[i, i + 1].map((k) => (
                <Num key={k} label={['X1', 'Y1', 'X2', 'Y2'][k]} min={0} max={1} step={0.01} value={points[k]} set={(v) => change(k, v)} />
              ))}
            </Row>
          ))}
        </>
      )}
    </>
  )
}
// A wave through a box, to begin a path with.
const starting = (w: number, h: number) => {
  const [x, y] = [w / 3, h / 2].map(Math.round)
  return `M0 ${y}C${x} 0 ${2 * x} ${Math.round(h)} ${Math.round(w)} ${y}`
}
type Details = EditorProps & {
  p: Project
  cut?: Cut
  item: Layer
  // Where the layer starts to count, and how long what holds it plays.
  base: number
  room: number
  frame: number
  seek: (f: number) => void
  code: () => void
  remove: () => void
  ungroup: () => void
  open: (scene: string) => void
}
function PathText({ label, value, set, needed }: { label: string; value?: string; set: (d: string | null) => void; needed?: boolean }) {
  return (
    <Text
      area
      label={label}
      value={value ?? ''}
      placeholder="M0 0 C40 0 60 100 100 100"
      set={(s) => {
        const d = s.trim()
        if (!d && !needed) return set(null)
        try {
          if (!paths.parse(d).length) throw Error('A path starts with M.')
          set(d)
        } catch (e) {
          toast.show(e instanceof Error ? e.message : 'This is not an SVG path.')
        }
      }}
    />
  )
}
export function Inspector({ file, p, cut, item: l, base, room, frame, brand, seek, code, remove, ungroup, open }: Details) {
  const [track, pick] = useState('x')
  const [custom, ownSize] = useState(false)
  const { film } = p,
    { id, type } = l
  const set = (patch: Record<string, unknown>, join?: string) => file.edit([{ id, set: patch }], 'Changed ' + type, join)
  const field = (name: string) => (v: unknown, j?: string) => set({ [name]: v }, j)
  const number = (k: string, label: string, value: number, min = 0, max = 100000, step = 1) => (
    <Num label={label} value={value} set={(n, j) => field(k)(step === 1 ? Math.round(n) : n, j)} min={min} max={max} step={step} />
  )
  const link = (k: string, label: string, value: string, list: readonly string[]) => (
    <Select label={label} value={value} options={choices(list)} set={field(k)} />
  )
  const start = l.start ?? 0,
    length = span(l, room),
    local = Math.max(0, frame - base - start + (l.offset ?? 0)),
    rect = box(l, film, local)
  const panel: Panel = { l, local, rect, brand, set, track, pick }
  const now = trackOf(panel, track) ?? trackOf({ ...panel, track: 'x' }, 'x')!,
    pt = now.points.find((t) => t.frame === local)
  // Every number of this layer that has keys, and the one that is picked.
  const moving = [
    ...properties.filter((k) => l.keys?.[k]?.length),
    ...(l.effects ?? []).flatMap((e, i) => Object.entries(e.keys ?? {}).flatMap(([k, points]) => (points.length ? [`effects/${i}/${k}`] : []))),
  ] as string[]
  const listed = [...new Set([now.id, ...moving, 'x', 'y', 'w', 'h', 'rotate', 'opacity', 'scale'])]
  async function storeStill() {
    const renderer = new Renderer(file)
    try {
      const still = await renderer.still(p, { ...rect, l, frame: local, remaining: length - 1 - local })
      if (file.get(id) === l) file.edit([{ id, set: { still } }], 'Saved code still')
    } catch (e) {
      toast.show(String(e))
    } finally {
      renderer.close()
    }
  }
  function changeText(value: string) {
    const runs = l.runs ?? [],
      old = runs.map((r) => r.text).join(''),
      text = value.slice(0, 100000)
    if (runs.length <= 1) {
      field('runs')([{ ...runs[0], text }])
      return
    }
    let start = 0,
      end = 0
    while (start < Math.min(old.length, text.length) && old[start] === text[start]) start++
    while (end < Math.min(old.length, text.length) - start && old.at(-1 - end) === text.at(-1 - end)) end++
    let offset = 0,
      added = false
    const next = runs
      .map((r) => {
        const begin = offset
        offset += r.text.length
        const middle = !added && offset >= start
        added ||= middle
        return {
          ...r,
          text:
            r.text.slice(0, Math.max(0, start - begin)) +
            (middle ? text.slice(start, text.length - end) : '') +
            r.text.slice(Math.max(0, old.length - end - begin)),
        }
      })
      .filter((r) => r.text)
    field('runs')(next.length ? next : [{ text: '' }])
  }
  const list = file.in(l.in).filter((i) => i.id !== id && i.type !== 'media' && i.type !== 'film' && (l.in || i.type === 'scene'))
  const index = list.filter((i) => i.at < l.at).length
  const move = (by: number) => {
    field('at')(slot(list, index + by))
    if (type === 'scene') {
      const after = arrange(file.in(), () => []).cuts.find((c) => c.scene.id === id)
      if (after) seek(after.start + Math.floor(after.scene.length / 2))
    }
  }
  const ratio = Object.keys(presets).find((k) => presets[k][0] === film.w && presets[k][1] === film.h) ?? 'Custom'
  const transition = cut?.scene.transition,
    spec = transition && transitions[transition.kind]
  const beside = l.in ? file.in(l.in).filter((o) => o.id !== id) : []
  const label = { nest: 'Scene in this scene', adjust: 'Adjustment', living: 'Linked picture' }[type] ?? words(type)
  const visual = !!l.in,
    shape = l.shape ?? 'rectangle',
    enter = l.enter ?? 'none',
    leave = l.leave ?? 'none'
  const media = type === 'picture' || type === 'living' || type === 'video' || type === 'nest'
  return (
    <Props>
      <At value={panel}>
        <Section
          title={label}
          action={
            type !== 'film' && (
              <div className="motion-inline">
                {(l.in || type === 'scene') && (
                  <>
                    <Button tip="Move earlier" disabled={!index} onClick={() => move(-1)}>
                      <ArrowUp />
                    </Button>
                    <Button tip="Move later" disabled={index >= list.length} onClick={() => move(1)}>
                      <ArrowDown />
                    </Button>
                  </>
                )}
                <Button tip="Delete selection" onClick={remove}>
                  <Trash2 />
                </Button>
              </div>
            )
          }
        >
          {type === 'film' ? (
            <>
              <Select
                label="Size"
                value={custom ? 'Custom' : ratio}
                options={choices([...Object.keys(presets), 'Custom'])}
                set={(v) => {
                  ownSize(!presets[v])
                  if (presets[v]) set({ w: presets[v][0], h: presets[v][1] })
                }}
              />
              <Row>
                {number('w', 'Width', film.w, 16, 4096)}
                {number('h', 'Height', film.h, 16, 4096)}
              </Row>
              <Row>
                {number('fps', 'FPS', film.fps, 1, 60)}
                <small className="motion-note">{(p.total / film.fps).toFixed(2)} seconds</small>
              </Row>
              <Paint label="Background" value={film.background} set={field('background')} />
              <Swatches set={field('background')} />
              {p.scenes.some((s) => s.hidden) && (
                <>
                  <small>Only inside other scenes</small>
                  {p.scenes
                    .filter((s) => s.hidden)
                    .map((s) => (
                      <Button key={s.id} onClick={() => open(s.id)}>
                        Open {s.name}
                      </Button>
                    ))}
                </>
              )}
            </>
          ) : (
            <>
              <Text label="Name" value={l.name ?? ''} set={(v) => field('name')(v.slice(0, 200))} />
              {type === 'scene' && cut ? (
                <>
                  {number('length', 'Frames', cut.scene.length, 1, 10000000)}
                  <Paint
                    label="Background"
                    value={cut.scene.background ?? film.background}
                    set={field('background')}
                    clear={cut.scene.background ? () => field('background')(null) : undefined}
                  />
                  <Swatches set={field('background')} />
                  <Switch
                    label="Only inside other scenes"
                    on={!!cut.scene.hidden}
                    set={(on) => {
                      field('hidden')(on || null)
                      open(on ? id : '')
                    }}
                  />
                </>
              ) : (
                <Row>
                  {number('start', 'Start', start, 0, 10000000)}
                  {type !== 'marker' && number('length', 'Frames', length, 1, 10000000)}
                </Row>
              )}
              {type === 'group' && <Button onClick={ungroup}>Ungroup</Button>}
              {type === 'adjust' && <small>Its effects change everything below it.</small>}
            </>
          )}
        </Section>
        {type === 'scene' && cut && !cut.scene.hidden && (
          <Section title="Transition to the next scene">
            <Select
              label="Transition"
              value={transition?.kind ?? 'cut'}
              options={named(transitions)}
              set={(kind) =>
                field('transition')({
                  kind,
                  length: transition?.length || Math.round(film.fps * 0.4),
                  ...(transition?.ease && { ease: transition.ease }),
                })
              }
            />
            {transition && spec && transition.kind !== 'cut' && (
              <>
                <small>{spec.about}.</small>
                <Row>
                  {number('transition/length', 'Overlap', transition.length, 0, cut.scene.length)}
                  {spec.angle !== undefined && number('transition/angle', 'Angle', transition.angle ?? spec.angle, -360, 360)}
                  {spec.way && link('transition/way', 'To', transition.way ?? spec.way, ways)}
                </Row>
                {spec.softness !== undefined && number('transition/softness', 'Softness', transition.softness ?? spec.softness, 0, 1, .01)}
                {spec.color && <Paint label="Color" value={transition.color ?? spec.color} set={field('transition/color')} />}
                <Curve ease={transition.ease ?? 'smooth'} set={(v) => set({ 'transition/ease': v }, 'ease' + id)} />
              </>
            )}
          </Section>
        )}
        {l.runs && (
          <>
            <Section title="Type" fold="open">
              <Text area label="Text" value={l.runs.map((r) => r.text).join('')} set={changeText} />
              <Font label="Font" value={l.font ?? 'Arial'} set={(v) => v && field('font')(v)} />
              <Row>
                <Amount id="size" />
                <Switch label="Bold" on={!!l.bold} set={field('bold')} />
              </Row>
              <Row>
                {link('align', 'Align', l.align ?? 'left', ['left', 'center', 'right'])}
                {link('valign', 'Place', l.valign ?? 'top', ['top', 'middle', 'bottom'])}
              </Row>
              <Row>
                <Amount id="tracking" />
                <Amount id="lineHeight" label="Line" />
              </Row>
              <Switch label="Fit to the box" on={!!l.fitText} set={(on) => field('fitText')(on || null)} />
              <Fill />
            </Section>
            <Section title="Enter and leave" fold="open">
              <Row>
                <Select label="Enter" value={enter} options={named(looks)} set={field('enter')} />
                {enter !== 'none' && number('enterLength', 'Frames', Math.round(enterOf(l, film.fps)), 0, 10000)}
              </Row>
              <Row>
                <Select label="Leave" value={leave} options={named(looks)} set={field('leave')} />
                {leave !== 'none' && number('leaveLength', 'Frames', Math.round(leaveOf(l, film.fps)), 0, 10000)}
              </Row>
              {(enter !== 'none' || leave !== 'none' || l.loop) && (
                <Row>
                  {link('by', 'By', unitOf(l), ['line', 'word', 'letter'])}
                  {number('stagger', 'Delay', delayOf(l, film.fps))}
                  {link('staggerOrder', 'Order', l.staggerOrder ?? 'start', ['start', 'center', 'end', 'random'])}
                  {l.staggerOrder === 'random' && number('seed', 'Seed', l.seed ?? 0)}
                </Row>
              )}
              <Row>
                <Select label="Loop" value={l.loop ?? 'none'} options={named(loops)} set={(v) => field('loop')(v === 'none' ? null : v)} />
                {l.loop && number('loopSpeed', 'Speed', l.loopSpeed ?? 1, 0, 20, 0.1)}
              </Row>
              <Row>
                <Select label="Emphasis" value={l.emphasis ?? 'none'} options={named({ none: 'None', ...emphases })}
                  set={(value) => field('emphasis')(value === 'none' ? null : value)} />
                {l.emphasis && number('emphasisWord', 'Word number', l.emphasisWord ?? 1, 1, 10000)}
              </Row>
              {(l.emphasis || [enter, leave].some((v) => ['highlight', 'underlineDraw', 'circleDraw'].includes(v)) || l.loop === 'shimmer') && (
                <Paint label="Highlight" value={l.highlight ?? (l.loop === 'shimmer' ? '#ffffff' : '#ffe45c')} set={field('highlight')} />
              )}
            </Section>
            <Section title="Stroke, background and path" fold="shut">
              <Amount id="strokeWidth" />
              <Paint label="Stroke color" value={l.strokeColor ?? ink} set={field('strokeColor')} />
              <Paint label="Background" value={l.background} set={field('background')} clear={() => field('background')(null)} />
              {l.background && (
                <Row>
                  <Amount id="padding" />
                  <Amount id="radius" />
                </Row>
              )}
              <PathText label="Text along a path" value={l.textPath} set={field('textPath')} />
              {l.textPath && <Amount id="pathShift" />}
            </Section>
          </>
        )}
        {type === 'code' && (
          <Section
            title="Inputs"
            action={
              <Button tip="Edit code" onClick={code}>
                <CodeXml />
              </Button>
            }
          >
            <Button onClick={storeStill}>{l.still ? 'Replace cover still' : 'Save cover still'}</Button>
            {Object.entries(l.inputs ?? {}).map(([k, s]) => {
              const v = l.values?.[k] ?? s.default,
                path = 'values/' + k
              return (
                <div className="motion-input" key={k}>
                  {s.type === 'color' ? (
                    <Paint label={k} value={String(v)} set={field(path)} />
                  ) : s.type === 'number' ? (
                    <>
                      {number(path, k, Number(v), s.min ?? -100000, s.max ?? 100000, s.step ?? 1)}
                      <input
                        type="range"
                        aria-label={k + ' slider'}
                        min={s.min ?? Math.min(0, +v)}
                        max={s.max ?? Math.max(100, +v)}
                        step={s.step ?? 1}
                        value={v}
                        onChange={(e) => field(path)(+e.target.value, id + path)}
                      />
                    </>
                  ) : s.type === 'choice' ? (
                    link(path, k, String(v), s.options)
                  ) : s.type === 'picture' ? (
                    <Button onClick={() => pickFile('image/*', async (f) => field(path)(await file.upload(f)))}>Choose {k}</Button>
                  ) : (
                    <Text label={k} value={String(v)} set={(v) => field(path)(v.slice(0, 10000))} />
                  )}
                </div>
              )
            })}
          </Section>
        )}
        {type === 'shape' && (
          <>
            <Section title="Appearance" fold="open">
              <Select
                label="Shape"
                value={shape}
                options={choices(shapes)}
                set={(v) =>
                  set({
                    shape: v,
                    ...(v === 'path' && !l.d ? { d: starting(rect.w, rect.h), view: [rect.w, rect.h] } : {}),
                  })
                }
              />
              {(shape === 'path' || shape === 'arrow') && (
                <PathText label="Path" value={l.d} needed={shape === 'path'} set={(d) => set({ d, view: d ? [rect.w, rect.h] : null })} />
              )}
              {(shape === 'polygon' || shape === 'star') && (
                <Row>
                  <Amount id="points" />
                  {shape === 'star' && <Amount id="inner" />}
                </Row>
              )}
              {(shape === 'pie' || shape === 'ring') && (
                <>
                  <Row>
                    <Amount id="angle" label="Start" />
                    <Amount id="sweep" />
                  </Row>
                  {shape === 'ring' && <Amount id="inner" />}
                </>
              )}
              {shape === 'rectangle' && <Amount id="radius" />}
              {shape !== 'orbit' && !openShape(shape) ? (
                <Fill />
              ) : (
                <>
                  <Paint label="Color" value={l.color ?? ink} set={field('color')} />
                  <Swatches set={field('color')} />
                </>
              )}
            </Section>
            {shape !== 'orbit' && (
              <Section title="Stroke and drawing" fold={openShape(shape) || l.strokeWidth ? 'open' : 'shut'}>
                <Amount id="strokeWidth" label="Width" fallback={openShape(shape) ? 8 : undefined} />
                {!openShape(shape) && (
                  <Paint label="Stroke color" value={l.strokeColor ?? (l.fill === false ? (l.color ?? ink) : ink)} set={field('strokeColor')} />
                )}
                <Row>
                  <Amount id="dash" />
                  <Amount id="gap" />
                </Row>
                <Row>
                  <Amount id="from" label="From" />
                  <Amount id="to" label="To" />
                </Row>
                <Row>
                  <Amount id="dashShift" />
                  <Switch label="Round" on={l.round ?? shape !== 'line'} set={field('round')} />
                </Row>
              </Section>
            )}
            {shape !== 'orbit' && !openShape(shape) && (
              <Section title="Morph" fold={l.morphTo ? 'open' : 'shut'}>
                <Select
                  label="Into"
                  value={!l.morphTo ? 'none' : /^[a-z]{3,}$/.test(l.morphTo) ? l.morphTo : 'own'}
                  options={[
                    ...choices(['none', ...shapes.filter((s) => s !== 'orbit' && s !== 'path' && !openShape(s))]),
                    { value: 'own', label: 'Own path' },
                  ]}
                  set={(v) => set(v === 'none' ? { morphTo: null } : { morphTo: v === 'own' ? `M0 0H${rect.w}L${rect.w / 2} ${rect.h}Z` : v })}
                />
                {l.morphTo && !/^[a-z]{3,}$/.test(l.morphTo) && <PathText label="Path" value={l.morphTo} needed set={field('morphTo')} />}
                {l.morphTo && <Amount id="morph" label="How far" />}
              </Section>
            )}
          </>
        )}
        {type === 'chart' && (
          <Section title="Appearance">
            <Text
              label="Data"
              value={l.data!.join(', ')}
              set={(s) => {
                const data = s.split(',').map(Number)
                if (data.length <= 256 && data.every((v) => v >= 0 && v <= 100000)) field('data')(data)
                else toast.show('Enter up to 256 nonnegative values, separated by commas.')
              }}
            />
            <Paint label="Color" value={l.color ?? ink} set={field('color')} />
            <Swatches set={field('color')} />
          </Section>
        )}
        {l.source && <Linked file={file} item={l} />}
        {media && (
          <Section title={type === 'video' ? 'Clip' : type === 'nest' ? 'Shows' : 'Picture'}>
            {type === 'nest' && (
              <>
                <Select
                  label="Scene"
                  value={l.scene}
                  options={p.scenes.filter((s) => s.id === l.scene || !shows(file, s.id, cut!.scene.id)).map((s) => ({ value: s.id, label: s.name }))}
                  set={field('scene')}
                />
                <Button onClick={() => open(l.scene!)}>Open this scene</Button>
                <Switch label="Its background" on={!l.clear} set={(on) => field('clear')(on ? null : true)} />
              </>
            )}
            {l.picture && !l.source && (
              <Button onClick={() => pickFile('image/*', async (f) => field('picture')(await file.upload(f)))}>Replace picture</Button>
            )}
            {type === 'video' && number('trim', 'Trim start', l.trim ?? 0)}
            {link('fit', 'Fit', l.fit ?? (type === 'nest' ? 'contain' : 'fill'), ['fill', 'contain', 'cover', 'none'])}
            {type === 'video' && <small>Video plays silently. Add sound on an audio track.</small>}
          </Section>
        )}
        {type === 'caption' && <Section title="Caption timing">
          {number('maxWords','Words per line',l.maxWords??6,1,40)}
          <Switch label="Highlight words" on={!!l.karaoke} set={field('karaoke')} />
          {l.karaoke&&<Paint label="Word color" value={l.highlight??'#ffe45c'} set={field('highlight')} />}
        </Section>}
        {type === 'audio' && (
          <Section title="Clip">
            {number('trim', 'Trim start', l.trim ?? 0)}
            {number('volume', 'Volume', l.volume ?? 1, 0, 4, 0.01)}
            <Row>
              <Num label="Volume at playhead" value={l.volumeKeys?.length?keyed(l.volumeKeys,local):l.volume??1} min={0} max={4} step={.01}
                set={(value)=>field('volumeKeys')([...(l.volumeKeys??[]).filter((k)=>k.frame!==local),{frame:local,value}].sort((a,b)=>a.frame-b.frame))} />
              <Button tip="Remove volume key" disabled={!l.volumeKeys?.some((k)=>k.frame===local)} onClick={()=>field('volumeKeys')(l.volumeKeys?.filter((k)=>k.frame!==local))}>Remove key</Button>
            </Row>
            {link('role','Role',l.role??'sound',['sound','voice','music'])}
            {l.role==='music'&&number('duck','Duck under voice',l.duck??0,0,1,.01)}
            {number('speed','Speed',l.speed??1,.25,4,.01)}
            <Row>
              <Switch label="Loop clip" on={!!l.loopAudio} set={field('loopAudio')} />
              <Button onClick={() => set({ loopAudio: true, length: Math.max(1, p.total - start) })}>Loop to end</Button>
            </Row>
            <Switch label="Reverse" on={!!l.reverse} set={field('reverse')} />
            <Row>
              {number('low','Low',l.low??0,-18,18)}
              {number('mid','Mid',l.mid??0,-18,18)}
              {number('high','High',l.high??0,-18,18)}
            </Row>
            <Button onClick={async()=>{
              try {
                const buffer=await sound(file,l.media!), speed=l.speed??1, trim=(l.trim??0)/film.fps
                const existing=new Set(p.markers.map((marker)=>marker.start))
                const at=slot(file.in())
                const markers=beats(buffer).map((t)=>l.reverse?buffer.duration-t:t).map((t)=>Math.round((t-trim)*film.fps/speed)).filter((t)=>t>=0&&t<length)
                const made=[...new Set(markers)].filter((t)=>!existing.has(start+t)).sort((a,b)=>a-b)
                if(!made.length) return toast.show('No new beats found.')
                file.edit(made.map((t,i)=>({id:newId(),data:{type:'marker',name:'Beat '+(i+1),at,start:start+t}})),'Added beat markers')
              } catch(e) {toast.show(e instanceof Error?e.message:'Could not read this clip.')}
            }}>Detect beats</Button>
            <Row>
              {number('fadeIn', 'Fade in', l.fadeIn ?? 0)}
              {number('fadeOut', 'Fade out', l.fadeOut ?? 0)}
            </Row>
          </Section>
        )}
        {visual && (
          <>
            <Section title="Transform" fold="open">
              <Row>
                <Amount id="x" />
                <Amount id="y" />
              </Row>
              <Row>
                <Amount id="w" />
                <Amount id="h" />
              </Row>
              <Row>
                <Amount id="rotate" />
                <Amount id="scale" />
              </Row>
              <Amount id="opacity" />
            </Section>
            <Effects file={file} />
            {type !== 'adjust' && (
              <Section title="Border, shadow and crop" fold="shut">
                {type !== 'shape' && (
                  <>
                    <Row>
                      {!l.runs && <Amount id="radius" />}
                      <Amount id="borderWidth" />
                    </Row>
                    <Paint label="Border color" value={l.borderColor ?? ink} set={field('borderColor')} />
                  </>
                )}
                <Row>
                  <Amount id="shadowX" />
                  <Amount id="shadowY" />
                </Row>
                <Amount id="shadowBlur" />
                <Paint label="Shadow color" value={l.shadowColor ?? '#00000066'} set={field('shadowColor')} />
                <Row>
                  <Amount id="cropLeft" label="Left" />
                  <Amount id="cropRight" label="Right" />
                </Row>
                <Row>
                  <Amount id="cropTop" label="Top" />
                  <Amount id="cropBottom" label="Bottom" />
                </Row>
              </Section>
            )}
            <Section title="Blend and mask" fold={l.mask || l.blend ? 'open' : 'shut'}>
              <Select label="Blend" value={l.blend ?? 'normal'} options={choices(blends)} set={(v) => field('blend')(v === 'normal' ? null : v)} />
              <Select
                label="Mask"
                value={l.mask?.layer ?? ''}
                options={[
                  { value: '', label: 'None' },
                  ...beside.filter((o) => o.type !== 'adjust').map((o) => ({ value: o.id, label: nameOf(o as Layer) })),
                ]}
                set={(v) => field('mask')(v ? { ...l.mask, layer: v } : null)}
              />
              {l.mask && (
                <Row>
                  <Select
                    label="By"
                    value={l.mask.by ?? 'alpha'}
                    options={[
                      { value: 'alpha', label: 'Shape' },
                      { value: 'luma', label: 'Brightness' },
                    ]}
                    set={(v) => set({ 'mask/by': v })}
                  />
                  <Switch label="Invert" on={!!l.mask.invert} set={(on) => set({ 'mask/invert': on || null })} />
                </Row>
              )}
            </Section>
            <Section title="Depth, skew and path" fold="shut">
              <Row>
                <Amount id="tiltX" />
                <Amount id="tiltY" />
              </Row>
              <Amount id="perspective" label="Distance of the eye" />
              <Row>
                <Amount id="skewX" />
                <Amount id="skewY" />
              </Row>
              <Row>
                <Amount id="anchorX" />
                <Amount id="anchorY" />
              </Row>
              <Row>
                <Switch label="Flip across" on={!!l.flipX} set={(on) => field('flipX')(on || null)} />
                <Switch label="Flip down" on={!!l.flipY} set={(on) => field('flipY')(on || null)} />
              </Row>
              <PathText label="Travel along a path" value={l.route} set={field('route')} />
              {l.route && (
                <Row>
                  <Amount id="travel" />
                  <Switch label="Turn along" on={!!l.turn} set={(on) => field('turn')(on || null)} />
                </Row>
              )}
            </Section>
            <Section
              title="Keyframes"
              action={
                <Button tip={pt ? 'Remove keyframe' : 'Add keyframe'} onClick={() => toggleKey(now, local)}>
                  {pt ? <Diamond fill="currentColor" /> : <Plus />}
                </Button>
              }
            >
              <Row>
                <Select
                  label="Property"
                  value={now.id}
                  options={listed.map((value) => ({ value, label: trackOf(panel, value)?.label ?? value }))}
                  set={pick}
                />
                <Num
                  label="Value"
                  value={now.value}
                  step={now.range[3]}
                  min={now.range[1]}
                  max={now.range[2]}
                  set={(value, join) => (now.points.length ? now.set(value, join) : now.write([{ frame: local, value, ease: 'out' }], join))}
                />
              </Row>
              {now.points.length > 0 && (
                <div className="motion-inline">
                  {now.points.map((t, i) => (
                    <Button key={i} tip={'Go to frame ' + t.frame} on={pt === t} onClick={() => seek(base + start + t.frame - (l.offset ?? 0))}>
                      <Diamond />
                      {t.frame}
                    </Button>
                  ))}
                </div>
              )}
              {pt && (
                <Curve
                  ease={pt.ease ?? 'linear'}
                  set={(ease) =>
                    now.write(
                      now.points.map((t) => (t === pt ? { ...t, ease } : t)),
                      'curve' + id + now.id + local,
                    )
                  }
                />
              )}
              {now.points.length > 1 && (
                <Select
                  label="Repeat"
                  value={now.repeat ?? 'once'}
                  options={[
                    { value: 'once', label: 'Play once' },
                    { value: 'loop', label: 'Loop' },
                    { value: 'pingpong', label: 'Back and forth' },
                  ]}
                  set={now.loop}
                />
              )}
            </Section>
          </>
        )}
      </At>
    </Props>
  )
}
