import { ArrowRight, Check, ChevronDown, Copy, Download, Ellipsis, FolderInput, Link2, List, Pencil, Plus, Search, Table2, Trash2, Unlink, Upload } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Button, Color, Dialog, Menu, Num, Segments, Switch, Text, download, type Choice } from '../work/parts'
import { Beside, Dock } from './dock'
import type { Placement, Theme, Token, TokenKind } from './model'
import { mergeFound, presets, readTokens, writeTokens, type Found } from './token-files'
import { activeThemes, boundTokens, cssVars, fields, groupsOf, keepModes, removeTokens, resolveTokens, setMode, tokenCSS, tokenKinds, turnOn, wear, type TokenField } from './tokens'

export const kindName: Record<TokenKind, string> = { Colors: 'Color', Dimensions: 'Size', Numbers: 'Number', 'Font family': 'Font', 'Font weight': 'Weight' }
const blank: Record<TokenKind, string> = { Colors: '#c01a66', Dimensions: '16', Numbers: '1', 'Font family': 'Inter', 'Font weight': '400' }
// Where a token can go on a layer, in the words of the properties.
const places: Partial<Record<TokenField, string>> = {
  fill: 'Fill',
  background: 'Background',
  'Border.color': 'Border',
  tint: 'Icon color',
  radius: 'Corner radius',
  gap: 'Gap',
  px: 'Horizontal padding',
  py: 'Vertical padding',
  w: 'Width',
  h: 'Height',
  size: 'Text size',
  tracking: 'Letter spacing',
  leading: 'Line height',
  opacity: 'Opacity',
  family: 'Font',
  weight: 'Weight',
}
export function placesFor(kind: TokenKind, i: Placement): TokenField[] {
  const g = i.graphic,
    text = g?.type === 'Text',
    frame = g?.type === 'Frame'
  return (Object.keys(places) as TokenField[]).filter((f) => {
    if (fields[f].kind !== kind) return false
    if (f === 'w' || f === 'h') return true
    if (f === 'tint') return !g
    if (!g) return false
    if (['size', 'tracking', 'leading', 'family', 'weight', 'background'].includes(f)) return text && (f !== 'background' || !!g.background)
    if (f === 'gap') return frame
    if (f === 'px' || f === 'py') return frame || text
    if (f === 'radius') return !text && g.type !== 'Ellipse'
    if (f === 'Border.color') return !!g.effects?.Border
    return true
  })
}
const last = (name: string) => name.slice(name.lastIndexOf('/') + 1).trim()
const folder = (name: string) => (name.includes('/') ? name.slice(0, name.lastIndexOf('/')).split('/').map((s) => s.trim()).join(' / ') : '')
const tidy = (kind: TokenKind, value: string) => (kind === 'Colors' ? value.toUpperCase() : value)

function Value({ t, v, tokens }: { t: Token; v: { value: string; alias?: string }; tokens: Token[] }) {
  const alias = tokens.find((o) => o.id === v.alias)
  return (
    <small className="tk-value" title={alias ? 'Same as ' + alias.name + ' (' + v.value + ')' : undefined}>
      {alias ? (
        <>
          <ArrowRight />
          {last(alias.name)}
        </>
      ) : (
        tidy(t.kind, v.value)
      )}
    </small>
  )
}
const Dot = ({ t, value = t.value }: { t: Token; value?: string }) =>
  t.kind === 'Colors' ? <i className="tk-dot" style={{ '--c': value } as CSSProperties} /> : null

