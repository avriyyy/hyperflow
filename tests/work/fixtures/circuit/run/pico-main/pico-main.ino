#include <DHT.h>
#include <Wire.h>
#include <SPI.h>
#include <hardware/pwm.h>
#include <hardware/clocks.h>

DHT air(7, DHT22);

void setup() {
  Serial.begin(115200);
  Serial1.begin(115200);
  Serial2.setTX(8);
  Serial2.setRX(9);
  Serial2.begin(9600);
  pinMode(2, OUTPUT);
  digitalWrite(2, HIGH);
  pinMode(6, INPUT_PULLUP);
  analogReadResolution(12);
  analogWrite(3, 64);
  gpio_set_function(10, GPIO_FUNC_PWM);
  pwm_config config = pwm_get_default_config();
  pwm_config_set_clkdiv_int(&config, clock_get_hz(clk_sys) / 1000000);
  pwm_config_set_wrap(&config, 19999);
  pwm_init(5, &config, true);
  pwm_set_gpio_level(10, 1800);
  air.begin();
  Wire.begin();
  Wire.beginTransmission(0x3c);
  for (byte b : {0, 0xaf, 0xb0, 0x00, 0x10}) Wire.write(b);
  Wire.endTransmission();
  Wire.beginTransmission(0x3c);
  Wire.write(0x40);
  Wire.write(0x81);
  Wire.endTransmission();
  SPI.begin();
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  int reply = SPI.transfer(0x53);
  SPI.endTransaction();
  while (!Serial) delay(1);
  Serial.printf("spi=%d\n", reply);
  Serial1.print("Q\n");
  Serial2.write('Z');
}

void loop() {
  if (Serial.available()) Serial.printf("usb=%c\n", Serial.read());
  if (Serial1.available()) Serial.printf("uno=%c\n", Serial1.read());
  if (Serial2.available()) Serial.printf("uart1=%c\n", Serial2.read());
  Serial.printf("b=%d adc=%d t=%d rh=%d\n", digitalRead(6), analogRead(26), (int)air.readTemperature(), (int)air.readHumidity());
  delay(20);
}
