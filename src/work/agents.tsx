import { ArrowDown, ArrowLeft, LayoutTemplate, Check, ChevronRight, CircleDashed, Copy, Eye, EyeOff, MessageCircleQuestion, Mic, MousePointer2, PanelLeft, PictureInPicture2, Redo2, RotateCcw, Settings2, Square, SquarePen, Undo2, X } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ago, api, message } from '../studio/client'
import { AddFiles, Attached, Names, naming, near, Sent, useAttach } from './attach'
import { AgentLogo } from '../studio/connect-agent'
import { connectPrompt } from '../studio/connect-prompt'
import type { Account } from '../studio/model'
import { Cover } from './cover'
import { Flowy, type Mood } from './crew/flowy'
import { moodFor, moodSaid, says } from './crew/mood'
import { desktop } from './desktop'
import type { TemplateCard } from '../library/model'
import { inside, listenDraft, lookForRunners, setDrafted, takeHanded, useCrew, useDesk, useFocus, useRunners } from './desk'
import { fileOffer, Marks, spotOf, Told, useMentions, type Offer } from './mention'
import { about, urlOf } from './kinds'
import type { FileKind } from './model'
import { Button, Dialog, Menu, toast } from './parts'
import { orgOf } from './places'
import type { Runner, Said, Task, TaskState, TaskView } from './task'
import { canHear, tongues, useHear } from './hear'
import { manageAgents } from './manage-agents'
import { effortName, modelName, PickAgent, read, useChoice } from './pick-agent'
import { TaskMenu } from './task-menu'
import { Saying, Thinking, useSpeech, Words, type Speech } from './talk'

const listenPrompt = 'Listen for my tasks in Hyperflow: call wait_for_task of the Hyperflow MCP server, do what it returns, answer with reply_task, and call wait_for_task again until I tell you to stop.'
const connected = (a: Account) => a.grants.some((g) => !g.revoked && g.expires > Date.now())
const time = (ms: number) => {
  const s = Math.max(1, Math.round(ms / 1000))
  return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm'
}
const words: Record<TaskState, string> = { waiting: 'Waiting for an agent', working: 'Working', asking: 'Has a question', done: 'Done', stopped: 'Stopped' }
export function State({ state, mood = 'type', ink }: { state: TaskState; mood?: Mood; ink?: string }) {
  const Icon = { waiting: CircleDashed, working: undefined, asking: undefined, done: Check, stopped: Square }[state]
  return (
    <span className="w-state" data-state={state} role="img" aria-label={words[state]}>
      {Icon ? <Icon /> : <Flowy mood={state === 'asking' ? 'ask' : mood} ink={ink} />}
    </span>
  )
}
function CopyLine({ text, children }: { text: string; children: ReactNode }) {
  const [done, say] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => say(false), 2500)
    return () => clearTimeout(timer)
  }, [done])
  return (
    <Button
      className="w-text"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => say(true),
          () => toast.show('Copying is not allowed here.'),
        )
      }
    >
      {done ? <Check /> : <Copy />}
      {done ? 'Paste it in your agent' : children}
    </Button>
  )
}
// Who would do it, or how to get somebody.
function Ready({ a, to, choose }: { a: Account; to: string; choose(id: string): void }) {
  const { listening, tasks } = useDesk()
  const busy = tasks.filter((t) => t.state === 'working' && t.agent)
  if (listening.length) {
    const who = listening.find((v) => v.id === to)
    return (
      <div className="w-ready">
        <AgentLogo name={(who ?? listening[0]).name} app={(who ?? listening[0]).app} />
        {listening.length > 1 ? (
          <Menu
            label="Who does it"
            value={who ? to : ''}
            options={[{ value: '', label: 'Whoever is free' }, ...listening.map((v) => ({ value: v.id, label: v.name }))]}
            pick={choose}
            button={(open) => (
              <button type="button" className="w-link" onClick={open}>
                {who ? who.name : listening.length + ' agents are listening'}
              </button>
            )}
          />
        ) : (
          <span>{listening[0].name} is listening</span>
        )}
      </div>
    )
  }
  return (
    <div className="w-ready" data-none={connected(a) ? undefined : ''}>
      <span>{busy.length ? busy[0].agent!.name + ' is busy and takes it next' : connected(a) ? 'No agent is listening' : 'No agent is connected'}</span>
      {!busy.length && <CopyLine text={connected(a) ? listenPrompt : connectPrompt() + ' Then listen for my tasks: ' + listenPrompt.slice(33)}>Copy prompt</CopyLine>}
    </div>
  )
}

// Nothing here can do it yet.
function Get({ a, runners }: { a: Account; runners: Runner[] }) {
  const missing = runners.filter((r) => !r.version && !r.own && !r.off).slice(0, 2)
  return (
    <div className="w-get">
      <p>There is no agent on this computer yet. Install one, sign in once, and it works in here with the plan you have.</p>
      <div>
        {missing.map((r) => (
          <a key={r.id} href={r.get} target="_blank" rel="noreferrer">
            <AgentLogo name={r.name} app={r.app} />
            Get {r.name}
          </a>
        ))}
        <Button className="w-text" onClick={() => manageAgents.show()}>
          Manage agents
        </Button>
      </div>
      {connected(a) && <Ready a={a} to="" choose={() => {}} />}
    </div>
  )
}

