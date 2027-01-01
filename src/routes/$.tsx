import { FirstTime } from '../studio/welcome'
import { Ready } from '../studio/curtain'
import { wear } from '../studio/theme'
import '../work/pinch'
import { Settings, SettingsShell } from '../studio/settings'
import { createFileRoute, redirect, useLocation, useRouter } from '@tanstack/react-router'
import { lazy, Suspense, useState, useEffect } from 'react'
import {
  message,
  StudioLoader,
  loadAccount,
  shell,
  within,
} from '../studio/client'
import type { Account } from '../studio/model'
import css from '../studio/studio.css?url'
import panels from '../studio/panels.css?url'
import settings from '../studio/settings.css?url'
import motion from '../motion.css?url'
import work from '../work/work.css?url'
import cards from '../studio/cards.css?url'
const Shell = lazy(() => import('../work/shell').then((m) => ({ default: m.Shell })))
export const Route = createFileRoute('/$')({
  beforeLoad: ({params}) => {
    if (!/^app(\/|$)/.test(params._splat ?? '')) throw redirect({href:'/app'})
  },
  head: ({ params }) => ({
    meta: [{ title: pageTitle(params._splat || '') }],
    links: [
      { rel: 'stylesheet', href: css },
      { rel: 'stylesheet', href: panels },
      { rel: 'stylesheet', href: settings },
      { rel: 'stylesheet', href: motion },
      ...(/^(app|preview)\b/.test(params._splat || '') ? [work, cards].map((href) => ({ rel: 'stylesheet', href })) : []),
    ],
  }),
  headers: () => ({ 'X-Frame-Options': 'DENY', 'Referrer-Policy':'no-referrer' }),
  component: Page,
})
const sections: Record<string, string> = {
  app: 'Home',
  'app/files': 'All files',
  'app/library': 'Library',
  'app/drafts': 'Drafts',
  'app/recipes': 'Recipes',
  'app/overview': 'Profile',
}
function pageTitle(path: string) {
  const name =
    sections[path] ||
    (path.startsWith('app/library/')
      ? 'Library'
      : path.startsWith('@')
      ? path
      : path.startsWith('app/settings')
      ? 'Settings'
      : /^(app|admin|profile|preview)\b/.test(path)
        ? ''
        : 'Page not found')
  return (name ? name + ' · ' : '') + 'Hyperflow'
}
function Page() {
  const path = Route.useParams()._splat || ''
  const search = useLocation({ select: (l) => l.searchStr })
  const [base, view = '', id] = path.split('/')
  const [a, set] = useState<Account>(),
    [err, error] = useState('')
  const [started, begin] = useState(false)
  const secure = true
  const router = useRouter()
  useEffect(() => {
    shell.show = (v) => {
      if (v.theme) wear(v.theme.value)
      set(v)
    }
    shell.open = async (href) => {
      // The list outside shows what was just done in the file, unless the
      // connection is slow.
      const file = location.pathname.match(/^\/app\/(projects|file)\/[^/]+/)?.[0]
      if (file && !href.startsWith(file))
        await Promise.race([loadAccount().catch(() => undefined), new Promise((done) => setTimeout(done, 250))])
      await router.navigate({ href })
    }
    // Plain links keep working as links. Between two parts of the app they
    // only swap what is on the page.
    function follow(e: MouseEvent) {
      if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      const link = (e.target as Element).closest<HTMLAnchorElement>('a[href]')
      if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return
      const to = within(link.href)
      if (!to) return
      e.preventDefault()
      shell.open!(to)
    }
    document.addEventListener('click', follow)
    return () => {
      document.removeEventListener('click', follow)
      delete shell.show
      delete shell.open
    }
  }, [router])
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme:dark)')
    const apply = () => {
      const v = localStorage.getItem('studio-theme')
      document.documentElement.dataset.studioTheme =
        secure && (v === 'Dark' || (v === 'System' && media.matches))
          ? 'Dark'
          : 'Light'
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [secure])
  // The account on screen stays while a newer one is on its way. The pages of
  // one file share it.
  const spot = view === 'projects' || view === 'file' ? view + '/' + id : path
  useEffect(() => {
    if (!secure) return
    loadAccount()
      .then(() => error(''))
      .catch((e) => error(message(e)))
  }, [spot])
  if (a && !a.theme && !started && path === 'app')
    return <div className="studio"><Ready /><FirstTime initialName={a.user.name} done={() => { begin(true); void loadAccount() }} /></div>
  const tabNow = ['profile','workspace','agents'].includes(id) ? id : 'profile'
  // One frame for all of them, so going from a file to the next keeps what is around it.
  if (base === 'app' && view !== 'settings' && a)
    return (
      <Suspense fallback={<div className="studio"><StudioLoader label="Opening workspace…" /></div>}>
        <Ready /><Shell a={a} path={path} search={search} />
      </Suspense>
    )
  return (
    <div className="studio">
      {(a || err) && <Ready />}
      {!a ? err ? <div className="empty">{err}</div> : <StudioLoader label="Opening workspace…" /> :
        <SettingsShell a={a} tab={tabNow}><Settings a={a} tab={tabNow} /></SettingsShell>}
    </div>
  )
}
