#include <Keypad.h>

char keys[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rows[] = {4, 5, 6, 7};
byte cols[] = {8, 9, 10, 11};
Keypad keypad(makeKeymap(keys), rows, cols, 4, 4);

volatile uint32_t packet;
volatile bool ready, repeated;
uint32_t lastEdge, incoming;
byte count = 33;

void infrared() {
  uint32_t now = micros(), span = now - lastEdge;
  lastEdge = now;
  if (span >= 13000 && span <= 14000) {
    incoming = 0;
    count = 0;
  } else if (span >= 10500 && span <= 12000) {
    repeated = true;
    count = 33;
  } else if (count < 32 && span >= 900 && span <= 2500) {
    if (span > 1700) incoming |= 1UL << count;
    if (++count == 32) {
      packet = incoming;
      ready = true;
    }
  } else {
    count = 33;
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT);
  delay(30);
  lastEdge = micros();
  attachInterrupt(digitalPinToInterrupt(2), infrared, FALLING);
}

void loop() {
  char key = keypad.getKey();
  if (key) {
    Serial.print(F("key "));
    Serial.println(key);
  }
  noInterrupts();
  bool got = ready, repeat = repeated;
  uint32_t frame = packet;
  ready = repeated = false;
  interrupts();
  if (got && ((frame ^ (frame >> 8)) & 0x00ff00ffUL) == 0x00ff00ffUL) {
    Serial.print(F("nec "));
    Serial.println(frame, HEX);
  }
  if (repeat) Serial.println(F("repeat"));
}
