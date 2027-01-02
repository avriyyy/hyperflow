import type { Table } from './kind'

// Programs as text in colors. Words are enough for that, no language is really read.
const words = (s: string) => `\\b(${s.replaceAll(' ', '|')})\\b`
const c = 'void int long float double bool char byte String const unsigned signed static struct class public private protected enum typedef template typename namespace using new delete auto uint\\w+ int\\d+_t size_t if else for while do return switch case default break continue true false nullptr this',
  script = 'const let var function return if else for while do switch case default break continue new delete typeof instanceof in of class extends super this import export from as async await try catch finally throw null undefined true false type interface enum implements readonly',
  block = '\\/\\/.*|\\/\\*[\\s\\S]*?\\*\\/',
  hash = '#.*',
  quotes = `"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'`
type Language = { ends: string; comment: string; string?: string; mark?: string; words: string; any?: true }
const languages: Language[] = [
  { ends: 'ino c cpp cc h hpp cs', comment: block, string: quotes + '|<[\\w./]+>(?=\\s*$)', mark: '^\\s*#\\w+', words: c + ' HIGH LOW INPUT OUTPUT INPUT_PULLUP' },
  { ends: 'py', comment: hash, string: `"""[\\s\\S]*?"""|'''[\\s\\S]*?'''|` + quotes, mark: '^\\s*@\\w+', words: 'def class return if elif else for while break continue pass import from as with try except finally raise in is not and or lambda yield global nonlocal assert async await del None True False self' },
  { ends: 'js jsx ts tsx mjs json', comment: block, string: quotes + '|`(?:\\\\.|[^`\\\\])*`', mark: '@\\w+', words: script },
  { ends: 'java kt swift go rs dart php', comment: block, string: quotes, mark: '@\\w+|#\\[.*?\\]|<\\?php|\\$\\w+', words: c + ' package import extends implements interface final abstract throws throw try catch finally func fun fn let mut var val match impl trait pub use mod type map chan go defer range nil null self super override echo function foreach' },
  { ends: 'sql', comment: '--.*|\\/\\*[\\s\\S]*?\\*\\/', string: quotes, words: 'select from where insert into values update set delete create table alter drop index view join left right inner outer on group by order having limit offset as and or not null is in like between distinct union all primary key foreign references default int integer varchar text date timestamp boolean case when then else end', any: true },
  { ends: 'sh bash zsh yml yaml toml ini env', comment: hash, string: quotes, mark: '\\$\\{?\\w+\\}?|^\\s*[\\w.-]+(?=\\s*[:=])', words: 'if then else elif fi for in do done while case esac function return export local echo cd sudo true false' },
  { ends: 'html xml svg vue', comment: '<!--[\\s\\S]*?-->', string: quotes, mark: '<\\/?[\\w-]+|\\/?>', words: 'class id href src style type name value alt rel content' },
  { ends: 'css scss', comment: '\\/\\*[\\s\\S]*?\\*\\/', string: quotes, mark: '@[\\w-]+|--[\\w-]+|#[\\da-fA-F]{3,8}\\b', words: 'display position color background width height margin padding border font grid flex none auto solid absolute relative fixed inherit' },
]
// The groups are comments, strings, marks, words and numbers.
export function pattern(name: string) {
  const label = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  const aliases = new Map([['arduino', 'ino'], ['c++', 'cpp'], ['python', 'py'], ['javascript', 'js'], ['typescript', 'ts'], ['rust', 'rs'], ['shell', 'sh']])
  const end = aliases.get(label) ?? label,
    l = languages.find((l) => l.ends.split(' ').includes(end)) ?? languages[0]
  return RegExp(`(${l.comment})|(${l.string ?? '$^'})|(${l.mark ?? '$^'})|${words(l.words)}|\\b(\\d[\\w.]*)\\b`, l.any ? 'gmi' : 'gm')
}
export const shades = ['#6d6a78', '#1f7a43', '#9b2f86', '#2a5fb8', '#a4520f']
export const tidy = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').trimEnd()
export function program(name: string, source: string): Table {
  // Keep source indentation and spaces in strings. A terminating newline
  // does not create an additional numbered row in a printed listing.
  const text = source.replace(/\r\n?/g, '\n').replace(/\n$/, ''),
    code: NonNullable<Table['code']> = []
  let at = 0
  for (const m of text.matchAll(pattern(name))) {
    if (m.index > at) code.push({ text: text.slice(at, m.index) })
    code.push({ text: m[0], color: shades[m.slice(1).findIndex((v) => v !== undefined)] })
    at = m.index + m[0].length
  }
  if (at < text.length) code.push({ text: text.slice(at) })
  return { title: name, head: [], rows: [], code }
}
