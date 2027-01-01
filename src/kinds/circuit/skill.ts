// What Flowy knows about good work of this kind. It comes with the guide, so keep it short.
export default `
Skill for circuits:
- Read the topic parts before the first wire. A pin name from memory is often wrong.
- Pick the simplest board that does the job: an Uno for lamps, buttons and one sensor, an ESP32 when something has to reach the network.
- Wire in this order: ground, supply, signals. Then the parts that signals need: a resistor for an LED, a pull-up for a DHT.
- One idea for each program: read, decide, act, report. Use millis() and not a long delay() when two things happen at once.
- Names in the code are those of the parts in the drawing.
- check_file has to be empty of errors, and run_circuit has to show that it works, before you say it is done. Without run_circuit, say that it was not tried. Say what you did not try on a real board.`
