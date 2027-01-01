import { ChevronRight, ChevronsUpDown, Files as FilesIcon, Folder, FolderOpen, House, LibraryBig, ListOrdered, LogOut, PanelLeft, PanelLeftOpen, Plus, Search, Settings2, SquareDashed, UserRound, BookOpen, Check, Compass, Pin, UsersRound } from 'lucide-react'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { Mark } from '../flow/mark'
import { api, go } from '../studio/client'
import { homeOf, type Account } from '../studio/model'
import { showAround } from '../studio/tour'
import { useDesk } from './desk'
import { Button, Face, Menu, type Choice } from './parts'
import { State, TaskLinks } from './agents'
import { desktop } from './desktop'
import { filesOf, folderOf, foldersOf, keep, kept, orgOf, projectURL, resumeURL } from './places'
import type { Task } from './task'
import { forgetPast } from './past'
import { UpdateNote } from './update'

function Row({ href, on, icon, children, action }: { href: string; on?: boolean; icon: ReactNode; children: string; action?: ReactNode }) {
  return (
    <div className="w-row-link" data-on={on ? '' : undefined}>
      <a href={href} title={children} aria-current={on ? 'page' : undefined}>
        {icon}
        <span>{children}</span>
      </a>
      {action}
    </div>
  )
}
// A project with its conversations. The open one shows them until the person folds it.
function Branch({ name, here, list, task, open, row }: { name: string; here: boolean; list: Task[]; task: string; open(t: Task): void; row(action: ReactNode): ReactNode }) {
  const [closed, fold] = useState(() => kept('fold:' + name)),
    [opened, unfold] = useState(() => kept('unfold:' + name)),
    [beside, put] = useState<{ x: number; y: number }>()
  if (!list.length) return <li>{row(undefined)}</li>
  const shown = here ? !closed : opened,
    live = list.find((t) => t.state === 'asking') ?? list.find((t) => t.state === 'working')
  const flip = (e: MouseEvent<HTMLElement>) => {
    // The strip has no room for a list under the letter, so it opens next to it.
    const strip = e.currentTarget.closest('.w-side')!.getBoundingClientRect()
    if (strip.width < 80) return put({ x: strip.right, y: e.currentTarget.parentElement!.getBoundingClientRect().top })
    // Folding the open one says nothing about how it looks from elsewhere, and the other way round.
    if (here) fold(!closed)
    else unfold(!opened)
    keep((here ? 'fold:' : 'unfold:') + name, here ? !closed : !opened)
  }
  return (
    <li>
      {row(
        <button type="button" className="w-button w-branch" aria-expanded={shown} aria-label={(shown ? 'Hide' : 'Show') + ' conversations of ' + (name || 'Drafts')} onClick={flip}>
          {live && <State state={live.state} ink={live.color} />}
          <ChevronRight />
        </button>,
      )}
      {shown && <TaskLinks list={list} task={task} open={open} />}
      {beside && (
        <Menu
          label={'Conversations of ' + (name || 'Drafts')}
          at={beside}
          close={() => put(undefined)}
          value={task}
          options={list.map((t) => ({ value: t.id, label: t.title, group: name || 'Drafts', icon: <State state={t.state} ink={t.color} /> }))}
          pick={(id) => open(list.find((t) => t.id === id)!)}
        />
      )}
    </li>
  )
}
// Projects, and under each what agents do in it. The files of a project are
// its tabs, so they are not listed here a second time. Folded it is a strip of icons;
// work.css does that by the width it has.
export function Sidebar({
  a,
  page,
  folder,
  find,
  make,
  hide,
  found,
  task,
  open,
}: {
  a: Account
  // The address without what comes after a file, to mark where the person is.
  page: string
  // The open project. Empty for drafts, undefined outside of projects.
  folder?: string
  find(): void
  make(): void
  hide(): void
  // Asks for the name of a new organization.
  found(): void
  // The conversation that is open, and how to open another.
  task: string
  open(t: Task): void
}) {
  const org = orgOf(a),
    folders = foldersOf(a),
    drafts = filesOf(a).filter((f) => !folderOf(a, f)).length
  const { tasks } = useDesk()
  const talks = (f: string) => (desktop ? tasks.filter((t) => t.folder === f && t.org === org) : [])
  const spaces: Choice[] = [
    ...['', ...a.organizations].map((v) => ({ value: 'org:' + v, label: v || homeOf(a), icon: v === org ? <Check /> : <i className="w-blank" /> })),
    '-',
    { value: 'new', label: 'New organization…', icon: <Plus /> },
  ]
  return (
    <nav className="w-side" aria-label="Workspace">
      <header>
        <Menu
          label="Workspace"
          options={spaces}
          pick={(v) => {
            if (v === 'new') return found()
            if (!v.startsWith('org:')) return go(v)
            localStorage.setItem('current-org:' + a.user.email, v.slice(4))
            go('/app')
          }}
          button={(open) => (
            <button type="button" className="w-space" title={org || homeOf(a)} onClick={open} aria-label="Switch workspace">
              <Mark />
              <span>{org || homeOf(a)}</span>
              <ChevronsUpDown />
            </button>
          )}
        />
      </header>
      <div className="w-go">
        <Row href="/app" on={page === '/app'} icon={<House />}>
          Home
        </Row>
        <div className="w-row-link w-find">
          <button type="button" title="Search (Ctrl K)" onClick={find}>
            <Search />
            <span>Search</span>
            <kbd>Ctrl K</kbd>
          </button>
        </div>
        <Row href="/app/files" on={page === '/app/files'} icon={<FilesIcon />}>
          All files
        </Row>
        <Row href="/app/library" on={page.startsWith('/app/library')} icon={<LibraryBig />}>
          Library
        </Row>
        <Row href="/app/recipes" on={page.startsWith('/app/recipes')} icon={<ListOrdered />}>
          Recipes
        </Row>
      </div>
      <div className="w-tree">
        <div className="w-head">
          <h2>Projects</h2>
          <Button tip="New project" onClick={make}>
            <Plus />
          </Button>
        </div>
        <ul>
          {folders.map((f) => (
            <Branch
              key={f}
              name={f}
              here={folder === f}
              list={talks(f)}
              task={task}
              open={open}
              row={(action) => (
              <Row
                action={action}
                href={folder === f ? projectURL(f) : resumeURL(a, f)}
                on={folder === f}
                icon={
                  <>
                    {folder === f ? <FolderOpen /> : <Folder />}
                    <b aria-hidden>{[...f][0]?.toUpperCase()}</b>
                  </>
                }
              >
                {f}
              </Row>
              )}
            />
          ))}
          {(drafts > 0 || !folders.length || folder === '') && (
            <Branch
              name=""
              here={folder === ''}
              list={talks('')}
              task={task}
              open={open}
              row={(action) => (
                <Row
                  href={folder === '' ? projectURL() : resumeURL(a)}
                  on={folder === ''}
                  icon={<SquareDashed />}
                  action={
                    <>
                      {drafts > 0 && <small>{drafts}</small>}
                      {action}
                    </>
                  }
                >
                  Drafts
                </Row>
              )}
            />
          )}
        </ul>
      </div>
      <UpdateNote />
      <footer>
        <Menu
          label="Account"
          options={[
            { value: '/app/settings', label: 'Settings', icon: <Settings2 /> },
            { value: 'tour', label: 'Show me around', icon: <Compass /> },
            // The desktop app belongs to whoever uses this computer.
          ]}
          pick={async (v) => {
            if (v === 'tour') {
              // It points at things on the first page.
              if (page !== '/app') go('/app')
              return void setTimeout(showAround, page === '/app' ? 0 : 500)
            }
            go(v)
          }}
          button={(open) => (
            <button type="button" className="w-me" title={a.user.name} onClick={open} aria-label="Profile menu">
              <Face name={a.user.name} photo={a.profile?.photo} />
              <span>{a.user.name}</span>
            </button>
          )}
        />
        <Button tip="Hide sidebar" keys="Ctrl \" onClick={hide}>
          <PanelLeft />
        </Button>
        <Button tip="Show sidebar" keys="Ctrl \" onClick={hide}>
          <PanelLeftOpen />
        </Button>
      </footer>
    </nav>
  )
}
