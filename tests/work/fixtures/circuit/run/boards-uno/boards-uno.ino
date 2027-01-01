#include <SoftwareSerial.h>

SoftwareSerial link(8, 9);

void setup() {
  Serial.begin(115200);
  link.begin(9600);
  pinMode(7, OUTPUT);
  digitalWrite(7, HIGH);
  Serial.println("uno ready");
}

void loop() {
  if (link.read() == 'U') {
    Serial.println("uno received U");
    link.write('A');
    digitalWrite(7, LOW);
  }
}
