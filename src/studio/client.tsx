import { Lockup } from '../flow/mark'
import type { Account } from './model'
import { keepFonts } from './fonts'
import { home, inside } from './next'
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from 'react'
import { X } from 'lucide-react'

export class Failure extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message)
  }
}
export function listen(path: string, heard: (v: never) => void, lost?: () => void) {
  const stream = new EventSource('/api/' + path)
  stream.onmessage = (e) => heard(JSON.parse(e.data) as never)
  if (lost) stream.onerror = lost
  return () => stream.close()
}
let reconnecting: Promise<boolean> | undefined
function reconnectWindow() {
  if (!('__TAURI_INTERNALS__' in window)) return Promise.resolve(false)
  reconnecting ??= new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      window.removeEventListener('hyperflow:window-session', restored)
      resolve(ok)
    }
    const restored = (event: Event) => finish((event as CustomEvent<boolean>).detail === true)
    const timer = window.setTimeout(() => finish(false), 4000)
    window.addEventListener('hyperflow:window-session', restored)
    window.location.href = 'hyperflow://reconnect'
  }).finally(() => { reconnecting = undefined })
  return reconnecting
}

export async function api<T = unknown>(
  path: string,
  data?: unknown,
): Promise<T> {
  const request = () => fetch(
    '/api/' + path,
    data === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
  )
  let res = await request()
  if (res.status === 401) {
    const err = await res.clone().json().catch(() => ({}))
    // An unauthorized request is rejected before its action runs.
    if (err.code === 'window-session-required' && await reconnectWindow()) res = await request()
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Failure(err.message || 'Could not complete request.', res.status)
  }
  const out = await res.json()
  // Before anything is drawn, so that text is measured in the right letters.
  if (path === 'account') keepFonts('account', out.fonts)
  if (/^preview\/[^/]+$/.test(path)) keepFonts('file', out.fonts)
  return out
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Unable to connect.'
export function ago(n: number) {
  const t = (Date.now() - n) / 1000
  // After a week a date says more than a count of days.
  if (t >= 7 * 86400)
    return new Date(n).toLocaleDateString('en', {
      day: 'numeric',
      month: 'short',
      ...(new Date(n).getFullYear() !== new Date().getFullYear() && {
        year: 'numeric',
      }),
    })
  for (const [k, s] of [
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ] as const) {
    if (t >= k)
      return Math.floor(t / k) + ' ' + s + (t >= 2 * k ? 's' : '') + ' ago'
  }
  return 'just now'
}
export const date = (n: number) =>
  new Date(n).toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
// Set while the next page is on its way, so nothing here looks finished before it is there.
let leaving = false
// The page that is open fills this in: how to swap to another part of the app
// without loading the document again, and where a fresh account is shown.
export const shell: { open?: (to: string) => void; show?: (a: Account) => void } = {}
const app = /^\/(app|admin)(\/|$)/
// A new account walks straight on to its files.
const from = /^\/(app|admin|welcome)(\/|$)/
// The address inside the app when both ends are part of it.
export function within(href: string) {
  const to = new URL(href, window.location.href)
  return shell.open &&
    to.origin === window.location.origin &&
    from.test(window.location.pathname) &&
    app.test(to.pathname)
    ? to.pathname + to.search + to.hash
    : undefined
}
export function go(href: string) {
  const to = within(href)
  if (to) return shell.open!(to)
  leaving = true
  window.location.assign(href)
}
// Every part of the app draws from one account. The latest question wins, so a
// slow answer never brings old names back.
let asked = 0
export async function loadAccount() {
  const turn = ++asked
  const a = await api<Account>('account')
  if (turn === asked) shell.show?.(a)
  return a
}
// Keeps what a page has fetched, so coming back to it starts from there.
const kept = new Map<string, unknown>()
export async function fetchKept<T>(path: string) {
  const v = await api<T>(path)
  kept.set(path, v)
  return v
}
export const lastOf = <T,>(path: string) => kept.get(path) as T | undefined
if (typeof window !== 'undefined')
  // The back button can bring this page back exactly as it was left.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) window.location.reload()
  })
export const projectURL = (id: string, view = 'canvas') =>
  '/app/projects/' + id + '/' + view
export { StudioLoader } from './loader'
export function Brand() {
  return (
    <a href="/" className="u-brand" aria-label="Hyperflow">
      <Lockup />
    </a>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    const input = d.querySelector<HTMLInputElement>(
      'input:not([type=hidden],[type=file],[type=checkbox],[type=color],[disabled],[readonly])',
    )
    input?.focus({ preventScroll: true })
    if (input?.type === 'text') input.select()
    return () => d.close()
  }, [])
  return (
    <dialog
      className="u-dialog"
      aria-label={title}
      ref={ref}
      onCancel={close}
      data-danger={/trash|archive|delete|revoke/i.test(title)}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          close()
      }}
    >
      <div className="u-row">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <div className="modal-content">{children}</div>
    </dialog>
  )
}
export function Form({
  children,
  submit,
  action,
  doing,
  cancel,
}: {
  children?: ReactNode
  cancel?: () => void
  submit: (data: FormData) => Promise<unknown>
  action: string
  // What the button says while it works.
  doing?: string
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await submit(new FormData(e.currentTarget))
    } catch (e) {
      setError(message(e))
    } finally {
      if (!leaving) setBusy(false)
    }
  }
  const primary = (
    <button type="submit" className="primary" disabled={busy} data-busy={busy || undefined}>
      {(busy && doing) || action}
    </button>
  )
  return (
    <form className="u-stack" onSubmit={send} aria-busy={busy}>
      {children}
      {error && <p role="alert">{error}</p>}
      {cancel ? (
        <div className="modal-actions">
          <button type="button" disabled={busy} onClick={cancel}>
            Cancel
          </button>
          {primary}
        </div>
      ) : (
        primary
      )}
    </form>
  )
}
export const nextPath = () =>
  inside(new URLSearchParams(location.search).get('next')) || home
