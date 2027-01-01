import type { ReactNode } from 'react'
import { Search } from 'lucide-react'
import './library.css'

export type Group = { id: string; name: string; count?: number; in?: string; apart?: boolean }

export const Find = ({ label, value, type }: { label: string; value: string; type(v: string): void }) => (
  <label className="lib-find">
    <Search aria-hidden="true" />
    <input type="search" aria-label={label} placeholder={label} value={value} maxLength={100} onChange={(e) => type(e.target.value)} />
  </label>
)
// A list at the side where there is room, a row to push along where there is not.
// The groups inside another one appear once it is chosen.
export const Groups = ({ label, value, pick, list }: { label: string; value: string; pick(id: string): void; list: Group[] }) => {
  const now = list.find((g) => g.id === value),
    open = now?.in ?? now?.id
  return (
    <nav className="lib-groups" aria-label={label}>
      {list.map(({ id, name, count, in: inside, apart }) =>
        inside && inside !== open ? null : (
          <button
            key={id}
            type="button"
            data-in={inside && ''}
            data-apart={apart || undefined}
            aria-current={value === id || undefined}
            onClick={(e) => {
              pick(id)
              const row = e.currentTarget.parentElement!
              row.scrollTo({ left: e.currentTarget.offsetLeft - row.clientWidth / 2 + e.currentTarget.offsetWidth / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
            }}
          >
            {name}
            {count !== undefined && <small>{count}</small>}
          </button>
        ),
      )}
    </nav>
  )
}
export const Room = ({ find, groups, children, ...rest }: { find?: ReactNode; groups: ReactNode; children: ReactNode; [data: `data-${string}`]: unknown }) => (
  <div className="lib" {...rest}>
    <div className="lib-room">
      {find}
      {groups}
      <div className="lib-main">{children}</div>
    </div>
  </div>
)
