import { Link2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, loadAccount, message } from '../studio/client'
import type { Account, Project, Summary } from '../studio/model'
import { Button, Dialog } from './parts'

export function Share({ a, file, close }: { a: Account; file: Summary; close(): void }) {
  const [now, set] = useState<{ public: boolean; viewers: string[] }>(),
    [said, say] = useState('')
  const link = location.origin + '/preview/' + file.id
  useEffect(() => {
    api<Project>('project/' + file.id).then(
      (p) => set({ public: !!p.public, viewers: p.viewers ?? [] }),
      (e) => say(message(e)),
    )
  }, [file.id])
  async function access(data: Record<string, unknown>, text: string) {
    try {
      const version = (await loadAccount()).projects.find((p) => p.id === file.id)!.version
      const p = await api<Project>('access', { project: file.id, version, ...data })
      set({ public: !!p.public, viewers: p.viewers ?? [] })
      say(text)
    } catch (e) {
      say(message(e))
    }
  }
  return (
    <Dialog title={'Share ' + file.name} close={close}>
      <form
        className="w-invite"
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget
          void access({ viewer: new FormData(form).get('viewer') }, 'They can open it now. Send them the link.').then(() => form.reset())
        }}
      >
        <input type="email" name="viewer" required placeholder="Email address" aria-label="Email address" />
        <Button className="w-main" type="submit">
          Invite
        </Button>
      </form>
      <ul className="w-people">
        <li>
          <span>{a.user.name} (you)</span>
          <small>Owner</small>
        </li>
        {now?.viewers.map((v) => (
          <li key={v}>
            <span>{v}</span>
            <Button className="w-text" onClick={() => void access({ viewer: v, remove: true }, 'Removed.')}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <div className="w-link">
        <label>
          <input
            type="checkbox"
            disabled={!now}
            checked={!!now?.public}
            onChange={(e) => void access({ public: e.target.checked }, e.target.checked ? 'Everyone with the link can look at it.' : 'Only the people above can open it.')}
          />
          Everyone with the link can view
        </label>
        <Button
          onClick={() =>
            void navigator.clipboard.writeText(link).then(
              () => say('Link copied.'),
              () => say(link),
            )
          }
        >
          <Link2 /> Copy link
        </Button>
      </div>
      <p role="status">{said || 'People you invite can look at it, not change it. No email is sent.'}</p>
    </Dialog>
  )
}
