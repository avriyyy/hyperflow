void setup() {
  Serial.begin(9600);
  Serial.print("ab");
}

void loop() {
  if (!Serial.available()) return;
  int byte = Serial.read();
  if (byte == '!') {
    Serial.flush();
    Serial.end();
    Serial.begin(115200);
    Serial.print("cd");
  } else Serial.write(byte);
}
