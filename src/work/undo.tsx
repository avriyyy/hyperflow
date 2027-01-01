import { Redo2, Undo2 } from 'lucide-react'
import { useWhen, type WorkFile } from './file'
import { Button } from './parts'

export function Undo({ file }: { file: WorkFile }) {
  const back = useWhen(file, 'state', () => file.canUndo),
    again = useWhen(file, 'state', () => file.canRedo)
  if (file.readOnly) return null
  return (
    <>
      <Button tip="Undo" keys="Ctrl Z" disabled={!back} onClick={() => file.undo()}>
        <Undo2 />
      </Button>
      <Button tip="Redo" keys="Ctrl Shift Z" disabled={!again} onClick={() => file.redo()}>
        <Redo2 />
      </Button>
    </>
  )
}
