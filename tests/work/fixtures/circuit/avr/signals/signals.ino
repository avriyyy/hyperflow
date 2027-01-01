#include <Servo.h>
#include <avr/interrupt.h>
#include <avr/sleep.h>

Servo servo;
void edge() { PIND = _BV(PD7); }
ISR(PCINT0_vect) { PINB = _BV(PB0); }

void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT_PULLUP);
  pinMode(4, OUTPUT);
  pinMode(7, OUTPUT);
  pinMode(8, OUTPUT);
  attachInterrupt(digitalPinToInterrupt(2), edge, RISING);
  PCMSK0 = _BV(PCINT2);
  PCICR |= _BV(PCIE0);
  analogWrite(6, 64);
  analogWrite(5, 128);
  noInterrupts();
  digitalWrite(4, HIGH);
  unsigned long pulse = pulseIn(12, HIGH, 30000);
  interrupts();
  Serial.println(pulse);
  servo.attach(9);
  servo.writeMicroseconds(1500);
  tone(3, 1000);
  analogWrite(6, 0);
  delay(5);
  analogWrite(6, 128);
  delay(5);
  analogWrite(6, 255);
  delay(5);
  analogWrite(6, 192);
  delay(5);
  digitalWrite(6, LOW);
}

void loop() {
  set_sleep_mode(SLEEP_MODE_IDLE);
  sleep_mode();
}
