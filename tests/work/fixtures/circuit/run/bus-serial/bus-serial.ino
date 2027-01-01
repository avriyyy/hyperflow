#include <Wire.h>
#include <SPI.h>
#include <SD.h>
#include <MFRC522.h>
#include <HX711.h>
#include <MAX30105.h>
#include <SoftwareSerial.h>
#include <TinyGPS++.h>

HX711 scale;
MFRC522 rfid(9, 4);
MAX30105 pulse;
SoftwareSerial gpsRx(6, 5);
TinyGPSPlus gps;

void print(const __FlashStringHelper *name, float value) {
  Serial.print(name);
  Serial.println(value);
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  SPI.begin();
  pinMode(9, OUTPUT);
  digitalWrite(9, HIGH);
  pinMode(10, OUTPUT);
  digitalWrite(10, HIGH);
  print(F("sd "), SD.begin(10));
  File file = SD.open("VALUES.TXT", FILE_WRITE);
  if (file) {
    file.println(4321);
    file.close();
    file = SD.open("VALUES.TXT");
    print(F("file "), file.parseInt());
    file.close();
  }
  rfid.PCD_Init();
  print(F("rc522 "), rfid.PCD_ReadRegister(MFRC522::VersionReg));
  print(F("card "), rfid.PICC_IsNewCardPresent());
  scale.begin(3, 2);
  print(F("mass "), scale.read());
  print(F("pulse "), pulse.begin());
  pulse.setup(31, 1, 2, 100, 411, 4096);
  gpsRx.begin(9600);
}

uint32_t before = 0;
uint8_t beats = 0;
unsigned long lastBeat = 0;

void loop() {
  while (gpsRx.available()) gps.encode(gpsRx.read());
  if (gps.passedChecksum() >= 2 && gps.passedChecksum() != before) {
    before = gps.passedChecksum();
    print(F("sentences "), before);
    print(F("location "), gps.location.isValid());
  }
  pulse.check();
  if (!pulse.available()) return;
  uint32_t ir = pulse.getFIFOIR();
  uint32_t red = pulse.getFIFORed();
  pulse.nextSample();
  static bool wasHigh = false;
  bool high = ir > 100000;
  if (high && !wasHigh) {
    unsigned long now = millis();
    if (beats++) print(F("bpm "), 60000.0 / (now - lastBeat));
    lastBeat = now;
  }
  wasHigh = high;
  if (ir > 101500) print(F("ratio "), (red - 100000.0) / (ir - 100000.0));
}
