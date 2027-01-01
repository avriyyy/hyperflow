import { ArrowRight } from 'lucide-react'
import { Get, type Here } from '../landing/get'
import { Frame } from './frame'

export function OpenSource(here: Here) {
  return (
    <Frame path="/open-source">
      <header className="wide plain-top">
        <h1>Free and open source</h1>
        <p>One desktop app for all seven editors. No Hyperflow subscription, file quota or weekly limit on agent edits.</p>
        <Get {...here} />
      </header>
      <section className="wide kind-more">
        <h2 data-in>What comes with Hyperflow</h2>
        <dl>
          {[
            ['Local workspace','Create projects, use the library and export files on your own computer. Your available disk space sets the storage limit.'],
            ['Your agents','Connect an installed agent or a trusted MCP client. Provider accounts, usage limits and costs are separate.'],
            ['Source code','Each release includes source code under AGPLv3. The repository explains how to build the app.'],
            ['Library assets','Find individual licenses and attribution in the library notice. Some logos and trademarks have separate terms.'],
          ].map(([q,a]) => <div key={q} data-in><dt>{q}</dt><dd>{a}</dd></div>)}
        </dl>
        <p><a href="/legal/terms">Read about licensing</a> · <a href="/library/NOTICE">Library notices</a></p>
      </section>
      <section className="last wide">
        <h2 data-in>Build it yourself</h2>
        <a className="more" data-in href="https://github.com/avriyyy/hyperflow">View the repository <ArrowRight aria-hidden /></a>
      </section>
    </Frame>
  )
}
