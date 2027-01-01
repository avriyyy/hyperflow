#include <avr/sleep.h>
#include <GxEPD2_BW.h>

GxEPD2_BW<GxEPD2_154_M09, 16> display(GxEPD2_154_M09(10, 8, 9, 7));

void setup() {
  Serial.begin(115200);
  display.init();
  display.setFullWindow();
  display.firstPage();
  do {
    display.fillScreen(GxEPD_WHITE);
    display.fillRect(11, 19, 4, 3, GxEPD_BLACK);
  } while (display.nextPage());
  Serial.println(F("full refreshed"));
  display.setPartialWindow(40, 48, 16, 12);
  display.firstPage();
  do {
    display.fillScreen(GxEPD_WHITE);
    display.drawPixel(45, 52, GxEPD_BLACK);
  } while (display.nextPage());
  display.hibernate();
  Serial.println(F("partial refreshed"));
}

void loop() { sleep_mode(); }
