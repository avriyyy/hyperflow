import { fileName } from '../work/filename'
import { useRef, useState } from 'react'
import { marked } from 'marked'
import purify from 'dompurify'
import { date, Form } from './client'
import {
  kinds,
  isImage,
  latest,
  fileUrl,
  templates,
  type Kind,
  type Project,
  type Revision,
  type Asset,
} from './model'
export type Mutate = (
  action: string,
  data?: Record<string, unknown>,
) => Promise<Project | void>
export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName(name)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function Preview({ r }: { r: Revision }) {
  if (r.file)
    return (
      <img className="u-preview" src={fileUrl(r.file)} alt="Revision preview" />
    )
  const html = purify.sanitize(marked.parse(r.body, { async: false }), {
    ALLOWED_TAGS: [
      'h1',
      'h2',
      'h3',
      'h4',
      'p',
      'strong',
      'em',
      'ul',
      'ol',
      'li',
      'blockquote',
      'pre',
      'code',
      'br',
      'hr',
      'del',
      'table',
      'thead',
      'th',
      'tbody',
      'tr',
      'td',
    ],
    ALLOWED_ATTR: [],
  })
  return (
    <div className="u-preview">
      {[...new Set(r.body.match(/#[a-f\d]{6}\b/gi))].slice(0, 16).map((c) => (
        <span className="swatch" key={c} style={{ background: c }} title={c} />
      ))}
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}
export async function encode(file?: File) {
  if (!file || !file.size) throw Error('Select an image.')
  if (file.size > 10485760) throw Error('Maximum file size is 10 MB.')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(Error('Unable to open file'))
    reader.readAsDataURL(file)
  })
}
export function Editor({
  assets,
  placements,
  a,
  mutate,
  place,
  boardId,
}: {
  assets: Asset[]
  placements: number
  a?: Asset
  mutate: Mutate
  place: (pin: string) => Promise<void>
  boardId?: string
}) {
  const [kind, choose] = useState<Kind>(a?.kind || 'Image')
  const [version, select] = useState(a ? a.versions.length - 1 : 0)
  const r = a?.versions[version]
  const [body, set] = useState(r?.body || ''),
    [tab, show] = useState(a ? 'Review' : 'Edit')
  const [file, pick] = useState<File>()
  const image = isImage(kind)
  const text = useRef<HTMLTextAreaElement>(null)
  const references = assets.filter(
    (other) => other.approved && !other.deleted && other.id !== a?.id,
  )
  function format(before: string, after = '') {
    const el = text.current!
    const start = el.selectionStart,
      end = el.selectionEnd
    set(
      body.slice(0, start) +
        before +
        body.slice(start, end) +
        after +
        body.slice(end),
    )
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + before.length, end + before.length)
    })
  }
  const colors = kind === 'Design tokens' ? parseColors(body) : []
  function parseColors(value: string): [string, string][] {
    try {
      return Object.entries(JSON.parse(value)).filter(
        (e): e is [string, string] =>
          typeof e[1] === 'string' && /^#[0-9a-f]{6}$/i.test(e[1]),
      )
    } catch {
      return []
    }
  }

  const data = { asset: a?.id, revision: r?.id }
  return (
    <div className="u-stack">
      {a && r && (
        <>
          <div className="u-links">
            {['Review', 'Edit', 'Compare', 'Details'].map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => show(t)}>
                {t}
              </button>
            ))}
          </div>
          {tab !== 'Details' && (
            <>
              <label>
                Version
                <select
                  value={version}
                  onChange={(e) => {
                    select(+e.target.value)
                    set(a.versions[+e.target.value].body)
                  }}
                >
                  {a.versions.map((v, i) => (
                    <option key={v.id} value={i}>
                      v{i + 1} · {v.id === a.approved ? 'Approved' : 'Draft'} ·{' '}
                      {date(v.created)} · {v.source}
                    </option>
                  ))}
                </select>
              </label>
              {tab === 'Review' && (
                <>
                  <Preview r={r} />
                  {r.refs?.map((ref) => {
                    const dep = assets.find((x) =>
                      x.versions.some((v) => v.id === ref),
                    )
                    const rev = dep?.versions.find((v) => v.id === ref)
                    return (
                      <div key={ref} className="u-row">
                        {rev?.file && dep && !dep.deleted && (
                          <img
                            width={48}
                            alt={dep.title}
                            src={fileUrl(rev.file)}
                          />
                        )}
                        {dep?.title || 'Source unavailable'} ·{' '}
                        {dep?.approved === ref && !dep.deleted
                          ? 'Approved source'
                          : 'Source changed or unavailable'}
                      </div>
                    )
                  })}
                  <div className="u-links">
                    {a.approved !== r.id && (
                      <Form
                        action="Approve version"
                        submit={() => mutate('approve', data)}
                      />
                    )}
                    {r !== latest(a) && (
                      <Form
                        action="Restore as draft"
                        submit={() => mutate('restore', data)}
                      />
                    )}
                    <Form action="Place on canvas" submit={() => place(r.id)} />
                    {r.file ? (
                      <a
                        download={a.title + (r.vector ? '.svg' : '.png')}
                        href={fileUrl(r.file)}
                      >
                        Download {r.vector ? 'SVG' : 'PNG'}
                      </a>
                    ) : (
                      <button
                        onClick={() =>
                          download(
                            new Blob([r.body]),
                            a.title +
                              (kind === 'Design tokens' ? '.json' : '.md'),
                          )
                        }
                      >
                        Download
                      </button>
                    )}
                  </div>
                </>
              )}
              {tab === 'Compare' && (
                <div className="compare">
                  <div>
                    v{version + 1}
                    <Preview r={r} />
                  </div>
                  <div>
                    {version === a.versions.length - 1 ? 'Previous' : 'Latest'}
                    {a.versions.length > 1 ? (
                      <Preview
                        r={
                          r === latest(a) ? a.versions[version - 1] : latest(a)
                        }
                      />
                    ) : (
                      <p>No other versions yet.</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
          {tab === 'Details' && (
            <>
              <Form
                action="Save details"
                submit={(d) =>
                  mutate('metadata', { ...data, ...Object.fromEntries(d) })
                }
              >
                {(['title', 'folder', 'tags'] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      name={k}
                      defaultValue={a[k]}
                      required={k === 'title'}
                      maxLength={k === 'tags' ? 300 : 100}
                    />
                  </label>
                ))}
              </Form>
              <p>
                Moving this file to trash hides {placements} canvas placements
                and stops agent access until recovered.
              </p>
              <Form
                action="Move to trash"
                submit={() => mutate('trash', data)}
              />
            </>
          )}
        </>
      )}
      {tab === 'Edit' && (
        <Form
          action={a ? 'Save new revision' : 'Create artifact'}
          submit={async (d) =>
            mutate('asset', {
              asset: a?.id,
              title: a?.title || d.get('title'),
              kind,
              body: image ? '' : body,
              refs: d.getAll('refs'),
              boardId,
              ...(image &&
              file &&
              (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml')
                ? { svg: await file.text() }
                : { bytes: image ? await encode(file) : undefined }),
            })
          }
        >
          {!a && (
            <>
              <label>
                Type
                <select
                  value={kind}
                  onChange={(e) => {
                    const k = e.target.value as Kind
                    choose(k)
                    set(templates[k] || '')
                  }}
                >
                  {kinds.filter(isImage).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Title
                <input
                  name="title"
                  required
                  maxLength={100}
                />
              </label>
            </>
          )}
          {image ? (
            <label>
              {file?.name || 'Choose an SVG, PNG, JPEG or WebP'} · up to 10 MB
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => pick(e.target.files?.[0])}
              />
            </label>
          ) : (
            <>
              {kind === 'Design tokens' ? (
                <div className="u-links">
                  {colors.map(([key, value]) => (
                    <label key={key}>
                      {key}
                      <input
                        type="color"
                        value={value}
                        onChange={(e) =>
                          set(
                            JSON.stringify(
                              { ...JSON.parse(body), [key]: e.target.value },
                              null,
                              2,
                            ),
                          )
                        }
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <div className="u-links">
                  <button type="button" onClick={() => format('## ')}>
                    Heading
                  </button>
                  <button type="button" onClick={() => format('**', '**')}>
                    <b>Bold</b>
                  </button>
                  <button type="button" onClick={() => format('*', '*')}>
                    <em>Italic</em>
                  </button>
                  <button type="button" onClick={() => format('- ')}>
                    List
                  </button>
                </div>
              )}
              <label>
                {kind === 'Design tokens'
                  ? 'Design tokens · JSON'
                  : 'Content · Markdown'}
                <textarea
                  ref={text}
                  required
                  rows={10}
                  maxLength={150000}
                  value={body}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
              <details>
                <summary>Preview</summary>
                <Preview r={{ body, created: 0, id: '', source: '' }} />
              </details>
            </>
          )}
          {references.length > 0 && (
            <details>
              <summary>Link approved sources · {references.length}</summary>
              <div className="u-stack">
                {references.map((dep) => (
                  <label className="inline" key={dep.id}>
                    <input
                      name="refs"
                      type="checkbox"
                      defaultChecked={r?.refs?.includes(dep.approved!)}
                      value={dep.approved}
                    />
                    {dep.kind} · {dep.title}
                  </label>
                ))}
              </div>
            </details>
          )}
        </Form>
      )}
    </div>
  )
}
