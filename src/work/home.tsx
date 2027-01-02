import { Ellipsis, Folder, Plus, LayoutTemplate, Pencil, Trash2, Upload } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ago, api, go, loadAccount, message } from '../studio/client'
import type { Account, Summary } from '../studio/model'
import { Tour } from '../studio/tour'
import { Cover } from './cover'
import { KindArt } from './kind-art'
import type { Brand } from './kind'
import { about, kindList, urlOf } from './kinds'
import { Button, Dialog, Menu } from './parts'
import { filesOf, folderOf, foldersOf, orgOf, projectURL, resumeURL, tabsOf } from './places'
import { RulesCard } from './rules'
import { StyleCard } from './style-card'
import type { Add } from './shell'

function Card({ a, file, where }: { a: Account; file: Summary; where?: boolean }) {
  const { icon: Icon, title } = about(file.kind)
  return (
    <a className="w-file" href={urlOf(file)}>
      <Cover file={file} />
      <span>
        <Icon role="img" aria-label={title} />
        <b title={file.name}>{file.name}</b>
      </span>
      <small>
        {where ? (folderOf(a, file) || 'Drafts') + ', ' : ''}
        {ago(file.updated)}
      </small>
    </a>
  )
}
// The seven kinds. Pressing one makes the file at once: there is nothing to fill in first.
const Kinds = ({ add, folder }: { add: Add; folder?: string }) => (
  <div className="w-start">
    <div className="w-kinds">
      {kindList.map(({ kind, title, hint, beta }) => (
        <button key={kind} type="button" onClick={() => add(kind, folder)}>
          <KindArt kind={kind} />
          <b>
            {title}
            {beta && <i className="w-beta">Beta</i>}
          </b>
          <span>{hint}</span>
        </button>
      ))}
    </div>
  </div>
)
// Instead of an empty file.
const Others = ({ add, folder }: { add: Add; folder: string }) => (
  <div className="w-others">
    <Button onClick={() => add('template', folder)}>
      <LayoutTemplate /> From a template
    </Button>
    <Button onClick={() => add('import', folder)}>
      <Upload /> Open from this computer
    </Button>
  </div>
)
// A project looks like the file in it that changed last.
function Project({ a, name, last, count }: { a: Account; name: string; last?: Summary; count: number }) {
  return (
    <li>
      <a href={resumeURL(a, name)}>
        {last ? (
          <Cover file={last} />
        ) : (
          <span className="w-cover">
            <Folder />
          </span>
        )}
        <b>
          {name}
        </b>
        <small>{last ? (count === 1 ? '1 file' : count + ' files') + ', ' + ago(last.updated) : 'Empty'}</small>
      </a>
    </li>
  )
}
const most = { files: 6, projects: 5 }
export function Home({ a, add, project }: { a: Account; add: Add; project(): void }) {
  const [every, all] = useState(false)
  const files = filesOf(a),
    folders = foldersOf(a)
      .map((name) => {
        const inside = tabsOf(a, name)
        return { name, count: inside.length, last: inside.reduce<Summary | undefined>((x, y) => (x && x.updated >= y.updated ? x : y), undefined) }
      })
      .sort((x, y) => (y.last?.updated ?? 0) - (x.last?.updated ?? 0))
  return (
    <div className="w-page">
      <div className="w-band">
        <header className="w-hello">
          <h1>What are we making?</h1>
          <Others add={add} folder="" />
        </header>
        <Kinds add={add} folder="" />
      </div>
      <div className="w-lately">
        {files.length > 0 && (
          <section>
            <header>
              <h2>Recent files</h2>
              {files.length > most.files && (
                <a className="w-button" href="/app/files">
                  All {files.length} files
                </a>
              )}
            </header>
            <div className="w-files">
              {files.slice(0, most.files).map((f) => (
                <Card key={f.id} a={a} file={f} where />
              ))}
            </div>
          </section>
        )}
        <section>
          <header>
            <h2>Projects</h2>
            <Button onClick={project}>
              <Plus /> New project
            </Button>
          </header>
          {folders.length ? (
            <ul className="w-projects">
              {folders.slice(0, every ? undefined : most.projects).map((f) => (
                <Project key={f.name} a={a} {...f} />
              ))}
            </ul>
          ) : (
            <p className="w-none">Put files that belong together in a project. They open as tabs, share one style, and an agent in there sees nothing else.</p>
          )}
          {folders.length > most.projects && !every && <Button onClick={() => all(true)}>All {folders.length} projects</Button>}
        </section>
      </div>
      <div className="studio w-lift">
        <Tour a={a} page="files" />
      </div>
    </div>
  )
}

