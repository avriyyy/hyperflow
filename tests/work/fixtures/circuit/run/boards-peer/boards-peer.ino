void setup() {
  Serial.begin(115200);
  Serial1.begin(9600, SERIAL_8N1, 16, 17);
  pinMode(23, OUTPUT);
  digitalWrite(23, HIGH);
  Serial.println("peer ready");
}

void loop() {
  while (Serial1.available()) {
    if (Serial1.read() == 'Q') {
      Serial.println("peer received Q");
      Serial1.write('R');
    }
  }
  delay(5);
}
