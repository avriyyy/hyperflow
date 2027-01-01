#include <DHT.h>
#include <Servo.h>
DHT air(4, DHT22);
Servo servo;
long distance() {
  digitalWrite(6, LOW); delayMicroseconds(2);
  digitalWrite(6, HIGH); delayMicroseconds(10);
  digitalWrite(6, LOW);
  return pulseIn(7, HIGH, 30000) / 58;
}
void setup() {
  Serial.begin(115200);
  pinMode(13, OUTPUT); pinMode(12, OUTPUT); pinMode(6, OUTPUT); pinMode(11, OUTPUT); pinMode(7, INPUT);
  pinMode(2, INPUT_PULLUP);
  digitalWrite(13, HIGH); digitalWrite(12, HIGH);
  analogWrite(5, 60);
  air.begin();
  servo.attach(10);
  servo.write(30);
  tone(8, 440);
  Serial.println("ready");
}
void loop() {
  static float t, h;
  static unsigned long last = 5000;
  if (millis() - last > 2100) { last = millis(); t = air.readTemperature(); h = air.readHumidity(); }
  bool b = digitalRead(2);
  digitalWrite(11, !b);
  if (Serial.available()) { String s = Serial.readStringUntil('\n'); if (s.startsWith("servo ")) servo.write(s.substring(6).toInt()); }
  Serial.print("pot:"); Serial.print(analogRead(A0));
  Serial.print(" t:"); Serial.print(t); Serial.print(" h:"); Serial.print(h);
  Serial.print(" cm:"); Serial.print(distance()); Serial.print(" b:"); Serial.println(b);
  delay(100);
}
