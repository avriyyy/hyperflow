import { ArrowDownToLine } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import installed from '../../engine/version.json'
import { Button, Dialog } from './parts'
import { keep, kept } from './places'

// Only the native shell knows the installer and the signing key to trust.
// The UI can request an action for the exact version the person has seen.
type News = {
  send(action: string): void
  automatic: boolean
  checking: boolean
  state: 'idle' | 'current' | 'unsupported' | 'offline' | 'new' | 'loading' | 'installing' | 'failed'
  version?: string
  notes?: string
  percent?: number
  why?: string
}
type Shell = Window & { hyperflowUpdate?: News }
const read = () => (window as Shell).hyperflowUpdate
const subscribe = (notify: () => void) => {
  window.addEventListener('hyperflow:update', notify)
  return () => window.removeEventListener('hyperflow:update', notify)
}
const useNews = () => useSyncExternalStore(subscribe, read, () => undefined)
const skipped = (version: string) => 'skip-release:' + version
const busy = (v: News) => v.state === 'loading' || v.state === 'installing'
const title = (v: News) => {
  if (v.state === 'installing') return 'Installing…'
  if (v.state === 'loading') return v.percent ? `Downloading ${v.percent}%` : 'Downloading…'
  if (v.state === 'failed') return 'Update failed'
  return 'Update available'
}
const error = (v: News) =>
  v.why === 'download'
    ? 'Could not download or verify this update.'
    : v.why === 'package'
      ? 'The installed version changed. Quit Hyperflow and reopen it before updating.'
      : v.why === 'space'
        ? 'Free up space and try again.'
        : 'Installation failed. Check your permissions and try again.'

function Install({ news, settings }: { news: News; settings?: boolean }) {
  const label = news.state === 'failed' ? 'Retry' : 'Update'
  return (
    <button
      type="button"
      className={settings ? 'f-button primary' : 'w-button w-main'}
      disabled={news.checking}
      aria-description={`Install Hyperflow ${news.version} and restart`}
      onClick={() => news.send('install/' + news.version)}
    >
      {label}
    </button>
  )
}

function Progress({ news }: { news: News }) {
  const percent = news.state === 'loading' ? news.percent : undefined
  return <progress aria-label={title(news)} max={100} value={percent || undefined} />
}

export function UpdateNote() {
  const news = useNews()
  const [open, expand] = useState(false)
  const [hidden, hide] = useState('')
  if (!news?.version) return null
  const { version, notes } = news
  if (!busy(news) && (hidden === version || kept(skipped(version)))) return null
  const label = title(news)
  return (
    <>
      <div className="w-update" role="status" data-busy={busy(news) || undefined}>
        <Button className="w-update-info" tip={`${label} · Hyperflow ${version}`} aria-haspopup="dialog" onClick={() => expand(true)}>
          <ArrowDownToLine />
          <span>
            <b>{label}</b>
            {busy(news) ? <Progress news={news} /> : `Version ${version}`}
          </span>
        </Button>
        {!busy(news) && <Install news={news} />}
      </div>
      {open && (
        <Dialog title={`Hyperflow ${version}`} close={() => expand(false)}>
          {notes && (
            <p className="w-release-notes" tabIndex={0}>
              {notes}
            </p>
          )}
          {busy(news) ? (
            <div role="status" className="w-update-progress">
              {label}
              <Progress news={news} />
            </div>
          ) : (
            <>
              {news.state === 'failed' && <p role="alert">{error(news)}</p>}
              <p>You have version {installed.version}. Hyperflow will install the update and restart. Your system may ask for permission.</p>
              <div className="w-release-actions">
                <Button
                  onClick={() => {
                    keep(skipped(version), true)
                    hide(version)
                    expand(false)
                  }}
                >
                  Skip this version
                </Button>
                <Install news={news} />
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  )
}

export function UpdateSettings() {
  const news = useNews()
  if (!news || news.state === 'unsupported') return null
  const status = news.checking
    ? 'Checking GitHub…'
    : news.state === 'offline'
      ? 'Could not check for updates. Try again later.'
      : news.state === 'current'
        ? 'Hyperflow is up to date.'
        : news.state === 'failed'
          ? error(news)
          : news.version
            ? `${title(news)} · ${news.version}`
            : ''
  return (
    <>
      <h2>Updates</h2>
      <div className="setting-card">
        <div className="set-row">
          <span>
            Hyperflow {installed.version}
            <small aria-live="polite">{status}</small>
          </span>
          {busy(news) ? (
            <Progress news={news} />
          ) : news.version ? (
            <Install news={news} settings />
          ) : (
            <button type="button" className="f-button" disabled={news.checking} onClick={() => news.send('check')}>
              Check for updates
            </button>
          )}
        </div>
        <label className="set-row">
          <span>
            Check automatically<small>Check GitHub Releases at startup and every six hours.</small>
          </span>
          <span>
            <input type="checkbox" checked={news.automatic} onChange={e => news.send(e.target.checked ? 'enable' : 'disable')} />
          </span>
        </label>
      </div>
    </>
  )
}
