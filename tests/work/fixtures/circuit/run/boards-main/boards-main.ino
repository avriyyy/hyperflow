#include <Adafruit_SSD1306.h>
#include <DHT.h>
#include <WiFi.h>
#include <Wire.h>

#define NETWORK "CircuitBench"
static const char* const password = "board-test";
Adafruit_SSD1306 display(128, 32, &Wire, -1);
DHT air(27, DHT22);

void setup() {
  Serial.begin(115200);
  Serial2.begin(9600, SERIAL_8N1, 16, 17);
  pinMode(13, INPUT_PULLUP);
  pinMode(23, INPUT_PULLDOWN);
  pinMode(19, OUTPUT);
  digitalWrite(19, HIGH);
  pinMode(5, INPUT);
  pinMode(25, OUTPUT);
  digitalWrite(25, HIGH);
  analogWrite(26, 64);
  ledcAttach(18, 50, 14);
  ledcWrite(18, 1475); // 1.8 ms in a 20 ms servo frame.
  air.begin();
  Wire.begin(21, 22);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3c);
  display.clearDisplay();
  display.drawPixel(31, 17, SSD1306_WHITE);
  display.drawPixel(32, 18, SSD1306_WHITE);
  display.display();
  Serial.println("main ready");
}

void checkSoftwareSerial() {
  const unsigned bitTime = 104;
  const uint16_t frame = ('U' << 1) | (1 << 9);
  for (unsigned bit = 0; bit < 10; bit++) {
    digitalWrite(19, (frame >> bit) & 1);
    delayMicroseconds(bitTime);
  }
  const uint32_t start = micros();
  while (digitalRead(5) && micros() - start < 20000) {}
  if (digitalRead(5)) return;
  delayMicroseconds(bitTime + bitTime / 2);
  uint8_t value = 0;
  for (unsigned bit = 0; bit < 8; bit++) {
    value |= digitalRead(5) << bit;
    delayMicroseconds(bitTime);
  }
  if (digitalRead(5)) Serial.printf("main received software %c\n", value);
}

void loop() {
  if (Serial.available()) {
    const int command = Serial.read();
    if (command == 'w') WiFi.begin(NETWORK, password);
    if (command == 's') checkSoftwareSerial();
  }
  static bool connected;
  if (!connected && WiFi.status() == WL_CONNECTED) {
    connected = true;
    Serial.print("wifi ");
    Serial.println(WiFi.localIP());
  }
  static uint32_t last;
  if (millis() - last >= 100) {
    last = millis();
    float rh = air.readHumidity(), t = air.readTemperature();
    Serial.printf("main b=%d adc=%d t=%.1f rh=%.1f level=%d\n", digitalRead(13), analogRead(34), t, rh, digitalRead(23));
    Serial2.write('Q');
  }
  while (Serial2.available()) {
    int value = Serial2.read();
    if (value == 'R') Serial.println("main received R");
  }
  delay(5);
}
