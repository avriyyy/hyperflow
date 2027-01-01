#include <avr/sleep.h>
#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include <U8g2lib.h>
#include <LiquidCrystal_I2C.h>
#include <LiquidCrystal.h>

void setup() {
  pinMode(A0, INPUT);
  pinMode(A1, INPUT);
  pinMode(A2, INPUT);
  pinMode(A3, INPUT);
  if (digitalRead(A3)) {
    LiquidCrystal lcd(2, 3, 4, 5, 6, 7);
    lcd.begin(16, 2);
    lcd.print(F("parallel"));
    lcd.setCursor(2, 1);
    lcd.print(F("LCD"));
  } else if (digitalRead(A1)) {
    U8G2_SH1106_128X64_NONAME_1_HW_I2C oled(U8G2_R0, U8X8_PIN_NONE);
    oled.begin();
    oled.firstPage();
    do {
      oled.drawBox(5, 6, 3, 4);
      oled.drawPixel(109, 50);
    } while (oled.nextPage());
  } else if (digitalRead(A2)) {
    LiquidCrystal_I2C lcd(0x27, 20, 4);
    lcd.init();
    lcd.backlight();
    uint8_t glyph[8] = {4, 14, 31, 4, 4, 0, 4, 0};
    lcd.createChar(1, glyph);
    lcd.setCursor(3, 0);
    lcd.print(F("Hello"));
    lcd.write((uint8_t)1);
    lcd.setCursor(2, 1);
    lcd.print(F("line 2"));
    lcd.setCursor(1, 2);
    lcd.print(F("third"));
    lcd.setCursor(0, 3);
    lcd.print(F("fourth"));
  } else {
    uint8_t height = digitalRead(A0) ? 32 : 64;
    Adafruit_SSD1306 oled(128, height, &Wire, -1);
    oled.begin(SSD1306_SWITCHCAPVCC, 0x3c);
    oled.clearDisplay();
    oled.fillRect(5, 6, 3, 4, SSD1306_WHITE);
    oled.drawPixel(109, height - 5, SSD1306_WHITE);
    oled.display();
  }
}

void loop() { sleep_mode(); }
