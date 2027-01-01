import { FileType, Plus, Trash2 } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { api, message } from '../studio/client'
import { fontCSS, keepFonts, loadFace, faceOf, ownFonts, takenName, type OwnFont } from '../studio/fonts'
import { accepted, cutsOf, type Cut } from './bring-font'
import { amount } from './plan'
import { Button, Dialog } from './parts'

const words: Record<number, string> = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }
const looks = (list: { weight: number; italic?: boolean }[]) => list.map((f) => (f.italic ? (f.weight === 400 ? 'Italic' : words[f.weight] + ' italic') : words[f.weight])).join(', ')
const base64 = (bytes: Uint8Array) =>
  new Promise<string>((done) => {
    const read = new FileReader()
    read.onload = () => done(String(read.result).split(',')[1])
    read.readAsDataURL(new Blob([bytes as BlobPart]))
  })
// One line of text set in a font of the account.
export function Sample({ name, text = name, size = 20 }: { name: string; text?: string; size?: number }) {
  const [, here] = useState(false)
  const look = { family: name, weight: 400, size }
  useEffect(() => {
    const face = faceOf(look)
    if (face) void loadFace(face).then(() => here(true))
  }, [name])
  return <span style={{ ...fontCSS(look), fontSize: size }}>{text}</span>
}

// Shows what is inside the chosen files, and asks before anything is kept.
export function AddFonts({ files, done, close }: { files?: File[]; done(name: string): void; close(): void }) {
  const [cuts, set] = useState<Cut[]>([]),
    [bad, wrong] = useState<string[]>([]),
    [busy, wait] = useState(''),
    [may, agree] = useState(false),
    [over, drag] = useState(false)
  const pick = useRef<HTMLInputElement>(null)
  async function take(list: File[]) {
    const failed: string[] = []
    let found = cuts
    for (const f of list) {
      wait('Reading ' + f.name + '…')
      try {
        const fresh = await cutsOf(f)
        const taken = takenName(fresh[0].family)
        if (taken) {
          failed.push(taken + ' is in the list already, for everybody. Choose it there.')
          continue
        }
        found = [...found.filter((c) => !fresh.some((n) => n.family === c.family && n.weight === c.weight && n.italic === c.italic)), ...fresh]
      } catch (e) {
        failed.push(message(e))
      }
    }
    set([...found].sort((a, b) => a.family.localeCompare(b.family) || +a.italic - +b.italic || a.weight - b.weight))
    wrong(failed)
    wait('')
  }
  useEffect(() => {
    if (files?.length) void take(files)
  }, [])
  async function add() {
    try {
      let k = 0
      for (const c of cuts) {
        wait(`Adding ${++k} of ${cuts.length}…`)
        keepFonts('account', await api<OwnFont[]>('fonts', { ...c, bytes: await base64(c.bytes) }))
      }
      done(cuts[0].family)
    } catch (e) {
      wrong([message(e)])
      wait('')
    }
  }
  const families = [...new Set(cuts.map((c) => c.family))].map((name) => [name, cuts.filter((c) => c.family === name)] as const)
  // Outside of the toolbar it was opened from.
  return createPortal(
    <Dialog title="Add your font" close={close}>
      <div
        className="w-drop"
        data-over={over ? '' : undefined}
        onDragOver={(e) => (e.preventDefault(), drag(true))}
        onDragLeave={() => drag(false)}
        onDrop={(e) => {
          e.preventDefault()
          drag(false)
          void take([...e.dataTransfer.files])
        }}
      >
        <FileType />
        <p>
          <button type="button" onClick={() => pick.current!.click()} disabled={!!busy}>
            Choose font files
          </button>{' '}
          or drop them here
          <small>TTF, OTF, WOFF or WOFF2. Bold and italic are files of their own.</small>
        </p>
        <input
          ref={pick}
          type="file"
          multiple
          hidden
          accept={accepted}
          aria-label="Font files"
          onChange={(e) => {
            void take([...e.target.files!])
            e.target.value = ''
          }}
        />
      </div>
      {bad.map((text) => (
        <p key={text} role="alert">
          {text}
        </p>
      ))}
      {families.map(([name, list]) => (
        <div key={name} className="w-font-row">
          <span>
            <b>{name}</b>
            <small>{looks(list)}</small>
          </span>
          <small>{amount(list.reduce((n, c) => n + c.bytes.length, 0))}</small>
        </div>
      ))}
      {cuts.length > 0 && (
        <label className="w-may">
          <input type="checkbox" checked={may} onChange={(e) => agree(e.target.checked)} />
          <span>I may use these fonts here. Whoever opens a file I share loads them with it.</span>
        </label>
      )}
      <div className="w-end">
        {busy && <small role="status">{busy}</small>}
        <Button onClick={close}>Cancel</Button>
        <Button className="w-main" disabled={!cuts.length || !may || !!busy} onClick={() => void add()}>
          Add
        </Button>
      </div>
    </Dialog>,
    document.querySelector('.work') ?? document.body,
  )
}

// The fonts of the account on the page Library.
export function OwnFonts() {
  const [list, set] = useState(ownFonts),
    [adding, add] = useState<File[]>(),
    [gone, ask] = useState<{ name: string; files?: number }>(),
    [err, fail] = useState('')
  return (
    <section aria-labelledby="library-fonts">
      <header>
        <h2 id="library-fonts">Your fonts</h2>
        <Button onClick={() => add([])}>
          <Plus /> Add your font
        </Button>
      </header>
      <div className="w-font-list">
        {list.map((f) => (
          <div key={f.name} className="w-font-row">
            <span>
              <Sample name={f.name} />
              <small>
                {f.name} · {looks(f.faces)}
              </small>
            </span>
            <Button
              tip={'Remove ' + f.name}
              onClick={() => {
                fail('')
                ask({ name: f.name })
                api<{ files: number }>('fonts?used=' + encodeURIComponent(f.name)).then((v) => ask({ name: f.name, files: v.files }), (e) => fail(message(e)))
              }}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {!list.length && <p>Every font of Google Fonts is here already. Add the ones only you have, such as the font of your brand. They work in every file, in what you export and for your agents.</p>}
      </div>
      {adding && (
        <AddFonts
          close={() => add(undefined)}
          done={() => {
            set(ownFonts())
            add(undefined)
          }}
        />
      )}
      {gone && (
        <Dialog title={'Remove ' + gone.name} close={() => ask(undefined)}>
          <p>
            {gone.files === undefined ? 'Looking where it is used…' : gone.files ? `${gone.files === 1 ? 'One file uses' : gone.files + ' files use'} it. Their text stays, in another font, until you choose one.` : 'No file uses it.'}
          </p>
          {err && <p role="alert">{err}</p>}
          <div className="w-end">
            <Button onClick={() => ask(undefined)}>Cancel</Button>
            <Button
              className="w-main"
              onClick={() =>
                api<OwnFont[]>('fonts', { remove: gone.name }).then(
                  (left) => {
                    keepFonts('account', left)
                    set(left)
                    ask(undefined)
                  },
                  (e) => fail(message(e)),
                )
              }
            >
              Remove
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  )
}
