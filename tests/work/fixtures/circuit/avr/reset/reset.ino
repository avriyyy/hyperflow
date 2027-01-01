#include <EEPROM.h>
#include <avr/wdt.h>

uint8_t cause __attribute__((section(".noinit")));
void stopWatchdog() __attribute__((used, naked, section(".init3")));
void stopWatchdog() {
  cause = MCUSR;
  MCUSR = 0;
  wdt_disable();
}

void setup() {
  Serial.begin(115200);
  Serial.write(cause);
  Serial.write(EEPROM.read(0));
  if (EEPROM.read(0) == 255) {
    EEPROM.write(0, 73);
    delay(5);
    wdt_enable(WDTO_15MS);
  }
}

void loop() {}
