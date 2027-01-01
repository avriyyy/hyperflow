#include <DHT.h>

DHT sensor(2, DHT22);

void setup() {
  Serial.begin(115200);
  sensor.begin();
  Serial.println(sensor.readHumidity(), 1);
  Serial.println(sensor.readTemperature(), 1);
}

void loop() {}
