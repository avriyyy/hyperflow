#include <Adafruit_PN532.h>
Adafruit_PN532 reader(2, 3);
void setup() {
  Serial.begin(115200);
  reader.begin();
  byte uid[7], n;
  if (reader.getFirmwareVersion() && reader.SAMConfig() && !reader.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &n, 100))
    Serial.print("empty");
}
void loop() {}
