import { useState } from 'react'
import type { Table } from './kind'
import { Button, Dialog } from './parts'
import { program } from './program'

// Code that somebody pastes. The end of the name says which language it is.
export function ProgramDialog({ close, add, initial }: { close(): void; add(table: Table): void; initial?: { name: string; text: string } }) {
  const [name, call] = useState(initial?.name ?? 'main.ino'),
    [text, type] = useState(initial?.text ?? '')
  return (
    <Dialog title={initial ? 'Format as code' : 'Insert code'} close={close} wide>
      <form
        className="w-program"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          add(program(name.trim() || 'Code', text))
          close()
        }}
      >
        <label>
          File name
          <input value={name} onChange={(e) => call(e.target.value)} maxLength={80} spellCheck={false} />
        </label>
        <label>
          Code
          <textarea value={text} onChange={(e) => type(e.target.value)} rows={14} spellCheck={false} wrap="off" />
        </label>
        <footer>
          <small>The name gives the language: main.ino, app.py, index.ts, query.sql. Colors, letters and borders are yours to change afterwards.</small>
          <Button className="w-main" type="submit" disabled={!text.trim()}>
            {initial ? 'Apply' : 'Insert'}
          </Button>
        </footer>
      </form>
    </Dialog>
  )
}
