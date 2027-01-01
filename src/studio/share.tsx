import { LockKeyhole, Globe, Link2, Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Project } from './model'
import type { Mutate } from './editor'
import { Form, Modal, message } from './client'
export function Sharing({
  project,
  memberCount,
  owner,
  home,
  mutate,
  close,
}: {
  memberCount: number
  project: Project
  owner: string
  home: string
  mutate: Mutate
  close: () => void
}) {
  const [msg, status] = useState(''),
    [busy, wait] = useState(false)
  const [copied, setCopied] = useState(0)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(0), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  async function access(data: Record<string, unknown>) {
    wait(true)
    try {
      await mutate('access', data)
      status('Access updated.')
    } catch (e) {
      status(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title="Share this file" close={close}>
      <div className="sharing u-stack">
        <Form
          action="Invite"
          submit={async (d) => {
            await mutate('access', { viewer: d.get('viewer') })
            status('Viewer added. Send them the link.')
          }}
        >
          <input
            type="email"
            name="viewer"
            placeholder="Invite by email…"
            aria-label="Email address"
            required
          />
          <small>Viewer</small>
        </Form>
        <small>
          People you invite can look at every page.
          They cannot edit. No email is sent, so send them the link yourself.
        </small>
        <b>Who has access</b>
        {(project.org || memberCount > 1) && (
          <div className="u-row">
            <i>{(project.org || home)[0]}</i>
            <span>{project.org || home}</span>
            <small>
              {memberCount} {memberCount === 1 ? 'member' : 'members'}
            </small>
          </div>
        )}
        <div className="u-row">
          <i>{owner[0]}</i>
          <span>{owner} (you)</span>
          <small>Owner</small>
        </div>
        {project.viewers?.map((v) => (
          <div className="u-row" key={v}>
            {v}
            <button
              disabled={busy}
              onClick={() => access({ viewer: v, remove: true })}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="share-access">
          {project.public ? <Globe /> : <LockKeyhole />}
          <select
            aria-label="Link access"
            value={project.public ? 'public' : 'private'}
            disabled={busy}
            onChange={(e) => access({ public: e.target.value === 'public' })}
          >
            <option value="private">Members and invited people</option>
            <option value="public">Anyone with the link</option>
          </select>
          <button
            className="primary"
            aria-live="polite"
            onClick={async () => {
              const url = location.origin + '/preview/' + project.id
              try {
                await navigator.clipboard.writeText(url)
                status((current) => (current === url ? '' : current))
                setCopied((count) => count + 1)
              } catch {
                setCopied(0)
                status(url)
              }
            }}
          >
            {copied ? <Check /> : <Link2 />}
            {copied ? 'Copied!' : 'Copy link'}
          </button>
        </div>
        {msg && <small role="status">{msg}</small>}
      </div>
    </Modal>
  )
}
