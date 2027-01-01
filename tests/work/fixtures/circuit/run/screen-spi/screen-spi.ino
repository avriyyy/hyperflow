#include <avr/sleep.h>
#include <Adafruit_PCD8544.h>
#include <Adafruit_ILI9341.h>
#include <Adafruit_ST7735.h>
#include <Adafruit_ST7789.h>

template <class Display>
void paint(Display &screen) {
  screen.drawPixel(5, 6, 0xf800);
  screen.fillRect(17, 21, 3, 2, 0x07e0);
  screen.setRotation(1);
  screen.drawPixel(9, 13, 0x001f);
  while (millis() < 1500) delay(1);
  screen.setRotation(0);
  const uint16_t x = screen.width() / 3;
  for (uint8_t i = 0; i < 120; i++) {
    screen.fillRect(x, 40, 12, 12, i & 1 ? 0xffe0 : 0xf81f);
    delay(3);
  }
}

void setup() {
  pinMode(A0, INPUT);
  pinMode(A1, INPUT);
  const uint8_t mode = digitalRead(A0) + 2 * digitalRead(A1);
  if (mode == 0) {
    Adafruit_PCD8544 lcd(8, 10, 9);
    lcd.begin();
    lcd.clearDisplay();
    lcd.fillRect(5, 6, 3, 4, BLACK);
    lcd.drawPixel(71, 41, BLACK);
    lcd.display();
  } else if (mode == 1) {
    Adafruit_ILI9341 lcd(10, 8, 9);
    lcd.begin();
    paint(lcd);
  } else if (mode == 2) {
    Adafruit_ST7735 lcd(10, 8, 9);
    lcd.initR();
    paint(lcd);
  } else {
    Adafruit_ST7789 lcd(-1, 8, 9);
    lcd.init(240, 240);
    paint(lcd);
  }
}

void loop() { sleep_mode(); }