function Rename({ a, folder, close }: { a: Account; folder: string; close(): void }) {
  const [err, fail] = useState('')
  return (
    <Dialog title="Rename project" close={close}>
      <form
        className="w-form"
        onSubmit={async (e: FormEvent<HTMLFormElement>) => {
          e.preventDefault()
          const name = String(new FormData(e.currentTarget).get('name')).trim()
          if (!name || name === folder) return close()
          try {
            await api('folder', { from: folder, name, org: orgOf(a) })
            await loadAccount()
            close()
            go(projectURL(name))
          } catch (e) {
            fail(message(e))
          }
        }}
      >
        <label>
          Name
          <input name="name" defaultValue={folder} maxLength={100} required />
        </label>
        {err && <p role="alert">{err}</p>}
        <Button className="w-main" type="submit">
          Rename
        </Button>
      </form>
    </Dialog>
  )
}
function Remove({ a, folder, count, close }: { a: Account; folder: string; count: number; close(): void }) {
  const [err, fail] = useState('')
  return (
    <Dialog title={'Delete ' + folder + '?'} close={close}>
      <p>{count ? (count === 1 ? 'Its file moves' : 'Its ' + count + ' files move') + ' to Drafts. ' : ''}The project style, rules and conversations are deleted.</p>
      {err && <p role="alert">{err}</p>}
      <div className="w-end">
        <Button onClick={close}>Cancel</Button>
        <Button
          className="w-main"
          onClick={async () => {
            try {
              await api('folder', { from: folder, org: orgOf(a), remove: true })
              await loadAccount()
              close()
              go('/app')
            } catch (e) {
              fail(message(e))
            }
          }}
        >
          Delete project
        </Button>
      </div>
    </Dialog>
  )
}
// The first tab of a project. Without a folder these are the drafts.
export function ProjectPage({ a, folder, add, brand, saved }: { a: Account; folder: string; add: Add; brand?: Brand; saved(b: Brand): void }) {
  const files = tabsOf(a, folder)
  const [dialog, ask] = useState('')
  if (folder && !foldersOf(a).includes(folder))
    return (
      <div className="w-empty">
        <h1>There is no project called {folder}</h1>
        <p>It may have been renamed or deleted.</p>
        <a href="/app">Home</a>
      </div>
    )
  return (
    <div className="w-page" data-brand={folder ? '' : undefined}>
      <header className="w-hello">
        <h1>{folder || 'Drafts'}</h1>
        {folder && (
          <Menu
            label={'More for ' + folder}
            options={[
              { value: 'rename', label: 'Rename project', icon: <Pencil /> },
              { value: 'remove', label: 'Delete project', icon: <Trash2 />, danger: true },
            ]}
            pick={ask}
            button={(open) => (
              <Button tip={'More for ' + folder} onClick={open}>
                <Ellipsis />
              </Button>
            )}
          />
        )}
      </header>
      <div className="w-main-col">
        {files.length > 0 && (
          <section>
            <div className="w-files">
              {files.map((f) => (
                <Card key={f.id} a={a} file={f} />
              ))}
            </div>
          </section>
        )}
        <section>
          <header>
            <h2>{files.length ? 'Add to this project' : folder ? 'Start with' : 'Start a draft'}</h2>
            <Others add={add} folder={folder} />
          </header>
          <Kinds add={add} folder={folder} />
        </section>
      </div>
      {folder && (
        <div className="w-asides">
          <StyleCard key={folder + ' style'} a={a} folder={folder} brand={brand} saved={saved} />
          <RulesCard key={folder} a={a} folder={folder} />
        </div>
      )}
      {dialog === 'rename' && <Rename a={a} folder={folder} close={() => ask('')} />}
      {dialog === 'remove' && <Remove a={a} folder={folder} count={files.length} close={() => ask('')} />}
    </div>
  )
}