const ideas: Partial<Record<FileKind, string[]>> = {
  design: ['Make a phone version of this screen', 'Use the same spacing everywhere', 'Turn repeated parts into components'],
  slides: ['Cut every slide to one message', 'Add speaker notes', 'Make a slide that sums it up'],
  doc: ['Make this shorter without losing facts', 'Copy the format of another document', 'Add a table of contents'],
  sheet: ['Check the formulas for mistakes', 'Sum this up per month with a chart', 'Clean up names and dates'],
  diagram: ['Turn my notes into a flow', 'Tidy up the lines', 'Find steps that are missing'],
  motion: ['Make the title come in word by word', 'Add captions', 'Make a version for a phone'],
}
// What it can do for a file that has nothing in it yet.
const firsts: Partial<Record<FileKind, string[]>> = {
  design: ['Design a landing page', 'Make a poster for an event', 'Draw the screens of my app'],
  slides: ['Make a deck from a file I add', 'Turn my notes into slides', 'Outline a talk of ten minutes'],
  doc: ['Write a report from a file I add', 'Use the format of another document', 'Write a letter with me'],
  sheet: ['Plan my budget for this month', 'Put a file I add into a table', 'Make a schedule for my team'],
  diagram: ['Draw how my app works', 'Turn my notes into a flow', 'Draw the tables of a database'],
  motion: ['Make a short intro with my logo', 'Turn my slides into a video', 'Count down to a launch'],
}
const beginnings = ['Write a report from a file I add', 'Turn my notes into slides', 'Plan my budget for this month', 'Draw how my app works']
export function Composer({ a, folder, fileId, task, started, halt, question }: { a: Account; folder?: string; fileId?: string; task?: Task; question?: { message: Said; file?: string }; started?(t: TaskView): void; halt?(): void }) {
  const who = useChoice(task),
    { run, runners } = who,
    { known, scanning, scanFailed } = useCrew()
  const focus = useFocus()
  const openId = question ? question.file : fileId
  const open = a.projects.find((p) => p.id === openId) ?? a.blankTabs?.find((p) => p.id === openId)
  const [text, write] = useState(''),
    [busy, wait] = useState(false),
    [alone, leave] = useState(false),
    [to, choose] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  const adds = useAttach()
  const said = useMentions(box, text, write)
  // Spoken words stand where the cursor was. Those that still can change are written over.
  const spoken = useRef({ at: 0, length: 0 })
  const hear = useHear(
    (words, sure) => {
      const el = box.current
      if (!el) return
      const { at, length } = spoken.current,
        before = el.value.slice(0, at),
        after = el.value.slice(at + length)
      let say = words.trim()
      if (!before.trim() || /[.!?]\s*$/.test(before)) say = say.charAt(0).toUpperCase() + say.slice(1)
      if (say && before && !/\s$/.test(before)) say = ' ' + say
      const next = (before + say + after).slice(0, 8000)
      spoken.current = sure ? { at: at + say.length, length: 0 } : { at, length: say.length }
      el.value = next
      write(next)
      requestAnimationFrame(() => el.setSelectionRange(at + say.length, at + say.length))
    },
    (why) => toast.show(why),
  )
  function listen() {
    const el = box.current!
    if (hear.on) return hear.stop(), el.focus()
    spoken.current = { at: el.selectionStart === 0 && document.activeElement !== el ? el.value.length : el.selectionStart, length: 0 }
    el.focus()
    hear.start()
    if (!localStorage.getItem('work:heard')) {
      localStorage.setItem('work:heard', '1')
      toast.show('Your browser turns speech into text. Some send the sound to their own service for that.')
    }
  }
  // The highlighter in the file has the colour of whoever will do it.
  const { next } = useDesk(),
    ink = task?.color ?? next ?? ''
  const marked = JSON.stringify(said.send())
  useEffect(() => {
    const words = task ? '' : takeHanded()
    if (words) write(words)
  }, [task])
  useEffect(() => {
    setDrafted({ spots: (JSON.parse(marked) as Offer['spot'][]).filter(s => !s.template), ink })
    return () => setDrafted()
  }, [marked, ink])
  useEffect(() => fileId ? listenDraft(fileId, (details) => {
    const el = box.current
    if (!el) return
    if (question && question.file !== fileId) return toast.show('Answer the pending question first or copy the build details.')
    const next = (el.value ? el.value + '\n\n' : '') + details
    if (next.length > el.maxLength) return toast.show('The draft is too long. Copy the build details instead.')
    write(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(next.length, next.length)
      el.scrollTop = el.scrollHeight
    })
  }) : undefined, [fileId, question?.file, !!question])
  const [over, hover] = useState(false),
    [at, point] = useState(0),
    // Where the cursor is, or -1 after the list of names was sent away.
    [caret, stand] = useState(-1)
  useEffect(() => leave(false), [fileId])
  useLayoutEffect(() => {
    const el = box.current!
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [text])
  const file = alone ? undefined : open
  // A caret or a field selection is transient. Only @ or Quote attaches words.
  const selection = focus?.file === file?.id ? focus : undefined
  const org = open?.org ?? task?.org ?? orgOf(a),
    here = open?.folder ?? task?.folder ?? folder ?? ''
  const files = near(a, here, org, file?.id)
  const asked = caret < 0 ? undefined : naming(text, caret)?.toLowerCase()
  const hash = caret < 0 ? undefined : /(?:^|\s)#([^\s#]{0,64})$/.exec(text.slice(0, caret))?.[1].toLowerCase()
  const [templates, showTemplates] = useState<TemplateCard[]>()
  const choosing = hash !== undefined
  useEffect(() => {
    if (!choosing) return
    let active = true
    showTemplates(undefined)
    api<TemplateCard[]>('templates').then(list => { if (active) showTemplates(list) },
      e => { if (active) { showTemplates([]); toast.show(message(e)) } })
    return () => { active = false }
  }, [choosing])
  // The selection first, then what is in the open file, then other files.
  const names = useMemo((): Offer[] => {
    if (hash !== undefined) return (templates ?? [])
      .filter(t => (t.title + ' ' + t.tags.join(' ')).toLowerCase().includes(hash))
      .sort((a, b) => Number(b.group === 'Yours') - Number(a.group === 'Yours') ||
        Number(b.kind === file?.kind) - Number(a.kind === file?.kind))
      .slice(0, 8).map(t => ({
        spot: { template: true, file: t.id, name: t.title.slice(0, 74) },
        group: t.group === 'Yours' ? 'Your templates' : 'Templates',
        hint: about(t.kind).title, icon: LayoutTemplate,
      }))
    if (asked === undefined) return []
    const now = file && spotOf(selection),
      icon = about(open?.kind).icon
    return [
      ...(now && now.name.toLowerCase().includes(asked) ? [{ spot: now, hint: 'Selected', group: open!.name, icon: MousePointer2 }] : []),
      ...(file ? (inside.find?.(asked) ?? []).slice(0, 6).map((v) => ({ ...v, group: open!.name, icon })) : []),
      ...files.filter((f) => f.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(asked)) || f.name.toLowerCase().startsWith(asked)).slice(0, 5).map(fileOffer),
    ]
  }, [asked, file?.id, file?.kind, selection, hash, templates])
  const named = Math.min(at, names.length - 1)
  function mention(f: (typeof names)[number]) {
    stand(-1)
    said.add(f.spot, text.slice(0, caret).lastIndexOf(f.spot.template ? '#' : '@'), caret)
  }
  async function send(answer = text) {
    const say = answer.trim()
    if (!say || busy || adds.busy) return
    hear.stop(false)
    wait(true)
    try {
      const about = !question && selection?.part ? { part: selection.part } : undefined
      const made = await api<TaskView>(task ? 'tasks/' + task.id : 'tasks', {
        text: say,
        file: question ? question.file : file?.id,
        about,
        run,
        with: adds.send(),
        spots: said.send(),
        ...(task ? {} : { org: file ? (file.org ?? '') : orgOf(a), folder: file ? (file.folder ?? '') : (folder ?? ''), to: run ? undefined : to || undefined }),
      })
      write('')
      adds.clear()
      said.clear()
      started?.(made)
    } catch (e) {
      toast.show(message(e))
    } finally {
      wait(false)
    }
  }
  const OpenIcon = about(open?.kind).icon
  const starters = (list: string[] = []) => (
    <div className="w-ideas">
      {list.map((v) => (
        <button key={v} type="button" onClick={() => (write(v), box.current?.focus())}>
          {v}
        </button>
      ))}
    </div>
  )
  const ending = task && (task.state === 'done' || task.state === 'stopped')
  return (
    <div className="w-ask" style={{ '--ink': ink || undefined } as CSSProperties}>
      {!task && !text && (file ? starters((inside.empty?.() ? firsts : ideas)[file.kind ?? 'design']) : runners.some((r) => r.version) && starters(beginnings))}
      {question && (
        <section className="w-question" aria-label="Question from agent">
          <div role="status"><MessageCircleQuestion aria-hidden="true" /> Agent needs your answer</div>
          <div className="w-question-text"><Words text={question.message.text} /></div>
          <div className="w-options">
            {Array.from(new Set(question.message.options)).map((option) => (
              <button key={option} type="button" disabled={busy || adds.busy} onClick={() => void send(option)}>
                {option}<ChevronRight aria-hidden="true" />
              </button>
            ))}
            <button type="button" disabled={busy} onClick={() => box.current?.focus()}>
              <SquarePen aria-hidden="true" /> Write your own answer
            </button>
          </div>
        </section>
      )}
      {open && !question && (
        <button type="button" className="w-sees" aria-pressed={!alone} title={alone ? 'Let the agent see what you have open' : 'Leave out what you have open'} onClick={() => leave(!alone)}>
          {alone ? <EyeOff /> : <Eye />}
          {alone ? 'Does not see' : 'Sees'}
          <OpenIcon />
          <span>
            <b>{open.name}</b>
          </span>
        </button>
      )}
      <form
        data-over={over || undefined}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          hover(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && hover(false)}
        onDrop={(e) => {
          hover(false)
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          adds.files(e.dataTransfer.files)
        }}
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        {names.length > 0 && <Names list={names} at={named} pick={mention} />}
        {choosing && !names.length && <div className="w-names" role="status">
          <h4>{templates ? 'No matching templates' : 'Loading templates…'}</h4>
        </div>}
        <Attached to={adds} />
        <div className="w-write">
        <Marks text={text} spots={said.spots} />
        <textarea
          ref={box}
          rows={1}
          aria-label={task ? 'Answer' : 'What should an agent do?'}
          placeholder={task ? (question ? 'Write your answer' : task.state === 'asking' ? 'Answer' : ending ? 'Ask for a change' : 'Add something') : 'What should an agent do?'}
          value={text}
          maxLength={8000}
          aria-controls={names.length ? 'w-names' : undefined}
          aria-activedescendant={names.length ? 'w-name-' + named : undefined}
          onChange={(e) => (hear.on && hear.stop(false), write(e.target.value), stand(e.target.selectionStart), point(0))}
          onBlur={() => stand(-1)}
          onPaste={(e) => {
            // Copied cells and words come with a picture of themselves.
            if (!e.clipboardData.files.length || e.clipboardData.types.includes('text/plain')) return
            e.preventDefault()
            adds.files(e.clipboardData.files)
          }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (hear.on && e.key === 'Escape') return e.preventDefault(), hear.stop()
            if (choosing && e.key === 'Escape') return stand(-1)
            if (choosing && !templates && e.key === 'Enter') return e.preventDefault()
            if (names.length && !e.nativeEvent.isComposing) {
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
              if (step) return e.preventDefault(), point((named + step + names.length) % names.length)
              if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), mention(names[named])
              if (e.key === 'Escape') return stand(-1)
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
            if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && said.drop(e.currentTarget)) e.preventDefault()
          }}
          onScroll={(e) => e.currentTarget.previousElementSibling && (e.currentTarget.previousElementSibling.scrollTop = e.currentTarget.scrollTop)}
        />
        </div>
        <footer>
          <AddFiles to={adds} files={files} folder={here} />
          <div className="w-compose-actions">
            {hear.on ? (
              <span className="w-hearing" role="status">
                <Menu label="Language" search="Search languages" value={hear.lang} options={tongues()} pick={hear.speak} button={(open) => (
                  <button type="button" title="Language you speak" onClick={open}>
                    {tongues().find((v) => v.value === hear.lang)?.label ?? hear.lang}
                  </button>
                )} />
                <small>{hear.talking ? 'Hearing you' : 'Listening'}</small>
              </span>
            ) : runners.some((r) => r.version) && !(task && !task.run) ? <PickAgent {...who} to={to} send={choose} fixed={task?.run && (task.state === 'working' || task.state === 'waiting') ? task.run.app : undefined} /> : null}
            {canHear() && (
              <Button className="w-mic" tip={hear.on ? 'Stop listening' : 'Speak'} aria-pressed={hear.on} data-loud={hear.talking || undefined} onClick={listen}>
                {hear.on ? <i aria-hidden /> : <Mic />}
              </Button>
            )}
            {halt && !text.trim() ? (
              <Button className="w-send" data-stop="" tip="Stop" onClick={halt}>
                <svg viewBox="0 0 18 18" aria-hidden="true">
                  <rect x="4" y="4" width="10" height="10" rx="2" fill="currentColor" />
                </svg>
              </Button>
            ) : (
              <Button className="w-send" tip="Send" type="submit" disabled={!text.trim() || busy || adds.busy}>
                <svg viewBox="0 0 18 18" aria-hidden="true">
                  <path d="M9 15V3M3.5 8.5 9 3l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Button>
            )}
          </div>
        </footer>
      </form>
      {!run && (scanFailed && !runners.some(r => r.version) ? (
        <p className="w-looking" role="status">
          Could not check installed agents. <button type="button" onClick={() => void lookForRunners().catch(e => toast.show(message(e)))}>Retry</button>
        </p>
      ) : desktop && (!known || scanning) && !runners.some(r => r.version) ? (
        <p className="w-looking" role="status">Looking for agents on this computer</p>
      ) : runners.length && !runners.some(r => r.version) && !task ? (
        <Get a={a} runners={runners} />
      ) : <Ready a={a} to={to} choose={choose} />)}
    </div>
  )
}

