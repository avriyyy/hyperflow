import { ArrowDownToLine, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import installed from '../../engine/version.json'
import type { DesktopRelease, ReleaseCheck } from '../server/releases'
import { api } from '../studio/client'
import { Button, Dialog } from './parts'
import { keep, kept } from './places'

const automatic = 'release-checks'
const skipped = (version: string) => 'skip-release:' + version

function ReleaseDialog({ release, close, skip }: { release: DesktopRelease; close(): void; skip(): void }) {
  const { version, notes, page, packages } = release
  return (
    <Dialog title={`Hyperflow ${version} is available`} close={close}>
      <p>You have version {installed.version}. Download the installer, then quit Hyperflow before installing it.</p>
      {notes && (
        <p className="w-release-notes" tabIndex={0}>
          {notes}
        </p>
      )}
      <p>
        <a href={page} target="_blank" rel="noreferrer">
          View release and checksums on GitHub
        </a>
      </p>
      <div className="w-release-actions">
        <Button onClick={skip}>Skip this version</Button>
        {packages.map(({ label, url }) => (
          <a
            key={url}
            className="w-button w-main"
            href={url}
            target="_blank"
            rel="noreferrer"
            aria-label={label.startsWith('Download') ? label : 'Download ' + label}
          >
            {label}
          </a>
        ))}
      </div>
    </Dialog>
  )
}

export function UpdateNote() {
  const [release, show] = useState<DesktopRelease | null>(null)
  const [open, expand] = useState(false)
  useEffect(() => {
    if (!kept(automatic, true)) return
    let done = false
    let timer: number
    async function check() {
      let delay = 15 * 60_000
      try {
        const { update, retryIn } = await api<ReleaseCheck>('desktop-release')
        if (done) return
        show(update && !kept(skipped(update.version)) ? update : null)
        delay = retryIn
      } catch {
        // A background check must never interrupt editing.
      }
      if (!done) timer = window.setTimeout(check, Math.max(1000, delay))
    }
    void check()
    return () => {
      done = true
      window.clearTimeout(timer)
    }
  }, [])
  if (!release) return null
  const label = `Hyperflow ${release.version} is available`
  return (
    <>
      <div className="w-update" role="status">
        <Button tip={label} aria-haspopup="dialog" onClick={() => expand(true)}>
          <ArrowDownToLine />
          <span>
            <b>Update available</b>Version {release.version}
          </span>
          <ChevronRight />
        </Button>
      </div>
      {open && (
        <ReleaseDialog
          release={release}
          close={() => expand(false)}
          skip={() => {
            keep(skipped(release.version), true)
            show(null)
            expand(false)
          }}
        />
      )}
    </>
  )
}

export function UpdateSettings() {
  const [enabled, enable] = useState(() => kept(automatic, true))
  const [result, set] = useState<ReleaseCheck>()
  const [busy, wait] = useState(false)
  const check = async () => {
    wait(true)
    try {
      set(await api<ReleaseCheck>('desktop-release?manual'))
    } catch {
      set({ failed: true, update: null, retryIn: 0 })
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <h2>Updates</h2>
      <div className="setting-card">
        <div className="set-row">
          <span>
            Hyperflow {installed.version}
            <small aria-live="polite">
              {busy ? (
                'Checking GitHub…'
              ) : result?.failed ? (
                'Could not reach GitHub. Try again later.'
              ) : result?.update ? (
                <a className="release-link" href={result.update.page} target="_blank" rel="noreferrer">
                  Download {result.update.version} on GitHub
                </a>
              ) : result ? (
                'Hyperflow is up to date.'
              ) : null}
            </small>
          </span>
          <button type="button" className="f-button" disabled={busy} onClick={check}>
            Check for updates
          </button>
        </div>
        <label className="set-row">
          <span>
            Check automatically<small>Check GitHub Releases at startup and every six hours.</small>
          </span>
          <span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={e => {
                keep(automatic, e.target.checked)
                enable(e.target.checked)
              }}
            />
          </span>
        </label>
      </div>
    </>
  )
}
