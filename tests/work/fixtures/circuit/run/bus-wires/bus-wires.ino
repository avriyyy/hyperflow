#include <Wire.h>

void print(const __FlashStringHelper *name, long value) {
  Serial.print(name);
  Serial.println(value);
}

void reg(byte address, byte location, byte value) {
  Wire.beginTransmission(address);
  Wire.write(location);
  Wire.write(value);
  Wire.endTransmission();
}

void point(byte address, byte location, byte bytes) {
  Wire.beginTransmission(address);
  Wire.write(location);
  Wire.endTransmission(false);
  Wire.requestFrom(address, bytes);
}

void line(byte pin, bool release) {
  pinMode(pin, release ? INPUT : OUTPUT);
  delayMicroseconds(8);
}

void selectBus(byte mask) {
  Wire.beginTransmission(0x71);
  Wire.write(mask);
  print(F("muxAck "), Wire.endTransmission());
}

void probeBus(const __FlashStringHelper *name, byte pin) {
  line(pin, false);
  delay(2);
  print(name, analogRead(A4));
  line(pin, true);
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  reg(0x53, 0x2d, 8);
  point(0x53, 0x00, 1);
  print(F("adxl "), Wire.read());
  point(0x53, 0x36, 2);
  int z = Wire.read();
  print(F("gravity "), z | (Wire.read() << 8));
  point(0x1e, 0x0a, 3);
  for (byte i = 0; i < 3; ++i) Serial.write(Wire.read());
  Serial.println();
  reg(0x39, 0x80, 7);
  point(0x39, 0x92, 2);
  print(F("apds "), Wire.read());
  print(F("optics "), Wire.read());
  Wire.beginTransmission(0x5c);
  print(F("unpowered "), Wire.endTransmission());
  Wire.beginTransmission(0x70);
  Wire.write(0x51);
  print(F("sonar "), Wire.endTransmission());
  delay(110);
  Wire.requestFrom(0x70, 2);
  unsigned int echo = Wire.read();
  print(F("echo "), echo << 8 | Wire.read());

  point(0x36, 0x0c, 2);
  int angle = Wire.read();
  print(F("angle "), (angle << 8) | Wire.read());
  print(F("angleVolts "), analogRead(A0));
  reg(0x36, 0x08, 0x20);
  print(F("anglePulse "), pulseInLong(12, HIGH, 40000));

  selectBus(1);
  Wire.requestFrom(0x71, 1);
  print(F("mux "), Wire.read());
  probeBus(F("selected0 "), 4);
  probeBus(F("isolated1 "), 5);
  selectBus(2);
  probeBus(F("isolated0 "), 4);
  probeBus(F("selected1 "), 5);
  selectBus(0);
  probeBus(F("disabled "), 5);

  line(7, true);
  line(8, true);
  print(F("idleHV "), digitalRead(7));
  print(F("idleLV "), analogRead(A1));
  line(7, false);
  delay(2);
  print(F("lowLV "), analogRead(A1));
  line(7, true);
  line(8, false);
  print(F("lowHV "), digitalRead(7));
  line(8, true);

  pinMode(9, OUTPUT);
  pinMode(10, OUTPUT);
  digitalWrite(9, HIGH);
  digitalWrite(10, HIGH);
  print(F("color "), pulseIn(11, HIGH, 300000));
}

void loop() {}
