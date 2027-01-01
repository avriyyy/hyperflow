import type { ReactNode } from 'react'

export function Field({
  name,
  icon,
  value,
  onChange,
  min = 0,
  max = 3000,
  unit,
  mixed,
}: {
  name: string
  icon?: ReactNode
  value: number
  onChange: (n: number) => void
  min?: number
  max?: number
  unit?: string
  // Parts of a text have other values.
  mixed?: boolean
}) {
  const shown = Number(value.toFixed(2))
  return (
    <label className="prop-input" title={name}>
      {icon}
      <input
        aria-label={name}
        type="number"
        key={mixed ? 'mixed' : shown}
        defaultValue={mixed ? '' : shown}
        placeholder={mixed ? 'Mixed' : undefined}
        min={min}
        max={max}
        step="any"
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = mixed ? '' : String(shown)
            e.currentTarget.blur()
            e.stopPropagation()
          }
        }}
        onBlur={(e) => {
          const n = e.target.valueAsNumber
          if (e.target.validity.valid && Number.isFinite(n)) {
            if (mixed || n !== shown) onChange(n)
          } else e.target.value = mixed ? '' : String(shown)
        }}
      />
      {unit && <small>{unit}</small>}
    </label>
  )
}
export function Action({
  name,
  children,
  press,
  active,
}: {
  name: string
  children: ReactNode
  press: () => void
  active?: boolean
}) {
  return (
    <button
      title={name}
      aria-label={name}
      aria-pressed={active}
      onClick={press}
    >
      {children}
    </button>
  )
}
export function Color({
  name,
  value,
  update,
  label = 'Hex value',
  mixed,
}: {
  name: string
  label?: string
  value: string
  update: (v: string) => void
  mixed?: boolean
}) {
  return (
    <label className="prop-input swatch">
      <input
        type="color"
        aria-label={name}
        value={value}
        onChange={(e) => update(e.target.value)}
      />
      <input
        type="text"
        aria-label={label}
        key={mixed ? 'mixed' : value}
        defaultValue={mixed ? '' : value.slice(1).toUpperCase()}
        placeholder={mixed ? 'Mixed' : undefined}
        maxLength={7}
        spellCheck={false}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = mixed ? '' : value.slice(1).toUpperCase()
            e.currentTarget.blur()
            e.stopPropagation()
          }
        }}
        onBlur={(e) => {
          let hex = e.target.value.trim().replace(/^#/, '').toLowerCase()
          if (/^[0-9a-f]{3}$/.test(hex)) hex = hex.replace(/./g, '$&$&')
          if (/^[0-9a-f]{6}$/.test(hex)) {
            if (mixed || '#' + hex !== value.toLowerCase()) update('#' + hex)
            else e.target.value = hex.toUpperCase()
          } else e.target.value = mixed ? '' : value.slice(1).toUpperCase()
        }}
      />
    </label>
  )
}
