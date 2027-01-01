import { useEffect, useState } from 'react'
import { Landing } from './landing/landing'
import { AgentsPage } from './site/agents-page'
import { DownloadPage } from './site/download'
import { LibraryPage } from './site/library-page'
import { OpenSource } from './site/pricing'
import { About, Status, Support, Legal, Lost } from './site/site'
import { KindPage } from './site/kind-page'
import { products } from './site/product'
import { machineOf, type Machine, type Release } from './site/release'
import Document from './site/try/doc'
import Slides from './site/try/slides'
import Sheet from './site/try/sheet'
import Diagram from './site/try/diagram'
import Design from './site/try/design'
import Circuit from './site/try/circuit'
import Motion from './site/try/motion'
import { DocsHome, DocsPage } from './docs/docs'
import metadata from './release.json'

const release = metadata as Release
const demos = { doc: Document, slides: Slides, sheet: Sheet, diagram: Diagram, design: Design, circuit: Circuit, motion: Motion }

export function App({ path }: { path: string }) {
  // Leave the initial HTML the same for every visitor, including the first render during hydration.
  const [machine, detect] = useState<Machine>({})
  const [filter, choose] = useState<string>()
  useEffect(() => {
    detect(machineOf(navigator.userAgent))
    if (path === '/library') choose(new URLSearchParams(location.search).get('kind') || undefined)
  }, [path])
  const here = { machine, os: machine.os, release }
  switch (path) {
    case '/': return <Landing {...here} />
    case '/agents': return <AgentsPage {...here} />
    case '/download': return <DownloadPage {...here} />
    case '/library': return <LibraryPage {...here} key={filter} kind={filter} />
    case '/open-source': return <OpenSource {...here} />
    case '/about': return <About />
    case '/status': return <Status />
    case '/support': return <Support />
    case '/docs': return <DocsHome />
  }
  if (path.startsWith('/docs/')) return <DocsPage slug={path.slice(6)} />
  if (path.startsWith('/legal/')) return <Legal slug={path.slice(7)} />
  const product = products.find(p => path === '/' + p.slug)
  if (!product) return <Lost />
  const Demo = demos[product.kind]
  return <KindPage slug={product.slug} here={here}><Demo /></KindPage>
}
