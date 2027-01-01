void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT);
  pinMode(3, INPUT);
  digitalWrite(4, HIGH);
  pinMode(4, OUTPUT);
  delay(10);

  unsigned long high = pulseInLong(2, HIGH, 200000);
  unsigned long low = pulseInLong(2, LOW, 200000);
  Serial.print(F("astable "));
  Serial.print(high);
  Serial.print(' ');
  Serial.println(low);

  digitalWrite(4, LOW);
  unsigned long start = micros();
  delay(3);
  digitalWrite(4, HIGH);
  while (digitalRead(3) && micros() - start < 200000) {}
  Serial.print(F("monostable "));
  Serial.println(micros() - start);
}

void loop() {}
