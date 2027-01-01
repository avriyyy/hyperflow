#include <Adafruit_Fingerprint.h>
Adafruit_Fingerprint finger(&Serial);
void setup() {
  finger.begin(57600);
  if (finger.verifyPassword() && finger.getImage() == FINGERPRINT_NOFINGER)
    Serial.print("empty");
}
void loop() {}
