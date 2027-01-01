import { board } from '../board'

export default board(
  'thermostat',
  'Thermostat with a screen',
  'suhu kelembapan esp32 dht22 oled relay kipas termostat iot',
  'Reads the air, shows it, and switches a fan on when it gets warm.',
  {
    esp: { part: 'esp32-devkit-v1' },
    air: { part: 'dht22' },
    pull: { part: 'resistor-axial', set: { ohms: 10_000 } },
    view: { part: 'oled-ssd1306-096' },
    fan: { part: 'relay-1ch-5v', name: 'Fan relay' },
  },
  `
  esp.3V3 air.VCC
  esp.D4 air.DATA
  esp.GND.2 air.GND
  air.VCC pull.1
  air.DATA pull.2
  esp.GND.2 view.GND
  esp.3V3 view.VCC
  esp.D22 view.SCL
  esp.D21 view.SDA
  esp.D26 fan.IN
  esp.GND fan.GND
  esp.VIN fan.VCC`,
  `
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>

#define AIR 4
#define FAN 26
const float WARM = 28.0;

DHT air(AIR, DHT22);
Adafruit_SSD1306 view(128, 64, &Wire, -1);
bool cooling = false;

void setup() {
  Serial.begin(115200);
  pinMode(FAN, OUTPUT);
  air.begin();
  view.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  view.setTextColor(SSD1306_WHITE);
}

void loop() {
  float t = air.readTemperature();
  float h = air.readHumidity();
  if (isnan(t) || isnan(h)) {
    Serial.println("The sensor does not answer");
    delay(2000);
    return;
  }
  // One degree between on and off, so the relay does not chatter.
  if (t > WARM) cooling = true;
  if (t < WARM - 1) cooling = false;
  digitalWrite(FAN, cooling);

  view.clearDisplay();
  view.setTextSize(2);
  view.setCursor(0, 4);
  view.print(t, 1);
  view.println(" C");
  view.print(h, 0);
  view.println(" %");
  view.setTextSize(1);
  view.setCursor(0, 52);
  view.print(cooling ? "Fan on" : "Fan off");
  view.display();
  delay(2000);
}`,
)