function Step({ s, task, take }: { s: Said; task: TaskView; take?(s: Said): void }) {
  const file = task.files.find((f) => f.id === s.file)
  return (
    <li data-edit={s.rev ? '' : undefined}>
      <a href={file && urlOf(file, file.kind === 'design' ? undefined : s.part)}>
        {s.text}
        {(s.times ?? 1) > 1 && <small> × {s.times}</small>}
        {file && file.id !== task.file?.id && <small> · {file.name}</small>}
      </a>
      {s.rev && take && !task.undone && (
        <Button tip={'Take back “' + s.text + '”'} onClick={() => take(s)}>
          <Undo2 />
        </Button>
      )}
    </li>
  )
}
// Work that is over folds to one line.
function Steps({ list, task, take }: { list: Said[]; task: TaskView; take(s: Said): void }) {
  const [open, show] = useState(false)
  const total = list.reduce((n, s) => n + (s.times ?? 1), 0)
  return (
    <div className="w-steps">
      <button type="button" aria-expanded={open} onClick={() => show(!open)}>
        <ChevronRight />
        <span>{'Worked for ' + time(list.at(-1)!.at - list[0].at)}</span>
        <small>{total === 1 ? '1 step' : total + ' steps'}</small>
      </button>
      {open && (
        <ol>
          {list.map((s) => (
            <Step key={s.n} s={s} task={task} take={take} />
          ))}
        </ol>
      )}
    </div>
  )
}
// Between two steps an agent thinks.
function useThinks(last?: Said) {
  const [thinks, think] = useState(!last)
  const beat = last && last.n + ':' + last.times
  useEffect(() => {
    if (!beat) return think(true)
    think(false)
    const timer = setTimeout(() => think(true), 4000)
    return () => clearTimeout(timer)
  }, [beat])
  return thinks
}
// Work that goes on: what it did last. What it does now stands below, next to Flowy.
function Live({ list, task }: { list: Said[]; task: TaskView }) {
  const [all, show] = useState(false)
  const past = useThinks(list.at(-1)) ? list : list.slice(0, -1),
    shown = all ? past : past.slice(-3)
  if (!past.length) return null
  return (
    <div className="w-steps w-live">
      {past.length > 3 && (
        <button type="button" aria-expanded={all} onClick={() => show(!all)}>
          <ChevronRight />
          <span>{all ? 'Show less' : past.length - 3 + (past.length === 4 ? ' earlier step' : ' earlier steps')}</span>
        </button>
      )}
      <ol>
        {shown.map((s) => (
          <Step key={s.n} s={s} task={task} />
        ))}
      </ol>
    </div>
  )
}
// Flowy sits at the end of a conversation and shows how it goes, from the first thought to the last word.
function Sign({ task, speech, children }: { task: TaskView; speech?: Speech; children?: ReactNode }) {
  const live = task.state === 'working',
    last = task.said.at(-1),
    step = last?.who === 'step' ? last : undefined,
    thinks = useThinks(step)
  let mood: Mood = { waiting: 'wait', asking: 'ask', done: 'done', stopped: 'oops', working: 'think' }[task.state] as Mood,
    words = ''
  if (live && speech) {
    mood = moodSaid(speech.words, speech.kind === 'thinking')
    words = speech.kind === 'text' ? 'Typing' : says[mood]
  } else if (live && step && !thinks) {
    mood = moodFor(step.text, task.files.find((f) => f.id === step.file)?.kind)
    words = step.text
  } else if (live) words = says.think
  return (
    <div className="w-sign" data-live={live || undefined}>
      {live ? <span className="w-shine" role="status">{words}</span> : (
        <>
          <Flowy mood={mood} size={26} still ink={task.color} />
          {children}
        </>
      )}
    </div>
  )
}
// What belongs to an answer: take its words along, and who wrote it.
function After({ text, color, name, meta, modelSource }: { text: string; color: string; name?: string; meta: (string | false | undefined)[]; modelSource?: string }) {
  const [done, say] = useState(false)
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => say(false), 1600)
    return () => clearTimeout(timer)
  }, [done])
  return (
    <div className="w-answer">
      <span title={name} role="img" aria-label={name ?? 'Agent'}>
        <Flowy mood="done" size={20} still ink={color} />
      </span>
      <small title={modelSource}>{meta.filter(Boolean).join(' · ')}</small>
      {text && (
        <Button
          tip={done ? 'Copied' : 'Copy response'}
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => say(true),
              () => toast.show('Copying is not allowed here.'),
            )
          }
        >
          {done ? <Check /> : <Copy />}
        </Button>
      )}
    </div>
  )
}
function ResponseFooter({ message, text, runners, task, elapsed }: { message: Said; text: string; runners: Runner[]; task: Task; elapsed?: number }) {
  const response = message.response
  // Older messages only have the model stored on their conversation.
  const legacy = response ? undefined : task.run
  const modelId = response?.model ?? legacy?.model
  const runner = runners.find(r => r.id === (response?.app ?? legacy?.app))
  const model = modelId && (runner?.models.find(m => m.id === modelId)?.name ?? modelId)
  const name = response?.name ?? (!response ? task.agent?.name : undefined)
  const duration = response?.elapsed ?? elapsed
  return (
    <After text={text} name={name} color={response?.color ?? task.color} modelSource={legacy?.model ? 'Model from conversation settings' : undefined}
      meta={[model ? modelName(model) : 'Model unavailable', response?.effort && effortName(response.effort), duration === undefined ? undefined : time(duration)]} />
  )
}
function useFollowResponse(ready: boolean, prompt?: number) {
  const end = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const jump = useRef<() => void>(null)
  const [paused, setPaused] = useState(false)

  useLayoutEffect(() => {
    const el = end.current, content = body.current
    if (!el || !content) return
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')
    let lastFrame = 0, frame = 0, applied = 0, following = true
    let width = el.clientWidth, height = el.clientHeight
    const bottom = () => Math.max(0, el.scrollHeight - el.clientHeight)
    // A growing answer moves the bottom without moving the reader. Only pause
    // if the scroll position changed independently of our last animation frame.
    const track = (target: number) => {
      const near = target - el.scrollTop < 3
      // Docking or resizing can clamp scrollTop before the text wraps again.
      const resized = width !== el.clientWidth || height !== el.clientHeight
      width = el.clientWidth
      height = el.clientHeight
      const moved = !resized && Math.abs(applied - el.scrollTop) >= 1
      if ((near || moved) && following !== near) {
        following = near
        setPaused(!near)
      }
      applied = el.scrollTop
    }
    const tick = (now: number) => {
      frame = 0
      const target = bottom()
      track(target)
      if (!following) return
      const remaining = target - el.scrollTop
      if (remaining <= 1 || reduceMotion.matches) {
        el.scrollTop = target
        applied = el.scrollTop
        return
      }
      const dt = lastFrame ? Math.min(now - lastFrame, 50) : 16
      lastFrame = now
      el.scrollTop += Math.max(1, remaining * (1 - Math.exp(-dt / 60)))
      applied = el.scrollTop
      frame = requestAnimationFrame(tick)
    }
    const onScroll = () => track(bottom())
    const follow = () => {
      onScroll()
      if (following && !frame) {
        lastFrame = 0
        frame = requestAnimationFrame(tick)
      }
    }
    jump.current = () => {
      el.scrollTop = bottom()
      applied = el.scrollTop
      following = true
      setPaused(false)
    }
    jump.current()
    el.addEventListener('scroll', onScroll)
    const observer = new ResizeObserver(follow)
    observer.observe(el)
    observer.observe(content)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
      jump.current = null
    }
  }, [ready, prompt])

  return { end, body, paused, jump: () => jump.current?.() }
}

