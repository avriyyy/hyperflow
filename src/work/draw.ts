import { useSyncExternalStore } from 'react'
import { faceOf, faceReady, fontCSS, loadFace } from '../studio/fonts'
import type { DrawTools } from './kind'

// DrawTools of the browser. Text is measured with the fonts it is drawn in. While a
// font is on its way the numbers belong to another one, so draw again when
// useFonts() changes.
let version = 0
const heard = new Set<() => void>()
export const useFonts = () =>
  useSyncExternalStore(
    (call) => {
      heard.add(call)
      return () => heard.delete(call)
    },
    () => version,
    () => 0,
  )
const waiting = new Set<Promise<unknown>>()
function want(look: Look) {
  const face = faceOf(look)
  if (!face || faceReady(face)) return
  const load = loadFace(face).then(() => {
    if (!waiting.delete(load)) return
    // Several files that arrive together ask for one new drawing.
    if (!waiting.size) {
      version++
      widths.clear()
      heard.forEach((f) => f())
    }
  })
  waiting.add(load)
}
// For an export: resolves when all fonts that were asked for so far are there.
export const fontsHere = async () => {
  while (waiting.size) await Promise.all(waiting)
}
type Look = Parameters<DrawTools['measure']>[1]
let ruler: CanvasRenderingContext2D | undefined
const widths = new Map<string, number>()
const names = new Map<string, { family: string; weight: number }>()
function font(look: Look) {
  want(look)
  const key = look.family + look.weight + (look.italic ? 'i' : '') + look.size
  let out = names.get(key)
  if (!out) {
    const css = fontCSS(look)
    names.set(key, (out = { family: css.fontFamily, weight: css.fontWeight }))
  }
  return out
}
// The same as in CSS for text on the page.
export const cssFont = font
export const tools = (picture: DrawTools['picture']): DrawTools => ({
  font,
  measure(text, look) {
    const { family, weight } = font(look)
    const key = (look.italic ? 'i' : '') + weight + family + '|' + text
    let w = widths.get(key)
    if (w === undefined) {
      ruler ??= document.createElement('canvas').getContext('2d')!
      ruler.font = `${look.italic ? 'italic ' : ''}${weight} 100px ${family}`
      w = ruler.measureText(text).width / 100
      if (widths.size > 50_000) widths.clear()
      widths.set(key, w)
    }
    return w * look.size + (look.tracking ?? 0) * text.length
  },
  picture,
})
