#include <avr/sleep.h>
#include <Adafruit_NeoPixel.h>
#include <TM1637Display.h>
#include <LedControl.h>

constexpr uint8_t segments[] = {4, 5, 6, 7, 8, 9, 10, 11};
constexpr uint8_t digits[] = {2, 3, 12, 13};
uint8_t mode;

void setup() {
  pinMode(A0, INPUT);
  pinMode(A1, INPUT);
  mode = digitalRead(A0) + 2 * digitalRead(A1);
  if (mode == 0) {
    TM1637Display tm(2, 3);
    tm.setBrightness(7);
    tm.showNumberDecEx(1234, 0x40);
    Adafruit_NeoPixel ws(64, 6, NEO_GRB + NEO_KHZ800);
    ws.begin();
    ws.setPixelColor(0, 255, 0, 0);
    ws.setPixelColor(8, 0, 255, 0);
    ws.setPixelColor(16, 0, 0, 255);
    ws.show();
    LedControl driver(4, 5, 7, 2);
    driver.shutdown(0, false);
    driver.shutdown(1, false);
    driver.setIntensity(0, 15);
    driver.setIntensity(1, 15);
    driver.setDigit(0, 7, 2, true);
    driver.setLed(1, 2, 5, true);
  } else if (mode < 3) {
    for (auto pin : segments) {
      pinMode(pin, OUTPUT);
      digitalWrite(pin, mode == 2 ? HIGH : LOW);
    }
    if (mode == 1) {
      digitalWrite(segments[0], HIGH);
      digitalWrite(segments[6], HIGH);
    } else {
      for (auto pin : digits) pinMode(pin, OUTPUT);
    }
  } else {
    pinMode(3, OUTPUT);
    pinMode(4, OUTPUT);
    pinMode(5, OUTPUT);
    digitalWrite(3, HIGH);
    analogWrite(5, 120);
  }
}

void loop() {
  if (mode != 2) {
    sleep_mode();
    return;
  }
  for (uint8_t i = 0; i < 4; i++) {
    digitalWrite(segments[i], LOW);
    digitalWrite(digits[i], HIGH);
    delayMicroseconds(500);
    digitalWrite(digits[i], LOW);
    digitalWrite(segments[i], HIGH);
  }
}
