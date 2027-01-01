import { FileText, ImageUp, Plus, Ruler, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, loadAccount, message } from '../studio/client'
import type { Account } from '../studio/model'
import { plain, stamp } from './brand'
import { Font } from './font'
import type { Brand, DocFormat } from './kind'
import { Button, Color, Menu, Section, Text, toast } from './parts'
import { foldersOf, orgOf, tabsOf } from './places'

// What the files of a project have in common. All of it is optional: a company sets its
// colors and logo, a student only the format of a thesis, and many projects nothing at all.
export function StyleCard({ a, folder, brand, saved }: { a: Account; folder: string; brand?: Brand; saved(b: Brand): void }) {
  const now: Brand = brand ?? { colors: [] },
    org = orgOf(a),
    looks = !!(now.colors.length || now.heading || now.body || now.logo)
  const [open, show] = useState<{ looks?: boolean; doc?: boolean }>({}),
    [busy, wait] = useState(false)
  async function put(next: Brand) {
    saved(next)
    try {
      saved(await api<Brand>('brand', { org, folder, brand: next }))
    } catch (e) {
      saved(now)
      toast.show(message(e))
    }
  }
  function logo(file?: File) {
    if (!file) return
    if (!['image/svg+xml', 'image/png'].includes(file.type)) return toast.show('Use an SVG or PNG file for the logo.')
    if (file.size > 290_000) return toast.show('This logo is ' + Math.round(file.size / 1000) + ' KB. Use one below 290 KB.')
    const r = new FileReader()
    r.onload = () => void put({ ...now, logo: String(r.result) })
    r.readAsDataURL(file)
  }
  const files = tabsOf(a, folder).filter((f) => !plain(now, f.kind ?? 'design')),
    older = files.filter((f) => f.brand && f.brand !== stamp(now, f.kind ?? 'design')).length,
    without = files.filter((f) => !f.brand).length,
    others = foldersOf(a).filter((f) => f !== folder)
  async function spread(all: boolean) {
    wait(true)
    try {
      const { files, failed } = await api<{ files: number; failed: string[] }>('brand/use', { org, folder, all })
      await loadAccount()
      toast.show(failed.length ? 'This did not work in ' + failed.join(', ') + '.' : files === 1 ? 'One file has the style now.' : files + ' files have the style now.')
    } catch (e) {
      toast.show(message(e))
    }
    wait(false)
  }
  async function take(from: string) {
    try {
      const found = await api<Brand | null>('brand?org=' + encodeURIComponent(org) + '&folder=' + encodeURIComponent(from))
      if (found) await put(found)
      else toast.show(from + ' has no style yet.')
    } catch (e) {
      toast.show(message(e))
    }
  }
  const at = (i: number, change: Partial<Brand['colors'][number]>) => put({ ...now, colors: now.colors.map((c, n) => (n === i ? { ...c, ...change } : c)) })
  const empty = !looks && !now.doc
  return (
    <aside className="w-brand" aria-label="Style of this project">
      <Section title="Style">
        {empty && <p>Optional. New files start with what you set here, and your agents follow it.</p>}
        {looks || open.looks ? (
          <div className="w-style" role="group" aria-label="Colors, fonts and logo">
            <header>
              <h4>Colors, fonts and logo</h4>
              {now.colors.length < 12 && (
                <Button tip="Add a color" onClick={() => void put({ ...now, colors: [...now.colors, { name: 'Color ' + (now.colors.length + 1), value: '#1a1a20' }] })}>
                  <Plus />
                </Button>
              )}
            </header>
            {now.colors.map((c, i) => (
              <div className="w-ink" key={i}>
                <Color opaque label={c.name} value={c.value} set={(v) => void at(i, { value: v.slice(0, 7) })} clear={() => void put({ ...now, colors: now.colors.filter((_, n) => n !== i) })} />
                <Text label="Name" value={c.name} set={(v) => v.trim() && void at(i, { name: v.trim().slice(0, 40) })} />
              </div>
            ))}
            <Font clear label="Headings" value={now.heading} set={(heading) => void put({ ...now, heading })} />
            <Font clear label="Text" value={now.body} set={(body) => void put({ ...now, body })} />
            <div className="w-logo-pick">
              {now.logo && <img src={now.logo} alt={'Logo of ' + folder} />}
              <label className="w-button">
                <ImageUp /> {now.logo ? 'Replace logo' : 'Add a logo'}
                <input
                  type="file"
                  accept=".svg,.png"
                  onChange={(e) => {
                    logo(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
              {now.logo && (
                <Button tip="Remove logo" onClick={() => void put({ ...now, logo: undefined })}>
                  <X />
                </Button>
              )}
            </div>
          </div>
        ) : (
          <Button className="w-text" onClick={() => show({ ...open, looks: true })}>
            <Plus /> Colors, fonts and logo
          </Button>
        )}
        {now.doc || open.doc ? (
          <Documents a={a} folder={folder} org={org} now={now} put={put} saved={saved} close={() => show({ ...open, doc: false })} />
        ) : (
          <Button className="w-text" onClick={() => show({ ...open, doc: true })}>
            <Plus /> Format for documents
          </Button>
        )}
        {empty && others.length > 0 && (
          <Menu
            label="Copy the style of"
            options={others.map((f) => ({ value: f, label: f }))}
            pick={(f) => void take(f)}
            button={(open) => (
              <Button className="w-text" onClick={open}>
                <Plus /> Copy from another project
              </Button>
            )}
          />
        )}
        {files.length > 0 && (
          <div className="w-wearing" role="status">
            {older > 0 && (
              <Button className="w-main" disabled={busy} onClick={() => void spread(false)}>
                {busy ? 'Updating…' : older === 1 ? 'Update 1 file' : 'Update ' + older + ' files'}
              </Button>
            )}
            {!older && without > 0 && (
              <Button className="w-text" disabled={busy} onClick={() => void spread(true)}>
                {busy ? 'Working…' : without === 1 ? 'Use it in 1 more file' : 'Use it in ' + without + ' more files'}
              </Button>
            )}
            {!older && !without && <small>{files.length === 1 ? 'One file has this style.' : files.length + ' files have this style.'}</small>}
          </div>
        )}
      </Section>
    </aside>
  )
}

type Tools = typeof import('../kinds/doc/format')
// One format for all documents. Nobody has to type margins: a Word file, a document of the
// project or one of the usual formats has them.
function Documents({ a, folder, org, now, put, saved, close }: { a: Account; folder: string; org: string; now: Brand; put(b: Brand): Promise<void>; saved(b: Brand): void; close(): void }) {
  const [tools, load] = useState<Tools>(),
    [busy, wait] = useState(''),
    picker = useRef<HTMLInputElement>(null)
  useEffect(() => void import('../kinds/doc/format').then(load, (e) => toast.show(message(e))), [])
  const docs = tabsOf(a, folder).filter((f) => f.kind === 'doc')
  const set = (doc?: DocFormat) => put({ ...now, doc })
  async function word(file?: File) {
    if (!file || !tools) return
    wait('Reading ' + file.name + '…')
    try {
      const { formats } = await import('../kinds/doc/files')
      const { items } = await formats.find((f) => f.read && file.name.toLowerCase().endsWith('.' + f.ext))!.read!(new Uint8Array(await file.arrayBuffer()), { name: file.name, keep: async () => 'none' })
      await set(tools.formatOf(new Map(items.map((i) => [i.id, i])), file.name.replace(/\.(docx|pdf)$/i, '').slice(0, 120)))
    } catch (e) {
      toast.show(message(e))
    }
    wait('')
  }
  async function from(id: string) {
    if (id === 'word') return picker.current?.click()
    if (id.startsWith('ready:')) return void set(tools?.preset(id.slice(6)))
    try {
      saved(await api<Brand>('brand/format', { org, folder, file: id }))
      await loadAccount()
    } catch (e) {
      toast.show(message(e))
    }
  }
  return (
    <div className="w-style" role="group" aria-label="Format for documents">
      <header>
        <h4>Format for documents</h4>
        <Button tip={now.doc ? 'Remove the format' : 'Close'} onClick={() => (now.doc && void set(undefined), close())}>
          <X />
        </Button>
      </header>
      {now.doc && (
        <div className="w-format">
          <b>{now.doc.from}</b>
          {tools?.tellFormat(now.doc).map((line) => <small key={line}>{line}</small>)}
        </div>
      )}
      {!now.doc && <p>Paper, margins, page numbers and headings, for every document in this project.</p>}
      <Menu
        label="Take the format from"
        options={[
          { value: 'word', label: 'A Word or PDF file…', about: 'An example or the template you were given', icon: <Upload /> },
          ...(docs.length ? ['-' as const, ...docs.slice(0, 12).map((f) => ({ value: f.id, label: f.name, about: 'Document in this project', icon: <FileText /> }))] : []),
          '-',
          ...(tools?.presets ?? []).map((p) => ({ value: 'ready:' + p.name, label: p.name, about: p.about, icon: <Ruler /> })),
        ]}
        pick={(v) => void from(v)}
        button={(open) => (
          <Button onClick={open} disabled={!!busy || !tools}>
            {busy || (now.doc ? 'Change' : 'Choose a format')}
          </Button>
        )}
      />
      <input
        ref={picker}
        type="file"
        hidden
        accept=".docx,.pdf"
        aria-label="File with the format"
        onChange={(e) => {
          void word(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
