import { board } from '../board'

const lamp = (color: string, hole: string) => ({ part: 'led-5mm', on: 'bb', hole, turn: 180 as const, set: { color } })
const guard = (hole: string) => ({ part: 'resistor-axial', on: 'bb', hole, set: { ohms: 220 } })
export default board(
  'traffic-light',
  'Traffic light',
  'lampu merah lalu lintas arduino uno led pemula beginner',
  'Three lamps that take turns. A first circuit on a breadboard.',
  {
    uno: { part: 'arduino-uno-r3' },
    bb: { part: 'breadboard-half' },
    red: { ...lamp('red', 'f4'), name: 'Stop' },
    r1: guard('g4'),
    yellow: { ...lamp('yellow', 'f13'), name: 'Wait' },
    r2: guard('g13'),
    green: { ...lamp('green', 'f22'), name: 'Go' },
    r3: guard('g22'),
  },
  `
  uno.D13 bb.j8
  uno.D12 bb.j17
  uno.D11 bb.j26
  bb.j3 bb.top-3
  bb.j12 bb.top-10
  bb.j21 bb.top-18
  uno.GND bb.top-1`,
  `
#define RED 13
#define YELLOW 12
#define GREEN 11

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(YELLOW, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void show(bool red, bool yellow, bool green, int seconds) {
  digitalWrite(RED, red);
  digitalWrite(YELLOW, yellow);
  digitalWrite(GREEN, green);
  delay(seconds * 1000UL);
}

void loop() {
  show(true, false, false, 5);
  show(true, true, false, 1);
  show(false, false, true, 5);
  show(false, true, false, 2);
}`,
)
