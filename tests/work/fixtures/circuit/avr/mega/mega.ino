void rise() { digitalWrite(42, HIGH); }

void setup() {
  pinMode(22, OUTPUT);
  pinMode(42, OUTPUT);
  digitalWrite(22, HIGH);
  attachInterrupt(digitalPinToInterrupt(19), rise, RISING);
  analogWrite(44, 64);
  Serial1.begin(115200);
  Serial1.println(analogRead(A15));
}

void loop() {
  if (Serial1.available()) Serial1.write(Serial1.read());
}
