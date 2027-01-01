import { useState } from 'react'
import { api, Form, Modal, loadAccount } from './client'
import type { Account, Summary } from './model'
import { twoLetters } from '../work/parts'

export function Avatar({ name, photo }: { name: string; photo?: string }) {
  return photo ? (
    <img className="face" src={photo} alt={name} />
  ) : (
    <span className="face" aria-hidden="true">{twoLetters(name)}</span>
  )
}

export function Profile({ a, about }: { a: Account; about?: boolean }) {
  return about ? <h1 className="f-title">Pinned files</h1> : (
    <div className="profile">
      <Avatar name={a.user.name} photo={a.profile?.photo} />
      <h1>{a.user.name}</h1>
      <a className="f-button" href="/app/settings/profile">Edit local profile</a>
    </div>
  )
}
export function Pins({
  files,
  org,
  close,
}: {
  files: Summary[]
  org: string
  close: () => void
}) {
  const [ids, pick] = useState(files.filter((p) => p.pinned).map((p) => p.id)),
    [q, search] = useState('')
  return (
    <Modal title="Customize your pins" close={close}>
      <p>Select up to 4 files to feature on your profile.</p>
      <Form
        action="Save pins"
        cancel={close}
        submit={async () => {
          await api('pins', { ids, org })
          await loadAccount()
          close()
        }}
      >
        <div className="u-row">
          <input
            placeholder="Filter files"
            aria-label="Filter files"
            onChange={(e) => search(e.target.value)}
          />
          <small style={{ whiteSpace: 'nowrap' }}>
            {4 - ids.length} remaining
          </small>
        </div>
        {files
          .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
          .map((p) => (
            <label key={p.id} className="inline">
              <input
                type="checkbox"
                checked={ids.includes(p.id)}
                disabled={!ids.includes(p.id) && ids.length >= 4}
                onChange={(e) =>
                  pick(
                    e.target.checked
                      ? [...ids, p.id]
                      : ids.filter((i) => i !== p.id),
                  )
                }
              />
              {p.name}
            </label>
          ))}
      </Form>
    </Modal>
  )
}
