#include <SPI.h>
#include <RF24.h>
RF24 rf(9, 10);
const byte address[] = "radio";
void setup() {
  Serial.begin(115200);
  if (!rf.begin()) return;
  rf.setChannel(45);
  if (digitalRead(4)) {
    rf.openWritingPipe(address);
    rf.stopListening();
    delay(15);
    byte b = 73;
    Serial.println(rf.write(&b, 1));
    rf.setChannel(46);
    Serial.println(rf.write(&b, 1));
    rf.setChannel(45);
    rf.setDataRate(RF24_250KBPS);
    Serial.println(rf.write(&b, 1));
    rf.setDataRate(RF24_1MBPS);
    rf.openWritingPipe((const byte*)"other");
    Serial.println(rf.write(&b, 1));
  } else {
    rf.openReadingPipe(1, address);
    rf.startListening();
  }
}
void loop() {
  if (rf.available()) {
    byte b;
    rf.read(&b, 1);
    Serial.println(b);
  }
}
