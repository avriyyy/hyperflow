import { finished, type AgentSignal } from '../../studio/model'
import type { FileKind } from '../model'
import type { Mood } from './flowy'

// What an agent does right now, in a word people know.
export const says: Record<Mood, string> = {
  think: 'Thinking',
  type: 'Typing',
  draw: 'Drawing',
  move: 'Moving',
  paint: 'Styling',
  read: 'Reading',
  look: 'Looking',
  sort: 'Sorting',
  calculate: 'Calculating',
  connect: 'Connecting',
  cut: 'Editing',
  wait: 'Waiting',
  ask: 'Has a question',
  done: 'Done',
  oops: 'Stopped',
  hello: 'Hello',
}
// These end by themselves, so no dots run behind them.
export const settled = (m: Mood) => m === 'ask' || m === 'done' || m === 'oops' || m === 'hello'
const maker: Record<FileKind, Mood> = { design: 'draw', slides: 'draw', doc: 'type', sheet: 'calculate', diagram: 'draw', motion: 'cut', circuit: 'draw' }
const signs: [RegExp, Mood][] = [
  [/^(Taking screenshot|Reviewing|Checking|Exporting)/, 'look'],
  [/^(Reading|Inspecting|Searching|Opening|Looking)/, 'read'],
  [/^(Planning|Connected)/, 'think'],
  [/\b(arrang|align|mov|reorder|sort)/i, 'move'],
  [/\b(colou?r|style|font|theme|token|format)/i, 'paint'],
  [/\b(connect|link|arrow)/i, 'connect'],
  [/\b(text|word|title|paragraph|sentence|writ|heading|comment)/i, 'type'],
]
// How long a step is told before it thinks again, and how long it thinks before nothing seems to come.
export const telling = 2600,
  thinking = 25_000,
  farewell = 2600,
  patience = 45_000
// A step begins with what is done, "Draw the order flow", so its first word goes before the rest.
const verbs: Record<string, Mood> = {}
for (const [mood, list] of Object.entries({
  draw: 'draw sketch build place insert design lay illustrate',
  type: 'write type rewrite describe explain translate shorten rephrase caption comment reply name rename title',
  move: 'move arrange align tidy order reorder sort distribute group space',
  paint: 'style color colour paint format restyle theme',
  connect: 'connect link wire join',
  calculate: 'calculate sum count total fill compute',
  read: 'read open find search',
  look: 'check look review compare',
  cut: 'cut trim split animate time',
}))
  for (const word of list.split(' ')) verbs[word] = mood as Mood
const verb = (words: string) => {
  const first = /^[a-z]+/i.exec(words)?.[0].toLowerCase() ?? ''
  const bare = first.replace(/ing$/, '')
  return verbs[first] ?? verbs[bare] ?? verbs[bare + 'e'] ?? (bare !== first ? verbs[bare.replace(/(.)\1$/, '$1')] : undefined)
}
export const moodFor = (words: string, kind: FileKind = 'doc') => verb(words) ?? signs.find(([sign]) => sign.test(words))?.[1] ?? maker[kind]
export function moodOf(a: Pick<AgentSignal, 'action' | 'at' | 'mood'>, kind: FileKind, now = Date.now()): Mood | undefined {
  const past = now - a.at
  if (a.mood === 'ask') return 'ask'
  if (a.mood === 'done' || a.mood === 'oops' || finished(a.action)) return past < farewell ? (a.mood ?? 'done') : undefined
  if (past > patience) return
  if (past > thinking) return 'wait'
  if (a.mood) return a.mood
  if (past > telling) return 'think'
  return moodFor(a.action, kind)
}
// When it changes by itself, so nobody has to look all the time.
export function untilMood(a: Pick<AgentSignal, 'at'>, now = Date.now()) {
  const past = now - a.at
  return [telling, thinking, patience].map((v) => v - past).find((v) => v > 0)
}

// What a sentence sounds like while it is being said, in the languages people here write.
const tones: [RegExp, Mood][] = [
  [/\?["')*]*$|\b(which one|would you|should I|do you want|mau (yang|kamu)|apakah)\b/i, 'ask'],
  [/\b(sorry|cannot|can['’]t|could ?n[o'’]t|unable|failed|error|unfortunately|missing|maaf|gagal|tidak bisa|nggak bisa|galat)\b/i, 'oops'],
  [/\b(done|finished|complete[d]?|ready|all set|selesai|beres|sudah (jadi|siap|kubuat))\b/i, 'done'],
  [/\b(hi|hello|welcome|great|glad|halo|hai|senang|bagus)\b/i, 'hello'],
  [/\b(check|look|see|verify|cek|lihat|periksa)/i, 'look'],
  [/\b(read|open|find|search|baca|buka|cari)/i, 'read'],
  [/\b(calculat|sum|total|number|count|hitung|jumlah|angka)/i, 'calculate'],
  [/\b(colou?r|style|font|theme|warna|gaya|tema)/i, 'paint'],
  [/\b(draw|shape|layout|design|sketch|gambar|desain|tata letak)/i, 'draw'],
  [/\b(arrang|align|move|order|sort|atur|susun|geser|urut)/i, 'sort'],
  [/\b(connect|link|relat|hubung|sambung)/i, 'connect'],
]
export function moodSaid(words: string, thinks: boolean): Mood {
  const at = words.trimEnd().split(/(?<=[.!?:])\s+|\n+/),
    // The last sentence that says something already.
    now = at.at(-1)!.length > 14 || at.length < 2 ? at.at(-1)! : at.at(-2)!
  const mood = tones.find(([tone]) => tone.test(now))?.[1]
  // A thought about a question or an end is still a thought, and an answer that names a tool is still typed.
  return thinks ? (mood && !settled(mood) ? mood : 'think') : mood && settled(mood) ? mood : 'type'
}
