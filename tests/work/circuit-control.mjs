// What the Control tab finds in programs as people write them.
import assert from 'node:assert/strict'
import './ts.mjs'
const { findLoops, instrument, judge, keepNumber } = await import('../../src/kinds/circuit/control.ts')
const short = (code) => findLoops(code).map((l) => [l.kind, l.value.name, l.limits.map((k) => k.name + '=' + k.value).join(' '), l.output?.pin, l.on].join(' | '))

assert.deepEqual(short(`#define FAN 5
#define LIMIT 30
void loop() {
  float t = dht.readTemperature();
  if (isnan(t)) return;
  if (t > LIMIT) { // too warm > 99
    digitalWrite(FAN, HIGH);
    Serial.println("t > 30");
  } else {
    digitalWrite(FAN, LOW);
  }
  if (millis() - last > 1000) digitalWrite(LED, HIGH);
}`), ['threshold | t | LIMIT=30 | FAN | above'])
assert.deepEqual(short(`const int DRY = 600, WET = 400;
const float gap = 1.5;
void loop() {
  int soil = analogRead(A0);
  if (soil > DRY) digitalWrite(7, HIGH);
  else if (soil < WET) digitalWrite(7, LOW);
}`), ['hysteresis | soil | WET=400 DRY=600 | 7 | above'])
assert.deepEqual(short(`float target = 24; const float gap = 0.5; bool on = false;
void loop() {
  temp = sensor.getTempCByIndex(0);
  if (temp < target - gap) on = true;
  if (temp > target + gap) on = false;
  digitalWrite(HEATER, on ? HIGH : LOW);
}`), ['hysteresis | temp | target - gap=23.5 target + gap=24.5 | HEATER | below'])
assert.deepEqual(short(`void loop() { digitalWrite(13, analogRead(A0) < 300 ? HIGH : LOW); analogWrite(9, distance() < 20); }`), ['threshold | analogRead(A0) | 300=300 | 13 | below', 'threshold | distance() | 20=20 | 9 | below'])
assert.deepEqual(short(`void loop() { for (int i = 0; i < 10; i++) digitalWrite(i, HIGH); if (Serial.available() > 0) digitalWrite(4, HIGH); if (x > 3) Serial.print(1); }`), [])

const library = findLoops(`#include <PID_v1.h>
double Setpoint, Input, Output;
double Kp = 2, Ki = 5, Kd = 1;
PID myPID(&Input, &Output, &Setpoint, Kp, Ki, Kd, DIRECT);
void setup() { Setpoint = 100; myPID.SetMode(AUTOMATIC); }
void loop() { Input = analogRead(0); myPID.Compute(); analogWrite(3, Output); }`)
assert.equal(library.length, 1)
assert.deepEqual([library[0].library.object, library[0].gains.p.value, library[0].gains.i.value, library[0].gains.d.value, library[0].output.pin], ['myPID', 2, 5, 1, '3'])

const hand = `float Kp = 2.0, Ki = 0.5, Kd = 0.1;
float setpoint = 60;
float integral, lastError;
void loop() {
  float input = readTemp();
  float error = setpoint - input;
  integral += error * dt;
  float output = Kp * error + Ki * integral + Kd * (error - lastError) / dt;
  int duty = constrain(output, 0, 255);
  ledcWrite(HEAT, duty);
  lastError = error;
}`
const [pid] = findLoops(hand)
assert.deepEqual([pid.kind, pid.line, pid.value.name, pid.limits[0].name, pid.limits[0].value, pid.output.pin], ['pid', 6, 'input', 'setpoint', 60, 'HEAT'])
for (const k of [pid.gains.p, pid.gains.i, pid.gains.d]) {
  assert.equal(k.at.length, 1)
  assert.equal(hand.slice(k.at[0].from, k.at[0].to), k.name)
}
assert.equal(hand.slice(pid.output.at[0].from, pid.output.at[0].to), 'duty')
// The wraps close around each other, and no line moves.
const inline = 'void loop() {\n  analogWrite(9, distance() < 20);\n}'
const made = instrument([{ name: 'main.ino', text: inline }])
assert.match(made.files[0].text, /^extern volatile float.*void loop\(\) \{\n  analogWrite\(9, Hf::see\(2, Hf::see\(0, distance\(\)\) < Hf::set\(1, 20\)\)\);\n\}$/)
assert.deepEqual(instrument([{ name: 'main.ino', text: 'void loop() {}' }]).files.length, 1)
assert.match(instrument([{ name: 'main.ino', text: hand }]).files[0].text, /Hf::set\(\d, Kp\) \* error \+ Hf::set\(\d, Ki\) \* integral/)

// A second order answer with a known overshoot: damping 0.5 gives 16.3%.
const wn = 2, z = 0.5, wd = wn * Math.sqrt(1 - z * z)
const answer = Array.from({ length: 400 }, (_, i) => ({ t: i * 0.05, target: 60, value: 20 + 40 * (1 - Math.exp(-z * wn * i * 0.05) * (Math.cos(wd * i * 0.05) + ((z * wn) / wd) * Math.sin(wd * i * 0.05))) }))
const v = judge('pid', answer)
assert(Math.abs(v.overshoot - 16.3) < 0.3 && Math.abs(v.rise - 0.82) < 0.08 && Math.abs(v.settle - 2.65) < 0.2 && Math.abs(v.error) < 0.01, JSON.stringify(v))
const nervous = Array.from({ length: 200 }, (_, i) => ({ t: i * 0.05, target: 30, value: 30 + (i % 2 ? 0.2 : -0.2), output: i % 2 }))
assert.deepEqual(judge('threshold', nervous), { switches: 1200, noise: judge('threshold', nervous).noise, gap: 2 })
const [limit] = findLoops('#define LIMIT 30\nvoid loop() { if (t > LIMIT) digitalWrite(5, HIGH); }')
assert.match(keepNumber('#define LIMIT 30\nvoid loop() { if (t > LIMIT) digitalWrite(5, HIGH); }', limit.limits[0], 27.5), /^#define LIMIT 27\.5\n/)
assert.match(keepNumber(hand, pid.gains.i, 1), /Ki = 1\.0, Kd = 0\.1/)
assert.match(keepNumber(inline, findLoops(inline)[0].limits[0], 35), /distance\(\) < 35\)/)
const direct = 'PID myPID(&Input, &Output, &Setpoint, 2, 5.0, 1, DIRECT);\ndouble Input, Output, Setpoint;'
const [l5] = findLoops(direct)
assert.match(keepNumber(direct, l5.gains.i, 7, l5.library, 'i'), /&Setpoint, 2, 7\.0, 1, DIRECT/)
console.log('ok: limits, limits with a gap, the PID library and a PID written by hand')
{
  const { circuit } = await import('../../src/kinds/circuit/model.ts'),
    { schema } = await import('../../src/kinds/circuit/schema.ts')
  assert.deepEqual([...circuit.holds['']].sort(), Object.keys(schema).sort(), 'every item can be saved')
}
