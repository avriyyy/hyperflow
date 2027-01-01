import { ArrowRight } from 'lucide-react'
import { AgentLogo } from '../../src/flow/agents'
import { Flow } from '../../src/flow/flow'
import { Flowy } from '../../src/work/crew/flowy'

const agents: [string, string][] = [
  ['Claude Code', 'claudecode'],
  ['Codex', 'codex'],
  ['Gemini', 'gemini'],
  ['OpenCode', 'opencode'],
  ['Muse Code', 'muse'],
]
const formats: [string, string, string][] = [
  ['Documents', 'Word, PDF, Markdown', 'Word, PDF, Markdown'],
  ['Slides', 'PowerPoint', 'PowerPoint, PDF, pictures'],
  ['Sheets', 'Excel, CSV', 'Excel, CSV'],
  ['Diagrams', 'draw.io, Excalidraw, Mermaid', 'draw.io, Excalidraw, Mermaid, PDF, SVG'],
  ['Designs', 'Figma, SVG, code', 'Figma, React, HTML, SVG, PNG, PDF'],
  ['Circuits', 'Built-in templates, sketch text', 'Arduino ZIP, CSV, PDF, SVG, PNG'],
  ['Motion', 'Pictures, video, sound, captions', 'MP4, WebM, GIF'],
]
export const Yours = () => (
  <>
    <section className="agent">
      <Flow className="agent-flow" tone="deep" seed={3.1} zoom={2.2}>
        <div className="agent-face" data-in>
          <Flowy mood="hello" size={220} />
        </div>
        <div className="agent-text">
          <h2 data-in>Bring the agent you already have</h2>
          <p data-in>
            Pick an agent installed on your computer, or connect your code editor through MCP. You choose the provider and model. Its pricing and data policy apply.
          </p>
          <ul data-in>
            {agents.map(([name, file]) => (
              <li key={file} className="glass">
                <AgentLogo file={file} />
                {name}
              </li>
            ))}
          </ul>
          <a className="more" href="/agents" data-in>
            How agents work here
            <ArrowRight aria-hidden />
          </a>
        </div>
      </Flow>
    </section>
    <section className="formats wide">
      <h2 data-in>Opens your files. Saves as theirs.</h2>
      <table data-in>
        <thead>
          <tr>
            <td />
            <th scope="col">Opens</th>
            <th scope="col">Saves as</th>
          </tr>
        </thead>
        <tbody>
          {formats.map(([kind, opens, saves]) => (
            <tr key={kind}>
              <th scope="row">{kind}</th>
              <td data-label="Opens">{opens}</td>
              <td data-label="Saves as">{saves}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  </>
)
