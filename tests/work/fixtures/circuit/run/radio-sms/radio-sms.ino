void setup() {
  Serial.begin(9600);
  Serial.println("AT+CREG?");
  delay(40);
  while (Serial.available()) Serial.write(Serial.read());
  Serial.println("AT+CMGF=1");
  delay(25);
  Serial.println("AT+CMGS=\"123\"");
  delay(35);
  Serial.print("hello");
  Serial.write(26);
}
void loop() {}
