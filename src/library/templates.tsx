import { pictureOf } from './keep'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, go, loadAccount, message } from '../studio/client'
import type { Project } from '../studio/model'
import { about, kindList, urlOf } from '../work/kinds'
import { Button, Dialog, toast } from '../work/parts'
import type { TemplateCard } from './model'
import { Find, Groups, Room } from './shelves'
import './templates.css'

const picture = (c: TemplateCard, page?: number) => (page ? '/api/templates/' + c.id + '/picture?v=3&page=' + page : pictureOf(c))
const names = { slides: 'presentasi', doc: 'dokumen', sheet: 'lembar kerja spreadsheet', diagram: 'bagan', motion: 'animasi video', design: 'desain', circuit: 'rangkaian elektronika arduino' }

export function Templates({ org = '' }: { org?: string }) {
  const folder = new URLSearchParams(location.search).get('folder') || ''
  const [cards, show] = useState<TemplateCard[]>(), [error, fail] = useState('')
  const [words, search] = useState(''), [at, choose] = useState('')
  const [card, preview] = useState<TemplateCard>(), [page, turn] = useState(1), [mode, edit] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => { api<TemplateCard[]>('templates').then(show, (e) => fail(message(e))) }, [])
  if (!cards) return <p role="status">{error || 'Loading templates…'}</p>
  // One way in at a time: by the kind of file, or by what it is for.
  const kinds = kindList.filter((k) => cards.some((c) => c.kind === k.kind)),
    uses = [...new Set(cards.map((c) => c.group))].filter((g) => !kinds.some((k) => k.title === g) && g !== 'Video').sort((a, b) => +(b === 'Yours') - +(a === 'Yours') || a.localeCompare(b))
  const fits = (c: TemplateCard, at: string) => !at || at === c.kind || at === c.group
  const found = cards.filter((c) => {
    if (!fits(c, at)) return false
    const text = [c.title, c.about, about(c.kind).title, names[c.kind], c.group, ...c.tags].join(' ').toLowerCase()
    return words.trim().toLowerCase().split(/\s+/).every((w) => text.includes(w))
  })
  async function use(c: TemplateCard) {
    fail('')
    wait(true)
    try {
      const file = await api<Project>('create', { template: c.id, folder, org })
      await loadAccount()
      go(urlOf(file))
    } catch (e) {
      toast.show(message(e))
      fail(message(e))
    } finally { wait(false) }
  }
  const close = () => { preview(undefined); edit(''); fail('') }
  return (
    <Room
      find={<Find label="Search templates" value={words} type={(v) => { if (!words) choose(''); search(v) }} />}
      groups={
        <Groups
          label="Template groups"
          value={at}
          pick={choose}
          list={[
            { id: '', name: 'All', count: cards.length },
            ...kinds.map((k) => ({ id: k.kind, name: k.title, count: cards.filter((c) => c.kind === k.kind).length })),
            ...uses.map((g, i) => ({ id: g, name: g, count: cards.filter((c) => c.group === g).length, apart: !i })),
          ]}
        />
      }
    >
      <div className="w-templates">
      {folder && <p>New files will open in <b>{folder}</b>.</p>}
      {!found.length && <p role="status">No matching templates. <Button onClick={() => { search(''); choose('') }}>Clear filters</Button></p>}
      <div className="w-template-grid">
        {found.map((c) => (
          <button key={c.id} onClick={() => { preview(c); turn(1) }}>
            <img loading="lazy" src={picture(c)} alt="" />
            <b>{c.title}</b>
            <small>{about(c.kind).title}{c.group !== about(c.kind).title && ' · ' + c.group}</small>
          </button>
        ))}
      </div>
      {card && <Dialog title={card.title} close={close} wide>
        {mode ? <form className="w-form" onSubmit={async (e) => {
          e.preventDefault()
          const title = new FormData(e.currentTarget).get('title')
          try {
            await api('templates', { template: card.id, title, remove: mode === 'Remove' })
            const next = await api<TemplateCard[]>('templates')
            show(next)
            if (!next.some((c) => fits(c, at))) choose('')
            close()
          } catch (e) { fail(message(e)) }
        }}>
          {mode === 'Rename' ? <label>Name<input name="title" required maxLength={100} defaultValue={card.title} /></label>
            : <p>Remove this template? Files made from it will stay.</p>}
          <div className="w-end"><Button onClick={() => edit('')}>Cancel</Button><Button className="w-main" type="submit">{mode}</Button></div>
        </form> : <>
          <div onKeyDown={(e) => {
            if (e.key === 'ArrowRight' && page < (card.parts ?? 1)) turn(page + 1)
            if (e.key === 'ArrowLeft' && page > 1) turn(page - 1)
          }} tabIndex={0} aria-label="Preview pages" role="group">
            <img className="w-template-page" key={page} src={picture(card, page)} alt={card.title + ', page ' + page} />
          </div>
          {card.about && <p>{card.about} Sample content is fictional.</p>}
          <div className="w-template-actions">
            {(card.parts ?? 0) > 1 && <>
              <Button tip="Previous page" disabled={page === 1} onClick={() => turn(page - 1)}><ChevronLeft /></Button>
              <span aria-live="polite">{page} of {card.parts}</span>
              <Button tip="Next page" disabled={page === card.parts} onClick={() => turn(page + 1)}><ChevronRight /></Button>
            </>}
            {card.group === 'Yours' && <><Button onClick={() => edit('Rename')}>Rename</Button><Button onClick={() => edit('Remove')}>Remove</Button></>}
            <Button className="w-main" disabled={busy} onClick={() => void use(card)}>Use template</Button>
          </div>
        </>}
        {error && <p role="alert">{error}</p>}
      </Dialog>}
      </div>
    </Room>
  )
}
