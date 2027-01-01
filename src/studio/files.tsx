import { Profile, Pins } from './profile'
import { useEffect, useState } from 'react'
import { Ellipsis, LayoutGrid, List, Pin, Search } from 'lucide-react'
import { ago, api, go, loadAccount, message, Modal, Form } from './client'
import { Cover } from '../work/cover'
import { about, urlOf } from '../work/kinds'
import { foldersOf, orgOf } from '../work/places'
import { homeOf, type Account, type Summary, type Project } from './model'

const KindIcon = ({ kind }: { kind?: Summary['kind'] }) => {
  const { icon: Icon, title } = about(kind)
  return <Icon className="f-kind" role="img" aria-label={title} />
}
export function Files({
  a: initial,
  overview = false,
}: {
  a: Account
  overview?: boolean
}) {
  const [a, refresh] = useState(initial)
  useEffect(() => refresh(initial), [initial])
  const [query, search] = useState(''),
    [list, toggle] = useState(
      () => localStorage.getItem('files-view') === 'list',
    ),
    [menu, show] = useState(''),
    [sel, select] = useState(''),
    [dialog, ask] = useState(''),
    [filter, choose] = useState('All'),
    [err, fail] = useState(''),
    [busy, set] = useState(false)
  const [pages, loadPages] = useState<Project['boards']>([])
  const file = a.projects.find((p) => p.id === sel)
  const org = orgOf(a)
  const files = a.projects.filter((p) => (p.org || '') === org)
  const active = files.filter((p) => !p.archived)
  const pins = active.some((p) => p.pinned)
    ? active.filter((p) => p.pinned)
    : active.slice(0, 4)
  const parts = ['All', 'Trash']
  const holds = (part: string, p: Summary) => p.archived === (part === 'Trash')
  const rows = files.filter(
        (p) =>
          holds(filter, p) &&
          (!overview || pins.includes(p)) &&
          p.name.toLowerCase().includes(query.toLowerCase()),
      )
  const allFolders = foldersOf(a)
  function pop(key: string) {
    show(menu === key ? '' : key)
  }
  async function run(task: () => Promise<void>) {
    if (busy) return
    show('')
    fail('')
    set(true)
    try {
      await task()
    } catch (e) {
      fail(message(e))
    } finally {
      set(false)
    }
  }
  async function change(
    p: Summary,
    action: string,
    data: Record<string, unknown> = {},
  ) {
    await api(action, { project: p.id, version: p.version, ...data })
    ask('')
    select('')
    try {
      refresh(await loadAccount())
    } catch {
      fail('Saved. Reload to refresh the file list.')
    }
  }
  function more(p: Summary) {
    return (
      <div
        className="f-menu"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {!p.archived && (
          <>
            <button
              onClick={() => {
                show('')
                ask('Rename')
              }}
            >
              Rename
            </button>
            {a.organizations.length > 0 && (
              <button
                onClick={() => {
                  show('')
                  ask('Move to organization')
                }}
              >
                Move to organization
              </button>
            )}
            <button
              onClick={() => {
                show('')
                ask('Move to project')
              }}
            >
              Move to project
            </button>
            <button
              onClick={() =>
                run(() => change(p, 'organize', { pinned: !p.pinned }))
              }
            >
              {p.pinned ? 'Unpin' : 'Pin'}
            </button>
            {(p.kind ?? 'design') === 'design' && <button
              onClick={async () => {
                try {
                  const project = await api<Project>('project/' + p.id)
                  loadPages(project.boards.filter((b) => b.mode !== 'paper'))
                  select(p.id)
                  show('')
                  ask('Set thumbnail')
                } catch (e) {
                  fail(message(e))
                }
              }}
            >
              Set thumbnail
            </button>}
          </>
        )}
        <button
          onClick={() => {
            show('')
            ask(p.archived ? 'Restore' : 'Move to trash')
          }}
        >
          {p.archived ? 'Restore' : 'Move to trash'}
        </button>
        {p.archived && (
          <button
            className="danger"
            onClick={() => {
              show('')
              ask('Delete forever')
            }}
          >
            Delete forever
          </button>
        )}
      </div>
    )
  }
  return (
    <div
      className="files"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('dialog')) return
        show('')
        select('')
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          show('')
          select('')
        }
      }}
    >
      <div className="f-body">
        <div className={overview ? 'f-overview' : 'f-content'}>
          {overview && (
            <div>
              <Profile a={a} />
            </div>
          )}
          <div>
            {overview && <Profile a={a} about />}
            {!overview && <h1 className="f-title">All files</h1>}
            <div className="f-controls" onClick={(e) => e.stopPropagation()}>
              {overview ? (
                <span>Files</span>
              ) : (
                <>
                  <nav className="f-parts" aria-label="Which files">
                    {parts.map((k) => (
                      <button key={k} aria-pressed={filter === k} onClick={() => choose(k)}>
                        {k}
                        <small>{files.filter((p) => holds(k, p)).length}</small>
                      </button>
                    ))}
                  </nav>
                  <span style={{ flex: 1 }} />
                  <label className="f-search">
                    <Search />
                    <input
                      type="search"
                      placeholder="Search all files…"
                      aria-label="Search all files and projects"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                  </label>
                  <div className="f-switch">
                    {[false, true].map((v) => (
                      <button
                        key={String(v)}
                        aria-label={v ? 'List view' : 'Grid view'}
                        aria-pressed={list === v}
                        onClick={() => {
                          toggle(v)
                          localStorage.setItem(
                            'files-view',
                            v ? 'list' : 'grid',
                          )
                        }}
                      >
                        {v ? <List /> : <LayoutGrid />}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {overview && (
                <>
                  <span style={{ flex: 1 }} />
                  <button onClick={() => ask('Pins')}>Customize your pins</button>
                </>
              )}
            </div>
            {err && <p role="alert">{err}</p>}
            <div className={list && !overview ? 'file-list' : 'file-grid'}>
              {rows.map((p) => (
                <div
                  key={p.id}
                  className={'file-card ' + (p.id === sel ? 'chosen' : '')}
                  role="option"
                  aria-selected={p.id === sel}
                  aria-label={'Open ' + p.name}
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    select(p.id)
                    show('')
                    if (matchMedia('(pointer:coarse)').matches && !p.archived)
                      go(urlOf(p))
                  }}
                  onDoubleClick={() => !p.archived && go(urlOf(p))}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      e.target === e.currentTarget &&
                      !p.archived
                    )
                      go(urlOf(p))
                  }}
                  onContextMenu={(e) => {
                    e.stopPropagation()
                    e.preventDefault()
                    select(p.id)
                    show(p.id)
                  }}
                >
                  <Cover file={p} />
                  <div className="card-meta">
                    <div>
                      {p.pinned && <Pin />}
                      <KindIcon kind={p.kind} />
                      {p.name}
                    </div>
                    <small>Edited {ago(p.updated)}</small>
                  </div>
                  <button
                    aria-label="More actions"
                    className="more"
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      select(p.id)
                      pop(p.id)
                    }}
                  >
                    <Ellipsis />
                  </button>
                  {menu === p.id && more(p)}
                </div>
              ))}
            </div>
            {!rows.length && (
              <div className="f-empty">
                {overview
                  ? 'Nothing here yet. Make a file, or ask your agent for one.'
                  : query
                    ? 'No matching files'
                      : filter === 'All'
                        ? 'Nothing here yet. Make a file, or ask your agent for one.'
                        : filter === 'Trash'
                          ? 'The trash is empty. Files you delete wait here until you restore them or delete them forever.'
                          : 'No files here.'}
                {query && !overview && (
                  <button className="f-button" onClick={() => search('')}>
                    Clear search
                  </button>
                )}
              </div>
            )}
            {overview && active.length > 0 && (
              <>
                <h3>Recent activity</h3>
                <div className="recent-activity">
                  {active.slice(0, 5).map((p) => (
                    <a key={p.id} href={urlOf(p)}>
                      <span>{p.name}</span>
                      <span>{p.activity || 'Edited'}</span>
                      <time dateTime={new Date(p.updated).toISOString()}>
                        {ago(p.updated)}
                      </time>
                    </a>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {dialog === 'Pins' ? (
        <Pins files={active} org={org} close={() => ask('')} />
      ) : (
        dialog && (
          <Modal title={dialog} close={() => ask('')}>
            <Form
              action={dialog}
              cancel={() => ask('')}
              submit={async (d) => {
                const name = d.get('name')
                if (dialog === 'Set thumbnail' && file) {
                  await change(file, 'organize', { thumbnail: d.get('page') })
                  return
                }
                if (dialog === 'Move to organization' && file) {
                  await change(file, 'organize', { org: d.get('org') })
                  return
                }
                if (file)
                  await change(
                    file,
                    dialog === 'Rename'
                      ? 'rename'
                      : dialog === 'Move to project'
                        ? 'organize'
                        : dialog === 'Delete forever'
                          ? 'purge'
                          : 'archive',
                    { name, folder: d.get('folder') },
                  )
              }}
            >
              {dialog === 'Set thumbnail' ? (
                <select
                  name="page"
                  aria-label="Thumbnail page"
                  defaultValue={file?.thumbnail || ''}
                >
                  <option value="">Automatic</option>
                  {pages.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              ) : dialog === 'Move to organization' ? (
                <select aria-label="Organization" name="org" required={false}>
                  {['', ...a.organizations]
                    .filter((v) => v !== org)
                    .map((v) => (
                      <option key={v} value={v}>
                        {v || homeOf(a)}
                      </option>
                    ))}
                </select>
              ) : dialog === 'Move to project' ? (
                <select
                  aria-label="Project"
                  name="folder"
                  defaultValue={file?.folder}
                >
                  <option value="">Drafts</option>
                  {allFolders.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              ) : dialog === 'Rename' ? (
                <label className="field-label">
                  Name
                  <input
                    name="name"
                    required
                    maxLength={100}
                    defaultValue={file?.name}
                  />
                </label>
              ) : (
                <p>
                  {file?.name}
                  {dialog === 'Delete forever' &&
                    ' · The file, its pictures, comments and earlier versions are gone at once. Nobody can bring them back.'}
                  {dialog === 'Move to trash' && ' · You can restore it from Trash in All files.'}
                </p>
              )}
            </Form>
          </Modal>
        )
      )}
    </div>
  )
}
