#include <Wire.h>
#include <VL53L0X.h>
VL53L0X sensor;
void setup() {
  Serial.begin(115200);
  Wire.begin();
  sensor.setTimeout(100);
  if (sensor.init()) Serial.println(sensor.readRangeSingleMillimeters());
}
void loop() {}
