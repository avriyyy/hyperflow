import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
} from 'react'
import { fontCSS } from './fonts'
import type { Graphic, Placement, Span, SpanLook } from './model'
import { baseColor, cutsText, oneLine, paddingCSS, textPaint } from './paint'
import {
  changed,
  isRich,
  lookOf,
  looksOf,
  rangeLook,
  replaceRange,
  segments,
  spansOf,
  styleRange,
  type Look,
  type Segment,
} from './rich-text'
import { setTextEditing } from './text-editing'

const lines = { underline: 'underline', strike: 'line-through' }
export const lineCSS = (l: Pick<Look, 'decoration'>): CSSProperties =>
  l.decoration ? { textDecorationLine: lines[l.decoration] } : {}
// Only what differs from the layer, which the element around it already has.
function partCSS(g: Graphic, { look }: Segment): CSSProperties {
  const own = lookOf(g)
  const font = (['family', 'weight', 'italic', 'size'] as const).some(
    (k) => look[k] !== own[k],
  )
  return {
    ...(font
      ? { ...fontCSS(look), fontStyle: look.italic ? 'italic' : 'normal' }
      : {}),
    ...(look.size !== own.size ? { fontSize: look.size } : {}),
    ...(look.leading !== own.leading ? { lineHeight: look.leading } : {}),
    ...(look.tracking !== own.tracking
      ? { letterSpacing: look.tracking + 'px' }
      : {}),
    ...(look.color ? { color: look.color } : {}),
    ...lineCSS(look),
  }
}
const baseCSS = (g: Graphic): CSSProperties => {
  const l = lookOf(g)
  return {
    ...fontCSS(l),
    fontStyle: l.italic ? 'italic' : 'normal',
    fontSize: l.size,
    lineHeight: l.leading,
    letterSpacing: l.tracking + 'px',
    color: baseColor(g) || 'transparent',
    ...textPaint(g),
    ...(isRich(g) ? {} : lineCSS(l)),
  }
}
const dress = (el: HTMLElement, { fontSize, ...style }: CSSProperties) => {
  el.removeAttribute('style')
  Object.assign(el.style, style, fontSize ? { fontSize: fontSize + 'px' } : {})
}
// The box around the words of a layer.
export const copyStyle = (i: Placement, editing = false): CSSProperties => ({
  padding: paddingCSS(i.presentation),
  overflow: cutsText(i) && !editing ? 'visible clip' : 'visible',
  whiteSpace: oneLine(i) ? 'pre' : undefined,
  display: 'flex',
  flexDirection: 'column',
  justifyContent: i.graphic!.vertical || 'start',
})
// A line would also run below the space where a sentence breaks. Letting the
// browser drop that space is safe when the text has no spaces to keep.
const trims = (i: Placement) =>
  !oneLine(i) &&
  looksOf(i.graphic!).some((l) => l.decoration) &&
  !/ {2}|\t|^ | $|\n /.test(i.graphic!.content)
export function RichText({ i }: { i: Placement }) {
  const g = i.graphic!
  return (
    <div
      style={{
        ...textPaint(g),
        ...(isRich(g) ? {} : lineCSS(lookOf(g))),
        ...(trims(i) ? { whiteSpace: 'pre-line' } : {}),
      }}
    >
      {isRich(g)
        ? segments(g).map((s) => (
            <span key={s.start} style={partCSS(g, s)}>
              {s.text}
            </span>
          ))
        : g.content}
    </div>
  )
}

