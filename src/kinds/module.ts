import type { ComponentType } from 'react'
import type { Mood } from '../work/crew/flowy'
import type { Format } from '../work/files'

// What the rest of Hyperflow has to know about a kind of file before anything of it is loaded. Plain
// data and two doors, so the lists, the server and the tests can read it without the editor.
// How to add a kind: docs/kinds.md
export type Module = {
  title: string
  hint: string
  // The items its address names: slides, sheets, pages, scenes. A document has none.
  top?: string
  // The fields of its items that hold the id of another one.
  refs?: string[]
  // What a person calls the part they are in.
  here?: string
  // The face of an agent that makes something in it.
  mood: Mood
  // Endings of files of other programs it opens.
  opens?: string[]
  // What to ask an agent for: in an empty file, and in one with something in it.
  firsts: string[]
  ideas: string[]
  editor?(): Promise<{ default: ComponentType<never> }>
  files?(): Promise<{ formats: Format[] }>
}
