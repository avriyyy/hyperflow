void setup() {
  Serial.begin(115200);
  delay(10);
  Serial.println(analogRead(A0));
  Serial.println(analogRead(A1));
  Serial.println(analogRead(A2));
}
void loop() {}
