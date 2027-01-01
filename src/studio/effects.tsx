import { useState } from 'react'
import { ChevronDown, ChevronRight, Minus, Plus } from 'lucide-react'
import type { Graphic, Shade } from './model'
import { Color, Field } from './fields'
import { TokenInput } from './token-field'

function ShadeFields({
  name,
  shade: s,
  change,
}: {
  name: string
  shade: Shade
  change: (value: Partial<Shade>) => void
}) {
  return (
    <>
      <div className="shade-grid">
        {(
          [
            ['x', 'X', 0, 1],
            ['y', 'Y', 4, 1],
            ['spread', 'Spread', 0, 1],
            ['opacity', 'Opacity', 1 / 3, 100],
          ] as const
        ).map(([key, label, fallback, factor]) => (
          <Field
            key={key}
            name={name + ' ' + label.toLowerCase()}
            icon={label}
            unit={factor === 100 ? '%' : undefined}
            min={factor === 100 ? 0 : -500}
            max={factor === 100 ? 100 : 500}
            value={(s[key] ?? fallback) * factor}
            onChange={(n) => change({ [key]: n / factor })}
          />
        ))}
      </div>
      <label className="prop-check">
        <input
          type="checkbox"
          aria-label={name + ' inside'}
          checked={!!s.inset}
          onChange={(e) => change({ inset: e.target.checked || undefined })}
        />
        Inside the layer
      </label>
    </>
  )
}
export function Effects({
  g,
  update,
}: {
  g: Graphic
  update: (values: Partial<Graphic>) => void
}) {
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const [adding, add] = useState(false)
  const canGlass = ['Rectangle', 'Ellipse', 'Frame'].includes(g.type)
  const glass = g.backdropBlur !== undefined
  const layer = g.effects?.Filters
  const extra = g.shadows || []
  const setExtra = (n: number, value: Partial<Shade>) =>
    update({
      shadows: extra.map((s, k) => (k === n ? { ...s, ...value } : s)),
    })
  return (
    <div className="property-effects">
      {(['Border', 'Outline', 'Shadow'] as const).map((name) => {
        const value = g.effects?.[name]
        const apply = (change: Partial<Shade>) =>
          update({
            effects: {
              ...g.effects,
              [name]: {
                color: '#24242c',
                amount: name === 'Shadow' ? 12 : 1,
                ...value,
                ...change,
              },
            },
          })
        return (
          <div className="effect-row" key={name}>
            <div className="effect-head">
              <button
                aria-label={name}
                aria-expanded={!!value && !folded[name]}
                onClick={() => {
                  if (!value) apply({})
                  setFolded((prev) => ({
                    ...prev,
                    [name]: !!value && !prev[name],
                  }))
                }}
              >
                {name}
                <span aria-hidden>
                  {value ? (
                    folded[name] ? (
                      <ChevronRight />
                    ) : (
                      <ChevronDown />
                    )
                  ) : (
                    <Plus />
                  )}
                </span>
              </button>
              {value && (
                <button
                  aria-label={'Remove ' + name}
                  onClick={() => {
                    const effects = { ...g.effects }
                    // Another shadow takes the first place when it is removed.
                    if (name === 'Shadow' && extra.length) {
                      effects.Shadow = extra[0]
                      return update({ effects, shadows: extra.slice(1) })
                    }
                    delete effects[name]
                    update({ effects })
                  }}
                >
                  <Minus />
                </button>
              )}
            </div>
            {value && !folded[name] && (
              <div className="u-row">
                <TokenInput
                  field={`${name}.color` as const}
                  name={name + ' color'}
                >
                  <Color name={name + ' color'} value={value.color} update={(color) => apply({ color })} />
                </TokenInput>
                <TokenInput
                  field={`${name}.amount` as const}
                  name={name + ' amount'}
                >
                  <label>
                    {name === 'Shadow' ? 'Blur' : 'Width'}
                    <input
                      aria-label={name + ' amount'}
                      type="number"
                      min="0"
                      max="80"
                      value={value.amount}
                      onChange={(e) => {
                        if (e.target.validity.valid)
                          apply({ amount: +e.target.value })
                      }}
                    />
                  </label>
                </TokenInput>
              </div>
            )}
            {name === 'Shadow' && value && !folded[name] && (
              <>
                <ShadeFields name="Shadow" shade={value} change={apply} />
                {extra.map((s, n) => (
                  <div
                    key={n}
                    className="shade-item"
                    role="group"
                    aria-label={'Shadow ' + (n + 2)}
                  >
                    <div className="effect-head">
                      <small>Shadow {n + 2}</small>
                      <button
                        aria-label={'Remove Shadow ' + (n + 2)}
                        onClick={() =>
                          update({ shadows: extra.filter((v) => v !== s) })
                        }
                      >
                        <Minus />
                      </button>
                    </div>
                    <div className="u-row">
                      <Color name={'Shadow ' + (n + 2) + ' color'} value={s.color} update={(color) => setExtra(n, { color })} />
                      <Field
                        name={'Shadow ' + (n + 2) + ' blur'}
                        icon="Blur"
                        max={80}
                        value={s.amount}
                        onChange={(amount) => setExtra(n, { amount })}
                      />
                    </div>
                    <ShadeFields
                      name={'Shadow ' + (n + 2)}
                      shade={s}
                      change={(v) => setExtra(n, v)}
                    />
                  </div>
                ))}
                {extra.length < 7 && (
                  <button
                    className="shade-add"
                    onClick={() =>
                      update({
                        shadows: [
                          ...extra,
                          { color: '#24242c', amount: 24, y: 8, opacity: 0.2 },
                        ],
                      })
                    }
                  >
                    Add shadow
                  </button>
                )}
              </>
            )}
          </div>
        )
      })}
      <div className="effect-row">
        <div className="effect-head">
          <button
            aria-expanded={!folded.filters}
            onClick={() => setFolded({ ...folded, filters: !folded.filters })}
          >
            Filters
          </button>
          {(!layer || (canGlass && !glass)) && (
            <button
              aria-label="Add filter"
              aria-expanded={adding}
              onClick={() => {
                add(!adding)
                setFolded({ ...folded, filters: false })
              }}
            >
              <Plus />
            </button>
          )}
        </div>
        {!folded.filters && (
          <>
            {adding && (
              <div className="filter-options">
                {canGlass && !glass && (
                  <button
                    onClick={() => {
                      update({ backdropBlur: 22, fillOpacity: 0.18 })
                      add(false)
                    }}
                  >
                    Background blur
                  </button>
                )}
                {!layer && (
                  <button
                    onClick={() => {
                      update({
                        effects: {
                          ...g.effects,
                          Filters: { amount: 4, color: '#000000' },
                        },
                      })
                      add(false)
                    }}
                  >
                    Layer blur
                  </button>
                )}
              </div>
            )}
            {glass && (
              <>
                <div className="u-row">
                  <TokenInput field="backdropBlur" name="Background blur">
                    <label>
                      Background blur
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        value={g.backdropBlur}
                        onChange={(e) => {
                          if (e.target.validity.valid)
                            update({ backdropBlur: +e.target.value })
                        }}
                      />
                    </label>
                  </TokenInput>
                  <button
                    aria-label="Remove background blur"
                    onClick={() =>
                      update({
                        backdropBlur: undefined,
                        fillOpacity: undefined,
                      })
                    }
                  >
                    <Minus />
                  </button>
                </div>
              </>
            )}
            {layer && (
              <div className="u-row">
                <TokenInput field="Filters.amount" name="Layer blur">
                  <label>
                    Layer blur
                    <input
                      type="number"
                      min="0"
                      max="80"
                      step="any"
                      value={layer.amount}
                      onChange={(e) => {
                        if (e.target.validity.valid)
                          update({
                            effects: {
                              ...g.effects,
                              Filters: { ...layer, amount: +e.target.value },
                            },
                          })
                      }}
                    />
                  </label>
                </TokenInput>
                <button
                  aria-label="Remove layer blur"
                  onClick={() => {
                    const effects = { ...g.effects }
                    delete effects.Filters
                    update({ effects })
                  }}
                >
                  <Minus />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
