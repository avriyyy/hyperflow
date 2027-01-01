#include <Wire.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <DHT.h>
#include <Adafruit_BME280.h>
#include <Adafruit_BMP085.h>
#include <Adafruit_SHT31.h>
#include <Adafruit_AHTX0.h>
#include <BH1750.h>
#include <Adafruit_MPU6050.h>

DHT dht(4, DHT11);
OneWire oneWire(5);
DallasTemperature probes(&oneWire);
Adafruit_BME280 weather;
Adafruit_BMP085 pressure;
Adafruit_SHT31 humidity;
Adafruit_AHTX0 air;
BH1750 light;
Adafruit_MPU6050 motion;

void print(const __FlashStringHelper *name, float value) {
  Serial.print(name);
  Serial.println(value);
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  dht.begin();
  probes.begin();
  print(F("probes "), probes.getDeviceCount());
  print(F("weather "), weather.begin(0x76));
  print(F("pressure "), pressure.begin());
  print(F("humidity "), humidity.begin(0x44));
  print(F("air "), air.begin());
  print(F("light "), light.begin());
  print(F("motion "), motion.begin());
  motion.setAccelerometerRange(MPU6050_RANGE_4_G);
  motion.setGyroRange(MPU6050_RANGE_500_DEG);
}

void loop() {
  probes.requestTemperatures();
  print(F("probe0 "), probes.getTempCByIndex(0));
  print(F("probe1 "), probes.getTempCByIndex(1));
  print(F("dhtT "), dht.readTemperature());
  print(F("dhtH "), dht.readHumidity());
  print(F("bmeT "), weather.readTemperature());
  print(F("bmeH "), weather.readHumidity());
  print(F("bmeP "), weather.readPressure());
  print(F("bmpT "), pressure.readTemperature());
  print(F("bmpP "), pressure.readPressure());
  print(F("shtT "), humidity.readTemperature());
  print(F("shtH "), humidity.readHumidity());
  sensors_event_t a, g, t;
  air.getEvent(&a, &t);
  print(F("ahtT "), t.temperature);
  print(F("ahtH "), a.relative_humidity);
  print(F("lux "), light.readLightLevel());
  motion.getEvent(&a, &g, &t);
  print(F("ax "), a.acceleration.x);
  print(F("gz "), g.gyro.z);
  delay(1300);
}
