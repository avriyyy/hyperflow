import { useState } from 'react'
import { Footprints, Keyboard, Search, Plug } from 'lucide-react'
import { Modal } from './client'
import { showAround } from './tour'
const groups = {
  Application: [
    ['Command menu', 'Ctrl K'],
    ['Show/Hide UI', 'Ctrl \\'],
    ['Show/Hide comments', 'Shift C'],
    ['Settings', 'Ctrl ,'],
  ],
  Tools: [
    ['Move tool', 'V'],
    ['Scale tool', 'K'],
    ['Hand tool', 'H'],
    ['Temporary hand tool', 'Space'],
    ['Frame tool', 'F'],
    ['Text tool', 'T'],
    ['Rectangle', 'R'],
    ['Ellipse', 'O'],
    ['Polygon', 'G'],
    ['Star', 'A'],
    ['Line', 'L'],
    ['Arrow', 'Shift L'],
    ['Image', 'Ctrl Shift K'],
    ['Pen', 'P'],
    ['Pencil', 'Shift P'],
    ['Comment', 'C'],
  ],
  Edit: [
    ['Copy', 'Ctrl C'],
    ['Copy as PNG', 'Ctrl Shift C'],
    ['Copy styles', 'Ctrl Alt C'],
    ['Paste', 'Ctrl V'],
    ['Paste styles', 'Ctrl Alt V'],
    ['Paste to replace', 'Ctrl Shift R'],
    ['Paste over selection', 'Ctrl Shift V'],
    ['Duplicate', 'Ctrl D'],
    ['Select all', 'Ctrl A'],
    ['Undo', 'Ctrl Z'],
    ['Redo', 'Ctrl Shift Z'],
    ['Delete', 'Backspace'],
    ['Rename', 'Ctrl R'],
    ['Find layer', 'Ctrl F'],
    ['Pick color', 'I'],
  ],
  Text: [
    ['Bold', 'Ctrl B'],
    ['Italic', 'Ctrl I'],
    ['Underline', 'Ctrl U'],
    ['Strikethrough', 'Ctrl Shift X'],
    ['Stop editing', 'Esc'],
  ],
  Layout: [
    ['Frame selection', 'Ctrl G'],
    ['Unframe selection', 'Ctrl Shift G'],
    ['Add auto layout', 'Shift A'],
    ['Remove auto layout', 'Alt Shift A'],
    ['Create component', 'Ctrl Alt K'],
    ['Flip horizontal', 'Shift H'],
    ['Flip vertical', 'Shift V'],
  ],
  View: [
    ['Zoom in', 'Ctrl +'],
    ['Zoom out', 'Ctrl -'],
    ['Zoom to fit', 'Shift 1'],
    ['Zoom to selection', 'Shift 2'],
    ['Zoom to 100%', 'Ctrl 0'],
    ['Next frame', 'N'],
    ['Previous frame', 'Shift N'],
    ['Previous page', 'Page Up'],
    ['Next page', 'Page Down'],
  ],
}
// The same page people read in Docs, so the two cannot differ.
export function CanvasHelp({
  show,
  toggle,
  notify,
  command,
}: {
  show: boolean
  command: () => void
  toggle: () => void
  notify: (value: string) => void
}) {
  const [panel, set] = useState(''),
    [query, search] = useState('')
  function open(name: string) {
    toggle()
    set(name)
    search('')
  }
  const results = Object.entries(groups).map(([title, entries]) => ({
    title,
    entries: entries.filter((pair) =>
      pair.join(' ').toLowerCase().includes(query.trim().toLowerCase()),
    ),
  }))
  return (
    <div className="canvas-help">
      {show && (
        <div role="menu" className="resource-menu">
          <a role="menuitem" href="/app/settings/agents">
            <Plug />
            External access and CLI
          </a>
          <button
            role="menuitem"
            onClick={() => {
              toggle()
              showAround()
            }}
          >
            <Footprints />
            Show me around
          </button>
          <button role="menuitem" onClick={() => open('Keyboard shortcuts')}>
            <Keyboard />
            Keyboard shortcuts
          </button>
        </div>
      )}
      <button
        type="button"
        title="Help & resources"
        aria-label="Help"
        aria-expanded={show}
        aria-haspopup="menu"
        onClick={toggle}
      >
        ?
      </button>
      {panel && (
        <Modal title={panel} close={() => set('')}>
          {panel === 'Keyboard shortcuts' ? (
            <div className="key-guide">
              <label>
                <Search />
                <input
                  type="search"
          placeholder="Search shortcuts..."
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {!query && (
                <button
                  onClick={() => {
                    set('')
                    command()
                  }}
                >
                  Command menu <kbd>Ctrl</kbd>
                  <kbd>K</kbd>
                </button>
              )}
              {results.map(
                ({ title, entries }) =>
                  entries.length > 0 && (
                    <section key={title}>
                      <h3>{title}</h3>
                      {entries.map(([name, key]) => (
                        <div key={name}>
                          <span>{name}</span>
                          {key.split(' ').map((k) => (
                            <kbd key={k}>{k}</kbd>
                          ))}
                        </div>
                      ))}
                    </section>
                  ),
              )}
              {!results.some((r) => r.entries.length) && (
                <p>No shortcuts found</p>
              )}
            </div>
          ) : null}
        </Modal>
      )}
    </div>
  )
}