// Sets one value: typed in, or the same as another token.
function ValueField({ t, label, v, tokens, set }: { t: Token; label: string; v: { value: string; alias?: string }; tokens: Token[]; set(v: { value: string; alias?: string }): void }) {
  const alias = tokens.find((o) => o.id === v.alias)
  // A token that already follows this one cannot be followed by it.
  const free = tokens.filter((o) => o.kind === t.kind && o.id !== t.id)
  const link = (
    <Menu
      label={'Tokens for ' + label}
      value={v.alias ?? ''}
      options={[...(alias ? [{ value: '', label: 'Value of its own', icon: <Unlink /> }, '-' as const] : []), ...free.map((o) => ({ value: o.id, label: o.name, icon: <Dot t={o} />, hint: tidy(o.kind, o.value) }))]}
      pick={(id) => set(id ? { value: tokens.find((o) => o.id === id)!.value, alias: id } : { value: v.value })}
      button={(open) =>
        alias ? (
          <button type="button" className="tk-same" onClick={open} aria-label={label + ': same as ' + alias.name}>
            <Dot t={alias} value={v.value} />
            <span>{alias.name}</span>
            <ChevronDown />
          </button>
        ) : (
          <Button tip="Same as another token" onClick={open} disabled={!free.length}>
            <Link2 />
          </Button>
        )
      }
    />
  )
  if (alias)
    return (
      <div className="tk-field">
        <span>{label}</span>
        {link}
      </div>
    )
  return (
    <div className="tk-field">
      <span>{label}</span>
      {t.kind === 'Colors' ? (
        <Color label={label} value={v.value} set={(c) => set({ value: c.slice(0, 7) })} />
      ) : t.kind === 'Font family' ? (
        <Text label={label} value={v.value} set={(value) => value.trim() && set({ value: value.trim().slice(0, 100) })} />
      ) : (
        <Num label={label} value={Number(v.value)} step={t.kind === 'Font weight' ? 100 : t.kind === 'Numbers' ? 0.05 : 1} set={(n) => set({ value: String(n) })} />
      )}
      {link}
    </div>
  )
}

function Editor({
  first,
  fresh,
  at,
  tokens,
  themes,
  save,
  remove,
  copy,
  close,
}: {
  first: Token
  fresh: boolean
  at: DOMRect
  tokens: Token[]
  themes: Theme[]
  save(t: Token): void
  remove(t: Token): void
  copy(t: Token): void
  close(): void
}) {
  const [draft, sketch] = useState(first),
    [err, fail] = useState('')
  const t = fresh ? draft : (tokens.find((o) => o.id === first.id) ?? first)
  const others = tokens.filter((o) => o.id !== t.id)
  const attempt = (next: Token) => {
    if (fresh) return sketch(next)
    try {
      resolveTokens([...others, next])
      fail('')
      save(next)
    } catch (e) {
      fail((e as Error).message)
    }
  }
  const groups = groupsOf(themes)
  const group = groups.find((g) => g.themes.some((v) => t.modes?.[v.id])) ?? groups[0]
  const on = activeThemes(themes)
  const sets = [...new Set(tokens.flatMap((o) => o.set ?? []))]
  const add = () => {
    try {
      const next = { ...t, name: t.name.trim() }
      if (!next.name) throw Error('Give the token a name.')
      resolveTokens([...others, next])
      save(next)
      close()
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <Beside at={at} label={fresh ? 'New token' : 'Edit ' + t.name} close={close}>
      <form
        className="tk-edit"
        onSubmit={(e) => {
          e.preventDefault()
          if (fresh) add()
          else close()
        }}
      >
        <header>
          <h3>{fresh ? 'New ' + kindName[t.kind].toLowerCase() + ' token' : kindName[t.kind] + ' token'}</h3>
          {!fresh && (
            <>
              <Button tip="Duplicate" onClick={() => copy(t)}>
                <Copy />
              </Button>
              <Button tip="Delete token" onClick={() => remove(t)}>
                <Trash2 />
              </Button>
            </>
          )}
        </header>
        <label className="tk-name">
          <span>Name</span>
          <input
            autoFocus={fresh}
            aria-label="Token name"
            maxLength={80}
            placeholder={t.kind === 'Colors' ? 'color/accent' : t.kind === 'Dimensions' ? 'space/md' : 'name'}
            key={fresh ? 'new' : t.name}
            defaultValue={t.name}
            onChange={(e) => fresh && sketch({ ...t, name: e.target.value })}
            onBlur={(e) => {
              const name = e.target.value.trim()
              if (!fresh && name && name !== t.name) attempt({ ...t, name })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !fresh) e.currentTarget.blur()
            }}
          />
        </label>
        {t.modes ? (
          group.themes.map((theme) => <ValueField key={theme.id} t={t} label={theme.name} v={t.modes![theme.id] ?? t} tokens={tokens} set={(v) => attempt(setMode(t, themes, theme.id, v))} />)
        ) : (
          <ValueField
            t={t}
            label="Value"
            v={t}
            tokens={tokens}
            set={(v) => {
              const { alias: _, ...rest } = t
              attempt({ ...rest, ...v })
            }}
          />
        )}
        {groups.length > 0 && (
          <Switch
            label={'Different in ' + group.themes.map((v) => v.name).join(' and ')}
            on={!!t.modes}
            set={(different) => {
              if (different) return attempt(setMode(t, themes, on.find((v) => group.themes.includes(v))!.id, t))
              const { modes: _, ...rest } = t
              attempt(rest)
            }}
          />
        )}
        <label className="tk-name">
          <span>Set</span>
          <input
            aria-label="Set"
            list="tk-sets"
            maxLength={40}
            placeholder="None"
            key={t.set ?? ''}
            defaultValue={t.set}
            onBlur={(e) => {
              const set = e.target.value.trim() || undefined
              if (set !== t.set) attempt({ ...t, set })
            }}
          />
          <datalist id="tk-sets">
            {sets.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        {err && <p role="alert">{err}</p>}
        {fresh && (
          <footer>
            <Button type="submit" className="w-main">
              Create token
            </Button>
          </footer>
        )}
      </form>
    </Beside>
  )
}
function ThemeForm({ first, themes, close, save, remove }: { first?: Theme; themes: Theme[]; close(): void; save(name: string, group: string): void; remove?(): void }) {
  const groups = groupsOf(themes).map((g) => g.name)
  const [name, call] = useState(first?.name ?? (themes.length ? '' : 'Dark')),
    [group, sort] = useState(first?.group ?? groups[0] ?? '')
  const taken = themes.some((t) => t !== first && t.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <Dialog title={first ? 'Edit theme' : 'New theme'} close={close}>
      <form
        className="tk-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !taken) save(name.trim(), group.trim())
        }}
      >
        {!first && <p>{themes.length ? 'It starts with the values that are in use now.' : 'The values you have now become the theme Light. Change what should look different in the new one.'}</p>}
        <label className="tk-name">
          <span>Name</span>
          <input autoFocus aria-label="Theme name" value={name} maxLength={40} onChange={(e) => call(e.target.value)} />
        </label>
        {themes.length > 0 && (
          <label className="tk-name">
            <span>Group</span>
            <input aria-label="Group" value={group} maxLength={40} placeholder="Mode" list="tk-groups" onChange={(e) => sort(e.target.value)} />
            <datalist id="tk-groups">{groups.map((g) => g && <option key={g} value={g} />)}</datalist>
          </label>
        )}
        {taken && <p role="alert">There is a theme with this name.</p>}
        <footer>
          {remove && (
            <Button onClick={remove}>
              <Trash2 />
              Delete theme
            </Button>
          )}
          <span className="w-room" />
          <Button type="submit" className="w-main" disabled={!name.trim() || taken}>
            {first ? 'Save' : 'Create theme'}
          </Button>
        </footer>
      </form>
    </Dialog>
  )
}