function Conversation({ a, id, back, now }: { a: Account; id: string; back(): void; now?: string }) {
  const { tasks } = useDesk()
  const brief = tasks.find((t) => t.id === id)
  const { run, runners } = useChoice(brief)
  const speech = useSpeech(id, !!brief?.run && brief.state === 'working')
  const [task, load] = useState<TaskView>(),
    [sure, ask] = useState('')
  const lastPrompt = task?.said.reduce<number | undefined>((last, s) => s.who === 'user' ? s.n : last, undefined)
  const { end, body, paused, jump } = useFollowResponse(!!task, lastPrompt)
  // What was said before this was opened does not play again.
  const old = useRef<number>(undefined)
  const stamp = brief && brief.changed + brief.state
  useEffect(() => {
    let off = false
    api<TaskView>('tasks/' + id).then(
      (v) => !off && load(v),
      () => !off && !brief && back(),
    )
    return () => {
      off = true
    }
  }, [id, stamp])
  if (!task) return <div className="w-talk" />
  old.current ??= task.said.at(-1)?.n ?? 0
  // An agent of this app is heard while it writes, so its words do not play twice.
  const fresh = (s: Said) => s.n > old.current! && !(task.run && s.who === 'agent')
  const last = task.said.at(-1)!
  const promptMessage = task.said.find((s) => s.n === lastPrompt)
  const sincePrompt = task.state === 'asking' ? task.said.filter((s) => s.who === 'agent' && s.n > (lastPrompt ?? 0)) : []
  const pending = sincePrompt.filter((s) => s.options !== undefined).at(-1) ?? sincePrompt.at(-1)
  const act = async (what: 'stop' | 'release' | 'undo' | 'again', really = false) => {
    try {
      const v = await api<TaskView>('tasks/' + id, { do: what, sure: really, run: what === 'again' ? run : undefined })
      load(v)
      ask('')
    } catch (e) {
      if (what === 'undo' && !really && message(e).startsWith('You changed')) ask(message(e))
      else toast.show(message(e))
    }
  }
  const take = async (s: Said) => {
    try {
      await api('work/' + s.file + '/undo', { rev: s.rev })
      toast.show('Took back “' + s.text + '”')
      load(await api<TaskView>('tasks/' + id))
    } catch (e) {
      toast.show(message(e))
    }
  }
  const groups: (Said | Said[])[] = []
  const footers = new Map<number, { text: string; elapsed?: number }>()
  let prompt: number | undefined
  let replies: Said[] = []
  const finishReply = () => {
    const reply = replies.at(-1)
    if (reply) footers.set(reply.n, {
      text: replies.map(s => s.text).join('\n\n'),
      elapsed: prompt === undefined ? undefined : Math.max(0, reply.at - prompt),
    })
    replies = []
  }
  for (const s of task.said) {
    if (s.who === 'user') {
      finishReply()
      prompt = s.at
    } else if (s.who === 'agent') replies.push(s)
    const before = groups.at(-1)
    if (s.who !== 'step') groups.push(s)
    else if (Array.isArray(before)) before.push(s)
    else groups.push([s])
  }
  const live = task.state === 'working'
  if (!live && task.state !== 'waiting' && !pending) finishReply()
  // Until the words are part of the conversation.
  const heard = speech && !(speech.said && task.said.some((s) => s.n === speech.said)) && !(speech.over && !speech.said) ? speech : undefined,
    quiet = live && !task.run && Date.now() - task.changed > 10 * 60_000
  const others = task.files.filter((f) => f.id !== now).flatMap((f) => a.projects.find((p) => p.id === f.id) ?? [])
  return (
    <>
      <div
        className="w-talk"
        style={{ '--ink': task.color } as CSSProperties}
        ref={end}
      >
        <div className="w-talk-body" ref={body}>
          {groups.map((g, i) =>
            Array.isArray(g) ? (
              live && i === groups.length - 1 ? <Live key={g[0].n} list={g} task={task} /> : <Steps key={g[0].n} list={g} task={task} take={take} />
            ) : g.who === 'user' ? (
              <div className="w-mine" key={g.n} data-fresh={fresh(g) || undefined}>
                {!!g.with?.length && <Sent list={g.with} a={a} />}
                <Told text={g.text} spots={g.spots} a={a} />
                {!g.spots?.length && !!g.about?.names?.length && <small>{g.about.quote ? '“' + g.about.quote + '”' : (g.about.cell ?? (g.about.names.length === 1 ? g.about.names[0] : g.about.names.length + ' selected'))}</small>}
              </div>
            ) : g.who === 'trouble' ? (
              <div className="w-trouble" key={g.n} role={g === last ? 'alert' : undefined}>
                <p>
                  {g.text}
                  {g.until && g.until > Date.now() ? ' It is back at ' + new Date(g.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.' : ''}
                </p>
                {g === last && !live && task.state !== 'waiting' && (
                  <Button className="w-text" onClick={() => void act('again')}>
                    <RotateCcw /> {task.said.length > 2 ? 'Go on' : 'Try again'}
                  </Button>
                )}
              </div>
            ) : g === pending ? null : (
              <div className="w-theirs" key={g.n}>
                <Words text={g.text} fresh={fresh(g)} />
                {footers.has(g.n) && <ResponseFooter message={g} runners={runners} task={task} {...footers.get(g.n)!} />}

              </div>
            ),
          )}
          {heard?.kind === 'thinking' && <Thinking key={heard.id} speech={heard} />}
          {heard?.kind === 'text' && <Saying key={heard.id} speech={heard} />}
          {(live || task.state === 'waiting' || task.undone || (task.state === 'stopped' && last.who !== 'trouble')) && <Sign task={task} speech={heard}>
            {task.state === 'waiting' ? (
              <small>{!task.run ? 'It starts as soon as an agent listens.' : tasks.filter((t) => t.run && t.state === 'working').length > 2 ? 'Three others are being done. It starts after one of them.' : 'It starts in a moment.'}</small>
            ) : task.undone ? (
              <small>Everything is as it was before.</small>
            ) : task.state === 'stopped' && last.who !== 'trouble' ? (
              <small>You stopped this.</small>
            ) : null}
          </Sign>}
          {quiet && <p className="w-note-line">Nothing happened for {time(Date.now() - task.changed)}. The agent may be gone.</p>}
          {!live && others.length > 0 && (
            <div className="w-made">
              {others.slice(0, 6).map((f) => (
                <a key={f.id} href={urlOf(f)}>
                  <Cover file={f} />
                  <span>
                    <b>{f.name}</b>
                    <small>{about(f.kind).title}</small>
                  </span>
                </a>
              ))}
            </div>
          )}
          <div className="w-after">
            {(task.state === 'waiting' || task.state === 'asking') && (
              <Button className="w-text" onClick={() => void act('stop')}>
                <Square /> Stop
              </Button>
            )}
            {quiet && (
              <Button className="w-text" onClick={() => void act('release')}>
                Give it to another agent
              </Button>
            )}
            {task.undoable && (
              <Button className="w-text" onClick={() => void act('undo')}>
                {task.undone ? <Redo2 /> : <Undo2 />} {task.undone ? 'Put it back' : 'Undo all'}
              </Button>
            )}
          </div>
        </div>
      </div>
      {paused && (
        <div className="w-talk-jump">
          <Button tip="Jump to latest" onClick={jump} onMouseDown={(e) => e.preventDefault()}>
            <ArrowDown aria-hidden="true" />
          </Button>
        </div>
      )}
      <Composer key={id} a={a} fileId={now} task={brief ?? task} started={load} question={pending && { message: pending, file: promptMessage?.file }} halt={live ? () => void act('stop') : undefined} />
      {sure && (
        <Dialog title="Undo all?" close={() => ask('')}>
          <p>{sure} You can put it back afterwards.</p>
          <div className="w-end">
            <Button onClick={() => ask('')}>Cancel</Button>
            <Button className="w-main" onClick={() => void act('undo', true)}>
              Undo all
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
const Line = ({ t, open }: { t: Task; open(id: string): void }) => (
  <li>
    <button type="button" onClick={() => open(t.id)}>
      <State state={t.state} ink={t.color} />
      <span>
        <b>{t.title}</b>
        <small>
          {t.state === 'working' && t.now ? t.now : t.state === 'done' || t.state === 'stopped' ? [t.file?.name, ago(t.changed)].filter(Boolean).join(', ') : words[t.state]}
        </small>
      </span>
    </button>
  </li>
)
// Beside the work it has a width. Over the work it is a card the person puts and sizes where it suits.
type Box = { x: number; y: number; w: number; h: number }
const between = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v))
const fit = ({ x, y, w, h }: Box): Box => {
  w = between(w, 300, Math.max(300, Math.min(680, innerWidth - 16)))
  h = between(h, 300, Math.max(300, innerHeight - 16))
  return { w, h, x: between(x, 8, innerWidth - w - 8), y: between(y, 8, innerHeight - h - 8) }
}
const edges = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']
function useFrame(float: boolean) {
  const at = useRef<HTMLElement>(null),
    box = useRef<Box>(undefined),
    wide = useRef(0)
  const place = () => {
    const el = at.current
    if (!el) return
    if (float) {
      // Next to the properties and above the tools until it is moved.
      const b = (box.current = fit(box.current ?? read<Box>('agents-box', { w: 360, h: 500, x: innerWidth - 272 - 384, y: innerHeight - 584 })))
      Object.assign(el.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' })
    } else {
      wide.current = between(wide.current || read('agents-wide', 338), 290, 520)
      el.removeAttribute('style')
      el.closest<HTMLElement>('.work')!.style.setProperty('--w-agents', wide.current + 'px')
    }
  }
  useLayoutEffect(() => {
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [float])
  // Moves without an edge, else pulls at that edge.
  const grab = (e: React.PointerEvent<HTMLElement>, edge = '') => {
    if (e.button || (!edge && (!float || (e.target as Element).closest('button')))) return
    e.preventDefault()
    const el = e.currentTarget,
      from = { x: e.clientX, y: e.clientY },
      was = float ? box.current! : undefined,
      width = wide.current
    el.setPointerCapture(e.pointerId)
    const move = (e: PointerEvent) => {
      const dx = e.clientX - from.x,
        dy = e.clientY - from.y
      if (!was) wide.current = width + dx
      else if (!edge) box.current = { ...was, x: was.x + dx, y: was.y + dy }
      else {
        const w = edge.includes('e') ? was.w + dx : edge.includes('w') ? Math.max(300, was.w - dx) : was.w,
          h = edge.includes('s') ? was.h + dy : edge.includes('n') ? Math.max(300, was.h - dy) : was.h
        box.current = { w, h, x: edge.includes('w') ? was.x + was.w - w : was.x, y: edge.includes('n') ? was.y + was.h - h : was.y }
      }
      place()
    }
    const end = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      localStorage.setItem(was ? 'work:agents-box' : 'work:agents-wide', JSON.stringify(was ? box.current : wide.current))
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }
  return { at, grab }
}
// The list and one task share the place, and what the person writes always stands below.
export function Agents({
  a,
  folder,
  file,
  task,
  open,
  close,
  float,
  lift,
  started,
}: {
  a: Account
  folder: string
  file?: string
  task: string
  open(id: string): void
  started(t: Task): void
  close(): void
  float: boolean
  lift(on: boolean): void
}) {
  const { at, grab } = useFrame(float)
  const { tasks, next } = useDesk()
  const here = tasks.filter((t) => t.org === orgOf(a) && t.folder === folder)
  const busy = here.filter((t) => t.state !== 'done' && t.state !== 'stopped'),
    past = here.filter((t) => t.state === 'done' || t.state === 'stopped')
  const now = tasks.find((t) => t.id === task)
  const runners = useRunners(),
    behind = runners.filter((r) => r.newest).length
  return (
    <aside className="w-agents w-card" ref={at} aria-label="Agents">
      {(float ? edges : ['e']).map((v) => (
        <i key={v} className="w-edge" data-edge={v} onPointerDown={(e) => grab(e, v)} />
      ))}
      <header onPointerDown={(e) => grab(e)} onDoubleClick={(e) => !(e.target as Element).closest('button') && lift(!float)}>
        {task ? (
          <>
            <Button tip="All tasks" onClick={() => open('')}>
              <ArrowLeft />
            </Button>
            <h2 title={now?.title}>{now?.title ?? 'Task'}</h2>
            <Button tip="New conversation" onClick={() => open('')}>
              <SquarePen />
            </Button>
            {now && <TaskMenu task={now} gone={() => open('')} />}
          </>
        ) : (
          <h2>Agents</h2>
        )}
        {runners.length > 0 && !task && (
          <Button tip={behind ? 'Manage agents, ' + (behind === 1 ? '1 update' : behind + ' updates') : 'Manage agents'} data-news={behind > 0 || undefined} onClick={() => manageAgents.show()}>
            <Settings2 />
          </Button>
        )}
        <Button className="w-lift-it" tip={float ? 'Put it at the side' : 'Let it float'} onClick={() => lift(!float)}>
          {float ? <PanelLeft /> : <PictureInPicture2 />}
        </Button>
        <Button tip="Close" keys="Ctrl J" onClick={close}>
          <X />
        </Button>
      </header>
      {task ? (
        <Conversation key={task} a={a} id={task} back={() => open('')} now={file} />
      ) : (
        <>
          <div className="w-talk">
            {!here.length && (
              <div className="w-first">
                <Flowy mood="hello" size={64} ink={next} />
                <b>Hi, I’m Flowy</b>
                <p>Write what you need. The agent on your computer does it here, and you can take back every step.</p>
              </div>
            )}
            {[busy, past].map(
              (list, i) =>
                list.length > 0 && (
                  <Fragment key={i}>
                    <h3>{i ? 'Earlier' : 'Now'}</h3>
                    <ul className="w-tasks">
                      {list.map((t) => (
                        <Line key={t.id} t={t} open={open} />
                      ))}
                    </ul>
                  </Fragment>
                ),
            )}
          </div>
          <Composer key={folder} a={a} folder={folder} fileId={file} started={started} />
        </>
      )}
    </aside>
  )
}
// Under the open project at the left.
const age = (at: number) => {
  const m = Math.floor((Date.now() - at) / 60000)
  return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h' : m < 10080 ? Math.floor(m / 1440) + 'd' : Math.floor(m / 10080) + 'w'
}
// The conversations of a project, as branches below it.
export function TaskLinks({ list, task, open }: { list: Task[]; task: string; open(t: Task): void }) {
  const [all, more] = useState(false),
    [menu, point] = useState<{ x: number; y: number; task: Task }>()
  const shown = all || list.length < 7 ? list : list.filter((t, i) => i < 5 || t.id === task || t.state === 'working' || t.state === 'asking')
  return (
    <ul className="w-links" aria-label="Tasks for agents">
      {shown.map((t) => (
        <li key={t.id}>
          <button type="button" aria-current={t.id === task || undefined} title={t.title} onClick={() => open(t)} onContextMenu={(e) => (e.preventDefault(), point({ x: e.clientX, y: e.clientY, task: t }))}>
            <State state={t.state} ink={t.color} />
            <span>{t.title}</span>
            <small>{t.state === 'working' ? '' : age(t.changed)}</small>
          </button>
        </li>
      ))}
      {shown.length < list.length && (
        <li>
          <button type="button" className="w-links-more" onClick={() => more(true)}>
            Show {list.length - shown.length} more
          </button>
        </li>
      )}
      {menu && <TaskMenu key={menu.task.id} task={menu.task} at={menu} close={() => point(undefined)} />}
    </ul>
  )
}
