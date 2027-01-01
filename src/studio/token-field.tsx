import { createContext, useContext, type ReactNode } from 'react'
import { Unlink, Variable } from 'lucide-react'
import type { Placement, Token } from './model'
import { fields, tokenValue, type TokenField } from './tokens'

export const TokenContext = createContext<{
  tokens: Token[]
  item: Placement
  bind: (field: TokenField, token?: Token) => void
} | null>(null)

// Wraps one property input. A connected property shows its variable instead,
// because typing a value there would silently break the connection.
export function TokenInput({
  field,
  name,
  off,
  children,
}: {
  field: TokenField
  name: string
  // Set while the input shows something a variable cannot hold.
  off?: boolean
  children: ReactNode
}) {
  const context = useContext(TokenContext)
  if (!context || off) return children
  const { tokens, item, bind } = context
  const { kind } = fields[field]
  const options = tokens.filter((t) => t.kind === kind)
  if (!options.length) return children
  const token = options.find((t) => t.id === item.tokens?.[field])
  const picker = (
    <select
      aria-label={name + ' token'}
      title={token ? 'Change token' : 'Connect a token'}
      value={token?.id ?? ''}
      onChange={(e) =>
        bind(
          field,
          options.find((t) => t.id === e.target.value),
        )
      }
    >
      <option value="">{token ? 'Detach token' : 'No token'}</option>
      {options.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name} ({t.value})
        </option>
      ))}
    </select>
  )
  if (!token)
    return (
      <div className="token-input">
        {children}
        <div className="token-pick">
          <Variable aria-hidden />
          {picker}
        </div>
      </div>
    )
  return (
    <div className="token-input" data-bound="true">
      <div
        className="token-chip"
        title={name + ': ' + token.name + ' (' + tokenValue(field, token) + ')'}
      >
        {kind === 'Colors' ? (
          <i style={{ background: token.value }} />
        ) : (
          <Variable aria-hidden />
        )}
        <b>{token.name}</b>
        {picker}
      </div>
      <button
        type="button"
        aria-label={'Detach ' + name + ' token'}
        title="Detach token"
        onClick={() => bind(field)}
      >
        <Unlink />
      </button>
    </div>
  )
}
