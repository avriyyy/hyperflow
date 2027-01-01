import { board } from '../board'

export default board(
  'stair-light',
  'Stair light',
  'lampu tangga gerak pir sensor ws2812 neopixel arduino uno motion',
  'Eight lights that run up when somebody comes, and go out after half a minute.',
  {
    uno: { part: 'arduino-uno-r3' },
    pir: { part: 'pir-hc-sr501' },
    steps: { part: 'ws2812-stick-8', name: 'Steps' },
    r1: { part: 'resistor-axial', set: { ohms: 330 } },
  },
  `
  uno.5V pir.VCC
  uno.D7 pir.OUT
  uno.GND.2 pir.GND
  uno.GND steps.GND
  uno.5V.2 steps.5V
  uno.D6 r1.1
  r1.2 steps.DIN`,
  `
#include <Adafruit_NeoPixel.h>

#define MOTION 7
#define STEPS 6
Adafruit_NeoPixel lights(8, STEPS, NEO_GRB + NEO_KHZ800);
bool on = false;
unsigned long seen = 0;

void setup() {
  pinMode(MOTION, INPUT);
  lights.begin();
  lights.setBrightness(80);
  lights.show();
}

void run(uint32_t color) {
  for (int i = 0; i < 8; i++) {
    lights.setPixelColor(i, color);
    lights.show();
    delay(70);
  }
}

void loop() {
  if (digitalRead(MOTION)) {
    seen = millis();
    if (!on) run(lights.Color(255, 150, 60));
    on = true;
  } else if (on && millis() - seen > 30000) {
    run(0);
    on = false;
  }
}`,
)
