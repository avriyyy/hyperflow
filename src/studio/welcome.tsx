import { useEffect, useId, useRef, useState } from 'react'
import { api, Brand, Form } from './client'
import { chooseTheme, themeNow, wear, type Theme } from './theme'
import { Flowy } from '../work/crew/flowy'

const themes: Theme[] = ['Light', 'Dark', 'System']
function PickTheme({ value, set }: { value: Theme; set(v: Theme): void }) {
  const name = useId()
  return (
    <div className="welcome-theme">
      <span id={name}>Theme</span>
      <div role="radiogroup" aria-labelledby={name}>
        {themes.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => (set(v), wear(v))}>
            <i data-look={v} aria-hidden="true" />
            {v}
          </button>
        ))}
      </div>
      <small>You can change it later in Settings.</small>
    </div>
  )
}
export function FirstTime({ initialName, done }: { initialName: string; done(): void }) {
  const [value, set] = useState<Theme>(() => themeNow() ?? 'Light')
  const [next, proceed] = useState(false)
  if (next) return <MeetFlowy on="Start" done={done} />
  return (
    <div className="welcome">
      <Head step={1} of={2} />
      <div className="welcome-form">
        <h1>Welcome to Hyperflow</h1>
        <p>Your workspace is stored on this computer.</p>
        <Form action="Continue" submit={async (data) => {
          const name = String(data.get('name') ?? '').trim()
          if (!name) throw Error('Enter the name you want your agents to use.')
          await api('profile', { name, photo: '' })
          await chooseTheme(value)
          proceed(true)
        }}>
          <label>
            Your name
            <input name="name" required maxLength={80} autoComplete="name" autoFocus defaultValue={initialName} />
            <small>Agents in the panel receive this name when you message them.</small>
          </label>
          <PickTheme value={value} set={set} />
        </Form>
      </div>
    </div>
  )
}
const Head = ({ step, of }: { step: number; of: number }) => (
  <header>
    <Brand />
    {of > 1 && (
      <small>
        Step {step} of {of}
      </small>
    )}
  </header>
)

function MeetFlowy({ on, done }: { on: string; done: () => void }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  return (
    <div className="welcome meet-flowy">
      <Head step={2} of={2} />
      <div className="welcome-form">
        <Flowy mood="hello" size={56} />
        <h1 ref={title} tabIndex={-1}>
          Meet your agents
        </h1>
        <ul>
          <li>
            <b>Use the agents on this computer</b>
            <span>
              Open a project or Drafts. Show installed agents with <kbd>Ctrl</kbd> <kbd>J</kbd> and write what you need.
            </span>
          </li>
          <li>
            <b>You see every change</b>
            <span>You can undo agent edits. Your agent may send file content to its model provider.</span>
          </li>
          <li>
            <b>Work from another app</b>
            <span>Optional. Add the Hyperflow skill in Settings → External access to work from another app.</span>
          </li>
        </ul>
        <button type="button" className="primary" onClick={done}>
          {on}
        </button>
      </div>
    </div>
  )
}
