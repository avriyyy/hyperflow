import { ArrowLeftRight, Minus, PaintBucket, Plus } from 'lucide-react'
import type { Graphic, Paint } from './model'
import { Action, Color, Field } from './fields'
import { glassy, newPaint, paintCSS } from './paint'
import { TokenInput } from './token-field'

const kinds = ['Solid', 'Linear', 'Radial', 'Conic'] as const
function KindPicker({
  name,
  value,
  change,
}: {
  name: string
  value: Paint['type']
  change: (type: Paint['type']) => void
}) {
  return (
    <div className="token-pick" title="Fill type">
      <PaintBucket aria-hidden />
      <select
        aria-label={name + ' type'}
        value={value}
        onChange={(e) => change(e.target.value as Paint['type'])}
      >
        {kinds.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
    </div>
  )
}
const Percent = ({
  name,
  value,
  change,
}: {
  name: string
  value: number
  change: (value: number) => void
}) => (
  <div className="prop-small">
    <Field
      name={name}
      max={100}
      unit="%"
      value={value * 100}
      onChange={(n) => change(n / 100)}
    />
  </div>
)
function PaintRow({
  name,
  paint: p,
  change,
  remove,
  retype,
}: {
  name: string
  paint: Paint
  change: (p: Paint) => void
  remove: () => void
  retype: (type: Paint['type']) => void
}) {
  const stops = p.stops || []
  const setStop = (n: number, value: Partial<(typeof stops)[number]>) =>
    change({
      ...p,
      stops: stops.map((s, k) => (k === n ? { ...s, ...value } : s)),
    })
  // A stop lands in the widest gap, where it changes the gradient least.
  function addStop() {
    const sorted = [...stops].sort((a, b) => a.at - b.at)
    let n = 0
    for (let k = 1; k < sorted.length - 1; k++)
      if (sorted[k + 1].at - sorted[k].at > sorted[n + 1].at - sorted[n].at)
        n = k
    const at = (sorted[n].at + sorted[n + 1].at) / 2
    change({
      ...p,
      stops: [
        ...sorted.slice(0, n + 1),
        { ...sorted[n], at },
        ...sorted.slice(n + 1),
      ],
    })
  }
  return (
    <div className="fill-item" role="group" aria-label={name}>
      <div className="fill-row">
        {p.type === 'Solid' ? (
          <Color
            name={name}
            label={name + ' hex'}
            value={p.color}
            update={(color) => change({ ...p, color })}
          />
        ) : (
          <div
            className="fill-preview"
            style={{
              background: paintCSS({ ...p, type: 'Linear', angle: 90 }),
            }}
          />
        )}
        <Percent
          name={name + ' opacity'}
          value={p.opacity ?? 1}
          change={(opacity) => change({ ...p, opacity })}
        />
        <KindPicker name={name} value={p.type} change={retype} />
        <Action name={'Remove ' + name} press={remove}>
          <Minus />
        </Action>
      </div>
      {p.type !== 'Solid' && (
        <>
          {stops.map((s, n) => (
            <div className="fill-row" key={n}>
              <Color
                name={name + ' stop ' + (n + 1)}
                label={name + ' stop ' + (n + 1) + ' hex'}
                value={s.color}
                update={(color) => setStop(n, { color })}
              />
              <Percent
                name={name + ' stop ' + (n + 1) + ' position'}
                value={s.at}
                change={(at) => setStop(n, { at })}
              />
              <Percent
                name={name + ' stop ' + (n + 1) + ' opacity'}
                value={s.opacity ?? 1}
                change={(opacity) => setStop(n, { opacity })}
              />
              {stops.length > 2 && (
                <Action
                  name={'Remove stop ' + (n + 1)}
                  press={() =>
                    change({ ...p, stops: stops.filter((v) => v !== s) })
                  }
                >
                  <Minus />
                </Action>
              )}
            </div>
          ))}
          <div className="fill-row">
            {p.type !== 'Radial' && (
              <Field
                name={name + ' angle'}
                icon="∠"
                unit="°"
                min={-360}
                max={360}
                value={p.angle ?? (p.type === 'Linear' ? 180 : 0)}
                onChange={(angle) => change({ ...p, angle })}
              />
            )}
            <Action
              name="Reverse gradient"
              press={() =>
                change({
                  ...p,
                  stops: stops.map((s) => ({ ...s, at: 1 - s.at })).reverse(),
                })
              }
            >
              <ArrowLeftRight />
            </Action>
            {stops.length < 12 && (
              <Action name="Add gradient stop" press={addStop}>
                <Plus />
              </Action>
            )}
          </div>
        </>
      )}
    </div>
  )
}
export function Fills({
  g,
  mixed,
  update,
}: {
  g: Graphic
  // Some letters have a colour of their own.
  mixed?: boolean
  update: (values: Partial<Graphic>) => void
}) {
  const fills = g.fills || []
  const shader = g.type === 'Shader'
  const save = (list: Paint[]) => update({ fills: list })
  // Only the solid colour at the bottom can follow a variable, so the last
  // gradient turned solid takes that place again when it is free.
  function retype(n: number, type: Paint['type']) {
    const p = fills[n]
    if (type === p.type) return
    if (type === 'Solid' && g.noFill && n === fills.length - 1)
      return update({
        fills: fills.slice(0, -1),
        noFill: undefined,
        fill: p.stops?.[0].color ?? p.color,
        fillOpacity: p.opacity,
      })
    const color = p.stops?.[0].color ?? p.color
    save(
      fills.map((v, k) =>
        k !== n
          ? v
          : {
              ...newPaint(type, color),
              ...(type !== 'Solid' && p.stops ? { stops: p.stops } : {}),
              ...(p.opacity === undefined ? {} : { opacity: p.opacity }),
            },
      ),
    )
  }
  return (
    <section>
      <div className="prop-title">
        {shader ? 'Shader' : 'Fill'}
        {!shader && fills.length < 8 && (
          <Action
            name="Add fill"
            press={() =>
              g.noFill && !fills.length
                ? update({ noFill: undefined })
                : save([
                    { type: 'Solid', color: '#000000', opacity: 0.2 },
                    ...fills,
                  ])
            }
          >
            <Plus />
          </Action>
        )}
      </div>
      {!shader &&
        fills.map((p, n) => (
          <PaintRow
            key={fills.length - n}
            name={'Fill ' + (fills.length - n + (g.noFill ? 0 : 1))}
            paint={p}
            change={(value) => save(fills.map((v) => (v === p ? value : v)))}
            remove={() => save(fills.filter((v) => v !== p))}
            retype={(type) => retype(n, type)}
          />
        ))}
      {(!g.noFill || shader) && (
        <div className="fill-row">
          <TokenInput field="fill" name="Fill">
            <Color
              name="Fill"
              value={g.fill}
              mixed={mixed}
              update={(fill) => update({ fill })}
            />
          </TokenInput>
          {!shader && (
            <>
              <Percent
                name="Fill opacity"
                value={g.fillOpacity ?? (glassy(g) ? 0.18 : 1)}
                change={(fillOpacity) => update({ fillOpacity })}
              />
              <KindPicker
                name="Fill"
                value="Solid"
                change={(type) =>
                  update({
                    noFill: true,
                    fills: [
                      ...fills,
                      {
                        ...newPaint(type, g.fill),
                        ...(g.fillOpacity === undefined
                          ? {}
                          : { opacity: g.fillOpacity }),
                      },
                    ],
                  })
                }
              />
              <Action name="Remove Fill" press={() => update({ noFill: true })}>
                <Minus />
              </Action>
            </>
          )}
        </div>
      )}
    </section>
  )
}
