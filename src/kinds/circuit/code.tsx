import { useEffect, useMemo, useRef, useState } from 'react'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  snippetCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
} from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab, temporarilySetTabFocusMode } from '@codemirror/commands'
import { cpp } from '@codemirror/lang-cpp'
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, indentUnit, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { forceLinting, lintGutter, linter, type Diagnostic } from '@codemirror/lint'
import { search, searchKeymap } from '@codemirror/search'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { Plus, X } from 'lucide-react'
import type { WorkFile } from '../../work/file'
import { inOrder, newId, slot, type Item } from '../../work/model'
import { Button, Dialog, toast } from '../../work/parts'
import { keepView, viewOf } from '../../work/spot'
import { nameOf } from './check'
import { starter } from './model'
import { bench } from './net'
import { partOf } from './parts/index'
import { boardIoMap, indexPins, pinTroubles, pinsOf, type Mark } from './pins'
import type { Code } from './schema'
import './code.css'

export type { Mark }

const externalSync = Annotation.define<boolean>()

const cppHighlight = HighlightStyle.define([
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--cc-comment)' },
  { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword, tags.modifier, tags.operatorKeyword], color: 'var(--cc-keyword)' },
  { tag: [tags.typeName, tags.standard(tags.typeName), tags.className], color: 'var(--cc-type)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--cc-func)' },
  { tag: [tags.string, tags.character, tags.special(tags.string)], color: 'var(--cc-string)' },
  { tag: [tags.number, tags.integer, tags.float], color: 'var(--cc-number)' },
  { tag: [tags.processingInstruction, tags.meta, tags.macroName], color: 'var(--cc-macro)' },
  { tag: [tags.bool, tags.null, tags.atom], color: 'var(--cc-constant)' },
  { tag: [tags.operator, tags.punctuation, tags.bracket], color: 'var(--cc-operator)' },
])

