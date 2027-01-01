#include <SPI.h>

void setup() {
  Serial.begin(115200);
  pinMode(4, OUTPUT);
  pinMode(7, OUTPUT);
  pinMode(8, OUTPUT);
  pinMode(11, OUTPUT);
  pinMode(13, OUTPUT);
  delay(10);

  // Latch a chained pair twice, once with GPIO and once with the hardware bus.
  digitalWrite(4, LOW);
  shiftOut(11, 13, MSBFIRST, 0x01);
  shiftOut(11, 13, MSBFIRST, 0x02);
  digitalWrite(4, HIGH);
  Serial.print(F("shiftOut "));
  Serial.print(digitalRead(2));
  Serial.println(digitalRead(3));

  SPI.begin();
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  digitalWrite(4, LOW);
  SPI.transfer(0x01);
  digitalWrite(4, HIGH);
  SPI.endTransaction();
  Serial.print(F("SPI "));
  Serial.println(digitalRead(2));

  // The 165's first parallel bit is already on QH before the first clock.
  digitalWrite(7, LOW);
  digitalWrite(7, HIGH);
  byte value = 0;
  for (byte i = 0; i < 8; i++) {
    value = (value << 1) | digitalRead(6);
    digitalWrite(8, HIGH);
    digitalWrite(8, LOW);
  }
  Serial.print(F("parallel "));
  Serial.println(value, HEX);
}
void loop() {}
