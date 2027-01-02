# Circuits

Wire a board, edit an Arduino sketch and try different sensor readings while the simulation runs. The video shows an agent building a parking alarm. Open **Distance alarm** to try the same circuit, or start a blank circuit and ask an [agent](/docs/flowy) to build it.

[Boards, pins and wiring](/docs/circuit-wiring) · [Build, simulate and debug](/docs/circuit-simulation)

> Build an Arduino parking alarm. Beep below 50 cm and print the distance.

## Run the parking alarm

1. Open **Library → Templates** and choose **Distance alarm**. The circuit includes an Arduino Uno, an HC-SR04 distance sensor and a passive buzzer.
2. Open **Code** to see `main.ino`. The sketch sends a pulse on pin 10, reads the echo on pin 9 and drives the buzzer on pin 6.
3. Press **Run** or [[F5]]. The first run may prompt you to prepare the toolchain. Check **Build** for progress.
4. Select the distance sensor. In **Properties**, move the distance to 80 cm, then 35 cm and 15 cm. Read the new values under **Serial**.
5. The sketch sounds the alarm below 50 cm. A shorter distance shortens the pause between beeps. Stop the simulation before changing the wiring.

## Build a circuit from scratch

Choose **Circuit** from Home or a project. Pick a board, add parts and click one pin and then another to connect them. Use [[R]] to turn a part, [[X]] to mirror it and [[Shift 1]] to fit the drawing.

Use **Properties** to review problems. **Auto wire** can add connections and missing parts. Check the result. **Lists** shows parts, wiring and pins. **From above** helps inspect a breadboard.

## Try different inputs

While a simulation runs or is paused, the wiring is locked. Select a sensor to change its input under **While it runs**. A button or switch can also be operated on the drawing. Use **Stop** to unlock the parts list and wiring tools.

**Serial** shows what the sketch prints. **Plotter** helps compare numerical readings over time. Changing a setting affects the next sample, so earlier lines in Serial keep their original values.

A moisture setting is a simulated soil condition. A capacitive sensor converts it into voltage. The board then converts voltage into an ADC reading. Use the calibration in **Plant keeper** as a starting point for the simulated ESP32. A different sensor, board or mapping in your sketch can produce a different percentage.

## Fix a build error

Open **Build** and select an error with a source location to jump to the affected line. Copy the message or insert it in the agent prompt for review. Edit the sketch and run it again. Check library names and versions if a header is missing.

## Save and export

Use **Download** to take the Arduino sketch as a ZIP, the wiring table as a CSV or the drawing as an image or PDF. To program a physical board, open the exported sketch in the Arduino IDE and verify its board settings.

## Simulation limits

Circuits is in beta. Some targets use compatibility modes and some parts only support wiring. Wi-Fi on the physical Pico W is outside its RP2040 simulation. A successful virtual run cannot validate the electrical safety or timing of a physical build.
