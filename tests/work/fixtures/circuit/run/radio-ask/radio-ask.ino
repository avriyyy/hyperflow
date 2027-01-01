#include <RCSwitch.h>
RCSwitch rf;
void setup() {
  Serial.begin(115200);
  if (digitalRead(4)) {
    rf.enableTransmit(8);
    rf.setRepeatTransmit(4);
    delay(10);
    rf.send(123, 8);
  } else rf.enableReceive(0);
}
void loop() {
  if (rf.available()) {
    Serial.println(rf.getReceivedValue());
    rf.resetAvailable();
  }
}
