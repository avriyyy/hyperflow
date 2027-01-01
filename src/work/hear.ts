import { useEffect, useRef, useState } from 'react'
import { read } from './pick-agent'

// Speaking instead of typing. The words come from the speech service of the browser, on this
// computer where it can do that, and stand in the message while they are being said.
type Result = { isFinal: boolean; 0: { transcript: string } }
type Ear = {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally?: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onspeechstart: (() => void) | null
  onspeechend: (() => void) | null
}
type Maker = { new (): Ear; available?(o: { langs: string[]; processLocally: boolean; quality: string }): Promise<string> }
const maker = () => {
  const w = window as { SpeechRecognition?: Maker; webkitSpeechRecognition?: Maker }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}
export const canHear = () => typeof window !== 'undefined' && !!maker()

const known = ['id-ID', 'en-US', 'en-GB', 'ms-MY', 'jv-ID', 'su-ID', 'ar-SA', 'de-DE', 'es-ES', 'fr-FR', 'hi-IN', 'it-IT', 'ja-JP', 'ko-KR', 'nl-NL', 'pl-PL', 'pt-BR', 'ru-RU', 'th-TH', 'tr-TR', 'uk-UA', 'vi-VN', 'zh-CN', 'zh-TW']
export function tongues() {
  const base = (v: string) => v.split('-')[0]
  // Those of the browser come first.
  const own = navigator.languages.flatMap((l) => (l.includes('-') ? l : (known.find((k) => base(k) === l) ?? []))),
    list = [...new Set([...own, ...known])]
  const names = new Intl.DisplayNames('en', { type: 'language' })
  return list.map((v) => ({ value: v, label: list.filter((o) => base(o) === base(v)).length > 1 ? names.of(v)! : names.of(base(v))! }))
}
const why: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it for this site and try again.',
  'service-not-allowed': 'This browser does not allow speech here.',
  'audio-capture': 'No microphone was found.',
  network: 'The speech service of this browser cannot be reached.',
  'language-not-supported': 'This browser does not know that language. Choose another one.',
}
// `put` gets the words since the last pause, and whether they still can change.
export function useHear(put: (words: string, sure: boolean) => void, failed: (why: string) => void) {
  const [on, set] = useState(false),
    [talking, talk] = useState(false),
    [lang, tongue] = useState(() => read<string>('tongue', ''))
  const ear = useRef<Ear>(undefined),
    latest = useRef({ put, failed })
  latest.current = { put, failed }
  function stop(keep = true) {
    const now = ear.current
    ear.current = undefined
    if (now) {
      // The last words may still come after it was told to stop.
      if (!keep) now.onresult = null
      now.onend = null
      now[keep ? 'stop' : 'abort']()
    }
    set(false)
    talk(false)
  }
  async function start(as = lang || tongues()[0].value) {
    const Make = maker()
    if (!Make) return
    stop(false)
    const e = new Make()
    ear.current = e
    Object.assign(e, { lang: as, continuous: true, interimResults: true })
    set(true)
    try {
      if ((await Make.available?.({ langs: [as], processLocally: true, quality: 'dictation' })) === 'available') e.processLocally = true
    } catch {
      // Older browsers only know their own service.
    }
    if (ear.current !== e) return
    // Browsers stop by themselves after a silence. Twice in a row without a word is enough.
    let silent = 0
    e.onresult = (v) => {
      silent = 0
      for (let i = v.resultIndex; i < v.results.length; i++) if (v.results[i].isFinal) latest.current.put(v.results[i][0].transcript, true)
      const open = [...Array(v.results.length - v.resultIndex).keys()].map((i) => v.results[v.resultIndex + i]).filter((r) => !r.isFinal)
      if (open.length) latest.current.put(open.map((r) => r[0].transcript).join(''), false)
    }
    e.onspeechstart = () => talk(true)
    e.onspeechend = () => talk(false)
    e.onerror = (v) => {
      if (!why[v.error] || ear.current !== e) return
      stop(false)
      latest.current.failed(why[v.error])
    }
    e.onend = () => {
      if (ear.current !== e) return
      if (++silent > 2) return stop()
      try {
        e.start()
      } catch {
        stop()
      }
    }
    try {
      e.start()
    } catch {
      stop(false)
    }
  }
  useEffect(() => () => stop(false), [])
  return {
    on,
    talking,
    lang: lang || (typeof navigator === 'undefined' ? 'en-US' : tongues()[0].value),
    start: () => void start(),
    stop,
    speak(v: string) {
      localStorage.setItem('work:tongue', JSON.stringify(v))
      tongue(v)
      if (on) void start(v)
    },
  }
}
