import { useState } from 'react'
import { ArrowRight, Plus } from 'lucide-react'
import type { Here } from './get'

const questions: [string, string][] = [
  ['Where are my files?', 'On this computer. Hyperflow saves changes in a local workspace. Back it up before moving to another device.'],
  ['Do I need an agent?', 'No. You can write, draw, edit and run a circuit yourself. Connect an agent when you want help.'],
  ['Does it work offline?', 'You can open and edit local files offline. Downloading fonts, preparing a simulator for the first time or using a hosted model may require a connection.'],
  ['Can I undo agent changes?', 'Yes. Review the response in the agent panel and use Undo all to revert its changes.'],
  ['Can I use it from my code editor?', 'Open Settings → External access, connect your MCP client and restart it. Keep Hyperflow open while the client works.'],
  ['How can I share a file?', 'Export a copy in a format the recipient can open. The available formats depend on the editor.'],
  ['What does beta mean?', 'The whole Hyperflow desktop app is in beta. You may encounter bugs in any editor. Keep a backup of important files. If something goes wrong, report it with your operating system, Hyperflow version and the steps to reproduce it.'],
]
export function Questions(_: Here) {
  const [open, setOpen] = useState(0)
  return (
    <section className="questions wide" id="pricing">
      <div className="price">
        <h2 data-in>Free and open source</h2>
        <p data-in>All seven editors run on your computer. No Hyperflow account, subscription or weekly edit quota.</p>
        <div className="price-cloud" data-in>
          <h3>Your choice of agent</h3>
          <p>Use an agent you already have. Its provider sets any model fees and usage limits.</p>
        </div>
        <a className="more" href="/pricing" data-in>See pricing details<ArrowRight aria-hidden /></a>
      </div>
      <div className="faq">
        {questions.map(([q, a], i) => (
          <div key={q} data-in data-open={open === i}>
            <h3>
              <button type="button" aria-expanded={open === i} aria-controls={'answer-' + i} onClick={() => setOpen(open === i ? -1 : i)}>
                {q}
                <Plus />
              </button>
            </h3>
            <div className="fold" id={'answer-' + i} data-open={open === i}>
              <p>{a}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