const most = 6000
const tools = '.d-card[data-side="right"], .w-fonts'
type Step = { g: Graphic; start: number; end: number }
// Typing changes the text here first and the page shows the result, so styles
// stay on their letters whatever a browser would do with the markup.
export function TextEditor({
  id,
  graphic,
  save,
  close,
}: {
  id: string
  graphic: Graphic
  // Receives the text before and after, once per change of style and at the end.
  save: (
    before: Graphic,
    after: Graphic,
    tokens?: Record<string, string | undefined>,
  ) => void
  close: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const latest = useRef({ save, close })
  latest.current = { save, close }
  const first = useRef(graphic)
  useLayoutEffect(() => {
    const el = box.current!
    let g = first.current,
      saved = g,
      start = 0,
      end = g.content.length,
      // Styles for the next letters, chosen without a selection.
      pending: SpanLook | undefined,
      composing = false,
      done = false,
      typed = 0
    const past: Step[] = [],
      future: Step[] = []

    const publish = () =>
      setTextEditing({ id, g, start, end, apply, patch })
    const draw = () => {
      dress(el, baseCSS(g))
      const parts: Node[] = segments(g).map((s) => {
        if (!s.span) return document.createTextNode(s.text)
        const span = document.createElement('span')
        dress(span, partCSS(g, s))
        span.textContent = s.text
        return span
      })
      // Without this the last empty line has no place for the caret.
      if (!g.content || g.content.endsWith('\n'))
        parts.push(document.createElement('br'))
      el.replaceChildren(...parts)
    }
    const point = (offset: number): [Node, number] => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let left = offset,
        last: Text | undefined
      for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
        if (left <= t.length) return [t, left]
        left -= t.length
        last = t
      }
      return last ? [last, last.length] : [el, 0]
    }
    const rangeOf = () => {
      const range = document.createRange()
      range.setStart(...point(start))
      range.setEnd(...point(end))
      return range
    }
    // Shows what stays selected while a field in the panel has the focus.
    const mark = (on: boolean) => {
      if (typeof Highlight === 'undefined' || !CSS.highlights) return
      if (on && end > start) CSS.highlights.set('text-range', new Highlight(rangeOf()))
      else CSS.highlights.delete('text-range')
    }
    const focused = () => document.activeElement === el
    const select = () => {
      const selection = getSelection()!
      selection.removeAllRanges()
      selection.addRange(rangeOf())
    }
    const show = () => {
      draw()
      if (focused()) select()
      else mark(true)
      publish()
    }
    const offsetOf = (node: Node, offset: number) => {
      const range = document.createRange()
      range.setStart(el, 0)
      range.setEnd(node, offset)
      return range.toString().length
    }
    const remember = (typing = false) => {
      const now = Date.now()
      if (!typing || now - typed > 1000) {
        past.push({ g, start, end })
        if (past.length > 200) past.shift()
      }
      typed = typing ? now : 0
      future.length = 0
    }
    const likeAt = (from: number, to: number): Span | undefined =>
      spansOf(g).find((s) =>
        to > from || !from ? s.start <= from && s.end > from : s.start < from && s.end >= from,
      )
    function insert(text: string, from = start, to = end) {
      text = text.replace(/\r\n?/g, '\n').slice(0, most - g.content.length + to - from)
      if (!text && to === from) return
      remember(text.length === 1 && !/\s/.test(text) && from === to)
      g = replaceRange(g, from, to, text, likeAt(from, to))
      if (pending && text) g = styleRange(g, from, from + text.length, pending)
      pending = undefined
      start = end = from + text.length
      show()
    }
    function step(from: Step[], to: Step[]) {
      const last = from.pop()
      if (!last) return
      to.push({ g, start, end })
      ;({ g, start, end } = last)
      typed = 0
      show()
    }
    const keep = (tokens?: Record<string, string | undefined>) => {
      if (saved === g && !tokens) return
      const before = saved
      saved = g
      latest.current.save(before, g, tokens)
    }
    function apply(look: SpanLook, tokens?: Record<string, string>) {
      remember()
      const all = end <= start
      g = styleRange(g, all ? 0 : start, all ? g.content.length : end, look, tokens)
      show()
      keep()
      back()
    }
    function patch(
      change: (g: Graphic) => Graphic,
      tokens?: Record<string, string | undefined>,
    ) {
      remember()
      g = change(g)
      start = Math.min(start, g.content.length)
      end = Math.min(end, g.content.length)
      show()
      keep(tokens)
      back()
    }
    // A field that is done hands the keyboard back to the text.
    const back = () =>
      setTimeout(() => {
        const now = document.activeElement
        if (done || (now && now !== document.body)) return
        el.focus({ preventScroll: true })
        // A focus alone would leave the caret at the start.
        select()
      })
    const toggle = (key: 'weight' | 'italic' | 'underline' | 'strike') => {
      const look = { ...rangeLook(g, start, end), ...(start === end ? pending : {}) }
      const next: SpanLook =
        key === 'weight'
          ? { weight: (look.weight ?? 0) >= 600 ? 400 : 700 }
          : key === 'italic'
            ? { italic: !look.italic }
            : { decoration: look.decoration === key ? 'none' : key }
      if (end > start) return apply(next)
      pending = { ...pending, ...next }
    }
    function finish() {
      if (done) return
      done = true
      keep()
      latest.current.close()
    }
    // What a browser changed by itself, such as letters put together by an
    // input method, is read back from the page.
    const read = () => {
      const now = el.textContent || ''
      if (now === g.content) return
      const next = changed(g.content, now)
      insert(next.text, next.start, next.end)
    }

    const events = {
      beforeinput(e: InputEvent) {
        const kind = e.inputType
        if (kind === 'insertCompositionText' || composing) return
        e.preventDefault()
        selected()
        if (kind === 'historyUndo') return step(past, future)
        if (kind === 'historyRedo') return step(future, past)
        const range = e.getTargetRanges()[0]
        const from = range ? offsetOf(range.startContainer, range.startOffset) : start,
          to = range ? offsetOf(range.endContainer, range.endOffset) : end
        if (kind.startsWith('delete')) return insert('', from, to)
        if (kind === 'insertParagraph' || kind === 'insertLineBreak') return insert('\n')
        if (kind === 'insertFromDrop' || !kind.startsWith('insert')) return
        const text = e.data ?? e.dataTransfer?.getData('text/plain')
        if (text) insert(text, from, to)
      },
      input() {
        if (!composing) read()
      },
      compositionstart() {
        composing = true
      },
      compositionend() {
        composing = false
        read()
      },
      paste(e: ClipboardEvent) {
        e.preventDefault()
        e.stopPropagation()
        const text = e.clipboardData?.getData('text/plain')
        selected()
        if (text) insert(text)
      },
      drop(e: DragEvent) {
        e.preventDefault()
      },
      blur(e: FocusEvent) {
        const next = e.relatedTarget as Element | null
        if (inTools || next?.closest(tools)) return mark(true)
        finish()
      },
      focus() {
        inTools = false
        mark(false)
      },
      keydown(e: KeyboardEvent) {
        e.stopPropagation()
        if (e.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          return finish()
        }
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return
        selected()
        const key = e.key.toLowerCase()
        const style =
          key === 'x' && e.shiftKey
            ? ('strike' as const)
            : e.shiftKey
              ? undefined
              : ({ b: 'weight', i: 'italic', u: 'underline' } as const)[key]
        if (style) toggle(style)
        else if (key === 'z') step(...((e.shiftKey ? [future, past] : [past, future]) as [Step[], Step[]]))
        else if (key === 'y') step(future, past)
        else if (key === 'enter') finish()
        else return
        e.preventDefault()
      },
      pointerdown(e: PointerEvent) {
        e.stopPropagation()
      },
      dblclick(e: MouseEvent) {
        e.stopPropagation()
      },
    }
    // Buttons in the panel style the text without taking the focus from it.
    let inTools = false
    const press = (e: PointerEvent) => {
      const at = e.target as Element
      inTools = !!at.closest?.(tools)
      if (!inTools && !el.contains(at)) finish()
    }
    const hold = (e: MouseEvent) => {
      const at = e.target as Element
      if (at.closest?.(tools) && !at.closest('input,select,textarea,label')) e.preventDefault()
    }
    // The event for a moved caret comes a little late, so everything that uses
    // the caret reads it first.
    const selected = () => {
      const s = getSelection()
      if (!s?.rangeCount || !focused() || composing) return
      const range = s.getRangeAt(0)
      if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return
      const from = offsetOf(range.startContainer, range.startOffset),
        to = offsetOf(range.endContainer, range.endOffset)
      if (from === start && to === end) return
      start = from
      end = to
      pending = undefined
      typed = 0
      publish()
    }
    // Leaving a field without a change has to end up here as well.
    const left = (e: FocusEvent) => {
      if (!e.relatedTarget && (e.target as Element).closest?.(tools)) back()
    }
    draw()
    for (const [name, run] of Object.entries(events))
      el.addEventListener(name, run as EventListener)
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('mousedown', hold, true)
    document.addEventListener('selectionchange', selected)
    document.addEventListener('focusout', left)
    el.focus({ preventScroll: true })
    show()
    return () => {
      for (const [name, run] of Object.entries(events))
        el.removeEventListener(name, run as EventListener)
      document.removeEventListener('pointerdown', press, true)
      document.removeEventListener('mousedown', hold, true)
      document.removeEventListener('selectionchange', selected)
      document.removeEventListener('focusout', left)
      mark(false)
      setTextEditing(undefined)
    }
  }, [id])
  return (
    <div
      ref={box}
      className="live-text"
      role="textbox"
      aria-label="Text"
      aria-multiline="true"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
    />
  )
}
