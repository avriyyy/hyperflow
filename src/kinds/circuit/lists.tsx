import { useMemo, useState } from 'react'
import { ClipboardCopy, Download } from 'lucide-react'
import type { WorkFile } from '../../work/file'
import { Button, download, toast } from '../../work/parts'
import { useBeat } from './panel'
import { csv, partsOf, table } from './tables'

// The circuit in rows. The same rows go into documents, slides and sheets.
export function Lists({ file, go }: { file: WorkFile; go(id: string): void }) {
  const rev = useBeat(file)
  const tabs = useMemo(() => partsOf(file.items).filter((p) => p.table && !p.code), [file, rev]),
    [picked, pick] = useState('wires'),
    tab = tabs.find((t) => t.id === picked) ?? tabs[0],
    t = useMemo(() => tab && table(file.items, tab.id), [file, rev, tab?.id])
  if (!t)
    return (
      <div className="circuit-lists">
        <p>Wires and parts are listed here as soon as there are some.</p>
      </div>
    )
  return (
    <div className="circuit-lists">
      <header>
        <nav aria-label="Lists">
          {tabs.map((v) => (
            <button type="button" key={v.id} aria-pressed={v.id === tab.id} onClick={() => pick(v.id)}>
              {v.name}
            </button>
          ))}
        </nav>
        <Button
          tip="Copy as a table"
          onClick={() =>
            void navigator.clipboard.writeText([t.head, ...t.rows].map((r) => r.join('\t')).join('\n')).then(
              () => toast.show('Copied. Paste it into a document or a sheet.'),
              () => toast.show('The clipboard is not open to this window.'),
            )
          }
        >
          <ClipboardCopy />
        </Button>
        <Button tip="Download as CSV" onClick={() => download(csv(t), file.about.name + ' ' + tab.name.toLowerCase() + '.csv', 'text/csv')}>
          <Download />
        </Button>
      </header>
      <div>
        <table>
          <thead>
            <tr>
              {t.head.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i} onClick={t.ids && (() => go(t.ids![i]))} data-go={!!t.ids || undefined}>
                {r.map((c, k) => (
                  <td key={k}>
                    {t.swatch && k === r.length - 1 && <i style={{ background: t.swatch[i] }} />}
                    {t.ids && k === 1 ? <button type="button">{c}</button> : c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
