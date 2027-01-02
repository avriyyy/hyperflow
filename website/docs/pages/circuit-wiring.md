# Boards, pins and wiring

Build the wiring for a virtual distance alarm. The sketch and drawing must agree on the board, the part and each pin number.

## Place the parts

Choose **Circuit** and add an Arduino Uno, an HC-SR04 distance sensor and a passive buzzer from **Parts**. Use the search box to narrow the list. Click a part to inspect its pins in **Properties**. Use [[R]] to turn it or [[X]] to mirror it before wiring. Leave space around the pins for wire labels.

## Follow the pin map

In **Wiring**, click a pin and then the destination pin. Use this map for the **Distance alarm** example in the simulator.

| Part | Pin or connection | Virtual Uno |
| --- | --- | --- |
| HC-SR04 | VCC and GND | 5V and GND |
| HC-SR04 | TRIG | Digital 10 |
| HC-SR04 | ECHO | Digital 9 |
| Passive buzzer | Signal and return | Digital 6 and GND |

Use **Lists** to inspect the parts, wiring and pins. Read the pin names, especially where wires cross. A line crossing another wire on the drawing is insufficient evidence that two pins share a connection. Check the connected pins in **Properties**.

## Inspect the drawing

- Press [[Shift 1]] to see the whole circuit. Use **From above** to inspect the rows on a breadboard.
- Open **Properties** and review wiring problems. **Auto wire** can add parts and connections. Compare the resulting pin assignments to your sketch before starting a run.
- Use **Tidy up** to rearrange the drawing. Check any labels or bends near the edge after layout.
- If the tools are unavailable, choose **Stop**. Pausing a simulation keeps the wiring locked.

## Hand off a circuit

Use **Download** for a wiring CSV, an image or a PDF of the drawing. Keep a sketch ZIP with the same revision. A drawing alone cannot reproduce the program. A virtual pin map is specific to the simulated board and parts.

> Compare the sketch pin constants with the wiring list. Identify missing connections or swapped pins. Keep the original board and explain any proposed changes first.

Continue to [build and simulation](/docs/circuit-simulation).
