#include <DFRobotDFPlayerMini.h>
DFRobotDFPlayerMini player;
void setup() {
  Serial.begin(9600);
  if (!player.begin(Serial)) return;
  player.volume(12);
  player.play(3);
  delay(50);
  if (!digitalRead(7)) Serial.print("playing");
}
void loop() {}
