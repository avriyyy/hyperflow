#include <SPI.h>
#include <mcp2515.h>
MCP2515 can(10);
can_frame frame = {0x123, 1, {42}};
void setup() {
  Serial.begin(115200);
  SPI.begin();
  can.reset();
  can.setBitrate(CAN_500KBPS, MCP_8MHZ);
  if (digitalRead(4)) {
    can.setLoopbackMode();
    can.sendMessage(&frame);
    delay(2);
    if (!can.readMessage(&frame)) Serial.println(frame.can_id);
    can.setNormalMode();
    delay(10);
    can.sendMessage(&frame);
  } else can.setNormalMode();
}
void loop() {
  if (!can.readMessage(&frame)) Serial.println(frame.data[0]);
}
