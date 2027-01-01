#include <PZEM004Tv30.h>
void setup() {
  PZEM004Tv30 meter(Serial);
  delay(250);
  Serial.print(meter.voltage(), 1);
}
void loop() {}
