import assert from 'node:assert/strict'
import './ts.mjs'

const { examples } = await import('../../src/kinds/circuit/guide.ts')
const { starter } = await import('../../src/kinds/circuit/model.ts')
const { seat, run } = await import('../../src/work/model.ts')
const { boardIoMap, indexPins, pinAt, pinTroubles, pinsOf, usedPins } = await import('../../src/kinds/circuit/pins.ts')

function make(edits) {
  const items = new Map()
  for (const [id, v] of run(items, seat(items, edits)).now) if (v) items.set(id, v)
  return items
}

// 1. Guide examples: wired pins and clean starters
{
  const [greenhouse, blink] = examples.map(make)
  const espPins = pinsOf(greenhouse, 'esp')
  assert.deepEqual(
    espPins.map((p) => [p.io, p.pin, p.to]).sort((a, b) => a[0].localeCompare(b[0])),
    [
      ['26', 'D26', ['IN of Fan relay']],
      ['4', 'D4', ['DATA of Air sensor']],
    ],
  )
  const started = starter(greenhouse, 'esp')
  assert.deepEqual(pinTroubles(greenhouse, 'esp', [{ name: 'main.ino', text: started.data.text }]), [])
  console.log('ok: guide greenhouse wired pins and starter pass with zero troubles')

  const unoPins = pinsOf(blink, 'uno')
  assert.deepEqual(unoPins, [{ io: '13', pin: 'D13', to: ['A of LED'] }])
  assert.deepEqual(pinTroubles(blink, 'uno'), [])
  console.log('ok: guide blink resolves LED behind resistor and passes with zero troubles')
}

// 2. Comments and strings are ignored while keeping exact line/column numbers
{
  const text = [
    '// pinMode(9, OUTPUT);',
    '/* multi-line',
    '   digitalWrite(8, HIGH); */',
    'void setup() {',
    '  Serial.println("pinMode(7, OUTPUT)");',
    '  char c = \'4\';',
    '  pinMode(4, OUTPUT);',
    '}',
  ].join('\n')
  const uses = usedPins(text)
  assert.equal(uses.length, 1)
  assert.equal(uses[0].io, '4')
  assert.equal(uses[0].line, 7)
  assert.equal(uses[0].column, 11)
  assert.equal(text.slice(uses[0].from, uses[0].to), '4')
  console.log('ok: comments and strings ignored with exact line and column')
}

// 3. Names used before definition vs declared before use (including int led = 4 and headers)
{
  const uno = make([{ id: 'uno', data: { type: 'part', part: 'arduino-uno-r3' } }])
  const beforeDef = [
    'void early() {',
    '  pinMode(latePin, OUTPUT);',
    '}',
    'void later() {',
    '  int latePin = 99;',
    '}',
    'void loop() {}',
  ].join('\n')
  assert.deepEqual(usedPins(beforeDef), [])
  assert.deepEqual(pinTroubles(uno, 'uno', [{ name: 'main.ino', text: beforeDef }]), [])

  const declared = [
    '#define BTN 5',
    'const int relay = 6;',
    'constexpr uint8_t alt = BTN;',
    'void setup() {',
    '  int led = 4;',
    '  pinMode(led, OUTPUT);',
    '  pinMode(relay, OUTPUT);',
    '  digitalRead(alt);',
    '}',
  ].join('\n')
  const uses = usedPins(declared)
  assert.deepEqual(uses.map((u) => [u.io, u.name]), [
    ['4', 'led'],
    ['6', 'relay'],
    ['5', 'alt'],
  ])
  const troubles = pinTroubles(uno, 'uno', [{ name: 'main.ino', text: declared }])
  assert.equal(troubles.length, 3)
  assert(troubles.every((m) => m.level === 'warning' && /no wire/.test(m.text)))

  // Multi-file header definition
  const multi = pinTroubles(uno, 'uno', [
    { name: 'pins.h', text: '#define PUMP 77\n' },
    { name: 'main.ino', text: '#include "pins.h"\nvoid setup() { pinMode(PUMP, OUTPUT); }\n' },
  ])
  assert.equal(multi.length, 1)
  assert.equal(multi[0].file, 'main.ino')
  assert.equal(multi[0].level, 'error')
  assert(/77/.test(multi[0].text))
  console.log('ok: names used before definition ignored, int led = 4 and header defines resolved')
}

