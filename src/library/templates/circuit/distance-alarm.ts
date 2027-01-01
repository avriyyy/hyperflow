import { board } from '../board'

export default board(
  'distance-alarm',
  'Distance alarm',
  'sensor jarak parkir ultrasonik buzzer arduino uno alarm hc-sr04',
  'Beeps faster the closer something comes, like the sensor of a car.',
  {
    uno: { part: 'arduino-uno-r3' },
    eye: { part: 'hc-sr04' },
    horn: { part: 'buzzer-passive' },
  },
  `
  uno.5V eye.VCC
  uno.D10 eye.TRIG
  uno.D9 eye.ECHO
  uno.GND eye.GND
  uno.D6 horn.+
  uno.GND.4 horn.-`,
  `
#define TRIG 10
#define ECHO 9
#define HORN 6

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(HORN, OUTPUT);
}

float distance() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  // The echo comes back at the speed of sound. Nothing within 4 m gives 0.
  return pulseIn(ECHO, HIGH, 25000) * 0.0343 / 2;
}

void loop() {
  float cm = distance();
  Serial.println(cm);
  if (cm > 0 && cm < 50) {
    tone(HORN, 1200, 60);
    delay(60 + cm * 10);
  } else {
    delay(100);
  }
}`,
)
