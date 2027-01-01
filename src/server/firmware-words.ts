import type { Trouble } from './firmware'

const missing = /^([\w./+-]+): No such file or directory/i
export const missingHeader = (text: string) => missing.exec(text)?.[1]

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1]
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + Number(a[i] !== b[j])))
    row = next
  }
  return row[b.length]
}

function words(text: string, source: string): [string, string?] {
  if (/ledcSetup|ledcAttachPin/.test(text))
    return ['This sketch uses an older ESP32 PWM call.', 'Use ledcAttach(pin, frequency, resolution), then call ledcWrite with the pin.']
  if (/timerBegin|timerAttachInterrupt|timerAlarmWrite|timerAlarmEnable|hw_timer/.test(text) &&
      /not declared|arguments|convert|too (?:few|many)|no matching/.test(text))
    return ['This timer call has a different form in ESP32 core 3.', 'Use timerBegin(frequency), timerAttachInterrupt(timer, callback), and timerAlarm(timer, ticks, repeat, 0).']
  if (/esp_now|espnow/.test(text) && /conver[st]|no matching|not declared/.test(text))
    return ['Check the callback signature for this version of ESP-NOW.', /send/.test(text)
      ? 'On ESP32 core 3.3, the send callback takes const wifi_tx_info_t* and esp_now_send_status_t.'
      : 'On ESP32 core 3, the receive callback takes const esp_now_recv_info_t*, const uint8_t*, and int.']
  if (/\bSerial1\b.*not declared/.test(text))
    return ['This board does not have a Serial1 port.', 'Use Serial for its main serial port, or pick a board with a second hardware serial port.']
  if (/\banalogWrite\b/.test(text) && /not declared|no matching|arguments/.test(text))
    return ['This board does not recognize this analogWrite call.', 'Check which pins and PWM calls your board supports, such as ledcWrite on ESP32.']
  if (/expected ['`];['`]/.test(text))
    return ['A statement needs a semicolon.', 'Look for a missing semicolon at the end of this statement or the line above.']
  if (/expected ['`]}['`]|expected declaration or statement at end/.test(text))
    return ['A block is missing its closing brace.', 'Match each opening brace with a closing brace, starting with the block above this line.']
  const entry = /undefined reference to ['`]?(setup|loop)(?:\(\))?\b/.exec(text)?.[1]
  if (entry) return [`The sketch needs a ${entry}() function.`, `Add a function named void ${entry}() with no parameters and put its code between braces.`]
  if (/assignment.*(?:truth value|condition)|using the result of an assignment as a condition/.test(text))
    return ['This condition assigns a value.', 'Use == to compare two values if that is what you meant.']
  if (/sketch too big|text section exceeds|overflowed by|will not fit in region|not enough memory|Sketch too large/i.test(text))
    return ['The sketch is too big for this board.', 'Use less memory or select a board with more room.']
  const header = missingHeader(text)
  if (header) return [`The compiler could not find ${header}.`, 'Check the header spelling or choose the Arduino library that supplies it.']
  if (/\bString\b/.test(text) && /char\s*\*/.test(text) && /convert|no matching|invalid/.test(text))
    return ['This call expects characters instead of an Arduino String.', 'Pass value.c_str() for a read-only char pointer, or copy to a character buffer if the call writes to it.']
  const unknown = /['`]([\w]+)['`] was not declared in this scope/.exec(text)?.[1]
  if (!unknown) return [text]
  const suggested = /did you mean ['`]([\w]+)['`]/.exec(text)?.[1]
  const candidates = new Set(['setup', 'loop', 'pinMode', 'digitalWrite', 'digitalRead', 'analogWrite', 'analogRead', 'Serial', ...(source.match(/\b[A-Za-z_]\w*/g) ?? [])])
  candidates.delete(unknown)
  const lower = unknown.toLowerCase()
  const scores = [...candidates].map((name) => ({ name, score: distance(lower, name.toLowerCase()) })).sort((a, b) => a.score - b.score)
  const close = suggested ?? (scores[0]?.score <= (unknown.length > 4 ? 2 : 1) ? scores[0].name : undefined)
  return [`The compiler does not recognize ${unknown} here.`, close
    ? `Did you mean ${close}? Capital letters matter in names.`
    : `Declare ${unknown} before you use it and check that it is in the same scope.`]
}

export function compilerTroubles(log: string, files: ReadonlyMap<string, string>, source: string): Trouble[] {
  const found: Trouble[] = []
  const seen = new Set<string>()
  const name = (file: string) => files.get(file.replace(/^.*[/\\]/, '')) ?? file
  for (const raw of log.replace(/\u001b\[[0-9;]*m/g, '').split(/[\r\n]+/)) {
    const located = /^(.+?):(\d+)(?::(\d+))?:\s*(fatal error|error|warning|note):\s*(.*)$/.exec(raw)
    if (located?.[4] === 'note') continue
    const linker = located ? null : /^(?:(.*?):\s*)?(undefined reference to .+|multiple definition of .+|.+will not fit in region.+|region .+ overflowed by .+|collect2: error: .+|(?:text section exceeds|sketch too big|not enough memory).*)$/i.exec(raw.trim())
    if (!located && !linker) continue
    const file = name(located?.[1] ?? linker?.[1] ?? 'main.ino')
    const line = Number(located?.[2] ?? 0)
    const column = Number(located?.[3] ?? 0)
    const level = located?.[4] === 'warning' ? 'warning' : 'error'
    const original = located?.[5] ?? linker![2]
    const key = JSON.stringify([file, line, column, level, original])
    if (seen.has(key)) continue
    seen.add(key)
    const [text, hint] = words(original, source)
    found.push({ file, line, column, level, text, ...(hint && { hint }), ...(text !== original && { from: original }) })
  }
  return found
}

// Some failures happen after GCC succeeded (partition generation, packaging).
// A preceding warning must never be the only message for a failed build.
export function buildFailure(log: string): Trouble {
  const lines = log.split(/[\r\n]+/).map(line => line.trim())
  const python = lines.find(line => /^(ModuleNotFoundError|ImportError|Fatal Python error):/.test(line))
  const reason = python ?? lines.find(line => /(?:error:|no space left|permission denied|not found|cannot execute|out of memory)/i.test(line) && !/warning:/i.test(line))
  return { file: '', line: 0, column: 0, level: 'error',
    text: reason?.slice(0, 500) || 'Arduino CLI could not build this sketch. See the build log for details.',
    ...(python && { hint: 'A Python tool failed while building the firmware. Check the Python environment used by the board tools.' }) }
}
