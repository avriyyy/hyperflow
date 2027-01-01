import { board } from '../board'

export default board(
  'night-light',
  'Night light',
  'lampu otomatis malam ldr cahaya arduino uno sensor light',
  'A lamp that comes on by itself, a little brighter the darker it is.',
  {
    uno: { part: 'arduino-uno-r3' },
    bb: { part: 'breadboard-half' },
    eye: { part: 'photoresistor-5mm', on: 'bb', hole: 'e6' },
    r1: { part: 'resistor-axial', on: 'bb', hole: 'd8', set: { ohms: 10_000 } },
    lamp: { part: 'led-5mm', on: 'bb', hole: 'f21', turn: 180, set: { color: 'white' } },
    r2: { part: 'resistor-axial', on: 'bb', hole: 'g21', set: { ohms: 220 } },
  },
  `
  uno.5V bb.bot+1
  uno.GND.4 bb.bot-1
  bb.bot+4 bb.a6
  bb.a8 uno.A0
  bb.a12 bb.bot-10
  uno.D9 bb.j25
  bb.j20 bb.top-17
  uno.GND bb.top-1`,
  `
#define EYE A0
#define LAMP 9

void setup() {
  pinMode(LAMP, OUTPUT);
}

void loop() {
  int light = analogRead(EYE);
  // Off in the daylight, full in the dark.
  int glow = constrain(map(light, 200, 500, 255, 0), 0, 255);
  analogWrite(LAMP, glow);
  delay(20);
}`,
)