// 4. Analog pins (A0) wired, unwired, and invalid
{
  const wiredA0 = make([
    { id: 'uno', data: { type: 'part', part: 'arduino-uno-r3' } },
    { id: 'pot', data: { type: 'part', part: 'potentiometer-10k' } },
    { id: 'w1', data: { type: 'wire', a: 'uno.A0', b: 'pot.SIG' } },
  ])
  assert.deepEqual(pinTroubles(wiredA0, 'uno', [{ name: 'main.ino', text: 'void loop() { analogRead(A0); }' }]), [])

  const unwiredA0 = pinTroubles(wiredA0, 'uno', [{ name: 'main.ino', text: 'void loop() { analogRead(A1); analogRead(A9); }' }])
  assert.equal(unwiredA0.length, 2)
  assert.equal(unwiredA0[0].level, 'warning')
  assert(/A1/.test(unwiredA0[0].text))
  assert.equal(unwiredA0[1].level, 'error')
  assert(/A9/.test(unwiredA0[1].text))
  console.log('ok: A0 wired, unwired, and nonexistent analog pins checked')
}

// 5. Arrays of pins (indexed by loop variable, constant index, and range-based for)
{
  const code = [
    'const int leds[] = {2, 3, 4};',
    'int sensors[2] = {A0, A1};',
    'void setup() {',
    '  for (int i = 0; i < 3; i++) {',
    '    pinMode(leds[i], OUTPUT);',
    '  }',
    '  digitalRead(sensors[1]);',
    '  for (int p : leds) digitalWrite(p, HIGH);',
    '}',
  ].join('\n')
  const uses = usedPins(code)
  assert.deepEqual(
    uses.map((u) => u.io),
    ['2', '3', '4', 'A1', '2', '3', '4'],
  )
  console.log('ok: arrays of pins resolved for loop index, literal index, and range-for')
}

// 6. Never cries wolf on LED_BUILTIN, Serial, Wire, or uncertain numbers
{
  const bareUno = make([{ id: 'uno', data: { type: 'part', part: 'arduino-uno-r3' } }])
  const bareEsp = make([{ id: 'esp', data: { type: 'part', part: 'esp32-devkit-v1' } }])
  const quiet = [
    '#include <Wire.h>',
    'int unused = 99;',
    'void isr() {}',
    'void setup() {',
    '  pinMode(LED_BUILTIN, OUTPUT);',
    '  digitalWrite(13, HIGH);',
    '  pinMode(0, INPUT);',
    '  pinMode(1, OUTPUT);',
    '  pinMode(SDA, INPUT);',
    '  Serial.begin(115200);',
    '  Serial.println(99);',
    '  Wire.begin();',
    '  Wire.begin(8);',
    '  Wire.beginTransmission(0x3C);',
    '  Wire.requestFrom(0x3C, 2);',
    '  attachInterrupt(0, isr, RISING);',
    '  for (int i = 0; i < 4; i++) pinMode(i, OUTPUT);',
    '  delay(500);',
    '}',
  ].join('\n')
  assert.deepEqual(pinTroubles(bareUno, 'uno', [{ name: 'main.ino', text: quiet }]), [])
  assert.deepEqual(
    pinTroubles(bareEsp, 'esp', [
      {
        name: 'main.ino',
        text: 'void setup() { pinMode(2, OUTPUT); ledcSetup(0, 5000, 8); ledcWrite(0, 128); }',
      },
    ]),
    [],
  )
  console.log('ok: silent on LED_BUILTIN, Serial pins, Wire pins, and uncertain numbers')
}

// 7. Cursor pin lookup (pinAt / boardIoMap) and 5000-line speed
{
  const [greenhouse] = examples.map(make)
  const ioMap = boardIoMap(greenhouse, 'esp')
  assert.equal(ioMap.get('4'), 'D4')
  const sample = '#define AIR 4\nvoid setup() {\n  pinMode(AIR, INPUT);\n  digitalRead(26);\n}\n'
  const airAt = sample.indexOf('AIR', 15)
  assert.equal(pinAt(sample, airAt, new Set(ioMap.keys())), '4')
  assert.equal(pinAt(sample, sample.indexOf('4'), new Set(ioMap.keys())), '4')
  assert.equal(pinAt(sample, sample.indexOf('26'), new Set(ioMap.keys())), '26')
  assert.equal(pinAt(sample, sample.indexOf('setup'), new Set(ioMap.keys())), undefined)

  const big = Array.from({ length: 5000 }, (_, i) => (i % 100 === 0 ? `  digitalWrite(${(i % 12) + 2}, HIGH);` : `  x += ${i};`)).join('\n')
  const t0 = performance.now()
  const idx = indexPins(big)
  const dt = performance.now() - t0
  assert.equal(idx.uses.length, 50)
  assert(dt < 100, `too slow on 5000 lines: ${dt.toFixed(1)} ms`)
  console.log(`ok: pinAt cursor lookup and 5000-line analysis in ${dt.toFixed(1)} ms`)
}
