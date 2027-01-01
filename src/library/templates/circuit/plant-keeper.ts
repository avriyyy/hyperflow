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
// ESP32 ADC readings in the simulator at 0%, 10%, ... 100% moisture.
// Calibrate these points again for a physical sensor and your soil.
const int ADC[] = {3587, 3309, 3071, 2849, 2656, 2463, 2270, 2078, 1885, 1693, 1501};
const int WATER_BELOW = 35;
bool running = false;
bool resting = false;
unsigned long changed = 0;

void setup() {
  Serial.begin(115200);
  pinMode(PUMP, OUTPUT);
  digitalWrite(PUMP, LOW);
}

int moisture() {
  long sum = 0;
  for (int i = 0; i < 16; i++) sum += analogRead(SOIL);
  int raw = sum / 16;
  if (raw >= ADC[0]) return 0;
  for (int i = 0; i < 10; i++) {
    if (raw >= ADC[i + 1]) {
      int span = ADC[i] - ADC[i + 1];
      return 10 * i + ((ADC[i] - raw) * 10 + span / 2) / span;
    }
  }
  return 100;
}

void loop() {
  int percent = moisture();
  unsigned long now = millis();
  // Keep reporting while the water seeps into the soil.
  if (running && (now - changed >= 3000 || percent >= WATER_BELOW)) {
    digitalWrite(PUMP, LOW);
    running = false;
    resting = true;
    changed = now;
  }
  if (resting && now - changed >= 60000) resting = false;
  if (!running && !resting && percent < WATER_BELOW) {
    digitalWrite(PUMP, HIGH);
    running = true;
    changed = now;
  }
  Serial.print(percent);
  Serial.println(running ? "%  Pump on" : "%  Pump off");
  delay(250);
}`,
)
