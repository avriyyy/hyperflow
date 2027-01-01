import { board } from '../board'

export default board(
  'plant-keeper',
  'Plant keeper',
  'siram tanaman otomatis kelembapan tanah soil pompa relay esp32 garden',
  'Waters a plant through a relay when the soil is dry, and never for too long.',
  {
    esp: { part: 'esp32-devkit-v1' },
    soil: { part: 'soil-capacitive' },
    pump: { part: 'relay-1ch-5v', name: 'Pump relay' },
  },
  `
  esp.GND soil.GND
  esp.VIN pump.VCC
  esp.3V3 soil.VCC
  esp.D34 soil.AOUT
  esp.D26 pump.IN
  esp.GND pump.GND`,
  `
#define SOIL 34
#define PUMP 26
// Read both once with your own sensor: in the air, and in a glass of water.
const int DRY = 2800;
const int WET = 1300;
const int WATER_BELOW = 35;

void setup() {
  Serial.begin(115200);
  pinMode(PUMP, OUTPUT);
}

int moisture() {
  long sum = 0;
  for (int i = 0; i < 16; i++) sum += analogRead(SOIL);
  return constrain(map(sum / 16, DRY, WET, 0, 100), 0, 100);
}

void loop() {
  int now = moisture();
  Serial.println(now);
  if (now < WATER_BELOW) {
    digitalWrite(PUMP, HIGH);
    delay(3000);
    digitalWrite(PUMP, LOW);
    // The water needs a while to reach the sensor.
    delay(60000);
  }
  delay(5000);
}`,
)
