import { createFileRoute } from '@tanstack/react-router'
import { handle } from '../server/api.server'

export const Route = createFileRoute('/mcp')({
  server: { handlers: { POST: ({ request }) => handle(request) } },
  head: () => ({ meta: [{ title: 'For your agent · Hyperflow' }, { name: 'robots', content: 'noindex' }] }),
  // Somebody who opens the address in a browser.
  component: () => null,
})