export function TokensDock({
  file,
  tokens,
  themes,
  selected,
  brand,
  change,
  apply,
  detach,
  tell,
  widen,
  close,
}: {
  file: string
  tokens: Token[]
  themes: Theme[]
  selected: Placement[]
  // Colours of the project, to start from.
  brand?: { name: string; value: string }[]
  change(tokens: Token[], themes: Theme[]): void
  apply(t: Token, field?: TokenField): void
  detach(t: Token): void
  tell(text: string): void
  // The table needs more room than the list.
  widen(on: boolean): void
  close(): void
}) {
  const [view, look] = useState<'list' | 'table'>('list'),
    [query, seek] = useState(''),
    [set, filter] = useState(''),
    [edit, open] = useState<{ t: Token; at: DOMRect; fresh?: boolean }>(),
    [menu, point] = useState<{ t: Token; x: number; y: number }>(),
    [theme, form] = useState<Theme | 'new'>(),
    [found, offer] = useState<Found & { name: string }>(),
    [compare, choose] = useState('')
  const table = view === 'table' && !!tokens.length
  useEffect(() => {
    widen(table)
    return () => widen(false)
  }, [table])
  const picker = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null)
  const sets = [...new Set(tokens.flatMap((t) => t.set ?? []))].sort()
  const words = query.trim().toLowerCase()
  const shown = tokens.filter((t) => (!set || t.set === set) && (!words || (t.name + ' ' + t.value + ' ' + kindName[t.kind]).toLowerCase().includes(words)))
  const bound = new Set(selected.flatMap(boundTokens))
  const groups = groupsOf(themes)
  const columns = view === 'table' ? (groups.find((g) => g.name === compare) ?? groups[0])?.themes : undefined
  const put = (next: Token[]) => change(resolveTokens(keepModes(next, themes)), themes)
  const save = (t: Token) => put(tokens.some((o) => o.id === t.id) ? tokens.map((o) => (o.id === t.id ? t : o)) : [...tokens, t])
  const make = (kind: TokenKind, at: DOMRect) => open({ fresh: true, at, t: { id: crypto.randomUUID(), name: '', kind, value: blank[kind], ...(set ? { set } : {}) } })
  const remove = (t: Token) => {
    open(undefined)
    change(removeTokens(tokens, [t.id]), themes)
    tell(t.name + ' deleted')
  }
  const copy = (t: Token) => {
    let name = t.name + ' copy'
    for (let n = 2; tokens.some((o) => o.name === name); n++) name = t.name + ' copy ' + n
    const next = { ...t, id: crypto.randomUUID(), name }
    save(next)
    if (edit) open({ ...edit, t: next })
  }
  const use = (id: string) => {
    const next = turnOn(themes, id)
    change(wear(tokens, next), next)
  }
  const rowAt = (id: string) => list.current?.querySelector<HTMLElement>(`[data-token="${id}"]`)?.getBoundingClientRect()
  const addTheme = (name: string, group: string) => {
    form(undefined)
    let next = themes
    if (!next.length) next = [{ id: crypto.randomUUID(), name: name.toLowerCase() === 'light' ? 'Default' : 'Light', ...(group ? { group } : {}), on: true }]
    const added: Theme = { id: crypto.randomUUID(), name, ...(group ? { group } : {}) }
    const from = next.find((t) => (t.group ?? '') === group && t.on) ?? next.find((t) => (t.group ?? '') === group)
    next = [...next, added]
    // Tokens that differ in this group get the values of the theme in use.
    const list = tokens.map((t) => (from && t.modes?.[from.id] ? { ...t, modes: { ...t.modes, [added.id]: t.modes[from.id] } } : t))
    change(wear(list, turnOn(next, added.id)), turnOn(next, added.id))
    tell('You are in ' + name + ' now. Open a token to give it another value here.')
  }
  const editTheme = (t: Theme, name: string, group: string) => {
    form(undefined)
    change(tokens, themes.map((v) => (v === t ? { ...v, name, group: group || undefined } : v)))
  }
  const dropTheme = (t: Theme) => {
    form(undefined)
    let next = themes.filter((v) => v !== t)
    // One theme alone is no choice.
    const rest = next.filter((v) => (v.group ?? '') === (t.group ?? ''))
    if (rest.length === 1) next = next.filter((v) => v !== rest[0])
    const kept = wear(tokens, rest.length ? turnOn([...next, ...(rest.length === 1 ? rest : [])], (rest.find((v) => v.on) ?? rest[0]).id) : next)
    change(resolveTokens(keepModes(kept, next)), next)
  }
  async function bring(one?: File) {
    if (!one) return
    try {
      offer({ ...readTokens(JSON.parse(await one.text())), name: one.name })
    } catch (e) {
      tell(e instanceof SyntaxError ? one.name + ' is not a JSON file.' : (e as Error).message)
    }
  }
  const take = (f: Found, replace = false) => {
    try {
      const next = replace ? { tokens: f.tokens, themes: f.themes } : mergeFound(tokens, themes, f)
      if (next.tokens.length > 500) throw Error('A file can have 500 tokens.')
      change(next.tokens, next.themes)
      offer(undefined)
    } catch (e) {
      tell((e as Error).message)
    }
  }
  const css = () => {
    const names = cssVars(tokens),
      line = (t: Token, v: { value: string; alias?: string }) => '  ' + names.get(t.id) + ': ' + (v.alias ? 'var(' + names.get(v.alias) + ')' : tokenCSS({ kind: t.kind, value: v.value })) + ';'
    const blocks = [':root {\n' + tokens.map((t) => line(t, t)).join('\n') + '\n}']
    for (const v of themes) {
      const own = tokens.filter((t) => t.modes?.[v.id])
      if (own.length) blocks.push('[data-theme="' + v.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '"] {\n' + own.map((t) => line(t, t.modes![v.id])).join('\n') + '\n}')
    }
    void navigator.clipboard.writeText(blocks.join('\n\n') + '\n').then(() => tell('Copied as CSS'))
  }
  const kinds = tokenKinds.map((k) => ({ value: k, label: kindName[k] }))
  const press = (e: MouseEvent, t: Token) => {
    if (e.ctrlKey || e.metaKey) return selected.length ? apply(t) : tell('Select a layer first')
    open({ t, at: e.currentTarget.closest('[data-token]')!.getBoundingClientRect() })
  }
  const options = (t: Token): Choice[] => {
    const spots = [...new Set(selected.flatMap((i) => placesFor(t.kind, i)))]
    return [
      ...spots.map((f) => ({ value: 'to:' + f, label: 'Apply to ' + places[f]!.toLowerCase(), icon: selected.every((i) => i.tokens?.[f] === t.id) ? <Check /> : <i className="w-blank" /> })),
      ...(bound.has(t.id) ? [{ value: 'off', label: 'Detach from selection', icon: <Unlink /> }] : []),
      ...(spots.length || bound.has(t.id) ? ['-' as const] : []),
      { value: 'edit', label: 'Edit', icon: <Pencil /> },
      { value: 'copy', label: 'Duplicate', icon: <Copy /> },
      { value: 'name', label: 'Copy name', icon: <i className="w-blank" /> },
      ...(sets.length > (t.set ? 1 : 0) ? ['-' as const, ...sets.filter((s) => s !== t.set).slice(0, 8).map((s) => ({ value: 'set:' + s, label: 'Move to ' + s, icon: <FolderInput /> }))] : []),
      '-',
      { value: 'delete', label: 'Delete', icon: <Trash2 />, danger: true },
    ]
  }
  const run = (v: string, t: Token) => {
    if (v.startsWith('to:')) return apply(t, v.slice(3) as TokenField)
    if (v.startsWith('set:')) return save({ ...t, set: v.slice(4) })
    if (v === 'off') return detach(t)
    if (v === 'edit') return open({ t, at: rowAt(t.id) ?? new DOMRect(menu!.x, menu!.y) })
    if (v === 'copy') return copy(t)
    if (v === 'name') return void navigator.clipboard.writeText(t.name).then(() => tell('Name copied'))
    if (v === 'delete') remove(t)
  }
  const Row = (t: Token) => (
    <li key={t.id} data-token={t.id} data-bound={bound.has(t.id) || undefined} data-open={edit?.t.id === t.id || undefined}>
      <button
        type="button"
        className="tk-row"
        title={t.name}
        onClick={(e) => press(e, t)}
        onContextMenu={(e) => {
          e.preventDefault()
          open(undefined)
          point({ t, x: e.clientX, y: e.clientY })
        }}
      >
        <Dot t={t} />
        <span>{last(t.name)}</span>
        {columns ? columns.map((c) => <Cell key={c.id} t={t} v={t.modes?.[c.id] ?? t} tokens={tokens} />) : <Value t={t} v={t} tokens={tokens} />}
      </button>
      {!columns && selected.length > 0 && (
        <Button tip={bound.has(t.id) ? 'Detach ' + t.name : 'Apply ' + t.name} className="tk-apply" onClick={() => (bound.has(t.id) ? detach(t) : apply(t))}>
          {bound.has(t.id) ? <Unlink /> : <Link2 />}
        </Button>
      )}
    </li>
  )
  let body: ReactNode
  if (!tokens.length)
    body = (
      <div className="tk-start">
        <h3>Name the values this design uses</h3>
        <p>Colors, spacing and type under a name. Change one and every layer that uses it follows. Agents use them as well.</p>
        <AddToken kinds={kinds} make={make} button={(o) => <Button className="w-main" onClick={o}>Create a token</Button>} />
        <h4>Or start from</h4>
        <ul>
          {!!brand?.length && (
            <li>
              <button
                type="button"
                onClick={() => take({ themes: [], left: [], tokens: brand.map((c) => ({ id: crypto.randomUUID(), name: 'brand/' + c.name.toLowerCase().replace(/\s*\/\s*/g, '-'), kind: 'Colors' as const, value: c.value.slice(0, 7).toLowerCase(), set: 'Brand' })) })}
              >
                <Swatches colors={brand.slice(0, 4).map((c) => c.value)} />
                <b>Brand of this project</b>
                <small>{brand.length === 1 ? 'Its color' : 'Its ' + brand.length + ' colors'}</small>
              </button>
            </li>
          )}
          {presets.map((p) => (
            <li key={p.name}>
              <button type="button" onClick={() => take(p.make())}>
                <Swatches colors={p.colors} />
                <b>{p.name}</b>
                <small>{p.about}</small>
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => picker.current!.click()}>
              <span className="tk-swatches">
                <Upload />
              </span>
              <b>A file with tokens</b>
              <small>Design Tokens (W3C) or Tokens Studio, as JSON</small>
            </button>
          </li>
        </ul>
      </div>
    )
  else
    body = (
      <>
        <div className="tk-tools">
          <Segments
            label="View"
            value={view}
            set={(v) => look(v as typeof view)}
            options={[
              { value: 'list', label: 'List', icon: <List /> },
              { value: 'table', label: 'Table', icon: <Table2 /> },
            ]}
          />
          <span className="w-room" />
          <Button tip="Import tokens" onClick={() => picker.current!.click()}>
            <Upload />
          </Button>
          <Menu
            label="More for tokens"
            options={[
              { value: 'json', label: 'Export as JSON', icon: <Download />, about: 'Design Tokens (W3C)' },
              { value: 'css', label: 'Copy as CSS', icon: <Copy /> },
              '-',
              ...presets.map((p) => ({ value: p.name, label: 'Add ' + p.name, icon: <Plus /> })),
            ]}
            pick={(v) =>
              v === 'json'
                ? download(JSON.stringify(writeTokens(tokens, themes), null, 2), file.replace(/[^\w -]+/g, '').trim().toLowerCase().replace(/\s+/g, '-') + '.tokens.json', 'application/json')
                : v === 'css'
                  ? css()
                  : take(presets.find((p) => p.name === v)!.make())
            }
            button={(o) => (
              <Button tip="More for tokens" onClick={o}>
                <Ellipsis />
              </Button>
            )}
          />
        </div>
        <div className="tk-line">
          <label className="w-search">
            <Search />
            <input
              type="search"
              aria-label="Search tokens"
              placeholder="Search tokens"
              value={query}
              onChange={(e) => seek(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.preventDefault()
                  seek('')
                }
              }}
            />
          </label>
          <AddToken kinds={kinds} make={make} button={(o) => <Button tip="Add token" className="tk-add" onClick={o}><Plus /></Button>} />
        </div>
        {groups.map((g) => (
          <div className="tk-line" key={g.name}>
            {groups.length > 1 && <small className="tk-group">{g.name || 'Themes'}</small>}
            <div className="tk-themes" role="radiogroup" aria-label={g.name || 'Themes'}>
              {g.themes.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={activeThemes(themes).includes(t)}
                  title={activeThemes(themes).includes(t) ? 'Press again to edit ' + t.name : t.name}
                  onClick={() => (activeThemes(themes).includes(t) ? form(t) : use(t.id))}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    form(t)
                  }}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <Button tip="Add theme" className="tk-add" onClick={() => form('new')}>
              <Plus />
            </Button>
          </div>
        ))}
        {!groups.length && (
          <button type="button" className="tk-more" onClick={() => form('new')}>
            <Plus />
            Add theme
          </button>
        )}
        {sets.length > 1 && (
          <div className="tk-sets" role="radiogroup" aria-label="Sets">
            {['', ...sets].map((s) => (
              <button key={s} type="button" role="radio" aria-checked={set === s} onClick={() => filter(s)}>
                {s || 'All sets'}
              </button>
            ))}
          </div>
        )}
        {columns && (
          <div className="tk-head">
            {groups.length > 1 ? (
              <Menu label="Compare themes" value={compare || groups[0].name} options={groups.map((g) => ({ value: g.name, label: g.name || 'Themes' }))} pick={choose} button={(o) => <button type="button" onClick={o}>Name</button>} />
            ) : (
              <span>Name</span>
            )}
            {columns.map((c) => (
              <span key={c.id}>{c.name}</span>
            ))}
          </div>
        )}
        <div className="tk-list" ref={list}>
          {tokenKinds.map((kind) => {
            const all = shown.filter((t) => t.kind === kind)
            if (!all.length) return null
            // Tokens without a group stand first, and groups keep the order they were made in.
            const parts = [...new Set(all.map((t) => folder(t.name)))].sort((a, b) => Number(!!a) - Number(!!b))
            return (
              <section key={kind} aria-label={kindName[kind]}>
                <header>
                  <h3>{kindName[kind]}</h3>
                  <small>{all.length}</small>
                  <Button tip={'Add ' + kindName[kind].toLowerCase() + ' token'} onClick={(e) => make(kind, e.currentTarget.closest('header')!.getBoundingClientRect())}>
                    <Plus />
                  </Button>
                </header>
                {parts.map((part) => (
                  <ul key={part} aria-label={part || undefined}>
                    {part && parts.length > 1 && <li className="tk-part">{part}</li>}
                    {all.filter((t) => folder(t.name) === part).map(Row)}
                  </ul>
                ))}
              </section>
            )
          })}
          {!shown.length && <p className="w-none">No token matches “{query.trim() || set}”.</p>}
        </div>
      </>
    )
  return (
    <Dock title="Tokens" close={close}>
      <div className="tk" data-columns={columns?.length} style={{ '--n': columns?.length } as CSSProperties}>
        {body}
      </div>
      <input
        ref={picker}
        type="file"
        hidden
        accept=".json,application/json"
        aria-label="File with tokens"
        onChange={(e) => {
          void bring(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {edit && <Editor key={edit.t.id} first={edit.t} fresh={!!edit.fresh} at={edit.at} tokens={tokens} themes={themes} save={save} remove={remove} copy={copy} close={() => open(undefined)} />}
      {menu && <Menu key={menu.t.id + menu.x + menu.y} label={menu.t.name} at={menu} close={() => point(undefined)} options={options(menu.t)} pick={(v) => run(v, menu.t)} />}
      {theme && (
        <ThemeForm
          first={theme === 'new' ? undefined : theme}
          themes={themes}
          close={() => form(undefined)}
          save={(name, group) => (theme === 'new' ? addTheme(name, group) : editTheme(theme, name, group))}
          remove={theme === 'new' ? undefined : () => dropTheme(theme)}
        />
      )}
      {found && (
        <Dialog title="Import tokens" close={() => offer(undefined)}>
          <div className="tk-form">
            <p>
              {found.name} has {found.tokens.length} {found.tokens.length === 1 ? 'token' : 'tokens'}
              {found.themes.length ? ' and ' + found.themes.length + ' themes (' + found.themes.map((t) => t.name).slice(0, 4).join(', ') + ')' : ''}.
              {tokens.length ? ' Tokens with a name you already have get the new value, and layers stay connected.' : ''}
            </p>
            {!!found.left.length && (
              <p>
                Left out because Hyperflow has no such token: {found.left.slice(0, 4).join(', ')}
                {found.left.length > 4 ? ' and ' + (found.left.length - 4) + ' more' : ''}.
              </p>
            )}
            <footer>
              {!!tokens.length && <Button onClick={() => take(found, true)}>Replace all</Button>}
              <span className="w-room" />
              <Button className="w-main" onClick={() => take(found)}>
                {tokens.length ? 'Add to these' : 'Import'}
              </Button>
            </footer>
          </div>
        </Dialog>
      )}
    </Dock>
  )
}
const Cell = ({ t, v, tokens }: { t: Token; v: { value: string; alias?: string }; tokens: Token[] }) => (
  <span className="tk-cell">
    <Dot t={t} value={v.value} />
    <Value t={t} v={v} tokens={tokens} />
  </span>
)
const Swatches = ({ colors }: { colors: string[] }) => (
  <span className="tk-swatches" aria-hidden="true">
    {colors.map((c, i) => (
      <i key={i} style={{ background: c }} />
    ))}
  </span>
)
function AddToken({ kinds, make, button }: { kinds: { value: TokenKind; label: string }[]; make(kind: TokenKind, at: DOMRect): void; button(open: () => void): ReactNode }) {
  const at = useRef<HTMLSpanElement>(null)
  return (
    <span ref={at} className="w-anchor">
      <Menu label="Kind of token" options={kinds} pick={(v) => make(v as TokenKind, at.current!.querySelector('button')!.getBoundingClientRect())} button={button} />
    </span>
  )
}
