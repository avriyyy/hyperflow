import { Check, Folder, FolderPlus, StickyNote } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, loadAccount, message } from '../studio/client'
import type { Account, Summary } from '../studio/model'
import { Button, Dialog, toast } from './parts'
import { folderOf, foldersOf } from './places'

// Files save themselves, so what is left to decide is the project. A draft gets its name here as well.
export function Save({ a, file, flush, close }: { a: Account; file: Summary; flush(): Promise<void>; close(): void }) {
  const org = file.org ?? '',
    here = folderOf(a, file),
    all = foldersOf(a, org)
  const [name, call] = useState(file.name),
    [to, choose] = useState<string | undefined>(here || all[0]),
    // Without a project there is nothing to choose from.
    [fresh, begin] = useState(all.length ? undefined : ''),
    [err, fail] = useState(''),
    [busy, work] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    const folder = fresh === undefined ? to : fresh.trim(),
      title = name.trim()
    if (folder === undefined || (fresh !== undefined && !folder) || !title) return
    work(true)
    fail('')
    try {
      await flush()
      if (fresh !== undefined && !all.includes(folder)) await api('folder', { name: folder, org })
      const now = async () => (await loadAccount()).projects.find((p) => p.id === file.id)!
      if (title !== file.name) await api('rename', { project: file.id, version: (await now()).version, name: title })
      if (folder !== here) await api('organize', { project: file.id, version: (await now()).version, folder })
      await loadAccount()
      close()
      toast.show(folder ? 'Saved in ' + folder : title + ' is a draft again')
    } catch (e) {
      // The new project can be there already. It is one of the list then.
      await loadAccount().catch(() => {})
      fail(message(e))
      work(false)
    }
  }
  return (
    <Dialog title={here ? 'Move ' + file.name : 'Save to a project'} close={close}>
      <form className="w-form w-save" onSubmit={(e) => void save(e)}>
        {!here && (
          <label>
            Name
            <input autoFocus value={name} maxLength={100} required onFocus={(e) => e.target.select()} onChange={(e) => call(e.target.value)} />
          </label>
        )}
        {fresh === undefined ? (
          <fieldset>
            <legend>Project</legend>
            <div className="w-choose">
              {[...(here ? [''] : []), ...all].map((f) => (
                <label key={f}>
                  <input type="radio" name="project" checked={to === f} onChange={() => choose(f)} />
                  {f ? <Folder /> : <StickyNote />}
                  <span>{f || 'Drafts'}</span>
                  <Check />
                </label>
              ))}
            </div>
            <Button onClick={() => begin('')}>
              <FolderPlus /> New project
            </Button>
          </fieldset>
        ) : (
          <label>
            New project
            <input autoFocus={!!all.length} value={fresh} maxLength={100} placeholder="Client work" required onChange={(e) => begin(e.target.value)} />
          </label>
        )}
        {err && <p role="alert">{err}</p>}
        <div className="w-end">
          {fresh !== undefined && !!all.length && <Button onClick={() => begin(undefined)}>Back</Button>}
          <Button className="w-main" type="submit" disabled={busy}>
            {here ? 'Move' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
