import { board } from '../board'

export default board(
  'smart-switch',
  'Smart switch',
  'saklar pintar wifi web server relay esp32 iot smart home rumah',
  'A relay with a button and a page in your own Wi-Fi. No account, no cloud.',
  {
    esp: { part: 'esp32-devkit-v1' },
    out: { part: 'relay-1ch-5v', name: 'Lamp relay' },
    key: { part: 'button-6mm', name: 'Switch' },
  },
  `
  esp.D26 out.IN
  esp.GND out.GND
  esp.VIN out.VCC
  esp.D18 key.1.l
  esp.GND.2 key.2.l`,
  `
#include <WebServer.h>
#include <WiFi.h>

#define RELAY 26
#define KEY 18
// Write the name and the password of your Wi-Fi here.
const char* WIFI_NAME = "My Wi-Fi";
const char* WIFI_PASSWORD = "";

WebServer server(80);
bool on = false;

void set(bool now) {
  on = now;
  digitalWrite(RELAY, on);
}

void page() {
  server.send(200, "text/html", String("<meta name=viewport content=width=device-width><h1>Lamp is ") + (on ? "on" : "off") + "</h1><form method=post action=/turn><button>Switch</button></form>");
}

void turn() {
  set(!on);
  server.sendHeader("Location", "/");
  server.send(303);
}

void setup() {
  Serial.begin(115200);
  pinMode(RELAY, OUTPUT);
  pinMode(KEY, INPUT_PULLUP);
  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
  server.on("/", HTTP_GET, page);
  server.on("/turn", HTTP_POST, turn);
  server.begin();
}

void loop() {
  static bool told = false;
  if (!told && WiFi.status() == WL_CONNECTED) {
    Serial.println(WiFi.localIP());
    told = true;
  }
  server.handleClient();
  // The button works without Wi-Fi too.
  if (digitalRead(KEY) == LOW) {
    set(!on);
    delay(30);
    while (digitalRead(KEY) == LOW) delay(5);
    delay(30);
  }
}`,
)
