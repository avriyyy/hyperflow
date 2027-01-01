volatile unsigned long counter;

void setup() {
  pinMode(2, INPUT_PULLUP);
  while (1) counter += 1 + digitalRead(2);
}

void loop() {}