const editorTheme = EditorView.theme({
  '&': { height: '100%', background: 'var(--w-panel)', color: 'var(--w-text)' },
  '.cm-scroller': { fontFamily: 'ui-monospace, monospace', fontSize: '13px', lineHeight: '1.58', overflow: 'auto', overscrollBehavior: 'contain' },
  '.cm-content': { padding: '12px 0 72px', caretColor: 'var(--w-text)' },
  '.cm-line': { padding: '0 16px 0 10px' },
  '.cm-gutters': { background: 'var(--w-panel)', color: 'var(--w-muted)', borderRight: '1px solid var(--w-line)', userSelect: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 12px', minWidth: '38px' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 4px', cursor: 'pointer' },
  '.cm-activeLine': { background: 'var(--cc-active)' },
  '.cm-activeLineGutter': { background: 'var(--cc-active)', color: 'var(--w-text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--w-text)', borderLeftWidth: '1.5px' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { background: 'var(--cc-select)' },
  '.cm-matchingBracket': { background: 'var(--w-press)', outline: '1px solid var(--w-edge)', borderRadius: '2px' },
})

const fn = (label: string, detail: string, info: string, zeroArg = false): Completion => ({
  label,
  type: 'function',
  detail,
  info,
  apply: zeroArg ? label + '()' : label + '(',
})
const con = (label: string, info: string): Completion => ({ label, type: 'constant', info })
const typ = (label: string, info: string): Completion => ({ label, type: 'type', info })
const meth = (label: string, detail: string, info: string, zeroArg = false): Completion => ({
  label,
  type: 'method',
  detail,
  info,
  apply: zeroArg ? label + '()' : label + '(',
})

// Arduino API, constants, Serial, Wire, SPI, WiFi and snippets (~120 entries).
const arduinoItems: Completion[] = [
  // Digital, analog and advanced I/O
  fn('pinMode', '(pin, mode)', 'Configures a pin as INPUT, INPUT_PULLUP, or OUTPUT.'),
  fn('digitalWrite', '(pin, value)', 'Writes HIGH or LOW to a digital output pin.'),
  fn('digitalRead', '(pin)', 'Reads HIGH or LOW from a digital pin.'),
  fn('analogRead', '(pin)', 'Reads an analog voltage on an ADC pin.'),
  fn('analogWrite', '(pin, value)', 'Writes a PWM duty cycle or DAC value to a pin.'),
  fn('analogReadResolution', '(bits)', 'Sets the resolution in bits returned by analogRead.'),
  fn('analogReference', '(type)', 'Configures the reference voltage used for analog input.'),
  fn('tone', '(pin, frequency, duration?)', 'Generates a square wave of the given frequency on a pin.'),
  fn('noTone', '(pin)', 'Stops the tone generated on a pin.'),
  fn('pulseIn', '(pin, value, timeout?)', 'Measures the length of a pulse in microseconds.'),
  fn('pulseInLong', '(pin, value, timeout?)', 'Measures a long pulse in microseconds using micros.'),
  fn('shiftOut', '(dataPin, clockPin, bitOrder, val)', 'Shifts out a byte of data one bit at a time.'),
  fn('shiftIn', '(dataPin, clockPin, bitOrder)', 'Shifts in a byte of data one bit at a time.'),

  // Time and interrupts
  fn('millis', '()', 'Returns milliseconds since the board started.', true),
  fn('micros', '()', 'Returns microseconds since the board started.', true),
  fn('delay', '(ms)', 'Pauses the program for the given number of milliseconds.'),
  fn('delayMicroseconds', '(us)', 'Pauses the program for the given number of microseconds.'),
  fn('attachInterrupt', '(interrupt, ISR, mode)', 'Registers a function to run on a pin interrupt.'),
  fn('detachInterrupt', '(interrupt)', 'Turns off an interrupt handler.'),
  fn('digitalPinToInterrupt', '(pin)', 'Converts a pin number to its interrupt number.'),
  fn('interrupts', '()', 'Re-enables interrupts after noInterrupts.', true),
  fn('noInterrupts', '()', 'Disables interrupts for time-critical sections.', true),

  // Math, bits, random and characters
  fn('min', '(a, b)', 'Returns the smaller of two numbers.'),
  fn('max', '(a, b)', 'Returns the larger of two numbers.'),
  fn('abs', '(x)', 'Returns the absolute value of a number.'),
  fn('constrain', '(x, a, b)', 'Constrains a number to stay between a and b.'),
  fn('map', '(value, fromLow, fromHigh, toLow, toHigh)', 'Re-maps a number from one range to another.'),
  fn('pow', '(base, exponent)', 'Calculates the value of a number raised to a power.'),
  fn('sq', '(x)', 'Calculates the square of a number.'),
  fn('sqrt', '(x)', 'Calculates the square root of a number.'),
  fn('sin', '(rad)', 'Calculates the sine of an angle in radians.'),
  fn('cos', '(rad)', 'Calculates the cosine of an angle in radians.'),
  fn('tan', '(rad)', 'Calculates the tangent of an angle in radians.'),
  fn('random', '(min?, max)', 'Generates a pseudo-random integer.'),
  fn('randomSeed', '(seed)', 'Initializes the pseudo-random number generator.'),
  fn('bit', '(n)', 'Computes the value of the specified bit (1 << n).'),
  fn('bitRead', '(x, n)', 'Reads bit n of a number.'),
  fn('bitSet', '(x, n)', 'Sets bit n of a numeric variable to 1.'),
  fn('bitClear', '(x, n)', 'Clears bit n of a numeric variable to 0.'),
  fn('bitWrite', '(x, n, b)', 'Writes a 0 or 1 to bit n of a numeric variable.'),
  fn('lowByte', '(x)', 'Extracts the lowest byte of a variable.'),
  fn('highByte', '(x)', 'Extracts the high byte of a word.'),
  fn('isAlpha', '(c)', 'Checks whether a character is a letter.'),
  fn('isDigit', '(c)', 'Checks whether a character is a decimal digit.'),
  fn('isWhitespace', '(c)', 'Checks whether a character is whitespace.'),

  // Constants and types
  con('HIGH', 'Digital logic high (supply voltage).'),
  con('LOW', 'Digital logic low (0 V).'),
  con('INPUT', 'Pin mode for reading digital signals.'),
  con('OUTPUT', 'Pin mode for driving digital signals.'),
  con('INPUT_PULLUP', 'Pin mode with internal pull-up resistor enabled.'),
  con('INPUT_PULLDOWN', 'Pin mode with internal pull-down resistor enabled.'),
  con('LED_BUILTIN', 'Pin number of the onboard LED.'),
  con('RISING', 'Interrupt trigger when pin goes from LOW to HIGH.'),
  con('FALLING', 'Interrupt trigger when pin goes from HIGH to LOW.'),
  con('CHANGE', 'Interrupt trigger whenever the pin value changes.'),
  con('MSBFIRST', 'Shift data most significant bit first.'),
  con('LSBFIRST', 'Shift data least significant bit first.'),
  con('DEC', 'Format printed numbers as base 10.'),
  con('HEX', 'Format printed numbers as base 16.'),
  con('OCT', 'Format printed numbers as base 8.'),
  con('BIN', 'Format printed numbers as base 2.'),
  con('PI', 'Mathematical constant pi (3.14159…).'),
  con('HALF_PI', 'Mathematical constant pi / 2.'),
  con('TWO_PI', 'Mathematical constant 2 * pi.'),
  con('DEG_TO_RAD', 'Multiplier to convert degrees to radians.'),
  con('RAD_TO_DEG', 'Multiplier to convert radians to degrees.'),
  con('WL_CONNECTED', 'WiFi status when connected to an access point.'),
  con('WIFI_STA', 'WiFi station mode (connects to a router).'),
  con('WIFI_AP', 'WiFi access point mode.'),
  con('WIFI_AP_STA', 'Combined access point and station mode.'),
  typ('byte', 'Unsigned 8-bit integer (0 to 255).'),
  typ('word', 'Unsigned 16-bit integer.'),
  typ('String', 'Arduino text string object.'),
  typ('uint8_t', 'Unsigned 8-bit integer.'),
  typ('uint16_t', 'Unsigned 16-bit integer.'),
  typ('uint32_t', 'Unsigned 32-bit integer.'),
  typ('int16_t', 'Signed 16-bit integer.'),
  typ('int32_t', 'Signed 32-bit integer.'),

  // Serial
  meth('Serial.begin', '(baud)', 'Starts serial communication at the given baud rate.'),
  meth('Serial.end', '()', 'Disables serial communication and releases TX/RX pins.', true),
  meth('Serial.available', '()', 'Returns the number of bytes ready to read.', true),
  meth('Serial.read', '()', 'Reads the next incoming byte, or -1 if none.', true),
  meth('Serial.readString', '()', 'Reads incoming serial characters into a String.', true),
  meth('Serial.readStringUntil', '(terminator)', 'Reads serial characters up to a terminator character.'),
  meth('Serial.peek', '()', 'Reads the next byte without removing it from the buffer.', true),
  meth('Serial.parseInt', '()', 'Reads the next valid integer from serial input.', true),
  meth('Serial.parseFloat', '()', 'Reads the next valid floating-point number.', true),
  meth('Serial.print', '(val, format?)', 'Prints text or a number to the serial port.'),
  meth('Serial.println', '(val?, format?)', 'Prints a value followed by a newline.'),
  meth('Serial.printf', '(fmt, ...)', 'Prints formatted text to the serial port.'),
  meth('Serial.write', '(val)', 'Writes raw bytes to the serial port.'),
  meth('Serial.flush', '()', 'Waits for outgoing serial data to finish sending.', true),
  meth('Serial.setTimeout', '(ms)', 'Sets the maximum wait time for serial reads.'),

  // Wire (I2C)
  meth('Wire.begin', '(sda?, scl?)', 'Joins the I2C bus as controller or peripheral.', true),
  meth('Wire.end', '()', 'Closes the I2C bus and releases its pins.', true),
  meth('Wire.beginTransmission', '(address)', 'Begins an I2C write to a 7-bit device address.'),
  meth('Wire.endTransmission', '(stop?)', 'Ends the transmission and sends queued bytes.', true),
  meth('Wire.write', '(data)', 'Queues bytes for sending to an I2C device.'),
  meth('Wire.requestFrom', '(address, quantity, stop?)', 'Requests bytes from an I2C peripheral.'),
  meth('Wire.available', '()', 'Returns the number of bytes available to read.', true),
  meth('Wire.read', '()', 'Reads a byte received from an I2C device.', true),
  meth('Wire.setClock', '(hz)', 'Sets the I2C clock frequency in hertz.'),
  meth('Wire.onReceive', '(handler)', 'Registers a callback when I2C data arrives.'),
  meth('Wire.onRequest', '(handler)', 'Registers a callback when an I2C read is requested.'),

  // SPI
  meth('SPI.begin', '()', 'Initializes the SPI bus.', true),
  meth('SPI.end', '()', 'Disables the SPI bus.', true),
  meth('SPI.beginTransaction', '(settings)', 'Starts an SPI transaction with clock and mode settings.'),
  meth('SPI.endTransaction', '()', 'Ends the current SPI transaction.', true),
  meth('SPI.transfer', '(val)', 'Sends and receives one byte over SPI.'),

  // WiFi
  meth('WiFi.mode', '(mode)', 'Sets WiFi mode to WIFI_STA, WIFI_AP, or WIFI_AP_STA.'),
  meth('WiFi.begin', '(ssid, password?)', 'Connects to a WiFi network.'),
  meth('WiFi.disconnect', '(wifioff?)', 'Disconnects from the current WiFi network.', true),
  meth('WiFi.status', '()', 'Returns the current WiFi connection status.', true),
  meth('WiFi.localIP', '()', 'Returns the local IP address assigned to the board.', true),
  meth('WiFi.macAddress', '()', 'Returns the MAC address of the WiFi interface.', true),
  meth('WiFi.RSSI', '()', 'Returns the received signal strength in dBm.', true),
  meth('WiFi.SSID', '()', 'Returns the name of the connected WiFi network.', true),
  meth('WiFi.softAP', '(ssid, password?)', 'Starts a software-enabled WiFi access point.'),
  meth('WiFi.softAPIP', '()', 'Returns the IP address of the soft AP interface.', true),
  meth('WiFi.scanNetworks', '()', 'Scans for nearby WiFi networks and returns the count.', true),
  meth('WiFi.reconnect', '()', 'Reconnects to the previously configured network.', true),
  meth('WiFi.hostname', '(name)', 'Sets the DHCP hostname of the device.'),

  // Snippets
  snippetCompletion('void setup() {\n  ${}\n}', { label: 'setup', type: 'keyword', detail: 'snippet', info: 'Arduino setup() function, runs once at start.' }),
  snippetCompletion('void loop() {\n  ${}\n}', { label: 'loop', type: 'keyword', detail: 'snippet', info: 'Arduino loop() function, runs repeatedly.' }),
  snippetCompletion('for (int ${i} = 0; ${i} < ${10}; ${i}++) {\n  ${}\n}', { label: 'for', type: 'keyword', detail: 'snippet', info: 'For loop with counter.' }),
  snippetCompletion('if (${condition}) {\n  ${}\n}', { label: 'if', type: 'keyword', detail: 'snippet', info: 'Conditional branch.' }),
  snippetCompletion('static unsigned long last = 0;\nif (millis() - last >= ${1000}) {\n  last = millis();\n  ${}\n}', {
    label: 'millis timer',
    type: 'keyword',
    detail: 'snippet',
    info: 'Non-blocking periodic timer using millis().',
  }),
]

const espLedcItems: Completion[] = [
  fn('ledcAttach', '(pin, freq, resolution)', 'ESP32 core 3: attaches a pin to LEDC PWM.'),
  fn('ledcAttachChannel', '(pin, freq, resolution, channel)', 'ESP32 core 3: attaches a pin to a specific LEDC channel.'),
  fn('ledcWrite', '(pin, duty)', 'Sets the LEDC PWM duty cycle on a pin or channel.'),
  fn('ledcWriteTone', '(pin, freq)', 'Outputs a 50% duty square wave tone via LEDC.'),
  fn('ledcWriteNote', '(pin, note, octave)', 'Outputs a musical note via LEDC.'),
  fn('ledcRead', '(pin)', 'Reads the current LEDC duty cycle.'),
  fn('ledcReadFreq', '(pin)', 'Reads the configured LEDC frequency in Hz.'),
  fn('ledcDetach', '(pin)', 'Detaches a pin from LEDC PWM.'),
  fn('ledcFade', '(pin, startDuty, targetDuty, ms)', 'Hardware-fades LEDC PWM duty over time.'),
  fn('ledcSetup', '(channel, freq, resolution)', 'ESP32 core 2: configures an LEDC PWM channel.'),
  fn('ledcAttachPin', '(pin, channel)', 'ESP32 core 2: binds a pin to an LEDC channel.'),
]

const validName = /^[\w.-]+$/
const pinCallTrigger = /\b(?:pinMode|digitalWrite|digitalRead|analogRead|analogWrite)\s*\(\s*([A-Za-z0-9_]*)$/
const defineTrigger = /^[ \t]*#\s*define\s+[A-Za-z_]\w*[ \t]+([A-Za-z0-9_]*)$/
const dottedTrigger = /(?:Serial\d?|Wire|WiFi|SPI)\.\w*$/

type BoardInfo = { id: string; name: string; esp: boolean }
type CodeMeta = { id: string; name: string; for: string; at: string }

function readStructure(file: WorkFile) {
  const b = bench(file.items)
  const boards: BoardInfo[] = [...file.items.values()]
    .filter((i) => i.type === 'part' && !!partOf.get(String(i.part))?.chip)
    .sort(inOrder)
    .map((i) => ({
      id: i.id,
      name: nameOf(b, i.id),
      esp: partOf.get(String(i.part))?.chip?.runs === 'esp',
    }))
  const codes: CodeMeta[] = [...file.items.values()]
    .filter((i): i is Code => i.type === 'code')
    .sort(inOrder)
    .map((c) => ({ id: c.id, name: c.name, for: c.for, at: c.at }))
  const key = boards.map((v) => `${v.id}:${v.name}:${v.esp}`).join('|') + '||' + codes.map((c) => `${c.id}:${c.name}:${c.for}:${c.at}`).join('|')
  return { boards, codes, key }
}

function useStructure(file: WorkFile) {
  const [state, setState] = useState(() => readStructure(file))
  useEffect(() => {
    setState(readStructure(file))
    return file.on('*', () => {
      const next = readStructure(file)
      setState((prev) => (prev.key === next.key ? prev : next))
    })
  }, [file])
  return state
}

function minimalChange(prev: string, next: string) {
  let from = 0
  const min = Math.min(prev.length, next.length)
  while (from < min && prev.charCodeAt(from) === next.charCodeAt(from)) from++
  let prevEnd = prev.length
  let nextEnd = next.length
  while (prevEnd > from && nextEnd > from && prev.charCodeAt(prevEnd - 1) === next.charCodeAt(nextEnd - 1)) {
    prevEnd--
    nextEnd--
  }
  return { from, to: prevEnd, insert: next.slice(from, nextEnd) }
}

function insideCommentOrString(state: EditorState, pos: number) {
  const name = syntaxTree(state).resolveInner(pos, -1).name
  return /Comment|String|Char/.test(name)
}

function formatDiagnostic(m: Mark): Node {
  const box = document.createElement('div')
  box.className = 'circuit-lint-tip'
  const text = document.createElement('div')
  text.className = 'circuit-lint-text'
  text.textContent = m.text
  box.appendChild(text)
  if (m.hint) {
    const hint = document.createElement('div')
    hint.className = 'circuit-lint-hint'
    hint.textContent = m.hint
    box.appendChild(hint)
  }
  return box
}

export default function CodeView(props: {
  file: WorkFile
  // Troubles of the last build, by the id of the board.
  marks: Map<string, Mark[]>
  // The person put the cursor on a pin: light its wire on the drawing.
  pin?: (end: string | undefined) => void
  // Where to put the cursor, as from a message of the compiler.
  spot?: { board: string; file: string; line: number }
}) {
  const { file } = props
  const { boards, codes } = useStructure(file)
  const savedSpot = useMemo(() => viewOf<{ board?: string; file?: string }>(file.id, 'code'), [file.id])

  const [pickedBoard, setPickedBoard] = useState<string | undefined>(() => savedSpot?.board)
  const activeBoard = boards.find((b) => b.id === pickedBoard) ?? boards[0]
  const boardId = activeBoard?.id

  const boardFiles = useMemo(() => codes.filter((c) => c.for === boardId), [codes, boardId])
  const [pickedFile, setPickedFile] = useState<string | undefined>(() => savedSpot?.file)
  const activeCode = boardFiles.find((c) => c.id === pickedFile) ?? boardFiles[0]
  const activeId = activeCode?.id

  const [renaming, setRenaming] = useState<string>()
  const [askRemove, setAskRemove] = useState<CodeMeta>()
  const [askNew, setAskNew] = useState(false)
  const [newName, setNewName] = useState('')
  const [newError, setNewError] = useState('')

  const cmHost = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView>(undefined)
  const statesRef = useRef(new Map<string, EditorState>())
  const readOnlyComp = useRef(new Compartment())
  const ariaComp = useRef(new Compartment())
  const saveTimer = useRef(0)
  const pinTimer = useRef(0)
  const activeIdRef = useRef<string | undefined>(undefined)
  const lastPinRef = useRef<string | undefined>(undefined)
  const pinIndexRef = useRef<{ doc: EditorState['doc']; index: ReturnType<typeof indexPins> } | undefined>(undefined)
  const propsRef = useRef(props)
  propsRef.current = props
  const boardRef = useRef(activeBoard)
  boardRef.current = activeBoard
  const codeRef = useRef(activeCode)
  codeRef.current = activeCode
  const boardFilesRef = useRef(boardFiles)
  boardFilesRef.current = boardFiles

  const setPin = (end: string | undefined) => {
    if (lastPinRef.current === end) return
    lastPinRef.current = end
    propsRef.current.pin?.(end)
  }

  const flushNow = () => {
    clearTimeout(saveTimer.current)
    saveTimer.current = 0
    const id = activeIdRef.current
    const view = viewRef.current
    if (!id || !view || file.readOnly) return
    const item = file.get(id)
    if (!item || item.type !== 'code') return
    const text = view.state.doc.toString()
    if (item.text !== text) file.edit([{ id, set: { text } }], 'Changed the program', 'code-' + id)
  }

  // Remember which board and file were open.
  useEffect(() => {
    if (boardId) keepView(file.id, { board: boardId, file: activeId }, 'code')
  }, [file.id, boardId, activeId])

  // Drop stale cached EditorStates when code items are deleted.
  useEffect(() => {
    const live = new Set(codes.map((c) => c.id))
    for (const id of statesRef.current.keys()) if (!live.has(id)) statesRef.current.delete(id)
  }, [codes])

  // Build CodeMirror extensions once, reading latest refs for completions, linting and cursor pins.
  const baseExtensions = useMemo(() => {
    const complete = (context: CompletionContext) => {
      if (insideCommentOrString(context.state, context.pos)) return null
      const line = context.state.doc.lineAt(context.pos)
      const before = line.text.slice(0, context.pos - line.from)

      const pinCall = pinCallTrigger.exec(before) ?? defineTrigger.exec(before)
      if (pinCall) {
        const bId = boardRef.current?.id
        if (!bId) return null
        const wired = pinsOf(file.items, bId)
        const wiredSet = new Set(wired.map((w) => w.io))
        const options: Completion[] = wired.map((w) => ({
          label: w.io,
          detail: w.to.length ? w.to.join(', ') : w.pin,
          type: 'constant',
          boost: 99,
          info: `${w.pin}${w.to.length ? ' — ' + w.to.join(', ') : ''}`,
        }))
        if (!defineTrigger.test(before)) {
          const bPart = partOf.get(String(file.get(bId)?.part ?? ''))
          const seenIo = new Set(wiredSet)
          for (const [pin, v] of Object.entries(bPart?.pins ?? {})) {
            if (!v.io || seenIo.has(v.io)) continue
            seenIo.add(v.io)
            options.push({
              label: v.io,
              detail: pin,
              type: 'constant',
              boost: 10,
              ...(v.care && { info: v.care }),
            })
          }
        }
        return { from: context.pos - pinCall[1].length, options, validFor: /^[A-Za-z0-9_]*$/ }
      }

      const dotted = dottedTrigger.exec(before)
      if (dotted) {
        return {
          from: context.pos - dotted[0].length,
          options: arduinoItems.filter((c) => c.label.includes('.')),
          validFor: /^(?:Serial\d?|Wire|WiFi|SPI)\.\w*$/,
        }
      }

      const word = context.matchBefore(/[A-Za-z_]\w*/)
      if (!word || (word.from === word.to && !context.explicit)) return null
      const esp = !!boardRef.current?.esp
      return {
        from: word.from,
        options: esp ? [...arduinoItems, ...espLedcItems] : arduinoItems,
        validFor: /^[A-Za-z_]\w*$/,
      }
    }

    const runLint = (view: EditorView): Diagnostic[] => {
      const bId = boardRef.current?.id
      const code = codeRef.current
      if (!bId || !code) return []
      const liveText = view.state.doc.toString()
      const currentFiles = boardFilesRef.current.map((f) => ({
        name: f.name,
        text: f.id === code.id ? liveText : String(file.get(f.id)?.text ?? ''),
      }))
      const troubles = pinTroubles(file.items, bId, currentFiles).filter((m) => m.file === code.name)
      const buildMarks = (propsRef.current.marks.get(bId) ?? []).filter(
        (m) => m.file === code.name || m.file.endsWith('/' + code.name) || (code.name === 'main.ino' && m.file.endsWith('.ino') && !boardFilesRef.current.some((f) => f.name === m.file)),
      )

      const merged: Mark[] = [...buildMarks]
      for (const t of troubles) {
        if (!merged.some((m) => m.line === t.line && m.text === t.text)) merged.push(t)
      }

      const doc = view.state.doc
      return merged.map((m) => {
        const line = doc.line(Math.min(doc.lines, Math.max(1, m.line)))
        const col = Math.max(0, Math.min(line.length, (m.column || 1) - 1))
        const from = line.from + col
        let to = from
        const rest = line.text.slice(col)
        const tok = /^\w+/.exec(rest)
        if (tok) to = from + tok[0].length
        else if (from < line.to) to = from + 1
        return {
          from,
          to,
          severity: m.level,
          message: m.hint ? `${m.text}\n${m.hint}` : m.text,
          renderMessage: () => formatDiagnostic(m),
        }
      })
    }

    const filteredSearch = searchKeymap.filter((b) => !/^F\d+$/.test(b.key ?? ''))

    return [
      lineNumbers(),
      foldGutter(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      bracketMatching(),
      closeBrackets(),
      history(),
      indentUnit.of('  '),
      EditorState.tabSize.of(2),
      cpp(),
      syntaxHighlighting(cppHighlight),
      editorTheme,
      search({ top: true }),
      lintGutter(),
      linter(runLint, { delay: 250 }),
      autocompletion({ override: [complete], activateOnTyping: true }),
      keymap.of([
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...filteredSearch,
        ...foldKeymap,
        ...historyKeymap,
        ...defaultKeymap,
        { key: 'Escape', run: temporarilySetTabFocusMode },
        indentWithTab,
      ]),
      EditorView.domEventHandlers({
        blur: () => {
          flushNow()
          setPin(undefined)
        },
      }),
      EditorView.updateListener.of((update) => {
        const updatePin = () => {
          const bId = boardRef.current?.id
          if (!bId || !update.view.hasFocus) return setPin(undefined)
          if (!pinIndexRef.current || pinIndexRef.current.doc !== update.state.doc) {
            pinIndexRef.current = { doc: update.state.doc, index: indexPins(update.state.doc.toString()) }
          }
          const ioMap = boardIoMap(file.items, bId)
          const io = pinIndexRef.current.index.at(update.state.selection.main.head, new Set(ioMap.keys()))
          const pin = io ? ioMap.get(io) : undefined
          setPin(pin ? `${bId}.${pin}` : undefined)
        }
        if (update.docChanged) {
          pinIndexRef.current = undefined
          clearTimeout(pinTimer.current)
          pinTimer.current = window.setTimeout(updatePin, 250)
          const isExternal = update.transactions.some((tr) => tr.annotation(externalSync))
          if (!isExternal && !file.readOnly) {
            saveTimer.current ||= window.setTimeout(flushNow, 400)
            const head = update.state.selection.main.head
            const line = update.state.doc.lineAt(head)
            const before = line.text.slice(0, head - line.from)
            if (/\b(?:pinMode|digitalWrite|digitalRead|analogRead|analogWrite)\s*\($/.test(before) || /^[ \t]*#\s*define\s+[A-Za-z_]\w*[ \t]+$/.test(before)) {
              queueMicrotask(() => startCompletion(update.view))
            }
          }
        } else if (update.selectionSet && update.view.hasFocus) {
          clearTimeout(pinTimer.current)
          updatePin()
        }
      }),
    ]
  }, [file])

  const makeState = (text: string, name: string) =>
    EditorState.create({
      doc: text,
      extensions: [
        ...baseExtensions,
        readOnlyComp.current.of([EditorState.readOnly.of(file.readOnly), EditorView.editable.of(true)]),
        ariaComp.current.of(EditorView.contentAttributes.of({ 'aria-label': name + ' editor' })),
      ],
    })

  // Mount and switch EditorStates when the active file changes, flushing the previous file first.
  useEffect(() => {
    const host = cmHost.current
    if (!host || !activeId || !activeCode) {
      flushNow()
      activeIdRef.current = undefined
      setPin(undefined)
      if (viewRef.current) {
        viewRef.current.destroy()
        viewRef.current = undefined
      }
      return
    }

    if (activeIdRef.current && activeIdRef.current !== activeId) {
      flushNow()
      if (viewRef.current) statesRef.current.set(activeIdRef.current, viewRef.current.state)
    }

    const item = file.get(activeId)
    const text = typeof item?.text === 'string' ? item.text : ''
    let nextState = statesRef.current.get(activeId)
    if (nextState) {
      const prev = nextState.doc.toString()
      if (prev !== text) {
        nextState = nextState.update({
          changes: minimalChange(prev, text),
          annotations: [externalSync.of(true), Transaction.addToHistory.of(false)],
        }).state
      }
    } else {
      nextState = makeState(text, activeCode.name)
    }

    activeIdRef.current = activeId
    pinIndexRef.current = undefined
    if (!viewRef.current) {
      viewRef.current = new EditorView({ state: nextState, parent: host })
    } else {
      viewRef.current.setState(nextState)
      viewRef.current.dispatch({
        effects: [
          readOnlyComp.current.reconfigure([EditorState.readOnly.of(file.readOnly), EditorView.editable.of(true)]),
          ariaComp.current.reconfigure(EditorView.contentAttributes.of({ 'aria-label': activeCode.name + ' editor' })),
        ],
      })
    }
    forceLinting(viewRef.current)
  }, [activeId, file, baseExtensions])

  const goneTo = useRef<unknown>(undefined)
  useEffect(() => {
    const { spot } = props,
      code = spot && codes.find((c) => c.for === spot.board && c.name === spot.file)
    if (!spot || !code || goneTo.current === spot) return
    if (code.id !== activeId) {
      setPickedBoard(spot.board)
      setPickedFile(code.id)
      return
    }
    const view = viewRef.current
    if (!view) return
    goneTo.current = spot
    const at = view.state.doc.line(Math.max(1, Math.min(spot.line, view.state.doc.lines))).from
    view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) })
    view.focus()
  }, [props.spot, activeId, codes])

  // Update read-only or file name accessibility label if changed while mounted.
  useEffect(() => {
    const view = viewRef.current
    if (!view || !activeCode) return
    view.dispatch({
      effects: [
        readOnlyComp.current.reconfigure([EditorState.readOnly.of(file.readOnly), EditorView.editable.of(true)]),
        ariaComp.current.reconfigure(EditorView.contentAttributes.of({ 'aria-label': activeCode.name + ' editor' })),
      ],
    })
  }, [file.readOnly, activeCode?.name])

  // Sync external edits (from an agent, another user, or file undo/redo) without losing cursor, scroll or CM undo.
  useEffect(() => {
    if (!activeId) return
    return file.on(activeId, () => {
      const view = viewRef.current
      if (!view || activeIdRef.current !== activeId) return
      const item = file.get(activeId)
      if (!item || typeof item.text !== 'string') return
      const prev = view.state.doc.toString()
      if (prev === item.text) return
      view.dispatch({
        changes: minimalChange(prev, item.text),
        annotations: [externalSync.of(true), Transaction.addToHistory.of(false)],
      })
    })
  }, [file, activeId])

  // Re-lint when build marks or circuit wiring changes.
  useEffect(() => {
    if (viewRef.current) forceLinting(viewRef.current)
  }, [props.marks])

  useEffect(() => {
    return file.on('*', () => {
      if (viewRef.current) forceLinting(viewRef.current)
    })
  }, [file])

  // Save immediately before a run (circuit:save) and on unmount.
  useEffect(() => {
    const save = () => flushNow()
    window.addEventListener('circuit:save', save)
    return () => {
      window.removeEventListener('circuit:save', save)
      clearTimeout(pinTimer.current)
      flushNow()
      setPin(undefined)
      viewRef.current?.destroy()
      viewRef.current = undefined
    }
  }, [file])

  function selectBoard(id: string) {
    flushNow()
    setPin(undefined)
    setPickedBoard(id)
    setPickedFile(undefined)
  }

  function selectFile(id: string) {
    if (id === activeId) return
    flushNow()
    setPin(undefined)
    setPickedFile(id)
  }

  function startFromWiring() {
    if (!boardId || file.readOnly) return
    const edit = starter(file.items, boardId)
    file.edit([edit], 'Started the program')
    setPickedFile(edit.id)
    requestAnimationFrame(() => viewRef.current?.focus())
  }

  function openNewFile() {
    if (!boardId || file.readOnly) return
    if (!boardFiles.length) return startFromWiring()
    setNewName('')
    setNewError('')
    setAskNew(true)
  }

  function createFile() {
    if (!boardId || file.readOnly) return
    let name = newName.trim()
    if (!name) return setNewError('Write a file name.')
    if (!name.includes('.')) name += '.h'
    if (!validName.test(name) || name.length > 80) return setNewError('Use letters, numbers, dots, dashes or underscores.')
    if (!/\.(h|hpp|cpp|c|ino)$/i.test(name)) return setNewError('End the name with .h or .cpp.')
    if (boardFiles.some((f) => f.name === name)) return setNewError('A file with that name is already here.')
    const id = newId()
    const text = /\.h(pp)?$/i.test(name) ? '#pragma once\n\n' : '#include <Arduino.h>\n\n'
    const items = [...file.items.values()].sort(inOrder)
    file.edit([{ id, data: { type: 'code', name, for: boardId, text, at: slot(items) } }], 'Added ' + name)
    setAskNew(false)
    setPickedFile(id)
    requestAnimationFrame(() => viewRef.current?.focus())
  }

  function commitRename(target: CodeMeta, raw: string) {
    setRenaming(undefined)
    const name = raw.trim()
    if (!name || name === target.name) return
    if (!validName.test(name) || name.length > 80) return toast.show('Use letters, numbers, dots, dashes or underscores.')
    if (boardFiles.some((f) => f.id !== target.id && f.name === name)) return toast.show('A file with that name is already here.')
    file.edit([{ id: target.id, set: { name } }], 'Renamed ' + target.name)
  }

  function removeFile(target: CodeMeta) {
    setAskRemove(undefined)
    if (file.readOnly) return
    if (activeId === target.id) clearTimeout(saveTimer.current)
    statesRef.current.delete(target.id)
    file.edit([{ id: target.id, drop: true }], 'Removed ' + target.name)
  }

  const allMarks = useMemo(() => {
    const out = new Map<string, number>()
    if (!boardId) return out
    for (const f of boardFiles) out.set(f.id, 0)
    const build = props.marks.get(boardId) ?? []
    for (const m of build) {
      const hit = boardFiles.find((f) => m.file === f.name || m.file.endsWith('/' + f.name)) ?? (m.file.endsWith('.ino') ? boardFiles.find((f) => f.name === 'main.ino') : undefined)
      if (hit) out.set(hit.id, (out.get(hit.id) ?? 0) + 1)
    }
    return out
  }, [boardId, boardFiles, props.marks])

  return (
    <div className="circuit-code">
      {boards.length > 0 && (
        <header className="circuit-code-bar">
          {boards.length > 1 && (
            <>
              <nav className="circuit-code-boards" aria-label="Boards">
                {boards.map((b) => (
                  <button type="button" key={b.id} aria-pressed={b.id === boardId} onClick={() => selectBoard(b.id)}>
                    {b.name}
                  </button>
                ))}
              </nav>
              <span className="circuit-code-sep" aria-hidden="true" />
            </>
          )}
          <div className="circuit-code-tabs" role="tablist" aria-label="Program files">
            {boardFiles.map((c) => {
              const on = c.id === activeId
              const count = allMarks.get(c.id) ?? 0
              const error = props.marks.get(c.for)?.some(m => m.level === 'error' && (m.file === c.name || m.file.endsWith('/' + c.name)))
              return (
                <div key={c.id} className="circuit-code-tab" data-on={on || undefined}>
                  {renaming === c.id ? (
                    <input
                      autoFocus
                      aria-label="File name"
                      defaultValue={c.name}
                      maxLength={80}
                      onFocus={(e) => e.target.select()}
                      onBlur={(e) => commitRename(c, e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation()
                        if (e.key === 'Enter') e.currentTarget.blur()
                        if (e.key === 'Escape') setRenaming(undefined)
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => selectFile(c.id)}
                      onDoubleClick={() => !file.readOnly && setRenaming(c.id)}
                    >
                      <span>{c.name}</span>
                      {count > 0 && <i className="circuit-code-dot" data-error={error || undefined} aria-label={count + ' issues'} />}
                    </button>
                  )}
                  {!file.readOnly && renaming !== c.id && (
                    <Button className="circuit-code-close" tip={'Remove ' + c.name} onClick={() => setAskRemove(c)}>
                      <X />
                    </Button>
                  )}
                </div>
              )
            })}
            {!file.readOnly && (
              <Button className="circuit-code-add" tip="New file" onClick={openNewFile}>
                <Plus />
              </Button>
            )}
          </div>
        </header>
      )}
      {!boards.length ? (
        <div className="circuit-code-empty">
          <p>Add a board with a chip to write a program for it.</p>
        </div>
      ) : !activeCode ? (
        <div className="circuit-code-empty">
          <p>No program for {activeBoard.name} yet.</p>
          {!file.readOnly && (
            <Button className="w-main" onClick={startFromWiring}>
              Start from the wiring
            </Button>
          )}
        </div>
      ) : (
        <div className="circuit-code-cm" ref={cmHost} role="region" aria-label={activeCode.name} />
      )}
      {askRemove && (
        <Dialog title={'Remove ' + askRemove.name + '?'} close={() => setAskRemove(undefined)}>
          <p>The file will be removed from {activeBoard?.name ?? 'this board'}.</p>
          <div className="w-end">
            <Button onClick={() => setAskRemove(undefined)}>Cancel</Button>
            <Button className="w-main" onClick={() => removeFile(askRemove)}>
              Remove
            </Button>
          </div>
        </Dialog>
      )}
      {askNew && (
        <Dialog title="New file" close={() => setAskNew(false)}>
          <form
            className="circuit-code-new"
            onSubmit={(e) => {
              e.preventDefault()
              createFile()
            }}
          >
            <p>Add a .h or .cpp file for {activeBoard?.name ?? 'this board'}.</p>
            <input
              autoFocus
              aria-label="File name"
              placeholder="sensors.h"
              value={newName}
              maxLength={80}
              onChange={(e) => {
                setNewName(e.target.value)
                if (newError) setNewError('')
              }}
            />
            {newError && <p role="alert">{newError}</p>}
            <div className="w-end">
              <Button onClick={() => setAskNew(false)}>Cancel</Button>
              <Button type="submit" className="w-main">
                Create
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
