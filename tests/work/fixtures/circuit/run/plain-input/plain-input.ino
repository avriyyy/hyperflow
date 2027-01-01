volatile int position;
volatile unsigned int flowPulses;
const int8_t quadrature[] = {0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0};
byte lastEncoder = 3;

void encoder() {
  byte next = (digitalRead(2) << 1) | digitalRead(3);
  position += quadrature[(lastEncoder << 2) | next];
  lastEncoder = next;
}

ISR(PCINT0_vect) {
  if (PINB & _BV(PB0)) ++flowPulses;
}

void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT);
  pinMode(3, INPUT);
  pinMode(4, INPUT_PULLUP);
  pinMode(5, INPUT_PULLUP);
  pinMode(6, INPUT);
  pinMode(7, INPUT);
  pinMode(8, INPUT);
  pinMode(9, INPUT);
  pinMode(10, INPUT);
  pinMode(11, INPUT);
  lastEncoder = (digitalRead(2) << 1) | digitalRead(3);
  attachInterrupt(digitalPinToInterrupt(2), encoder, CHANGE);
  attachInterrupt(digitalPinToInterrupt(3), encoder, CHANGE);
  PCMSK0 |= _BV(PCINT0);
  PCICR |= _BV(PCIE0);
}

void loop() {
  noInterrupts();
  int turns = position;
  unsigned int pulses = flowPulses;
  interrupts();
  Serial.print(F("sample "));
  for (byte i = A0; i <= A5; ++i) {
    Serial.print(analogRead(i));
    Serial.print(' ');
  }
  for (byte i = 4; i <= 7; ++i) {
    Serial.print(digitalRead(i));
    Serial.print(' ');
  }
  for (byte i = 9; i <= 11; ++i) {
    Serial.print(digitalRead(i));
    Serial.print(' ');
  }
  Serial.print(turns);
  Serial.print(' ');
  Serial.println(pulses);
  delay(20);
}
