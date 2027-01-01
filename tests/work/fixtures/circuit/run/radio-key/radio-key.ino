void setup() {
  Serial.begin(38400);
  delay(5);
  Serial.println("AT");
}
void loop() {
  if (Serial.available()) Serial.write(Serial.read());
}
