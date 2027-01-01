#include <SPI.h>
#include <Wire.h>

void setup() {
  Serial.begin(115200);
  Serial.println(analogRead(A0));
  analogReference(INTERNAL);
  Serial.println(analogRead(A1));

  Wire.begin();
  Wire.beginTransmission(0x42);
  Wire.write(0x17);
  Serial.println(Wire.endTransmission(false));
  Wire.requestFrom(0x42, 2);
  Serial.println(Wire.read());
  Serial.println(Wire.read());
  Wire.beginTransmission(0x43);
  Serial.println(Wire.endTransmission());
  Wire.beginTransmission(0x42);
  Wire.write(0xff);
  Serial.println(Wire.endTransmission());

  SPI.begin();
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  pinMode(10, OUTPUT);
  digitalWrite(10, LOW);
  Serial.println(SPI.transfer(0x25));
  digitalWrite(10, HIGH);
  SPI.endTransaction();
}

void loop() {}
