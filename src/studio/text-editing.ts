import { useSyncExternalStore } from 'react'
import type { Graphic, SpanLook } from './model'

// The text someone is typing in. The editor on the canvas owns it, and the
// panels next to it read and style the letters that are selected there.
export type TextEditing = {
  id: string
  g: Graphic
  start: number
  end: number
  // Styles the selected letters, or the whole text when none are selected.
  apply: (look: SpanLook, tokens?: Record<string, string>) => void
  // Changes the layer itself, and the variables it follows.
  patch: (
    change: (g: Graphic) => Graphic,
    tokens?: Record<string, string | undefined>,
  ) => void
}
let current: TextEditing | undefined
const listeners = new Set<() => void>()
export function setTextEditing(next: TextEditing | undefined) {
  current = next
  for (const tell of listeners) tell()
}
const subscribe = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
export function useTextEditing(id: string) {
  const now = useSyncExternalStore(
    subscribe,
    () => current,
    () => undefined,
  )
  return now?.id === id ? now : undefined
}
