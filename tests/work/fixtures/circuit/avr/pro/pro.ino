void setup() {
  pinMode(13, OUTPUT);
  digitalWrite(13, HIGH);
  delay(10);
  digitalWrite(13, LOW);
  Serial.begin(9600);
  Serial.println(analogRead(A7));
}

void loop() {}
