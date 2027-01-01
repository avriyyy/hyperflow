import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router'
import { head, Curtain } from '../studio/curtain'
import css from '../styles.css?url'
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Hyperflow · Work with your own agent' },
      {
        name: 'description',
        content: 'Work with your agent on designs, slides, documents, sheets, diagrams, circuits and motion.',
      },
    ],
    links: [
      { rel: 'stylesheet', href: css },
      { rel: 'manifest', href: '/app.webmanifest' },
      { rel: 'icon', href: '/art/hyperflow.svg' },
    ],
  }),
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta httpEquiv="Content-Security-Policy" content="frame-src 'none'" />
        <script dangerouslySetInnerHTML={{ __html: head }} />
        <HeadContent />
      </head>
      <body>
        <Curtain />
        <Outlet />
        <Scripts />
      </body>
    </html>
  ),
})
