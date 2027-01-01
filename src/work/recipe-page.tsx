import { ArrowLeft, ChevronDown, Copy, Files, FileText, Folder, History, ListChecks, ListOrdered, MessageSquareText, Paintbrush, Pencil, Play, Plus, Presentation, Replace, SquareDashed, Trash2, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ago, api, go, message } from '../studio/client'
import type { Account } from '../studio/model'
import { hand } from './desk'
import { desktop } from './desktop'
import { about, urlOf } from './kinds'
import { Button, Dialog, Menu, toast, type Choice } from './parts'
import { filesOf, folderOf, foldersOf, projectURL } from './places'
import { bounds } from './plan'
import { nameFrom, ours, pickOf, placeholders, type Input, type Recipe } from './recipes'

const at = (name = '') => '/app/recipes' + (name && '/' + name)
const empty: Recipe = { name: '', title: '', about: '', inputs: [], text: '' }

const signs: Record<string, LucideIcon> = {
  'weekly-report': FileText,
  'fill-from-rows': Files,
  'ready-to-send': ListChecks,
  'slides-from-document': Presentation,
  'match-format': Paintbrush,
  'change-everywhere': Replace,
  'answer-comments': MessageSquareText,
  'what-changed': History,
}
const List = ({ list }: { list: Recipe[] }) => (
  <ul className="w-recipes">
    {list.map((r) => {
      const Sign = signs[r.name] ?? ListOrdered
      return (
        <li key={r.name}>
          <a href={at(r.name)}>
            <Sign />
            <b>{r.title}</b>
            <span>{r.about}</span>
          </a>
        </li>
      )
    })}
  </ul>
)
const word = (name: string) => (name[0].toUpperCase() + name.slice(1)).replaceAll('_', ' ')
// What it needs, filled in here. Then the agent gets it as a task, in the project it is about.
function Use({ a, r }: { a: Account; r: Recipe }) {
  const [values, fill] = useState<Record<string, string>>({}),
    [where, place] = useState<string>()
  const folders = foldersOf(a),
    files = filesOf(a)
  const set = (name: string, v: string) => fill((now) => ({ ...now, [name]: v }))
  const picked = r.inputs.flatMap((i) => (['sheet', 'doc', 'file'].includes(pickOf(i) ?? '') && files.find((f) => f.id === values[i.name])) || [])
  const asksProject = r.inputs.find((i) => pickOf(i) === 'project')
  const folder = picked.length ? folderOf(a, picked[0]) : asksProject ? values[asksProject.name] : (where ?? folders[0] ?? '')
  const ready = r.inputs.every((i) => values[i.name]?.trim() || (i.optional && i !== asksProject))
  const choice = (label: string, none: string, options: Choice[], value: string | undefined, pick: (v: string) => void) => {
    const now = options.find((o) => o !== '-' && o.value === value)
    return (
      <Menu
        label={label}
        options={options}
        value={value}
        search={options.length > 8 ? 'Search' : undefined}
        pick={pick}
        button={(open) => (
          <button type="button" className="w-pickup" aria-label={label} disabled={!options.length} data-empty={!now || undefined} onClick={open}>
            {now && now !== '-' ? (
              <>
                {now.icon}
                <span>{now.label}</span>
              </>
            ) : (
              <span>{none}</span>
            )}
            <ChevronDown />
          </button>
        )}
      />
    )
  }
  const projects = (asksProject ? folders : [...folders, '']).map((f): Choice => ({ value: f, label: f || 'Drafts', icon: f ? <Folder /> : <SquareDashed /> }))
  return (
    <form
      className="w-form w-use"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || folder === undefined) return
        const lines = r.inputs.flatMap((i) => {
          const v = values[i.name]?.trim()
          return v ? [word(i.name) + ': ' + (files.find((f) => f.id === v)?.name ?? v)] : []
        })
        hand([`Use the recipe ${r.name}.`, ...lines].join('\n'))
        go(picked[0] ? urlOf(picked[0]) : projectURL(folder))
      }}
    >
      {r.inputs.map((i) => {
        const kind = pickOf(i)
        if (kind === 'project') return <div key={i.name} className="w-ask-for"><b>Project</b>{choice('Project', folders.length ? 'Choose a project' : 'No project yet', projects, values[i.name], (v) => set(i.name, v))}</div>
        if (kind) {
          // An agent works in one project, so the second file comes from where the first is.
          const other = picked.find((f) => f.id !== values[i.name]),
            fit = files.filter((f) => (kind === 'file' || f.kind === kind) && (!other || (f.id !== other.id && folderOf(a, f) === folderOf(a, other)))),
            what = kind === 'file' ? 'file' : kind === 'doc' ? 'document' : 'sheet',
            name = i.pick ? i.about : word(i.name)
          return (
            <div key={i.name} className="w-ask-for">
              <b>{name}</b>
              {choice(
                name,
                fit.length ? 'Choose a ' + what : other ? `No other ${what} in this project` : `No ${what} yet`,
                fit.map((f) => {
                  const Icon = about(f.kind).icon
                  return { value: f.id, label: f.name, hint: folderOf(a, f) || 'Drafts', icon: <Icon /> }
                }),
                values[i.name],
                (v) => set(i.name, v),
              )}
              {i.about && i.about !== name && !i.about.startsWith('Name of') && <small>{i.about}</small>}
            </div>
          )
        }
        return (
          <label key={i.name} className="w-ask-for">
            <b>
              {word(i.name)}
              {i.optional && <small>Optional</small>}
            </b>
            <input value={values[i.name] ?? ''} maxLength={300} placeholder={i.about} onChange={(e) => set(i.name, e.target.value)} />
          </label>
        )
      })}
      {!asksProject && !picked.length && !r.inputs.some((i) => pickOf(i)) && <div className="w-ask-for"><b>Project</b>{choice('Project', 'Choose a project', projects, folder, place)}</div>}
      <div className="w-end">
        <Button className="w-main" type="submit" disabled={!ready}>
          <Play /> Start
        </Button>
      </div>
    </form>
  )
}
// The words with their inputs marked.
const Words = ({ text }: { text: string }) => (
  <pre className="w-block w-words" tabIndex={0} aria-label="Steps">
    {text.split(/({{[^{}]*}})/g).map((v, i) => (i % 2 ? <mark key={i}>{v.slice(2, -2).trim()}</mark> : v))}
  </pre>
)
function Edit({ from, was, done, cancel }: { from: Recipe; was?: string; done(r: Recipe): void; cancel(): void }) {
  const [r, set] = useState(from),
    [err, fail] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const inputs = (next: Input[]) => set({ ...r, inputs: next })
  // Typing {{name}} makes the input, so nobody has to write it twice.
  const missing = placeholders(r.text).filter((p) => p && !r.inputs.some((i) => i.name === p))
  const all = [...r.inputs, ...missing.map((name): Input => ({ name, about: '' }))]
  return (
    <form
      className="w-form w-recipe-form"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          const { title, about, text } = r
          done(await api<Recipe>('recipes', { was, recipe: { title, about, text, inputs: all.map(({ name, about, optional }) => ({ name, about, ...(optional ? { optional } : {}) })) } }))
        } catch (e) {
          fail(message(e))
        }
      }}
    >
      <label>
        Title
        <input value={r.title} maxLength={80} required autoFocus placeholder="Weekly report from a sheet" onChange={(e) => set({ ...r, title: e.target.value })} />
        {nameFrom(r.title) && <small>Agents know it as {nameFrom(r.title)}.</small>}
      </label>
      <label>
        What it does
        <input value={r.about} maxLength={200} required placeholder="One sentence, as you see it in the list" onChange={(e) => set({ ...r, about: e.target.value })} />
      </label>
      <label>
        Steps for the agent
        <textarea
          ref={area}
          value={r.text}
          rows={14}
          maxLength={bounds.recipe}
          required
          placeholder={'1. Find the sheet {{sheet}} with list_files.\n2. …'}
          onChange={(e) => set({ ...r, text: e.target.value })}
        />
        <small>Write what differs each time in double brackets, such as {'{{sheet}}'}. The agent asks you for it.</small>
      </label>
      <fieldset>
        <legend>Inputs</legend>
        {all.map((i, n) => {
          const change = (v: Partial<Input>) => inputs(n < r.inputs.length ? r.inputs.map((o, k) => (k === n ? { ...o, ...v } : o)) : [...r.inputs, { ...i, ...v }])
          return (
            <div className="w-input" key={n}>
              <code>{i.name}</code>
              <input aria-label={'What ' + i.name + ' is'} placeholder="What to fill in" maxLength={120} value={i.about} onChange={(e) => change({ about: e.target.value })} />
              <label>
                <input type="checkbox" checked={!!i.optional} onChange={(e) => change({ optional: e.target.checked })} /> Can stay empty
              </label>
              {n < r.inputs.length && !placeholders(r.text).includes(i.name) && (
                <Button tip={'Remove ' + i.name} onClick={() => inputs(r.inputs.filter((_, k) => k !== n))}>
                  <X />
                </Button>
              )}
            </div>
          )
        })}
        {!all.length && <p>None yet.</p>}
      </fieldset>
      {err && <p role="alert">{err}</p>}
      <div className="w-end">
        <Button onClick={cancel}>Cancel</Button>
        <Button className="w-main" type="submit">
          Save recipe
        </Button>
      </div>
    </form>
  )
}
function View({ a, r, own, edit, copy, gone }: { a: Account; r: Recipe; own: boolean; edit(): void; copy(): void; gone(): void }) {
  const [ask, asking] = useState(false),
    // Whoever only wants to use it does not have to read what is meant for the agent.
    [steps, show] = useState(own || !desktop),
    [err, fail] = useState('')
  return (
    <>
      <header className="w-hello">
        <h1>{r.title}</h1>
      </header>
      <section>
        <p className="w-lead">{r.about}</p>
        {r.by && (
          <p className="w-none">
            Written by the agent {r.by}
            {r.changed ? ', ' + ago(r.changed) : ''}. Read it before you use it.
          </p>
        )}
        {desktop && <Use a={a} r={r} />}
      </section>
      <section>
        <header>
          <h2>What the agent is told</h2>
          <div className="w-do">
            {own && (
              <Button onClick={edit}>
                <Pencil /> Edit
              </Button>
            )}
            <Button onClick={copy}>
              <Plus /> Make my own copy
            </Button>
            <Button
              onClick={() =>
                void navigator.clipboard.writeText(r.text).then(
                  () => toast.show('Copied. Fill in the double brackets when you paste it.'),
                  () => toast.show('The browser did not allow copying. Select the steps instead.'),
                )
              }
            >
              <Copy /> Copy
            </Button>
            {own && (
              <Button onClick={() => asking(true)}>
                <Trash2 /> Delete
              </Button>
            )}
          </div>
        </header>
        {steps ? <Words text={r.text} /> : <Button className="w-steps-on" onClick={() => show(true)}>Show the steps</Button>}
        <p className="w-none">
          From your terminal or another agent, say “Use the recipe {r.name}.” Over MCP it is a command, too: <code>/mcp__hyperflow__{r.name}</code> in Claude Code.
        </p>
      </section>
      {ask && (
        <Dialog title={'Delete ' + r.title + '?'} close={() => asking(false)}>
          <p>It disappears from your agents. This cannot be undone.</p>
          {err && <p role="alert">{err}</p>}
          <div className="w-end">
            <Button onClick={() => asking(false)}>Cancel</Button>
            <Button className="w-main" onClick={() => void api('recipes', { was: r.name, remove: true }).then(gone, (e) => fail(message(e)))}>
              Delete recipe
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
export function RecipesPage({ a, name }: { a: Account; name: string }) {
  const [own, set] = useState<Recipe[]>(),
    [err, fail] = useState(''),
    [draft, start] = useState<{ from: Recipe; was?: string }>()
  const load = () => api<Recipe[]>('recipes').then(set, (e) => fail(message(e)))
  useEffect(() => void load(), [])
  useEffect(() => start(undefined), [name])
  const mine = own?.find((r) => r.name === name),
    r = mine ?? ours.find((r) => r.name === name)
  const back = (to = '') => (start(undefined), load().then(() => go(at(to))))
  if (draft || name === 'new')
    return (
      <div className="w-page w-narrow">
        <header className="w-hello">
          <h1>{draft?.was ? 'Edit recipe' : 'New recipe'}</h1>
        </header>
        <Edit from={draft?.from ?? empty} was={draft?.was} done={(r) => void back(r.name)} cancel={() => (draft ? start(undefined) : go(at()))} />
      </div>
    )
  if (name)
    return (
      <div className="w-page w-narrow">
        <a className="w-back" href={at()}>
          <ArrowLeft /> Recipes
        </a>
        {r ? (
          <View
            key={r.name}
            a={a}
            r={r}
            own={!!mine}
            edit={() => start({ from: r, was: r.name })}
            copy={() => start({ from: { ...r, title: ('My ' + r.title[0].toLowerCase() + r.title.slice(1)).slice(0, 80) } })}
            gone={() => void back()}
          />
        ) : (
          own && <p className="w-none">There is no recipe with this name. It may have been renamed or deleted.</p>
        )}
      </div>
    )
  return (
    <div className="w-page w-narrow">
      <header className="w-hello">
        <h1>Recipes</h1>
        <Button className="w-main" onClick={() => go(at('new'))}>
          <Plus /> New recipe
        </Button>
      </header>
      <p className="w-lead">Ready-made tasks for your agent. Choose one, fill in what it needs, and the agent does the work, the same way every time.</p>
      {err && <p role="alert">{err}</p>}
      {own && own.length > 0 && (
        <section>
          <h2>Yours</h2>
          <List list={own} />
        </section>
      )}
      <section>
        <h2>From Hyperflow</h2>
        <List list={ours} />
      </section>
      {own && !own.length && (
        <section>
          <h2>Yours</h2>
          <p className="w-none">Do you explain the same thing to your agent again and again? Write it down once as a recipe of your own, or tell the agent after good work: “Keep this as a recipe.”</p>
        </section>
      )}
    </div>
  )
}
