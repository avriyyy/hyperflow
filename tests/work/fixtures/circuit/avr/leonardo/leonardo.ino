void setup() {
  pinMode(13, OUTPUT);
  digitalWrite(13, HIGH);
  analogWrite(5, 64);
  Serial1.begin(9600);
  Serial1.println(analogRead(A0));
}

void loop() {
  if (Serial1.available()) Serial1.write(Serial1.read());
}
