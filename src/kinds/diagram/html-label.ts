import type { Run } from '../../work/kind'
import { escapeXml as esc } from '../../work/xml'

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', bull: '•', hellip: '…' }
export const unescape = (s: string) =>
  s.replace(/&(?:#(x[\da-f]+|\d+)|([a-z]+));/gi, (whole, number, name) => {
    if (!number) return entities[name.toLowerCase()] ?? whole
    const value = number[0].toLowerCase() === 'x' ? parseInt(number.slice(1), 16) : Number(number)
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : '�'
  })
export function hexColor(value?: string) {
  const s = value?.trim()
  if (!s) return
  if (/^#[\da-f]{6}([\da-f]{2})?$/i.test(s)) return s
  if (/^#[\da-f]{3}$/i.test(s)) return '#' + [...s.slice(1)].map((c) => c + c).join('')
  const rgb = s.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i)
  if (rgb) return '#' + rgb.slice(1).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')
  return ({ none: '#ffffff00', transparent: '#ffffff00', black: '#000000', white: '#ffffff', red: '#ff0000', blue: '#0000ff', green: '#008000', gray: '#808080', grey: '#808080', yellow: '#ffff00' } as Record<string, string>)[s.toLowerCase()]
}

const block = /^(div|p|li|ul|ol|tr|table|h[1-6])$/
const invisible = /^(script|style|iframe|object|embed|svg|math|template)$/
export function readLabel(source: string, base: Omit<Run, 'text'> = {}): Run[] {
  const stack: { tag: string; look: Omit<Run, 'text'>; skip: boolean; number?: number }[] = [{ tag: '', look: base, skip: false }]
  const runs: Run[] = []
  let last = ''
  function add(text: string) {
    if (!text || runs.length >= 2000) return
    const { look, skip } = stack.at(-1)!
    if (skip) return
    const key = JSON.stringify(look), prev = runs.at(-1)
    if (prev && last === key && prev.text.length + text.length <= 100000) prev.text += text
    else runs.push({ ...look, text: text.slice(0, 100000) })
    last = key
  }
  const line = () => {
    if (runs.length && !runs.at(-1)!.text.endsWith('\n')) add('\n')
  }
  for (const token of source.slice(0, 200000).matchAll(/<!--[^]*?-->|<\/?[a-z][\w-]*(?:\s+(?:"[^"]*"|'[^']*'|[^"'<>])*)?\s*\/?>|[^<]+|</gi)) {
    const raw = token[0], m = raw.match(/^<(\/?)([\w-]+)/)
    if (raw.startsWith('<!--')) continue
    if (!m) {
      add(unescape(raw.replace(/[\r\n\t ]+/g, ' ')))
      continue
    }
    const tag = m[2].toLowerCase()
    if (m[1]) {
      let i = stack.length - 1
      while (i > 0 && stack[i].tag !== tag) i--
      if (i >= 1) {
        if (block.test(tag)) line()
        stack.length = i
      }
      continue
    }
    if (tag === 'br') {
      add('\n')
      continue
    }
    if (tag === 'hr') {
      line()
      continue
    }
    if (block.test(tag)) line()
    if (/^(td|th)$/.test(tag) && runs.length && !runs.at(-1)!.text.endsWith('\n')) add('   ')
    if (tag === 'li') {
      let i = stack.length - 1
      while (i > 0 && stack[i].tag !== 'ol' && stack[i].tag !== 'ul') i--
      const list = stack[i]
      add(list?.number === undefined ? '• ' : list.number++ + '. ')
    }
    if (raw.endsWith('/>') || /^(img|input|meta|link|wbr|area|source)$/.test(tag)) continue
    if (stack.length === 64) throw Error('The diagram label is nested too deeply.')
    const previous = stack.at(-1)!, look = { ...previous.look }
    const attrs = Object.fromEntries([...raw.slice(m[0].length).matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
      .map((a) => [a[1].toLowerCase(), unescape(a[2] ?? a[3] ?? a[4])]))
    const css = Object.fromEntries((attrs.style ?? '').split(';').map((pair) => {
      const i = pair.indexOf(':')
      return [pair.slice(0, i).trim().toLowerCase(), pair.slice(i + 1).trim()]
    }))
    if (/^(b|strong|th)$/.test(tag) || /^(bold|[6-9]00)$/i.test(css['font-weight'])) look.bold = true
    if (/^(i|em)$/.test(tag) || css['font-style'] === 'italic') look.italic = true
    if (tag === 'u' || /underline/.test(css['text-decoration'])) look.underline = true
    if (/^(s|strike|del)$/.test(tag) || /line-through/.test(css['text-decoration'])) look.strike = true
    if (tag === 'sup' || tag === 'sub') look.up = tag === 'sup' ? 'super' : 'sub'
    if (tag === 'a' && /^(https?:|mailto:)/.test(attrs.href ?? '') && attrs.href.length <= 2000) {
      look.link = attrs.href
      look.underline = true
      look.color = '#0000ee'
    }
    const color = hexColor(css.color ?? attrs.color)
    if (color) look.color = color
    const mark = hexColor(css['background-color'])
    if (mark) look.mark = mark
    const font = css['font-family'] ?? attrs.face
    if (font) look.font = font.slice(0, 80)
    const fontSize = css['font-size']?.match(/^([\d.]+)(px|pt)?$/)
    const size = fontSize ? Number(fontSize[1]) * (fontSize[2] === 'pt' ? 4 / 3 : 1)
      : tag === 'font' ? [0, 10, 13, 16, 18, 24, 32, 48][Number(attrs.size)] : 0
    if (size && Number.isFinite(size)) look.size = Math.max(1, Math.min(2000, size))
    stack.push({ tag, look, skip: previous.skip || invisible.test(tag), ...(tag === 'ol' ? { number: 1 } : {}) })
  }
  while (runs.length) {
    const end = runs.at(-1)!
    end.text = end.text.trimEnd()
    if (end.text) break
    runs.pop()
  }
  return runs
}
export const writeLabel = (runs: Run[]) => runs.map((r) => {
  let text = esc(r.text).replace(/ {2,}/g, (spaces) => '&nbsp;'.repeat(spaces.length - 1) + ' ').replaceAll('\n', '<br/>')
  for (const [enabled, tag] of [[r.bold, 'b'], [r.italic, 'i'], [r.underline, 'u'], [r.strike, 's'], [r.up, r.up === 'super' ? 'sup' : 'sub']] as const)
    if (enabled) text = '<' + tag + '>' + text + '</' + tag + '>'
  const color = hexColor(r.color), mark = hexColor(r.mark)
  const style = [color && 'color:' + color, mark && 'background-color:' + mark, r.size && 'font-size:' + r.size + 'px', r.font && /^[\w ,'-]+$/.test(r.font) && 'font-family:' + r.font].filter(Boolean)
  if (style.length) text = '<span style="' + esc(style.join(';')) + '">' + text + '</span>'
  return r.link && /^(https?:|mailto:)/.test(r.link) ? '<a href="' + esc(r.link) + '">' + text + '</a>' : text
}).join('')
