#include <Wire.h>
#include <RTClib.h>
#include <Adafruit_INA219.h>
#include <Adafruit_ADS1X15.h>
#include <Adafruit_MCP4725.h>
#include <Adafruit_MCP3008.h>
#include <Adafruit_PWMServoDriver.h>
#include <PCF8574.h>

Adafruit_INA219 meter(0x41);
Adafruit_ADS1115 adc;
Adafruit_MCP4725 dac;
Adafruit_MCP3008 spiADC;
Adafruit_PWMServoDriver pwm;
PCF8574 port;

void print(const __FlashStringHelper *name, float value) {
  Serial.print(name);
  Serial.println(value);
}

void clockTest(bool battery) {
  DateTime date;
  const DateTime then(2024, 2, 28, 23, 59, 59);
  if (battery) {
    RTC_DS3231 rtc;
    print(F("rtc "), rtc.begin());
    rtc.adjust(then);
    delay(2200);
    date = rtc.now();
    print(F("rtcTemp "), rtc.getTemperature());
  } else {
    RTC_DS1307 rtc;
    print(F("rtc "), rtc.begin());
    rtc.adjust(then);
    delay(2200);
    date = rtc.now();
  }
  print(F("day "), date.day());
  print(F("second "), date.second());
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  pinMode(2, INPUT_PULLUP);
  pinMode(7, INPUT);
  pinMode(8, INPUT);
  if (digitalRead(2)) {
    Wire.beginTransmission(0x50);
    Wire.write(0x01);
    Wire.write(0x40);
    Wire.write(0xa5);
    Wire.write(0x3c);
    print(F("eepromWrite "), Wire.endTransmission());
    delay(7);
    Wire.beginTransmission(0x50);
    Wire.write(0x01);
    Wire.write(0x40);
    Wire.endTransmission(false);
    Wire.requestFrom(0x50, 2);
    print(F("eeprom0 "), Wire.read());
    print(F("eeprom1 "), Wire.read());
    print(F("ina "), meter.begin());
    print(F("busVolts "), meter.getBusVoltage_V());
    print(F("current "), meter.getCurrent_mA());
    print(F("adc "), adc.begin());
    print(F("dac "), dac.begin(0x60));
    dac.setVoltage(2048, false);
    delay(10);
    print(F("adcVolts "), adc.computeVolts(adc.readADC_SingleEnded(0)));
    print(F("dacVolts "), analogRead(A0) * (5.0 / 1023));
    spiADC.begin(10);
    print(F("spiADC "), spiADC.readADC(0));
    print(F("port "), port.begin());
    port.write(0, LOW);
    print(F("portLow "), digitalRead(7));
    port.write(0, HIGH);
    print(F("portHigh "), digitalRead(7));
    print(F("portIn "), port.read(1));
    print(F("pwm "), pwm.begin());
    pwm.setPWMFreq(50);
    pwm.setPWM(0, 0, 308);
    print(F("width "), pulseIn(8, HIGH, 100000));
  }
  clockTest(digitalRead(2));
}

void loop() {}
