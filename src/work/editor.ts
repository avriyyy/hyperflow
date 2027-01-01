import type { ComponentType } from 'react'
import type { WorkFile } from './file'
import type { Brand } from './kind'

export type EditorProps = {
  file: WorkFile
  // The slide, page or sheet that is open. It is part of the address.
  part?: string
  openPart(id: string): void
  selected: string[]
  select(ids: string[]): void
  // The cell of a sheet to go to.
  cell?: { in: string; at: string }
  // New things start in these colours and fonts.
  brand?: Brand
}
export type Editor = ComponentType<EditorProps>
