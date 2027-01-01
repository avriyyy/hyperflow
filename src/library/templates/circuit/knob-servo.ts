import { board } from '../board'

export default board(
  'knob-servo',
  'Knob and servo',
  'servo potensio potensiometer putar arduino uno sg90 motor',
  'An arm that follows a knob. The start of every robot.',
  {
    uno: { part: 'arduino-uno-r3' },
    knob: { part: 'potentiometer-10k' },
    arm: { part: 'servo-sg90', name: 'Arm' },
  },
  `
  uno.GND.2 knob.GND
  uno.A0 knob.SIG
  uno.5V knob.VCC
  uno.GND arm.GND
  uno.5V arm.V+
  uno.D9 arm.PWM`,
  `
#include <Servo.h>

#define KNOB A0
#define ARM 9
Servo arm;

void setup() {
  arm.attach(ARM);
}

void loop() {
  arm.write(map(analogRead(KNOB), 0, 1023, 0, 180));
  delay(15);
}`,
)
