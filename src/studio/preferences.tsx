import { chooseTheme, type Theme } from './theme'
import { desktop } from '../work/desktop'
import { useEffect, useState } from 'react'
import { Form, Modal, api, loadAccount } from './client'
import { Avatar } from './profile'
import { homeOf, type Account } from './model'
import { amount, type Limits } from '../work/plan'
import { UpdateSettings } from '../work/update'

// How full the account is. Reading and export always work, so this only warns.
function Room() {
  const [now, set] = useState<{ used: number; limits: Limits }>()
  useEffect(() => {
    api<{ used: number; limits: Limits }>('storage').then(set, () => {})
  }, [])
  if (!now) return null
  const part = Math.min(1, now.used / now.limits.room)
  return (
    <>
      <h2>Storage</h2>
      <div className="setting-card">
        <div className="setting-line">
          Files and pictures
          <span className="room" data-full={part > 0.9 || undefined}>
            {!desktop && <meter min={0} max={1} value={part} aria-label="Storage used" />}
            {amount(now.used)}{desktop ? ' on this computer' : ' of ' + amount(now.limits.room)}
          </span>
        </div>
      </div>
    </>
  )
}

function Options({
  label,
  values,
  storage,
}: {
  label: string
  values: string[]
  storage: string
}) {
  const [value, set] = useState(localStorage.getItem(storage) || values[0])
  return (
    <div className="setting-line">
      <b>{label}</b>
      <div className="choices" role="radiogroup" aria-label={label}>
        {values.map((v) => (
          <button
            role="radio"
            key={v}
            aria-checked={v === value}
            onClick={() => {
              if (storage === 'studio-theme') {
                void chooseTheme(v as Theme).then(() => loadAccount()).catch(() => set(value))
              } else localStorage.setItem(storage, v)
              set(v)
            }}
          >
            <i className={'sample-' + v} />
            {v}
          </button>
        ))}
      </div>
    </div>
  )
}
export function Preferences({ a }: { a: Account }) {
  const [saved, say] = useState('')
  return (
    <>
      <h2>Workspace</h2>
      <div className="setting-card">
        <Form
          action="Save name"
          submit={async (d) => {
            say('')
            await api('workspace', { name: d.get('workspace') })
            say('Name saved.')
          }}
        >
          <label className="setting-line">
            Name of your personal workspace
            <input required name="workspace" maxLength={100} defaultValue={homeOf(a)} />
          </label>
          {saved && <p role="status">{saved}</p>}
        </Form>
      </div>
      <h2>Appearance</h2>
      <div className="setting-card">
        <Options
          label="Theme"
          storage="studio-theme"
          values={['Light', 'System', 'Dark']}
        />
      </div>
      <UpdateSettings />
      <h2>Canvas</h2>
      <div className="setting-card">
        <Options
          label="Selection behavior"
          storage="studio-select"
          values={['Deep', 'Classic']}
        />
        {['Small nudge', 'Large nudge'].map((v, i) => (
          <label key={v} className="setting-line">
            {v}
            <input
              type="number"
              min={1}
              max={500}
              defaultValue={localStorage.getItem(v) || (i ? 10 : 1)}
              onChange={(e) => {
                if (e.target.value && e.target.validity.valid)
                  localStorage.setItem(v, e.target.value)
              }}
            />
          </label>
        ))}
      </div>
    </>
  )
}
export function AccountSettings({ a }: { a: Account }) {
  const [photo, set] = useState(a.profile?.photo || ''),
    [error, say] = useState(''),
    [saved, done] = useState('')
  return (
    <>
      <h2>Profile</h2>
      <div className="setting-card">
        <Form
          action="Save profile"
          submit={async (d) => {
            done('')
            await api('profile', {
              photo,
              ...Object.fromEntries(d),
            })
            await loadAccount()
            done('Profile saved.')
          }}
        >
          <div className="setting-line">
            Avatar
            <label className="photo">
              <Avatar name={a.user.name} photo={photo} />
              <input
                type="file"
                aria-label="Change avatar"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  if (f.size > 510000) {
                    say('Choose an image under 500 KB.')
                    return
                  }
                  const reader = new FileReader()
                  reader.onload = () => {
                    set(String(reader.result))
                    say('')
                  }
                  reader.readAsDataURL(f)
                }}
              />
            </label>
          </div>
          {error && <p role="alert">{error}</p>}
          <label className="setting-line">
            Display name
            <input required name="name" defaultValue={a.user.name} />
          </label>
          {saved && <p role="status">{saved}</p>}
        </Form>
      </div>
      <Room />
    </>
  )
}
