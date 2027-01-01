void setup() {
  Serial.begin(9600);
  delay(5);
  Serial.print("AT");
}
void loop() {
  if (Serial.available()) Serial.write(Serial.read());
}
