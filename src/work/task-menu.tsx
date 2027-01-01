import { Copy, Ellipsis, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, message } from '../studio/client'
import { Button, Dialog, Menu, toast } from './parts'
import type { Task, TaskView } from './task'

const fail = (e: unknown) => toast.show(message(e))
// What a person does with a whole conversation, from its title and from the tree at the left.
export function TaskMenu({ task, at, close, gone }: { task: Task; at?: { x: number; y: number }; close?(): void; gone?(): void }) {
  const [step, go] = useState<'' | 'rename' | 'delete'>('')
  const on = useRef('')
  const next = (v: 'rename' | 'delete') => {
    on.current = v
    go(v)
  }
  const done = () => {
    on.current = ''
    go('')
    close?.()
  }
  const copy = async () => {
    const { said, agent } = await api<TaskView>('tasks/' + task.id)
    await navigator.clipboard.writeText(
      said
        .filter((s) => s.who !== 'step')
        .map((s) => '**' + (s.who === 'user' ? 'You' : (agent?.name ?? 'Agent')) + '**\n\n' + s.text)
        .join('\n\n'),
    )
    toast.show('Copied the conversation')
  }
  return (
    <>
      {!(at && step) && (
        <Menu
          label={task.title}
          at={at}
          // It says that it closed before it says what was picked.
          close={() => at && setTimeout(() => !on.current && close?.())}
          options={[
            { value: 'rename', label: 'Rename', icon: <Pencil /> },
            { value: 'copy', label: 'Copy conversation', icon: <Copy /> },
            '-',
            { value: 'delete', label: 'Delete', icon: <Trash2 />, danger: true },
          ]}
          pick={(v) => (v === 'copy' ? void copy().catch(fail) : next(v as 'rename' | 'delete'))}
          button={
            at
              ? undefined
              : (open) => (
                  <Button tip="More for this conversation" onClick={open}>
                    <Ellipsis />
                  </Button>
                )
          }
        />
      )}
      {step === 'rename' && (
        <Dialog title="Rename conversation" close={done}>
          <form
            className="w-form"
            onSubmit={(e) => {
              e.preventDefault()
              const title = String(new FormData(e.currentTarget).get('title')).trim()
              if (title) void api('tasks/' + task.id, { do: 'rename', title }).then(done, fail)
            }}
          >
            <input name="title" aria-label="Name" autoFocus defaultValue={task.title} maxLength={80} onFocus={(e) => e.target.select()} />
            <div className="w-end">
              <Button onClick={done}>Cancel</Button>
              <Button className="w-main" type="submit">
                Rename
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {step === 'delete' && (
        <Dialog title="Delete this conversation?" close={done}>
          <p>{task.state === 'working' ? 'The agent stops. ' : ''}What it made stays in your files, but “Undo all” is gone with it.</p>
          <div className="w-end">
            <Button onClick={done}>Cancel</Button>
            <Button className="w-main" onClick={() => void api('tasks/' + task.id, { do: 'remove' }).then(() => (done(), gone?.()), fail)}>
              Delete
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
