import { useState } from 'react'
import { ArrowRight, AtSign, Lock, MessageSquareQuote, Mic, MousePointer2, Paperclip, RotateCcw } from 'lucide-react'
import { AgentLogo } from '../../src/flow/agents'
import { Flow } from '../../src/flow/flow'
import { about } from '../icons'
import { Flowy, type Mood } from '../../src/work/crew/flowy'
import type { FileKind } from '../../src/work/model'
import { Get, type Here } from '../landing/get'
import { Frame } from './frame'

const agents: [string, string][] = [
  ['Claude Code', 'claudecode'],
  ['Codex', 'codex'],
  ['Gemini', 'gemini'],
  ['OpenCode', 'opencode'],
  ['Muse Code', 'muse'],
]
const projects: [string, [string, FileKind][]][] = [
  ['Meet Hyperflow', [['Introduction', 'doc'], ['Library in numbers', 'sheet'], ['How it works', 'diagram'], ['First talk', 'slides'], ['Parking alarm', 'circuit']]],
  ['Thesis', [['Chapters 1 to 3', 'doc'], ['Survey results', 'sheet'], ['Defense', 'slides']]],
  ['Drafts', [['Birthday card', 'design'], ['Shopping', 'sheet']]],
]
function Rooms() {
  const [open, enter] = useState(0)
  return (
    <div className="rooms">
      {projects.map(([name, files], i) => (
        <div key={name} data-open={open === i || undefined}>
          <h3>
            <button type="button" aria-pressed={open === i} onClick={() => enter(i)}>
              {name}
            </button>
          </h3>
          <ul>
            {files.map(([file, kind]) => {
              const Icon = about(kind).icon
              return (
                <li key={file}>
                  <Icon aria-hidden />
                  {open === i ? file : <span className="sr-only">Hidden from the agent</span>}
                </li>
              )
            })}
          </ul>
          {open === i ? (
            <p>
              <Flowy mood="read" size={34} />
              Sees these {files.length} files
            </p>
          ) : (
            <p>
              <Lock aria-hidden />
              Not from here
            </p>
          )}
        </div>
      ))}
    </div>
  )
}
const moods: [Mood, string][] = [
  ['think', 'Thinks'],
  ['read', 'Reads'],
  ['type', 'Types'],
  ['draw', 'Draws'],
  ['calculate', 'Calculates'],
  ['connect', 'Connects shapes'],
  ['cut', 'Cuts a clip'],
  ['look', 'Checks the result'],
  ['ask', 'Asks you'],
  ['done', 'Is done'],
]
// A small document and what an agent did to it. Each step goes back alone.
const steps: [string, string, string][] = [
  ['Wrote a title', 'New app', 'Meet Hyperflow'],
  ['Shortened the text', 'We have been thinking for quite some time about whether it could perhaps be possible to have documents, slides and sheets in one place.', 'Documents, slides and sheets are in one place now.'],
  ['Added a number', '', 'The library includes eight circuit examples.'],
]
function Undo() {
  const [back, set] = useState<number[]>([])
  const flip = (i: number) => set(back.includes(i) ? back.filter((v) => v !== i) : [...back, i])
  return (
    <div className="undo">
      <div className="undo-page" aria-live="polite">
        {steps.map(([name, before, after], i) => {
          const text = back.includes(i) ? before : after
          return text && (i ? <p key={name + text}>{text}</p> : <b key={text}>{text}</b>)
        })}
      </div>
      <ul>
        {steps.map(([name], i) => (
          <li key={name} data-back={back.includes(i) || undefined}>
            <span>{name}</span>
            <button type="button" className="go quiet" onClick={() => flip(i)} aria-label={(back.includes(i) ? 'Bring back: ' : 'Take back: ') + name}>
              <RotateCcw aria-hidden />
              {back.includes(i) ? 'Bring back' : 'Take back'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
const ways: [typeof Mic, string, string][] = [
  [MousePointer2, 'What you select', 'The open file and your selection go along by themselves. “Make this shorter” is enough.'],
  [MessageSquareQuote, 'A sentence, some cells, a shape', 'Quote any part of a file. It is marked in the color of the agent, so you both mean the same thing.'],
  [AtSign, 'Another file of the project', 'Type @ and its name.'],
  [Paperclip, 'Something from your computer', 'Drop in a picture, a PDF, or a file from Word, Excel or PowerPoint.'],
  [Mic, 'Your voice', 'Speak instead of typing, where your system can turn speech into text.'],
]
export function AgentsPage(here: Here) {
  return (
    <Frame path="/agents">
      <Flow className="agents-top" tone="deep" seed={5.5} zoom={2.2}>
        <div className="wide">
          <div>
            <h1>Your own agent, right in your files</h1>
            <p>Hyperflow finds coding agents on your computer. Pick a model, ask for a change and watch it happen alongside your work.</p>
            <ul>
              {agents.map(([name, file]) => (
                <li key={file} className="glass">
                  <AgentLogo file={file} />
                  {name}
                </li>
              ))}
            </ul>
          </div>
          <Flowy mood="hello" size={300} />
        </div>
      </Flow>
      <section className="wide kind-try">
        <div className="kind-say">
          <h2 data-in>Start with the open file</h2>
          <p data-in>Check the file shown above the prompt. Switch tabs to change the target of your next message, or mention another file with @.</p>
        </div>
        <div data-in>
          <Rooms />
        </div>
      </section>
      <section className="wide show-it">
        <h2 data-in>Point at it instead of describing it</h2>
        <ul>
          {ways.map(([Icon, name, text]) => (
            <li key={name} data-in>
              <Icon aria-hidden />
              <h3>{name}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>
      <section className="moods-part">
        <Flow className="moods-flow" tone="mist" seed={1.9} zoom={2.6}>
          <div className="wide">
            <h2 data-in>You can tell what it is doing</h2>
            <p data-in>This is Flowy, the face of the agent in the panel. The tab it works in takes its color, and a bubble says the rest.</p>
            <ul>
              {moods.map(([mood, name]) => (
                <li key={mood} data-in>
                  <Flowy mood={mood} size={74} />
                  {name}
                </li>
              ))}
            </ul>
          </div>
        </Flow>
      </section>
      <section className="wide kind-try">
        <div className="kind-say">
          <h2 data-in>Every step has a way back</h2>
          <p data-in>Not only the last one. Take back a single change and keep the rest, or undo all of it at once. A design goes back as a whole.</p>
        </div>
        <div className="try" data-in>
          <Undo />
        </div>
      </section>
      <section className="wide from-code">
        <div>
          <h2 data-in>Your own agent, over MCP</h2>
          <p data-in>
            Open Settings → External access and connect a trusted MCP client. Restart the client and keep Hyperflow open. External connections can read and edit your whole workspace.
          </p>
          <a className="more" href="/docs/connect-an-agent" data-in>
            Connect your agent
            <ArrowRight aria-hidden />
          </a>
        </div>
        <dl data-in>
          <div>
            <dt>What does an agent cost?</dt>
            <dd>Hyperflow has no agent quota. Your chosen provider may charge for model use or require a subscription.</dd>
          </div>
          <div>
            <dt>Where are my files?</dt>
            <dd>On your computer. An agent may send prompts, files or selections to its provider.</dd>
          </div>
          <div>
            <dt>Which model is running?</dt>
            <dd>Choose a model below the prompt. Available models and reasoning options depend on what your agent reports.</dd>
          </div>
        </dl>
      </section>
      <section className="last wide">
        <h2 data-in>Ask it for the first file</h2>
        <div data-in>
          <Get {...here} />
        </div>
      </section>
    </Frame>
  )
}
