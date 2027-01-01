import { useEffect, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import {
  download,
  formats,
  languages,
  pictureSize,
  sizes,
  type Choice,
  type Work,
} from './export'

const key = 'uniflow-export'
export function exportChoice(): Choice & { open: boolean } {
  let saved: Partial<Choice & { open: boolean }> = {}
  try {
    saved = JSON.parse(localStorage.getItem(key) || '{}') || {}
  } catch {
    // A broken setting falls back to the defaults.
  }
  return {
    format: formats.find((v) => v === saved.format) ?? 'PNG',
    size: sizes.find((v) => v === saved.size) ?? '2x',
    language: languages.find((v) => v === saved.language) ?? 'Tailwind',
    fonts: saved.fonts === true,
    open: saved.open === true,
  }
}
function Pick<T extends string>({
  name,
  value,
  options,
  update,
}: {
  name: string
  value: T
  options: readonly T[]
  update: (value: T) => void
}) {
  return (
    <select
      aria-label={name}
      value={value}
      onChange={(e) => update(e.target.value as T)}
    >
      {options.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  )
}
export function ExportPanel({
  work,
  tell,
}: {
  work: Work
  tell: (text: string) => void
}) {
  const [choice, choose] = useState(exportChoice)
  const [name, rename] = useState(work.title)
  const [busy, setBusy] = useState(false)
  const { format, size, language, fonts, open } = choice
  useEffect(() => rename(work.title), [work.title])
  const set = (value: Partial<typeof choice>) => {
    const next = { ...choice, ...value }
    choose(next)
    localStorage.setItem(key, JSON.stringify(next))
  }
  async function run() {
    setBusy(true)
    try {
      await download(work, choice, name || work.title)
    } catch (e) {
      tell(e instanceof Error ? e.message : 'The export failed.')
    } finally {
      setBusy(false)
    }
  }
  const area = pictureSize(work, size)
  const toggle = open ? 'Remove export' : 'Add export'
  return (
    <div className="property-stack export-tools">
      <section>
        <div className="prop-title">
          Export
          <button
            type="button"
            title={toggle}
            aria-label={toggle}
            onClick={() => set({ open: !open })}
          >
            {open ? <Minus /> : <Plus />}
          </button>
        </div>
        {open && (
          <>
            <input
              aria-label="Export name"
              placeholder="Filename"
              value={name}
              maxLength={100}
              onChange={(e) => rename(e.target.value)}
            />
            <div className="prop-row">
              {format === 'Code' ? (
                <Pick
                  name="Code format"
                  value={language}
                  options={languages}
                  update={(language) => set({ language })}
                />
              ) : (
                format !== 'SVG' && (
                  <Pick
                    name="Export size"
                    value={size}
                    options={sizes}
                    update={(size) => set({ size })}
                  />
                )
              )}
              <Pick
                name="Export format"
                value={format}
                options={formats}
                update={(format) => set({ format })}
              />
            </div>
            {format === 'Code' && (
              <label className="prop-check">
                <input
                  type="checkbox"
                  checked={fonts}
                  onChange={(e) => set({ fonts: e.target.checked })}
                />
                Include font files
              </label>
            )}
            <button
              type="button"
              className="export-button"
              disabled={busy || !area}
              title={
                area && format !== 'Code' && format !== 'SVG'
                  ? area.w + ' × ' + area.h + ' px'
                  : undefined
              }
              onClick={run}
            >
              {busy ? 'Exporting…' : 'Export as ' + format}
            </button>
          </>
        )}
      </section>
    </div>
  )
}
