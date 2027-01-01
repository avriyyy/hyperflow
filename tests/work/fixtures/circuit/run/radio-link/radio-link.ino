void setup() {
  Serial.begin(9600);
  delay(10);
  if (digitalRead(4)) Serial.write('Q');
}
void loop() {
  if (!digitalRead(4) && Serial.available()) Serial.write(Serial.read());
}
