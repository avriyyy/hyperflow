import { desktop } from '../work/desktop'
import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ChevronsUpDown,
  CreditCard,
  Inbox as InboxIcon,
  KeyRound,
  LifeBuoy,
  type LucideIcon,
  Menu,
  Plug,
  Search,
  TicketCheck,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react'
import { api, date, Failure, fetchKept, Form, lastOf, message, shell } from './client'
import { Connections } from './connections'
import { homeOf, type Account } from './model'
import { AccountSettings, Preferences } from './preferences'
import { Avatar } from './profile'

export type Link = { label: string; href: string; current: boolean; icon: LucideIcon }
// The frame of every page beside the canvas and the file list.
export function SidePage({
  back,
  title,
  groups,
  search,
  wide,
  children,
}: {
  back: { label: string; href: string }
  title: ReactNode
  groups: { head?: ReactNode; links: Link[] }[]
  search?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  // On a phone the list waits behind a button.
  const [open, show] = useState(false)
  return (
    <div className="workspace side-page" data-wide={wide}>
      {open && <div className="side-shade" onClick={() => show(false)} />}
      <div
        className="u-side"
        data-open={open}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !open) return
          show(false)
          e.currentTarget.querySelector<HTMLElement>('.side-open')?.focus()
        }}
      >
        <a href={back.href} className="textlink">
          <ArrowLeft /> {back.label}
        </a>
        <button
          type="button"
          className="side-open"
          aria-expanded={open}
          aria-controls="side-list"
          onClick={() => show(!open)}
        >
          {open ? <X aria-hidden /> : <Menu aria-hidden />}
          Menu
        </button>
        {search}
        <nav
          id="side-list"
          onClick={(e) => {
            if ((e.target as Element).closest('a')) show(false)
          }}
        >
          <div className="side-title">{title}</div>
          {groups.map((g, k) => (
            <div className="side-group" key={k}>
              {g.head}
              {g.links.map((v) => (
                <a
                  key={v.href}
                  href={v.href}
                  className={v.current ? 'current' : ''}
                  aria-current={v.current ? 'page' : undefined}
                >
                  <v.icon aria-hidden />
                  {v.label}
                </a>
              ))}
            </div>
          ))}
        </nav>
      </div>
      <div className="u-page">{children}</div>
    </div>
  )
}

// What people search for when they look for a page of the settings.
type Entry = [key: string, label: string, words: string, icon: LucideIcon]
const pages: Entry[][] = [
  [
    ['profile', 'Profile', 'avatar photo name username profile', UserRound],
    ['workspace', 'General', 'workspace name theme dark light appearance updates version releases canvas selection nudge', SlidersHorizontal],
    ['agents', 'External access', 'connections mcp agent cli skill codex claude terminal', Plug],
]]
export function SettingsShell({ a, tab, children }: { a: Account; tab: string; children: ReactNode }) {
  const [q, search] = useState('')
  const term = q.trim().toLowerCase()
  const groups = pages.map((list) => ({
    links: list
      .filter(([, label, words]) => (label + ' ' + words).toLowerCase().includes(term))
      .map(([key, label, , icon]) => ({
        label,
        icon,
        href: '/app/settings/' + key,
        current: key === tab,
      })),
  }))
  return (
    <SidePage
      back={{
        label: 'Back to work',
        href: sessionStorage.getItem('return-work') || '/app',
      }}
      title={
        !term && (
          <>
            <Avatar name={a.user.name} photo={a.profile?.photo} />
            <span>{a.user.name}</span>
          </>
        )
      }
      groups={groups}
      search={
        <>
          <label className="side-search">
            <Search aria-hidden />
            <input
              type="search"
              aria-label="Search settings"
              placeholder="Search settings"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {!groups.some((g) => g.links.length) && <p className="set-empty">No matching settings</p>}
        </>
      }
    >
      {children}
    </SidePage>
  )
}

export function Settings({ a, tab }: { a: Account; tab: string }) {
  const title = pages.flat().find(([key]) => key === tab)?.[1]
  return (
    <>
      <h1>{title ?? 'Settings'}</h1>
      {!title && <p>This page does not exist. Choose one from the menu.</p>}
      {tab === 'profile' && <AccountSettings a={a} />}
      {tab === 'workspace' && <Preferences a={a} />}
      {tab === 'agents' && <Connections a={a} />}
    </>
  )
}
