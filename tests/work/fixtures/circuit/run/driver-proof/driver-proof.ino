#include <Servo.h>
Servo arm;
const byte coils[] = {9, 10, 11, 12};

void steps(bool forward) {
  digitalWrite(2, forward);
  for (byte i = 0; i < 12; ++i) {
    byte phase = forward ? i % 4 : 3 - i % 4;
    for (byte j = 0; j < 4; ++j) digitalWrite(coils[j], j == phase);
    digitalWrite(3, HIGH);
    delay(2);
    digitalWrite(3, LOW);
    delay(2);
  }
}

void setup() {
  Serial.begin(115200);
  digitalWrite(7, HIGH);
  for (byte pin = 2; pin <= 12; ++pin) pinMode(pin, OUTPUT);
  digitalWrite(4, HIGH);
  digitalWrite(5, HIGH);
  digitalWrite(8, HIGH);
  arm.attach(13);
  arm.write(30);
  delay(5);
  digitalWrite(7, LOW);
  steps(true);
  Serial.println("forward");
}

void loop() {
  if (Serial.read() != 'r') return;
  digitalWrite(7, HIGH);
  digitalWrite(5, LOW);
  digitalWrite(6, HIGH);
  digitalWrite(8, LOW);
  arm.write(120);
  delay(5);
  steps(false);
  Serial.println("reverse");
}
