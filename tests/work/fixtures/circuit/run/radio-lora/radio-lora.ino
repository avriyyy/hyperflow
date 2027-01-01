#include <LoRa.h>
void setup() {
  Serial.begin(115200);
  if (!LoRa.begin(433E6)) return;
  if (digitalRead(4)) {
    delay(15);
    LoRa.beginPacket();
    LoRa.print("hello");
    Serial.println(LoRa.endPacket());
  }
}
void loop() {
  if (!digitalRead(4) && LoRa.parsePacket())
    while (LoRa.available()) Serial.write(LoRa.read());
}
